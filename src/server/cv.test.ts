import { expect, test } from "bun:test";
import { cvHeadings, PAGE1_BUDGET, page1Overflow, parseCv, spans, type Cv } from "./cv";
import { sampleCv } from "./fixtures";

test("headings: Career Achievements, the roles in order, then the closing sections", () => {
  expect(cvHeadings(sampleCv)).toEqual([
    "Career Achievements",
    "Senior Solution Architect (Jan – Aug 2026)",
    "Captain at Belgian Air Force",
    "Education",
    "Language skills",
    "Personal details",
    "Passions",
  ]);
});

test("parseCv accepts the shape and rejects what is not it", () => {
  expect(parseCv(JSON.parse(JSON.stringify(sampleCv)))).toEqual(sampleCv);
  expect(parseCv(null)).toBeInstanceOf(Error);
  expect(parseCv({ ...sampleCv, roles: [{ ...sampleCv.roles[0], condensed: "no" }] })).toBeInstanceOf(Error);
  expect(parseCv({ ...sampleCv, languages: [1] })).toBeInstanceOf(Error);
  const { passions: _, ...noPassions } = sampleCv;
  expect(parseCv(noPassions)).toBeInstanceOf(Error);
});

test("a bullet without a source comes out flagged", () => {
  const cv = parseCv({ ...sampleCv, intro: { ...sampleCv.intro, careerAchievements: [{ text: "x", sources: [], flagged: false }] } });
  expect(cv).not.toBeInstanceOf(Error);
  expect((cv as Cv).intro.careerAchievements[0]!.flagged).toBe(true);
});

test("emphasis is marked with double asterisks", () => {
  expect(spans("As **Lead architect** at X")).toEqual([
    { text: "As ", emphasis: false },
    { text: "Lead architect", emphasis: true },
    { text: " at X", emphasis: false },
  ]);
});

test("page1Overflow names the block that exceeds the demo's lengths", () => {
  const long = "x".repeat(PAGE1_BUDGET.profile.characters + 1);
  expect(page1Overflow({ ...sampleCv, intro: { ...sampleCv.intro, profile: [long] } })).toContain("profile");
  const items = Array.from({ length: PAGE1_BUDGET.expertise.paragraphs + 1 }, () => ({ label: "A:", text: "b" }));
  expect(page1Overflow({ ...sampleCv, intro: { ...sampleCv.intro, expertise: { items, motto: "m" } } })).toContain("expertise");
  // Emphasis markers do not count.
  const exact = "**" + "x".repeat(PAGE1_BUDGET.profile.characters) + "**";
  expect(page1Overflow({ ...sampleCv, intro: { ...sampleCv.intro, profile: [exact] } })).toBeNull();
});

test("expertise labels lose emphasis marks: a label is always written highlighted, the text after it never", () => {
  const cv = parseCv({ ...sampleCv, intro: { ...sampleCv.intro, expertise: { items: [{ label: "**Bridging:**", text: "text **a**" }], motto: "**Be bold.**" } } });
  expect((cv as Cv).intro.expertise).toEqual({ items: [{ label: "Bridging:", text: "text **a**" }], motto: "Be bold." });
});
