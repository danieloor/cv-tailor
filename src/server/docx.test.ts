import { expect, test } from "bun:test";
import { strFromU8, unzipSync } from "fflate";
import { cvHeadings, PAGE1_LINES, page1Lines, page1Misfit, parseCv, spans, type Cv } from "./cv";
import { fillTemplate, readTemplateCv, renderDocx, withPageLayout } from "./docx";
import { sampleCv } from "./fixtures";
import { DEMO_CV_NAME, DEMO_CV_PATH, readDocxParagraphsFromBytes, readSourceCv } from "./sourceCv";

const source = readSourceCv(DEMO_CV_PATH, DEMO_CV_NAME);
const entries = (bytes: Uint8Array) => Object.entries(unzipSync(bytes)).map(([name, data]): [string, string] => [name, Buffer.from(data).toString("base64")]);
const documentXml = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)["word/document.xml"]!);


// An empty paragraph (no text, no drawing, nothing nested), as a regular expression source.
const EMPTY = String.raw`<w:p(?: [^>]*)?>(?:(?!<w:p[ >]|<\/w:p>|<w:t[ >]|<w:drawing|<w:pict).)*<\/w:p>`;

// The typed "… – Page N" paragraphs of the demo CV, with the empty paragraphs around each (its
// hand-made page breaks), cut out of its body as they are.
function withoutTypedFooters(xml: string): string {
  let out = xml;
  for (const m of [...xml.matchAll(/– Page \d+<\/w:t>/g)].reverse()) {
    let start = Math.max(out.lastIndexOf("<w:p ", m.index), out.lastIndexOf("<w:p>", m.index));
    let end = out.indexOf("</w:p>", m.index) + "</w:p>".length;
    for (let before; (before = out.slice(0, start).match(new RegExp(`${EMPTY}$`))); ) start -= before[0].length;
    for (let after; (after = out.slice(end).match(new RegExp(`^${EMPTY}`))); ) end += after[0].length;
    out = out.slice(0, start) + out.slice(end);
  }
  return out;
}

// Daniel's identity ruling: the demo CV filled with its own content is the demo CV, byte for byte,
// except for exactly the page layout he ruled: the footer change (typed "Page N" paragraphs out,
// one real footer in), the page break before the roles (the table split before its last row), and
// the roles' cell split into one row per paragraph, a kept heading or label sharing an unsplittable
// row with what follows (#11; joined back here, and asserted by its own test below).
// The banner (shapes, cropped photo, visible text) is the export's other addition; its own tests cover it.
test("the demo CV filled with its own content differs from the demo only by the footer change, the page break after page 1 and the roles as rows", async () => {
  const { template, contact } = await source;
  const own = readTemplateCv(template, DEMO_CV_NAME);
  expect(own.roles.length).toBe(10);
  const before = Object.fromEntries(entries(template));
  const out = unzipSync(withPageLayout(fillTemplate(template, own), contact.name, "Senior Enterprise Architect"));
  const after = Object.fromEntries(Object.entries(out).map(([n, d]) => [n, Buffer.from(d).toString("base64")]));
  const text = (name: string, files: Record<string, Uint8Array>) => new TextDecoder("utf-8", { ignoreBOM: true }).decode(files[name]);
  const demo = unzipSync(template);

  expect(Object.keys(after).sort()).toEqual([...Object.keys(before), "word/footer1.xml"].sort());
  for (const name of Object.keys(before)) {
    if (!["word/document.xml", "word/_rels/document.xml.rels", "[Content_Types].xml"].includes(name)) expect([name, after[name]]).toEqual([name, before[name]]);
  }
  const footered = withoutTypedFooters(text("word/document.xml", demo))
    // The body ends with an empty 1 pt paragraph, so Word adds no blank last page after the table.
    .replace("<w:sectPr>", '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact" /><w:rPr><w:sz w:val="2" /><w:szCs w:val="2" /></w:rPr></w:pPr></w:p><w:sectPr>')
    .replace("<w:sectPr>", '<w:sectPr><w:footerReference w:type="default" r:id="rIdCvFooter" />')
    .replace(/(<w:cols [^>]*\/>)/, "$1<w:titlePg />")
    // The footer sits inside the bottom margin, so the text area keeps the demo's size.
    .replace('w:bottom="548" w:left="0" w:header="720" w:footer="720"', 'w:bottom="548" w:left="0" w:header="720" w:footer="284"');
  // The table is split after page 1's row (its first); the same table settings open the second table.
  // (page 1's row holds a nested one-row table, so its end is the first row end followed by another row).
  const rolesRow = footered.search(/<\/w:tr><w:tr[ >]/) + "</w:tr>".length;
  const settings = footered.match(/<w:tbl>(<w:tblPr>[\s\S]*?<\/w:tblPr><w:tblGrid>[\s\S]*?<\/w:tblGrid>)/)![1]!;
  const head = footered.slice(0, rolesRow) + "</w:tbl>";
  const tail = "<w:tbl>" + settings + footered.slice(rolesRow);
  // The roles' rows joined back into the demo's one row: the copies are the rows without ids.
  const doc = text("word/document.xml", out)
    .replace(/<\/w:tc><\/w:tr><w:tr(?:(?! w14:paraId)[^>])*><w:trPr>(?:(?!<\/w:trPr>).)*<\/w:trPr><w:tc><w:tcPr>(?:(?!<\/w:tcPr>).)*<\/w:tcPr>/g, "")
    .replace(/<w:cantSplit \/>/g, '<w:cantSplit w:val="0" />');
  // The body ends with the empty 1 pt paragraph, then the page settings.
  expect(doc).toMatch(new RegExp(`${EMPTY}<w:sectPr>(?:(?!<w:p[ >]).)*<\/w:body>`));
  // No run of more than 2 empty paragraphs is left in the roles' table, where the typed footers were.
  const rolesTable = doc.slice(doc.indexOf("<w:tbl>", doc.indexOf("<w:pageBreakBefore />")));
  expect(rolesTable).not.toMatch(new RegExp(`(?:${EMPTY}){3}`));
  expect(doc.startsWith(head)).toBe(true);
  expect(doc.endsWith(tail)).toBe(true);
  const between = doc.slice(head.length, doc.length - tail.length);
  // One empty paragraph that starts a new page, and no break run (which would leave page 2 blank).
  expect(between).toMatch(/^<w:p><w:pPr><w:pageBreakBefore \/>(?:(?!<w:p[ >]|<w:t[ >]|<w:r>).)*<\/w:p>$/);
  expect(text("word/_rels/document.xml.rels", out)).toBe(
    text("word/_rels/document.xml.rels", demo).replace("</Relationships>", '<Relationship Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml" Id="rIdCvFooter" /></Relationships>'),
  );
  expect(text("[Content_Types].xml", out)).toBe(
    text("[Content_Types].xml", demo).replace("</Types>", '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml" /></Types>'),
  );
});

// #11: no page may end on a role heading, an organisation line or an Achievements label.
test("the export keeps every role heading, organisation line and Achievements label with what follows, and leaves page 1 alone", async () => {
  const { template, contact } = await source;
  const own = readTemplateCv(template, DEMO_CV_NAME);
  const filled = fillTemplate(template, own);
  const doc = documentXml(withPageLayout(filled, contact.name, "Senior Enterprise Architect"));
  const rolesTable = doc.slice(doc.indexOf("<w:tbl>", doc.indexOf("<w:pageBreakBefore />")));
  const rows = rolesTable.match(/<w:tr[ >](?:(?!<\/w:tr>).)*<\/w:tr>/g)!;
  const paragraphsOf = (xml: string): string[] => xml.match(/<w:p[ >](?:(?!<\/w:p>).)*<\/w:p>/g) ?? [];
  const paras = paragraphsOf(rolesTable);
  const plain = (p: string) => (p.match(/<w:t(?: [^>]*)?>[^<]*<\/w:t>/g) ?? []).map((t) => t.replace(/<[^>]+>/g, "")).join("").trim();
  // Kept: the paragraph shares an unsplittable row with a paragraph with text after it.
  const rowOf = (p: string) => rows.find((r) => r.includes(p))!;
  const kept = (p: string) => {
    const row = paragraphsOf(rowOf(p));
    return rowOf(p).includes("<w:cantSplit />") && row.slice(row.indexOf(p) + 1).some((q) => plain(q) !== "");
  };
  const headings = own.roles.map((r) => (r.condensed ? `${r.title} at ${r.organisation}` : r.dates ? `${r.title} (${r.dates})` : r.title));
  const closing = ["Education", "Language skills", "Personal details", "Passions"];
  const roleParas = paras.slice(0, paras.findIndex((p) => plain(p) === "Education"));
  const mustKeep = [
    ...roleParas.filter((p) => headings.includes(plain(p)) || plain(p).startsWith("|") || /^Achievements?:$/.test(plain(p))),
    ...paras.filter((p) => closing.includes(plain(p))),
  ].filter((p) => paras.slice(paras.indexOf(p) + 1).some((q) => plain(q) !== "")); // the demo's Passions is last, with nothing after it
  expect(mustKeep.length).toBeGreaterThan(own.roles.length * 2 + closing.length - 1);
  for (const p of mustKeep) expect([plain(p), kept(p)]).toEqual([plain(p), true]);
  // Every paragraph has a row of its own unless it is kept; bullets are not kept with the next paragraph.
  expect(rows.length).toBeGreaterThan(50);
  expect(paras.filter((p) => p.includes("<w:numPr>")).some(kept)).toBe(false);
  // Page 1's table is exactly what the fill and the footer change alone produce.
  const page1 = doc.slice(doc.indexOf("<w:tbl>"), doc.indexOf("</w:tbl><w:p><w:pPr><w:pageBreakBefore />"));
  expect(page1.length).toBeGreaterThan(30000);
  expect(documentXml(filled)).toContain(page1);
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
  expect(Object.keys(out)).toContain("word/media/image8.png"); // the banner picture, shown cropped to the photo
  expect(Object.keys(out)).toContain("word/media/image9.png"); // the Areas of Expertise image
});

// Page 1: everything before the paragraph that starts page 2.
const page1Xml = (xml: string) => xml.slice(0, xml.indexOf("<w:pageBreakBefore />"));
const page1Text = (xml: string) => [...page1Xml(xml).matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(" | ");

test("the banner's only pictures are the photo and its three icons, cropped from the demo banner, and the rest is visible text", async () => {
  const src = await source;
  const xml = documentXml(renderDocx(sampleCv, src));
  const banner = xml.slice(0, xml.indexOf("<w:tbl>"));
  const pictures = [...banner.matchAll(/<pic:pic>[\s\S]*?<\/pic:pic>/g)].map((m) => m[0]);
  expect(pictures.map((p) => p.match(/ name="([^"]+)"/)![1])).toEqual(["Photo", "Phone icon", "Email icon", "Location icon"]);
  for (const picture of pictures) {
    expect(picture).toContain('r:embed="rId7"'); // image8.png
    expect(picture).not.toMatch(/<a:srcRect l="0" t="0" r="0" b="0"/);
  }
  expect(banner.match(/<wps:wsp>/g)?.length).toBe(2); // the dark band and the grey strip
  for (const value of [src.contact.name, src.contact.phone, src.contact.email, src.contact.location, sampleCv.title]) {
    expect(banner).toMatch(new RegExp(`>\t?${escapeRegExp(xmlEscape(value))}</w:t>`));
  }
});

test("two titles give two banners, each with its own title only, and nothing on page 1 is hidden", async () => {
  const src = await source;
  const own = readTemplateCv(src.template, DEMO_CV_NAME);
  const titles = ["Senior Enterprise Architect", "Senior Data Engineer"];
  for (const [title, other] of [titles, [...titles].reverse()] as [string, string][]) {
    const xml = documentXml(renderDocx({ ...own, title }, src));
    const text = page1Text(xml);
    expect(text.split(title).length - 1).toBe(1);
    expect(text).not.toContain(other);
    expect(text).not.toContain("Internationally Experienced Solution Architect");
    expect(page1Xml(xml)).not.toContain("<w:vanish");
  }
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
  const xml = documentXml(renderDocx(flagged, await source));
  expect(xml).toContain(">Made it up.</w:t>");
  expect(xml.includes("⚑") || xml.includes("unsourced")).toBe(false);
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

test("the line estimate gives the demo CV's own page-1 lines", async () => {
  // The estimate matches, paragraph by paragraph, the lines LibreOffice sets for the demo's own page 1.
  const demo = page1Lines(readTemplateCv((await source).template, DEMO_CV_NAME));
  expect(demo).toEqual({ profile: [...PAGE1_LINES.profile.lines], careerAchievements: [...PAGE1_LINES.careerAchievements.lines], expertise: [...PAGE1_LINES.expertise.lines] });
});

// The demo's own run formatting for an emphasised phrase, and for the run holding `phrase` in an export.
const escapeRegExp = (s: string) => s.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&");
const xmlEscape = (s: string) => s.replace(/&/g, "&amp;");
const runStyle = (xml: string, phrase: string) =>
  xml.match(new RegExp("(<w:rPr>(?:(?!<w:rPr>).)*?</w:rPr>)<w:t(?: [^>]*)?>" + escapeRegExp(xmlEscape(phrase)) + "</w:t>"))?.[1];
const page1 = (xml: string) => xml.slice(xml.indexOf("<w:tr"), xml.indexOf("</w:tr>") + 7);
const emptyParagraphs = (xml: string) => (xml.match(/<w:p[ >](?:(?!<\/w:p>)[\s\S])*?<\/w:p>/g) ?? []).filter((p) => !/<w:t[ >]|<w:drawing|<w:pict/.test(p)).length;

const plainLength = (s: string) => s.replace(/\*\*/g, "").length;
const sized = (marked: string, n: number) => `${marked} ${"z".repeat(Math.max(0, n - plainLength(marked) - 1))}`;
const demoXmlOf = (template: Uint8Array) => new TextDecoder("utf-8", { ignoreBOM: true }).decode(unzipSync(template)["word/document.xml"]);

/** Text of `lines` lines in a column of `perLine` characters, starting with `marked`; `slack` moves it by whole lines. */
const ofLines = (marked: string, lines: number, perLine: number, slack = 0) => sized(marked, (lines + slack) * perLine - Math.floor(perLine / 3));

/** A tailored page 1 that fills the demo's lines, give or take `slack` lines in one paragraph per block (the profile is never longer). */
function tailoredIntro(slack: number): Cv["intro"] {
  const b = (text: string) => ({ text, sources: ["demo"], flagged: false });
  const { profile, careerAchievements, expertise } = PAGE1_LINES;
  const labels = ["Bridging Business and IT:", "AI for the enterprise:", "Tooling & skills:"];
  return {
    profile: ["I bring **30+ years** of architecture.", "I **modernise** landscapes.", "I bridge business and IT.", "I apply AI across the SDLC."].map((p, i) =>
      ofLines(p, profile.lines[i]!, profile.charactersPerLine, i === 0 ? Math.min(slack, 0) : 0),
    ),
    careerAchievements: ["As **Lead architect** at Mediagenix, led Astro.", "As **MCS Consultant at Microsoft**, delivered ZBB.", "I am an active member of Dynamous.", "Honoree of the **Microsoft Circle of Excellence** award."].map((a, i) =>
      b(i === 3 ? a : ofLines(a, careerAchievements.lines[i]!, careerAchievements.charactersPerLine, i === 1 ? slack : 0)),
    ),
    expertise: {
      items: labels.map((label, i) => ({ label, text: ofLines(`**Key ${i}** text.`, expertise.lines[i]!, expertise.charactersPerLine, i === 0 ? slack : 0).slice(label.length + 1) })),
      motto: "Be bold, increment in small steps, fail fast.",
    },
  };
}

test("page 1 keeps the demo's blocks, emphasis and spacing for tailored texts one line under and over the demo's", async () => {
  const src = await source;
  const demoXml = demoXmlOf(src.template);
  const own = readTemplateCv(src.template, DEMO_CV_NAME);
  for (const slack of [-1, 1]) {
    const intro = tailoredIntro(slack);
    const cv: Cv = { ...own, title: "Chief Enterprise Architect", intro };
    expect([slack, page1Misfit(cv)]).toEqual([slack, null]); // within one line of the demo's
    const xml = documentXml(renderDocx(cv, src));

    // Block order: the tailored profile, Career Achievements, its items, the Areas of Expertise graphic, its items and motto, then the first role.
    const at = (s: string) => xml.indexOf(`>${xmlEscape(s)}</w:t>`);
    const graphic = xml.indexOf('name="image9.png"');
    const order = [
      ...intro.profile.map((p) => at(spans(p)[0]!.text)),
      xml.indexOf(">Career Achievements<"),
      ...intro.careerAchievements.map((a) => at(spans(a.text)[0]!.text)),
      graphic,
      ...intro.expertise.items.map((i) => at(i.label)),
      at(intro.expertise.motto),
      xml.indexOf(own.roles[0]!.title),
    ];
    expect(order.every((i) => i > 0)).toBe(true);
    expect([...order].sort((x, y) => x - y)).toEqual(order);

    // Page 2 starts with the roles: the page-1 table ends, a page break, then the roles' table.
    const pageBreak = xml.indexOf("<w:pageBreakBefore />");
    expect(xml).not.toContain('<w:br w:type="page" />');
    expect(pageBreak).toBeGreaterThan(at(intro.expertise.motto));
    expect(pageBreak).toBeLessThan(xml.indexOf(own.roles[0]!.title));
    expect(xml.lastIndexOf("</w:tbl>", pageBreak)).toBeGreaterThan(at(intro.expertise.motto));

    // The Honoree line is the last Career Achievement: in the graphic's paragraph, before the graphic.
    const graphicParagraph = xml.slice(xml.lastIndexOf("<w:p ", graphic), graphic);
    expect(graphicParagraph).toContain(">Honoree of the </w:t>");

    // Emphasis is written with the demo's own highlight formatting for each block.
    expect(runStyle(xml, "Microsoft Circle of Excellence")).toBe(runStyle(demoXml, "Microsoft Circle of Excellence"));
    expect(runStyle(xml, "30+ years")).toBe(runStyle(demoXml, "30+ years of experience"));
    for (const item of intro.expertise.items) expect(runStyle(xml, item.label)).toBe(runStyle(demoXml, "AI across the full SDLC:"));
    expect(runStyle(xml, intro.expertise.motto)).toBe(runStyle(demoXml, intro.expertise.motto));

    // No blank space added: page 1 has no more empty paragraphs than the demo's, and one line break per expertise item.
    expect(emptyParagraphs(page1(xml))).toBeLessThanOrEqual(emptyParagraphs(page1(demoXml)));
    expect(xml.slice(graphic, xml.indexOf("</w:p>", graphic)).match(/<w:br \/>/g)?.length).toBe(intro.expertise.items.length);
  }
});

test("an export titled from the JD never names the demo's fixed title", async () => {
  const src = await source;
  const files = unzipSync(renderDocx({ ...readTemplateCv(src.template, DEMO_CV_NAME), title: "Chief Enterprise Architect" }, src));
  for (const [name, data] of Object.entries(files)) {
    if (name.endsWith(".xml")) expect([name, strFromU8(data).includes("Senior System Architect")]).toEqual([name, false]);
  }
  expect(strFromU8(files["word/footer1.xml"]!)).toContain("– Chief Enterprise Architect – Page ");
});

test("a label given with emphasis marks exports with no literal asterisk and no highlight on the item text", async () => {
  const src = await source;
  const own = readTemplateCv(src.template, DEMO_CV_NAME);
  const { title: _, ...rest } = own;
  const parsed = parseCv(JSON.parse(JSON.stringify({ ...rest, role: "Architect", intro: { ...own.intro, expertise: { items: [{ label: "**Bridging:**", text: "Plain words." }], motto: "**Be bold.**" } } })));
  const xml = documentXml(renderDocx(parsed as Cv, src));
  const graphic = xml.indexOf('name="image9.png"');
  const tail = xml.slice(graphic, xml.indexOf("</w:p>", graphic));
  expect(tail.includes("*")).toBe(false);
  expect(runStyle(xml, "Bridging:")).toBe(runStyle(new TextDecoder().decode(unzipSync(src.template)["word/document.xml"]), "AI across the full SDLC:"));
  expect(runStyle(xml, " Plain words.")).not.toMatch(/0070C0/i);
});

test.each(["", "  "])("a role with organisation %p exports with no dangling 'at' and no empty '|…|' line", async (organisation) => {
  const roles = sampleCv.roles.map((r) => ({ ...r, organisation }));
  const paragraphs = readDocxParagraphsFromBytes(renderDocx({ ...sampleCv, roles }, await source));
  expect(paragraphs).toContain("Captain");
  expect(paragraphs.filter((p) => / at\s*$/.test(p) || /\|\s*\|/.test(p))).toEqual([]);
});
