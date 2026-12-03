import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXPORTED, jdTitle, listApplications, listCvs, openDb, recordEvent, saveCv } from "./db";
import { sampleCv } from "./fixtures";

test("an untitled CV's fallback title is the JD's first line with letters, without object or control characters", () => {
  expect(jdTitle("Chief Enterprise Architect\nAbout us")).toBe("Chief Enterprise Architect");
  expect(jdTitle("￼\r\nEnterprise Architect")).toBe("Enterprise Architect");
  expect(jdTitle("\n   \n*** — ***\n2026\nLead Architect")).toBe("Lead Architect");
  expect(jdTitle("Lead￼\tArchitect\u0007​")).toBe("Lead Architect");
  expect(jdTitle("￼\n***")).toBe("");
});

test("the fallback title drops Markdown marks at the start of the line", () => {
  expect(jdTitle("# Senior Architect")).toBe("Senior Architect");
  expect(jdTitle("## Job Description")).toBe("Job Description");
  for (const mark of ["- ", "* ", "+ ", "> ", "1. ", "> - "]) expect(jdTitle(`${mark}Lead Architect`)).toBe("Lead Architect");
  expect(jdTitle("**Senior Architect**")).toBe("Senior Architect");
  expect(jdTitle("1. **Lead** dev")).toBe("Lead dev");
});

function withDb(run: (db: ReturnType<typeof openDb>) => void) {
  const dir = mkdtempSync(join(tmpdir(), "db-test-"));
  const db = openDb(join(dir, "db.db"));
  try {
    run(db);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

const titles = (db: ReturnType<typeof openDb>) => [listCvs(db)[0]!.title, listApplications(db)[0]!.title];

test("Previous CVs and stats show a CV's own title (the JD's role)", () =>
  withDb((db) => {
    const { id } = saveCv(db, "￼\n# Job Description\nWe need someone", { ...sampleCv, title: "Senior Enterprise Architect" });
    recordEvent(db, EXPORTED, { cvId: id });
    expect(titles(db)).toEqual(["Senior Enterprise Architect", "Senior Enterprise Architect"]);
  }));

test("a CV's own title is shown without object or control characters", () =>
  withDb((db) => {
    const { id } = saveCv(db, "Some JD", { ...sampleCv, title: "￼Senior Architect" });
    recordEvent(db, EXPORTED, { cvId: id });
    expect(titles(db)).toEqual(["Senior Architect", "Senior Architect"]);
  }));

test("a CV saved without a title shows the JD's cleaned first line with letters in both places", () =>
  withDb((db) => {
    const { title: _, ...untitled } = sampleCv;
    const { id } = saveCv(db, "￼\r\n## Chief Enterprise Architect\r\nAbout us", untitled as typeof sampleCv);
    recordEvent(db, EXPORTED, { cvId: id });
    expect(titles(db)).toEqual(["Chief Enterprise Architect", "Chief Enterprise Architect"]);
  }));
