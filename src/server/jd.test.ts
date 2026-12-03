import { expect, test } from "bun:test";
import { strToU8, zipSync } from "fflate";
import { sampleCv } from "./fixtures";
import { coverageReport, docxToMarkdown, jdFileToMarkdown, parseJd, requirementsPrompt } from "./jd";

const MD = ["# Role", "The architect owns the repository.", "", "## Required skills", "- Aligning strategy", "  - Translating strategy into IT", "* Governance", "1. TOGAF"].join("\n");

test("parseJd keeps headings, list depth and prose, numbering the requirements in order", () => {
  expect(parseJd(MD)).toEqual([
    { kind: "heading", level: 1, text: "Role" },
    { kind: "requirement", depth: 0, text: "The architect owns the repository.", n: 1 },
    { kind: "heading", level: 2, text: "Required skills" },
    { kind: "requirement", depth: 0, text: "Aligning strategy", n: 2 },
    { kind: "requirement", depth: 1, text: "Translating strategy into IT", n: 3 },
    { kind: "requirement", depth: 0, text: "Governance", n: 4 },
    { kind: "requirement", depth: 0, text: "TOGAF", n: 5 },
  ]);
  expect(requirementsPrompt(parseJd("plain line\n\tother"))).toBe("R1: plain line\nR2: other");
});

const jdBytes = async () => new Uint8Array(await Bun.file("sources/Chief Enterprise Architect_JD.docx").arrayBuffer());

test("the sample JD docx keeps its bold section headings and their list items, in order", async () => {
  const md = docxToMarkdown(await jdBytes());
  expect(md).toContain("## Required skills:\n- Aligning strategy and business\n- Translating the strategy and public service missions into target IT\n");
  const general = md.split("\n## General experience required:\n")[1]!.split("\n\n")[0]!.split("\n");
  expect(general).toHaveLength(4);
  expect(general.every((l) => l.startsWith("- "))).toBe(true);
  expect(md.indexOf("## General experience required:")).toBeLessThan(md.indexOf("## Required skills:"));
  // A line break inside a paragraph starts a new line instead of gluing two words.
  expect(md).toContain("Duration: 11 months\nLocation: Namur, Belgium");
});

const paragraph = (inner: string, pPr = "") => `<w:p><w:pPr>${pPr}</w:pPr>${inner}</w:p>`;
const run = (text: string, bold = false) => `<w:r>${bold ? "<w:rPr><w:b/></w:rPr>" : ""}<w:t>${text}</w:t></w:r>`;
const item = (text: string, ilvl: number) => paragraph(run(text), `<w:numPr><w:ilvl w:val="${ilvl}"/><w:numId w:val="1"/></w:numPr>`);
const docx = (body: string) => zipSync({ "word/document.xml": strToU8(`<w:document><w:body>${body}</w:body></w:document>`) });

test("docx headings come from Heading styles or whole-bold paragraphs, nesting from the list level", () => {
  const md = docxToMarkdown(
    docx(paragraph(run("Title"), '<w:pStyle w:val="Heading1"/>') + paragraph(run("Skills", true)) + item("Strategy", 0) + item("Translating", 1) + paragraph(run("Mixed ", true) + run("prose"))),
  );
  expect(md).toBe("# Title\n\n## Skills\n- Strategy\n  - Translating\nMixed prose");
});

test("a file that is not .docx or .md, a corrupt .docx or an empty .md is an error", () => {
  expect(jdFileToMarkdown("jd.txt", strToU8("text"))).toBeInstanceOf(Error);
  expect(jdFileToMarkdown("jd.docx", strToU8("not a zip"))).toBeInstanceOf(Error);
  expect(jdFileToMarkdown("jd.md", strToU8("  \n"))).toBeInstanceOf(Error);
  expect(jdFileToMarkdown("jd.md", new Uint8Array([0xff, 0xfe, 0xfd]))).toBeInstanceOf(Error);
  expect(jdFileToMarkdown("JD.MD", strToU8(MD))).toBe(MD);
});

test("the coverage report follows the JD: every requirement once, with its bullets or missing", () => {
  // Claude's coverage repeats requirement 2, omits others and names one that does not exist.
  const cv = { ...sampleCv, coverage: [{ requirement: 2, bullets: [{ achievement: 0 }] }, { requirement: 2, bullets: [{ achievement: 3 }] }, { requirement: 99, bullets: [{ achievement: 1 }] }] };
  const report = coverageReport(MD, cv);
  const lines = report.split("\n");
  expect(lines.filter((l) => l.startsWith("#"))).toEqual(["# Role", "## Required skills"]);
  for (const r of parseJd(MD).filter((l) => l.kind === "requirement")) {
    expect(lines.filter((l) => l.trimStart() === `- ${r.text}`)).toHaveLength(1);
  }
  expect(report).toContain("- Aligning strategy\n  - Covered: Led Astro.");
  expect(report).toContain("  - Covered: Honoree of the Microsoft Circle of Excellence");
  expect(report).toContain("  - Translating strategy into IT\n    - missing");
  expect(report).not.toContain("As an MCS Consultant");
  expect(lines.filter((l) => l.trim() === "- missing")).toHaveLength(4);
});
