// The one owner of the job description's structure (#9). A JD is held as Markdown text: pasted, or
// converted from an uploaded .docx or .md. Its hierarchy (headings, nested list items) lives in that
// text, and `parseJd` reads it back as an outline. The coverage report walks that outline, so it
// follows the JD's own structure.
import { bulletAt, type Cv } from "./cv";
import { readDocxBlocksFromBytes } from "./sourceCv";

export type JdLine = { kind: "heading"; level: number; text: string } | { kind: "requirement"; depth: number; text: string; n: number };

/** The JD's outline: headings, and every other non-blank line as a numbered requirement. */
export function parseJd(markdown: string): JdLine[] {
  const lines: JdLine[] = [];
  let n = 0;
  for (const raw of markdown.split(/\r?\n/)) {
    if (raw.trim() === "") continue;
    const heading = raw.match(/^\s*(#{1,6})\s+(.*)$/);
    if (heading) {
      lines.push({ kind: "heading", level: heading[1]!.length, text: heading[2]!.trim() });
      continue;
    }
    const item = raw.match(/^([ \t]*)(?:[-*+]|\d+[.)])\s+(.*)$/);
    const indent = item ? item[1]!.replace(/\t/g, "  ").length : 0;
    // Prose ("The Chief Enterprise Architect will be responsible for …") has to be covered too.
    lines.push({ kind: "requirement", depth: Math.floor(indent / 2), text: (item ? item[2]! : raw).trim(), n: ++n });
  }
  return lines;
}

/** A .docx JD as Markdown: Heading/Title styles and bold unnumbered paragraphs as headings, list items by level. */
export function docxToMarkdown(bytes: Uint8Array): string {
  const out: string[] = [];
  for (const b of readDocxBlocksFromBytes(bytes)) {
    const styled = b.style === "Title" ? 1 : Number(b.style?.match(/^Heading(\d)$/)?.[1] ?? 0);
    const level = styled || (b.allBold && !b.numbered ? 2 : 0);
    if (level) {
      if (out.length) out.push("");
      out.push(`${"#".repeat(level)} ${b.text.replace(/\s*\n\s*/g, " ")}`);
    } else if (b.numbered) out.push(`${"  ".repeat(b.ilvl ?? 0)}- ${b.text}`);
    else out.push(b.text);
  }
  return out.join("\n");
}

/** An uploaded JD file as Markdown, or why it cannot be read. */
export function jdFileToMarkdown(name: string, bytes: Uint8Array): string | Error {
  const ext = name.toLowerCase().match(/\.[^.]+$/)?.[0];
  let markdown: string;
  try {
    if (ext === ".md") markdown = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    else if (ext === ".docx") markdown = docxToMarkdown(bytes);
    else return new Error("Upload a .docx or .md job description.");
  } catch (e) {
    return new Error(`Could not read ${name}: ${(e as Error).message}`);
  }
  return markdown.trim() ? markdown.trim() : new Error(`${name} has no text.`);
}

/** The numbered requirements, as the prompt lists them for coverage. */
export function requirementsPrompt(lines: JdLine[]): string {
  return lines.flatMap((l) => (l.kind === "requirement" ? [`R${l.n}: ${l.text}`] : [])).join("\n");
}

/** The coverage report: the JD's outline, each requirement followed by the CV bullets that cover it, or "missing". */
export function coverageReport(markdown: string, cv: Cv): string {
  const out: string[] = [];
  for (const line of parseJd(markdown)) {
    if (line.kind === "heading") {
      if (out.length) out.push("");
      out.push(`${"#".repeat(line.level)} ${line.text}`, "");
      continue;
    }
    const pad = "  ".repeat(line.depth);
    out.push(`${pad}- ${line.text}`);
    const bullets = (cv.coverage ?? []).filter((c) => c.requirement === line.n).flatMap((c) => c.bullets).map((ref) => bulletAt(cv, ref)).filter((b) => b !== undefined);
    if (bullets.length === 0) out.push(`${pad}  - missing`);
    for (const b of bullets) out.push(`${pad}  - Covered: ${b.text.replace(/\*\*/g, "")}`);
  }
  return out.join("\n") + "\n";
}
