import { expect, test } from "bun:test";
import { strFromU8, unzipSync } from "fflate";
import { cvHeadings, type Cv } from "./cv";
import { fillTemplate, readTemplateCv, renderDocx, withFooter } from "./docx";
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

// The typed "… – Page N" paragraphs of the demo CV, cut out of its body as they are.
function withoutTypedFooters(xml: string): string {
  let out = xml;
  for (const m of [...xml.matchAll(/– Page \d+<\/w:t>/g)].reverse()) {
    const start = Math.max(out.lastIndexOf("<w:p ", m.index), out.lastIndexOf("<w:p>", m.index));
    out = out.slice(0, start) + out.slice(out.indexOf("</w:p>", m.index) + "</w:p>".length);
  }
  return out;
}

test("the footer change is the only change: typed footers out, one real footer in", async () => {
  const { template, contact } = await source;
  const before = Object.fromEntries(entries(template));
  const out = unzipSync(withFooter(template, contact.name, "Senior Enterprise Architect"));
  const after = Object.fromEntries(Object.entries(out).map(([n, d]) => [n, Buffer.from(d).toString("base64")]));
  const text = (name: string, files: Record<string, Uint8Array>) => new TextDecoder("utf-8", { ignoreBOM: true }).decode(files[name]);
  const demo = unzipSync(template);

  expect(Object.keys(after).sort()).toEqual([...Object.keys(before), "word/footer1.xml"].sort());
  for (const name of Object.keys(before)) {
    if (!["word/document.xml", "word/_rels/document.xml.rels", "[Content_Types].xml"].includes(name)) expect([name, after[name]]).toEqual([name, before[name]]);
  }
  expect(text("word/document.xml", out)).toBe(
    withoutTypedFooters(text("word/document.xml", demo))
      .replace("<w:sectPr>", '<w:sectPr><w:footerReference w:type="default" r:id="rIdCvFooter" />')
      .replace(/(<w:cols [^>]*\/>)/, "$1<w:titlePg />"),
  );
  expect(text("word/_rels/document.xml.rels", out)).toBe(
    text("word/_rels/document.xml.rels", demo).replace("</Relationships>", '<Relationship Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml" Id="rIdCvFooter" /></Relationships>'),
  );
  expect(text("[Content_Types].xml", out)).toBe(
    text("[Content_Types].xml", demo).replace("</Types>", '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml" /></Types>'),
  );
});

test("a CV with 2 roles and one with all roles have no typed page footer and do have the real one", async () => {
  const src = await source;
  const own = readTemplateCv(src.template, DEMO_CV_NAME);
  for (const roles of [own.roles.slice(0, 2), own.roles]) {
    const files = unzipSync(renderDocx({ ...own, title: "Senior Enterprise Architect", roles }, src));
    const xml = strFromU8(files["word/document.xml"]!);
    expect(xml).not.toMatch(/Page \d+<\/w:t>/);
    expect(xml).toMatch(/<w:footerReference w:type="default" r:id="rIdCvFooter" \/>[\s\S]*<w:titlePg \/>/);
    const footer = strFromU8(files["word/footer1.xml"]!);
    expect(footer).toContain(`>${src.contact.name} – Senior Enterprise Architect – Page </w:t>`);
    expect(footer).toContain("> PAGE </w:instrText>");
    expect(footer).not.toContain("Senior System Architect");
  }
});

test("the DOCX holds every section heading, in order", async () => {
  const headings = cvHeadings(sampleCv);
  const found = readDocxParagraphsFromBytes(renderDocx(sampleCv, await source)).filter((p) => headings.includes(p));
  expect(found).toEqual(headings);
});

test("the DOCX keeps every part but the body and the footer's wiring as the demo CV has it, banner and Areas of Expertise images included", async () => {
  const { template } = await source;
  const out = Object.fromEntries(entries(renderDocx(sampleCv, await source)));
  const changed = ["word/document.xml", "word/_rels/document.xml.rels", "[Content_Types].xml"];
  for (const [name, data] of entries(template)) if (!changed.includes(name)) expect([name, out[name]]).toEqual([name, data]);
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

test("every bullet lands in a paragraph with the demo's bullet mark, also when a role has more bullets than its block", async () => {
  const src = await source;
  const own = readTemplateCv(src.template, DEMO_CV_NAME);
  // Mediagenix's block has plain paragraphs among its bullets; Roularta's has 3 bullets.
  const many = (role: Cv["roles"][number], tag: string) => ({ ...role, bullets: Array.from({ length: 14 }, (_, i) => ({ text: `${tag} bullet ${i}.`, sources: ["demo"], flagged: false })) });
  const cv: Cv = { ...own, title: "Senior Architect", roles: [many(own.roles[1]!, "Roularta"), many(own.roles[2]!, "Mediagenix"), many(own.roles[6]!, "Unisys")] };
  const xml = documentXml(renderDocx(cv, src));
  for (const role of cv.roles) {
    for (const b of role.bullets) {
      const at = xml.indexOf(`>${b.text}</w:t>`);
      expect(at).toBeGreaterThan(0);
      const paragraph = xml.slice(xml.lastIndexOf("<w:p ", at), at);
      expect([b.text, paragraph.includes("<w:numPr>")]).toEqual([b.text, true]);
    }
  }
});
