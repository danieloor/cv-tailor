import { CV_JSON_INSTRUCTIONS, page1Overflow, parseCv, type Cv } from "./cv";
import type { Claude, ClaudeFailure } from "./claude";

/** Has Claude rewrite the source CV for one JD, in the fixed CV shape. */
export async function generateCv(claude: Claude, source: { name: string; paragraphs: string[] }, jd: string): Promise<{ ok: true; cv: Cv } | ClaudeFailure> {
  const prompt = [
    "Rewrite the CV below for the job description below.",
    "Use only facts that are in the CV; never invent any. Use the job description's wording where it fits the facts.",
    "Keep every role, in reverse date order; you may shorten what each says.",
    `Put "${source.name}" in "sources" for every bullet taken from the CV.`,
    "",
    CV_JSON_INSTRUCTIONS,
    "",
    `<cv name="${source.name}">`,
    ...source.paragraphs,
    "</cv>",
    "",
    "<job_description>",
    jd,
    "</job_description>",
  ].join("\n");
  const first = await ask(claude, prompt);
  if (!first.ok) return first;
  const overflow = page1Overflow(first.cv);
  if (!overflow) return first;
  // Page 1 must never overflow (Daniel's decision on #6): ask once to shorten, then fail clearly.
  const retry = await ask(
    claude,
    [
      prompt,
      "",
      "Your answer was:",
      JSON.stringify(first.cv),
      "",
      `It does not fit on page 1: ${overflow}. Shorten that block to fit, keep everything else as it is, and answer with the whole JSON object again.`,
    ].join("\n"),
  );
  if (!retry.ok) return retry;
  const still = page1Overflow(retry.cv);
  if (still) return { ok: false, kind: "failed", message: `Claude's CV does not fit on page 1, even after asking it to shorten: ${still}.` };
  return retry;
}

async function ask(claude: Claude, prompt: string): Promise<{ ok: true; cv: Cv } | ClaudeFailure> {
  const result = await claude.run(prompt);
  if (!result.ok) return result;
  const body = result.text.trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return { ok: false, kind: "failed", message: "Claude returned a CV in the wrong shape: it was not JSON." };
  }
  const cv = parseCv(json);
  if (cv instanceof Error) return { ok: false, kind: "failed", message: `Claude returned a CV in the wrong shape: ${cv.message}` };
  return { ok: true, cv };
}
