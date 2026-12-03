import { expect, test } from "bun:test";
import { strFromU8, unzipSync } from "fflate";
import { cvHeadings, type Cv } from "./cv";
import { fillTemplate, readTemplateCv, renderDocx } from "./docx";
import { sampleCv } from "./fixtures";
import { DEMO_CV_NAME, DEMO_CV_PATH, readDocxParagraphsFromBytes, readSourceCv } from "./sourceCv";

const source = readSourceCv(DEMO_CV_PATH, DEMO_CV_NAME);
const entries = (bytes: Uint8Array) => Object.entries(unzipSync(bytes)).map(([name, data]): [string, string] => [name, Buffer.from(data).toString("base64")]);
const documentXml = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)["word/document.xml"]!);

test("filling the demo CV with its own content gives the demo CV back, part for part", async () => {
  const { template } = await source;
  const own = readTemplateCv(template, DEMO_CV_NAME);
  expect(own.roles.length).toBe(10);
  // document.xml, styles, numbering, fonts, media and the rest: every part byte-identical.
  expect(entries(fillTemplate(template, own))).toEqual(entries(template));
});

test("the DOCX holds every section heading, in order", async () => {
  const headings = cvHeadings(sampleCv);
  const found = readDocxParagraphsFromBytes(renderDocx(sampleCv, await source)).filter((p) => headings.includes(p));
  expect(found).toEqual(headings);
});

test("the DOCX keeps every part but the body as the demo CV has it, banner and Areas of Expertise images included", async () => {
  const { template } = await source;
  const out = Object.fromEntries(entries(renderDocx(sampleCv, await source)));
  for (const [name, data] of entries(template)) if (name !== "word/document.xml") expect([name, out[name]]).toEqual([name, data]);
  expect(Object.keys(out)).toContain("word/media/image8.png"); // the banner: name, photo, contact details
  expect(Object.keys(out)).toContain("word/media/image9.png"); // the Areas of Expertise image
});

test("page 1 carries the contact details and the JD-derived title as text behind the banner", async () => {
  const src = await source;
  const xml = documentXml(renderDocx(sampleCv, src));
  for (const value of [src.contact.name, src.contact.phone, src.contact.email, src.contact.location, sampleCv.title]) {
    expect(xml).toContain(`>${value}</w:t>`);
  }
  // The banner is in front of that text, not behind it.
  expect(xml).toMatch(/<wp:anchor [^>]*behindDoc="0"[^>]*>(?:(?!<\/wp:anchor>)[\s\S])*image8\.png/);
});

test("a role keeps its own block, logo included; a new role copies a block without the logo", async () => {
  const src = await source;
  const own = readTemplateCv(src.template, DEMO_CV_NAME);
  const added = { ...own.roles[1]!, organisation: "Acme, Ghent, Belgium" };
  const cv: Cv = { ...own, title: "Senior Architect", roles: [own.roles[1]!, added] };
  const xml = documentXml(renderDocx(cv, src));
  expect(xml.match(/r:embed="rId628035871"/g)?.length).toBe(1); // Roularta's logo, once
  const drawings = (x: string) => x.match(/<w:drawing>/g)?.length;
  expect(drawings(xml)).toBe(drawings(documentXml(renderDocx({ ...cv, roles: [own.roles[1]!] }, src)))); // Acme adds none
  const paragraphs = readDocxParagraphsFromBytes(renderDocx(cv, src));
  expect(paragraphs).toContain("|Acme, Ghent, Belgium|");
  expect(paragraphs).not.toContain("|Mediagenix, Groot-Bijgaarden, Belgium|");
});

test("the DOCX never carries the on-screen unsourced marker", async () => {
  const flagged = { ...sampleCv, intro: { ...sampleCv.intro, careerAchievements: [{ text: "Made it up.", sources: [], flagged: true }] } };
  const paragraphs = readDocxParagraphsFromBytes(renderDocx(flagged, await source));
  expect(paragraphs).toContain("Made it up.");
  expect(paragraphs.some((p) => p.includes("⚑") || p.includes("unsourced"))).toBe(false);
});
