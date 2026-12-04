// The one owner of the job description's structure (#9). A JD is held as Markdown text: pasted, or
// converted from an uploaded .docx or .md. Its hierarchy (headings, nested list items) lives in that
// text, and `parseJd` reads it back as an outline. The coverage report walks that outline, so it
// follows the JD's own structure.
import { coveringItem, type Cv } from "./cv";
import { readDocxBlocksFromBytes } from "./sourceCv";

export type JdLine =
  // `plain`: a first line without "#" that `isTitleLine` read as the title, a guess the coverage report names (#22).
  | { kind: "heading"; level: number; text: string; plain?: true }
  | { kind: "fact"; text: string; n: number }
  | { kind: "requirement"; depth: number; text: string; n: number };

/** `line` without object (U+FFFC, an embedded Word object), replacement, or other control or format characters. */
export const withoutInvisible = (line: string) => line.replace(/[￼�]|(?!\s)\p{C}/gu, "");

const LIST_ITEM = /^([ \t]*)(?:[-*+]|\d+[.)])\s+(.*)$/;
// A pasted JD's first line "Chief Enterprise Architect" is its title, read like "# Chief Enterprise Architect" (#22);
// a sentence or a list item is not.
const isTitleLine = (s: string) => !s.includes(":") && !LIST_ITEM.test(s) && s.split(/\s+/).length <= 12 && !/[.!?;]$/.test(s);

/**
 * The JD's outline: headings; job facts, the unbroken run of "Key: value" lines at its start, after at most one
 * title line (a heading, or a short first line without a colon or closing punctuation, which is read as a heading) ("Duration: 11 months"); a blank line after a fact ends the run;
 * and every other non-blank line as a requirement. Facts and requirements share one numbering, so Claude can
 * still cover a fact the CV can meet (Languages).
 */
export function parseJd(markdown: string): JdLine[] {
  const lines: JdLine[] = [];
  let n = 0;
  // Once a fact is seen, the first line that is not one ends the run, a blank line included.
  let factsEnded = false;
  for (const raw of markdown.split(/\r?\n/)) {
    // A line holding only an embedded object (a logo pasted from Word) is blank too.
    if (withoutInvisible(raw).trim() === "") {
      factsEnded ||= lines.some((l) => l.kind === "fact");
      continue;
    }
    const heading = raw.match(/^\s*(#{1,6})\s+(.*)$/);
    if (heading) {
      lines.push({ kind: "heading", level: heading[1]!.length, text: heading[2]!.trim() });
      continue;
    }
    if (lines.length === 0 && isTitleLine(raw.trim())) {
      lines.push({ kind: "heading", level: 1, text: withoutInvisible(raw).trim().replace(/^#+\s*/, ""), plain: true });
      continue;
    }
    const titled = lines[0]?.kind === "heading";
    if (!factsEnded && (titled ? lines.slice(1) : lines).every((l) => l.kind === "fact") && /^[^:]{1,30}:\s+\S/.test(raw.trim())) {
      lines.push({ kind: "fact", text: raw.trim(), n: ++n });
      continue;
    }
    const item = raw.match(LIST_ITEM);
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

/** The numbered requirements and job facts, as the prompt lists them for coverage. */
export function requirementsPrompt(lines: JdLine[]): string {
  return lines.flatMap((l) => (l.kind === "heading" ? [] : [`R${l.n}${l.kind === "fact" ? " (job fact)" : ""}: ${l.text}`])).join("\n");
}

/**
 * The coverage report: the job facts first, each with the CV items that meet it; then the JD's outline, each
 * requirement followed by the CV items that cover it, or "missing". An item is quoted in full the first time
 * it is cited, and by its first words after that, so a long achievement does not repeat.
 */
export function coverageReport(markdown: string, cv: Cv): string {
  const outline = parseJd(markdown);
  const quoted = new Set<string>();
  const covers = (n: number, pad: string) =>
    (cv.coverage ?? [])
      .filter((c) => c.requirement === n)
      .flatMap((c) => c.bullets)
      .flatMap((ref) => {
        const item = coveringItem(cv, ref);
        if (!item) return [];
        const key = JSON.stringify(ref);
        const words = item.text.split(/\s+/);
        const text = quoted.has(key) && words.length > 8 ? `"${words.slice(0, 8).join(" ")}…"` : item.text;
        quoted.add(key);
        return [`${pad}  - Covered (${item.where}): ${text}`];
      });
  const out: string[] = [];
  // A plain first line read as the title is a guess, so the report names it; a "# Title" is the author's own mark (#22).
  if (outline[0]?.kind === "heading" && outline[0].plain)
    out.push(`Read as the job title (not counted as a requirement): ${outline[0].text}`, "");
  const facts = outline.filter((l) => l.kind === "fact");
  if (facts.length) out.push("## Job facts", "");
  for (const fact of facts) out.push(`- ${fact.text}`, ...covers(fact.n, ""));
  // Prose before the first heading is not a fact; the blank line keeps it out of the facts list.
  if (facts.length) out.push("");
  for (const line of outline) {
    if (line.kind === "fact") continue;
    if (line.kind === "heading") {
      if (out.length && out.at(-1) !== "") out.push("");
      out.push(`${"#".repeat(line.level)} ${line.text}`, "");
      continue;
    }
    const pad = "  ".repeat(line.depth);
    const items = covers(line.n, pad);
    out.push(`${pad}- ${line.text}`, ...(items.length ? items : [`${pad}  - missing`]));
  }
  return out.join("\n") + "\n";
}
