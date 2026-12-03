import type { Cv } from "./cv";

// A small valid CV for tests.
export const sampleCv: Cv = {
  title: "Senior Chief Enterprise Architect",
  intro: {
    profile: ["Architect with **30 years** of experience."],
    careerAchievements: [{ text: "Led **Astro**.", sources: ["demo"], flagged: false }],
    expertise: { items: [{ label: "Bridging Business and IT:", text: "Both audiences." }], motto: "Be bold." },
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
