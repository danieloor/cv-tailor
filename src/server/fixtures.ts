import type { Cv } from "./cv";

// Words to pad a text to a length, so the fixture fills page 1 as the line budget asks.
const pad = (text: string, length: number) => (text + " " + "word ".repeat(length)).slice(0, length).trimEnd().padEnd(length, ".");
const achievement = (text: string, length: number) => ({ text: pad(text, length), sources: ["demo"], flagged: false });

// A small valid CV for tests; its page-1 blocks fill the demo's lines (cv.ts PAGE1_LINES).
export const sampleCv: Cv = {
  title: "Chief Enterprise Architect",
  intro: {
    profile: [
      pad("Architect with **30 years** of experience.", 230),
      pad("I **modernise** landscapes.", 230),
      pad("I bridge business and IT.", 180),
      pad("I apply AI across the SDLC.", 230),
    ],
    careerAchievements: [
      achievement("Led **Astro**.", 830),
      achievement("As an MCS Consultant at Microsoft.", 220),
      achievement("I am an active member of Dynamous.", 160),
      achievement("Honoree of the **Microsoft Circle of Excellence** award.", 52),
    ],
    expertise: {
      items: [
        { label: "Bridging Business and IT:", text: pad("Both audiences.", 165) },
        { label: "AI across the full SDLC:", text: pad("From idea to PoC.", 165) },
        { label: "Tooling & skills:", text: pad("AWS · Terraform.", 220) },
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
  coverage: [],
};

/** What Claude answers for sampleCv: the JD's role, from which parseCv derives the title. */
export const sampleReply = (() => {
  const { title, ...rest } = sampleCv;
  return { ...rest, role: title };
})();
