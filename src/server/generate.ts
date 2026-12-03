import { CV_JSON_INSTRUCTIONS, page1Misfit, parseCv, type Cv } from "./cv";
import type { Claude, ClaudeFailure } from "./claude";
import { parseJd, requirementsPrompt } from "./jd";

/** Has Claude rewrite the source CV for one JD, in the fixed CV shape. */
export async function generateCv(claude: Claude, source: { name: string; paragraphs: string[] }, jd: string): Promise<{ ok: true; cv: Cv } | ClaudeFailure> {
  const prompt = [
    "Rewrite the CV below for the job description below.",
    "Use only facts that are in the CV; never invent any. Use the job description's wording where it fits the facts.",
    "Keep every role, in reverse date order; you may shorten what each says.",
    `Put "${source.name}" in "sources" for every bullet taken from the CV.`,
    "The job description's requirements are numbered in <requirements>; record in \"coverage\" which items of your CV cover each one.",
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
    "",
    "<requirements>",
    requirementsPrompt(parseJd(jd)),
    "</requirements>",
  ].join("\n");
  const first = await ask(claude, prompt);
  if (!first.ok) return first;
  const misfit = page1Misfit(first.cv);
  if (!misfit) return { ok: true, cv: first.cv };
  // Page 1's right column must be filled exactly (Daniel's decisions on #6): ask once to fix it, then fail clearly.
  const retry = await ask(
    claude,
    [
      prompt,
      "",
      "Your answer was:",
      first.answer,
      "",
      `It does not fit page 1: ${misfit}. Rewrite that block to fit, keeping every item; keep everything else as it is, and answer with the whole JSON object again.`,
    ].join("\n"),
  );
  if (!retry.ok) return retry;
  const still = page1Misfit(retry.cv);
  if (still) return { ok: false, kind: "failed", message: `Claude's CV does not fit page 1, even after asking it to fix that: ${still}.` };
  return { ok: true, cv: retry.cv };
}

/** One Claude call: its CV, and its answer as written (what a retry shows it). */
async function ask(claude: Claude, prompt: string): Promise<{ ok: true; cv: Cv; answer: string } | ClaudeFailure> {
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
  return { ok: true, cv, answer: body };
}
