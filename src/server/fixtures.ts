import type { Cv } from "./cv";

// A small valid CV for tests.
export const sampleCv: Cv = {
  title: "Senior Chief Enterprise Architect",
  intro: { profile: ["Architect."], careerAchievements: [{ text: "Led Astro.", sources: ["demo"], flagged: false }] },
  roles: [
    { title: "Senior Solution Architect", dates: "Jan – Aug 2026", organisation: "Roularta, Roeselare, Belgium", summary: "", bullets: [], condensed: false },
    { title: "Captain", dates: "", organisation: "Belgian Air Force", summary: "", bullets: [], condensed: true },
  ],
  education: [{ title: "CITA-P", dates: "2011", place: "Seattle", text: "" }],
  languages: ["English"],
  personal: ["Belgian"],
  passions: [],
};

// A 1×1 PNG, standing in for the source CV's page-1 images.
export const tinyPng = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="),
  (ch) => ch.charCodeAt(0),
);
