/**
 * The Studio's pieces as files other programs open, and back: Word (.docx), Excel (.xlsx), PowerPoint (.pptx), calendars
 * (.ics), 3D prints (.stl), and plain text. Written by hand from the published formats with our own zip writer.
 *
 * What goes in and out is the words, the headings, lists and tables, the numbers and the formulas. Fonts, colours,
 * pictures, comments and macros in a file from elsewhere are left out, and import says so.
 */
import { readZip, writeZip, type ZipEntry } from "./zip-archive.js";
import { S, StudioError } from "./studio.js";
import type { StudioKind, StudioPiece } from "./studio-core.js";

type Calc = ReturnType<typeof S.calc>;
type Find = (name: string) => StudioPiece | null;
export interface OutFile { name: string; type: string; data: Buffer }
export interface InFile { kind: StudioKind; name: string; data: unknown; note: string }

const esc = (s: string): string => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const unesc = (s: string): string => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, h, d, n) => { const c = h ? parseInt(h, 16) : d ? Number(d) : 0; return c ? (c < 0x110000 ? String.fromCodePoint(c) : "") : ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" } as Record<string, string>)[n] ?? m; });
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const pack = (files: Record<string, string>): Buffer => writeZip(Object.entries(files).map(([name, text]): ZipEntry => ({ name, data: Buffer.from(XML + text, "utf8") })));
const types = (parts: Array<[string, string]>): string => `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${parts.map(([p, t]) => `<Override PartName="${p}" ContentType="application/vnd.openxmlformats-officedocument.${t}+xml"/>`).join("")}</Types>`;
const rels = (list: Array<[string, string]>): string => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([type, to], i) => `<Relationship Id="rId${i + 1}" Type="${OFFICE}/${type}" Target="${to}"/>`).join("")}</Relationships>`;

// ── what a line of writing is ──
const lineOf = S.lineOf;
/** **bold**, *italic* and `code` as runs. */
function runs(text: string): Array<{ t: string; b?: boolean; i?: boolean }> {
  return text.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`)/).filter(Boolean).map(t => t.length > 4 && t.startsWith("**") && t.endsWith("**") ? { t: t.slice(2, -2), b: true } : t.length > 2 && t[0] === "*" && t.endsWith("*") && t[1] !== "*" ? { t: t.slice(1, -1), i: true } : t.length > 2 && t[0] === "`" && t.endsWith("`") ? { t: t.slice(1, -1) } : { t });
}
/** A piece shown inside another: a sheet as its table, the rest as its words. */
function shown(p: StudioPiece | null, name: string, c: Calc): { rows?: string[][]; lines?: string[] } {
  if (!p) return { lines: [`(${name} is not there)`] };
  if (p.kind !== "sheet") return { lines: S.readOut(p, c).split("\n") };
  const u = S.used(p.data.cells);
  return { rows: Array.from({ length: u.rows }, (_, r) => Array.from({ length: u.cols }, (_x, k) => c.show(c.cell(p, S.refOf(k, r))))) };
}

// ── Word ──
function docx(p: StudioPiece, c: Calc, find: Find): Buffer {
  const W = (t: string): string => runs(t).map(r => `<w:r>${r.b || r.i ? `<w:rPr>${r.b ? "<w:b/>" : ""}${r.i ? "<w:i/>" : ""}</w:rPr>` : ""}<w:t xml:space="preserve">${esc(r.t)}</w:t></w:r>`).join("");
  const para = (style: string, text: string, extra = ""): string => `<w:p>${style || extra ? `<w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ""}${extra}</w:pPr>` : ""}${W(text)}</w:p>`;
  let lists = 1, inOl = false;
  const body = (p.data.text as string).split("\n").map(raw => {
    const l = lineOf(c.fill(raw)), lvl = Math.min(l.level, 2);
    if (l.kind === "ol" && !inOl) lists++; // each numbered list starts again at 1
    if (l.kind === "ol") inOl = true; else if (l.kind !== "ul" || lvl === 0) inOl = false;
    const num = (id: number): string => `<w:numPr><w:ilvl w:val="${lvl}"/><w:numId w:val="${id}"/></w:numPr>`;
    if (l.kind === "h") return para(`Heading${l.level}`, l.text);
    if (l.kind === "ul") return para("", l.text, num(1));
    if (l.kind === "ol") return para("", l.text, num(lists));
    if (l.kind === "todo") return para("", `${l.done ? "\u2611" : "\u2610"} ${l.text}`);
    if (l.kind === "quote") return para("Quote", l.text);
    if (l.kind === "piece") {
      const s = shown(find(l.text), l.text, c);
      if (!s.rows?.length) return (s.lines ?? []).map(x => para("", x)).join("");
      const wide = Math.max(...s.rows.map(r => r.length)), w = Math.floor(9000 / wide);
      return `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="${w * wide}" w:type="dxa"/></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${w}"/>`.repeat(wide)}</w:tblGrid>${s.rows.map(r => `<w:tr>${r.map(t => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/></w:tcPr><w:p><w:r><w:t xml:space="preserve">${esc(t)}</w:t></w:r></w:p></w:tc>`).join("")}</w:tr>`).join("")}</w:tbl><w:p/>`;
    }
    return para("", l.text);
  }).join("");
  const ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const lvl = (fmt: string, txt: (i: number) => string): string => [0, 1, 2].map(i => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${txt(i)}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>`).join("");
  const head = (n: number, size: number): string => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${size}"/></w:rPr></w:style>`;
  const side = (n: string): string => `<w:${n} w:val="single" w:sz="4" w:space="0" w:color="999999"/>`;
  return pack({
    "[Content_Types].xml": types([["/word/document.xml", "wordprocessingml.document.main"], ["/word/styles.xml", "wordprocessingml.styles"], ["/word/numbering.xml", "wordprocessingml.numbering"]]),
    "_rels/.rels": rels([["officeDocument", "word/document.xml"]]),
    "word/_rels/document.xml.rels": rels([["styles", "styles.xml"], ["numbering", "numbering.xml"]]),
    "word/document.xml": `<w:document ${ns}><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    "word/styles.xml": `<w:styles ${ns}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${head(1, 36)}${head(2, 28)}${head(3, 24)}<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="720"/></w:pPr><w:rPr><w:i/></w:rPr></w:style><w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map(side).join("")}</w:tblBorders></w:tblPr></w:style></w:styles>`,
    "word/numbering.xml": `<w:numbering ${ns}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${lvl("bullet", () => "\u2022")}</w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${lvl("decimal", i => `%${i + 1}.`)}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${Array.from({ length: lists - 1 }, (_, i) => `<w:num w:numId="${i + 2}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`).join("")}</w:numbering>`,
  });
}
type Parts = Map<string, string>;
function open(buf: Buffer): Parts {
  try { return new Map(readZip(buf).filter(e => /\.(xml|rels)$/i.test(e.name)).map(e => [e.name.replace(/^\//, ""), e.data.toString("utf8")])); } catch { throw new StudioError("That file cannot be opened. It may be damaged, or locked with a password."); }
}
const attr = (tag: string, name: string): string => unesc(new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag)?.[1] ?? "");
/** Every <tag ...>...</tag> of a name, outermost only for tags that do not hold themselves. */
const each = (xml: string, tag: string): Array<{ open: string; in: string }> => [...xml.matchAll(new RegExp(`<${tag}(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</${tag}>)`, "g"))].map(m => ({ open: m[1] ?? "", in: m[2] ?? "" }));
function relMap(parts: Parts, of: string): Map<string, { to: string; type: string }> {
  const cut = of.lastIndexOf("/"), xml = parts.get(`${of.slice(0, cut + 1)}_rels/${of.slice(cut + 1)}.rels`) ?? "", base = of.slice(0, cut + 1);
  return new Map(each(xml, "Relationship").map(r => {
    const to = attr(r.open, "Target"), full = to[0] === "/" ? to.slice(1) : base + to, out: string[] = [];
    for (const s of full.split("/")) if (s === "..") out.pop(); else if (s !== ".") out.push(s);
    return [attr(r.open, "Id"), { to: out.join("/"), type: attr(r.open, "Type").split("/").pop() ?? "" }];
  }));
}
function readDocx(buf: Buffer): string {
  const parts = open(buf), xml = parts.get("word/document.xml");
  if (!xml) throw new StudioError("There is no Word document in that file.");
  const styles = new Map(each(parts.get("word/styles.xml") ?? "", "w:style").map(s => [attr(s.open, "w:styleId"), attr(/<w:name\s[^>]*>/.exec(s.in)?.[0] ?? "", "w:val").toLowerCase()]));
  const numbering = parts.get("word/numbering.xml") ?? "";
  const kinds = new Map(each(numbering, "w:abstractNum").map(a => [attr(a.open, "w:abstractNumId"), each(a.in, "w:lvl").map(l => attr(/<w:numFmt\s[^>]*>/.exec(l.in)?.[0] ?? "", "w:val"))]));
  const nums = new Map(each(numbering, "w:num").map(n => [attr(n.open, "w:numId"), kinds.get(attr(/<w:abstractNumId\s[^>]*>/.exec(n.in)?.[0] ?? "", "w:val")) ?? []]));
  const body = /<w:body>([\s\S]*)<\/w:body>/.exec(xml)?.[1] ?? "";
  const words = (p: string): string => {
    const got = each(p.replace(/<w:del\s[\s\S]*?<\/w:del>/g, ""), "w:r").map(r => {
      const pr = /<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(r.in)?.[1] ?? "", on = (t: string): boolean => new RegExp(`<w:${t}(\\s*/>|\\s+w:val="(1|true|on)")`).test(pr);
      const t = [...r.in.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br(?:\s[^>]*)?\/>/g)].map(m => (m[1] !== undefined ? unesc(m[1]) : m[0].startsWith("<w:tab") ? "\t" : " ")).join("");
      return { t, b: on("b"), i: on("i") };
    });
    // Word cuts one bold word into many runs: join them first, and keep the blanks outside the stars.
    const joined: typeof got = [];
    for (const g of got) { const l = joined[joined.length - 1]; if (l && l.b === g.b && l.i === g.i) l.t += g.t; else if (g.t) joined.push({ ...g }); }
    return joined.map(r => { const mark = r.b ? "**" : r.i ? "*" : "", m = /^(\s*)([\s\S]*?)(\s*)$/.exec(r.t)!; return mark && m[2] && !m[2].includes("*") ? m[1] + mark + m[2] + mark + m[3] : r.t; }).join("");
  };
  const out: string[] = [], count = new Map<string, number>();
  for (const m of body.matchAll(/<w:tbl>([\s\S]*?)<\/w:tbl>|<w:p(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/w:p>)/g)) {
    if (m[1] !== undefined) { out.push(...each(m[1], "w:tr").map(r => each(r.in, "w:tc").map(t => each(t.in, "w:p").map(p => words(p.in)).join(" ").trim()).join("\t"))); continue; }
    const p = m[2] ?? "", style = styles.get(attr(/<w:pStyle\s[^>]*>/.exec(p)?.[0] ?? "", "w:val")) ?? "", text = words(p).trimEnd();
    const h = /^heading (\d)/.exec(style), id = attr(/<w:numId\s[^>]*>/.exec(p)?.[0] ?? "", "w:val"), lvl = Number(attr(/<w:ilvl\s[^>]*>/.exec(p)?.[0] ?? "", "w:val")) || 0;
    if (!text) { out.push(""); continue; }
    const plain = text.replace(/\*\*/g, "");
    if (style === "title") out.push(`# ${plain}`);
    else if (h) out.push(`${"#".repeat(Math.min(3, Number(h[1])))} ${plain}`);
    else if (id && id !== "0" || /^list (bullet|number)/.test(style)) {
      const fmt = id ? nums.get(id)?.[lvl] ?? "bullet" : style.startsWith("list number") ? "decimal" : "bullet", key = `${id || style}:${lvl}`;
      if (fmt === "bullet" || fmt === "none") out.push(`${"  ".repeat(lvl)}- ${text}`);
      else { count.set(key, (count.get(key) ?? 0) + 1); out.push(`${"  ".repeat(lvl)}${count.get(key)}. ${text}`); }
    } else if (/quote/.test(style)) out.push(`> ${text}`);
    else if (/^[\u2610\u2611]\s/.test(text)) out.push(`[${text[0] === "\u2611" ? "x" : " "}] ${text.slice(2)}`);
    else out.push(text);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

// ── Excel ──
/** Formulas Excel knows under another name, or not at all without the value beside it. */
const foreign = (f: string): boolean => /[\p{L}\p{N}_']!/u.test(f);
function xlsx(p: StudioPiece, c: Calc): Buffer {
  const u = S.used(p.data.cells), rows: string[] = [];
  for (let r = 0; r < u.rows; r++) {
    let cells = "";
    for (let k = 0; k < u.cols; k++) {
      const ref = S.refOf(k, r), raw = p.data.cells[ref] as string | undefined;
      if (raw === undefined) continue;
      const v = c.cell(p, ref), f = raw[0] === "=" && !foreign(raw) ? `<f>${esc(raw.slice(1).replace(/\bCONCAT\(/gi, "CONCATENATE(").replace(/;/g, ","))}</f>` : "";
      if (c.bad(v)) cells += `<c r="${ref}" t="str">${f}<v>${esc(c.show(v))}</v></c>`;
      else if (typeof v === "number") cells += `<c r="${ref}"${/^-?\d+(\.\d+)?%$/.test(raw) ? ' s="1"' : ""}>${f}<v>${v}</v></c>`;
      else if (typeof v === "boolean") cells += `<c r="${ref}" t="b">${f}<v>${v ? 1 : 0}</v></c>`;
      else cells += f ? `<c r="${ref}" t="str">${f}<v>${esc(String(v))}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(String(v))}</t></is></c>`;
    }
    if (cells) rows.push(`<row r="${r + 1}">${cells}</row>`);
  }
  const main = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"', tab = esc(p.name.replace(/[[\]*?:/\\]/g, " ").slice(0, 31));
  return pack({
    "[Content_Types].xml": types([["/xl/workbook.xml", "spreadsheetml.sheet.main"], ["/xl/worksheets/sheet1.xml", "spreadsheetml.worksheet"], ["/xl/styles.xml", "spreadsheetml.styles"]]),
    "_rels/.rels": rels([["officeDocument", "xl/workbook.xml"]]),
    "xl/_rels/workbook.xml.rels": rels([["worksheet", "worksheets/sheet1.xml"], ["styles", "styles.xml"]]),
    "xl/workbook.xml": `<workbook ${main} xmlns:r="${OFFICE}"><sheets><sheet name="${tab}" sheetId="1" r:id="rId1"/></sheets><calcPr fullCalcOnLoad="1"/></workbook>`,
    "xl/worksheets/sheet1.xml": `<worksheet ${main}><sheetData>${rows.join("")}</sheetData></worksheet>`,
    "xl/styles.xml": `<styleSheet ${main}><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf xfId="0"/><xf numFmtId="10" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
  });
}
function readXlsx(buf: Buffer): { cells: Record<string, string>; note: string } {
  const parts = open(buf), book = parts.get("xl/workbook.xml");
  if (!book) throw new StudioError("There is no Excel sheet in that file.");
  const links = relMap(parts, "xl/workbook.xml"), sheets = each(book, "sheet"), first = links.get(attr(sheets[0]?.open ?? "", "r:id"));
  const xml = parts.get(first?.to ?? "xl/worksheets/sheet1.xml") ?? "";
  const text = (x: string): string => each(x.replace(/<rPh[\s\S]*?<\/rPh>/g, ""), "t").map(t => unesc(t.in)).join("");
  const shared = each(parts.get("xl/sharedStrings.xml") ?? "", "si").map(s => text(s.in));
  // Which styles are dates: Excel keeps a date as a number of days.
  const look = parts.get("xl/styles.xml") ?? "", codes = new Map(each(look, "numFmt").map(n => [attr(n.open, "numFmtId"), attr(n.open, "formatCode")]));
  const dates = each(/<cellXfs[\s\S]*?<\/cellXfs>/.exec(look)?.[0] ?? "", "xf").map(x => { const id = attr(x.open, "numFmtId"), n = Number(id); return (n >= 14 && n <= 17) || n === 22 || /[yd]/i.test((codes.get(id) ?? "").replace(/"[^"]*"|\[[^\]]*\]/g, "")); });
  const early = /<workbookPr[^>]*date1904="(1|true)"/.test(book) ? 24107 : 25569;
  const cells: Record<string, string> = {};
  let out = 0, lost = 0;
  for (const c of each(xml, "c")) {
    const ref = attr(c.open, "r"), t = attr(c.open, "t"), v = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(c.in)?.[1], f = /<f(?:\s[^>]*)?>([\s\S]*?)<\/f>/.exec(c.in)?.[1];
    if (!S.cellAt(ref)) { if (v !== undefined) out++; continue; }
    let s = t === "s" ? shared[Number(v)] ?? "" : t === "inlineStr" ? text(c.in) : v === undefined ? "" : t === "b" ? (v === "1" ? "yes" : "no") : unesc(v);
    if ((!t || t === "n") && v !== undefined && dates[Number(attr(c.open, "s")) || 0] && Number(v) > 0) s = new Date(Math.round((Number(v) - early) * 86400000)).toISOString().slice(0, 10);
    if (f) { const mine = `=${unesc(f).replace(/\bCONCATENATE\(/gi, "CONCAT(").replace(/_xlfn\./g, "")}`; if (works(mine)) s = mine; else lost++; }
    if (s !== "") cells[ref] = s;
  }
  return { cells, note: [sheets.length > 1 ? `Only the first of its ${sheets.length} sheets was taken.` : "", lost ? `${lost} formulas the Studio does not know were kept as their last value.` : "", out ? `${out} cells past the edge of the sheet were left out.` : ""].filter(Boolean).join(" ") };
}
/** Whether a formula only uses what the Studio has, tried on an empty sheet. */
function works(f: string): boolean {
  if (foreign(f) || /[[\]{}#]/.test(f.replace(/"[^"]*"/g, ""))) return false;
  const c = S.calc(() => null), v = c.show(c.cell({ name: "x", kind: "sheet", data: { cells: { A1: f.replace(/\$?\b[A-Z]{1,2}\$?\d{1,4}\b(?!\()/g, "B1"), B1: "1" } } }, "A1"));
  return v !== "#NAME?" && v !== "#ERROR";
}

// ── PowerPoint ──
function pptx(p: StudioPiece, c: Calc, find: Find): Buffer {
  const A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="' + OFFICE + '" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
  const group = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
  const bg = '<p:bg><p:bgPr><a:solidFill><a:srgbClr val="151515"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>';
  const box = (id: number, name: string, ph: string, y: number, h: number, paras: string): string => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ${ph}/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="700000" y="${y}"/><a:ext cx="10792000" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr><a:normAutofit/></a:bodyPr><a:lstStyle/>${paras || "<a:p/>"}</p:txBody></p:sp>`;
  const run = (t: string, size: number, b = false, i = false): string => `<a:r><a:rPr lang="en-US" sz="${size}"${b ? ' b="1"' : ""}${i ? ' i="1"' : ""}><a:solidFill><a:srgbClr val="F0F0F0"/></a:solidFill></a:rPr><a:t>${esc(t)}</a:t></a:r>`;
  const para = (raw: string): string => {
    const l = lineOf(raw), size = l.kind === "h" ? 2800 : 2200, text = l.kind === "todo" ? `${l.done ? "\u2611" : "\u2610"} ${l.text}` : l.text, list = l.kind === "ul" || l.kind === "ol";
    return `<a:p><a:pPr${list ? ` marL="${342900 + 400000 * l.level}" indent="-342900"` : ' marL="0" indent="0"'}>${list ? (l.kind === "ul" ? '<a:buChar char="&#8226;"/>' : '<a:buAutoNum type="arabicPeriod"/>') : "<a:buNone/>"}</a:pPr>${runs(text).map(r => run(r.t, size, !!r.b || l.kind === "h", !!r.i || l.kind === "quote")).join("")}</a:p>`;
  };
  const line = (n: string): string => `<a:${n} w="9525"><a:solidFill><a:srgbClr val="5A5A5A"/></a:solidFill></a:${n}>`;
  const table = (rows: string[][], y: number): string => {
    const wide = Math.max(...rows.map(r => r.length)), w = Math.floor(10792000 / wide), h = 370000;
    return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Table"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="700000" y="${y}"/><a:ext cx="${w * wide}" cy="${h * rows.length}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid>${`<a:gridCol w="${w}"/>`.repeat(wide)}</a:tblGrid>${rows.map(r => `<a:tr h="${h}">${r.map(t => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p>${t ? run(t, 1600) : ""}</a:p></a:txBody><a:tcPr>${["lnL", "lnR", "lnT", "lnB"].map(line).join("")}<a:noFill/></a:tcPr></a:tc>`).join("")}</a:tr>`).join("")}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
  };
  const slides = (p.data.slides as Array<{ title: string; body: string; piece: string; notes: string }>).map(s => {
    const lines = s.body ? c.fill(s.body).split("\n") : [], got = s.piece ? shown(find(s.piece), s.piece, c) : {};
    const bodyH = got.rows?.length ? (lines.length ? Math.min(2600000, lines.length * 420000) : 0) : 4500000;
    return `<p:sld ${A}><p:cSld>${bg}<p:spTree>${group}${box(2, "Title", 'type="title"', 500000, 1000000, `<a:p>${run(c.fill(s.title), 3800, true)}</a:p>`)}${bodyH ? box(3, "Body", 'idx="1"', 1700000, bodyH, [...lines, ...(got.lines ?? [])].map(para).join("")) : ""}${got.rows?.length ? table(got.rows.slice(0, 14), 1700000 + bodyH) : ""}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
  });
  const fill3 = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3), ln3 = '<a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>'.repeat(3);
  const colors = [["dk1", "000000"], ["lt1", "FFFFFF"], ["dk2", "151515"], ["lt2", "F0F0F0"], ["accent1", "B9B9B9"], ["accent2", "7D7D7D"], ["accent3", "D8D8D8"], ["accent4", "8FE3A8"], ["accent5", "FF9AA8"], ["accent6", "444444"], ["hlink", "B9B9B9"], ["folHlink", "7D7D7D"]].map(([n, v]) => `<a:${n}><a:srgbClr val="${v}"/></a:${n}>`).join("");
  const font = '<a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/>';
  const files: Record<string, string> = {
    "[Content_Types].xml": types([["/ppt/presentation.xml", "presentationml.presentation.main"], ["/ppt/slideMasters/slideMaster1.xml", "presentationml.slideMaster"], ["/ppt/slideLayouts/slideLayout1.xml", "presentationml.slideLayout"], ["/ppt/theme/theme1.xml", "theme"], ...slides.map((_, i): [string, string] => [`/ppt/slides/slide${i + 1}.xml`, "presentationml.slide"])]),
    "_rels/.rels": rels([["officeDocument", "ppt/presentation.xml"]]),
    "ppt/_rels/presentation.xml.rels": rels([["slideMaster", "slideMasters/slideMaster1.xml"], ...slides.map((_, i): [string, string] => ["slide", `slides/slide${i + 1}.xml`])]),
    "ppt/presentation.xml": `<p:presentation ${A}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join("")}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
    "ppt/slideMasters/slideMaster1.xml": `<p:sldMaster ${A}><p:cSld>${bg}<p:spTree>${group}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`,
    "ppt/slideMasters/_rels/slideMaster1.xml.rels": rels([["slideLayout", "../slideLayouts/slideLayout1.xml"], ["theme", "../theme/theme1.xml"]]),
    "ppt/slideLayouts/slideLayout1.xml": `<p:sldLayout ${A} type="obj"><p:cSld name="Title and words"><p:spTree>${group}${box(2, "Title", 'type="title"', 500000, 1000000, "")}${box(3, "Body", 'idx="1"', 1700000, 4500000, "")}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`,
    "ppt/slideLayouts/_rels/slideLayout1.xml.rels": rels([["slideMaster", "../slideMasters/slideMaster1.xml"]]),
    "ppt/theme/theme1.xml": `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Studio"><a:themeElements><a:clrScheme name="Studio">${colors}</a:clrScheme><a:fontScheme name="Studio"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme><a:fmtScheme name="Studio"><a:fillStyleLst>${fill3}</a:fillStyleLst><a:lnStyleLst>${ln3}</a:lnStyleLst><a:effectStyleLst>${"<a:effectStyle><a:effectLst/></a:effectStyle>".repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill3}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`,
  };
  slides.forEach((xml, i) => { files[`ppt/slides/slide${i + 1}.xml`] = xml; files[`ppt/slides/_rels/slide${i + 1}.xml.rels`] = rels([["slideLayout", "../slideLayouts/slideLayout1.xml"]]); });
  return pack(files);
}
function readPptx(buf: Buffer): unknown {
  const parts = open(buf), book = parts.get("ppt/presentation.xml");
  if (!book) throw new StudioError("There are no slides in that file.");
  const links = relMap(parts, "ppt/presentation.xml");
  const paras = (x: string): string[] => each(x, "a:p").map(p => { const t = [...p.in.matchAll(/<a:t>([\s\S]*?)<\/a:t>|<a:br\b[^>]*\/?>/g)].map(m => (m[1] === undefined ? " " : unesc(m[1]))).join("").trim(), lvl = Number(attr(/<a:pPr[^>]*>/.exec(p.in)?.[0] ?? "", "lvl")) || 0; return !t ? "" : /<a:buAutoNum/.test(p.in) ? `1. ${t}` : /<a:buChar/.test(p.in) || lvl ? `${"  ".repeat(lvl)}- ${t}` : t; });
  const slides = [...book.matchAll(/<p:sldId\s[^>]*>/g)].map(m => {
    const at = links.get(attr(m[0], "r:id"))?.to ?? "", xml = parts.get(at) ?? "", s = { title: "", body: [] as string[], notes: "" };
    for (const sp of each(xml, "p:sp")) {
      const ph = /<p:ph[^>]*>/.exec(sp.in)?.[0] ?? "", lines = paras(sp.in).filter(Boolean);
      if (/type="(title|ctrTitle)"/.test(ph) && !s.title) s.title = lines.map(l => l.replace(/^\s*(-|1\.) /, "")).join(" "); else if (!/type="(sldNum|dt|ftr)"/.test(ph)) s.body.push(...lines);
    }
    for (const r of each(xml, "a:tr")) s.body.push(each(r.in, "a:tc").map(t => paras(t.in).join(" ")).join("\t"));
    const notes = [...relMap(parts, at).values()].find(r => r.type === "notesSlide");
    if (notes) s.notes = each(parts.get(notes.to) ?? "", "p:sp").filter(x => /type="body"/.test(x.in)).flatMap(x => paras(x.in)).filter(Boolean).join(" ");
    return { ...s, body: s.body.join("\n"), piece: "" };
  });
  return { slides };
}

// ── calendars ──
const icsText = (s: string): string => s.replace(/[\\;,]/g, m => `\\${m}`).replace(/\n/g, "\\n");
function ics(p: StudioPiece): Buffer {
  const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, ""), flat = (d: string): string => d.replace(/-/g, ""), out = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//NeuroClaw//Studio//EN"];
  (p.data.events as Array<{ date: string; time: string; mins: number; title: string }>).forEach((e, i) => {
    const next = new Date(Date.parse(`${e.date}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
    out.push("BEGIN:VEVENT", `UID:${p.id}-${i}@neuroclaw`, `DTSTAMP:${stamp}`, ...(e.time ? [`DTSTART:${flat(e.date)}T${e.time.replace(":", "")}00`, `DURATION:PT${e.mins}M`] : [`DTSTART;VALUE=DATE:${flat(e.date)}`, `DTEND;VALUE=DATE:${flat(next)}`]), `SUMMARY:${icsText(e.title)}`, "END:VEVENT");
  });
  // No line over 75 bytes: the rest goes on the next one after a blank.
  const fold = (l: string): string => { let line = "", n = 0; for (const ch of l) { const b = Buffer.byteLength(ch); if (n + b > 74) { line += "\r\n "; n = 1; } line += ch; n += b; } return line; };
  return Buffer.from([...out, "END:VCALENDAR", ""].map(fold).join("\r\n"));
}
function readIcs(text: string): { data: unknown; note: string } {
  const lines = text.replace(/\r\n?/g, "\n").replace(/\n[ \t]/g, ""), events: object[] = [];
  let again = 0;
  for (const m of lines.matchAll(/BEGIN:VEVENT\n([\s\S]*?)END:VEVENT/g)) {
    const get = (k: string): string => new RegExp(`^${k}(?:;[^:\\n]*)?:(.*)$`, "m").exec(m[1])?.[1].trim() ?? "";
    /** A time with Z is world time: shown in this computer's own. */
    const when = (v: string): { date: string; time: string; ms: number } | null => {
      const d = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/.exec(v); if (!d) return null;
      const at = d[7] ? new Date(Date.UTC(+d[1], +d[2] - 1, +d[3], +d[4], +d[5])) : new Date(+d[1], +d[2] - 1, +d[3], +(d[4] ?? 0), +(d[5] ?? 0)), two = (n: number): string => String(n).padStart(2, "0");
      return { date: `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`, time: d[4] ? `${two(at.getHours())}:${two(at.getMinutes())}` : "", ms: at.getTime() };
    };
    const a = when(get("DTSTART")), b = when(get("DTEND")), d = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/.exec(get("DURATION"));
    if (!a) continue;
    if (get("RRULE")) again++;
    const mins = a.time && b ? (b.ms - a.ms) / 60000 : d ? Number(d[1] ?? 0) * 1440 + Number(d[2] ?? 0) * 60 + Number(d[3] ?? 0) : 60;
    events.push({ date: a.date, time: a.time, mins, title: get("SUMMARY").replace(/\\n/gi, " ").replace(/\\(.)/g, "$1") });
  }
  return { data: { events }, note: again ? `${again} repeating events are in it once.` : "" };
}

/** The ways out of each kind, first the one most people want. */
export const WAYS_OUT: Record<StudioKind, string[]> = { doc: ["docx", "md"], sheet: ["xlsx", "csv"], slides: ["pptx", "txt"], board: ["txt"], model: ["stl", "txt"], calendar: ["ics", "txt"], tasks: ["txt"], form: ["csv", "txt"] };
const MIME: Record<string, string> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation", ics: "text/calendar; charset=utf-8", stl: "model/stl", csv: "text/csv; charset=utf-8", md: "text/markdown; charset=utf-8", txt: "text/plain; charset=utf-8",
};
/** A cell another program would run as a formula is kept as words. */
const csvCell = (s: string): string => { const t = /^[=+@\t]|^-(?![\d.])/.test(s) ? `'${s}` : s; return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
export function exportPiece(p: StudioPiece, as: string, c: Calc, find: Find): OutFile {
  if (!WAYS_OUT[p.kind].includes(as)) throw new StudioError(`${p.name} can be saved as ${WAYS_OUT[p.kind].join(" or ")}.`);
  const csv = (rows: string[][]): Buffer => Buffer.from(`\ufeff${rows.map(r => r.map(csvCell).join(",")).join("\r\n")}\r\n`);
  const data = as === "docx" ? docx(p, c, find) : as === "xlsx" ? xlsx(p, c) : as === "pptx" ? pptx(p, c, find) : as === "ics" ? ics(p)
    : as === "stl" ? Buffer.from(S.stl(S.mesh(p.data, c.num), p.name))
    : as === "csv" ? csv(p.kind === "form" ? [p.data.questions.map((q: { q: string }) => q.q), ...p.data.answers] : shown(p, p.name, c).rows ?? [])
    : Buffer.from(`${p.kind === "doc" ? c.fill(p.data.text) : S.toText(p.kind, p.data)}\n`);
  return { name: `${p.name}.${as}`, type: MIME[as], data };
}
export function importFile(file: string, buf: Buffer): InFile {
  const ext = /\.([a-z0-9]+)$/i.exec(file)?.[1].toLowerCase() ?? "", name = file.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, ""), plain = "The words, lists and tables were taken. Fonts, colours and pictures were not.";
  if (ext === "docx") return { kind: "doc", name, data: { text: readDocx(buf) }, note: plain };
  if (ext === "xlsx" || ext === "xlsm") { const r = readXlsx(buf); return { kind: "sheet", name, data: { cells: r.cells }, note: r.note }; }
  if (ext === "pptx") return { kind: "slides", name, data: readPptx(buf), note: plain };
  const text = buf.toString("utf8").replace(/^\ufeff/, "");
  if (text.includes("\u0000") || text.slice(0, 4000).includes("\ufffd")) throw new StudioError("The Studio opens .docx, .xlsx, .pptx, .csv, .ics, .md and .txt files. This is something else.");
  if (ext === "ics") { const r = readIcs(text); return { kind: "calendar", name, data: r.data, note: r.note }; }
  if (ext === "csv" || ext === "tsv") {
    const cells: Record<string, string> = {}, rows = S.csvRows(text.replace(/\r\n?/g, "\n"), ext === "tsv" ? "\t" : undefined);
    rows.slice(0, S.MAX.rows).forEach((r, y) => r.slice(0, S.MAX.cols).forEach((v, x) => { if (v) cells[S.refOf(x, y)] = v; }));
    return { kind: "sheet", name, data: { cells }, note: rows.length > S.MAX.rows + 1 ? `Only the first ${S.MAX.rows} rows were taken.` : "" };
  }
  return { kind: "doc", name, data: { text }, note: "" };
}
