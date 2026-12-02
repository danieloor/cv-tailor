// The one owner of the CV's fixed shape (Daniel's decision on issue #2): a page-1 intro
// (profile, Career Achievements), then one entry per role in reverse date order, then
// Education, Language skills, Personal details and Passions. The model only fills this shape;
// the headings and their order come from here. The prompt text sits beside the type so both change together.

export type Bullet = { text: string; sources: string[]; flagged: boolean };
export type Role = { title: string; dates: string; organisation: string; summary: string; bullets: Bullet[]; condensed: boolean };
export type Education = { title: string; dates: string; place: string; text: string };
export type Cv = {
  /** The title the CV presents Daniel with: "Senior" plus the role the JD is looking for. */
  title: string;
  intro: { profile: string[]; careerAchievements: Bullet[] };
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

export const CV_JSON_INSTRUCTIONS = `Answer with one JSON object and nothing else, in exactly this shape:
{
  "title": string,
  "intro": { "profile": [string, ...], "careerAchievements": [Bullet, ...] },
  "roles": [{ "title": string, "dates": string, "organisation": string, "summary": string, "bullets": [Bullet, ...], "condensed": boolean }, ...],
  "education": [{ "title": string, "dates": string, "place": string, "text": string }, ...],
  "languages": [string, ...],
  "personal": [string, ...],
  "passions": [string, ...]
}
where Bullet is { "text": string, "sources": [string, ...], "flagged": boolean }.
- "title" is the job title Daniel is presented with on page 1: "Senior " followed by the role the job description is looking for. When that role already starts with a seniority word (Senior, Lead, Principal, Chief, Head), use the role as it is. Never take the title from the CV.
- "profile" holds the opening paragraphs before Career Achievements.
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

/** Validates model output against the CV shape. */
export function parseCv(json: unknown): Cv | Error {
  try {
    if (!isObj(json)) throw new Error("the CV must be an object");
    if (!isObj(json.intro)) throw new Error("intro must be an object");
    return {
      title: str(json, "title", "the CV"),
      intro: {
        profile: strings(json.intro.profile, "intro.profile"),
        careerAchievements: list(json.intro.careerAchievements, "intro.careerAchievements", bullet),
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
