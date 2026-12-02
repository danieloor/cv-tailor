import { expect, test } from "bun:test";
import { classifyClaudeRun } from "./claude";

const envelope = (fields: object) => JSON.stringify({ type: "result", subtype: "success", ...fields });

test("a successful run returns the result text", () => {
  expect(classifyClaudeRun(0, envelope({ is_error: false, result: "{}" }), "")).toEqual({ ok: true, text: "{}" });
});

test("signed out, as captured from a real run, is not_signed_in", () => {
  const stdout = envelope({ is_error: true, api_error: "no_credential", result: "Not logged in · Please run /login" });
  expect(classifyClaudeRun(1, stdout, "")).toMatchObject({ ok: false, kind: "not_signed_in" });
});

test("a usage limit is limit, anything else is failed with its text", () => {
  expect(classifyClaudeRun(1, envelope({ is_error: true, result: "Claude usage limit reached" }), "")).toMatchObject({ kind: "limit" });
  expect(classifyClaudeRun(2, "", "boom")).toMatchObject({ kind: "failed", message: "Claude Code failed: boom" });
});
