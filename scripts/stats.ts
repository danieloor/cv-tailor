// `bun run stats`: prints the PRD's bet signal, one line per application (an exported CV) with
// whether it got an interview, then the totals. It prints the same totals line whether or not any
// data exists yet (zeros on a fresh clone). It reads the events table through listApplications.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { listApplications, openDb } from "../src/server/db";
import { statsReport } from "../src/server/stats";

const path = join(process.env.DATA_DIR ?? "data", "app.db");
let apps: ReturnType<typeof listApplications> = [];
if (existsSync(path)) {
  const db = openDb(path);
  apps = listApplications(db);
  db.close();
}
console.log(statsReport(apps));
