import { expect, test } from "bun:test";
import { strToU8, zipSync } from "fflate";
import { coveringItem } from "./cv";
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
  expect(requirementsPrompt(parseJd("- plain line\n\tother"))).toBe("R1: plain line\nR2: other");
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
  expect(parseJd(md).find((l) => l.text === "Duration: 11 months")?.kind).toBe("fact");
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
  expect(report).toContain("- Aligning strategy\n  - Covered (Career Achievements, item 1): Led Astro.");
  expect(report).toContain("  - Covered (Career Achievements, item 4): Honoree of the Microsoft Circle of Excellence");
  expect(report).toContain("  - Translating strategy into IT\n    - missing");
  expect(report).not.toContain("As an MCS Consultant");
  expect(lines.filter((l) => l.trim() === "- missing")).toHaveLength(4);
});

const FACTS_MD = ["Duration: 11 months", "Languages: French & English", "The architect owns the repository.", "## Skills", "- Aligning strategy", "Note: a requirement", "- Governance"].join("\n");

test("'Key: value' lines before the first heading are job facts; the same shape under a heading stays a requirement", () => {
  expect(parseJd(FACTS_MD)).toEqual([
    { kind: "fact", text: "Duration: 11 months", n: 1 },
    { kind: "fact", text: "Languages: French & English", n: 2 },
    { kind: "requirement", depth: 0, text: "The architect owns the repository.", n: 3 },
    { kind: "heading", level: 2, text: "Skills" },
    { kind: "requirement", depth: 0, text: "Aligning strategy", n: 4 },
    { kind: "requirement", depth: 0, text: "Note: a requirement", n: 5 },
    { kind: "requirement", depth: 0, text: "Governance", n: 6 },
  ]);
  expect(requirementsPrompt(parseJd(FACTS_MD))).toStartWith("R1 (job fact): Duration: 11 months\nR2 (job fact): ");
});

test("the report opens with the job facts, met or not, and credits any part of the CV, quoting each item once", () => {
  const cv = {
    ...sampleCv,
    languages: ["French: Bilingual", "English: Bilingual"],
    coverage: [
      { requirement: 2, bullets: [{ language: 0 }, { language: 1 }] },
      { requirement: 3, bullets: [{ profile: 0 }, { achievement: 0 }] },
      { requirement: 4, bullets: [{ expertise: 0 }, { achievement: 0 }] },
    ],
  };
  const report = coverageReport(FACTS_MD, cv);
  expect(report).toStartWith(
    "## Job facts\n\n- Duration: 11 months\n- Languages: French & English\n  - Covered (Language skills): French: Bilingual\n  - Covered (Language skills): English: Bilingual\n\n- The architect owns",
  );
  expect(report).toContain("- The architect owns the repository.\n  - Covered (Profile, paragraph 1): Architect with 30 years of experience.");
  expect(report).toContain("  - Covered (Areas of Expertise: Bridging Business and IT): Bridging Business and IT: Both audiences.");
  const astro = coveringItem(cv, { achievement: 0 })!.text;
  expect(report.split(astro)).toHaveLength(2);
  expect(report).toContain(`  - Covered (Career Achievements, item 1): "${astro.split(" ").slice(0, 8).join(" ")}…"`);
  const lines = report.split("\n");
  for (const r of parseJd(FACTS_MD)) {
    if (r.kind !== "heading") expect(lines.filter((l) => l.trimStart() === `- ${r.text}`)).toHaveLength(1);
  }
  expect(lines.filter((l) => l.trim() === "- missing")).toHaveLength(2);
});

test("a pasted JD without headings: only its leading 'Key: value' lines are facts, a later one stays a requirement", () => {
  const pasted = ["Role: Chief Enterprise Architect", "Duration: 11 months", "Location: Namur, Belgium", "The architect owns the repository.", "Architecture governance: principles, standards and patterns"].join("\n");
  expect(parseJd(pasted).map((l) => l.kind)).toEqual(["fact", "fact", "fact", "requirement", "requirement"]);
  expect(coverageReport(pasted, sampleCv)).toContain("- Architecture governance: principles, standards and patterns\n  - missing");
});

test("one title line may come before the job facts; a second line that is not 'Key: value' ends them", () => {
  const facts = ["Role: Chief Enterprise Architect", "Duration: 11 months", "Location: Namur, Belgium"];
  for (const title of ["# Chief Enterprise Architect", "Chief Enterprise Architect"]) {
    const kinds = parseJd([title, ...facts, "The architect owns the repository.", "Architecture governance: principles, standards and patterns"].join("\n")).map((l) => l.kind);
    expect(kinds).toEqual(["heading", "fact", "fact", "fact", "requirement", "requirement"]);
  }
  expect(parseJd(["# Title", "Intro prose", ...facts].join("\n")).map((l) => l.kind)).toEqual(["heading", "requirement", "requirement", "requirement", "requirement"]);
});

test("a pasted plain title line is read as a heading, like '# Title' (#22)", () => {
  const md = ["Chief Enterprise Architect", "Duration: 11 months", "", "- Leads architecture"].join("\n");
  expect(parseJd(md)).toEqual([
    { kind: "heading", level: 1, text: "Chief Enterprise Architect", plain: true },
    { kind: "fact", text: "Duration: 11 months", n: 1 },
    { kind: "requirement", depth: 0, text: "Leads architecture", n: 2 },
  ]);
  expect(requirementsPrompt(parseJd(md))).not.toContain("Chief");
  expect(coverageReport(md, sampleCv)).not.toContain("- Chief Enterprise Architect");
  // A sentence or a list item on the first line is not a title.
  expect(parseJd("The architect owns the enterprise repository.")).toEqual([{ kind: "requirement", depth: 0, text: "The architect owns the enterprise repository.", n: 1 }]);
  expect(parseJd("- Chief Enterprise Architect")).toEqual([{ kind: "requirement", depth: 0, text: "Chief Enterprise Architect", n: 1 }]);
});

test("a blank line ends the job facts: a 'Key: value' line after it is a requirement", () => {
  const md = ["Role: Chief Enterprise Architect", "Duration: 11 months", "", "Architecture governance: principles, standards and patterns"].join("\n");
  expect(parseJd(md).map((l) => l.kind)).toEqual(["fact", "fact", "requirement"]);
  expect(coverageReport(md, sampleCv)).toContain("- Architecture governance: principles, standards and patterns\n  - missing");
  // A blank line between the title and the facts does not end them.
  expect(parseJd("# Chief Enterprise Architect\n\nRole: X\nDuration: 11 months").map((l) => l.kind)).toEqual(["heading", "fact", "fact"]);
});

test("the coverage report names a plain first line it read as the title, but not a '# Title' or a requirement (#22)", () => {
  const label = "Read as the job title (not counted as a requirement): ";
  expect(coverageReport("Chief Enterprise Architect\n- Leads architecture", sampleCv)).toStartWith(`${label}Chief Enterprise Architect\n`);
  expect(coverageReport("# Chief Enterprise Architect\n- Leads architecture", sampleCv)).not.toContain(label);
  expect(coverageReport("The architect owns the repository.\n- Leads architecture", sampleCv)).not.toContain(label);
});

test("an embedded Word object before the title is blank, so the real title is read (#22)", () => {
  const md = ["￼", "", "Chief Enterprise Architect", "Duration: 11 months", "", "- Leads architecture"].join("\n");
  expect(parseJd(md)).toEqual([
    { kind: "heading", level: 1, text: "Chief Enterprise Architect", plain: true },
    { kind: "fact", text: "Duration: 11 months", n: 1 },
    { kind: "requirement", depth: 0, text: "Leads architecture", n: 2 },
  ]);
  expect(coverageReport(md, sampleCv)).toStartWith("Read as the job title (not counted as a requirement): Chief Enterprise Architect\n");
});

test("'#Title' without a space, or a Word object on the title's line, is a plain title named without them (#22)", () => {
  for (const first of ["#Chief Enterprise Architect", "￼Chief Enterprise Architect"]) {
    const md = `${first}\n- Leads architecture`;
    expect(parseJd(md)[0]).toEqual({ kind: "heading", level: 1, text: "Chief Enterprise Architect", plain: true });
    expect(coverageReport(md, sampleCv)).toStartWith("Read as the job title (not counted as a requirement): Chief Enterprise Architect\n");
  }
});

test("a first line over 12 words is prose, not a title (#22)", () => {
  const line = "Own the enterprise architecture repository and its standards across every business unit worldwide";
  expect(line.split(" ")).toHaveLength(13);
  expect(parseJd(line)).toEqual([{ kind: "requirement", depth: 0, text: line, n: 1 }]);
});
