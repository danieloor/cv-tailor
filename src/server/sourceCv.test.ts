import { expect, test } from "bun:test";
import { DEMO_CV_PATH, readDocxParagraphs } from "./sourceCv";
import { FIXED_SECTIONS } from "./cv";

// Ties the CV shape in cv.ts to the real demo file: its fixed headings appear in this order.
test("the demo CV's headings appear in the order the CV shape assumes", async () => {
  const paragraphs = await readDocxParagraphs(DEMO_CV_PATH);
  const expected = [
    FIXED_SECTIONS[0],
    "Senior Solution Architect (Jan – Aug 2026)",
    "|Roularta, Roeselare, Belgium|",
    ...FIXED_SECTIONS.slice(1),
  ];
  const positions = expected.map((h) => paragraphs.indexOf(h));
  expect(positions.every((p) => p >= 0)).toBe(true);
  expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  expect(paragraphs.some((p) => p.includes("Page 2"))).toBe(false);
});
