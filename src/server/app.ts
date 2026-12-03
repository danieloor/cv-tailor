import { Hono } from "hono";
import type { Database } from "bun:sqlite";
import type { Claude } from "./claude";
import { countEvents, EXPORTED, getCv, listCvs, markInterviewed, recordEvent, saveCv } from "./db";
import { renderDocx } from "./docx";
import { generateCv } from "./generate";
import { coverageReport, jdFileToMarkdown } from "./jd";
import type { SourceCv } from "./sourceCv";

export type AppDeps = {
  claude: Claude;
  /** The source CV the generator rewrites; read per request so a missing file is an error, not a crash at startup. */
  sourceCv: () => Promise<SourceCv>;
};

// The API. Every route the UI calls lives under /api. /health answers once the app can serve.
export function createApp(db: Database, deps: AppDeps): Hono {
  const app = new Hono();
  app.get("/health", (c) => c.text("ok"));
  app.get("/api/events/count", (c) => c.json(countEvents(db)));

  // An uploaded JD (.docx or .md) as Markdown for the textarea; nothing is saved.
  app.post("/api/jd/file", async (c) => {
    const file = (await c.req.parseBody().catch(() => ({}) as Record<string, unknown>))["file"];
    if (!(file instanceof File)) return c.json({ error: "bad_request", message: "Choose a .docx or .md file." }, 400);
    const markdown = jdFileToMarkdown(file.name, new Uint8Array(await file.arrayBuffer()));
    if (markdown instanceof Error) return c.json({ error: "bad_request", message: markdown.message }, 400);
    return c.json({ markdown });
  });

  app.post("/api/cvs", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const jd = typeof body.jd === "string" ? body.jd.trim() : "";
    if (!jd) return c.json({ error: "bad_request", message: "Paste a job description first." }, 400);
    let source;
    try {
      source = await deps.sourceCv();
    } catch (e) {
      return c.json({ error: "failed", message: `Could not read the source CV: ${(e as Error).message}` }, 500);
    }
    const result = await generateCv(deps.claude, source, jd);
    if (!result.ok) {
      const status = result.kind === "not_installed" || result.kind === "not_signed_in" ? 503 : 502;
      return c.json({ error: result.kind, message: result.message }, status);
    }
    const saved = saveCv(db, jd, result.cv);
    return c.json({ ...saved, jd, cv: result.cv }, 201);
  });
  app.get("/api/cvs", (c) => c.json(listCvs(db)));
  app.get("/api/cvs/:id", (c) => {
    const record = getCv(db, Number(c.req.param("id")));
    return record ? c.json(record) : c.json({ error: "not_found", message: "No such CV." }, 404);
  });
  app.get("/api/cvs/:id/docx", async (c) => {
    const record = getCv(db, Number(c.req.param("id")));
    if (!record) return c.json({ error: "not_found", message: "No such CV." }, 404);
    let bytes;
    try {
      bytes = renderDocx(record.cv, await deps.sourceCv());
    } catch (e) {
      return c.json({ error: "failed", message: `Could not build the DOCX: ${(e as Error).message}` }, 500);
    }
    try {
      recordEvent(db, EXPORTED, { cvId: record.id }); // the download is an application
    } catch (e) {
      console.error("Could not record the export event:", e);
    }
    return c.body(bytes, 200, {
      "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "content-disposition": `attachment; filename="CV-${record.id}.docx"`,
    });
  });
  app.get("/api/cvs/:id/coverage", (c) => {
    const record = getCv(db, Number(c.req.param("id")));
    if (!record) return c.json({ error: "not_found", message: "No such CV." }, 404);
    if (record.cv.coverage === undefined) {
      return c.json({ error: "no_coverage", message: "This CV was generated before coverage was recorded; generate it again." }, 409);
    }
    return c.body(coverageReport(record.jd, record.cv), 200, {
      "content-type": "text/markdown; charset=utf-8",
      "content-disposition": `attachment; filename="coverage-${record.id}.md"`,
    });
  });
  app.post("/api/cvs/:id/interviewed", (c) => {
    const result = markInterviewed(db, Number(c.req.param("id")));
    if (result === null) return c.json({ error: "not_found", message: "No such CV." }, 404);
    if (result === "not_applied") return c.json({ error: "not_applied", message: "Download this CV before marking it as interviewed." }, 409);
    return c.json(result);
  });
  return app;
}
