import { strFromU8, unzipSync } from "fflate";
import { join } from "node:path";

// The demo CV, read as it is committed. Never write to it.
export const DEMO_CV_PATH = join("sources", "Daniel Oor CV - KBC System Architect.docx");
export const DEMO_CV_NAME = "Daniel Oor CV - KBC System Architect";

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) => s.replace(/&(amp|lt|gt|quot|apos);/g, (_, e: string) => ENTITIES[e]!);
// The running footer ("Daniel Oor – Senior System Architect – Page 2") is layout, not content.
const FOOTER = /– Page \d+$/;

/** The non-empty text paragraphs of a .docx body, in order, footers dropped. */
export async function readDocxParagraphs(path: string): Promise<string[]> {
  const files = unzipSync(new Uint8Array(await Bun.file(path).arrayBuffer()));
  const body = files["word/document.xml"];
  if (!body) throw new Error(`${path} has no word/document.xml`);
  const paragraphs = strFromU8(body).match(/<w:p[ >][\s\S]*?<\/w:p>/g) ?? [];
  return paragraphs
    .map((p) => decode((p.match(/<w:t(?: [^>]*)?>[^<]*<\/w:t>/g) ?? []).map((t) => t.replace(/<[^>]+>/g, "")).join("")).trim())
    .filter((t) => t !== "" && !FOOTER.test(t));
}
