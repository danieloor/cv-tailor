import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { storedCv, type Cv } from "./cv";

// Every event the app records, named once. The server writes them and `bun run stats` reads them,
// so both import this list instead of typing the strings. Add your product's events here.
export const EVENT_TYPES = ["opened"] as const;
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
    at TEXT NOT NULL
  );`);
  db.exec(`CREATE TABLE IF NOT EXISTS generated_cvs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    jd TEXT NOT NULL,
    cv_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );`);
  return db;
}

export function recordEvent(db: Database, type: EventType, at = new Date()): void {
  db.query("INSERT INTO events (type, at) VALUES (?, ?)").run(type, at.toISOString());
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

export type CvSummary = { id: number; createdAt: string; title: string };
export type CvRecord = { id: number; createdAt: string; jd: string; cv: Cv };

/** Saves one generated CV for one JD. Every Generate press is a new row. */
export function saveCv(db: Database, jd: string, cv: Cv, at = new Date()): { id: number; createdAt: string } {
  const createdAt = at.toISOString();
  const row = db.query("INSERT INTO generated_cvs (jd, cv_json, created_at) VALUES (?, ?, ?) RETURNING id").get(jd, JSON.stringify(cv), createdAt) as { id: number };
  return { id: row.id, createdAt };
}

/** Generated CVs, newest first, titled by the JD's first line. */
export function listCvs(db: Database): CvSummary[] {
  const rows = db.query("SELECT id, created_at, jd FROM generated_cvs ORDER BY id DESC").all() as { id: number; created_at: string; jd: string }[];
  return rows.map((r) => ({ id: r.id, createdAt: r.created_at, title: (r.jd.trim().split("\n")[0] ?? "").trim().slice(0, 80) }));
}

export function getCv(db: Database, id: number): CvRecord | null {
  const r = db.query("SELECT id, created_at, jd, cv_json FROM generated_cvs WHERE id = ?").get(id) as { id: number; created_at: string; jd: string; cv_json: string } | null;
  return r && { id: r.id, createdAt: r.created_at, jd: r.jd, cv: storedCv(JSON.parse(r.cv_json)) };
}
