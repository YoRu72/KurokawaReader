// A Word document written straight as its XML parts — what PDF → DOCX needs of WordprocessingML and nothing
// more: paragraphs with their properties and runs, tables, pictures inline and anchored to the page, sections
// with their headers and footers, embedded fonts. The docx library built the same from objects and turned
// them to XML with a generic serializer, which for a book of a thousand pages took twenty seconds; strings
// appended take a fraction of one. The parts come out as JSZip entries so the finishing pass (fonts' other
// faces, settings) runs on them as before.

import type JSZip from 'jszip';

const NS_W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const NS_ALL = `xmlns:wpc="http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:wp14="http://schemas.microsoft.com/office/word/2010/wordprocessingDrawing" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:w10="urn:schemas-microsoft-com:office:word" ${NS_W} xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml" xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup" xmlns:wpi="http://schemas.microsoft.com/office/word/2010/wordprocessingInk" xmlns:wne="http://schemas.microsoft.com/office/word/2006/wordml" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" mc:Ignorable="w14 w15 wp14"`;
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const R_IMAGE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image';

/** Text made safe for XML: the five characters escaped, and the control characters XML cannot hold dropped. */

/**
 * A font's embedding permission (OS/2 fsType) made one an editable document's reader honours, when the font
 * allows embedding at all: old font makers (Fontographer…) wrote reserved bits there — "1" — which LibreOffice
 * reads as "not editable" and so leaves the font out, drawing the fallback's letters (a calligraphic heading
 * whose "K" draws «تصدير» shown as a plain K). Such a value becomes "editable embedding" (with its subsetting and
 * bitmap bits kept); one that is installable (0), editable, or restricted / print-only is left as it is.
 */
export function editableEmbedding(bytes: Uint8Array): Uint8Array {
  try {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0, n = dv.getUint16(4); i < n; i++) {
      const r = 12 + i * 16;
      if (bytes[r] !== 0x4f || bytes[r + 1] !== 0x53 || bytes[r + 2] !== 0x2f || bytes[r + 3] !== 0x32) continue; // 'OS/2'
      const at = dv.getUint32(r + 8) + 8;
      if (at + 2 > bytes.length) return bytes;
      const t = dv.getUint16(at);
      if (t === 0 || (t & 0x0008) || (t & 0x0006)) return bytes;
      dv.setUint16(at, (t & 0x0300) | 0x0008);
      return bytes;
    }
  } catch { /* not a font this reads: as it is */ }
  return bytes;
}

export function esc(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]!)).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '');
}
const att = (s: string) => esc(s);

export type Fonts = { ascii: string; hAnsi: string; cs: string; eastAsia: string };
const fontsXml = (f: Fonts | string) => (typeof f === 'string' ? `<w:rFonts w:ascii="${att(f)}" w:cs="${att(f)}" w:eastAsia="${att(f)}" w:hAnsi="${att(f)}"/>` : `<w:rFonts w:ascii="${att(f.ascii)}" w:cs="${att(f.cs)}" w:eastAsia="${att(f.eastAsia)}" w:hAnsi="${att(f.hAnsi)}"/>`);

/** A run's look (what docx's TextRun took). Sizes in half-points; `position` in half-points; `spacing` (letter
 *  spacing) in twips; `scale` a percentage. */
export type RunProps = { font?: Fonts | string; size?: number; bold?: boolean; italic?: boolean; color?: string; rtl?: boolean; scale?: number; spacing?: number; /** Its pairs of letters set nearer each other by the font's table, or not, where the document says otherwise. */ kern?: boolean; /** Its letters joined where its font joins them («fi»), or not, where the document says otherwise. */ joins?: boolean; position?: number; superScript?: boolean; eastAsiaRun?: boolean; /** underlined, in this colour (hex) */ underline?: string; strike?: boolean; /** shaded behind, this colour (hex) */ shading?: string; /** The language of its right-to-left text: a number Word writes there (a page's, a note's, a list's) is in that language's digits. */ lang?: string };

export function rPr(p: RunProps): string {
  let x = '';
  if (p.font) x += fontsXml(p.font);
  if (p.bold !== undefined) x += p.bold ? '<w:b/><w:bCs/>' : '<w:b w:val="false"/><w:bCs w:val="false"/>';
  if (p.italic !== undefined) x += p.italic ? '<w:i/><w:iCs/>' : '<w:i w:val="false"/><w:iCs w:val="false"/>';
  if (p.strike) x += '<w:strike/>';
  if (p.color) x += `<w:color w:val="${att(p.color)}"/>`;
  if (p.spacing) x += `<w:spacing w:val="${Math.round(p.spacing)}"/>`;
  if (p.scale && p.scale !== 100) x += `<w:w w:val="${Math.round(p.scale)}"/>`;
  if (p.kern !== undefined) x += `<w:kern w:val="${p.kern ? 2 : 0}"/>`;
  if (p.position) x += `<w:position w:val="${Math.round(p.position)}"/>`;
  if (p.size) x += `<w:sz w:val="${Math.round(p.size)}"/><w:szCs w:val="${Math.round(p.size)}"/>`;
  if (p.underline) x += `<w:u w:val="single" w:color="${att(p.underline)}"/>`;
  if (p.shading) x += `<w:shd w:val="clear" w:color="auto" w:fill="${att(p.shading)}"/>`;
  if (p.superScript) x += '<w:vertAlign w:val="superscript"/>';
  if (p.rtl) x += '<w:rtl/>';
  if (p.lang) x += `<w:lang w:bidi="${att(p.lang)}"/>`;
  if (p.joins !== undefined) x += `<w14:ligatures w14:val="${p.joins ? 'standard' : 'none'}"/>`;
  return x ? `<w:rPr>${x}</w:rPr>` : '';
}

/** A run of text: a line break before it when asked, a tab before it when asked, then the text. */
export function textRun(text: string, p: RunProps, opts: { br?: boolean; tab?: boolean } = {}): string {
  let inner = '';
  if (opts.br) inner += '<w:br/>';
  if (opts.tab) inner += '<w:tab/>';
  // (A place where a word may be broken is a sign of its own in Word: as a letter it would show its hyphen always.)
  if (text) inner += text.split('\u00ad').map((t) => (t ? `<w:t xml:space="preserve">${esc(t)}</w:t>` : '')).join('<w:softHyphen/>');
  return `<w:r>${rPr(p)}${inner}</w:r>`;
}
export const tabRun = (): string => '<w:r><w:tab/></w:r>';
/** A field (PAGE, …): its code, then `result` — the runs that show its last value until Word works it out
 *  again — each mark in the look `p` gives (Word takes a field's look from its code's first character). */
export function field(instr: string, result: string, p: RunProps): string {
  const r = rPr(p);
  return `<w:r>${r}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${r}<w:instrText xml:space="preserve"> ${esc(instr)} </w:instrText></w:r><w:r>${r}<w:fldChar w:fldCharType="separate"/></w:r>${result}<w:r>${r}<w:fldChar w:fldCharType="end"/></w:r>`;
}
/** A field whose result is paragraphs (a table of contents): its start, in the first of them, and its end, in the last. */
export const fieldStart = (instr: string): string => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${esc(instr)} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>`;
export const fieldEnd = '<w:r><w:fldChar w:fldCharType="end"/></w:r>';
/** One end of a named part of the document (`name` ends in the number that tells it from the others). */
export const bookmark = (name: string, end: 'start' | 'end'): string => { const id = (name.startsWith('_Page') ? 100000 : 8000) + +(/\d+$/.exec(name)?.[0] ?? 0); return end === 'start' ? `<w:bookmarkStart w:id="${id}" w:name="${att(name)}"/>` : `<w:bookmarkEnd w:id="${id}"/>`; };
export const columnBreak = (): string => '<w:r><w:br w:type="column"/></w:r>';
/** The mark of a note the text shows no number of. */
export const NO_MARK = '\u200c';
/** `mark`: the note's own, a letter or a sign, in place of Word's count, which goes on as if it were not there; or NO_MARK, one nobody sees. */
export const footnoteRef = (id: number, p?: RunProps, mark?: string): string => `<w:r>${p ? rPr(p) : '<w:rPr><w:vertAlign w:val="superscript"/></w:rPr>'}<w:footnoteReference${mark ? ' w:customMarkFollows="1"' : ''} w:id="${id}"/>${mark ? `<w:t>${esc(mark)}</w:t>` : ''}</w:r>`;
/** The note's own number, at its start. */
export const footnoteNum = (p?: RunProps): string => `<w:r>${p ? rPr(p) : '<w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr>'}<w:footnoteRef/></w:r>`;

export type Align = 'start' | 'end' | 'center' | 'both' | 'distribute' | 'left' | 'right' | 'lowKashida' | 'mediumKashida' | 'highKashida';
export type Frame = { x: number; y: number; w: number; h: number; rule?: 'auto' | 'atLeast' | 'exact'; anchorLock?: boolean };
/** A paragraph's properties (twips throughout). */
export type ParaProps = {
  /** A style of styles.xml (Title, Heading1–3: see DocxWriter.structure) and the outline level it carries. */
  style?: string; outline?: number;
  /** A list's item: its list (numbering.xml's w:num) and level. */
  num?: { id: number; lvl: number };
  bidi?: boolean; widowControl?: boolean; /** Its lines stay on one page. */ together?: boolean; align?: Align;
  indent?: { start?: number; end?: number; left?: number; right?: number; firstLine?: number; hanging?: number };
  /** (line: twips, or 240ths of a line for auto; a string is written as it is — a token filled in later.) */
  spacing?: { before?: number; after?: number; line?: number | string; lineRule?: 'exact' | 'auto' | 'atLeast' };
  tabs?: { type: 'left' | 'right' | 'center'; pos: number; /** Dots lead up to it. */ dots?: boolean }[];
  frame?: Frame;
  /** The paragraph mark's run properties. */
  mark?: RunProps;
  /** Rules over / under the paragraph (sz in eighths of a point, space in points). */
  borders?: { top?: { sz: number; color: string; space: number }; bottom?: { sz: number; color: string; space: number } };
  /** Section properties this paragraph carries (the last paragraph of a section that another follows). */
  sectPr?: string;
};

/** (In the order of the format's schema, as every list of properties here: Word may refuse a file that has them in another.) */
export function pPr(p: ParaProps): string {
  let x = '';
  if (p.style) x += `<w:pStyle w:val="${att(p.style)}"/>`;
  if (p.together) x += '<w:keepLines/>';
  if (p.frame) { const f = p.frame; x += `<w:framePr${f.anchorLock ? ' w:anchorLock="true"' : ''} w:w="${Math.round(f.w)}" w:h="${Math.round(f.h)}" w:x="${Math.round(f.x)}" w:y="${Math.round(f.y)}" w:hAnchor="page" w:vAnchor="page" w:hRule="${f.rule ?? 'auto'}" w:wrap="none"/>`; }
  if (p.widowControl === false) x += '<w:widowControl w:val="false"/>';
  if (p.num) x += `<w:numPr><w:ilvl w:val="${p.num.lvl}"/><w:numId w:val="${p.num.id}"/></w:numPr>`;
  if (p.borders && (p.borders.top || p.borders.bottom)) { const e = (n: string, b?: { sz: number; color: string; space: number }) => (b ? `<w:${n} w:val="single" w:sz="${Math.round(b.sz)}" w:space="${Math.round(b.space)}" w:color="${att(b.color)}"/>` : ''); x += `<w:pBdr>${e('top', p.borders.top)}${e('bottom', p.borders.bottom)}</w:pBdr>`; }
  if (p.tabs?.length) x += `<w:tabs>${p.tabs.map((t) => `<w:tab w:val="${t.type}"${t.dots ? ' w:leader="dot"' : ''} w:pos="${Math.round(t.pos)}"/>`).join('')}</w:tabs>`;
  if (p.bidi) x += '<w:bidi/>';
  if (p.spacing) { const s = p.spacing; x += `<w:spacing${s.after !== undefined ? ` w:after="${Math.round(s.after)}"` : ''}${s.before !== undefined ? ` w:before="${Math.round(s.before)}"` : ''}${s.line !== undefined ? ` w:line="${typeof s.line === 'string' ? s.line : Math.round(s.line)}"` : ''}${s.lineRule ? ` w:lineRule="${s.lineRule}"` : ''}/>`; }
  if (p.indent) { const i = p.indent; x += `<w:ind${i.start !== undefined ? ` w:start="${Math.round(i.start)}"` : ''}${i.end !== undefined ? ` w:end="${Math.round(i.end)}"` : ''}${i.left !== undefined ? ` w:left="${Math.round(i.left)}"` : ''}${i.right !== undefined ? ` w:right="${Math.round(i.right)}"` : ''}${i.firstLine !== undefined ? ` w:firstLine="${Math.round(i.firstLine)}"` : ''}${i.hanging !== undefined ? ` w:hanging="${Math.round(i.hanging)}"` : ''}/>`; }
  if (p.align) x += `<w:jc w:val="${p.align}"/>`;
  if (p.outline !== undefined) x += `<w:outlineLvl w:val="${p.outline}"/>`;
  if (p.mark) x += rPr(p.mark);
  if (p.sectPr) x += p.sectPr;
  return x ? `<w:pPr>${x}</w:pPr>` : '';
}
export const paragraph = (p: ParaProps, children: string): string => `<w:p>${pPr(p)}${children}</w:p>`;

/* ---------- tables ---------- */

export type Border = { style: 'none' | 'single'; size: number; color: string };
export type CellProps = { width: number; span?: number; vMerge?: 'restart' | 'continue'; vAlign?: 'top' | 'center' | 'bottom'; fill?: string; margins?: { top: number; bottom: number; left: number; right: number }; borders?: { top: Border; bottom: Border; left: Border; right: Border } };
/** float: a table at its own place on the page (twips from the page's corner), the text not wrapped round it.
 *  old: for the layout of Word 2010 and before, which counts the indent to the first cell's text: the room between that text and
 *  the table's edge. It is said for the whole table too, or Word takes its own usual room for it. */
export type TableProps = { width: number; columns: number[]; indent?: number; rtl?: boolean; borders: Border; layoutFixed?: boolean; float?: { x: number; y: number }; old?: number };
/** header: the table's header row, repeated at the top of each page the table runs onto. */
export type RowProps = { /** No page's end cuts it. */ whole?: boolean; height?: { value: number; rule: 'atLeast' | 'exact' | 'auto' }; header?: boolean };

const borderXml = (name: string, b: Border) => `<w:${name} w:val="${b.style}" w:color="${att(b.color)}" w:sz="${b.size}"/>`;
export function table(p: TableProps, rows: string): string {
  const b = p.borders;
  const borders = `<w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((n) => borderXml(n, b)).join('')}</w:tblBorders>`;
  const ind = p.indent !== undefined || p.old ? (p.indent ?? 0) + (p.old ?? 0) : undefined;
  const mar = p.old !== undefined ? `<w:tblCellMar><w:left w:type="dxa" w:w="${Math.round(p.old)}"/><w:right w:type="dxa" w:w="${Math.round(p.old)}"/></w:tblCellMar>` : '';
  const fl = p.float ? `<w:tblpPr w:leftFromText="0" w:rightFromText="0" w:topFromText="0" w:bottomFromText="0" w:vertAnchor="page" w:horzAnchor="page" w:tblpX="${Math.round(p.float.x)}" w:tblpY="${Math.round(p.float.y)}"/><w:tblOverlap w:val="overlap"/>` : '';
  return `<w:tbl><w:tblPr>${fl}${p.rtl ? '<w:bidiVisual/>' : '<w:bidiVisual w:val="0"/>'}<w:tblW w:type="dxa" w:w="${Math.round(p.width)}"/>${ind !== undefined ? `<w:tblInd w:type="dxa" w:w="${Math.round(ind)}"/>` : ''}${borders}${p.layoutFixed !== false ? '<w:tblLayout w:type="fixed"/>' : ''}${mar}</w:tblPr><w:tblGrid>${p.columns.map((w) => `<w:gridCol w:w="${Math.round(w)}"/>`).join('')}</w:tblGrid>${rows}</w:tbl>`;
}
export const tableRow = (p: RowProps, cells: string): string => `<w:tr>${p.height || p.header || p.whole ? `<w:trPr>${p.whole ? '<w:cantSplit/>' : ''}${p.height ? `<w:trHeight w:val="${Math.round(p.height.value)}" w:hRule="${p.height.rule}"/>` : ''}${p.header ? '<w:tblHeader/>' : ''}</w:trPr>` : ''}${cells}</w:tr>`;
export function tableCell(p: CellProps, content: string): string {
  let x = `<w:tcW w:type="dxa" w:w="${Math.round(p.width)}"/>`;
  if (p.span && p.span > 1) x += `<w:gridSpan w:val="${p.span}"/>`;
  if (p.vMerge) x += p.vMerge === 'restart' ? '<w:vMerge w:val="restart"/>' : '<w:vMerge/>';
  if (p.borders) { const b = p.borders; x += `<w:tcBorders>${borderXml('top', b.top)}${borderXml('left', b.left)}${borderXml('bottom', b.bottom)}${borderXml('right', b.right)}</w:tcBorders>`; }
  if (p.fill) x += `<w:shd w:val="clear" w:color="auto" w:fill="${att(p.fill)}"/>`;
  if (p.margins) { const m = p.margins; x += `<w:tcMar><w:top w:type="dxa" w:w="${Math.round(m.top)}"/><w:left w:type="dxa" w:w="${Math.round(m.left)}"/><w:bottom w:type="dxa" w:w="${Math.round(m.bottom)}"/><w:right w:type="dxa" w:w="${Math.round(m.right)}"/></w:tcMar>`; }
  if (p.vAlign) x += `<w:vAlign w:val="${p.vAlign}"/>`;
  // (A cell holds a paragraph at least.)
  return `<w:tc><w:tcPr>${x}</w:tcPr>${content || '<w:p/>'}</w:tc>`;
}

/* ---------- pictures ---------- */

/** A part of the package that holds paragraphs: the document's body, a header, a footer, the footnotes. Each
 *  keeps its own pictures (relationships are per part). */
export class Part {
  readonly rels: { id: string; type: string; target: string; external?: boolean }[] = [];
  readonly images: { name: string; data: Uint8Array }[] = [];
  constructor(readonly doc: DocxWriter) {}
  /** A picture filed under the part: its relationship id for the drawing. */
  image(data: Uint8Array, kind: 'png' | 'jpg'): string {
    const name = `${this.doc.mediaName(data, kind)}`;
    const had = this.rels.find((r) => r.target === `media/${name}`);
    if (had) return had.id;
    const id = `rId${this.doc.nextRel++}`;
    this.rels.push({ id, type: R_IMAGE, target: `media/${name}` });
    this.doc.media.set(name, data);
    return id;
  }
  relsXml(): string { return `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${REL_NS}">${this.rels.map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${att(r.target)}"${r.external ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`; }
}

const EMU_PX = 9525; // EMU per CSS pixel (96 dpi)
/** A drawing's place in EMU: a whole number of the format's, whatever was worked out (a number that is none makes Word refuse the file). */
const place = (v: number): number => (Number.isFinite(v) ? Math.max(-0x7fffffff, Math.min(0x7fffffff, Math.round(v))) : 0);
function picXml(rId: string, cx: number, cy: number, id: number, alt = ''): string {
  return `<wp:docPr id="${id}" name="" descr="${att(alt)}" title=""/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="" descr=""/><pic:cNvPicPr><a:picLocks noChangeAspect="1" noChangeArrowheads="1"/></pic:cNvPicPr></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rId}" cstate="none"/><a:srcRect/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr bwMode="auto"><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>`;
}
/** A picture in the line, `w`×`h` CSS pixels. */
export function inlineImage(part: Part, data: Uint8Array, kind: 'png' | 'jpg', w: number, h: number, alt = ''): string {
  const rId = part.image(data, kind); const cx = Math.round(w * EMU_PX), cy = Math.round(h * EMU_PX);
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent t="0" r="0" b="0" l="0"/>${picXml(rId, cx, cy, part.doc.nextDrawing++, alt)}</wp:inline></w:drawing></w:r>`;
}
/** A picture behind the text at a place on the page (EMU offsets from the page's corner), `w`×`h` CSS pixels. */
export function anchoredImage(part: Part, data: Uint8Array, kind: 'png' | 'jpg', w: number, h: number, xEmu: number, yEmu: number, z: number, inLine = false, alt = ''): string {
  const rId = part.image(data, kind); const cx = Math.round(w * EMU_PX), cy = Math.round(h * EMU_PX);
  return `<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" allowOverlap="1" behindDoc="1" locked="1" layoutInCell="1" relativeHeight="${z}"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${place(xEmu)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="${inLine ? 'line' : 'page'}"><wp:posOffset>${place(yEmu)}</wp:posOffset></wp:positionV><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent t="0" r="0" b="0" l="0"/><wp:wrapNone/>${picXml(rId, cx, cy, part.doc.nextDrawing++, alt)}</wp:anchor></w:drawing></w:r>`;
}

/** Text set at an angle (a stamp, a label up the side of a poster): a text box floating in front of the page,
 *  turned by `rotDeg` (clockwise) about its centre, `w`×`h` CSS pixels, its unturned top-left at (xEmu, yEmu);
 *  `paras` the paragraphs inside it. No frame, no fill, the words tight to the box. (inLine: its top from the line it stands in.) */
export function anchoredTextBox(w: number, h: number, xEmu: number, yEmu: number, rotDeg: number, paras: string, z: number, id: number, inLine = false): string {
  const cx = Math.round(w * EMU_PX), cy = Math.round(h * EMU_PX); const rot = Math.round((((rotDeg % 360) + 360) % 360) * 60000);
  return `<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" allowOverlap="1" behindDoc="0" locked="1" layoutInCell="1" relativeHeight="${z}"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${place(xEmu)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="${inLine ? 'line' : 'page'}"><wp:posOffset>${place(yEmu)}</wp:posOffset></wp:positionV><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent t="0" r="0" b="0" l="0"/><wp:wrapNone/><wp:docPr id="${id}" name="" descr="" title=""/><wp:cNvGraphicFramePr/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm${rot ? ` rot="${rot}"` : ''}><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></wps:spPr><wps:txbx><w:txbxContent>${paras}</w:txbxContent></wps:txbx><wps:bodyPr rot="0" vert="horz" wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t" anchorCtr="0"><a:noAutofit/></wps:bodyPr></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`;
}

/* ---------- sections ---------- */

export type PageSetup = { width: number; height: number; margin: { top: number; right: number; bottom: number; left: number; header: number; footer: number; gutter?: number }; textDirection?: 'tbRl' };
export type Columns = { space: number; widths: number[] };
export type Section = {
  type: 'nextPage' | 'continuous'; page: PageSetup; columns?: Columns; /** In how many columns its notes stand, where not in as many as its text. */ noteCols?: number;
  /** The header's and footer's paragraphs (their own parts). */
  header?: { xml: string; part: Part }; footer?: { xml: string; part: Part };
  /** The even pages' own, where the document has odd and even heads (see DocxWriter.evenOdd); without them, the odd ones'. */
  evenHeader?: { xml: string; part: Part }; evenFooter?: { xml: string; part: Part };
  /** Its first page's own, where that has others than the pages after it (Word: «Different first page»). */
  first?: { header?: { xml: string; part: Part }; footer?: { xml: string; part: Part } };
  /** How its PAGE fields count: the number of its first page (else on from the section before) and the digits. */
  pageNumbers?: { start?: number; fmt?: 'decimal' | 'lowerRoman' | 'upperRoman' };
  /** The room over it, in twips: Word gives the first words of a column but the first none of their own (see flow). */
  above?: number;
  children: string[];
};

/** A paragraph a point high, for a place where the format wants one and the page has none. */
const HAIRLINE = '<w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/><w:szCs w:val="2"/></w:rPr>';
/** Text that ends in a table, closed with a paragraph, as Word itself always has it. */
const CLOSING = `<w:p><w:pPr>${HAIRLINE}</w:pPr></w:p>`, closed = (xml: string): string => (xml.endsWith('</w:tbl>') ? xml + CLOSING : xml);
/** Word's largest page: 22 inches, in twips ([MS-OI29500] 2.1.218); and its largest type, 1,638 points, in halves. */
const MAX_SIDE = 31680, MAX_TYPE = 3276;
const legal = (xml: string): string => xml.replace(/(<w:sz(?:Cs)? w:val=")(\d{4,})"/g, (_m, a: string, v: string) => `${a}${Math.min(MAX_TYPE, +v)}"`);
/** By how much a page larger than Word's largest is made smaller (1: not at all). */
export const fitOf = (width: number, height: number): number => Math.min(1, MAX_SIDE / Math.max(width, height));
/** What is told in points — places, sizes, spacings, pictures — `k` times as large. */
function shrunk(xml: string, k: number): string {
  // (Type goes down to the half point under: a line must not grow past its room.)
  const by = (v: string) => `${Math.round(+v * k)}`, all = (tag: string, names: string) => tag.replace(new RegExp(` ((?:${names}))="(-?\\d+)"`, 'g'), (_m, n: string, v: string) => ` ${n}="${by(v)}"`);
  return xml.replace(/<(w:sz(?:Cs)?|w:position|w:spacing|w:ind|w:tab|w:framePr|w:tblpPr|w:tblW|w:tblInd|w:gridCol|w:tcW|w:trHeight|w:top|w:left|w:bottom|w:right|wp:posOffset|wp:extent|a:ext|w:col|w:cols)( [^<>]*)?>(?:(-?\d+)(?=<\/wp:posOffset>))?/g, (tag, name: string, _a, off?: string) => {
    if (off !== undefined) return `<wp:posOffset>${by(off)}`;
    if (name.startsWith('w:sz')) return tag.replace(/"(\d+)"/, (_m, v: string) => `"${Math.max(2, Math.floor(+v * k))}"`);
    if (name === 'w:spacing') return all(tag, `w:val|w:before|w:after${/lineRule="(?:exact|atLeast)"/.test(tag) ? '|w:line' : ''}`);
    if (/^(?:wp:extent|a:ext)$/.test(name)) return all(tag, 'cx|cy');
    if (name === 'w:position' || name === 'w:trHeight') return all(tag, 'w:val');
    // (A border's sides have the names of a cell's margins, and no width.)
    return all(tag, 'w:w|w:h|w:x|w:y|w:pos|w:start|w:end|w:left|w:right|w:firstLine|w:hanging|w:tblpX|w:tblpY');
  });
}
/** A page larger than Word's largest (a poster, a plan, a deck of 1920 by 1080 points) made as large as that, and all that is on
 *  it with it, as on a sheet printed to fit. */
export function fitted(s: Section): Section {
  const k = fitOf(s.page.width, s.page.height), m = s.page.margin; if (k === 1) return s;
  s.page = { ...s.page, width: s.page.width * k, height: s.page.height * k, margin: { top: m.top * k, right: m.right * k, bottom: m.bottom * k, left: m.left * k, header: m.header * k, footer: m.footer * k, ...(m.gutter ? { gutter: m.gutter * k } : {}) } };
  if (s.columns) s.columns = { space: s.columns.space * k, widths: s.columns.widths.map((w) => w * k) };
  for (const p of [s.header, s.footer, s.evenHeader, s.evenFooter, s.first?.header, s.first?.footer]) if (p) p.xml = shrunk(p.xml, k);
  s.children = s.children.map((x) => shrunk(x, k));
  return s;
}

/* ---------- the document ---------- */

/** A font of the document's font table: its file when the document carries it, and what Word goes by to
 *  substitute it when it cannot use that file (or there is none): another name to look for, its PANOSE
 *  classification, character set, family kind, pitch and Unicode / code-page signature. */
export type FontDecl = { alt?: string; panose?: string; charset?: string; family?: 'roman' | 'swiss' | 'modern' | 'script' | 'decorative' | 'auto'; pitch?: 'variable' | 'fixed'; sig?: { usb: number[]; csb: number[] } };
export type EmbeddedFont = FontDecl & { name: string; data: Uint8Array; arabic?: boolean };

const hex8 = (v: number) => (v >>> 0).toString(16).toUpperCase().padStart(8, '0');
/** A w:font entry (children in the schema's order: altName, panose1, charset, family, pitch, sig, embeds). */
export function fontEntry(name: string, d: FontDecl & { arabic?: boolean }, embeds = ''): string {
  const sig = d.sig ?? { usb: [0, 0, 0, 0], csb: [0, 0] };
  return `<w:font w:name="${att(name)}">${d.alt && d.alt !== name && d.alt.length < 32 ? `<w:altName w:val="${att(d.alt)}"/>` : ''}${d.panose && /^[0-9A-F]{20}$/.test(d.panose) && d.panose !== '0'.repeat(20) ? `<w:panose1 w:val="${d.panose}"/>` : ''}<w:charset w:val="${d.charset ?? (d.arabic ? 'B2' : '00')}"/><w:family w:val="${d.family ?? 'auto'}"/><w:pitch w:val="${d.pitch ?? 'variable'}"/><w:sig w:usb0="${hex8(sig.usb[0])}" w:usb1="${hex8(sig.usb[1])}" w:usb2="${hex8(sig.usb[2])}" w:usb3="${hex8(sig.usb[3])}" w:csb0="${hex8(sig.csb[0])}" w:csb1="${hex8(sig.csb[1])}"/>${embeds}</w:font>`;
}

const R_LINK = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink';
/** The heading styles of a document to edit: Word's own names (so its navigation pane, contents and outline know
 *  them), each with its outline level; the look stays the paragraphs' own (direct formatting). */
const structureStyles = (looks: Looks, breaks: boolean, loose: boolean) => {
  // (A look worked back from the document's paragraphs — see docxstyles.ts — goes in the style of its name.)
  const look = (id: string) => looks.get(id) ?? { ppr: '', rpr: '', next: undefined };
  const run = (id: string) => (look(id).rpr ? `<w:rPr>${look(id).rpr}</w:rPr>` : '');
  const own = new Set(['Title', 'Heading1', 'Heading2', 'Heading3', 'FootnoteText']);
  return ([['Title', 'Title', -1], ['Heading1', 'heading 1', 0], ['Heading2', 'heading 2', 1], ['Heading3', 'heading 3', 2]] as const)
    .map(([id, name, lvl]) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="${look(id).next ?? 'Normal'}"/><w:uiPriority w:val="${lvl === -1 ? 10 : 9}"/><w:qFormat/><w:pPr>${loose ? '' : '<w:keepNext/><w:keepLines/>'}${breaks && lvl === 0 ? '<w:pageBreakBefore/>' : ''}${look(id).ppr}${lvl === -1 ? '' : `<w:outlineLvl w:val="${lvl}"/>`}</w:pPr>${run(id)}</w:style>`).join('')
  + [...looks].filter(([id]) => !own.has(id)).map(([id, l]) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${l.name}"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr>${l.ppr}</w:pPr>${run(id)}</w:style>`).join('')
  + `<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:uiPriority w:val="99"/><w:unhideWhenUsed/></w:style><w:style w:type="paragraph" w:styleId="FootnoteText"><w:name w:val="footnote text"/><w:basedOn w:val="Normal"/><w:uiPriority w:val="99"/>${look('FootnoteText').ppr ? `<w:pPr>${look('FootnoteText').ppr}</w:pPr>${run('FootnoteText')}` : ''}</w:style><w:style w:type="character" w:styleId="FootnoteReference"><w:name w:val="footnote reference"/><w:uiPriority w:val="99"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>`;
};
type Looks = Map<string, { name: string; ppr: string; rpr: string; next?: string }>;
export class DocxWriter {
  nextRel = 100; nextDrawing = 1;
  readonly media = new Map<string, Uint8Array>();
  readonly body = new Part(this);
  /** What each piece of the body is passed through before it is turned to bytes (the finishing pass's changes
   *  to the document's own XML — each local to a run or a section's properties). */
  fixBody: (xml: string) => string = (x) => x;
  // The body as it is written, section by section (see addSection), as UTF-8: a book's text is never one string
  // (a thousand pages of Arabic made one of 130 MB, and each pass over it — the finishing pass's, the encoder's —
  // another as big, which a phone's WebView could not hold).
  private bodyBytes: Uint8Array[] = [];
  private lastSect: string | null = null;
  private readonly enc = new TextEncoder();
  private readonly hfParts: { name: string; xml: string; part: Part; kind: 'header' | 'footer' }[] = [];
  private readonly hfRels: { id: string; type: string; target: string }[] = [];
  private nHeaders = 0; private nFooters = 0;
  /** For a document to edit: the heading styles (Title, Heading 1–3) in styles.xml, so Word's navigation pane and
   *  automatic contents see the headings. */
  structure = false;
  /** The document's styles as its paragraphs' looks tell them, by their ids (see docxstyles.ts); a Heading 1 starts a page. */
  looks: Looks = new Map(); chapterBreaks = false;
  /** Every page's end is told, line by line («As printed»): nothing need hold a heading to what follows it. */
  pagesTold = false;
  /** numbering.xml: each list's abstract definition and its w:num, by number (see listOf). */
  private readonly lists: string[] = [];
  /** A list: its levels (format, text, start, indents in twips), its w:num id (1, 2, …). */
  listOf(levels: { fmt: string; text: string; start: number; left: number; hanging: number; font?: string; color?: string; lang?: string }[]): number {
    const id = this.lists.length + 1;
    const lv = levels.map((l, i) => `<w:lvl w:ilvl="${i}"><w:start w:val="${Math.max(0, Math.round(l.start))}"/><w:numFmt w:val="${att(l.fmt)}"/><w:lvlText w:val="${att(l.text)}"/><w:lvlJc w:val="left"/><w:pPr><w:tabs><w:tab w:val="num" w:pos="${Math.round(l.left)}"/></w:tabs><w:ind w:start="${Math.round(l.left)}" w:hanging="${Math.round(l.hanging)}"/></w:pPr>${l.font || l.color || l.lang ? `<w:rPr>${l.font ? `<w:rFonts w:ascii="${att(l.font)}" w:hAnsi="${att(l.font)}" w:cs="${att(l.font)}"${/[\uf020-\uf0ff]/.test(l.text) ? ' w:hint="default"' : ''}/>` : ''}${l.color ? `<w:color w:val="${l.color}"/>` : ''}${l.lang ? `<w:rtl/><w:lang w:bidi="${att(l.lang)}"/>` : ''}</w:rPr>` : ''}</w:lvl>`).join('');
    this.lists.push(`<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="${levels.length > 1 ? 'multilevel' : 'singleLevel'}"/>${lv}</w:abstractNum>`);
    return id;
  }
  /** Footnotes: each note's paragraphs (footnotes.xml), by id (1, 2, …; 0 and -1 are the separators). */
  private notes: string[] = [];
  readonly notesPart = new Part(this);
  footnote(paras: string, k = 1): number { this.notes.push(legal(closed(k < 1 ? shrunk(paras, k) : paras))); return this.notes.length; }
  /** A link out of the document: its relationship id in the part (TargetMode External). */
  link(part: Part, url: string): string {
    const had = part.rels.find((r) => r.target === url && r.type === R_LINK); if (had) return had.id;
    const id = `rIdL${this.nextRel++}`; part.rels.push({ id, type: R_LINK, target: url, external: true }); return id;
  }
  constructor(readonly opts: { title?: string; creator?: string; rtl: boolean; defaultFont: Fonts | string; /** The language of its Latin, its East Asian and its right-to-left words, where known. */ lang?: { val?: string; eastAsia?: string; bidi?: string } }) {}
  newPart(): Part { return new Part(this); }
  mediaName(data: Uint8Array, kind: 'png' | 'jpg'): string {
    // (Named by a quick hash of the bytes, so one picture used twice is filed once.)
    let h = 0x811c9dc5; const step = (i: number) => { h ^= data[i]; h = Math.imul(h, 0x01000193); };
    for (let i = 0; i < Math.min(2048, data.length); i++) step(i);
    for (let i = Math.max(2048, data.length - 2048); i < data.length; i++) step(i);
    return `img${(h >>> 0).toString(16)}-${data.length}.${kind === 'jpg' ? 'jpeg' : 'png'}`;
  }

  private sectPrXml(s: Section, refs: string): string {
    const pg = s.page; const m = pg.margin, side = (v: number) => Math.round(Math.max(0, Math.min(MAX_SIDE, v))), end = (v: number) => Math.round(Math.max(-MAX_SIDE, Math.min(MAX_SIDE, v)));
    let x = '<w:sectPr>';
    x += refs;
    x += `<w:type w:val="${s.type}"/>`;
    x += `<w:pgSz w:w="${side(pg.width)}" w:h="${side(pg.height)}" w:orient="${pg.width > pg.height ? 'landscape' : 'portrait'}"/>`;
    x += `<w:pgMar w:top="${end(m.top)}" w:right="${side(m.right)}" w:bottom="${end(m.bottom)}" w:left="${side(m.left)}" w:header="${Math.round(m.header)}" w:footer="${Math.round(m.footer)}" w:gutter="${Math.round(m.gutter ?? 0)}"/>`;
    // (In the order the schema has them: page numbering, columns, text direction, grid.)
    const pn = s.pageNumbers;
    x += `<w:pgNumType${pn?.fmt ? ` w:fmt="${pn.fmt}"` : ''}${pn?.start !== undefined ? ` w:start="${Math.max(0, Math.round(pn.start))}"` : ''}/>`;
    if (s.columns) { const c = s.columns; x += `<w:cols w:space="${Math.round(c.space)}" w:num="${c.widths.length}" w:equalWidth="false">${c.widths.map((w, i) => `<w:col w:w="${Math.round(w)}"${i < c.widths.length - 1 ? ` w:space="${Math.round(c.space)}"` : ''}/>`).join('')}</w:cols>`; }
    if (s.noteCols) x += `<w15:footnoteColumns w:val="${s.noteCols}"/>`;
    if (s.first) x += '<w:titlePg/>';
    if (pg.textDirection) x += `<w:textDirection w:val="${pg.textDirection}"/>`;
    x += '<w:docGrid w:linePitch="360"/>';
    x += '</w:sectPr>';
    return x;
  }

  /** A section of the body, written now: its paragraphs (passed through fixBody) turned to bytes, its header and
   *  footer filed. Sections are added in order; pack closes the body. */
  addSection(s: Section): void {
    let refs = '';
    const file = (kind: 'header' | 'footer', type: 'default' | 'even' | 'first', p?: { xml: string; part: Part }) => {
      if (!p) return;
      const n = kind === 'header' ? ++this.nHeaders : ++this.nFooters, id = `${kind === 'header' ? 'rIdH' : 'rIdF'}${n}`, name = `${kind}${n}.xml`;
      this.hfParts.push({ name, xml: legal(p.xml), part: p.part, kind });
      this.hfRels.push({ id, type: `http://schemas.openxmlformats.org/officeDocument/2006/relationships/${kind}`, target: name });
      refs += `<w:${kind}Reference w:type="${type}" r:id="${id}"/>`;
    };
    // (With odd and even heads on, a section that names no even one shows the section before's: each names both.)
    file('header', 'default', s.header ?? s.evenHeader); if (this.evenOdd) file('header', 'even', s.evenHeader ?? s.header);
    file('footer', 'default', s.footer ?? s.evenFooter); if (this.evenOdd) file('footer', 'even', s.evenFooter ?? s.footer);
    if (s.first) { file('header', 'first', s.first.header); file('footer', 'first', s.first.footer); }
    // (The section's properties ride in a paragraph of their own at its end, as Word writes them — written with
    // the next section's text, once it is known not to be the last; the last section's close the body.)
    this.flow(s);
    this.lastSect = this.sectPrXml(s, refs);
  }
  /** What a section still open has so far, written now: a book whose pages are all of one section is no single string of it either.
   *  (Its properties come at its end: addSection.) */
  flow(s: Section): void {
    // (For text that flows — a document to edit — the paragraph a section's properties ride in is a hairline: an empty
    // paragraph at the type's size would add a line to the page wherever a section changes.)
    // (With room to keep over the columns it holds a hair of a space: LibreOffice passes over an empty one, room and all.)
    const before = this.lastSect !== null ? `<w:p><w:pPr>${this.thinSections ? HAIRLINE.replace('before="0"', `before="${s.above ?? 0}"`) : ''}${this.lastSect}</w:pPr>${this.thinSections && s.above ? '<w:r><w:rPr><w:sz w:val="2"/><w:szCs w:val="2"/></w:rPr><w:t xml:space="preserve">\u00a0</w:t></w:r>' : ''}</w:p>` : '';
    this.lastSect = null;
    this.bodyOut(before + s.children.join('')); s.children = [];
  }
  /** The document has odd and even heads. */
  evenOdd = false;
  /** Word's compatibility mode: 15 is Word 2013 and later. */
  compat: 14 | 15 = 15;
  /** What stands over the notes, over the rest of one from the page before, and under one that goes on: their paragraphs
   *  (Word's own lines otherwise). */
  separators: { sep?: string; cont?: string; notice?: string } = {};
  /** Section-carrying paragraphs as hairlines (see addSection). */
  thinSections = false;
  /** Most of the text's letters stand by their font's table of pairs (Word: «Kerning for fonts»). */
  kerned = false;
  /** Whether most of the text has letters joined in one sign («fi»): the document then asks for them. */
  joined = false;
  private bodyOut(xml: string): void { if (!xml) return; this.openEnd = xml.endsWith('</w:tbl>'); this.bodyBytes.push(this.enc.encode(this.fixBody(legal(xml)))); }
  /** The body so far ends in a table. */
  private openEnd = false;
  /** The body's pieces as bytes, to be changed in place (decoded, changed, encoded again) by `fix`; a piece it
   *  returns as it was given stays as it is. */
  /** (With `pause`: called between pieces now and then — every 30 ms of work — so that a long book's pass over
   *  its body is not one task of a second that holds the screen.) */
  async mapBody(fix: (xml: string) => string, pause?: () => Promise<void>): Promise<void> {
    const dec = new TextDecoder();
    let t = performance.now();
    for (let i = 0; i < this.bodyBytes.length; i++) {
      const b = this.bodyBytes[i]; const x = dec.decode(b); const y = fix(x);
      if (y !== x) this.bodyBytes[i] = this.enc.encode(y);
      if (pause && performance.now() - t > 30) { await pause(); t = performance.now(); }
    }
  }
  /** The same for the footnotes. */
  mapNotes(fix: (xml: string) => string): void { this.notes = this.notes.map(fix); }
  /** The same for the body and the footnotes. */
  async mapText(fix: (xml: string) => string, pause?: () => Promise<void>): Promise<void> {
    this.mapNotes(fix); await this.mapBody(fix, pause);
  }
  /** document.xml, whole, as a Blob of its pieces (the bytes leave the script's heap), the pieces let go. */
  documentBlob(): Blob {
    const blob = new Blob([this.enc.encode(`${XML_HEAD}<w:document ${NS_ALL}><w:body>`), ...(this.bodyBytes as Uint8Array<ArrayBuffer>[]), this.enc.encode('</w:body></w:document>')]);
    this.bodyBytes = [];
    return blob;
  }

  /** The package as a JSZip (its parts and pictures in place), ready for the finishing pass and the zip. Its
   *  word/document.xml is a placeholder: the body, written as the sections were added, is documentBlob(). */
  async pack(fonts: EmbeddedFont[] = [], carry = true): Promise<JSZip> {
    const { default: JSZip } = await import('jszip');
    const zip = new JSZip();
    const parts = this.hfParts;
    const bodyRels: { id: string; type: string; target: string }[] = [
      { id: 'rId1', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles', target: 'styles.xml' },
      { id: 'rId2', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings', target: 'settings.xml' },
      { id: 'rId3', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/fontTable', target: 'fontTable.xml' },
      ...this.hfRels,
    ];
    if (this.lastSect !== null) { this.bodyOut((this.openEnd ? CLOSING : '') + this.lastSect); this.lastSect = null; }
    // (First among the parts, where the whole document was put before.)
    zip.file('word/document.xml', '');
    for (const r of this.body.rels) bodyRels.push(r);
    if (this.lists.length) bodyRels.push({ id: 'rIdN1', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering', target: 'numbering.xml' });
    if (this.notes.length) bodyRels.push({ id: 'rIdFn1', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes', target: 'footnotes.xml' });
    zip.file('word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${REL_NS}">${bodyRels.map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${att(r.target)}"${(r as { external?: boolean }).external ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`);
    if (this.lists.length) zip.file('word/numbering.xml', `${XML_HEAD}<w:numbering ${NS_ALL}>${this.lists.join('')}${this.lists.map((_, i) => `<w:num w:numId="${i + 1}"><w:abstractNumId w:val="${i + 1}"/></w:num>`).join('')}</w:numbering>`);
    if (this.notes.length) {
      const own = this.separators, bar = (r: string) => `<w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:${r}/></w:r></w:p>`;
      zip.file('word/footnotes.xml', `${XML_HEAD}<w:footnotes ${NS_ALL}><w:footnote w:type="separator" w:id="-1">${own.sep ?? bar('separator')}</w:footnote><w:footnote w:type="continuationSeparator" w:id="0">${own.cont ?? bar('continuationSeparator')}</w:footnote>${own.notice ? `<w:footnote w:type="continuationNotice" w:id="${this.notes.length + 1}">${own.notice}</w:footnote>` : ''}${this.notes.map((x, i) => `<w:footnote w:id="${i + 1}">${x || '<w:p/>'}</w:footnote>`).join('')}</w:footnotes>`);
      if (this.notesPart.rels.length) zip.file('word/_rels/footnotes.xml.rels', this.notesPart.relsXml());
    }
    for (const p of parts) {
      const tag = p.kind === 'header' ? 'w:hdr' : 'w:ftr';
      zip.file(`word/${p.name}`, `${XML_HEAD}<${tag} ${NS_ALL}>${p.xml || '<w:p/>'}</${tag}>`);
      if (p.part.rels.length) zip.file(`word/_rels/${p.name}.rels`, p.part.relsXml());
    }
    for (const [name, data] of this.media) zip.file(`word/media/${name}`, data);
    // Styles: the document's default run and paragraph, and a Normal style.
    const df = this.opts.defaultFont;
    zip.file('word/styles.xml', `${XML_HEAD}<w:styles xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ${NS_W} xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml" mc:Ignorable="w14 w15"><w:docDefaults><w:rPrDefault><w:rPr>${fontsXml(df)}<w:kern w:val="${this.kerned ? 2 : 0}"/>${this.opts.lang ? `<w:lang${Object.entries(this.opts.lang).map(([k, v]) => (v ? ` w:${k}="${att(v)}"` : '')).join('')}/>` : ''}${this.joined ? '<w14:ligatures w14:val="standard"/>' : ''}</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:styleId="Normal" w:default="1"><w:name w:val="Normal"/><w:qFormat/></w:style>${this.structure ? structureStyles(this.looks, this.chapterBreaks, this.pagesTold) : ''}</w:styles>`);
    zip.file('word/settings.xml', `${XML_HEAD}<w:settings ${NS_ALL}>${this.evenOdd ? '<w:evenAndOddHeaders/>' : ''}<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="${this.compat}"/>${this.joined ? '<w:compatSetting w:name="enableOpenTypeFeatures" w:uri="http://schemas.microsoft.com/office/word" w:val="1"/>' : ''}</w:compat></w:settings>`);
    // Fonts carried in the file: each obfuscated as Word wants it (its first 32 bytes XORed with a key the
    // table names).
    const fontRels: string[] = [];
    let fontsXmlOut = '';
    fonts.forEach((f, i) => {
      // (Fonts that go in a folder beside the file: named in the table, not carried.)
      if (!carry) { fontsXmlOut += fontEntry(f.name, f); return; }
      const guid = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
      const key = `{${guid.slice(0, 8)}-${guid.slice(8, 12)}-${guid.slice(12, 16)}-${guid.slice(16, 20)}-${guid.slice(20)}}`;
      const kb = (guid.match(/../g) ?? []).map((h) => parseInt(h, 16)).reverse();
      const ob = editableEmbedding(f.data.slice()); for (let k = 0; k < 32 && k < ob.length; k++) ob[k] ^= kb[k % 16];
      const id = `rId${i + 1}`;
      zip.file(`word/fonts/font${i + 1}.odttf`, ob);
      fontRels.push(`<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/font" Target="fonts/font${i + 1}.odttf"/>`);
      fontsXmlOut += fontEntry(f.name, f, `<w:embedRegular r:id="${id}" w:fontKey="${key}"/>`);
    });
    zip.file('word/fontTable.xml', `${XML_HEAD}<w:fonts xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ${NS_W}>${fontsXmlOut}</w:fonts>`);
    if (carry) zip.file('word/_rels/fontTable.xml.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${REL_NS}">${fontRels.join('')}</Relationships>`);
    // The package's own parts.
    const title = esc(this.opts.title ?? ''); const creator = esc(this.opts.creator ?? 'KurokawaReader'); const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    zip.file('docProps/core.xml', `${XML_HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${title}</dc:title><dc:creator>${creator}</dc:creator><cp:lastModifiedBy>${creator}</cp:lastModifiedBy><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`);
    zip.file('docProps/app.xml', `${XML_HEAD}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>${creator}</Application></Properties>`);
    zip.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${REL_NS}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`);
    const overrides = [
      ['/word/document.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'],
      ['/word/styles.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml'],
      ['/word/settings.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml'],
      ['/word/fontTable.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.fontTable+xml'],
      ['/docProps/core.xml', 'application/vnd.openxmlformats-package.core-properties+xml'],
      ['/docProps/app.xml', 'application/vnd.openxmlformats-officedocument.extended-properties+xml'],
      ...parts.map((p) => [`/word/${p.name}`, `application/vnd.openxmlformats-officedocument.wordprocessingml.${p.kind}+xml`]),
      ...(this.lists.length ? [['/word/numbering.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml']] : []),
      ...(this.notes.length ? [['/word/footnotes.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml']] : []),
    ];
    zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default ContentType="image/png" Extension="png"/><Default ContentType="image/jpeg" Extension="jpeg"/><Default ContentType="image/jpeg" Extension="jpg"/><Default ContentType="application/vnd.openxmlformats-package.relationships+xml" Extension="rels"/><Default ContentType="application/xml" Extension="xml"/>${carry ? '<Default ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont" Extension="odttf"/>' : ''}${overrides.map(([n, c]) => `<Override ContentType="${c}" PartName="${n}"/>`).join('')}</Types>`);
    return zip;
  }
}
