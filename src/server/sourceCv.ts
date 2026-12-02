import { strFromU8, unzipSync } from "fflate";
import { join } from "node:path";

// The demo CV, read as it is committed. Never write to it.
export const DEMO_CV_PATH = join("sources", "Daniel Oor CV - KBC System Architect.docx");
export const DEMO_CV_NAME = "Daniel Oor CV - KBC System Architect";
// The contact details the banner shows as pixels, as text (Daniel provides it beside the CVs).
export const CONTACT_PATH = join("sources", "contact.json");
// Page-1 images of the demo CV, identified by eye: the banner (name, photo, contact details)
// and the "Areas of Expertise" title strip. image10.png is the Career Summary timeline, not this.
export const BANNER_MEDIA = "word/media/image8.png";
export const EXPERTISE_MEDIA = "word/media/image9.png";

export type SourceImages = { banner: Uint8Array; expertise: Uint8Array };
export type Contact = { name: string; phone: string; email: string; location: string };
export type SourceCv = { name: string; paragraphs: string[]; images: SourceImages; contact: Contact };

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) => s.replace(/&(amp|lt|gt|quot|apos);/g, (_, e: string) => ENTITIES[e]!);
// The running footer ("Daniel Oor – Senior System Architect – Page 2") is layout, not content.
const FOOTER = /– Page \d+$/;

/** The non-empty text paragraphs of a .docx package, in order, footers dropped. */
export function readDocxParagraphsFromBytes(bytes: Uint8Array): string[] {
  const body = unzipSync(bytes)["word/document.xml"];
  if (!body) throw new Error("the .docx has no word/document.xml");
  const paragraphs = strFromU8(body).match(/<w:p[ >][\s\S]*?<\/w:p>/g) ?? [];
  return paragraphs
    .map((p) => decode((p.match(/<w:t(?: [^>]*)?>[^<]*<\/w:t>/g) ?? []).map((t) => t.replace(/<[^>]+>/g, "")).join("")).trim())
    .filter((t) => t !== "" && !FOOTER.test(t));
}

/** The non-empty text paragraphs of a .docx file, in order, footers dropped. */
export async function readDocxParagraphs(path: string): Promise<string[]> {
  return readDocxParagraphsFromBytes(new Uint8Array(await Bun.file(path).arrayBuffer()));
}

/** Reads the source CV once: its name, its text paragraphs, and the page-1 images and contact details the DOCX export reuses. */
export async function readSourceCv(path: string, name: string, contactPath = CONTACT_PATH): Promise<SourceCv> {
  const bytes = new Uint8Array(await Bun.file(path).arrayBuffer());
  const files = unzipSync(bytes, { filter: (f) => f.name === BANNER_MEDIA || f.name === EXPERTISE_MEDIA });
  const image = (entry: string) => {
    const data = files[entry];
    if (!data) throw new Error(`${path} has no ${entry}`);
    return data;
  };
  const contact = (await Bun.file(contactPath).json()) as Record<string, unknown>;
  for (const key of ["name", "phone", "email", "location"] as const) {
    if (typeof contact[key] !== "string") throw new Error(`${contactPath} has no "${key}"`);
  }
  return {
    name,
    paragraphs: readDocxParagraphsFromBytes(bytes),
    images: { banner: image(BANNER_MEDIA), expertise: image(EXPERTISE_MEDIA) },
    contact: contact as Contact,
  };
}
