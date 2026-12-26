/**
 * What a blank file of each kind is (blank-files.ts). A text file starts out with nothing in it. A picture, a PDF, a
 * document or a sound with nothing in it is a broken file, so those start as the simplest real one: a white picture, one
 * empty page, one empty sheet, one empty slide, a second of silence, a zip with no files.
 *
 * Own code: Node built-ins and this repository's own PNG, BMP, PPM and zip writers.
 */
import path from 'node:path';
import { encodeBmp, encodePngBytes, encodePnm, type Raster } from '../../models && skills/core/format-image.js';
import { writeZip } from '../../models && skills/core/zip-archive.js';

const TEXT_KINDS = new Set(('txt md markdown rst log csv tsv json jsonl yaml yml toml ini cfg conf xml html htm css scss '
  + 'js mjs cjs jsx ts mts tsx py rb rs go java kt c h cc cpp hpp cs php swift lua r sql sh bash zsh fish ps1 bat tex org srt vtt neuro').split(' '));
const BARE_NAMES = /^(readme|license|makefile|dockerfile|todo|notes|changelog)$/i;

const W = 1024, H = 768;
const white = (): Raster => ({ width: W, height: H, rgb: new Uint8Array(W * H * 3).fill(255) });

/** Codes of changing width, packed low bit first (GIF) or high bit first (JPEG). */
class Bits {
  private out: number[] = []; private acc = 0; private n = 0;
  constructor(private lowFirst: boolean) {}
  put(code: number, width: number): void {
    for (let i = 0; i < width; i++) {
      const bit = this.lowFirst ? (code >> i) & 1 : (code >> (width - 1 - i)) & 1;
      this.acc = this.lowFirst ? this.acc | (bit << this.n) : (this.acc << 1) | bit;
      if (++this.n === 8) { this.out.push(this.acc); this.acc = 0; this.n = 0; }
    }
  }
  done(): number[] { while (this.n) this.put(this.lowFirst ? 0 : 1, 1); return this.out; }
}

/** A white GIF: one two-colour picture, its single run of pixels compressed the way GIF does (LZW). */
function gif(): Buffer {
  const CLEAR = 4, END = 5;
  const bits = new Bits(true);
  let left = W * H;
  while (left > 0) {
    bits.put(CLEAR, left === W * H ? 3 : 12);
    // After a clear, the run is written as pieces of 1, 2, 3 ... pixels: each piece is the newest code of the table.
    let next = 6, width = 3;
    for (let len = 1; left > 0 && next < 4095; len++) {
      if (len > left) { // the tail is shorter than the newest piece: its own, older code (length n is code n + 4)
        bits.put(left === 1 ? 0 : left + 4, width); left = 0;
      } else { bits.put(len === 1 ? 0 : len + 4, width); left -= len; }
      if (len > 1) { next++; if (next === 1 << width && width < 12) width++; }
    }
    if (left <= 0) bits.put(END, width);
    else while (width < 12) width++;
  }
  const data = bits.done(), blocks: number[] = [];
  for (let i = 0; i < data.length; i += 255) { const b = data.slice(i, i + 255); blocks.push(b.length, ...b); }
  const u16 = (n: number) => [n & 255, n >> 8];
  return Buffer.from([...Buffer.from('GIF89a'), ...u16(W), ...u16(H), 0x80, 0, 0, 255, 255, 255, 0, 0, 0, 0x2c, 0, 0, 0, 0, ...u16(W), ...u16(H), 0, 2, ...blocks, 0, 0x3b]);
}

/** A white JPEG: one grey channel, every 8x8 block flat, so each block is "same as the last one" and "nothing more". */
function jpeg(): Buffer {
  const seg = (marker: number, body: number[]) => [0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255, ...body];
  const lengths = (...n: number[]) => [...n, ...new Array(16 - n.length).fill(0)];
  const bits = new Bits(false);
  for (let i = 0; i < (W / 8) * (H / 8); i++) {
    if (i === 0) { bits.put(0b10, 2); bits.put(127, 7); } else bits.put(0, 1);
    bits.put(0, 1);
  }
  const scan = bits.done().flatMap(b => (b === 0xff ? [0xff, 0] : [b]));
  return Buffer.from([0xff, 0xd8,
    ...seg(0xe0, [...Buffer.from('JFIF\0'), 1, 1, 0, 0, 1, 0, 1, 0, 0]),
    ...seg(0xdb, [0, ...new Array(64).fill(8)]),
    ...seg(0xc0, [8, H >> 8, H & 255, W >> 8, W & 255, 1, 1, 0x11, 0]),
    ...seg(0xc4, [0x00, ...lengths(1, 1), 0, 7]),
    ...seg(0xc4, [0x10, ...lengths(1), 0]),
    ...seg(0xda, [1, 1, 0, 0, 63, 0]), ...scan, 0xff, 0xd9]);
}

function pdf(): Buffer {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> >>'];
  let out = '%PDF-1.4\n';
  const at = objects.map((o, i) => { const pos = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return pos; });
  const table = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map(p => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}`;
  return Buffer.from(`${out}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`, 'latin1');
}

/** One second of silence. */
function wav(): Buffer {
  const rate = 44100, data = rate * 2, b = Buffer.alloc(44 + data);
  b.write('RIFF', 0); b.writeUInt32LE(36 + data, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(data, 40);
  return b;
}

// ── office files: a zip of small XML parts ──

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const zip = (parts: Record<string, string>): Buffer => writeZip(Object.entries(parts).map(([name, text]) => ({ name, data: Buffer.from(text, 'utf8'), stored: name === 'mimetype' })));
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = (...to: Array<[kind: string, target: string]>): string =>
  `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${to.map(([k, t], i) => `<Relationship Id="rId${i + 1}" Type="${OFFICE}/${k}" Target="${t}"/>`).join('')}</Relationships>`;
const types = (app: string, parts: Record<string, string>): string =>
  `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${Object.entries(parts).map(([p, t]) => `<Override PartName="/${p}" ContentType="application/vnd.openxmlformats-officedocument.${t.startsWith('theme') ? '' : `${app}.`}${t}+xml"/>`).join('')}</Types>`;

const docx = (): Buffer => zip({
  '[Content_Types].xml': types('wordprocessingml', { 'word/document.xml': 'document.main' }),
  '_rels/.rels': rels(['officeDocument', 'word/document.xml']),
  'word/document.xml': `${XML}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p/><w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`,
});

const xlsx = (): Buffer => zip({
  '[Content_Types].xml': types('spreadsheetml', { 'xl/workbook.xml': 'sheet.main', 'xl/worksheets/sheet1.xml': 'worksheet' }),
  '_rels/.rels': rels(['officeDocument', 'xl/workbook.xml']),
  'xl/workbook.xml': `${XML}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${OFFICE}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': rels(['worksheet', 'worksheets/sheet1.xml']),
  'xl/worksheets/sheet1.xml': `${XML}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData/></worksheet>`,
});

function pptx(): Buffer {
  const ns = `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${OFFICE}" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"`;
  const empty = '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree>';
  const colour = (name: string, hex: string) => `<a:${name}><a:srgbClr val="${hex}"/></a:${name}>`;
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const font = (n: string) => `<a:${n}><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:${n}>`;
  return zip({
    '[Content_Types].xml': types('presentationml', { 'ppt/presentation.xml': 'presentation.main', 'ppt/slides/slide1.xml': 'slide', 'ppt/slideLayouts/slideLayout1.xml': 'slideLayout', 'ppt/slideMasters/slideMaster1.xml': 'slideMaster', 'ppt/theme/theme1.xml': 'theme' }),
    '_rels/.rels': rels(['officeDocument', 'ppt/presentation.xml']),
    'ppt/presentation.xml': `${XML}<p:presentation ${ns}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': rels(['slideMaster', 'slideMasters/slideMaster1.xml'], ['slide', 'slides/slide1.xml'], ['theme', 'theme/theme1.xml']),
    'ppt/slides/slide1.xml': `${XML}<p:sld ${ns}><p:cSld>${empty}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`,
    'ppt/slides/_rels/slide1.xml.rels': rels(['slideLayout', '../slideLayouts/slideLayout1.xml']),
    'ppt/slideLayouts/slideLayout1.xml': `${XML}<p:sldLayout ${ns} type="blank"><p:cSld name="Blank">${empty}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`,
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels': rels(['slideMaster', '../slideMasters/slideMaster1.xml']),
    'ppt/slideMasters/slideMaster1.xml': `${XML}<p:sldMaster ${ns}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>${empty}</p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`,
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': rels(['slideLayout', '../slideLayouts/slideLayout1.xml'], ['theme', '../theme/theme1.xml']),
    'ppt/theme/theme1.xml': `${XML}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Blank"><a:themeElements><a:clrScheme name="Blank">${colour('dk1', '000000')}${colour('lt1', 'FFFFFF')}${colour('dk2', '333333')}${colour('lt2', 'EEEEEE')}${[1, 2, 3, 4, 5, 6].map(i => colour(`accent${i}`, (0x33 + i * 0x18).toString(16).toUpperCase().repeat(3))).join('')}${colour('hlink', '555555')}${colour('folHlink', '777777')}</a:clrScheme><a:fontScheme name="Blank">${font('majorFont')}${font('minorFont')}</a:fontScheme><a:fmtScheme name="Blank"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${`<a:ln w="9525">${fill}</a:ln>`.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`,
  });
}

/** LibreOffice's own kinds. The first part has to be the kind's name, not compressed. */
function open(kind: 'text' | 'spreadsheet' | 'presentation', body: string): Buffer {
  const mime = `application/vnd.oasis.opendocument.${kind}`;
  const ns = ['office', 'text', 'table'].map(n => `xmlns:${n}="urn:oasis:names:tc:opendocument:xmlns:${n}:1.0"`).join(' ');
  return zip({
    mimetype: mime,
    'META-INF/manifest.xml': `${XML}<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:version="1.2" manifest:media-type="${mime}"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>`,
    'content.xml': `${XML}<office:document-content ${ns} xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" office:version="1.2"><office:body><office:${kind}>${body}</office:${kind}></office:body></office:document-content>`,
  });
}

const MAKERS = new Map<string, () => Uint8Array>(Object.entries({
  png: () => encodePngBytes(white()), bmp: () => encodeBmp(white()), ppm: () => encodePnm(white()), gif, jpg: jpeg, jpeg,
  svg: () => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"></svg>\n`),
  pdf, docx, xlsx, pptx, wav, rtf: () => Buffer.from('{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}}\\pard\\par}\n'),
  odt: () => open('text', '<text:p/>'),
  ods: () => open('spreadsheet', '<table:table table:name="Sheet1"><table:table-column/><table:table-row><table:table-cell/></table:table-row></table:table>'),
  odp: () => open('presentation', '<draw:page draw:name="page1"/>'),
  zip: () => writeZip([]),
}));

const kindOf = (file: string): string => path.extname(path.basename(file)).slice(1).toLowerCase();

/** True for a kind that starts out with nothing in it: the only kinds the AI can read back as words. */
export function isTextKind(file: string): boolean {
  const ext = kindOf(file);
  return ext ? TEXT_KINDS.has(ext) : BARE_NAMES.test(path.basename(file));
}

/** The bytes of a blank file of this file's kind, or null for a kind that is not known (a video, a program). */
export function blankBytes(file: string): Uint8Array | null {
  if (isTextKind(file)) return new Uint8Array(0);
  return MAKERS.get(kindOf(file))?.() ?? null;
}

/** Whether a blank file of this kind can be made. */
export const canBeBlank = (file: string): boolean => isTextKind(file) || MAKERS.has(kindOf(file));
