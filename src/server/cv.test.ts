import { expect, test } from "bun:test";
import { cvHeadings, page1Lengths, page1Misfit, parseCv, spans, storedCv, titleFor, type Cv } from "./cv";
import { sampleCv, sampleReply } from "./fixtures";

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
  expect(parseCv(JSON.parse(JSON.stringify(sampleReply)))).toEqual(sampleCv);
  expect(parseCv(null)).toBeInstanceOf(Error);
  expect(parseCv({ ...sampleCv, roles: [{ ...sampleCv.roles[0], condensed: "no" }] })).toBeInstanceOf(Error);
  expect(parseCv({ ...sampleCv, languages: [1] })).toBeInstanceOf(Error);
  const { passions: _, ...noPassions } = sampleCv;
  expect(parseCv(noPassions)).toBeInstanceOf(Error);
});

test("a bullet without a source comes out flagged", () => {
  const cv = parseCv({ ...sampleReply, intro: { ...sampleCv.intro, careerAchievements: [{ text: "x", sources: [], flagged: false }] } });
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

test("page1Misfit: each page-1 block fills 90-100% of the demo's characters, with any items", () => {
  expect(page1Misfit(sampleCv)).toBeNull();
  const achievements = sampleCv.intro.careerAchievements;
  const withAchievements = (list: typeof achievements) => ({ ...sampleCv, intro: { ...sampleCv.intro, careerAchievements: list } });
  // Items are the model's choice: leaving one out (here the Dynamous one) is fine when the rest fills the space.
  const withoutDynamous = achievements.filter((a) => !a.text.includes("Dynamous")).map((a) => ({ ...a, text: a.text + "z".repeat(92) }));
  expect(page1Misfit(withAchievements(withoutDynamous))).toBeNull();
  // Too long overflows page 1; too short leaves the column half empty.
  const longer = achievements.map((a) => ({ ...a, text: a.text + "x".repeat(40) }));
  expect(page1Misfit(withAchievements(longer))).toContain("careerAchievements");
  const shorter = achievements.map((a) => ({ ...a, text: a.text.slice(0, 100) }));
  expect(page1Misfit(withAchievements(shorter))).toContain("careerAchievements");
  // The profile is tailored too, within its own window.
  expect(page1Misfit({ ...sampleCv, intro: { ...sampleCv.intro, profile: ["Short."] } })).toContain("profile");
  // Emphasis markers do not count.
  const marked = achievements.map((a) => ({ ...a, text: `**${a.text}**` }));
  expect(page1Lengths(withAchievements(marked))).toEqual(page1Lengths(sampleCv));
});

test("the title is the JD's role as it is when it carries a level word anywhere, else Senior plus the role", () => {
  expect(titleFor("Chief Enterprise Architect")).toBe("Chief Enterprise Architect");
  for (const role of ["Head of Architecture", "Lead Architect", "Principal Engineer", "Senior Developer", "Director of IT", "VP Engineering"]) expect(titleFor(role)).toBe(role);
  expect(titleFor("Enterprise Architect")).toBe("Senior Enterprise Architect");
  // A level word anywhere in the role counts.
  for (const role of ["Enterprise Architect Lead", "Solution Architect Principal", "IT Head"]) expect(titleFor(role)).toBe(role);
  expect(titleFor("Leading Architect")).toBe("Senior Leading Architect"); // whole words only
  expect((parseCv({ ...sampleReply, role: "Chief Enterprise Architect" }) as Cv).title).toBe("Chief Enterprise Architect");
});

test("expertise labels lose emphasis marks: a label is always written highlighted, the text after it never", () => {
  const cv = parseCv({ ...sampleReply, intro: { ...sampleCv.intro, expertise: { items: [{ label: "**Bridging:**", text: "text **a**" }], motto: "**Be bold.**" } } });
  expect((cv as Cv).intro.expertise).toEqual({ items: [{ label: "Bridging:", text: "text **a**" }], motto: "Be bold." });
});

test("a CV stored before profile, expertise or title existed reads with them empty", () => {
  const { intro, title: _, ...rest } = sampleCv;
  const old = storedCv(JSON.parse(JSON.stringify({ ...rest, intro: { careerAchievements: intro.careerAchievements } })));
  expect(old.intro).toEqual({ profile: [], careerAchievements: intro.careerAchievements, expertise: { items: [], motto: "" } });
  expect(old.title).toBe("");
  expect(storedCv(JSON.parse(JSON.stringify(sampleCv)))).toEqual(sampleCv);
});
