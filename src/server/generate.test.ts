import { expect, test } from "bun:test";
import { fakeClaude } from "./claude";
import { PAGE1_BUDGET, type Cv } from "./cv";
import { sampleCv } from "./fixtures";
import { generateCv } from "./generate";

const source = { name: "demo", paragraphs: ["Career Achievements"] };
const tooLong: Cv = { ...sampleCv, intro: { ...sampleCv.intro, profile: ["x".repeat(PAGE1_BUDGET.profile.characters + 1)] } };
const reply = (cv: Cv) => ({ ok: true as const, text: JSON.stringify(cv) });

test("a CV over the page-1 budget is sent back once to be shortened, and the shortened one is used", async () => {
  const prompts: string[] = [];
  const claude = fakeClaude((prompt) => (prompts.push(prompt), reply(prompts.length === 1 ? tooLong : sampleCv)));
  const result = await generateCv(claude, source, "Chief Enterprise Architect");
  expect(result).toEqual({ ok: true, cv: sampleCv });
  expect(prompts.length).toBe(2);
  expect(prompts[1]).toContain('"profile" has 1 paragraphs');
  expect(prompts[1]).toContain(JSON.stringify(tooLong)); // the answer to shorten
});

test("a CV still over the budget after one retry fails with a clear message", async () => {
  let calls = 0;
  const result = await generateCv(fakeClaude(() => (calls++, reply(tooLong))), source, "Chief Enterprise Architect");
  expect(calls).toBe(2);
  expect(result.ok).toBe(false);
  expect((result as { message: string }).message).toBe(
    `Claude's CV does not fit on page 1, even after asking it to shorten: "profile" has 1 paragraphs and ${PAGE1_BUDGET.profile.characters + 1} characters; at most ${PAGE1_BUDGET.profile.paragraphs} and ${PAGE1_BUDGET.profile.characters} fit on page 1.`,
  );
});

test("a CV within the budget is asked for once", async () => {
  let calls = 0;
  expect(await generateCv(fakeClaude(() => (calls++, reply(sampleCv))), source, "jd")).toEqual({ ok: true, cv: sampleCv });
  expect(calls).toBe(1);
});
