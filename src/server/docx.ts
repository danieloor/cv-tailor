import { Document, HeadingLevel, HorizontalPositionRelativeFrom, ImageRun, Packer, Paragraph, TextWrappingType, VerticalPositionRelativeFrom } from "docx";
import { FIXED_SECTIONS, roleHeading, type Bullet, type Cv } from "./cv";
import type { SourceCv } from "./sourceCv";

// The DOCX rendering of a CV, sibling of the web view in src/web/App.tsx. Headings and their
// order come from cv.ts; the page-1 banner and Areas of Expertise images come from the source CV.
// Sizes are the demo CV's own drawing extents (EMU / 9525 = px), the banner scaled to the text width.
const TEXT_WIDTH_PX = 600;
const BANNER = { width: TEXT_WIDTH_PX, height: Math.round((TEXT_WIDTH_PX * 2434021) / 7598979) };
const EXPERTISE = { width: Math.round(3743325 / 9525), height: Math.round(561975 / 9525) };

// Page 1 looks like the demo CV: the banner floats in front, and behind it, in the same place, the
// name, title and contact details sit as real text so an ATS can read them (Daniel's decision).
// The profile starts below the banner: its spacing covers the banner height (px -> twips is x15)
// minus the five text lines (~240 twips each) under it.
const PROFILE_SPACING_TWIPS = BANNER.height * 15 - 5 * 240 + 240;
const banner = (data: Uint8Array) =>
  new ImageRun({
    type: "png",
    data,
    transformation: BANNER,
    floating: {
      horizontalPosition: { relative: HorizontalPositionRelativeFrom.MARGIN, offset: 0 },
      verticalPosition: { relative: VerticalPositionRelativeFrom.PARAGRAPH, offset: 0 },
      wrap: { type: TextWrappingType.NONE },
      behindDocument: false,
      allowOverlap: true,
    },
  });
const image = (data: Uint8Array, size: { width: number; height: number }) =>
  new Paragraph({ children: [new ImageRun({ type: "png", data, transformation: size })] });
const heading = (text: string, heading: (typeof HeadingLevel)[keyof typeof HeadingLevel] = HeadingLevel.HEADING_1) =>
  new Paragraph({ text, heading });
const text = (t: string) => new Paragraph({ text: t });
// The "⚑ unsourced" marker is on-screen only (Daniel's decision); the exported CV carries the bullet text alone.
const list = (items: string[]) => items.map((t) => new Paragraph({ text: t, bullet: { level: 0 } }));
const bullets = (items: Bullet[]) => list(items.map((b) => b.text));

export async function renderDocx(cv: Cv, { images, contact }: Pick<SourceCv, "images" | "contact">): Promise<Uint8Array<ArrayBuffer>> {
  const [achievements, education, languages, personal, passions] = FIXED_SECTIONS;
  const [firstProfile, ...profile] = cv.intro.profile;
  const children = [
    new Paragraph({ children: [banner(images.banner)], text: contact.name }),
    ...[cv.title, contact.phone, contact.email, contact.location].map(text),
    new Paragraph({ text: firstProfile ?? "", spacing: { before: PROFILE_SPACING_TWIPS } }),
    ...profile.map(text),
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
