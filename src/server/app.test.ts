import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database } from "bun:sqlite";
import { createApp } from "./app";
import { fakeClaude, type Claude } from "./claude";
import { cvHeadings, FIXED_SECTIONS, type Cv } from "./cv";
import { Database as Sqlite } from "bun:sqlite";
import { listApplications, listCvs, openDb, recordEvent, saveCv } from "./db";
import { sampleCv, sampleReply } from "./fixtures";
import { DEMO_CV_PATH, readSourceCv } from "./sourceCv";

// The real demo CV: the DOCX export needs its package as the template.
const demo = readSourceCv(DEMO_CV_PATH, "demo");
const source = async () => ({ ...(await demo), paragraphs: ["Career Achievements"] });
const appWith = (claude: Claude, on = db) => createApp(on, { claude, sourceCv: source });
const okClaude = fakeClaude({ ok: true, text: "```json\n" + JSON.stringify(sampleReply) + "\n```" });
const generate = (app: ReturnType<typeof createApp>, jd = "Chief Enterprise Architect\nmore") =>
  app.request("/api/cvs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jd }) });

let dir: string;
let db: Database;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "app-test-"));
  db = openDb(join(dir, "app.db"));
});

afterEach(() => {
  db.close(); // close before deleting: Windows refuses to delete an open file
  rmSync(dir, { recursive: true, force: true });
});

test("health answers ok", async () => {
  const res = await appWith(okClaude).request("/health");
  expect(res.status).toBe(200);
  expect(await res.text()).toBe("ok");
});

test("events are counted by type, with zeros for types not seen", async () => {
  expect(await (await appWith(okClaude).request("/api/events/count")).json()).toEqual({ opened: 0, exported: 0, interviewed: 0 });
  recordEvent(db, "opened");
  recordEvent(db, "opened");
  expect(await (await appWith(okClaude).request("/api/events/count")).json()).toEqual({ opened: 2, exported: 0, interviewed: 0 });
});

test("stats prints the same format with no database at all", () => {
  const empty = mkdtempSync(join(tmpdir(), "stats-test-"));
  try {
    const p = Bun.spawnSync(["bun", "scripts/stats.ts"], { env: { ...process.env, DATA_DIR: empty }, stdout: "pipe" });
    expect(p.stdout.toString().trim()).toBe("applications: 0  interviews: 0");
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});

test("generate returns a CV whose headings follow the demo CV's order", async () => {
  const res = await generate(appWith(okClaude));
  expect(res.status).toBe(201);
  const { cv } = await res.json();
  const headings = cvHeadings(cv);
  expect(headings[0]).toBe(FIXED_SECTIONS[0]);
  expect(headings.slice(-4)).toEqual([...FIXED_SECTIONS.slice(1)]);
  expect(headings.slice(1, -4)).toEqual(["Senior Solution Architect (Jan – Aug 2026)", "Captain at Belgian Air Force"]);
});

test("a generated CV is still listed after a restart", async () => {
  expect((await generate(appWith(okClaude))).status).toBe(201);
  db.close();
  db = openDb(join(dir, "app.db"));
  const list = await (await appWith(okClaude).request("/api/cvs")).json();
  expect(list).toHaveLength(1);
  expect(list[0].title).toBe("Chief Enterprise Architect");
  const record = await (await appWith(okClaude).request(`/api/cvs/${list[0].id}`)).json();
  expect(record.cv).toEqual(sampleCv);
});

for (const kind of ["not_installed", "not_signed_in"] as const) {
  test(`${kind} answers 503 with its message and saves nothing`, async () => {
    const res = await generate(appWith(fakeClaude({ ok: false, kind, message: "Claude Code isn't ..." })));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: kind, message: "Claude Code isn't ..." });
    expect(listCvs(db)).toEqual([]);
  });
}

test("a reply that is not JSON answers 502 and saves nothing", async () => {
  const res = await generate(appWith(fakeClaude({ ok: true, text: "Sure! Here is your CV." })));
  expect(res.status).toBe(502);
  expect((await res.json()).error).toBe("failed");
  expect(listCvs(db)).toEqual([]);
});

test("an empty JD is refused", async () => {
  expect((await generate(appWith(okClaude), "  ")).status).toBe(400);
});

test("a saved CV downloads as a DOCX attachment; an unknown id is a 404", async () => {
  const app = appWith(okClaude);
  const { id } = await (await generate(app)).json();
  const res = await app.request(`/api/cvs/${id}/docx`);
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  expect(res.headers.get("content-disposition")).toBe(`attachment; filename="CV-${id}.docx"`);
  expect(new Uint8Array(await res.arrayBuffer()).slice(0, 2)).toEqual(Uint8Array.from([0x50, 0x4b])); // a zip package
  const missing = await app.request(`/api/cvs/${id + 1}/docx`);
  expect(missing.status).toBe(404);
});

test("a source CV that cannot be read makes the DOCX download a 500 with the reason", async () => {
  const app = createApp(db, { claude: okClaude, sourceCv: source });
  const { id } = await (await generate(app)).json();
  const broken = createApp(db, { claude: okClaude, sourceCv: () => Promise.reject(new Error("gone")) });
  const res = await broken.request(`/api/cvs/${id}/docx`);
  expect(res.status).toBe(500);
  expect((await res.json()).message).toContain("gone");
});

test("a CV saved before profile, expertise and title existed still opens and exports", async () => {
  const { intro, title: _, ...rest } = sampleCv;
  const old = { ...rest, intro: { careerAchievements: intro.careerAchievements } };
  const { id } = saveCv(db, "Old JD", old as unknown as Cv);
  const app = appWith(okClaude);
  const opened = await (await app.request(`/api/cvs/${id}`)).json();
  expect(opened.cv.intro.expertise).toEqual({ items: [], motto: "" });
  expect(opened.cv.intro.profile).toEqual([]);
  const res = await app.request(`/api/cvs/${id}/docx`);
  expect(res.status).toBe(200);
});

const upload = (app: ReturnType<typeof createApp>, name: string, bytes: Uint8Array) => {
  const form = new FormData();
  form.append("file", new File([bytes as BlobPart], name));
  return app.request("/api/jd/file", { method: "POST", body: form });
};

test("an uploaded JD comes back as Markdown; a refused file is a 400 and saves nothing", async () => {
  const app = appWith(okClaude);
  const docx = new Uint8Array(await Bun.file("sources/Chief Enterprise Architect_JD.docx").arrayBuffer());
  const ok = await upload(app, "Chief Enterprise Architect_JD.docx", docx);
  expect(ok.status).toBe(200);
  expect(typeof (await ok.json()).markdown).toBe("string");
  const bad = await upload(app, "jd.pdf", docx);
  expect(bad.status).toBe(400);
  expect((await bad.json()).error).toBe("bad_request");
  expect(listCvs(db)).toEqual([]);
});

test("a generated CV's coverage report downloads as Markdown; an old CV is a 409, an unknown one a 404", async () => {
  const reply = { ...sampleReply, coverage: [{ requirement: 1, bullets: [{ achievement: 0 }] }] };
  const app = appWith(fakeClaude({ ok: true, text: JSON.stringify(reply) }));
  const { id } = await (await generate(app, "## Skills\n- Leading programmes\n- Water industry")).json();
  const res = await app.request(`/api/cvs/${id}/coverage`);
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
  expect(res.headers.get("content-disposition")).toBe(`attachment; filename="coverage-${id}.md"`);
  const report = await res.text();
  expect(report).toContain("- Leading programmes\n  - Covered (Career Achievements, item 1): Led Astro.");

  const { coverage: _, ...old } = sampleCv;
  const before = saveCv(db, "Old JD", old);
  const refused = await app.request(`/api/cvs/${before.id}/coverage`);
  expect(refused.status).toBe(409);
  expect((await refused.json()).error).toBe("no_coverage");
  expect((await app.request("/api/cvs/9999/coverage")).status).toBe(404);
});

test("a database from before events carried a CV gets the cv_id column", () => {
  const old = join(dir, "old.db");
  const raw = new Sqlite(old, { create: true });
  raw.exec("CREATE TABLE events (id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, at TEXT NOT NULL);");
  raw.close();
  const migrated = openDb(old);
  try {
    const cols = (migrated.query("PRAGMA table_info(events)").all() as { name: string }[]).map((c) => c.name);
    expect(cols).toContain("cv_id");
  } finally {
    migrated.close();
  }
});

test("downloading a CV makes it one application, however often it is downloaded", async () => {
  const app = appWith(okClaude);
  const { id } = await (await generate(app)).json();
  expect(listApplications(db)).toEqual([]);
  expect((await app.request(`/api/cvs/${id}/docx`)).status).toBe(200);
  expect((await app.request(`/api/cvs/${id}/docx`)).status).toBe(200);
  const apps = listApplications(db);
  expect(apps).toHaveLength(1);
  expect(apps[0]).toMatchObject({ cvId: id, title: "Chief Enterprise Architect", interviewed: false });
  expect(listCvs(db)[0]).toMatchObject({ id, applied: true, interviewed: false });
});

test("marking interviewed needs a download first and then flips the CV's line", async () => {
  const app = appWith(okClaude);
  const { id } = await (await generate(app)).json();
  const mark = () => app.request(`/api/cvs/${id}/interviewed`, { method: "POST" });
  expect((await mark()).status).toBe(409);
  await app.request(`/api/cvs/${id}/docx`);
  const res = await mark();
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ id, applied: true, interviewed: true });
  expect((await mark()).status).toBe(200);
  expect(listApplications(db)).toMatchObject([{ cvId: id, interviewed: true }]);
  expect(listCvs(db)[0]).toMatchObject({ applied: true, interviewed: true });
  expect((await app.request(`/api/cvs/${id + 1}/interviewed`, { method: "POST" })).status).toBe(404);
});

test("a failed export event still serves the DOCX", async () => {
  const app = appWith(okClaude);
  const { id } = await (await generate(app)).json();
  db.exec("DROP TABLE events;");
  const error = console.error;
  console.error = () => {};
  try {
    expect((await app.request(`/api/cvs/${id}/docx`)).status).toBe(200);
  } finally {
    console.error = error;
  }
});
