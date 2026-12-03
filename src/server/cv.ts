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
};

export const FIXED_SECTIONS = ["Career Achievements", "Education", "Language skills", "Personal details", "Passions"] as const;

export function roleHeading(role: Role): string {
  return role.condensed ? `${role.title} at ${role.organisation}` : `${role.title} (${role.dates})`;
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
const plainLength = (texts: string[]) => texts.reduce((n, t) => n + t.replace(/\*\*/g, "").length, 0);

// Page 1's blocks fill the same space as the demo CV's (Daniel's decisions on #6): never
// overflowing, never ending halfway down. What counts is space, not text: which items a block
// holds is the model's choice, but its characters (emphasis markers not counted) stay between 90%
// and 100% of the demo's own, in the demo's own font. docx.test.ts ties these numbers to the demo CV.
export const PAGE1_BUDGET = { profile: 803, careerAchievements: 1127, expertise: 638 } as const;
const minCharacters = (max: number) => Math.ceil(max * 0.9);

/** The characters of each page-1 block, as the budget counts them. */
export function page1Lengths(cv: Cv): Record<keyof typeof PAGE1_BUDGET, number> {
  const { profile, careerAchievements, expertise } = cv.intro;
  return {
    profile: plainLength(profile),
    careerAchievements: plainLength(careerAchievements.map((b) => b.text)),
    expertise: plainLength([...expertise.items.flatMap((i) => [i.label, i.text]), expertise.motto]),
  };
}

export const CV_JSON_INSTRUCTIONS = `Answer with one JSON object and nothing else, in exactly this shape:
{
  "role": string,
  "intro": { "profile": [string, ...], "careerAchievements": [Bullet, ...], "expertise": { "items": [{ "label": string, "text": string }, ...], "motto": string } },
  "roles": [{ "title": string, "dates": string, "organisation": string, "summary": string, "bullets": [Bullet, ...], "condensed": boolean }, ...],
  "education": [{ "title": string, "dates": string, "place": string, "text": string }, ...],
  "languages": [string, ...],
  "personal": [string, ...],
  "passions": [string, ...]
}
where Bullet is { "text": string, "sources": [string, ...], "flagged": boolean }.
- "role" is the job title the job description is looking for, exactly as the job description names it. Never take it from the CV.
- "profile" holds the opening paragraphs before Career Achievements.
- In "careerAchievements" and "expertise", keep the items that matter for the job description, rewritten for it; you may leave out items that do not.
- "expertise" is the Areas of Expertise block after Career Achievements: labelled items such as { "label": "Bridging Business and IT:", "text": "As an architect, …" }, and the closing "motto" (in the CV: "Be bold, increment in small steps, fail fast.").
- In profile paragraphs, achievement and role bullets, role summaries and expertise texts, mark the key phrases the CV highlights with **double asterisks**, as the CV does (for example "As **Lead architect** at Mediagenix").
- Page 1 must be filled exactly, by length: "profile" has ${minCharacters(PAGE1_BUDGET.profile)} to ${PAGE1_BUDGET.profile} characters in total; "careerAchievements" ${minCharacters(PAGE1_BUDGET.careerAchievements)} to ${PAGE1_BUDGET.careerAchievements}; "expertise" ${minCharacters(PAGE1_BUDGET.expertise)} to ${PAGE1_BUDGET.expertise}, labels and motto included. Make items longer or shorter to fit. Asterisks do not count.
- "roles" are in reverse date order. A role with a "Title (dates)" heading has condensed false and "organisation" as "Company, Location". The short earlier roles written as "Title at Company, Location" have condensed true and dates "".
- "sources" names the CV each bullet's facts come from. A bullet with no source must have flagged true.`;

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

/** Why page 1 would not fill the demo's space (the first block off its budget), or null when it does. */
export function page1Misfit(cv: Cv): string | null {
  const lengths = page1Lengths(cv);
  for (const block of ["profile", "careerAchievements", "expertise"] as const) {
    const max = PAGE1_BUDGET[block];
    if (lengths[block] > max || lengths[block] < minCharacters(max)) {
      return `"${block}" has ${lengths[block]} characters; it needs ${minCharacters(max)} to ${max} to fill its space on page 1`;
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

/** Validates model output against the CV shape. */
export function parseCv(json: unknown): Cv | Error {
  try {
    if (!isObj(json)) throw new Error("the CV must be an object");
    if (!isObj(json.intro)) throw new Error("intro must be an object");
    return {
      title: titleFor(str(json, "role", "the CV")),
      intro: {
        profile: strings(json.intro.profile, "intro.profile"),
        careerAchievements: list(json.intro.careerAchievements, "intro.careerAchievements", bullet),
        expertise: expertise(json.intro.expertise),
      },
      roles: list(json.roles, "roles", (o, at) => {
        if (typeof o.condensed !== "boolean") throw new Error(`${at}.condensed must be true or false`);
        return {
          title: str(o, "title", at),
          dates: str(o, "dates", at),
          organisation: str(o, "organisation", at),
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
  } catch (e) {
    return e as Error;
  }
}
