import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXPORTED, jdTitle, listApplications, listCvs, openDb, recordEvent, saveCv } from "./db";
import { sampleCv } from "./fixtures";

test("a CV's title is the JD's first line with letters, without object or control characters", () => {
  expect(jdTitle("Chief Enterprise Architect\nAbout us")).toBe("Chief Enterprise Architect");
  expect(jdTitle("￼\r\nEnterprise Architect")).toBe("Enterprise Architect");
  expect(jdTitle("\n   \n*** — ***\n2026\nLead Architect")).toBe("Lead Architect");
  expect(jdTitle("Lead￼\tArchitect\u0007​")).toBe("Lead Architect");
  expect(jdTitle("￼\n***")).toBe("");
});

test("Previous CVs and stats show the same readable title for a JD that starts with an embedded object", () => {
  const dir = mkdtempSync(join(tmpdir(), "db-test-"));
  const db = openDb(join(dir, "db.db"));
  try {
    const { id } = saveCv(db, "￼\r\nChief Enterprise Architect\r\nAbout us", sampleCv);
    recordEvent(db, EXPORTED, { cvId: id });
    expect(listCvs(db)[0]!.title).toBe("Chief Enterprise Architect");
    expect(listApplications(db)[0]!.title).toBe("Chief Enterprise Architect");
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
