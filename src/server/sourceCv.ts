import { strFromU8, unzipSync } from "fflate";
import { join } from "node:path";

// The demo CV, read as it is committed. Never write to it.
export const DEMO_CV_PATH = join("sources", "Daniel Oor CV - KBC System Architect.docx");
export const DEMO_CV_NAME = "Daniel Oor CV - KBC System Architect";
// The contact details the banner shows as pixels, as text (Daniel provides it beside the CVs).
export const CONTACT_PATH = join("sources", "contact.json");

export type Contact = { name: string; phone: string; email: string; location: string };
export type SourceCv = {
  name: string;
  paragraphs: string[];
  /** The source CV package as it is: the DOCX export fills it as its template. */
  template: Uint8Array;
  contact: Contact;
};

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) => s.replace(/&(amp|lt|gt|quot|apos);/g, (_, e: string) => ENTITIES[e]!);
// The running footer ("Daniel Oor – Senior System Architect – Page 2") is layout, not content.
const FOOTER = /– Page \d+$/;

/** One paragraph of a .docx body: its text (a line break inside it as a newline), and the markup that gives it a place in the document's structure. */
export type DocxBlock = { text: string; style?: string; ilvl?: number; numbered: boolean; allBold: boolean };

const textOf = (xml: string) => decode((xml.match(/<w:t(?: [^>]*)?>[^<]*<\/w:t>/g) ?? []).map((t) => t.replace(/<[^>]+>/g, "")).join(""));
// Bold is <w:b/>, or <w:b w:val="1|true|on"/>; <w:b w:val="0"/> switches it off.
const isBold = (run: string) => /<w:b(?: w:val="(?:1|true|on)")?\/>/.test(run);

/** The non-empty paragraphs of a .docx package, in order, with their style, list level and boldness. */
export function readDocxBlocksFromBytes(bytes: Uint8Array): DocxBlock[] {
  const body = unzipSync(bytes)["word/document.xml"];
  if (!body) throw new Error("the .docx has no word/document.xml");
  const paragraphs = strFromU8(body).match(/<w:p[ >][\s\S]*?<\/w:p>/g) ?? [];
  return paragraphs
    .map((p): DocxBlock => {
      const ilvl = p.match(/<w:numPr>[\s\S]*?<w:ilvl w:val="(\d+)"/)?.[1];
      const runs = (p.match(/<w:r[ >][\s\S]*?<\/w:r>/g) ?? []).filter((r) => textOf(r).trim() !== "");
      return {
        text: p.split(/<w:br\/>/).map(textOf).join("\n").trim(),
        style: p.match(/<w:pStyle w:val="([^"]+)"/)?.[1],
        ilvl: ilvl === undefined ? undefined : Number(ilvl),
        numbered: p.includes("<w:numPr>"),
        allBold: runs.length > 0 && runs.every(isBold),
      };
    })
    .filter((b) => b.text !== "");
}

/** The non-empty text paragraphs of a .docx package, in order, footers dropped. */
export function readDocxParagraphsFromBytes(bytes: Uint8Array): string[] {
  return readDocxBlocksFromBytes(bytes)
    .map((b) => b.text.replace(/\n/g, ""))
    .filter((t) => !FOOTER.test(t));
}

/** The non-empty text paragraphs of a .docx file, in order, footers dropped. */
export async function readDocxParagraphs(path: string): Promise<string[]> {
  return readDocxParagraphsFromBytes(new Uint8Array(await Bun.file(path).arrayBuffer()));
}

/** Reads the source CV once: its name, its text paragraphs, its bytes (the DOCX template) and the contact details. */
export async function readSourceCv(path: string, name: string, contactPath = CONTACT_PATH): Promise<SourceCv> {
  const bytes = new Uint8Array(await Bun.file(path).arrayBuffer());
  const contact = (await Bun.file(contactPath).json()) as Record<string, unknown>;
  for (const key of ["name", "phone", "email", "location"] as const) {
    if (typeof contact[key] !== "string") throw new Error(`${contactPath} has no "${key}"`);
  }
  return {
    name,
    paragraphs: readDocxParagraphsFromBytes(bytes),
    template: bytes,
    contact: contact as Contact,
  };
}
