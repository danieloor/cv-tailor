// The one owner of the CV's fixed shape (Daniel's decision on issue #2): a page-1 intro
// (profile, Career Achievements, Areas of Expertise), then one entry per role in reverse date order, then
// Education, Language skills, Personal details and Passions. The model only fills this shape;
// the headings and their order come from here. The prompt text sits beside the type so both change together.

export type Bullet = { text: string; sources: string[]; flagged: boolean };
export type Role = { title: string; dates: string; organisation: string; summary: string; bullets: Bullet[]; condensed: boolean };
export type Education = { title: string; dates: string; place: string; text: string };
/** Areas of Expertise on page 1: labelled items ("Bridging Business and IT:" …) and a closing motto. */
export type Expertise = { items: { label: string; text: string }[]; motto: string };
export type Cv = {
  /** The title the CV presents Daniel with, derived from the JD's role by `titleFor`. */
  title: string;
  /** Text in profile, achievements, expertise, summaries and bullets may mark key phrases as **emphasis**. */
  intro: { profile: string[]; careerAchievements: Bullet[]; expertise: Expertise };
  roles: Role[];
  education: Education[];
  languages: string[];
  personal: string[];
  passions: string[];
  /**
   * For each JD requirement (numbered by `parseJd` in jd.ts), the items of this CV that cover it.
   * Undefined on CVs generated before coverage was recorded (#9); never read that as "covers nothing".
   */
  coverage?: Coverage[];
};
/** An item of this CV that can cover a requirement (0-based): a profile paragraph, a Career Achievement, an expertise item, a role's bullet or a language. */
export type CoverRef = { achievement: number } | { role: number; bullet: number } | { profile: number } | { expertise: number } | { language: number };
/** `bullets` keeps its stored name from #9, when only bullets could cover; it holds any CoverRef. */
export type Coverage = { requirement: number; bullets: CoverRef[] };

/** The item a ref points at, its text without ** markers and where it sits on the CV, or undefined when the CV has none there. */
export function coveringItem(cv: Cv, ref: CoverRef): { text: string; where: string } | undefined {
  const found = (text: string | undefined, where: string) => (text === undefined ? undefined : { text: text.replace(/\*\*/g, ""), where });
  if ("achievement" in ref) return found(cv.intro.careerAchievements[ref.achievement]?.text, `Career Achievements, item ${ref.achievement + 1}`);
  if ("profile" in ref) return found(cv.intro.profile[ref.profile], `Profile, paragraph ${ref.profile + 1}`);
  if ("language" in ref) return found(cv.languages[ref.language], "Language skills");
  if ("expertise" in ref) {
    const item = cv.intro.expertise.items[ref.expertise];
    return item && found(`${item.label} ${item.text}`, `Areas of Expertise: ${item.label.replace(/:$/, "")}`);
  }
  const role = cv.roles[ref.role];
  return role && found(role.bullets[ref.bullet]?.text, `${roleHeading(role)}, bullet ${ref.bullet + 1}`);
}

export const FIXED_SECTIONS = ["Career Achievements", "Education", "Language skills", "Personal details", "Passions"] as const;

// A CV saved before parseCv required an organisation may still have none (or only spaces):
// then no role shows a dangling "at" or an empty "|…|" organisation line (#20).
export function hasOrganisation(role: Role): boolean {
  return role.organisation.trim() !== "";
}

/** Whether a role shows its "|organisation|" line: a full role with an organisation. */
export function showsOrganisationLine(role: Role): boolean {
  return !role.condensed && hasOrganisation(role);
}

export function roleHeading(role: Role): string {
  if (role.condensed) return hasOrganisation(role) ? `${role.title} at ${role.organisation}` : role.title;
  return `${role.title} (${role.dates})`;
}

/** The CV's section headings, in order. */
export function cvHeadings(cv: Cv): string[] {
  const [achievements, ...closing] = FIXED_SECTIONS;
  return [achievements, ...cv.roles.map(roleHeading), ...closing];
}

/** A text split into its plain and **emphasised** parts, in order. */
export function spans(text: string): { text: string; emphasis: boolean }[] {
  return text
    .split(/(\*\*[^*]+\*\*)/)
    .filter((s) => s !== "")
    .map((s) => (s.startsWith("**") && s.endsWith("**") && s.length > 4 ? { text: s.slice(2, -2), emphasis: true } : { text: s, emphasis: false }));
}
// Page 1 fills by lines, not characters (Daniel's decision on #6): a short paragraph still takes
// a whole last line. Each page-1 block keeps the demo CV's number of paragraphs (expertise: items,
// then the motto on one line), and each paragraph aims at the lines of the demo paragraph in its
// place. A right-column block fits when its total is within one line of the demo's. The profile
// may be up to one line shorter but never longer: below it the Career Summary is fixed, and a
// longer profile pushes it off page 1 (seen in LibreOffice). Lines are estimated as
// ceil(characters / characters per line) for each line of a paragraph ("\n" starts a new one;
// emphasis markers do not count). Characters per line are calibrated per block on the demo's own
// paragraphs as LibreOffice lays them out (the expertise labels are bold, so they set fewer per
// line than the achievements in the same column). The profile takes the lowest value that still
// reproduces the demo (46 to 49 do), so its estimate errs long rather than short.
// docx.test.ts checks the estimate against the demo.
export const PAGE1_LINES = {
  profile: { charactersPerLine: 46, lines: [5, 5, 4, 5], fewer: 1, more: 0 },
  careerAchievements: { charactersPerLine: 56, lines: [15, 4, 3, 1], fewer: 1, more: 1 },
  expertise: { charactersPerLine: 51, lines: [4, 4, 5], fewer: 1, more: 1 },
} as const;
type Page1Block = keyof typeof PAGE1_LINES;

/** Estimated lines of one paragraph in a block's column. */
export function estimateLines(text: string, charactersPerLine: number): number {
  return text
    .replace(/\*\*/g, "")
    .split("\n")
    .reduce((n, line) => n + Math.max(1, Math.ceil(line.length / charactersPerLine)), 0);
}

/** Each page-1 block's paragraphs, as the line budget counts them (the motto is not one of them). */
const page1Paragraphs = (cv: Cv): Record<Page1Block, string[]> => ({
  profile: cv.intro.profile,
  careerAchievements: cv.intro.careerAchievements.map((b) => b.text),
  expertise: cv.intro.expertise.items.map((i) => `${i.label} ${i.text}`),
});

/** Estimated lines per paragraph of each page-1 block. */
export function page1Lines(cv: Cv): Record<Page1Block, number[]> {
  const paragraphs = page1Paragraphs(cv);
  const lines = (block: Page1Block) => paragraphs[block].map((p) => estimateLines(p, PAGE1_LINES[block].charactersPerLine));
  return { profile: lines("profile"), careerAchievements: lines("careerAchievements"), expertise: lines("expertise") };
}
const sum = (ns: readonly number[]) => ns.reduce((a, b) => a + b, 0);
const describe = (block: Page1Block) =>
  `"${block}": ${PAGE1_LINES[block].lines.length} ${block === "expertise" ? "items" : "paragraphs"} of about ${PAGE1_LINES[block].lines.join(", ")} lines (a line holds about ${PAGE1_LINES[block].charactersPerLine} characters${PAGE1_LINES[block].more ? "" : "; never longer"})`;

export const CV_JSON_INSTRUCTIONS = `Answer with one JSON object and nothing else, in exactly this shape:
{
  "role": string,
  "intro": { "profile": [string, ...], "careerAchievements": [Bullet, ...], "expertise": { "items": [{ "label": string, "text": string }, ...], "motto": string } },
  "roles": [{ "title": string, "dates": string, "organisation": string, "summary": string, "bullets": [Bullet, ...], "condensed": boolean }, ...],
  "education": [{ "title": string, "dates": string, "place": string, "text": string }, ...],
  "languages": [string, ...],
  "personal": [string, ...],
  "passions": [string, ...],
  "coverage": [{ "requirement": number, "bullets": [{ "profile": number } | { "achievement": number } | { "expertise": number } | { "role": number, "bullet": number } | { "language": number }, ...] }, ...]
}
where Bullet is { "text": string, "sources": [string, ...], "flagged": boolean }.
- "role" is the job title the job description is looking for, exactly as the job description names it. Never take it from the CV.
- "profile" holds the opening paragraphs before Career Achievements.
- In "careerAchievements" and "expertise", choose and rewrite the items that matter most for the job description.
- "expertise" is the Areas of Expertise block after Career Achievements: labelled items such as { "label": "Bridging Business and IT:", "text": "As an architect, …" }, and the closing "motto" (in the CV: "Be bold, increment in small steps, fail fast.").
- In profile paragraphs, achievement and role bullets, role summaries and expertise texts, mark the key phrases the CV highlights with **double asterisks**, as the CV does (for example "As **Lead architect** at Mediagenix").
- Page 1 must be filled exactly, by lines: ${describe("profile")}; ${describe("careerAchievements")}; ${describe("expertise")}, label included, then the one-line motto. A "\\n" inside a text starts a new line. Make each paragraph longer or shorter to fill its lines; asterisks do not count.
- "roles" are in reverse date order. A role with a "Title (dates)" heading has condensed false and "organisation" as "Company, Location". The short earlier roles written as "Title at Company, Location" have condensed true and dates "". Every role names its organisation in "organisation", never empty. A title never contains its organisation: "X at Y" is title X and organisation Y.
- "sources" names the CV each bullet's facts come from. A bullet with no source must have flagged true.
- "coverage" lists, for each numbered requirement (R1, R2, …) of the job description, the items in this answer that cover it, from any part of the CV: { "profile": i } is the i-th entry of "profile", { "achievement": i } the i-th Career Achievement, { "expertise": i } the i-th entry of "expertise.items", { "role": r, "bullet": b } the b-th bullet of the r-th role, { "language": i } the i-th entry of "languages", all counted from 0. Leave out a requirement nothing covers; never point at an item that is not in this answer.`;

const isStr = (v: unknown): v is string => typeof v === "string";
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function strings(v: unknown, at: string): string[] {
  if (!Array.isArray(v) || !v.every(isStr)) throw new Error(`${at} must be a list of strings`);
  return v;
}

function str(o: Record<string, unknown>, key: string, at: string): string {
  if (!isStr(o[key])) throw new Error(`${at}.${key} must be a string`);
  return o[key];
}

function list<T>(v: unknown, at: string, item: (o: Record<string, unknown>, at: string) => T): T[] {
  if (!Array.isArray(v)) throw new Error(`${at} must be a list`);
  return v.map((o, i) => {
    if (!isObj(o)) throw new Error(`${at}[${i}] must be an object`);
    return item(o, `${at}[${i}]`);
  });
}

// Truthfulness: a bullet without a source always comes out flagged.
const bullet = (o: Record<string, unknown>, at: string): Bullet => {
  const sources = strings(o.sources, `${at}.sources`);
  return { text: str(o, "text", at), sources, flagged: sources.length === 0 || o.flagged === true };
};

const unmarked = (s: string) => s.replace(/\*\*/g, "").trim();

function expertise(v: unknown): Expertise {
  if (!isObj(v)) throw new Error("intro.expertise must be an object");
  return {
    // Labels and the motto are always highlighted whole, so marks inside them are dropped.
    items: list(v.items, "intro.expertise.items", (o, at) => ({ label: unmarked(str(o, "label", at)), text: str(o, "text", at) })),
    motto: unmarked(str(v, "motto", "intro.expertise")),
  };
}

// The title is one line of the page-1 banner (#7): longer, it wraps and pushes page 1 down a line.
// 58 characters of ordinary title text fit at 14 pt in LibreOffice, and Word set a 55-character title on
// one line (Daniel, 2026-12-03). The title is now Calibri Light 12 pt, so 55 leaves more room still.
export const TITLE_MAX = 55;

/** Why page 1 would not fill the demo's lines (the title, or the first block off), or null when it does. */
export function page1Misfit(cv: Cv): string | null {
  if (cv.title.length > TITLE_MAX) return `"role" gives the title "${cv.title}" (${cv.title.length} characters); the banner holds at most ${TITLE_MAX}, so name the role shorter`;
  const estimated = page1Lines(cv);
  for (const block of ["profile", "careerAchievements", "expertise"] as const) {
    const { lines: want, fewer, more } = PAGE1_LINES[block];
    const got = estimated[block];
    const [min, max] = [sum(want) - fewer, sum(want) + more];
    if (got.length !== want.length || sum(got) < min || sum(got) > max) {
      return `"${block}" has ${got.length} paragraphs of about ${got.join(", ")} lines (${sum(got)} in total); it needs ${want.length} paragraphs of about ${want.join(", ")} lines (${min} to ${max} in total)`;
    }
  }
  return null;
}

/** A CV as stored: rows saved before a field existed get it empty, so they open and export. */
export function storedCv(json: Record<string, unknown>): Cv {
  const cv = json as Cv;
  const intro = (cv.intro ?? {}) as Partial<Cv["intro"]>;
  return { ...cv, title: cv.title ?? "", intro: { profile: [], careerAchievements: [], expertise: { items: [], motto: "" }, ...intro } };
}

// The level words a JD's role may already carry, anywhere in it (Daniel's decision on #6).
const LEVEL = /\b(chief|head|lead|principal|senior|director|vp)\b/i;
/** The title for a JD's role: the role as it is when it already carries a level word, else "Senior <role>". */
export function titleFor(role: string): string {
  const r = role.trim();
  return LEVEL.test(r) ? r : `Senior ${r}`;
}

const isIndex = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;

// Truthfulness: no coverage claim without a real item. Refs to items the CV lacks are dropped,
// entries for the same requirement merged; a CV Claude gave no coverage covers nothing.
function coverage(v: unknown, cv: Cv): Coverage[] {
  const byRequirement = new Map<number, CoverRef[]>();
  list(v ?? [], "coverage", (o, at) => {
    if (!isIndex(o.requirement)) throw new Error(`${at}.requirement must be a number`);
    const refs = list(o.bullets, `${at}.bullets`, (r, at): CoverRef => {
      if (isIndex(r.achievement)) return { achievement: r.achievement };
      if (isIndex(r.role) && isIndex(r.bullet)) return { role: r.role, bullet: r.bullet };
      if (isIndex(r.profile)) return { profile: r.profile };
      if (isIndex(r.expertise)) return { expertise: r.expertise };
      if (isIndex(r.language)) return { language: r.language };
      throw new Error(`${at} must be { profile }, { achievement }, { expertise }, { role, bullet } or { language }`);
    });
    const kept = byRequirement.get(o.requirement) ?? [];
    for (const ref of refs) {
      if (coveringItem(cv, ref) && !kept.some((k) => JSON.stringify(k) === JSON.stringify(ref))) kept.push(ref);
    }
    byRequirement.set(o.requirement, kept);
  });
  return [...byRequirement].filter(([, bullets]) => bullets.length > 0).map(([requirement, bullets]) => ({ requirement, bullets }));
}

/** Validates model output against the CV shape. */
export function parseCv(json: unknown): Cv | Error {
  try {
    if (!isObj(json)) throw new Error("the CV must be an object");
    if (!isObj(json.intro)) throw new Error("intro must be an object");
    const cv: Cv = {
      title: titleFor(str(json, "role", "the CV")),
      intro: {
        profile: strings(json.intro.profile, "intro.profile"),
        careerAchievements: list(json.intro.careerAchievements, "intro.careerAchievements", bullet),
        expertise: expertise(json.intro.expertise),
      },
      roles: list(json.roles, "roles", (o, at) => {
        if (typeof o.condensed !== "boolean") throw new Error(`${at}.condensed must be true or false`);
        const title = str(o, "title", at);
        const organisation = str(o, "organisation", at);
        if (organisation.trim() === "") throw new Error(`${at} ("${title}") has an empty "organisation"; put the company and location there, not in the title`);
        return {
          title,
          dates: str(o, "dates", at),
          organisation,
          summary: str(o, "summary", at),
          bullets: list(o.bullets, `${at}.bullets`, bullet),
          condensed: o.condensed,
        };
      }),
      education: list(json.education, "education", (o, at) => ({
        title: str(o, "title", at),
        dates: str(o, "dates", at),
        place: str(o, "place", at),
        text: str(o, "text", at),
      })),
      languages: strings(json.languages, "languages"),
      personal: strings(json.personal, "personal"),
      passions: strings(json.passions, "passions"),
    };
    return { ...cv, coverage: coverage(json.coverage, cv) };
  } catch (e) {
    return e as Error;
  }
}
