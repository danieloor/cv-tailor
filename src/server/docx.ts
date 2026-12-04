import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { hasOrganisation, roleHeading, showsOrganisationLine, spans, FIXED_SECTIONS, type Cv, type Education, type Expertise, type Role } from "./cv";
import type { Contact } from "./sourceCv";

// The DOCX rendering of a CV, sibling of the web view in src/web/App.tsx (Daniel's decision on #6:
// the export must look identical to the demo CV). The demo CV package is the template: every part
// of it is copied as it is, and in word/document.xml only the text of existing paragraphs changes.
// A list that grows clones its last paragraph; a role that is added copies a whole role block.
//
// The demo CV's layout, which this file reads: one table. Its first row is page 1 (profile on the
// left, Career Achievements on the right); its last row holds the roles, then Education, Language
// skills, Personal details and Passions, each under its heading paragraph. A role starts at a
// heading paragraph (first text run 16 pt); a full role has a "|organisation|" paragraph after it,
// a condensed one does not. The running footers ("… – Page 2") are typed paragraphs; they stay put.

type Kids = string[];
const TAG = /<(\/?)([A-Za-z][\w.-]*:[\w.-]+)\b[^>]*?(\/?)>/g;

/** The direct child elements of one element, as strings. */
function kids(el: string): Kids {
  const inner = el.slice(el.indexOf(">") + 1, el.lastIndexOf("</"));
  const out: Kids = [];
  let depth = 0;
  let start = 0;
  for (const m of inner.matchAll(TAG)) {
    if (m[1]) {
      if (--depth === 0) out.push(inner.slice(start, m.index! + m[0].length));
    } else if (m[3]) {
      if (depth === 0) out.push(m[0]);
    } else if (depth++ === 0) start = m.index!;
  }
  return out;
}
const rebuild = (el: string, children: Kids) => el.slice(0, el.indexOf(">") + 1) + children.join("") + el.slice(el.lastIndexOf("</"));

const isPara = (el: string) => el.startsWith("<w:p ") || el.startsWith("<w:p>");
const hasDrawing = (el: string) => /<w:drawing|<mc:AlternateContent|<w:pict/.test(el);
// Text boxes and their fallbacks hold text of their own (Areas of Expertise); it is not the paragraph's.
const ownXml = (el: string) => el.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, "").replace(/<w:txbxContent>[\s\S]*?<\/w:txbxContent>/g, "");
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const rawText = (el: string) =>
  (ownXml(el).match(/<w:t(?: [^>]*)?>[^<]*<\/w:t>/g) ?? [])
    .map((t) => t.replace(/<[^>]+>/g, "").replace(/&(amp|lt|gt|quot|apos);/g, (_, e: string) => ENTITIES[e]!))
    .join("");
const text = (p: string) => rawText(p).trim();
const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const FOOTER = /– Page \d+$/;
const isContent = (el: string) => isPara(el) && text(el) !== "" && !FOOTER.test(text(el));
const isTextRun = (r: string) => r.startsWith("<w:r") && !r.startsWith("<w:rPr") && /<w:t[ >]|<w:tab\b/.test(ownXml(r).replace(/<w:drawing>[\s\S]*?<\/w:drawing>/g, ""));
const rPrOf = (el: string) => kids(el).find((k) => k.startsWith("<w:rPr")) ?? "";
// A role's "Achievements:" (or "Achievement:") label paragraph, before its bullets.
const ACHIEVEMENTS_LABEL = /^Achievements?:$/;
const isRoleHeading = (p: string) => isContent(p) && /<w:sz w:val="32"/.test(rPrOf(kids(p).find(isTextRun) ?? ""));

/**
 * Sets a paragraph's text, keeping its properties and every non-text run (drawings, breaks).
 * Segment i takes the formatting of the paragraph's i-th text run, so "Title " + "(dates)" keeps
 * the bold title and the light italic dates. Text that is already there is left untouched.
 */
function setText(p: string, segments: string[]): string {
  if (text(p) === segments.join("").trim()) return p;
  const children = kids(p);
  const runs = children.filter(isTextRun);
  const styles = runs.map(rPrOf);
  const mark = rPrOf(children.find((k) => k.startsWith("<w:pPr")) ?? "");
  const fresh = segments
    .filter((s) => s !== "")
    .map((s, i) => `<w:r>${styles[Math.min(i, styles.length - 1)] ?? mark}<w:t xml:space="preserve">${escape(s)}</w:t></w:r>`)
    .join("");
  const first = children.findIndex(isTextRun);
  const kept = children.filter((k) => !isTextRun(k));
  if (first < 0) return rebuild(p, [...kept, fresh]);
  const before = children.slice(0, first).filter((k) => !isTextRun(k));
  return rebuild(p, [...before, fresh, ...kept.slice(before.length)]);
}

// --- Emphasis: the demo CV highlights key phrases as bold runs in blue 0070C0 ----------------

const isRun = (k: string) => k.startsWith("<w:r>") || k.startsWith("<w:r ");
const isDrawingRun = (k: string) => isRun(k) && hasDrawing(k);
const isBreakRun = (k: string) => isRun(k) && /<w:br\b/.test(k) && !isTextRun(k);
const isHighlight = (rPr: string) => /<w:b w:val="1"|<w:b \/>/.test(rPr) && /<w:color w:val="0070C0"/i.test(rPr);
/** The highlight look for a paragraph with none of its own: its plain run, bold, in the demo's blue. */
const highlightOf = (plain: string) => {
  const base = plain || "<w:rPr></w:rPr>";
  const body = base.replace(/<w:b w:val="0" \/>|<w:bCs w:val="0" \/>|<w:color [^>]*\/>/g, "").replace("<w:rPr>", "");
  return `<w:rPr><w:b w:val="1" /><w:bCs w:val="1" /><w:color w:val="0070C0" />${body}`;
};

/** The runs' text, with highlighted parts marked **like this** (spaces kept outside the marks) and line breaks as "
". */
function markup(runs: Kids): string {
  let out = "";
  let open = "";
  const close = () => {
    if (!open) return;
    const core = open.trim();
    out += core ? open.slice(0, open.indexOf(core[0]!)) + `**${core}**` + open.slice(open.indexOf(core[0]!) + core.length) : open;
    open = "";
  };
  for (const r of runs.filter((k) => isTextRun(k) || isBreakRun(k))) {
    if (isBreakRun(r)) {
      close();
      out += "\n";
    } else if (isHighlight(rPrOf(r))) open += rawText(r);
    else {
      close();
      out += rawText(r);
    }
  }
  close();
  return out.trim();
}

/** Runs for a marked-up text: plain parts in `plain`'s formatting, **emphasis** in `highlight`'s. */
const runsFor = (marked: string, plain: string, highlight: string) =>
  spans(marked)
    .map((s) =>
      s.text
        .split("\n")
        .map((t) => (t ? `<w:r>${s.emphasis ? highlight : plain}<w:t xml:space="preserve">${escape(t)}</w:t></w:r>` : ""))
        .join("<w:r><w:br /></w:r>"),
    )
    .join("");
const styles = (runs: Kids, mark: string) => {
  const textRuns = runs.filter(isTextRun);
  const plain = rPrOf(textRuns.find((r) => !isHighlight(rPrOf(r))) ?? textRuns[0] ?? "") || mark;
  const highlight = rPrOf(textRuns.find((r) => isHighlight(rPrOf(r))) ?? "") || highlightOf(plain);
  return { plain, highlight };
};
const markOf = (children: Kids) => rPrOf(children.find((k) => k.startsWith("<w:pPr")) ?? "");

/**
 * Sets a paragraph's own text, with emphasis, before its first drawing (in the demo, the last
 * Career Achievement shares its paragraph with the Areas of Expertise graphic and items).
 * Text that is already there is left untouched.
 */
function setRich(p: string, marked: string): string {
  const children = kids(p);
  const drawing = children.findIndex(isDrawingRun);
  const end = drawing < 0 ? children.length : drawing;
  const region = children.slice(0, end);
  if (markup(region) === marked.trim()) return p;
  const { plain, highlight } = styles(region.length ? region : children, markOf(children));
  const first = region.findIndex(isTextRun);
  const at = first < 0 ? end : first;
  const kept = (from: number, to: number) => children.slice(from, to).filter((k) => !isTextRun(k) && !isBreakRun(k));
  return rebuild(p, [...kept(0, at), runsFor(marked, plain, highlight), ...kept(at, end), ...children.slice(end)]);
}

/** The Areas of Expertise after the graphic: one line per item ("**label** text"), then the motto. */
function expertiseLines(p: string): Kids[] {
  const children = kids(p);
  const lines: Kids[] = [[]];
  for (const k of children.slice(children.findIndex(isDrawingRun) + 1)) {
    if (isBreakRun(k)) lines.push([]);
    else lines.at(-1)!.push(k);
  }
  return lines;
}

function readExpertise(p: string): Expertise {
  const lines = expertiseLines(p).map(markup);
  const items = lines.slice(0, -1).map((l) => {
    const m = l.match(/^\*\*(.+?)\*\*\s*([\s\S]*)$/);
    return { label: m?.[1]!.trim() ?? "", text: m?.[2]!.trim() ?? l };
  });
  return { items, motto: (lines.at(-1) ?? "").replace(/^\*\*|\*\*$/g, "") };
}

/** The Career Achievements paragraph that carries the Areas of Expertise graphic and items after it. */
function expertiseParagraph(achievementsCell: string): string {
  const p = kids(achievementsCell).find((k) => isPara(k) && kids(k).some(isDrawingRun));
  if (!p) throw new Error("the template CV has no Areas of Expertise graphic after Career Achievements");
  return p;
}
const richOf = (p: string) => {
  const children = kids(p);
  const drawing = children.findIndex(isDrawingRun);
  return markup(drawing < 0 ? children : children.slice(0, drawing));
};

function writeExpertise(p: string, expertise: Expertise): string {
  if (JSON.stringify(readExpertise(p)) === JSON.stringify(expertise)) return p;
  const children = kids(p);
  const drawing = children.findIndex(isDrawingRun);
  const tail = children.slice(drawing + 1);
  const { plain, highlight } = styles(tail, markOf(children));
  const lines = [...expertise.items.map((i) => `**${i.label}** ${i.text}`), ...(expertise.motto ? [`**${expertise.motto}**`] : [])];
  return rebuild(p, [...children.slice(0, drawing + 1), lines.map((l) => runsFor(l, plain, highlight)).join("<w:r><w:br /></w:r>")]);
}

/** A copy of a template element without what must stay unique or belongs to the original (ids, bookmarks, logos). */
const copy = (el: string) =>
  el
    .replace(/ w14:(paraId|textId)="[^"]*"/g, "")
    .replace(/<w:bookmark(Start|End)\b[^>]*\/>/g, "")
    .replace(/<w:r\b[^>]*>(?:(?!<\/w:r>)[\s\S])*?(<w:drawing|<mc:AlternateContent|<w:pict)[\s\S]*?<\/w:r>/g, "");

/**
 * Puts one text per slot paragraph, in order, with emphasis. Surplus paragraphs go; extra texts
 * clone the last slot paragraph, or `template` when the slot is empty. A last slot paragraph that
 * holds a drawing (the Areas of Expertise graphic) always takes the last text, so what follows
 * the graphic stays after it; extra texts are cloned in before it.
 */
type List = { slot: number[]; texts: string[]; after: number; template?: string; write?: (p: string, text: string) => string };
function fill(children: Kids, ...lists: List[]): Kids {
  // Indices stay those of `children` while several (possibly interleaved) lists are filled.
  const out: Kids[] = children.map((k) => [k]);
  for (const { slot: all, texts: allTexts, after, template, write = setRich } of lists) {
    const anchor = all.length && allTexts.length && hasDrawing(children[all.at(-1)!]!) ? all.at(-1)! : null;
    const slot = anchor === null ? all : all.slice(0, -1);
    const texts = anchor === null ? allTexts : allTexts.slice(0, -1);
    if (anchor !== null) out[anchor] = [write(children[anchor]!, allTexts.at(-1)!)];
    slot.forEach((at, i) => {
      out[at] = i < texts.length ? [write(children[at]!, texts[i]!)] : [];
    });
    const source = slot.length ? children[slot.at(-1)!] : anchor !== null ? children[anchor] : template;
    if (texts.length > slot.length) {
      if (!source) throw new Error("the template has no paragraph to copy for this list");
      const clones = texts.slice(slot.length).map((t) => write(copy(source), t));
      if (slot.length) out[slot.at(-1)!] = [...out[slot.at(-1)!]!, ...clones];
      else if (anchor !== null) out[anchor] = [...clones, ...out[anchor]!];
      else out[after] = [...out[after]!, ...clones];
    }
  }
  return out.flat();
}
const contentOf = (children: Kids, from = 0, to = children.length) => {
  const at: number[] = [];
  for (let i = from; i < to; i++) if (isContent(children[i]!)) at.push(i);
  return at;
};
// A multi-paragraph text (a role summary, an education text) separates its paragraphs with a blank
// line; a single "\n" is a line break inside a paragraph, as markup() reads one.
const PARAGRAPHS = "\n\n";
const lines = (s: string) => (s ? s.split(PARAGRAPHS) : []);
const plainWrite = (p: string, t: string) => setText(p, [t]);

// --- The demo CV's places -------------------------------------------------------------------

type Places = {
  doc: string;
  body: Kids;
  table: number;
  rows: Kids;
  profileCell: string;
  achievementsCell: string;
  mainCell: string;
};

function places(doc: string): Places {
  const bodyEl = doc.slice(doc.indexOf("<w:body"), doc.lastIndexOf("</w:body>") + "</w:body>".length);
  const body = kids(bodyEl);
  const table = body.findIndex((k) => k.startsWith("<w:tbl"));
  const rows = kids(body[table] ?? "<x></x>").filter((k) => k.startsWith("<w:tr"));
  const cells = (row: string | undefined) => kids(row ?? "<x></x>").filter((k) => k.startsWith("<w:tc"));
  const [profileCell, achievementsCell] = cells(rows[0]);
  const [mainCell] = cells(rows.at(-1));
  if (!profileCell || !achievementsCell || !mainCell) throw new Error("the template CV does not have the demo CV's layout");
  return { doc, body, table, rows, profileCell, achievementsCell, mainCell };
}

function write(p: Places, cells: { profile: string; achievements: string; main: string }): string {
  const rowKids = (row: string) => kids(row);
  const first = rowKids(p.rows[0]!).map((k) => (k === p.profileCell ? cells.profile : k === p.achievementsCell ? cells.achievements : k));
  const last = rowKids(p.rows.at(-1)!).map((k) => (k === p.mainCell ? cells.main : k));
  const rows = [rebuild(p.rows[0]!, first), ...p.rows.slice(1, -1), rebuild(p.rows.at(-1)!, last)];
  let r = 0;
  const table = rebuild(p.body[p.table]!, kids(p.body[p.table]!).map((k) => (k.startsWith("<w:tr") ? rows[r++]! : k)));
  return replaceBody(p.doc, p.body.map((k, i) => (i === p.table ? table : k)));
}

function replaceBody(doc: string, body: Kids): string {
  const start = doc.indexOf("<w:body");
  const end = doc.lastIndexOf("</w:body>") + "</w:body>".length;
  return doc.slice(0, start) + rebuild(doc.slice(start, end), body) + doc.slice(end);
}

// The main cell: roles, then the closing sections, each starting at its heading paragraph.
function sections(main: Kids) {
  const [, education, languages, personal, passions] = FIXED_SECTIONS;
  const at = (heading: string) => {
    const i = main.findIndex((k) => isPara(k) && text(k) === heading);
    if (i < 0) throw new Error(`the template CV has no "${heading}" heading`);
    return i;
  };
  return { education: at(education), languages: at(languages), personal: at(personal), passions: at(passions) };
}

type Block = { kids: Kids; heading: number; org: number | null; summary: number[]; bullets: number[] };

/** Splits [from, to) into blocks that start at each `isStart` paragraph (and the logo paragraphs just before it). */
function blocks(main: Kids, from: number, to: number, isStart: (i: number) => boolean): { prefix: Kids; blocks: Kids[] } {
  const starts: number[] = [];
  for (let i = from; i < to; i++) {
    if (!isStart(i)) continue;
    let s = i;
    while (s - 1 > (starts.at(-1) ?? from - 1) && s - 1 >= from && isPara(main[s - 1]!) && !text(main[s - 1]!) && hasDrawing(main[s - 1]!)) s--;
    starts.push(s);
  }
  return {
    prefix: main.slice(from, starts[0] ?? to),
    blocks: starts.map((s, i) => main.slice(s, starts[i + 1] ?? to)),
  };
}

const startsOrg = (main: Kids, i: number) => {
  const next = contentOf(main, i + 1)[0];
  return next !== undefined && text(main[next]!).startsWith("|");
};

function roleBlock(block: Kids): Block {
  const heading = block.findIndex(isRoleHeading);
  const content = contentOf(block, heading + 1);
  const org = content[0] !== undefined && text(block[content[0]]!).startsWith("|") ? content[0] : null;
  const body = (org === null ? content : content.slice(1)).filter((i) => !ACHIEVEMENTS_LABEL.test(text(block[i]!)));
  // Bullets go only where the demo has a bullet mark; every other paragraph of the role is its summary.
  return { kids: block, heading, org, summary: body.filter((i) => !isBullet(block[i]!)), bullets: body.filter((i) => isBullet(block[i]!)) };
}

const isBullet = (p: string) => p.includes("<w:numPr>");
const between = (s: string) => s.replace(/^\|/, "").replace(/\|$/, "");
const titleAndDates = (s: string) => {
  const m = s.match(/^(.*?)\s*\(([^()]*)\)$/);
  return m ? { title: m[1]!, dates: m[2]! } : { title: s, dates: "" };
};

function readRole(b: Block, source: string): Role {
  const heading = text(b.kids[b.heading]!);
  const texts = (slot: number[]) => slot.map((i) => richOf(b.kids[i]!));
  const bullets = texts(b.bullets).map((t) => ({ text: t, sources: [source], flagged: false }));
  if (b.org === null) {
    const at = heading.indexOf(" at ");
    return { title: heading.slice(0, at), dates: "", organisation: heading.slice(at + 4), summary: texts(b.summary).join(PARAGRAPHS), bullets, condensed: true };
  }
  return { ...titleAndDates(heading), organisation: between(text(b.kids[b.org]!)), summary: texts(b.summary).join(PARAGRAPHS), bullets, condensed: false };
}

function writeRole(b: Block, role: Role, bulletTemplate: string): Kids {
  const segments = role.condensed ? (hasOrganisation(role) ? [`${role.title} `, "at", ` ${role.organisation}`] : [role.title]) : role.dates ? [`${role.title} `, `(${role.dates})`] : [role.title];
  if (segments.join("") !== roleHeading(role)) throw new Error("the DOCX role heading must match the CV shape's");
  const k = b.kids.map((p, i) => (i === b.heading ? setText(p, segments) : i === b.org ? setText(p, [showsOrganisationLine(role) ? `|${role.organisation}|` : ""]) : p));
  const top = b.org ?? b.heading;
  return fill(
    k,
    { slot: b.summary, texts: lines(role.summary), after: top, template: b.kids[top] },
    { slot: b.bullets, texts: role.bullets.map((x) => x.text), after: b.summary.at(-1) ?? top, template: bulletTemplate },
  );
}

function educationBlock(block: Kids) {
  const content = contentOf(block);
  return { kids: block, title: content[0]!, place: content[1]!, text: content.slice(2) };
}

// --- Reading the template as a CV, and writing a CV into it ---------------------------------

/** The demo CV's own content in the CV shape, read from the places the export writes. Exporting it changes nothing. */
export function readTemplateCv(template: Uint8Array, source: string): Cv {
  const p = places(strFromU8(unzipSync(template)["word/document.xml"]!));
  const main = kids(p.mainCell);
  const s = sections(main);
  const roles = blocks(main, 0, s.education, (i) => isRoleHeading(main[i]!)).blocks.map((b) => readRole(roleBlock(b), source));
  const education = blocks(main, s.education + 1, s.languages, (i) => isContent(main[i]!) && startsOrg(main, i)).blocks.map((b): Education => {
    const e = educationBlock(b);
    return { ...titleAndDates(text(b[e.title]!)), place: between(text(b[e.place]!)), text: e.text.map((i) => text(b[i]!)).join(PARAGRAPHS) };
  });
  const list = (from: number, to: number) => contentOf(main, from + 1, to).map((i) => text(main[i]!));
  const listOf = (cell: string) => contentOf(kids(cell)).map((i) => richOf(kids(cell)[i]!));
  return {
    title: "",
    intro: {
      profile: listOf(p.profileCell),
      careerAchievements: listOf(p.achievementsCell).map((t) => ({ text: t, sources: [source], flagged: false })),
      expertise: readExpertise(expertiseParagraph(p.achievementsCell)),
    },
    roles,
    education,
    languages: list(s.languages, s.personal),
    personal: list(s.personal, s.passions),
    passions: list(s.passions, main.length),
  };
}

function fillDocument(doc: string, cv: Cv): string {
  const p = places(doc);
  const intro = (cell: string, texts: string[]) => {
    const k = kids(cell);
    return rebuild(cell, fill(k, { slot: contentOf(k), texts, after: k.length - 1 }));
  };
  const achievements = intro(p.achievementsCell, cv.intro.careerAchievements.map((b) => b.text));
  const graphic = expertiseParagraph(achievements);
  const main = kids(p.mainCell);
  const s = sections(main);
  const bulletTemplate = main.find((k) => isContent(k) && isBullet(k))!;

  // Roles: each CV role takes the template block of the same organisation and kind (logo included),
  // in the CV's order; a role with no such block copies the first block of its kind, without the logo.
  const parsed = blocks(main, 0, s.education, (i) => isRoleHeading(main[i]!));
  const templates = parsed.blocks.map(roleBlock);
  const used = new Set<Block>();
  const kindOf = (b: Block) => b.org === null;
  const roles = cv.roles.flatMap((role) => {
    const key = role.organisation.trim().toLowerCase();
    let b = templates.find((t) => !used.has(t) && kindOf(t) === role.condensed && readRole(t, "").organisation.trim().toLowerCase() === key);
    if (b) used.add(b);
    else {
      const like = templates.find((t) => kindOf(t) === role.condensed) ?? templates[0]!;
      b = roleBlock(like.kids.map(copy));
    }
    return writeRole(b, role, bulletTemplate);
  });

  const eduParsed = blocks(main, s.education + 1, s.languages, (i) => isContent(main[i]!) && startsOrg(main, i));
  const education = cv.education.flatMap((e, i) => {
    const template = eduParsed.blocks[i] ?? eduParsed.blocks.at(-1)!.map(copy);
    const b = educationBlock(template);
    const k = b.kids.map((x, j) => (j === b.title ? setText(x, e.dates ? [`${e.title} `, `(${e.dates})`] : [e.title]) : j === b.place ? setText(x, [`|${e.place}|`]) : x));
    return fill(k, { slot: b.text, texts: lines(e.text), after: b.place, template: b.kids[b.place], write: plainWrite });
  });

  const closing = (from: number, to: number, items: string[], template?: string) => {
    const k = main.slice(from, to);
    return fill(k, { slot: contentOf(k, 1), texts: items, after: 0, template, write: plainWrite });
  };
  const personalSlot = contentOf(main, s.personal + 1, s.passions);
  const newMain = [
    ...parsed.prefix,
    ...roles,
    ...main.slice(s.education, s.education + 1),
    ...eduParsed.prefix,
    ...education,
    ...closing(s.languages, s.personal, cv.languages),
    ...closing(s.personal, s.passions, cv.personal),
    ...closing(s.passions, main.length, cv.passions, main[personalSlot.at(-1)!]),
  ];
  return write(p, {
    profile: intro(p.profileCell, cv.intro.profile),
    achievements: rebuild(achievements, kids(achievements).map((k) => (k === graphic ? writeExpertise(k, cv.intro.expertise) : k))),
    main: rebuild(p.mainCell, newMain),
  });
}

/**
 * Page 1's banner, as the demo CV shows it, with only the photo and the icons as pictures (#7). The
 * demo's banner is one picture (image8.png) with the name, a fixed title and the contact details
 * baked in. The export draws its dark band and grey strip as shapes, shows the same picture cropped
 * to the photo and to each of its three icons (phone, envelope, pin), and writes the name, the CV's
 * title and the contact details from `sources/contact.json` as visible text into the blank
 * paragraphs under it, so a reader and an ATS read the same banner. Every position, size and
 * colour is measured on image8.png, in its own pixels (2046×658, drawn over the anchor's extent).
 */
const BANNER = { cx: 7598979, cy: 2434021, x: -9523, y: -9523, px: 2046, py: 658 };
const bx = (px: number) => Math.round((px * BANNER.cx) / BANNER.px);
const by = (py: number) => Math.round((py * BANNER.cy) / BANNER.py);
const anchor = (id: number, behind: boolean, x: number, y: number, cx: number, cy: number, name: string, graphic: string) =>
  `<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${id}" behindDoc="${behind ? 1 : 0}" locked="0" layoutInCell="1" allowOverlap="1">` +
  `<wp:simplePos x="0" y="0" /><wp:positionH relativeFrom="column"><wp:posOffset>${BANNER.x + x}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>${BANNER.y + y}</wp:posOffset></wp:positionV>` +
  `<wp:extent cx="${cx}" cy="${cy}" /><wp:effectExtent l="0" t="0" r="0" b="0" /><wp:wrapNone /><wp:docPr id="${id}" name="${name}" /><a:graphic>${graphic}</a:graphic></wp:anchor></w:drawing></w:r>`;
const band = (id: number, top: number, bottom: number, fill: string, name: string) =>
  anchor(id, true, 0, by(top), BANNER.cx, by(bottom - top), name,
    `<a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr /><wps:spPr><a:xfrm><a:off x="0" y="0" /><a:ext cx="${BANNER.cx}" cy="${by(bottom - top)}" /></a:xfrm><a:prstGeom prst="rect"><a:avLst /></a:prstGeom><a:solidFill><a:srgbClr val="${fill}" /></a:solidFill><a:ln><a:noFill /></a:ln></wps:spPr><wps:bodyPr /></wps:wsp></a:graphicData>`);
/** A part of the banner picture, cropped (srcRect, in thousandths of a percent) and shown where the demo shows it, in front of the shapes. */
function crop(embed: string, id: number, name: string, [l, t, r, b]: [number, number, number, number]): string {
  const pct = (part: number, whole: number) => Math.round((part / whole) * 100000);
  const [cx, cy] = [bx(r - l), by(b - t)];
  return anchor(id, false, bx(l), by(t), cx, cy, name,
    `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="${name}" /><pic:cNvPicPr /></pic:nvPicPr><pic:blipFill><a:blip r:embed="${embed}" /><a:srcRect l="${pct(l, BANNER.px)}" t="${pct(t, BANNER.py)}" r="${pct(BANNER.px - r, BANNER.px)}" b="${pct(BANNER.py - b, BANNER.py)}" /><a:stretch><a:fillRect /></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0" /><a:ext cx="${cx}" cy="${cy}" /></a:xfrm><a:prstGeom prst="rect"><a:avLst /></a:prstGeom></pic:spPr></pic:pic></a:graphicData>`);
}
// The pictures' boxes in image8.png's pixels (left, top, right, bottom); docPr ids no other drawing in the demo uses.
const PICTURES: [number, string, [number, number, number, number]][] = [
  [7003, "Photo", [172, 59, 612, 652]],
  [7004, "Phone icon", [822, 269, 868, 326]],
  [7005, "Email icon", [822, 374, 875, 416]],
  [7006, "Location icon", [825, 449, 867, 507]],
];
// Anchors count from the column in EMU, indents in twips. The name and title start at x 824, the contact text at x 898.
const indent = (px: number) => Math.round((BANNER.x + bx(px)) / 635);
const run = (font: string, size: number, color: string, bold: boolean, t: string) =>
  `<w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:eastAsia="${font}" w:cs="${font}" />${bold ? "<w:b /><w:bCs />" : ""}<w:color w:val="${color}" /><w:sz w:val="${size}" /><w:szCs w:val="${size}" /></w:rPr><w:t xml:space="preserve">${escape(t)}</w:t></w:r>`;
/**
 * A banner line, exactly `twips` high. The heights put each baseline where the picture has it
 * (name 161, title 237, phone 301, email 395, location 491 px; checked in LibreOffice, which set
 * the earlier heights as low as Word did), and add up to the same total as before, so page 1's
 * body does not move (Daniel's check in Word, 2026-12-03).
 */
const line = (twips: number, x: number, runs: string) =>
  `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="${twips}" w:lineRule="exact" /><w:ind w:left="${indent(x)}" w:right="0" w:firstLine="0" /></w:pPr>${runs}</w:p>`;
// The title is a smaller, lighter face than the contact lines (cap height 27 px against 31).
const contactLine = (twips: number, value: string) => line(twips, 898, run("Calibri", 28, "A2A0A0", false, value));

function writeBanner(doc: string, title: string, contact: Contact): string {
  const p = places(doc);
  const banner = p.body[0]!;
  const under = p.body.slice(1, 8);
  const embed = banner.match(/<wp:anchor [\s\S]*?<a:blip r:embed="([^"]+)"/)?.[1];
  if (!embed || under.length < 7 || !under.every(isPara)) throw new Error("the template CV has no banner with blank lines under it");
  const shapes =
    band(7001, 0, 569, "2E2B2B", "Banner") + band(7002, 569, 598, "C8C8C8", "Banner strip") + PICTURES.map(([id, name, box]) => crop(embed, id, name, box)).join("");
  const pictureRun = /<w:r>(?:(?!<w:r>)[\s\S])*?<w:drawing>[\s\S]*?<\/w:drawing><\/w:r>/;
  const lines = [
    line(545, 824, run("Tahoma", 56, "BFBFBF", true, contact.name)),
    line(415, 824, run("Calibri Light", 24, "BCBCBC", false, title)),
    contactLine(380, contact.phone),
    contactLine(570, contact.email),
    contactLine(560, contact.location),
    // The demo's last two blank lines, sized so the banner's paragraphs keep their height (3360 twips in all).
    line(445, 824, ""),
    line(445, 824, ""),
  ];
  return replaceBody(doc, [banner.replace(pictureRun, shapes), ...lines, ...p.body.slice(8)]);
}

// The demo CV types its page footers ("Daniel Oor – Senior System Architect – Page 2") into the
// body, so they land mid-page as soon as the roles differ from the demo's. The export removes them
// and adds a real footer with a PAGE field, in the typed footer's own formatting, carrying the CV's
// title (Daniel's decision on #6). Page 1 has no footer, as in the demo (titlePg, no first footer).
const FOOTER_PART = "word/footer1.xml";
const FOOTER_REL = "rIdCvFooter";
const FOOTER_DISTANCE = 284; // twips from the page's bottom edge
const isTypedFooter = (k: string) => isPara(k) && FOOTER.test(text(k));
const isEmptyPara = (k: string) => isPara(k) && text(k) === "" && !hasDrawing(k);
/** Without the typed footer lines and the empty paragraphs around each (the demo's hand-made page breaks). */
function withoutTypedFooters(children: Kids): Kids {
  const drop = new Set<number>();
  children.forEach((k, i) => {
    if (!isTypedFooter(k)) return;
    drop.add(i);
    for (let j = i - 1; j >= 0 && isEmptyPara(children[j]!); j--) drop.add(j);
    for (let j = i + 1; j < children.length && isEmptyPara(children[j]!); j++) drop.add(j);
  });
  return children.filter((_, i) => !drop.has(i));
}
// Word adds an empty paragraph after a body that ends with a table, and on a full last page it
// spills onto a blank one. The export ends the body with its own: empty, 1 pt, no spacing.
const END_PARAGRAPH =
  '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact" /><w:rPr><w:sz w:val="2" /><w:szCs w:val="2" /></w:rPr></w:pPr></w:p>';

// The roles always start page 2 (Daniel's decision on #6). Word lets a table row split across
// pages, so the roles' row would flow up onto page 1 whenever page 1's columns end early. The
// export closes the table after page 1's row, puts a 1 pt paragraph that starts a new page between,
// and opens a second table with the same properties for the rest (the demo's spacer row, then the
// roles). Splitting before the roles' row instead left the spacer row as a blank page 2. It is "page break before", not a
// break run: the demo's page 1 is full, so that paragraph already lands at the top of page 2, and
// a break run there would leave page 2 blank (seen in LibreOffice).
const PAGE_BREAK =
  '<w:p><w:pPr><w:pageBreakBefore /><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact" /><w:rPr><w:sz w:val="2" /><w:szCs w:val="2" /></w:rPr></w:pPr></w:p>';

function breakBeforeRoles(doc: string): string {
  const p = places(doc);
  const table = p.body[p.table]!;
  const parts = kids(table);
  const settings = parts.filter((k) => !k.startsWith("<w:tr"));
  const rows = parts.filter((k) => k.startsWith("<w:tr"));
  const split = [rebuild(table, [...settings, rows[0]!]), PAGE_BREAK, rebuild(table, [...settings, ...rows.slice(1)])];
  return replaceBody(doc, p.body.flatMap((k, i) => (i === p.table ? split : [k])));
}

// The demo kept each role's heading with its text by typed page breaks, which the export removes.
// LibreOffice ignores keep-with-next between paragraphs of one table cell that splits across pages,
// and between table rows (both measured on #11); it does not split a row marked cantSplit.
// So the export gives the roles' cell one row per paragraph, all with the demo row's settings and
// its borderless cell, and puts each role's logo paragraphs, heading and organisation line, and
// each Achievements label, and each closing section's heading (Education, Language skills, …),
// in one unsplittable row with the paragraph after them. Page 1's row is
// left as it is.
function rolesAsRows(doc: string): string {
  const p = places(doc);
  const main = kids(p.mainCell);
  const s = sections(main);
  // The closing sections' headings too: splitting the cell lets one of them end a page as well.
  const withNext = new Set<number>([s.education, s.languages, s.personal, s.passions]);
  const { prefix, blocks: roles } = blocks(main, 0, s.education, (i) => isRoleHeading(main[i]!));
  let offset = prefix.length;
  for (const block of roles) {
    const b = roleBlock(block);
    block.forEach((k, i) => {
      if (i <= b.heading || i === b.org || ACHIEVEMENTS_LABEL.test(text(k))) withNext.add(offset + i);
    });
    offset += block.length;
  }
  // Each group is one row: a paragraph to keep takes into its row every paragraph up to and
  // including the next one with text (the demo puts an empty paragraph after an organisation line).
  const groups: Kids[] = [];
  let holding = false;
  main.forEach((k, i) => {
    if (i === 0) return; // the cell's properties
    if (holding) groups.at(-1)!.push(k);
    else groups.push([k]);
    holding = withNext.has(i) || (holding && !isContent(k));
  });
  const row = p.rows.at(-1)!;
  const settings = kids(row).filter((k) => !k.startsWith("<w:tc"));
  // The first row keeps the demo row's ids; the copies drop them, as ids must stay unique.
  const copy = row.replace(/ w14:paraId="[^"]*"| wp14:textId="[^"]*"/g, "");
  const rows = groups.map((g, i) =>
    rebuild(i === 0 ? row : copy, [...settings.map((k) => (g.length > 1 && k.startsWith("<w:trPr") ? k.replace(/<w:cantSplit w:val="0" \/>/, "<w:cantSplit />") : k)), rebuild(p.mainCell, [main[0]!, ...g])]),
  );
  const table = p.body[p.table]!;
  return replaceBody(doc, p.body.map((k, i) => (i === p.table ? rebuild(table, kids(table).flatMap((r) => (r === row ? rows : [r]))) : k)));
}

/** The export's page layout: the real footer in place of the typed ones, the roles on a new page, and the roles' cell as rows that keep each heading with its text. */
function pageLayout(files: Files, name: string, title: string): void {
  moveFooter(files, name, title);
  edit(files, "word/document.xml", rolesAsRows);
  edit(files, "word/document.xml", breakBeforeRoles);
}

function moveFooter(files: Files, name: string, title: string): void {
  let typed: string | undefined;
  edit(files, "word/document.xml", (doc) => {
    const p = places(doc);
    const main = kids(p.mainCell);
    typed = [...main, ...p.body].find(isTypedFooter);
    const inCell = write(p, { profile: p.profileCell, achievements: p.achievementsCell, main: rebuild(p.mainCell, withoutTypedFooters(main)) });
    const body = withoutTypedFooters(places(inCell).body);
    const sectPr = body.at(-1)!;
    if (!sectPr.startsWith("<w:sectPr")) throw new Error("the template CV's body does not end with its page settings");
    const settings = kids(sectPr);
    const cols = settings.findIndex((k) => k.startsWith("<w:cols"));
    // The demo's footer distance (720) is larger than its bottom margin (548): it never mattered
    // without a footer, but with one the text area would lose about three lines on every page,
    // page 1 included (measured with LibreOffice). At 284 the footer line fits inside the margin.
    const margins = settings.map((k) => (k.startsWith("<w:pgMar") ? k.replace(/w:footer="\d+"/, `w:footer="${FOOTER_DISTANCE}"`) : k));
    const withFooter = [`<w:footerReference w:type="default" r:id="${FOOTER_REL}" />`, ...margins.slice(0, cols + 1), "<w:titlePg />", ...margins.slice(cols + 1)];
    return replaceBody(inCell, [...body.slice(0, -1), END_PARAGRAPH, rebuild(sectPr, withFooter)]);
  });
  if (!typed) throw new Error("the template CV has no typed page footer to take the footer's look from");
  const style = rPrOf(kids(typed).filter(isTextRun).at(-1)!);
  const field = (inner: string) => `<w:r>${style}${inner}</w:r>`;
  const paragraph = setText(copy(typed), [`${name} – ${title} – Page `]).replace(
    /<\/w:p>$/,
    field('<w:fldChar w:fldCharType="begin" />') + field('<w:instrText xml:space="preserve"> PAGE </w:instrText>') + field('<w:fldChar w:fldCharType="separate" />') + field("<w:t>1</w:t>") + field('<w:fldChar w:fldCharType="end" />') + "</w:p>",
  );
  files[FOOTER_PART] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${paragraph}</w:ftr>`,
  );
  edit(files, "word/_rels/document.xml.rels", (rels) =>
    rels.replace("</Relationships>", `<Relationship Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml" Id="${FOOTER_REL}" /></Relationships>`),
  );
  edit(files, "[Content_Types].xml", (types) =>
    types.replace("</Types>", `<Override PartName="/${FOOTER_PART}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml" /></Types>`),
  );
}

type Files = Record<string, Uint8Array>;
function edit(files: Files, part: string, change: (xml: string) => string): void {
  const bytes = files[part];
  if (!bytes) throw new Error(`the template CV has no ${part}`);
  // Keep the part's byte-order mark: decoding drops it by default.
  files[part] = strToU8(change(new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)));
}
const zip = (files: Files) => new Uint8Array(zipSync(files));

/** Writes a CV's content into the template's own paragraphs; nothing else in the package changes. */
export function fillTemplate(template: Uint8Array, cv: Cv): Uint8Array<ArrayBuffer> {
  const files = unzipSync(template);
  edit(files, "word/document.xml", (xml) => fillDocument(xml, cv));
  return zip(files);
}

/** Applies the export's page layout (real footer naming `title`, roles on a new page, headings kept with their text); nothing else changes. */
export function withPageLayout(docx: Uint8Array, name: string, title: string): Uint8Array<ArrayBuffer> {
  const files = unzipSync(docx);
  pageLayout(files, name, title);
  return zip(files);
}

/** The exported CV: the template filled with the CV, the banner as shapes, photo and text, and the page layout. */
export function renderDocx(cv: Cv, { template, contact }: { template: Uint8Array; contact: Contact }): Uint8Array<ArrayBuffer> {
  const files = unzipSync(fillTemplate(template, cv));
  edit(files, "word/document.xml", (xml) => writeBanner(xml, cv.title, contact));
  pageLayout(files, contact.name, cv.title);
  return zip(files);
}
