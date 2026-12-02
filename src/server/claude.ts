// The one interface around `claude -p`. The app uses only `Claude`; tests use `fakeClaude` and never spawn claude.

export type ClaudeFailure = { ok: false; kind: "not_installed" | "not_signed_in" | "limit" | "failed"; message: string };
export type ClaudeResult = { ok: true; text: string } | ClaudeFailure;
export interface Claude {
  run(prompt: string): Promise<ClaudeResult>;
}

const NOT_INSTALLED: ClaudeFailure = {
  ok: false,
  kind: "not_installed",
  message: "Claude Code isn't installed. Install it, run `claude` once to sign in, then press Generate again.",
};
const TIMEOUT_MS = 5 * 60_000;

/**
 * Maps a finished `claude -p --output-format json` run to a result.
 * Signed out (captured from Claude Code 2.1.334 with an empty CLAUDE_CONFIG_DIR): exit 1, empty stderr, stdout
 * `{"type":"result","is_error":true,"api_error":"no_credential","result":"Not logged in · Please run /login",...}`.
 */
export function classifyClaudeRun(exitCode: number, stdout: string, stderr: string): ClaudeResult {
  let envelope: { is_error?: boolean; result?: unknown } | undefined;
  try {
    envelope = JSON.parse(stdout);
  } catch {}
  if (exitCode === 0 && envelope && !envelope.is_error && typeof envelope.result === "string") {
    return { ok: true, text: envelope.result };
  }
  const text = [typeof envelope?.result === "string" ? envelope.result : "", stderr.trim()].filter(Boolean).join("\n") || `claude exited with code ${exitCode}`;
  if (/log ?in|auth|api key|credential/i.test(text)) {
    return { ok: false, kind: "not_signed_in", message: "Claude Code isn't signed in. Run `claude` in a terminal and sign in." };
  }
  if (/limit|usage/i.test(text)) return { ok: false, kind: "limit", message: `Claude Code hit a usage limit: ${text}` };
  return { ok: false, kind: "failed", message: `Claude Code failed: ${text}` };
}

export function claudeCli(): Claude {
  return {
    async run(prompt) {
      // On Windows the npm install is claude.cmd; Bun.which resolves it, and null means not installed.
      const exe = Bun.which("claude");
      if (!exe) return NOT_INSTALLED;
      let proc;
      try {
        proc = Bun.spawn([exe, "-p", "--output-format", "json"], { stdin: "pipe", stdout: "pipe", stderr: "pipe" });
      } catch {
        return NOT_INSTALLED;
      }
      proc.stdin.write(prompt);
      proc.stdin.end();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        proc.kill();
      }, TIMEOUT_MS);
      const [stdout, stderr, exitCode] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
      clearTimeout(timer);
      if (timedOut) return { ok: false, kind: "failed", message: "Claude Code took longer than 5 minutes and was stopped." };
      return classifyClaudeRun(exitCode, stdout, stderr);
    },
  };
}

export function fakeClaude(reply: ClaudeResult | ((prompt: string) => ClaudeResult)): Claude {
  return { run: async (prompt) => (typeof reply === "function" ? reply(prompt) : reply) };
}
