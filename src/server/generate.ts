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
  const problem = check(first);
  if (!problem) return { ok: true, cv: first.cv! };
  // One fix-it retry for any problem in Claude's answer (Daniel's decisions on #6 and #20), then fail clearly.
  const retry = await ask(claude, [prompt, "", "Your answer was:", first.answer, "", problem.fix].join("\n"));
  if (!retry.ok) return retry;
  const still = check(retry);
  if (still) return { ok: false, kind: "failed", message: still.failure };
  return { ok: true, cv: retry.cv! };
}

type Answer = { ok: true; cv?: Cv; problem?: string; answer: string };

/** What is wrong with an answer: what to ask Claude to fix, and the message if it stays wrong. */
function check(a: Answer): { fix: string; failure: string } | undefined {
  if (a.problem) return { fix: `There is a problem with it: ${a.problem}. Fix that, keep everything else as it is, and answer with the whole JSON object again.`, failure: `Claude returned a CV in the wrong shape, even after asking it to fix that: ${a.problem}.` };
  const misfit = page1Misfit(a.cv!);
  if (misfit) return { fix: `It does not fit page 1: ${misfit}. Rewrite that block to fit, keeping every item; keep everything else as it is, and answer with the whole JSON object again.`, failure: `Claude's CV does not fit page 1, even after asking it to fix that: ${misfit}.` };
}

/** One Claude call: its CV or what is wrong with it, and its answer as written (what a retry shows it). */
async function ask(claude: Claude, prompt: string): Promise<Answer | ClaudeFailure> {
  const result = await claude.run(prompt);
  if (!result.ok) return result;
  const answer = result.text.trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
  let json: unknown;
  try {
    json = JSON.parse(answer);
  } catch {
    return { ok: true, problem: "it was not JSON", answer };
  }
  const cv = parseCv(json);
  return cv instanceof Error ? { ok: true, problem: cv.message, answer } : { ok: true, cv, answer };
}
