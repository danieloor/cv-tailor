import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { storedCv, type Cv } from "./cv";
import { withoutInvisible } from "./jd";

// Every event the app records, named once. The server writes them and `bun run stats` reads them,
// so both import this list instead of typing the strings. Add your product's events here.
// "exported": a CV was downloaded (it is then an application); "interviewed": Daniel marked it as interviewed.
export const EVENT_TYPES = ["opened", "exported", "interviewed"] as const;
export type EventType = (typeof EVENT_TYPES)[number];

// One SQLite file holds the app's data. Tables are created here, and schema changes
// are additive: add a table or a column, never drop or rename one.
export function openDb(path: string): Database {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path, { create: true });
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec(`CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL,
    at TEXT NOT NULL,
    cv_id INTEGER
  );`);
  // Databases created before events carried a CV get the column added.
  const cols = db.query("PRAGMA table_info(events)").all() as { name: string }[];
  if (!cols.some((c) => c.name === "cv_id")) db.exec("ALTER TABLE events ADD COLUMN cv_id INTEGER;");
  db.exec(`CREATE TABLE IF NOT EXISTS generated_cvs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    jd TEXT NOT NULL,
    cv_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );`);
  return db;
}

export function recordEvent(db: Database, type: EventType, { at = new Date(), cvId }: { at?: Date; cvId?: number } = {}): void {
  db.query("INSERT INTO events (type, at, cv_id) VALUES (?, ?, ?)").run(type, at.toISOString(), cvId ?? null);
}

/** How many events of each type were recorded. Types with none still appear, with 0. */
export function countEvents(db: Database): Record<EventType, number> {
  const counts = Object.fromEntries(EVENT_TYPES.map((t) => [t, 0])) as Record<EventType, number>;
  const rows = db.query("SELECT type, COUNT(*) AS n FROM events GROUP BY type").all() as { type: string; n: number }[];
  for (const row of rows) {
    if ((EVENT_TYPES as readonly string[]).includes(row.type)) counts[row.type as EventType] = row.n;
  }
  return counts;
}

export const [, EXPORTED, INTERVIEWED] = EVENT_TYPES;

/**
 * A saved CV's title in Previous CVs and stats, derived when shown so CVs saved earlier get it too:
 * the CV's own title (the JD's role, as on the banner) when it has one, else the JD's first line that
 * has letters (CVs generated before #3 have no title). Either is cleaned by `readable`.
 */
export const savedTitle = (cvTitle: string | null, jd: string) => jdTitle(`${cvTitle ?? ""}\n${jd}`);

/** The first line of `text` that has letters once `readable`; "" when none has. */
export function jdTitle(text: string): string {
  return text.split("\n").map(readable).find((line) => /\p{L}/u.test(line))?.slice(0, 80) ?? "";
}

/**
 * A line without object (U+FFFC, e.g. an embedded Word object), replacement or other control or format
 * characters, leading Markdown marks (#, -, *, +, >, "1.") or emphasis asterisks.
 */
const readable = (line: string) =>
  withoutInvisible(line)
    .trim()
    .replace(/^(?:[#>*+-]+\s+|\d+[.)]\s+)+/, "")
    .replace(/\*+/g, "")
    .replace(/\s+/g, " ")
    .trim();

export type CvSummary = { id: number; createdAt: string; title: string; applied: boolean; interviewed: boolean };
export type CvRecord = { id: number; createdAt: string; jd: string; cv: Cv };
/** An exported CV. However often it is downloaded, it is one application, dated by its first download. */
export type Application = { cvId: number; date: string; title: string; interviewed: boolean };

// Per CV: its first export and whether it was ever marked interviewed. Joined to generated_cvs below.
const OUTCOMES = `SELECT cv_id,
    MIN(CASE WHEN type = $exported THEN at END) AS exported_at,
    MAX(type = $interviewed) AS interviewed
  FROM events WHERE cv_id IS NOT NULL GROUP BY cv_id`;
const outcomeParams = { $exported: EXPORTED, $interviewed: INTERVIEWED };

/** Saves one generated CV for one JD. Every Generate press is a new row. */
export function saveCv(db: Database, jd: string, cv: Cv, at = new Date()): { id: number; createdAt: string } {
  const createdAt = at.toISOString();
  const row = db.query("INSERT INTO generated_cvs (jd, cv_json, created_at) VALUES (?, ?, ?) RETURNING id").get(jd, JSON.stringify(cv), createdAt) as { id: number };
  return { id: row.id, createdAt };
}

/** Generated CVs, newest first, titled by `savedTitle`, with whether each was applied with and interviewed for. */
export function listCvs(db: Database): CvSummary[] {
  return summaries(db, "");
}

function summaries(db: Database, where: string, params: Record<string, number> = {}): CvSummary[] {
  const rows = db
    .query(`SELECT g.id, g.created_at, g.jd, json_extract(g.cv_json, '$.title') AS title, o.exported_at, o.interviewed FROM generated_cvs g LEFT JOIN (${OUTCOMES}) o ON o.cv_id = g.id ${where} ORDER BY g.id DESC`)
    .all({ ...outcomeParams, ...params }) as { id: number; created_at: string; jd: string; title: string | null; exported_at: string | null; interviewed: number | null }[];
  return rows.map((r) => ({ id: r.id, createdAt: r.created_at, title: savedTitle(r.title, r.jd), applied: r.exported_at != null, interviewed: r.interviewed === 1 }));
}

/** Exported CVs, oldest application first. */
export function listApplications(db: Database): Application[] {
  const rows = db
    .query(`SELECT g.id, g.jd, json_extract(g.cv_json, '$.title') AS title, o.exported_at, o.interviewed FROM generated_cvs g JOIN (${OUTCOMES}) o ON o.cv_id = g.id WHERE o.exported_at IS NOT NULL ORDER BY o.exported_at`)
    .all(outcomeParams) as { id: number; jd: string; title: string | null; exported_at: string; interviewed: number }[];
  return rows.map((r) => ({ cvId: r.id, date: r.exported_at.slice(0, 10), title: savedTitle(r.title, r.jd), interviewed: r.interviewed === 1 }));
}

/** Marks an exported CV as interviewed (again is a no-op). Null when there is no such CV; "not_applied" when it was never downloaded. */
export function markInterviewed(db: Database, id: number): CvSummary | null | "not_applied" {
  const [cv] = summaries(db, "WHERE g.id = $id", { $id: id });
  if (!cv) return null;
  if (!cv.applied) return "not_applied";
  if (!cv.interviewed) recordEvent(db, INTERVIEWED, { cvId: id });
  return { ...cv, interviewed: true };
}

export function getCv(db: Database, id: number): CvRecord | null {
  const r = db.query("SELECT id, created_at, jd, cv_json FROM generated_cvs WHERE id = ?").get(id) as { id: number; created_at: string; jd: string; cv_json: string } | null;
  return r && { id: r.id, createdAt: r.created_at, jd: r.jd, cv: storedCv(JSON.parse(r.cv_json)) };
}
