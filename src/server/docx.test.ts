import { expect, test } from "bun:test";
import { strFromU8, unzipSync } from "fflate";
import { cvHeadings } from "./cv";
import { renderDocx } from "./docx";
import { sampleCv } from "./fixtures";
import { CONTACT_PATH, DEMO_CV_NAME, DEMO_CV_PATH, readDocxParagraphsFromBytes, readSourceCv } from "./sourceCv";

const source = readSourceCv(DEMO_CV_PATH, DEMO_CV_NAME);

test("the DOCX holds every section heading, in order", async () => {
  const bytes = await renderDocx(sampleCv, await source);
  const headings = cvHeadings(sampleCv);
  const found = readDocxParagraphsFromBytes(bytes).filter((p) => headings.includes(p));
  expect(found).toEqual(headings);
});

test("the DOCX carries the demo CV's banner and Areas of Expertise images", async () => {
  const src = await source;
  const { images } = src;
  const media = Object.entries(unzipSync(await renderDocx(sampleCv, src))).filter(([name]) => name.startsWith("word/media/"));
  const has = (img: Uint8Array) => media.some(([, data]) => Buffer.from(data).equals(Buffer.from(img)));
  expect(has(images.banner)).toBe(true);
  expect(has(images.expertise)).toBe(true);
});

test("the DOCX never carries the on-screen unsourced marker", async () => {
  const flagged = { ...sampleCv, intro: { ...sampleCv.intro, careerAchievements: [{ text: "Made it up.", sources: [], flagged: true }] } };
  const paragraphs = readDocxParagraphsFromBytes(await renderDocx(flagged, await source));
  expect(paragraphs).toContain("Made it up.");
  expect(paragraphs.some((p) => p.includes("⚑") || p.includes("unsourced"))).toBe(false);
});

test("page 1 carries the contact details and the JD-derived title as text behind the banner", async () => {
  const src = await source;
  const xml = strFromU8(unzipSync(await renderDocx(sampleCv, src))["word/document.xml"]!);
  const contact = JSON.parse(await Bun.file(CONTACT_PATH).text());
  for (const value of [contact.name, contact.phone, contact.email, contact.location, sampleCv.title]) {
    expect(xml).toContain(`>${value}</w:t>`);
  }
  // The banner is in front of that text, not behind it.
  expect(xml).toMatch(/<wp:anchor [^>]*behindDoc="0"/);
});
