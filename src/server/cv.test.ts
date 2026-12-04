import { expect, test } from "bun:test";
import { cvHeadings, estimateLines, page1Misfit, parseCv, showsOrganisationLine, TITLE_MAX, spans, storedCv, titleFor, type Cv } from "./cv";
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

test("estimateLines: each text line takes whole lines; markers do not count", () => {
  expect(estimateLines("x".repeat(56), 56)).toBe(1);
  expect(estimateLines("x".repeat(57), 56)).toBe(2);
  expect(estimateLines("**" + "x".repeat(56) + "**", 56)).toBe(1);
  expect(estimateLines("a\n\nb", 56)).toBe(3); // a line break, an empty line, a line
});

test("page1Misfit: each block keeps the demo's paragraph count and its total lines, give or take one", () => {
  expect(page1Misfit(sampleCv)).toBeNull();
  const achievements = sampleCv.intro.careerAchievements;
  const withAchievements = (list: typeof achievements) => ({ ...sampleCv, intro: { ...sampleCv.intro, careerAchievements: list } });
  // One line more or fewer in total still fits.
  const oneMore = achievements.map((a, i) => (i === 1 ? { ...a, text: a.text + "x".repeat(56) } : a));
  expect(page1Misfit(withAchievements(oneMore))).toBeNull();
  // Two lines more overflows; two fewer leaves a gap.
  const twoMore = achievements.map((a, i) => (i === 1 ? { ...a, text: a.text + "x".repeat(112) } : a));
  expect(page1Misfit(withAchievements(twoMore))).toContain('"careerAchievements"');
  const twoFewer = achievements.map((a, i) => (i === 1 ? { ...a, text: a.text.slice(0, 100) } : a));
  expect(page1Misfit(withAchievements(twoFewer))).toContain('"careerAchievements"');
  // The profile may be one line shorter, never longer: a longer one pushes the Career Summary off page 1.
  const profile = sampleCv.intro.profile;
  const withProfile = (p: string[]) => ({ ...sampleCv, intro: { ...sampleCv.intro, profile: p } });
  expect(page1Misfit(withProfile(profile.map((p, i) => (i === 0 ? p.slice(0, 180) : p))))).toBeNull();
  expect(page1Misfit(withProfile(profile.map((p, i) => (i === 0 ? p + "x".repeat(46) : p))))).toContain('"profile"');
  // Short paragraphs count whole lines: the same characters in 3 profile paragraphs is a misfit.
  const [a, b, c, d] = sampleCv.intro.profile;
  expect(page1Misfit({ ...sampleCv, intro: { ...sampleCv.intro, profile: [a!, b!, c! + d!] } })).toContain('"profile" has 3 paragraphs');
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

test("page1Misfit: a title longer than the banner's one line does not fit page 1", () => {
  const title = (n: number) => ({ ...sampleCv, title: `Senior ${"x".repeat(n - 7)}` });
  expect(page1Misfit(title(TITLE_MAX))).toBeNull();
  expect(page1Misfit(title(TITLE_MAX + 1))).toContain('"role"');
});

test("coverage keeps only refs to bullets the CV has, merging entries for the same requirement", () => {
  const coverage = [
    { requirement: 1, bullets: [{ achievement: 0 }, { achievement: 9 }, { role: 0, bullet: 0 }] },
    { requirement: 1, bullets: [{ achievement: 2 }, { achievement: 0 }] },
    { requirement: 2, bullets: [{ achievement: 7 }] },
  ];
  const cv = parseCv({ ...sampleReply, coverage }) as Cv;
  expect(cv.coverage).toEqual([{ requirement: 1, bullets: [{ achievement: 0 }, { achievement: 2 }] }]);
  expect(parseCv({ ...sampleReply, coverage: [{ requirement: "R1", bullets: [] }] })).toBeInstanceOf(Error);
  expect(parseCv({ ...sampleReply, coverage: [{ requirement: 1, bullets: [{ section: 0 }] }] })).toBeInstanceOf(Error);
});

test("coverage can point at a profile paragraph, an expertise item or a language", () => {
  const coverage = [{ requirement: 1, bullets: [{ profile: 3 }, { profile: 4 }, { expertise: 2 }, { expertise: 3 }, { language: 0 }, { language: 9 }] }];
  const cv = parseCv({ ...sampleReply, coverage }) as Cv;
  expect(cv.coverage).toEqual([{ requirement: 1, bullets: [{ profile: 3 }, { expertise: 2 }, { language: 0 }] }]);
});

test("a CV stored before coverage existed reads with coverage undefined, not empty", () => {
  const { coverage: _, ...old } = sampleCv;
  expect(storedCv(JSON.parse(JSON.stringify(old))).coverage).toBeUndefined();
});

test("parseCv rejects a role with an empty organisation, naming the role; a stored one heads without a stray 'at'", () => {
  const reply = JSON.parse(JSON.stringify(sampleReply));
  reply.roles[1] = { ...reply.roles[1], title: "Captain at Belgian Air Force", organisation: " " };
  const parsed = parseCv(reply);
  expect(parsed).toBeInstanceOf(Error);
  expect((parsed as Error).message).toContain('"Captain at Belgian Air Force"');
  const roles = sampleCv.roles.map((r) => ({ ...r, organisation: "" }));
  expect(cvHeadings({ ...sampleCv, roles }).slice(1, 3)).toEqual(["Senior Solution Architect (Jan – Aug 2026)", "Captain"]);
});

test("a role shows its organisation line only when it is full and has an organisation", () => {
  const [full, condensed] = sampleCv.roles as [Cv["roles"][number], Cv["roles"][number]];
  expect(showsOrganisationLine(full)).toBe(true);
  expect(showsOrganisationLine(condensed)).toBe(false);
  expect(showsOrganisationLine({ ...full, organisation: "" })).toBe(false);
  expect(showsOrganisationLine({ ...full, organisation: "  " })).toBe(false);
  expect(cvHeadings({ ...sampleCv, roles: [{ ...condensed, organisation: "  " }] })[1]).toBe("Captain");
});
