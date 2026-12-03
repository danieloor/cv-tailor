import { expect, test } from "bun:test";
import { fakeClaude } from "./claude";
import { page1Misfit, type Cv } from "./cv";
import { sampleCv } from "./fixtures";
import { generateCv } from "./generate";

const source = { name: "demo", paragraphs: ["Career Achievements"] };
// The Dynamous item left out: the right column misses an item.
const dropped: Cv = { ...sampleCv, intro: { ...sampleCv.intro, careerAchievements: sampleCv.intro.careerAchievements.filter((a) => !a.text.includes("Dynamous")) } };
// What Claude answers: the CV with the JD's role, from which the title is derived.
const reply = ({ title, ...cv }: Cv) => ({ ok: true as const, text: JSON.stringify({ ...cv, role: title }) });

test("a CV that does not fit page 1 is sent back once to be fixed, and the fixed one is used", async () => {
  const prompts: string[] = [];
  const claude = fakeClaude((prompt) => (prompts.push(prompt), reply(prompts.length === 1 ? dropped : sampleCv)));
  const result = await generateCv(claude, source, "Chief Enterprise Architect");
  expect(result).toEqual({ ok: true, cv: sampleCv });
  expect(prompts.length).toBe(2);
  expect(prompts[1]).toContain(page1Misfit(dropped)!);
  expect(prompts[1]).toContain(reply(dropped).text); // Claude's own answer, to fix
});

test("a CV that still does not fit page 1 after one retry fails with a clear message", async () => {
  let calls = 0;
  const result = await generateCv(fakeClaude(() => (calls++, reply(dropped))), source, "Chief Enterprise Architect");
  expect(calls).toBe(2);
  expect(result.ok).toBe(false);
  expect((result as { message: string }).message).toBe(`Claude's CV does not fit page 1, even after asking it to fix that: ${page1Misfit(dropped)}.`);
});

test("a CV that fits page 1 is asked for once", async () => {
  let calls = 0;
  expect(await generateCv(fakeClaude(() => (calls++, reply(sampleCv))), source, "jd")).toEqual({ ok: true, cv: sampleCv });
  expect(calls).toBe(1);
});

test("the prompt numbers the JD's requirements for coverage", async () => {
  const prompts: string[] = [];
  await generateCv(fakeClaude((p) => (prompts.push(p), reply(sampleCv))), source, "## Skills\n- TOGAF\n- ArchiMate");
  expect(prompts[0]).toContain("<requirements>\nR1: TOGAF\nR2: ArchiMate\n</requirements>");
});

const noOrganisation = (cv: Cv) => {
  const r = JSON.parse(reply(cv).text);
  r.roles[1].organisation = "";
  return { ok: true as const, text: JSON.stringify(r) };
};

test("a CV in the wrong shape is sent back once with its problem, and the fixed one is used", async () => {
  const prompts: string[] = [];
  const claude = fakeClaude((prompt) => (prompts.push(prompt), prompts.length === 1 ? noOrganisation(sampleCv) : reply(sampleCv)));
  expect(await generateCv(claude, source, "jd")).toEqual({ ok: true, cv: sampleCv });
  expect(prompts.length).toBe(2);
  expect(prompts[0]).toContain('"X at Y" is title X and organisation Y');
  expect(prompts[1]).toContain('("Captain") has an empty "organisation"');
  expect(prompts[1]).toContain(noOrganisation(sampleCv).text);
});

test("a CV still in the wrong shape after one retry fails, naming the role", async () => {
  let calls = 0;
  const result = await generateCv(fakeClaude(() => (calls++, noOrganisation(sampleCv))), source, "jd");
  expect(calls).toBe(2);
  expect(result.ok).toBe(false);
  expect((result as { message: string }).message).toContain('("Captain") has an empty "organisation"');
});
