import { Document, HeadingLevel, ImageRun, Packer, Paragraph, TextRun } from "docx";
import { FIXED_SECTIONS, roleHeading, type Bullet, type Cv } from "./cv";
import type { SourceImages } from "./sourceCv";

// The DOCX rendering of a CV, sibling of the web view in src/web/App.tsx. Headings and their
// order come from cv.ts; the page-1 banner and Areas of Expertise images come from the source CV.
// Sizes are the demo CV's own drawing extents (EMU / 9525 = px), the banner scaled to the text width.
const TEXT_WIDTH_PX = 600;
const BANNER = { width: TEXT_WIDTH_PX, height: Math.round((TEXT_WIDTH_PX * 2434021) / 7598979) };
const EXPERTISE = { width: Math.round(3743325 / 9525), height: Math.round(561975 / 9525) };

const image = (data: Uint8Array, size: { width: number; height: number }) =>
  new Paragraph({ children: [new ImageRun({ type: "png", data, transformation: size })] });
const heading = (text: string, heading: (typeof HeadingLevel)[keyof typeof HeadingLevel] = HeadingLevel.HEADING_1) =>
  new Paragraph({ text, heading });
const text = (t: string) => new Paragraph({ text: t });
const bullets = (items: Bullet[]) =>
  items.map(
    (b) =>
      new Paragraph({
        bullet: { level: 0 },
        children: [new TextRun(b.text), ...(b.flagged ? [new TextRun({ text: " ⚑ unsourced", bold: true })] : [])],
      }),
  );
const list = (items: string[]) => items.map((t) => new Paragraph({ text: t, bullet: { level: 0 } }));

export async function renderDocx(cv: Cv, images: SourceImages): Promise<Uint8Array<ArrayBuffer>> {
  const [achievements, education, languages, personal, passions] = FIXED_SECTIONS;
  const children = [
    image(images.banner, BANNER),
    ...cv.intro.profile.map(text),
    image(images.expertise, EXPERTISE),
    heading(achievements),
    ...bullets(cv.intro.careerAchievements),
    ...cv.roles.flatMap((r) => [
      heading(roleHeading(r)),
      ...(r.condensed ? [] : [text(`|${r.organisation}|`)]),
      ...(r.summary ? [text(r.summary)] : []),
      ...bullets(r.bullets),
    ]),
    heading(education),
    ...cv.education.flatMap((e) => [
      heading(e.dates ? `${e.title} (${e.dates})` : e.title, HeadingLevel.HEADING_2),
      text(`|${e.place}|`),
      ...(e.text ? [text(e.text)] : []),
    ]),
    heading(languages),
    ...list(cv.languages),
    heading(personal),
    ...list(cv.personal),
    heading(passions),
    ...list(cv.passions),
  ];
  return new Uint8Array(await Packer.toBuffer(new Document({ sections: [{ children }] })));
}
