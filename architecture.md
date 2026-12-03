# Architecture

## Stack
- Bun, TypeScript (strict), React + Vite, Hono on Bun, SQLite through `bun:sqlite`, `bun test`, `tsc --noEmit`.
- Why: the bootcamp's supported stack: same commands on Windows, macOS and Linux, already scaffolded by the kit's `stack/`.

## How it runs
- Install: `bun install`
- Develop: `bun run dev` (Vite UI with the API server beside it)
- Start (production mode): `bun run start`, reading the port from `PORT` (default 3000)
- Health: `GET /health` answers `200 ok` once the app is ready
- Test everything: `bun run check`. CI runs exactly this.
- The bet's command: `bun run stats`
- Generate reads the demo CV straight from `sources/` (unzipped with `fflate`, text from `word/document.xml`) on each request (the DOCX export reads the same file as its template); the file is never written.

## Shape
- Browser UI (`src/web/`) -> HTTP API (`src/server/app.ts`, routes under `/api`) -> SQLite file.
- Data lives in one SQLite file under `data/` (`DATA_DIR`), created on first start, never committed.
- Daniel's source CVs (the demo CV and past CVs) are committed under `sources/` as they are, contact details included (Daniel's decision); the repository is public. Tests may use them as fixtures.
- Generation runs Claude Code headless: the server spawns `claude -p` (Bun's process API, no shell), passes the prompt on stdin and reads JSON output. It uses Daniel's signed-in Claude Max subscription; there is no Anthropic SDK and no API key. One interface wraps it, and tests use a fake.
- The CV is held as structured data (sections -> entries -> bullets, each bullet with its sources); the web view, DOCX and PDF are renderings of it. `src/server/cv.ts` owns that shape: the type, its validator, the prompt text that describes it and the heading order (page-1 intro with Career Achievements and Areas of Expertise, one heading per role, then Education, Language skills, Personal details, Passions).
- `claude -p` is wrapped in `src/server/claude.ts` (`Claude`, with `claudeCli()` for the app and `fakeClaude()` for tests).
- `src/server/docx.ts` renders a CV as DOCX by filling the demo CV itself (Daniel's decision on #6: the export looks identical to the demo CV). Every other part of the package (styles, fonts, numbering, media, page settings) is copied as it is; in `word/document.xml` only the text of existing paragraphs changes, a longer list clones its last paragraph (a role's bullets go only into, and are only cloned from, paragraphs with the demo's bullet mark; its other paragraphs carry the summary), and a role is written into the demo's block for the same organisation (logo included) or into a copy of a role block without the logo. Its identity test fills the demo CV with its own content and gets every part back byte for byte except for exactly the page layout described below (footer, page break before the roles). No DOCX library is used: `fflate` unzips and rezips. The demo CV types its page footers ("Daniel Oor – Senior System Architect – Page N") into the body; the export removes them, together with the empty paragraphs around each (the demo's hand-made page breaks, which left mid-page gaps in a tailored CV), ends the body with an empty 1 pt paragraph (otherwise Word adds one after the final table, which can spill onto a blank last page), and adds a real Word footer in their formatting, "<name> – <the CV's title> – Page N" with a PAGE field, absent on page 1 as in the demo, and set 284 twips from the page edge so it fits inside the demo's 548-twip bottom margin and the text area keeps the demo's size (at the demo's unused 720 it cost about three lines per page). Its test asserts that this is the only difference from the demo package. The demo file in `sources/` is never changed. Page 1's banner is shapes and visible text, and its only picture is the photo (#7): the demo's banner picture (`word/media/image8.png`, which bakes in a fixed title) is replaced by a dark rectangle and a grey strip (`wps` shapes, colours measured on the picture) and the same picture cropped to the photo with `a:srcRect`; the PNG stays whole in the package, so its baked-in text is still in the media bytes but never shown. The seven blank paragraphs under it carry, as visible text in the right column with exact line heights that keep page 1's height, the name, phone, email and location from `sources/contact.json` (with ☎ ✉ ⌖ glyphs as icons) and the CV's `title`: Claude names the JD's role, and `titleFor` in `cv.ts` keeps it as it is when it already carries a level word anywhere (Chief, Head, Lead, Principal, Senior, Director, VP), else puts "Senior" in front; the footer carries the same title, so an ATS reads what a person sees. The "⚑ unsourced" marker is on screen only, never in the export. `GET /api/cvs/:id/docx` serves it as `CV-<id>.docx`, and the UI's Download DOCX button fetches it. Text in the profile, achievements, expertise, summaries and bullets marks key phrases as `**emphasis**`; the export writes them with the demo's own highlight formatting (bold, blue 0070C0) and the web view shows them bold. In the demo, the last Career Achievement, the Areas of Expertise graphic and the expertise items (separated by line breaks) and motto are one paragraph; the export keeps that paragraph last and writes each part into its own place. Page 1's blocks (profile, Career Achievements, Areas of Expertise) are tailored and fill the same space as the demo's, measured in lines because a page fills by lines: each block keeps the demo's number of paragraphs (or items), each paragraph aims at the lines of the demo paragraph in its place, and each right-column block's total must be within one line of the demo's, and the profile's at most one line shorter and never longer, because the fixed Career Summary below it must stay on page 1 (`PAGE1_LINES` in `cv.ts`). Lines are estimated as ceil(characters / characters per line), with characters per line calibrated per block on the demo's own paragraphs as LibreOffice sets them (for the profile, the lowest value that still reproduces the demo, so its estimate errs long); a test checks the estimate against the demo. The prompt states it; when Claude's CV misses it, Generate asks once to fix the named block, and if the answer still misses, Generate shows that error. The roles always start page 2: the export closes the table after page 1's row, adds an empty 1 pt paragraph marked "page break before" (a break run would leave page 2 blank, because the demo's page 1 is full), and opens a second table with the same settings for the rest; the identity test asserts this and the footer change as the only differences from the demo. Expertise labels and the motto are always highlighted whole, so `parseCv` drops emphasis marks inside them.
- `scripts/stats.ts` is the bet's command; it reads the events table.

## Data
- Source document: an uploaded CV file and its extracted text.
- Career item: a role, bullet, skill or figure with its provenance (which source document, or "added by Daniel" with a date).
- Job description: the pasted text and its key terms.
- Generated CV (read through `storedCv` in `cv.ts`, so rows saved before a field existed get it empty and still open and export): one per JD, versioned; today the `generated_cvs` table (`jd`, `cv_json`, `created_at`) holds one row per Generate press, unversioned; each bullet links to sources or is flagged, with the approve/reject decision.
- Application: an exported CV, with interviewed yes/no.
- Fit assessment: 1–10 score, reasoning, covered and missing terms.

## Boundaries
- No API keys. If `claude` is missing or not signed in, the app still starts and Generate explains what to do. Any future setting comes from `.env`, never committed, listed in `.env.example`.
- `claude -p` shares the subscription's usage limits with coding sessions and the factory; when a limit is hit, Generate shows that error.
- If the model call fails, Generate shows the error and keeps the pasted JD; nothing is saved half-done.
- Local only, single user on localhost: no auth.

## Decisions deferred
- How career items are matched to a JD once all 13 CVs are loaded (keyword match first; embeddings only if that fails Phase 2's acceptance).
- The PDF library: chosen in the phase that needs it, with the parse check as the judge.
