import { Hono } from "hono";
import type { Database } from "bun:sqlite";
import type { Claude } from "./claude";
import { countEvents, getCv, listCvs, saveCv } from "./db";
import { renderDocx } from "./docx";
import { generateCv } from "./generate";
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
      bytes = await renderDocx(record.cv, (await deps.sourceCv()).images);
    } catch (e) {
      return c.json({ error: "failed", message: `Could not build the DOCX: ${(e as Error).message}` }, 500);
    }
    return c.body(bytes, 200, {
      "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "content-disposition": `attachment; filename="CV-${record.id}.docx"`,
    });
  });
  return app;
}
