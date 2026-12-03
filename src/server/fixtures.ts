import type { Cv } from "./cv";

// Words to pad a text to a length, so the fixture fills page 1 as the budget asks.
const pad = (text: string, length: number) => (text + " " + "word ".repeat(length)).slice(0, length).trimEnd().padEnd(length, ".");
const achievement = (text: string) => ({ text: pad(text, 275), sources: ["demo"], flagged: false });

// A small valid CV for tests; its page-1 blocks fill page 1 (cv.ts PAGE1_BUDGET).
export const sampleCv: Cv = {
  title: "Chief Enterprise Architect",
  intro: {
    profile: [pad("Architect with **30 years** of experience.", 380), pad("I **modernise** landscapes.", 380)],
    careerAchievements: [
      achievement("Led **Astro**."),
      achievement("As an MCS Consultant at Microsoft."),
      achievement("I am an active member of Dynamous."),
      achievement("Honoree of the **Microsoft Circle of Excellence** award."),
    ],
    expertise: {
      items: [
        { label: "Bridging Business and IT:", text: pad("Both audiences.", 175) },
        { label: "AI across the full SDLC:", text: pad("From idea to PoC.", 175) },
        { label: "Tooling & skills:", text: pad("AWS · Terraform.", 175) },
      ],
      motto: "Be bold.",
    },
  },
  roles: [
    { title: "Senior Solution Architect", dates: "Jan – Aug 2026", organisation: "Roularta, Roeselare, Belgium", summary: "", bullets: [], condensed: false },
    { title: "Captain", dates: "", organisation: "Belgian Air Force", summary: "", bullets: [], condensed: true },
  ],
  education: [{ title: "CITA-P", dates: "2011", place: "Seattle", text: "" }],
  languages: ["English"],
  personal: ["Belgian"],
  passions: [],
};

/** What Claude answers for sampleCv: the JD's role, from which parseCv derives the title. */
export const sampleReply = (() => {
  const { title, ...rest } = sampleCv;
  return { ...rest, role: title };
})();
