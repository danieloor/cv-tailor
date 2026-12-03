import { expect, test } from "bun:test";
import { statsReport } from "./stats";

test("stats prints one line per application and counts interviews", () => {
  const report = statsReport([
    { cvId: 1, date: "2026-12-01", title: "Chief Architect", interviewed: false },
    { cvId: 2, date: "2026-12-02", title: "Head of Platform", interviewed: true },
  ]);
  expect(report).toBe(
    "2026-12-01  Chief Architect  interviewed: no\n2026-12-02  Head of Platform  interviewed: yes\napplications: 2  interviews: 1",
  );
});
