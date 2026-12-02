import { expect, test } from "bun:test";
import { unzipSync } from "fflate";
import { cvHeadings } from "./cv";
import { renderDocx } from "./docx";
import { sampleCv } from "./fixtures";
import { DEMO_CV_NAME, DEMO_CV_PATH, readDocxParagraphsFromBytes, readSourceCv } from "./sourceCv";

const source = readSourceCv(DEMO_CV_PATH, DEMO_CV_NAME);

test("the DOCX holds every section heading, in order", async () => {
  const bytes = await renderDocx(sampleCv, (await source).images);
  const headings = cvHeadings(sampleCv);
  const found = readDocxParagraphsFromBytes(bytes).filter((p) => headings.includes(p));
  expect(found).toEqual(headings);
});

test("the DOCX carries the demo CV's banner and Areas of Expertise images", async () => {
  const { images } = await source;
  const media = Object.entries(unzipSync(await renderDocx(sampleCv, images))).filter(([name]) => name.startsWith("word/media/"));
  const has = (img: Uint8Array) => media.some(([, data]) => Buffer.from(data).equals(Buffer.from(img)));
  expect(has(images.banner)).toBe(true);
  expect(has(images.expertise)).toBe(true);
});
