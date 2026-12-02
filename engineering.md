# Engineering

- **One command checks everything:** `bun run check` runs type checks and every test. Every change keeps it green.
- **Tests:** every behavior change comes with a test that fails without it, seen red once before it is trusted. Tests are `*.test.ts` beside the code, run by `bun test`.
- **Runs everywhere:** commands and scripts work on Windows, macOS and Linux, and CI runs the checks on Linux and Windows. No bash-only scripts, no hard-coded paths or separators. Tests close every file and database handle before deleting their temporary folders.
- **Dependencies:** add one only when it removes real work. Say why in the pull request.
- **Data:** never commit `data/` (the runtime database); source CVs live in `sources/` and are committed as Daniel provides them; never edit or strip them. Schema changes are additive.
- **Free:** add no paid service, hosting or API; the repository stays public so CI is free.
- **Truthfulness:** no code path adds a bullet to a CV without a source or a flag.
- **No Claude calls in tests:** `claude -p` sits behind one interface; tests use a fake. Never add the Anthropic SDK or an API key.
- **Failures are never silent:** a failed generation or export shows the error and keeps the pasted JD. Once the user's data is saved, the request succeeds even if a follow-up write (an event) fails; log that failure instead.
- **UI state follows the server:** update the screen from what the server returned, never from a copy taken before the request.
- **Event and status names live in one list** (`EVENT_TYPES` in `src/server/db.ts`); code imports it rather than typing the strings.
- **Secrets:** read from the environment; `.env.example` lists every variable with a fake value.
- **UI:** every screen works at 390 px wide; controls are keyboard-reachable.
- **Small changes:** one outcome per pull request.
