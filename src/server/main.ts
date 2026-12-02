import { join } from "node:path";
import { serveStatic } from "hono/bun";
import { createApp } from "./app";
import { claudeCli } from "./claude";
import { openDb } from "./db";
import { DEMO_CV_NAME, DEMO_CV_PATH, readSourceCv } from "./sourceCv";

// Production mode: one process serves the API and the built UI from dist/.
const port = Number(process.env.PORT ?? 3000);
const dataDir = process.env.DATA_DIR ?? "data";
const db = openDb(join(dataDir, "app.db"));
const app = createApp(db, {
  claude: claudeCli(),
  sourceCv: () => readSourceCv(DEMO_CV_PATH, DEMO_CV_NAME),
});
app.use("/*", serveStatic({ root: "./dist" }));
app.get("*", serveStatic({ path: "./dist/index.html" }));

Bun.serve({ port, hostname: "127.0.0.1", fetch: app.fetch });
console.log(`App on http://127.0.0.1:${port}`);
