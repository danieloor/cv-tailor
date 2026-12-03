import type { Application } from "./db";

/** What `bun run stats` prints: one line per application, then the totals. Same totals line with no data. */
export function statsReport(apps: Application[]): string {
  const lines = apps.map((a) => `${a.date}  ${a.title}  interviewed: ${a.interviewed ? "yes" : "no"}`);
  const interviews = apps.filter((a) => a.interviewed).length;
  return [...lines, `applications: ${apps.length}  interviews: ${interviews}`].join("\n");
}
