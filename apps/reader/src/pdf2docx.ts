// PDF → DOCX that keeps the page: every PDF page becomes a Word section of the same size and
// margins; its decorations (frames, ornaments, rules, pictures) are drawn once without text and laid
// behind it; the text is real, editable Word text — paragraphs with their alignment, indents,
// spacing and line pitch, runs with their font, size, weight and colour, two-column verse as a
// borderless table, the running head in the page header, and footnotes as Word footnotes.
// Arabic is right-to-left throughout (bidi paragraphs and tables, complex-script fonts and sizes).
import { findVertical, plainVerticalForms } from './pdfvertical';
import { cmapsUrl } from './slim';
import { buildFont, numbersToo, plainFont, type GlyphUse, type Use, type GlyphSource } from './fontfix';
import { GlyphRuns } from './glyphruns';
import { readSfnt, cmapGlyphs, blankAdvance, emScaled, glyphReader, ownTable, toldLines, verticalMetrics, wordLine, underlineOf, renamedFont, type Outline } from './fontbuild';
import { readCopy, sameFile, joinCopies, carriedWhole, type Copy } from './fontjoin';
import { loadPdfjs, offscreen } from './pdfjsload';
import { type ZipLike } from './ziputil';
import { LinePack, unpackLines } from './fontpack';
import { onPhone } from './platform';
import { readTags, type Tag, type PageTags } from './pdftags';
import { evenSizes, fairHeights, fitSizes, picturesIn, wholeWords, wordBox } from './scanpage';
import { justifyOf, stretchOf, type Justify, type Stretch } from './kashida';
import { cleanPdfText, isRtlText, joinLine, COMBINING, attachMarks, shareLigature, logicalNeutral, fixLoneBrackets, sideBrackets, BRACKETS, dropBuriedSpaces, balanceBrackets, numberRunsForward, ltrRunsForward } from './pdftext';
import { fitLines, JOINED, SEP, settlePages, besideRest, signHigh } from './asprinted';
import { setLines, wordOf, type Row } from './linefit';
import { drawnIn, joinsOf, kerningOf, placesLetters, pulledIn, pullOf, seePairs, spacedIn, stepsIn, withKerning, type Kerning, type Seen } from './kernpairs';
import type { Book } from './db';
import type { Progress } from './convert';

type PdfJs = Awaited<ReturnType<typeof loadPdfjs>>;
/** The result asked for: «Easy to edit» (the default) — real paragraphs, headings, lists, links, footnotes and
 *  pictures in the text, still looking like the page — or «Exact look» (edit false): every line where the page
 *  sets it, the page's furniture pinned in the header parts. Set by the conversion, for its pages (and its lanes). */
/** `printed`: a document to edit whose lines and pages end where the PDF's do («As printed», see asprinted.ts). */
export const p2d = { edit: true, printed: false };
export type FontInfo = { family: string; bold: boolean; italic: boolean; /** the family's own name holds its weight (see parseFontName) */ /** it sets its joined letters nearer each other by itself (see drawnIn) */ places?: boolean; named?: boolean; raw?: Uint8Array; noUnicode?: boolean; symbolic?: boolean; cov?: Set<number>; winCov?: Set<number>; weight?: number; serif?: boolean; mono?: boolean; rebuilt?: boolean; spaceCode?: number; src?: { data: Uint8Array; toFontChar: Record<string, number> }; legacy?: boolean; uses?: number; spaceW?: number; spaceDecl?: boolean; /** Its glyph that only draws a word longer, the tatweel: LibreOffice names it in some words and not in others. */ bar?: number; drawnSp?: number; adv?: number; gaps?: number[]; wordFont?: boolean };
/** How the document uses its embedded fonts' glyphs: runs of glyphs along a line, cut where a word ends (each
 *  glyph tagged with its PDF font — a legacy Arabic font spreads one word over several). */
export type UseStore = { seqs: GlyphRuns; seen: Map<string, Set<number>>;
  /** The words of another page of the file, asked where only the pages near can tell (see nearPages). */
  near?: Near;
  /** The same font under two names (a second copy of the document names its fonts afresh): the other name → the first. */
  same?: Map<string, string>; byFile?: Map<string, string>;
  /** For a document to edit: how near each other each font's letters stand on the pages (see kernpairs.ts). */
  pairs?: Map<string, Seen>;
  /** For a reader of only some of the pages (a lane, see pdf2docx.lane.ts): the page's fonts in the order its text
   *  meets them, the fonts whose glyph words a word font found on an earlier page would have read otherwise, and
   *  a word on each font as it is first met. */
  pageFonts?: string[]; stickyMiss?: Set<string>; onFont?: (name: string, info: FontInfo, fo: unknown) => void;
  /** Every glyph run kept (a lane: the cap on uses is applied where the lanes' pages come together). */
  keepAll?: boolean };
const USE_CAP = 150000; // glyph uses kept per font (later only for glyphs not seen yet)
const GAP_CAP = 2000; // word gaps kept per font (spaceEm: a sample from more than the first page or two)

type Piece = { /** What the file's structure tree says it is (see pdftags.ts). */ tag?: Tag; /** Page furniture by the file's own word: a running head (T), a foot (B), something else (A). */ furn?: 'T' | 'B' | 'A'; /** For a document to edit: the link the piece stands in (a URL, or #ref of a page in the file). */ link?: string; /** For a document to edit: underlined (its colour), struck, shaded (its colour) — see decorate. */ u?: string; /** a piece kept as drawn: its text */ was?: string; /** and how high its font's line stands over the baseline and how deep under it, in a file whose tags tell its text; how much deeper than the text's */ rise?: number; fall?: number; low?: number; strike?: boolean; shd?: string; text: string; l: number; r: number; y: number; h: number; font: string; drawnAs?: string; color: string; bold: boolean; hidden?: boolean; sup?: boolean; /** a bracket alone: opens (0) or closes (1), see sideBrackets */ side?: 0 | 1; art?: boolean; codes?: GlyphUse[]; conn?: boolean; ordered?: boolean; keep?: boolean; /** of a drawn space: no line may break at it, or its like in the document say whether one may (its font's family): see noBreaks */ nb?: true | string; /** beside a drop cap (see dropCaps): the cap's outer edge */ capEdge?: number; raw?: boolean; inked?: boolean; pic?: FigPic; /** a picture in a table's cell (see figsInCells) */ fig?: true;
  /** Marks put into this piece's text that the page draws in a colour of their own (a red haraka on a black letter). */
  tints?: { base: string; mark: string; color: string }[] };
/** OS/2 of a TrueType font: weight, italic, and the Unicode/code-page ranges Word reads as its signature. */
type Os2 = { weight: number; italic: boolean; bold: boolean; usb: number[]; csb: number[]; panose?: string };
type Line = { pieces: Piece[]; base: number; size: number; l: number; r: number; rtl: boolean; /** Ends in a dash with a drawn space after it. */ dash?: boolean; spacer?: number; grid?: GridSpec;
  /** What the file's tags say the line is (see taggedLines): its block, and — a row of a verse set as a table — each cell's lines. */
  tag?: Tag; zone?: 'T' | 'B'; row?: Line[][] };
/** A page area in PDF coordinates (y up). */
type Box = { l: number; r: number; top: number; bottom: number; /** (Of a drawn path: only cut to, never painted.) */ clip?: boolean; /** (The outline of one rectangle.) */ cell?: boolean };
/** (`fk`: the PDF font the run was set in — its key in the converter's font map — so that two different fonts
 *  that give themselves one name can be told apart once all pages are read; see buildDocFonts.) */
export type Run = { /** It calls the rest of a note (see Note.rest): nothing shows. */ rest?: boolean; link?: string; u?: string; strike?: boolean; shd?: string; text: string; font: string; size: number; /** The page's own size, as a part of `size`, which is typed in half points (see trueSizes). */ real?: number; bold: boolean; italic: boolean; color: string; rtl: boolean; sup: boolean; /** A space set this much lower, for the depth of the sign beside it (see deepen). */ low?: number; note?: number; /** Its note's mark is no number but a letter or a sign, «*»: written as it is (see signOf). */ sign?: boolean; br?: boolean; /** Where a line of the page joins the one before in a paragraph to edit (no line break: a space, or a hyphen's word made whole — see joinLines). */ lj?: boolean; tab?: number; tabEnd?: number; /** A space standing for a gap that may be a tab the writer typed: where the words after it start. */ typed?: number; raise?: number; kText?: string; cs?: number; spacing?: number; art?: Piece; /** Its picture hangs from the line, its top so far under the line's (see pinPics). */ hangs?: number; /** What its page alone has behind or over its text, at its place on the page (see ownDrawings). */ page?: { pics: Pic[]; boxes: TextBox[] }; fk?: string; /** the family of the font its U+2000s are drawn in: spaces still to be told (see noBreaks) */ odd?: string; /** A page of the PDF begins with it, in a paragraph that runs on from the page before: that page's place among them. */ begins?: number; /** What a link to that page lands on: its name (see placeLinks). */ mark?: string; /** In a document to edit, a line of the page begins with it: what that line says of its measure (see linefit.ts). */ ln?: Row };
/** heading: for a document to edit, the paragraph's heading level (0 the title, 1–3); list: its list item (its
 *  list, level, and where its mark and text start, points from the text's edge). */
type Face = [family: string, size: number, raise: number];
/** A line of a paragraph as the page has it, for «As printed»: its baseline, its two ends, and the width its words take of their own, no
 *  space nor word in it stretched (`after`: of what stands after a list's mark). */
export type LineEnd = { base: number; l: number; r: number; own: number; after?: number; /** How much narrower than their own its joined letters stand, set nearer each other (see fitLines). */ near?: number };
export type Para = { kind: 'p'; tag?: Tag; /** Its lines' height is told in points, not by its fonts (see EASTERN): how tall these make a line of it, in the mean. */ fixed?: number; /** «As printed»: its lines on the page. */ ends?: LineEnd[]; /** «As printed»: it goes on from the paragraph before it (on the page before, or over a line its writer ended). */ part?: boolean; /** A tagged paragraph's lines: each one's baseline, the ends of its ink and the fonts and sizes on it (see pageSetup). */ laid?: { base: number; l: number; r: number; faces: Face[]; /** the room the next line's first word would have needed on this one */ need?: number; /** how much wider it will be in Word (see widerBy) */ more?: number }[]; /** Its line spacing as Word counts it, in lines of its fonts. */ lines?: number; /** Whether its lines keep together at a page's end, no first or last one alone, where the pages show it (see pageSetup). */ widow?: boolean; /** Or all of them: it went over whole though some had room. */ together?: boolean; /** An entry of a table of contents (see contents): its level, and the field's code where it begins and its end. */ toc?: { level: number; field?: string; end?: boolean }; /** Bookmarks round it. */ from?: string; upTo?: string; /** Drawings that go with the paragraph (a frame round a title): each from the page's left, and from the paragraph's first line's top. */ drawn?: { pic: Omit<Pic, 'y'>; dy: number }[]; heading?: number; list?: { id: number; lvl: number }; runs: Run[]; align: 'start' | 'end' | 'center' | 'both'; kashida?: boolean; /** Its full lines' stretch, and the kind of justification they show (see kashida.ts). */ stretch?: Stretch[]; justify?: Exclude<Justify, 'both'>; rtl: boolean; indStart: number; indEnd: number; firstLine: number; before: number; pitch: number; size: number; tabs?: { pos: number; type: 'left' | 'right' | 'center'; /** From the margin itself, dots up to it. */ dots?: boolean }[]; /** its first line's baseline (PDF units, from the page's foot) */ base0?: number; /** its last line's */ base1?: number; /** For a list item: where the text after its mark starts (points from the text's start edge). */ lead?: number; /** its indent is its list level's */ listInd?: boolean; /** For a document to edit: rules drawn over / under it (sz eighths of a point, space points). */ bdr?: { top?: { sz: number; color: string; space: number }; bottom?: { sz: number; color: string; space: number } } };
export type Verse = { kind: 'verse'; tag?: Tag; /** The row of the file's its last one is, and the measure it stands in. */ ends?: string; wide?: number; /** «As printed»: the width each half's lines take of their own (see LineEnd), and the step between the lines of one half. */ own?: number[][][]; step?: number; /** Its line spacing (see Para). */ lines?: number; /** Read from a table of the file's: the first half's right and left edge, the second's. */ edges?: number[]; /** Its first row's baseline. */ base0?: number; /** Each row's, and the room over each when the line is the font's own (see pageSetup). */ bases?: number[]; gaps?: number[]; rows: Run[][][]; rtl: boolean; before: number; pitch: number; size: number; width: number; indStart: number; midW: number; gap: number; exts?: [number, number][]; lead?: boolean };
/** A ruled table: its columns (page x, left to right) and rows (page y, top down), and per row its cells
 *  left to right — each spanning `span` columns, `cont` when it carries on the cell above (no rule between). */
type GridCell = { c0: number; span: number; cont?: boolean; lines: Piece[][]; fill?: string };
/** rules: an open table's (booktabs': rules across, none down) — whether a rule is drawn at each of ys. told: it is a table by
 *  the file's tags alone, none of it drawn. */
type GridSpec = { xs: number[]; ys: number[]; rows: GridCell[][]; rule: number; rules?: boolean[]; told?: boolean; /** Told by where its words stand alone. */ seen?: boolean };
export type Grid = { kind: 'grid'; tag?: Tag; /** «As printed»: the width each cell's lines take of their own (see LineEnd). */ own?: number[][][]; /** For a document to edit: its first row is its header (Word repeats it on each page). */ header?: boolean; /** How many rows each page it runs over begins with (see joinGrid). */ heads?: number; pad: number; rows: Run[][][]; cells: { span: number; vmerge?: 'restart' | 'continue'; align: Para['align']; vcenter: boolean; pitch: number; /** «As printed»: the baseline of its first line. */ base?: number; /** The room left and right of its words, where it is not the table's. */ sides?: [number, number]; /** Where in its row its words stand, and the space over them where that is not the table's (see settleCells). */ at?: 'top' | 'center' | 'bottom'; drop?: number; /** Its lines from the top down: each one's baseline, the fonts and sizes on it. */ laid?: { base: number; faces: Face[] }[] }[][]; /** The room over and under the words of its rows. */ room?: [number, number]; /** No row of it goes on over a page's end, though its first lines had room there. */ whole?: boolean; spec: GridSpec; colW: number[]; /** Each row's height; 0: as tall as its words. */ rowH: number[]; rtl: boolean; before: number; indStart: number; size: number; pitch: number };
export type Block = Para | Verse | Grid;
/** `id`: the note's element in the file's tags: one note, whatever pages it runs over. */
export type Note = { num: number; /** Its number as the paragraph had it, for one that turns out to be no note (see trueNotes). */ lead?: Run; /** «As printed»: the rest of a note from the page before, called by nothing the page shows. */ rest?: boolean; /** «As printed»: the room under the page's last note, down to the margin the pages share. */ after?: number; paras: Block[]; id?: string; /** Its number as the page sets it («(» «)» round it): that run. */ mark?: Run; /** Marked with a letter or a sign, not a number: that. */ sign?: string };
/** What the page prints between its text and its notes, and round a note that a page break cuts: the separator's drawing,
 *  the text after it on the page the rest stands on (`cont`), the text under the notes that go on (`notice`). */
type NoteSep = { pic?: Pic; cont?: Run[]; notice?: Run[]; goesOn?: boolean;
  /** Where the two signs stand on the page: baseline, left and right end. */ contAt?: [number, number, number]; noticeAt?: [number, number, number];
  /** Told by the document's setup (see pageSetup): the room between text and notes, and each sign's height over the edge it
   *  stands on — the notes' upper one, the page's lower — and how far in from the side it is set to. */
  bar?: number; contBy?: [number, number]; noticeBy?: [number, number]; /** How tall the line under the notes is (the page's lower margin is under it). */ under?: number };
/** A running head or page number: its runs, centre and baseline (points from the page's top). `num`: the page
 *  number it holds (between those characters of its text, as the page writes it), for a PAGE field; `side`: the edge that
 *  stays where it is as the number grows a digit (else its middle does). */
type Furniture = { runs: Run[]; cx: number; w: number; base: number; size: number; top: boolean; side?: 'left' | 'right'; num?: { from: number; to: number; value: number; fmt: 'decimal' | 'lowerRoman' | 'upperRoman' } };
/** Part of a page: full width (one column) or set in columns (blocks per column in reading order, column edges in page x). */
type Region = { cols: Block[][]; edges: [number, number][]; /** «As printed»: the page's notes, kept as text under its columns. */ foot?: boolean; /** Set in columns by its edges, its blocks flowing from one column into the next (no column break). */ flow?: boolean; /** Its first column is full: the text runs on into the second. */ on?: boolean };
/** A box of text at its own place on a designed page (points from the page's top-left corner). */
type PlacedBox = { x: number; y: number; w: number; h: number; blocks: Block[] };
/** A page set in vertical writing: its paragraphs (columns run together) and where its columns stand. */
type VPage = { paras: { runs: Run[]; firstLine: number }[]; pitch: number; size: number; top: number; bottom: number; left: number; right: number };
/** Text set at an angle (a design's stamp, a label up the side): one text box, turned, in page points from the top-left. */
type TextBox = { runs: Run[]; x: number; y: number; w: number; h: number; rot: number; line: number };
export type PageModel = { /** Its first lines are the end of a paragraph of the page before, and stand there (see mergeAcrossPages); and nothing else was on it. */ ranOver?: boolean; spent?: boolean; /** «As printed»: how far under the top margin its first block stands, and what calls the notes that nothing on it does before its text. */ drop?: number; opening?: Run[]; /** Of the spaces drawn in a font of no word beside them, by its family: how many kept their width in a line whose spaces are widened, and how many did not (see noBreaks). */ odd?: Record<string, [number, number]>; /** Its text read by the file's own tags (see pdftags.ts). */ tagged?: boolean; /** Its words were recognised on a scan: their sizes are guesses. */ scan?: boolean; /** `notesRaw` holds only the notes that are not in `notes` (see wholeNotes). */ notesTold?: boolean; /** Its margins are the document's (see pageSetup). */ setup?: boolean; /** Of a page with the document's setup: whether its writer began it, the page before having room for what it begins with (see pageSetup). */ fresh?: boolean; noteSep?: NoteSep; /** For a document to edit: the page goes on from the one before (a paragraph ran over), no page break before it. */ cont?: boolean; /** For a document to edit: the page's leading lines read as the end of a column region (see leadColumns), taken when the page before ends in columns: that region, and how many of the body's first blocks it stands for. */ leadCols?: { region: Region; n: number }; /** The lowest baseline of its text (body and notes, page units from the foot) and its text's usual pitch: whether the page was simply full. */ low?: number; lowPitch?: number; /** The page's own object in the file (num_gen): what a link to it names. */ ref?: string; /** For a document to edit: a link to this page lands here (its bookmark's name). */ mark?: string; vert?: VPage; w: number; h: number; pics: Pic[]; boxes?: TextBox[]; furniture: Furniture[]; regions?: Region[]; placed?: PlacedBox[]; header: Block[]; footer: Block[]; body: Block[]; notes: Note[]; notesRaw: Block[]; notesBox: { top: number; bottom: number; l: number; r: number } | null; /** Where the notes' first line box starts (points from the page's top). */ notesAt?: number; bodyBottom: number;
  /** The lines taken for the running head as text blocks, and where they start and end (points from the top). */ uncut?: { blocks: Block[]; top: number; bottom: number; /** Rules that are a border of theirs, once they are back in the text; the page's drawing has them. */ rules: Box[] }; /** The lines taken for the running foot as text blocks (following the body's last line, or the notes'), and the bottom margin that leaves them room. */ uncutFoot?: { blocks: Block[]; bottom: number }; m: { top: number; bottom: number; left: number; right: number; header: number; footer: number; /** Room left beyond the text's edges on each side (points), which the paragraphs' indents take back on their aligned side. */ slack?: [number, number] } };

const PT = 20; // twips per point
// In a line with exact spacing Word puts the baseline about 4/5 of the line height below the line's top.
const BASE = 0.8;
// Word footnotes reflow nicely when the text is edited, but Word lays out the footnote area its own way;
// keeping the notes in the page's flow reproduces the page exactly. Fidelity first.
const EMU = 12700; // EMU per point
const DIGITS = /^[\s(（[]*([0-9٠-٩۰-۹]+)[\s)）\]]*$/;
/** A raised note number's digits. (Right to left, a page's map may name the bracket that opens it by its mirror: «)٢)» is «(٢)».) */
const noteDigits = (r: Run): RegExpExecArray | null => { if (!r.sup) return null; const m = DIGITS.exec(r.text) ?? /^\s*[)\]]\s*([0-9٠-٩۰-۹]+)\s*[)\]]\s*$/.exec(r.text); if (m) r.text = r.text.replace(/^(\s*)([)\]])/, (_x, a: string, b: string) => a + (b === ')' ? '(' : '[')); return m; };
const toInt = (s: string) => parseInt(s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0)), 10);
/** A list item's mark at the start of a line: a bullet or dash, a number or letter with its stop or brackets. */
const LIST_MARK = /^\s*(?:[\u2022\u25e6\u25aa\u25ab\u25a0\u25cf\u25cb\u2023\u2219\u00b7\u2043\u2013\u2014\-*\uf0b7\uf0a7\uf0d8]\s|\(?(?:[0-9]{1,3}|[a-zA-Z]|[ivxIVX]{1,4}|[\u0621-\u064a])[.)]\s|[0-9\u0660-\u0669\u06f0-\u06f9]{1,3}\s?[\-\u2013]\s|[\u0660-\u0669\u06f0-\u06f9]{1,3}[.)]\s|\([0-9a-zA-Z\u0621-\u064a]{1,3}\)\s)/;
const median = (a: number[]) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

/** "ABCDEE+KFGQPC Uthman Taha Naskh,Bold" → family "KFGQPC Uthman Taha Naskh", bold. */
function parseFontName(name: string | undefined, fo: { bold?: boolean; black?: boolean; italic?: boolean } | null): Omit<FontInfo, 'raw'> {
  let n = (name || 'Times New Roman').replace(/^[A-Z]{6}\+/, '');
  let bold = !!(fo?.bold || fo?.black), italic = !!fo?.italic;
  const comma = n.split(',');
  if (comma.length > 1) { const st = comma.slice(1).join(','); if (/bold|black|heavy/i.test(st)) bold = true; if (/italic|oblique/i.test(st)) italic = true; n = comma[0]; }
  const m = /^(.*?)[-_](Bold|BoldMT|BoldItalic|BoldItalicMT|Italic|ItalicMT|Regular|MT|PSMT|Roman|Book|Medium|Black|Heavy)$/i.exec(n);
  if (m) { if (/bold|black|heavy/i.test(m[2])) bold = true; if (/italic/i.test(m[2])) italic = true; n = m[1]; }
  // TeX and other compact names: CMBX10 (bold extended), CMTI10 (text italic), LMRoman10-Bold, …
  const low = n.toLowerCase();
  if (/^(cm|lm|ec|tc)?bx|^cmb\d|^cmssbx|bold|black|heavy|semibold|demi/.test(low)) bold = true;
  if (/^(cm|ec)(ti|sl|mi|itt|ssi)\d|^cmbxti|^cmbxsl|italic|oblique/.test(low)) italic = true;
  n = n.replace(/([a-z])([A-Z])/g, (s, a: string, b: string) => (/^(Times|Courier|Arial|Traditional|Simplified)/.test(n) ? `${a} ${b}` : s)).replace(/PSMT$|MT$/, '').trim();
  // (Text recognised on a scan names no font of the page: Tesseract, OCRmyPDF and Acrobat call their own, which draw nothing, by these names.)
  if (/^TimesNewRoman|^(?:GlyphLessFont|Occulta|Hidden(?:Horz|Vert)OCR)/i.test(n.replace(/\s/g, ''))) n = 'Times New Roman';
  if (/^Arial$/i.test(n.replace(/\s/g, ''))) n = 'Arial';
  // (A family with its weight in its own name, written with its spaces as Word writes it — «Bahij Muna Black», «Arial Black» —:
  // the plain face of that family. Word says «,Bold» of the other; bold on top of it would be drawn bolder still.)
  const named = comma.length === 1 && !m && / (?:extra|ultra|semi|demi)? ?(?:bold|black|heavy)$/i.test(n) && /^[^,]* /.test(name ?? '');
  return { family: n || 'Times New Roman', bold: bold && !named, italic, ...(named ? { named } : {}) };
}

/** A family's name as Word takes one, 31 characters at most ([MS-OI29500] 2.1.88): a longer one is its beginning and a sign of the
 *  whole, the same wherever the name is met. */
const wordName = (n: string): string => { if (n.length <= 31) return n; let h = 0; for (let i = 0; i < n.length; i++) h = (Math.imul(h, 31) + n.charCodeAt(i)) >>> 0; return `${n.slice(0, 25).replace(/[\ud800-\udbff]$/, '').trim()} ${h.toString(36).slice(-5)}`; };

/** Fonts any word processor can be expected to have (or map well by itself). */
const COMMON_FONTS = /^(Arial|Arial Black|Arial Narrow|Times New Roman|Courier New|Calibri|Cambria|Cambria Math|Candara|Consolas|Constantia|Corbel|Georgia|Verdana|Tahoma|Trebuchet MS|Segoe UI|Garamond|Book Antiqua|Palatino Linotype|Century Gothic|Gill Sans MT|Lucida Console|Lucida Sans Unicode|Symbol|Wingdings|Webdings|Traditional Arabic|Simplified Arabic|Arabic Typesetting|Sakkal Majalla|Andalus|Microsoft Sans Serif|Microsoft Uighur|Aldhabi|Urdu Typesetting|MS Mincho|MS Gothic|SimSun|SimHei|Microsoft YaHei|Malgun Gothic|Batang|Liberation (Serif|Sans|Mono)|DejaVu (Serif|Sans|Sans Mono)|Noto .*)$/i;

/** What to write instead of a font the reader will not have and the file cannot carry (TeX's Computer
 *  Modern, a Type 3 font, a PostScript-only face): the common font of the same kind, so the text keeps
 *  roughly its width and look. Times New Roman is narrower than most book faces, so justified lines
 *  stay on one line. Returns null to keep the name. */
function fontSubstitute(family: string, f: { serif?: boolean; mono?: boolean } | undefined): { latin: string; cs: string; ea: string } | null {
  if (COMMON_FONTS.test(family)) return null;
  const n = family.toLowerCase().replace(/\s+/g, '');
  if (/^helvetica|^arialmt/.test(n)) return { latin: 'Arial', cs: 'Arial', ea: 'Arial' };
  if (/^times/.test(n)) return { latin: 'Times New Roman', cs: 'Times New Roman', ea: 'Times New Roman' };
  if (/^courier/.test(n)) return { latin: 'Courier New', cs: 'Courier New', ea: 'Courier New' };
  const mono = f?.mono || /mono|courier|^cmtt|^sftt|typewriter|consol|code|inconsolata|menlo|monaco|^lmmono/.test(n);
  if (mono) return { latin: 'Courier New', cs: 'Courier New', ea: 'MS Gothic' };
  const sans = /sans|^cmss|^sfss|grotesk|gothic|helvet|arial|verdana|tahoma|calibri|segoe|frutiger|futura|roboto|opensans|lato|myriad|source ?sans|univers|avenir|kufi/.test(n) && !/serif/.test(n);
  if (sans) return { latin: 'Arial', cs: 'Arial', ea: 'Microsoft YaHei' };
  return { latin: 'Times New Roman', cs: 'Traditional Arabic', ea: 'SimSun' };
}

/** The family name a TrueType font gives itself (name table: typographic family, else family). */
function fontFamilyName(bytes: Uint8Array): string | null {
  try {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const n = dv.getUint16(4); let nt = -1;
    for (let i = 0; i < n; i++) { const r = 12 + i * 16; if (String.fromCharCode(...bytes.subarray(r, r + 4)) === 'name') nt = dv.getUint32(r + 8); }
    if (nt < 0) return null;
    const count = dv.getUint16(nt + 2), strings = nt + dv.getUint16(nt + 4);
    const found: Record<number, string> = {};
    // (A symbol font names itself in its symbol records only (Windows, encoding 0): those are what Word and
    // LibreOffice register it under — taken when it has no other.)
    const sym: Record<number, string> = {};
    for (let i = 0; i < count; i++) {
      const r = nt + 6 + i * 12;
      const pid = dv.getUint16(r), eid = dv.getUint16(r + 2), lang = dv.getUint16(r + 4), id = dv.getUint16(r + 6), len = dv.getUint16(r + 8), off = dv.getUint16(r + 10);
      if (id !== 1 && id !== 16) continue;
      let str = '';
      if (pid === 3 || pid === 0) { for (let k = 0; k < len; k += 2) str += String.fromCharCode(dv.getUint16(strings + off + k)); if (pid === 3 && eid === 0) { if (str.trim() && (sym[id] === undefined || lang === 0x409)) sym[id] = str.trim(); continue; } }
      else if (pid === 1) { for (let k = 0; k < len; k++) str += String.fromCharCode(bytes[strings + off + k]); }
      // Prefer the English (US) name.
      if (str && (found[id] === undefined || (pid === 3 && lang === 0x409))) found[id] = str.trim();
    }
    const name = found[1] || found[16] || sym[1] || sym[16]; // Word selects by the legacy family name
    return name && !/^[A-Z]{6}\+/.test(name) ? name.replace(/^[A-Z]{6}\+/, '') : name?.replace(/^[A-Z]{6}\+/, '') || null;
  } catch { return null; }
}

function readOs2(bytes: Uint8Array): Os2 | null {
  try {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const n = dv.getUint16(4); let o = -1;
    for (let i = 0; i < n; i++) { const r = 12 + i * 16; if (String.fromCharCode(...bytes.subarray(r, r + 4)) === 'OS/2') o = dv.getUint32(r + 8); }
    if (o < 0) return null;
    const version = dv.getUint16(o), sel = dv.getUint16(o + 62);
    return { weight: dv.getUint16(o + 4), italic: !!(sel & 1), bold: !!(sel & 32), usb: [42, 46, 50, 54].map((k) => dv.getUint32(o + k)), csb: version >= 1 ? [dv.getUint32(o + 78), dv.getUint32(o + 82)] : [1, 0], panose: Array.from(bytes.subarray(o + 32, o + 42), (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase() };
  } catch { return null; }
}

/** A font's "single" line as Word sets it, in ems (see wordLine). */
export function lineFactor(bytes: Uint8Array): number | null {
  try { const s = readSfnt(bytes), l = s && wordLine(s), f = l ? (l.up + l.down + l.gap) / l.em : 0; return f > 0.8 && f < 3 ? f : null; } catch { return null; }
}
/** A font's rise and fall in that line (ems, both positive), its gap left out: a line of several fonts is as tall as the highest
 *  rise over the deepest fall among them. */
export function lineSplit(bytes: Uint8Array): [number, number] | null {
  try { const s = readSfnt(bytes), l = s && wordLine(s); if (!l) return null; const a = l.up / l.em, d = l.down / l.em; return a > 0 && d >= 0 && a + d > 0.8 && a + d < 2.2 ? [a, d] : null; } catch { return null; }
}
/** What the line has over them (ems). */
function overLine(bytes: Uint8Array): number { const f = lineFactor(bytes), v = lineSplit(bytes); return f && v ? Math.max(0, f - v[0] - v[1]) : 0; }
/** The "single" line of common fonts a document names without carrying them (as their metric twins set it). */
const NAMED_LINE: Record<string, number> = { 'Times New Roman': 1.15, Arial: 1.15, Helvetica: 1.15, 'Liberation Serif': 1.15, 'Liberation Sans': 1.15, 'Liberation Mono': 1.13, 'Courier New': 1.13, Courier: 1.13, Calibri: 1.22, Carlito: 1.22, Cambria: 1.17, Caladea: 1.17, Georgia: 1.14, Verdana: 1.22, Tahoma: 1.21, 'Segoe UI': 1.33, 'DejaVu Sans': 1.16, 'DejaVu Serif': 1.16, 'DejaVu Sans Mono': 1.16, 'Noto Sans': 1.36, 'Noto Serif': 1.36, Symbol: 1.23, 'Noto Sans CJK JP': 1.45, 'Noto Sans CJK SC': 1.45, 'Noto Sans CJK TC': 1.45, 'Noto Sans CJK KR': 1.45, 'Noto Serif CJK JP': 1.45, 'Noto Serif CJK SC': 1.45, 'MS Mincho': 1.0, SimSun: 1.0 };

/** Code points a TrueType font's cmap covers (to decide whether embedding it can render the text). */
/** Text without the tatweels that stretch its words; a tatweel standing alone between spaces is a dash
 *  ("أي شجاع ـ تحمّل") and stays. `before` and `after`: the text around it, when it is one run of several. */
// (A stretch stands between two letters. One tatweel that ends a word is writing, and stays: after a letter written
// alone — «كـ أحمد», the hijri year's «هـ» — or before the bracket or quote the letter is joined to: «بـ(ما)».)
const dropStretch = (s: string, before = '', after = '') => (!s.includes('\u0640') ? s : s.replace(/\u0640+/g, (m, i: number) => {
  const t = before + s + after, at = before.length + i, end = at + m.length;
  const word = /([\u0620-\u064A]*)$/.exec(t.slice(0, at).replace(/[\u064B-\u0652\u0670]/g, ''))![1];
  if (/[\u0626\u0628\u062A-\u062E\u0633-\u063F\u0641-\u0647\u0649\u064A]$/.test(word) && !/[\u0620-\u065F\u0670]/.test(t[end] ?? ' ') && (/[([{«"“﴿]/.test(t[end] ?? ' ') || word.length === 1)) return '\u0640';
  return /[^\s(\[«"'-]/.test(t[at - 1] ?? ' ') || /[^\s)\]»"'.,،؛:-]/.test(t[end] ?? ' ') ? '' : m;
}));
/** The same over a paragraph's runs (up to `to`), each read with what stands beside it on its line. */
const unstretch = (runs: Run[], to = runs.length) => {
  const was = runs.map((r) => (r.art || r.note !== undefined ? ' ' : r.text)), starts = (r?: Run) => !r || r.lj || r.br || r.tab !== undefined;
  runs.forEach((r, i) => { if (i < to) r.text = dropStretch(r.text, starts(r) ? '' : was[i - 1]?.slice(-24), starts(runs[i + 1]) ? '' : was[i + 1].slice(0, 1)); });
};

const HONORIFICS: Record<string, string> = { 'صلى الله عليه وسلم': '\uFDFA', 'صلى الله عليه و سلم': '\uFDFA', 'جل جلاله': '\uFDFB', 'بسم الله الرحمن الرحيم': '\uFDFD' };

/** Whether a font's embedding permissions (OS/2 fsType) allow it in a document that can be edited. */
function editableFont(bytes: Uint8Array): boolean {
  try {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0, n = dv.getUint16(4); i < n; i++) {
      const r = 12 + i * 16;
      if (String.fromCharCode(...bytes.subarray(r, r + 4)) === 'OS/2') { const t = dv.getUint16(dv.getUint32(r + 8) + 8); return (t & 0x6) === 0; }
    }
    return true;
  } catch { return false; }
}

/** Whether a font's OS/2 fsType lets it travel in a document that can be edited: installable (0) or editable
 *  (8) — the least restrictive bit set wins — not preview & print (4) or restricted (2) alone. */
function embeddable(bytes: Uint8Array): boolean {
  try {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0, n = dv.getUint16(4); i < n; i++) {
      const r = 12 + i * 16;
      if (String.fromCharCode(...bytes.subarray(r, r + 4)) === 'OS/2') { const t = dv.getUint16(dv.getUint32(r + 8) + 8); return !(t & 0x6) || !!(t & 0x8); }
    }
    return true;
  } catch { return true; }
}

function cmapCoverage(bytes: Uint8Array, windowsOnly = false): Set<number> {
  const out = new Set<number>();
  try {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const n = dv.getUint16(4); let cm = -1;
    for (let i = 0; i < n; i++) { const r = 12 + i * 16; if (String.fromCharCode(...bytes.subarray(r, r + 4)) === 'cmap') cm = dv.getUint32(r + 8); }
    if (cm < 0) return out;
    for (let i = 0, nn = dv.getUint16(cm + 2); i < nn; i++) {
      const p = dv.getUint16(cm + 4 + i * 8), e = dv.getUint16(cm + 6 + i * 8), s = cm + dv.getUint32(cm + 8 + i * 8);
      if (!(p === 3 && (e === 1 || e === 10 || (windowsOnly && e === 0)) || (p === 0 && !windowsOnly))) continue;
      const fmt = dv.getUint16(s);
      if (fmt === 4) {
        const seg = dv.getUint16(s + 6) / 2, ends = s + 14, starts = ends + seg * 2 + 2;
        for (let k = 0; k < seg; k++) { const a = dv.getUint16(starts + k * 2), b = dv.getUint16(ends + k * 2); if (a !== 0xffff) for (let c = a; c <= b; c++) out.add(c); }
      } else if (fmt === 12) {
        for (let k = 0, g = dv.getUint32(s + 12); k < g; k++) { const a = dv.getUint32(s + 16 + k * 12), b = dv.getUint32(s + 20 + k * 12); for (let c = a; c <= b && c - a < 0x10000; c++) out.add(c); }
      }
    }
  } catch { /* unreadable: no coverage */ }
  return out;
}

async function canvasPng(c: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((res) => { let done = false; const t = setTimeout(() => { if (!done) { done = true; res(null); } }, 4000); c.toBlob((b) => { if (!done) { done = true; clearTimeout(t); res(b); } }, 'image/png'); });
  if (blob) return new Uint8Array(await blob.arrayBuffer());
  const u = c.toDataURL('image/png'); const bin = atob(u.split(',')[1]); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return a;
}

type Pic = { png: Uint8Array; kind?: 'png' | 'jpg'; /** The words on it, for who cannot see it. */ alt?: string; x: number; y: number; w: number; h: number; /** A thin one's colour (a rule). */ tint?: string; /** The words of a chart, over its drawing (see roundChart): their places on the page, down from the picture's top. */ words?: TextBox[] };

/** Pictures still being encoded (the browser encodes them off this thread): the pages go on meanwhile, and the
 *  document is built once they are all in. */
let pendingPngs: Promise<void>[] = [];
/** Pictures met so far, by their size and a hash of their ends: the same ornament or frame drawn on every page of
 *  a book is held once, not once per page until the end (28 MB of one book's 5). Cleared after each document. */
const pngSeen = new Map<string, Uint8Array[]>();
function samePng(b: Uint8Array): Uint8Array {
  if (!b.length) return b;
  let h = 0x811c9dc5; const step = (i: number) => { h ^= b[i]; h = Math.imul(h, 0x01000193); };
  for (let i = 0; i < Math.min(2048, b.length); i++) step(i);
  for (let i = Math.max(2048, b.length - 2048); i < b.length; i++) step(i);
  const key = `${b.length}:${h >>> 0}`; const list = pngSeen.get(key);
  if (!list) { pngSeen.set(key, [b]); return b; }
  for (const o of list) { let i = 0; while (i < b.length && o[i] === b[i]) i++; if (i === b.length) return o; }
  list.push(b); return b;
}
/** (Debug: with `globalThis.krMem = []` set, the converter notes the JS heap at each stage — after a full
 *  collection when the page has `gc` (Chromium run with --js-flags=--expose-gc) — as [stage, ms, bytes].) */
export function memMark(stage: string): void {
  const M = (globalThis as { krMem?: [string, number, number][] }).krMem; if (!M) return;
  (globalThis as { gc?: () => void }).gc?.();
  M.push([stage, Math.round(performance.now()), (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0]);
}
function encodeLater(c: HTMLCanvasElement, into: { png: Uint8Array; kind?: 'png' | 'jpg' }): void {
  // A picture with nothing see-through in it — a photograph, a page's coloured background, a scan — is a JPEG
  // (a tenth of the PNG's bytes: a worksheet book of forty pages came out at seventy megabytes as PNGs); one
  // with transparent parts, or small, stays a PNG, exact. A very big picture is also drawn a little smaller.
  const px = c.width * c.height;
  const opaque = px >= 40000 && isOpaque(c);
  let src: HTMLCanvasElement = c;
  if (opaque) {
    const k = px > 2600000 ? Math.sqrt(2600000 / px) : 1;
    const flat = document.createElement('canvas'); flat.width = Math.max(1, Math.round(c.width * k)); flat.height = Math.max(1, Math.round(c.height * k));
    const g = flat.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, flat.width, flat.height); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, flat.width, flat.height);
    src = flat;
  }
  pendingPngs.push(canvasBytes(src, opaque ? 'image/jpeg' : 'image/png', 0.86).then((b) => { into.png = samePng(b); into.kind = opaque ? 'jpg' : 'png'; }));
}
/** Whether a canvas is painted everywhere (no pixel see-through), judged on a sample of its pixels. */
function isOpaque(c: HTMLCanvasElement): boolean {
  const ctx = c.getContext('2d', { willReadFrequently: true }); if (!ctx) return false;
  const step = Math.max(1, Math.floor(Math.sqrt((c.width * c.height) / 4000)));
  let clear = 0, n = 0;
  for (let y = 0; y < c.height; y += step) {
    const row = ctx.getImageData(0, y, c.width, 1).data;
    for (let x = 0; x < c.width; x += step) { n++; if (row[x * 4 + 3] < 250) { clear++; if (clear > n * 0.002 + 2) return false; } }
  }
  return true;
}
async function canvasBytes(c: HTMLCanvasElement, type: string, quality?: number): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((res) => { let done = false; const t = setTimeout(() => { if (!done) { done = true; res(null); } }, 6000); c.toBlob((b) => { if (!done) { done = true; clearTimeout(t); res(b); } }, type, quality); });
  if (blob) return new Uint8Array(await blob.arrayBuffer());
  const u = c.toDataURL(type, quality); const bin = atob(u.split(',')[1]); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return a;
}
/** The page drawn without its text, cut into the pieces that carry ink (header ornament, frame, rules,
 *  pictures) — each cropped tight, so pieces that repeat from page to page are stored once. */
/** Whether a page draws anything besides text: pictures, shadings, filled or stroked paths. A page of text alone
 *  has no graphics to render (and rendering it was a good part of the time a long book took). */
function drawsGraphics(pdfjs: PdfJs, ol: { fnArray: number[]; argsArray: unknown[][] }): boolean {
  const O = pdfjs.OPS as unknown as Record<string, number>;
  const pictures = new Set(['paintImageXObject', 'paintInlineImageXObject', 'paintImageMaskXObject', 'paintImageMaskXObjectGroup', 'paintImageXObjectRepeat', 'paintImageMaskXObjectRepeat', 'paintSolidColorImageMask', 'paintInlineImageXObjectGroup', 'shadingFill', 'paintJpegXObject'].map((k) => O[k]).filter((x) => x !== undefined));
  const paints = new Set(['stroke', 'closeStroke', 'fill', 'eoFill', 'fillStroke', 'eoFillStroke', 'closeFillStroke', 'closeEOFillStroke'].map((k) => O[k]).filter((x) => x !== undefined));
  for (let i = 0; i < ol.fnArray.length; i++) {
    const fn = ol.fnArray[i];
    if (pictures.has(fn) || paints.has(fn)) return true;
    // (A path's own paint operator travels with it; one that only clips draws nothing.)
    if (fn === O.constructPath) { const op = (ol.argsArray[i] as unknown[] | null)?.[0]; if (typeof op !== 'number' || paints.has(op)) return true; }
  }
  return false;
}

// One canvas for every page's graphics (a new one each page left megabytes for the collector), and one for
// the small copy its ink is looked for on.
let graphicsCanvas: (HTMLCanvasElement & { krNoText?: boolean; krKeepFonts?: Set<string> }) | null = null;
let scanCanvas: HTMLCanvasElement | null = null;

/** A channel of a pixel as it shows on white paper (the page's graphics are drawn on nothing). */
const onWhite = (v: Uint8ClampedArray, i: number, ch: number): number => { const a = v[i + 3]; return a === 255 ? v[i + ch] : Math.round((v[i + ch] * a) / 255 + 255 - a); };
/** Whether a pixel shows as white (or nothing) on white paper. */
const whiteAt = (v: Uint8ClampedArray, i: number): boolean => v[i + 3] === 0 || (onWhite(v, i, 0) > 250 && onWhite(v, i, 1) > 250 && onWhite(v, i, 2) > 250);

/** The page as it is shown: its box moved to begin at 0,0 (a cropped page's begins elsewhere), and turned as its file says — where its words stand upright
 *  after that; else it is only moved. Its words' places are put so, once; `m` takes the file's own places there, null where they are the same. */
type Shown = { w: number; h: number; turn: number; m: number[] | null };
const shownAs = new WeakMap<object, Shown>(), turnOf = new WeakMap<object, number>(), startAt = new WeakMap<object, number[]>();
function shown(page: import('pdfjs-dist').PDFPageProxy, tc: { items: unknown[] }): Shown {
  const had = shownAs.get(tc); if (had) return had;
  const [x0, y0, x1, y1] = page.view, items = tc.items as { str?: string; transform?: number[]; krCodes?: (number | string)[] }[];
  const ways: Record<number, number[]> = { 0: [1, 0, 0, 1, -x0, -y0], 90: [0, -1, 1, 0, -y0, x1], 180: [-1, 0, 0, -1, x1, y1], 270: [0, 1, -1, 0, y1, -x0] };
  let turn = ((page.rotate % 360) + 360) % 360, up = 0, all = 0;
  if (!ways[turn]) turn = 0;
  if (turn) { const w = ways[turn]; for (const it of items) { const t = it.transform, n = it.str?.trim().length; if (!t || !n) continue; const a = w[0] * t[0] + w[2] * t[1], b = w[1] * t[0] + w[3] * t[1]; all += n; if (a > 0 && Math.abs(b) < a * 0.2) up += n; } if (up * 2 < all) turn = 0; }
  const w = ways[turn], m = turn || Math.abs(x0) > 0.001 || Math.abs(y0) > 0.001 ? w : null, at = (x: number, y: number) => [w[0] * x + w[2] * y + w[4], w[1] * x + w[3] * y + w[5]];
  if (m) for (const it of items) {
    const t = it.transform; if (!t) continue; it.transform = [w[0] * t[0] + w[2] * t[1], w[1] * t[0] + w[3] * t[1], w[0] * t[2] + w[2] * t[3], w[1] * t[2] + w[3] * t[3], ...at(t[4], t[5])];
    const c = it.krCodes; if (c) for (let i = 0; i + 5 < c.length; i += 6) [c[i + 2], c[i + 3]] = at(c[i + 2] as number, c[i + 3] as number);
  }
  const side = turn % 180 !== 0, v: Shown = { w: side ? y1 - y0 : x1 - x0, h: side ? x1 - x0 : y1 - y0, turn, m }; shownAs.set(tc, v); turnOf.set(page, turn); return v;
}
/** The page's viewport as `shown` has it. */
const viewOf = (page: import('pdfjs-dist').PDFPageProxy, scale: number) => page.getViewport({ scale: scale / (page.userUnit || 1), rotation: turnOf.get(page) ?? page.rotate });

/** The page drawn without its text (save the fonts to keep): the scan whose pictures were looked for just now is drawn already. */
let drawnNow: unknown = null;
async function drawn(page: import('pdfjs-dist').PDFPageProxy, scale: number, keepFonts: Set<string>): Promise<HTMLCanvasElement> {
  const vp = viewOf(page, scale), c = (graphicsCanvas ??= offscreen(document.createElement('canvas'), true) as HTMLCanvasElement & { krNoText?: boolean; krKeepFonts?: Set<string> });
  if (drawnNow === page && !keepFonts.size) { drawnNow = null; return c; }
  drawnNow = null; c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height); c.krNoText = true; c.krKeepFonts = keepFonts;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  // (Drawn on nothing, not on white: what the page paints is all the picture holds, its edges soft as drawn —
  // nothing to read back to take the white out of it after.)
  ctx.clearRect(0, 0, c.width, c.height);
  await page.render({ canvas: c, canvasContext: ctx, viewport: vp, background: 'rgba(0,0,0,0)' } as Parameters<typeof page.render>[0]).promise;
  return c;
}
/** What a scanned page shows beside the words recognised on it (see scanpage.ts). */
async function scanPictures<T extends Pick<Piece, 'text' | 'l' | 'r' | 'y' | 'h'>>(page: import('pdfjs-dist').PDFPageProxy, words: T[], on: Box[], W: number, H: number) {
  const c = await drawn(page, 2, new Set()), w = Math.ceil(W), h = Math.ceil(H), sc = (scanCanvas ??= document.createElement('canvas')); sc.width = w; sc.height = h;
  const sx = sc.getContext('2d', { willReadFrequently: true })!; sx.fillStyle = '#fff'; sx.fillRect(0, 0, w, h); sx.imageSmoothingEnabled = true; sx.imageSmoothingQuality = 'high'; sx.drawImage(c, 0, 0, c.width / 2, c.height / 2);
  drawnNow = page; return picturesIn(sx.getImageData(0, 0, w, h).data, w, h, words, on);
}
async function renderGraphics(page: import('pdfjs-dist').PDFPageProxy, scale: number, keepFonts: Set<string>, grids: GridSpec[] = [], arts: Piece[] = [], textOnly = false): Promise<Pic[]> {
  if (textOnly && !keepFonts.size && !arts.length && !grids.length && !figNow.length && !eraseNow.length) return [];
  const TG = (globalThis as { krTiming?: Record<string, number> }).krTiming; let tg = performance.now();
  const lapG = (k: string) => { if (TG) { const n = performance.now(); TG[k] = (TG[k] ?? 0) + n - tg; tg = n; } };
  const vp = viewOf(page, scale), c = await drawn(page, scale, keepFonts), ctx = c.getContext('2d', { willReadFrequently: true })!;
  lapG('g.render');
  const W = c.width, H = c.height;
  // Ruled tables become Word tables: their shading is read off the page here, and their rules and shading
  // leave the picture.
  const ph = vp.height / scale;
  // (A figure: cut out as drawn, into the picture the text's flow carries, and out of the page's drawing.)
  const cutOut = (b: Box, into: Pic | FigPic): boolean => {
    const x0 = Math.max(0, Math.floor(b.l * scale)), y0 = Math.max(0, Math.floor((ph - b.top) * scale)), x1 = Math.min(W, Math.ceil(b.r * scale)), y1 = Math.min(H, Math.ceil((ph - b.bottom) * scale));
    if (x1 <= x0 || y1 <= y0) return false;
    const cc = document.createElement('canvas'); cc.width = x1 - x0; cc.height = y1 - y0;
    cc.getContext('2d')!.drawImage(c, x0, y0, cc.width, cc.height, 0, 0, cc.width, cc.height);
    encodeLater(cc, into); ctx.clearRect(x0, y0, x1 - x0, y1 - y0); return true;
  };
  // (A scan's words are the page's text: those that stand in a picture's corner and are not its own go from it.)
  if (scanned) { ctx.fillStyle = scanned.paper; for (const v of scanned.words) if (scanned.pics.some((p) => meets(p.box, v))) { const e = (v.top - v.bottom) * 0.15; ctx.fillRect((v.l - e) * scale, (ph - v.top - e) * scale, (v.r - v.l + 2 * e) * scale, (v.top - v.bottom + 2 * e) * scale); } }
  for (const f of figNow) cutOut(f.box, f.into);
  // (Any other picture in a table, before the table's own drawing goes.)
  const kept: Pic[] = [];
  for (const b of keptNow) if (grids.some((g) => !g.told && b.l > g.xs[0] - 4 && b.r < g.xs[g.xs.length - 1] + 4 && b.top < g.ys[0] + 4 && b.bottom > g.ys[g.ys.length - 1] - 4) && !figNow.some((f) => meets(f.box, b))) { const pic: Pic = { png: new Uint8Array(0), x: b.l, y: ph - b.top, w: b.r - b.l, h: b.top - b.bottom }; if (cutOut(b, pic)) kept.push(pic); }
  for (const g of grids) {
    if (g.told) continue; // (Nothing of it is drawn; a picture in a cell stays.)
    const px = (x: number) => Math.round(x * scale), py = (y: number) => Math.round((ph - y) * scale);
    g.rows.forEach((row, j) => row.forEach((cell) => {
      if (cell.cont) return;
      const l = g.xs[cell.c0], r = g.xs[cell.c0 + cell.span], t = g.ys[j], b = g.ys[j + 1];
      const pts = [[l + 2.5, t - 2.5], [r - 2.5, t - 2.5], [l + 2.5, b + 2.5], [r - 2.5, b + 2.5]];
      const cols = pts.map(([x, y]) => { const v = ctx.getImageData(Math.max(0, Math.min(W - 1, px(x))), Math.max(0, Math.min(H - 1, py(y))), 1, 1).data; return [onWhite(v, 0, 0), onWhite(v, 0, 1), onWhite(v, 0, 2)]; });
      const hex = (v: number[]) => v.map((n) => n.toString(16).padStart(2, '0')).join('');
      const same = cols.filter((v) => Math.abs(v[0] - cols[0][0]) + Math.abs(v[1] - cols[0][1]) + Math.abs(v[2] - cols[0][2]) < 24).length;
      if (same >= 3 && cols[0].some((n) => n < 245)) cell.fill = hex(cols[0]);
    }));
    const x0 = px(g.xs[0]) - Math.ceil(2 * scale), x1 = px(g.xs[g.xs.length - 1]) + Math.ceil(2 * scale);
    const y0 = py(g.ys[0]) - Math.ceil(2 * scale), y1 = py(g.ys[g.ys.length - 1]) + Math.ceil(2 * scale);
    ctx.clearRect(x0, y0, x1 - x0, y1 - y0);
  }
  for (const b of eraseNow) { const px = (x: number) => Math.round(x * scale), py = (y: number) => Math.round((ph - y) * scale); ctx.clearRect(px(b.l) - 1, py(b.top) - 1, px(b.r) - px(b.l) + 2, py(b.bottom) - py(b.top) + 2); }
  lapG('g.grids');
  // Text kept as drawn goes into its line as a picture of its own: cut out here, tight to its ink.
  for (const p of arts) {
    const x0 = Math.max(0, Math.floor((p.l - p.h * 0.15) * scale)), x1 = Math.min(W, Math.ceil((p.r + p.h * 0.15) * scale));
    const y0 = Math.max(0, Math.floor((ph - (p.y + p.h * 1.15)) * scale)), y1 = Math.min(H, Math.ceil((ph - (p.y - p.h * 0.5)) * scale));
    if (x1 <= x0 || y1 <= y0) continue;
    const px = ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data; const w = x1 - x0;
    let a = Infinity, b = -1, t = Infinity, u = -1;
    for (let i = 0, k = 0; i < px.length; i += 4, k++) if (!whiteAt(px, i)) { const x = k % w, y = (k / w) | 0; if (x < a) a = x; if (x > b) b = x; if (y < t) t = y; if (y > u) u = y; }
    if (b < 0) { if ((globalThis as { krDebugP2D?: boolean }).krDebugP2D) console.warn('P2D art-noink', p.font, p.l.toFixed(1), p.y.toFixed(1), p.h.toFixed(1)); continue; }
    // (A sign in a line stands as tall as its font's own line, as it did where it was typed: Word opens the lines round it so far.)
    // (And over the baseline by as much as the page has it.)
    const drop = ph - (y0 + u + 1) / scale - p.y, under = p.rise ? Math.max(0, Math.round(drop * scale)) : 0, over = p.rise ? Math.max(0, Math.round(p.rise * scale) - under - (u - t + 1)) : 0;
    const cw = b - a + 1, ch = u - t + 1, chh = ch + over + under;
    const cc = document.createElement('canvas'); cc.width = cw; cc.height = chh;
    const cx = cc.getContext('2d')!; cx.drawImage(c, x0 + a, y0 + t, cw, ch, 0, over, cw, ch);
    const im = cx.getImageData(0, 0, cw, chh); for (let i = 0; i < im.data.length; i += 4) if (whiteAt(im.data, i)) im.data[i + 3] = 0; cx.putImageData(im, 0, 0);
    // (Encoded off this thread while the pages go on, like the page's pictures.)
    p.pic = { png: new Uint8Array(0), x: (x0 + a) / scale, w: cw / scale, h: chh / scale, drop };
    encodeLater(cc, p.pic);
    ctx.clearRect(x0 + a, y0 + t, cw, ch);
  }
  lapG('g.arts');
  // (Of a scan's picture, its photographs and drawings are left: the rest of it is words, specks and paper. A small one among words is a patch of a line nobody could read:
  // it would lie on the text, which flows.)
  if (scanned) {
    for (const p of scanned.pics) if (!figNow.some((f) => meets(f.box, p.box)) && Math.min(p.box.r - p.box.l, p.box.top - p.box.bottom) >= 48) { const pic: Pic = { png: new Uint8Array(0), x: p.box.l, y: ph - p.box.top, w: p.box.r - p.box.l, h: p.box.top - p.box.bottom, ...(p.alt ? { alt: p.alt } : {}) }; if (cutOut(p.box, pic)) kept.push(pic); }
    return kept;
  }
  // Where the ink is, found on a copy a quarter the size (a sixteenth of the pixels to read and look at); each
  // place then cut from the page itself.
  const R = 4;
  const w = Math.max(1, Math.ceil(W / R)), h = Math.max(1, Math.ceil(H / R));
  const sc = (scanCanvas ??= document.createElement('canvas')); sc.width = w; sc.height = h;
  const sx = sc.getContext('2d', { willReadFrequently: true })!;
  sx.imageSmoothingEnabled = true; sx.imageSmoothingQuality = 'high';
  sx.drawImage(c, 0, 0, W, H, 0, 0, w, h);
  const d = sx.getImageData(0, 0, w, h).data;
  const ink = new Uint8Array(w * h); const rowHas = new Uint8Array(h);
  // (Read as whole pixels: most of a page is nothing at all, or white, settled by one comparison. A thin rule a
  // quarter the size is faint: anything that shows on white paper as not quite white is ink here.)
  const px32 = new Uint32Array(d.buffer, d.byteOffset, w * h);
  for (let y = 0, k = 0; y < h; y++) {
    let any = 0;
    for (let x = 0; x < w; x++, k++) {
      const v = px32[k];
      if (v === 0 || v === 0xffffffff) continue;
      const i = k * 4;
      if (!(onWhite(d, i, 0) > 252 && onWhite(d, i, 1) > 252 && onWhite(d, i, 2) > 252)) { ink[k] = 1; any = 1; }
    }
    rowHas[y] = any;
  }
  lapG('g.scan');
  if (!rowHas.some((v) => v)) return kept;
  const rowInk = (y: number, x0: number, x1: number) => { if (x0 === 0 && x1 === w) return rowHas[y] === 1; for (let x = x0; x < x1; x++) if (ink[y * w + x]) return true; return false; };
  const colInk = (x: number, y0: number, y1: number) => { for (let y = y0; y < y1; y++) if (ink[y * w + x]) return true; return false; };
  // Bands of rows with ink (small gaps bridged), then clusters of columns within each band.
  const boxes: [number, number, number, number][] = [];
  const gapY = Math.max(1, Math.round((6 * scale) / R)), gapX = Math.max(1, Math.round((24 * scale) / R));
  for (let y = 0; y < h;) {
    if (!rowInk(y, 0, w)) { y++; continue; }
    let y1 = y, blank = 0;
    for (let yy = y; yy < h; yy++) { if (rowInk(yy, 0, w)) { y1 = yy; blank = 0; } else if (++blank > gapY) break; }
    for (let x = 0; x < w;) {
      if (!colInk(x, y, y1 + 1)) { x++; continue; }
      let x1 = x, b2 = 0;
      for (let xx = x; xx < w; xx++) { if (colInk(xx, y, y1 + 1)) { x1 = xx; b2 = 0; } else if (++b2 > gapX) break; }
      // (In the page's own pixels, with a small pixel of room around it: what lies there is nothing at all.)
      boxes.push([Math.max(0, (x - 1) * R), Math.max(0, (y - 1) * R), Math.min(W, (x1 + 2) * R), Math.min(H, (y1 + 2) * R)]);
      x = x1 + 1;
    }
    y = y1 + 1;
  }
  if (!boxes.length) return kept;
  // A page that is mostly picture (a cover) stays one image.
  const area = boxes.reduce((a, [x0, y0, x1, y1]) => a + (x1 - x0) * (y1 - y0), 0);
  const parts = area > W * H * 0.5 || boxes.length > 60 ? [[0, 0, W, H] as [number, number, number, number]] : boxes;
  const out: Pic[] = kept;
  for (const part of parts) {
    let [bx0, by0, bx1, by1] = part;
    // (An ornament goes into the text of a document to edit as tall as it is: cut to its ink, not to the coarse grid it was found on.)
    if (p2d.edit && (bx1 - bx0) * (by1 - by0) < W * H * 0.15) {
      const v = ctx.getImageData(bx0, by0, bx1 - bx0, by1 - by0).data, bw = bx1 - bx0; let a = Infinity, b = -1, t = Infinity, u = -1;
      for (let i = 0, k = 0; i < v.length; i += 4, k++) if (!whiteAt(v, i)) { const x = k % bw, y = (k / bw) | 0; if (x < a) a = x; if (x > b) b = x; if (y < t) t = y; if (y > u) u = y; }
      if (b >= 0) [bx0, by0, bx1, by1] = [bx0 + a, by0 + t, bx0 + b + 1, by0 + u + 1];
    }
    const cc = document.createElement('canvas'); cc.width = bx1 - bx0; cc.height = by1 - by0;
    cc.getContext('2d')!.drawImage(c, bx0, by0, cc.width, cc.height, 0, 0, cc.width, cc.height);
    const pic: Pic = { png: new Uint8Array(0), x: bx0 / scale, y: by0 / scale, w: cc.width / scale, h: cc.height / scale };
    if (p2d.edit && pic.h <= 8) {
      const d = cc.getContext('2d')!.getImageData(0, 0, cc.width, cc.height).data, n = new Map<number, number>();
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2]; n.set(k, (n.get(k) ?? 0) + 1); }
      const top = [...n].sort((a, b) => b[1] - a[1])[0]; if (top) pic.tint = top[0].toString(16).padStart(6, '0');
    }
    encodeLater(cc, pic); out.push(pic);
  }
  lapG('g.png');
  return out;
}

/** For a document to edit: a fraction set stacked in a displayed formula — a short numerator line just above the
 *  formula's line and a short denominator just below, one over the other beside (or inside a gap of) that line —
 *  is set inline on the formula's line, «ds/dt = k (s0 − s)», its pieces in reading order; set as lines of their own,
 *  the numerator stood above as a paragraph and the denominator fell to the next line's start, after the number. */
function inlineFractions(lines: Line[]): Line[] {
  const short = (l: Line) => !l.rtl && !l.spacer && !l.grid && l.pieces.length <= 4 && l.pieces.map((p) => p.text).join('').trim().length <= 12 && l.pieces.map((p) => p.text).join(' ').trim().split(/\s+/).length <= 2;
  const out = [...lines];
  for (let i = 1; i + 1 < out.length; i++) {
    const a = out[i - 1], m = out[i], b = out[i + 1];
    if (!short(a) || !short(b) || m.rtl || m.spacer || m.grid) continue;
    const sz = Math.max(a.size, b.size, m.size), d1 = a.base - m.base, d2 = m.base - b.base;
    if (d1 < sz * 0.3 || d1 > sz * 0.95 || d2 < sz * 0.3 || d2 > sz * 0.95) continue;
    const ov = Math.min(a.r, b.r) - Math.max(a.l, b.l); if (ov < Math.min(a.r - a.l, b.r - b.l) * 0.5) continue;
    const lo = Math.min(a.l, b.l), hi = Math.max(a.r, b.r);
    // (Beside the formula's line or in a gap of it: none of its glyphs under the fraction.)
    if (m.pieces.some((p) => p.text.trim() && p.l < hi - 0.5 && p.r > lo + 0.5) || lo > m.r + sz * 3 || hi < m.l - sz * 3) continue;
    const at = (p: Piece, l: number): Piece => ({ ...p, l, r: l + (p.r - p.l), y: m.base });
    const top = [...a.pieces].sort((x, y) => x.l - y.l), bot = [...b.pieces].sort((x, y) => x.l - y.l);
    const pcs: Piece[] = []; let x = lo;
    for (const p of top) { pcs.push(at(p, x)); x += p.r - p.l; }
    const ref = top[top.length - 1]; const sw = ref.h * 0.3;
    // (The slash in no font of the PDF's — a common one: the fonts carried are the PDF's subsets, which never drew it,
    // and a math font's few letters with a sign it lacks would no longer be the font's own.)
    pcs.push({ text: '/', l: x, r: x + sw, y: m.base, h: ref.h, font: 'kr-common', color: ref.color, bold: ref.bold });
    x += sw; for (const p of bot) { pcs.push(at(p, x)); x += p.r - p.l; }
    // (What follows the fraction on its line moves over by the width it gained, as far as the next wide gap — the
    // number set at the right stays where it stands.)
    const grow = x - hi; const after = m.pieces.filter((p) => p.l >= hi - 0.5).sort((p, q) => p.l - q.l);
    const moved = new Set<Piece>(); let prevR = hi;
    for (const p of after) { if (p.l - prevR > sz * 1.5) break; moved.add(p); prevR = Math.max(prevR, p.r); }
    const rest = m.pieces.map((p) => (moved.has(p) ? { ...p, l: p.l + grow, r: p.r + grow } : p));
    const all = [...rest, ...pcs];
    // (Its bar, drawn between the two, goes from the page's drawing: the slash stands for it.)
    eraseNow.push({ l: lo - 0.5, r: hi + 0.5, top: a.base - 0.1, bottom: b.base + b.size * 0.72 });
    out.splice(i - 1, 3, { ...m, pieces: all, l: Math.min(m.l, lo), r: Math.max(m.r, ...all.map((p) => p.r)) });
  }
  return out;
}

/** Stacked lines closer together than any text line (a formula: fraction, sum limits, sub- and superscripts
 *  on their own levels) cannot be set as paragraphs without growing taller than the page has them. Each such
 *  stack becomes a picture of that part of the page, with an empty line of its exact height in the text. */
function pullFormulas(lines0: Line[], boxes: Box[]): Line[] {
  const lines = p2d.edit ? inlineFractions(lines0) : lines0;
  const out: Line[] = [];
  for (let i = 0; i < lines.length;) {
    let j = i;
    while (j + 1 < lines.length && !lines[j].spacer && !lines[j + 1].spacer && !lines[j].grid && !lines[j + 1].grid && lines[j].base - lines[j + 1].base < Math.max(lines[j].size, lines[j + 1].size) * 0.6) j++;
    if (j === i) { out.push(lines[i]); i++; continue; }
    const ls = lines.slice(i, j + 1);
    // A formula is made of short pieces; a line of prose with a note set close beside it is not one.
    const words = (l: Line) => l.pieces.map((p) => p.text).join(' ').trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]{2,}/u.test(w)).length;
    // (Nor are lines of words set at a hair's different heights — a drawn table's cells, each written on its own
    // baseline: two words of four letters or more, not a function's name, are text, and a picture would lose them.)
    const longWords = ls.flatMap((l) => l.pieces.map((p) => p.text).join(' ').split(/[^\p{L}]+/u)).filter((w) => w.length >= 4 && !/^(arc)?(sinh?|cosh?|tanh?|cot|sec|csc)$|^(log|exp|max|min|lim|sup|inf|det|arg|deg|gcd|lcm|mod|Pr)$/i.test(w));
    // (Nor, where the file tells its paragraphs, lines of more than one: they stand side by side.)
    const aside = ls.some((l) => l.tag?.el !== ls[0].tag?.el);
    if (aside || ls.some((l) => words(l) > 5) || ls.every((l) => l.rtl) || longWords.length >= 2) { out.push(...ls); i = j + 1; continue; }
    const box: Box = { l: Math.min(...ls.map((l) => l.l)) - 1, r: Math.max(...ls.map((l) => l.r)) + 1, top: Math.max(...ls.map((l) => l.base + l.size * 0.85)), bottom: Math.min(...ls.map((l) => l.base - l.size * 0.3)) };
    boxes.push(box);
    if ((globalThis as { krDebugP2D?: boolean }).krDebugP2D) console.warn('P2D formula', ls.length, JSON.stringify(ls.map((l) => l.pieces.map((p) => p.text).join('').slice(0, 30))));
    const h = box.top - box.bottom;
    out.push({ pieces: [], base: box.top - BASE * h, size: Math.max(...ls.map((l) => l.size)), l: box.l, r: box.r, rtl: false, spacer: h });
    i = j + 1;
  }
  return out;
}

/** Parts of the page drawn as they are, text and all. */
async function renderRegions(page: import('pdfjs-dist').PDFPageProxy, scale: number, boxes: Box[]): Promise<Pic[]> {
  if (!boxes.length) return [];
  const vp = viewOf(page, scale);
  const c = offscreen(document.createElement('canvas'), true);
  c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  await page.render({ canvas: c, canvasContext: ctx, viewport: vp, background: 'rgba(0,0,0,0)' } as Parameters<typeof page.render>[0]).promise;
  const H = vp.height / scale;
  const out: Pic[] = [];
  for (const b of boxes) {
    const x0 = Math.max(0, Math.floor(b.l * scale)), y0 = Math.max(0, Math.floor((H - b.top) * scale));
    const x1 = Math.min(c.width, Math.ceil(b.r * scale)), y1 = Math.min(c.height, Math.ceil((H - b.bottom) * scale));
    if (x1 <= x0 || y1 <= y0) continue;
    const cc = document.createElement('canvas'); cc.width = x1 - x0; cc.height = y1 - y0;
    const cx = cc.getContext('2d')!; cx.drawImage(c, x0, y0, cc.width, cc.height, 0, 0, cc.width, cc.height);
    // White becomes transparent, like the other pictures.
    const img = cx.getImageData(0, 0, cc.width, cc.height); const d = img.data;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 250 && d[i + 1] > 250 && d[i + 2] > 250) d[i + 3] = 0;
    cx.putImageData(img, 0, 0);
    out.push({ png: await canvasPng(cc), x: x0 / scale, y: y0 / scale, w: cc.width / scale, h: cc.height / scale });
  }
  return out;
}

/** Thin horizontal rules on the page (page coordinates, y up): footnote separators and the like. `drawn`: flat ornaments in the place of one instead. */
type Rule = { x0: number; x1: number; y: number; y0: number; y1: number };
function findRules(pdfjs: PdfJs, ol: { fnArray: number[]; argsArray: unknown[][] }, drawn = false): Rule[] {
  const { OPS } = pdfjs;
  const mul = (m: number[], n: number[]) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  let ctm = startAt.get(ol) ?? [1, 0, 0, 1, 0, 0]; const st: number[][] = []; const out: Rule[] = [];
  for (let i = 0; i < ol.fnArray.length; i++) {
    const fn = ol.fnArray[i], a = ol.argsArray[i] as unknown[];
    if (fn === OPS.save) st.push(ctm); else if (fn === OPS.restore) ctm = st.pop() ?? ctm;
    else if (fn === OPS.transform) ctm = mul(ctm, a as number[]);
    else if (fn === OPS.paintFormXObjectBegin) { st.push(ctm); if (a[0]) ctm = mul(ctm, a[0] as number[]); }
    else if (fn === OPS.paintFormXObjectEnd) ctm = st.pop() ?? ctm;
    else if (fn === OPS.constructPath) {
      const mm = a[2] as number[] | null; if (!mm) continue;
      const pts = [[mm[0], mm[1]], [mm[2], mm[1]], [mm[0], mm[3]], [mm[2], mm[3]]].map(([x, y]) => [ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]]);
      const x0 = Math.min(...pts.map((p) => p[0])), x1 = Math.max(...pts.map((p) => p[0])), y0 = Math.min(...pts.map((p) => p[1])), y1 = Math.max(...pts.map((p) => p[1]));
      if (drawn ? y1 - y0 > 2.5 && y1 - y0 <= 8 && x1 - x0 >= Math.max(60, (y1 - y0) * 12) : y1 - y0 <= 2.5 && x1 - x0 >= 25) out.push({ x0, x1, y: (y0 + y1) / 2, y0, y1 });
    }
  }
  return out;
}

/** The notes' separator with a little round it, to be taken out of the page's drawing. */
const overRule = (r: Rule): Box => ({ l: r.x0 - 0.5, r: r.x1 + 0.5, top: Math.max(r.y + 2, r.y1 + 0.6), bottom: Math.min(r.y - 2, r.y0 - 0.6) });

/** A thin horizontal stroke (a line drawn, or a filled strip under 3 pt high) or a filled rectangle the page draws,
 *  with its colour (page coordinates, y up). */
type Stroke = { x0: number; x1: number; y0: number; y1: number; color: string; rect?: boolean; used?: boolean };
function findStrokes(pdfjs: PdfJs, ol: { fnArray: number[]; argsArray: unknown[][] }): Stroke[] {
  const { OPS } = pdfjs;
  const mul = (m: number[], n: number[]) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  const strokes = new Set([OPS.stroke, OPS.closeStroke]), fills = new Set([OPS.fill, OPS.eoFill]), both = new Set([OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  let ctm = startAt.get(ol) ?? [1, 0, 0, 1, 0, 0], fill = '#000000', stroke = '#000000', lw = 1; const st: [number[], string, string, number][] = []; const out: Stroke[] = [];
  const hex = (c: unknown) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c.slice(1).toUpperCase() : '000000');
  for (let i = 0; i < ol.fnArray.length; i++) {
    const fn = ol.fnArray[i], a = ol.argsArray[i] as unknown[];
    if (fn === OPS.save) st.push([ctm, fill, stroke, lw]); else if (fn === OPS.restore) { const s = st.pop(); if (s) [ctm, fill, stroke, lw] = s; }
    else if (fn === OPS.transform) ctm = mul(ctm, a as number[]);
    else if (fn === OPS.setFillRGBColor) fill = hex(a[0]); else if (fn === OPS.setStrokeRGBColor) stroke = hex(a[0]); else if (fn === OPS.setLineWidth) lw = +(a[0] as number) || 0;
    else if (fn === OPS.paintFormXObjectBegin) { st.push([ctm, fill, stroke, lw]); if (a[0]) ctm = mul(ctm, a[0] as number[]); }
    else if (fn === OPS.paintFormXObjectEnd) { const s = st.pop(); if (s) [ctm, fill, stroke, lw] = s; }
    else if (fn === OPS.constructPath) {
      const op = a[0] as number; const mm = a[2] as number[] | null; if (!mm) continue;
      const pts = [[mm[0], mm[1]], [mm[2], mm[1]], [mm[0], mm[3]], [mm[2], mm[3]]].map(([x, y]) => [ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]]);
      const x0 = Math.min(...pts.map((p) => p[0])), x1 = Math.max(...pts.map((p) => p[0])); let y0 = Math.min(...pts.map((p) => p[1])), y1 = Math.max(...pts.map((p) => p[1]));
      if (x1 - x0 < 3) continue;
      const stroked = strokes.has(op) || both.has(op);
      if (stroked) { const th = Math.max(0.1, lw * Math.hypot(ctm[2], ctm[3])); y0 -= th / 2; y1 += th / 2; }
      const h = y1 - y0;
      if (h <= 3 && (stroked || fills.has(op))) out.push({ x0, x1, y0, y1, color: strokes.has(op) ? stroke : fill });
      else if (fills.has(op) && h > 3 && h < 40 && fill !== 'FFFFFF') out.push({ x0, x1, y0, y1, color: fill, rect: true });
    }
  }
  return out;
}
/** For a document to edit: the page's drawing that belongs to its words. A thin stroke just under words is their
 *  underline (a link's too), one through their middle strikes them, a filled box hugging them is their shading — each
 *  put on the pieces (cut at word boundaries where it covers only some) and taken out of the page's drawing. What is
 *  left of the thin strokes (rules across the text, the notes' separator) is returned for the paragraphs. */
function decorate(pieces: Piece[], strokes: Stroke[], fonts: Map<string, FontInfo>): Stroke[] {
  const rest: Stroke[] = []; const done = new Set<string>();
  // (How far under the baseline an underline may stand: where the font says its own does, which is deep under Arabic letters.)
  const deep = new Map<string, number>();
  const deepOf = (p: Piece) => { let v = deep.get(p.font); if (v === undefined) { const raw = fonts.get(p.font)?.raw, u = raw && underlineOf(raw); deep.set(p.font, v = Math.min(-0.32, u ? Math.max(-0.6, u[0] - 2 * u[1]) : 0)); } return v; };
  const words = () => pieces.filter((p) => p.text.trim() && p.text !== ' ' && !p.art && !p.pic);
  const erase = (s: Stroke) => eraseNow.push({ l: s.x0 - 0.5, r: s.x1 + 0.5, top: s.y1 + 0.6, bottom: s.y0 - 0.6 });
  const cut = (p: Piece, x0: number, x1: number): Piece | null => {
    if (p.l >= x0 - p.h * 0.3 && p.r <= x1 + p.h * 0.3) return p;
    // (Right to left, a piece begins at its right end.)
    const rtl = isRtlText(p.text), w = p.r - p.l, [first, last] = rtl ? [p.r - x1, p.r - x0] : [x0 - p.l, x1 - p.l];
    const n = p.text.length; const at = (far: number) => { const raw = Math.round((far / Math.max(1e-6, w)) * n); let best = raw, d = Infinity; for (let j = 0; j <= n; j++) if ((j === 0 || j === n || /\s/.test(p.text[j - 1]) || /\s/.test(p.text[j])) && Math.abs(j - raw) < d) { d = Math.abs(j - raw); best = j; } return Math.max(0, Math.min(n, best)); };
    const a = first > p.h * 0.3 ? at(first) : 0, b = last < w - p.h * 0.3 ? at(last) : n;
    if (b <= a || !p.text.slice(a, b).trim()) return null;
    const ends = (i: number, j: number) => (rtl ? { l: p.r - (w * j) / n, r: p.r - (w * i) / n } : { l: p.l + (w * i) / n, r: p.l + (w * j) / n });
    const part = (i: number, j: number): Piece => { const t = p.text.slice(i, j); const lead = t.length - t.trimStart().length, trail = t.length - t.trimEnd().length; return { ...p, text: t.trim(), ...ends(i + lead, j - trail), codes: undefined }; };
    const mid = part(a, b); const parts = [a > 0 ? part(0, a) : null, mid, b < n ? part(b, n) : null].filter((x): x is Piece => !!x && !!x.text);
    parts[0].codes = p.codes;
    pieces.splice(pieces.indexOf(p), 1, ...parts);
    return mid;
  };
  for (const s of strokes) {
    const key = `${s.x0.toFixed(1)}|${s.x1.toFixed(1)}|${s.y0.toFixed(1)}|${s.y1.toFixed(1)}|${s.rect ? 1 : 0}`;
    if (done.has(key)) { erase(s); continue; }
    const cy = (s.y0 + s.y1) / 2; const sw = s.x1 - s.x0;
    const over = (p: Piece) => Math.min(p.r, s.x1) - Math.max(p.l, s.x0);
    let kind: 'u' | 'strike' | 'shd' | null = null; let hit: Piece[] = [];
    if (s.rect) {
      hit = words().filter((p) => over(p) > 0.5 && s.y0 <= p.y - p.h * 0.1 && s.y1 >= p.y + p.h * 0.6 && s.y1 - s.y0 <= p.h * 2.2);
      if (hit.length && hit.every((p) => Math.abs(p.y - hit[0].y) < hit[0].h * 0.3)) kind = 'shd'; else hit = [];
    } else {
      for (const [k, lo, hi] of [['u', deepOf, 0.06], ['strike', () => 0.12, 0.5]] as const) {
        const h0 = words().filter((p) => over(p) > 0.5 && (cy - p.y) / p.h >= lo(p) && (cy - p.y) / p.h <= hi);
        if (h0.length && h0.every((p) => Math.abs(p.y - h0[0].y) < h0[0].h * 0.3)) { kind = k; hit = h0; break; }
      }
    }
    if (!kind) { if (!s.rect) rest.push(s); continue; }
    const h = Math.max(...hit.map((p) => p.h));
    const covered = hit.reduce((t, p) => t + Math.max(0, over(p)), 0);
    const lo = Math.min(...hit.map((p) => Math.max(p.l, s.x0))), hi = Math.max(...hit.map((p) => Math.min(p.r, s.x1)));
    // (A stroke much wider than the words over it — a rule under a title — is the paragraph's, not the words'.)
    if (covered < sw * 0.5 || sw > hi - lo + h * (s.rect ? 1.5 : 1)) { if (!s.rect) rest.push(s); continue; }
    done.add(key);
    for (const p of hit) { const m = cut(p, s.x0, s.x1); if (!m) continue; if (kind === 'u') m.u = s.color; else if (kind === 'strike') m.strike = true; else m.shd = s.color; }
    erase(s);
  }
  return rest;
}
/** The rules of a page's text: less those nearer to its running head, over them, or to its foot, under them, which are theirs. */
const rulesIn = (rules: Stroke[], head: Line[], text: Line[], foot: Line[]): Stroke[] => {
  const rise = (l: Line) => l.base + l.size * 0.8, low = Math.min(...head.map((l) => l.base)), high = Math.max(...foot.map(rise)), top = Math.max(...text.map(rise)), end = Math.min(...text.map((l) => l.base));
  return rules.filter((s) => { const y = (s.y0 + s.y1) / 2; return !(y > top && low - y < y - top && y < low) && !(y < end && y - high < end - y && y > high); });
};
/** For a document to edit: a rule across the text just under (or over) a paragraph is that paragraph's border
 *  (bottom or top), out of the page's drawing. Returns whether any was taken. */
function ruleBorders(blocks: Block[], rules: Stroke[], L: number, R: number, erase = eraseNow): void {
  for (const s of rules) {
    if (s.used || s.x1 - s.x0 < Math.max(40, (R - L) * 0.45) || s.x0 > R || s.x1 < L) continue;
    const cy = (s.y0 + s.y1) / 2;
    // (A table's own rules are its borders.)
    if (blocks.some((b) => b.kind === 'grid' && cy <= b.spec.ys[0] + 2 && cy >= b.spec.ys[b.spec.ys.length - 1] - 2 && s.x1 > b.spec.xs[0] - 4 && s.x0 < b.spec.xs[b.spec.xs.length - 1] + 4)) continue; let best: { b: Para; side: 'top' | 'bottom'; d: number } | null = null;
    for (const b of blocks) {
      if (b.kind !== 'p' || b.base0 === undefined || !b.runs.some((r) => r.text.trim())) continue;
      const b1 = b.base1 ?? b.base0;
      const dB = b1 - cy, dT = cy - (b.base0 + b.size * 0.8);
      if (dB > 0 && dB < b.size * 1.5 && (!best || dB < best.d)) best = { b, side: 'bottom', d: dB };
      if (dT > -b.size * 0.1 && dT < b.size * 1.5 && (!best || dT < best.d)) best = { b, side: 'top', d: dT };
    }
    if (!best) continue;
    const edge = { sz: Math.max(2, Math.min(96, Math.round((s.y1 - s.y0) * 8))), color: s.color.replace('#', ''), space: Math.max(0, Math.min(31, Math.round(best.side === 'bottom' ? best.d - best.b.size * 0.25 : best.d))) };
    const had = !!best.b.bdr?.[best.side];
    (best.b.bdr ??= {})[best.side] = edge; s.used = true;
    if (had) { erase.push({ l: s.x0 - 0.5, r: s.x1 + 0.5, top: s.y1 + 0.6, bottom: s.y0 - 0.6 }); continue; }
    // (Word and LibreOffice set a border with its room — its space and its width — inside the paragraph: that much
    // less space before the next block, or before this one for a border over it, keeps the lines where they were.)
    const room = edge.space + edge.sz / 8;
    if (best.side === 'top') best.b.before = Math.max(0, best.b.before - room);
    else { const nx = blocks[blocks.indexOf(best.b) + 1]; if (nx) nx.before = Math.max(0, nx.before - room); }
    erase.push({ l: s.x0 - 0.5, r: s.x1 + 0.5, top: s.y1 + 0.6, bottom: s.y0 - 0.6 });
  }
}

/** The page's bullets drawn as shapes: small, about as wide as tall (extents, y up). */
let eraseNow: Box[] = [];
/** A scanned page (null for any other): where the words recognised on it stand, and its pictures, each with the words that are its own (see scanPictures). */
let scanned: { words: Box[]; pics: ScanPic[]; paper: string } | null = null;
type ScanPic = { box: Box; /** On the page set straight, if the scan lay askew. */ at?: Box; own: Piece[]; alt?: string };
/** Whether Word numbers the footnotes from 1 on each page (the page's own numbers) or on through the document. */
let notesRestart = true;
/** What the run of a number Word counts says of its digits. Arabic-Indic ones are no numbering format of Word's (its
 *  `hindiNumbers` are Hindi's own, १ २ ३): it is `decimal`, in the digits of a right-to-left run's language. */
const digitsOf = (t: string): { rtl?: boolean; lang?: string } => (/[\u0660-\u0669]/.test(t) ? { rtl: true, lang: 'ar-SA' } : /[\u06F0-\u06F9]/.test(t) ? { rtl: true, lang: 'fa-IR' } : { rtl: undefined });
/** For a document to edit: the page's figures — pictures in its text — each cut out of the page's drawing into a
 *  picture of its own (`into`, filled when the drawing is made), set in the text's flow. */
type FigPic = { png: Uint8Array; kind?: 'png' | 'jpg'; alt?: string; /** Its left edge on the page. */ x: number; w: number; h: number; drop: number };
let figNow: { box: Box; into: FigPic }[] = [];
const meets = (a: Box, b: Box) => a.l < b.r && b.l < a.r && a.bottom < b.top && b.bottom < a.top;
/** The page's pictures, each of which stays where the page has it should it lie in a table and in none of its cells (see renderGraphics, which takes the table's drawing away). */
let keptNow: Box[] = [];
/** The page's figures (see figNow): each a paragraph of its own holding the picture, to be set in the flow. */
function findFigs(pdfjs: PdfJs, ol: { fnArray: number[]; argsArray: unknown[][] }, body: Line[], W: number, H: number, L: number, R: number): { fb: Box; fig: Para }[] {
  const out: { fb: Box; fig: Para }[] = [];
  for (const { box, at: fb = box, alt } of [...(scanned?.pics ?? []), ...imageBoxes(pdfjs, ol).map((box): ScanPic => ({ box, own: [] }))]) {
    const fw = fb.r - fb.l, fh = fb.top - fb.bottom;
    if (fw < 50 || fh < 30 || (fw > W * 0.8 && fh > H * 0.6) || fb.bottom < H * 0.05 || fb.top > H * 0.95 || (fb.l + fb.r) / 2 < L - 20 || (fb.l + fb.r) / 2 > R + 20) continue;
    if (body.some((l) => l.base > fb.bottom + 2 && l.base < fb.top - 2 && l.r > fb.l + 2 && l.l < fb.r - 2)) continue;
    if (figNow.some((f) => meets(f.box, box))) continue;
    const into: FigPic = { png: new Uint8Array(0), x: fb.l, w: fw, h: fh, drop: 0, ...(alt ? { alt } : {}) };
    figNow.push({ box, into });
    const art: Piece = { text: '', l: fb.l, r: fb.r, y: fb.bottom, h: fh, font: '', color: '000000', bold: false, art: true, pic: into };
    const mid = Math.abs((fb.l + fb.r) / 2 - (L + R) / 2) < (R - L) * 0.08;
    out.push({ fb, fig: { kind: 'p', runs: [{ text: '', font: 'Times New Roman', size: 10, bold: false, italic: false, color: '000000', rtl: false, sup: false, art }], align: mid ? 'center' : 'start', rtl: false, indStart: mid ? 0 : Math.max(0, fb.l - L), indEnd: 0, firstLine: 0, before: 0, pitch: 11.7, size: 10, base0: fb.bottom } });
  }
  return out;
}
/** A picture in a cell of a ruled table, a document to edit: into that cell, a paragraph of its own over or under the cell's words. (One with words beside it, or that
 *  reaches out of its cell, stays on the page: see keptNow.) */
function figsInCells(blocks: Block[], pics: Box[]): void {
  for (const g of blocks) if (g.kind === 'grid' && !g.spec.told) for (const fb of pics) {
    const { xs, ys, rows } = g.spec, w = fb.r - fb.l, h = fb.top - fb.bottom, cx = (fb.l + fb.r) / 2, cy = (fb.top + fb.bottom) / 2, of = (row: GridCell[]) => row.findIndex((c) => cx >= xs[c.c0] && cx <= xs[c.c0 + c.span]);
    let i = ys.findIndex((y, n) => n + 1 < ys.length && cy <= y && cy >= ys[n + 1]); if (i < 0 || w < 8 || h < 8 || figNow.some((f) => meets(f.box, fb))) continue;
    let j = i + 1; while (j < rows.length && rows[j][of(rows[j])]?.cont) j++; while (i > 0 && rows[i][of(rows[i])]?.cont) i--;
    const k = of(rows[i]), c = rows[i][k]; if (!c) continue; const cl = xs[c.c0], cr = xs[c.c0 + c.span];
    if (fb.l < cl - 4 || fb.r > cr + 4 || fb.top > ys[i] + 4 || fb.bottom < ys[j] - 4) continue;
    const words = c.lines.flat().filter((p) => p.text.trim()); if (words.some((p) => p.y + p.h * 0.7 > fb.bottom && p.y < fb.top)) continue;
    const s = Math.min(1, (cr - cl - g.spec.rule) / w), into: FigPic = { png: new Uint8Array(0), x: fb.l, w: w * s, h: h * s, drop: 0 }; figNow.push({ box: fb, into });
    const art: Piece = { text: '', l: fb.l, r: fb.r, y: fb.bottom, h, font: '', color: '000000', bold: false, art: true, fig: true, pic: into }, runs = g.rows[i][k];
    // (Before the first of the lines under it.)
    const over = c.lines.filter((ps) => ps.some((p) => p.text.trim() && p.y > fb.bottom)).length; let at = over ? runs.length : 0; if (over) for (let n = 0, m = 1; n < runs.length; n++) if ((n && (runs[n].br || runs[n].lj) ? ++m : m) > over) { at = n; break; }
    runs.splice(at, 0, { text: '', font: 'Times New Roman', size: 10, bold: false, italic: false, color: '000000', rtl: false, sup: false, art }); delete g.cells[i][k].laid;
  }
}
const topOfBlock = (b: Block) => (b.kind !== 'grid' && b.base0 !== undefined ? b.base0 + b.size * 0.8 : b.kind === 'grid' ? b.spec.ys[0] : null);
/** A figure into blocks of the flow, before the first that starts below its top; the space between taken apart. */
function insertFig(blocks: Block[], { fb, fig }: { fb: Box; fig: Para }): void {
  const fh = fb.top - fb.bottom;
  const at = blocks.findIndex((b) => { const t = topOfBlock(b); return t !== null && t < fb.top - 1; });
  const next = at >= 0 ? blocks[at] : null; const nt = next ? topOfBlock(next)! : null;
  const below = nt !== null ? Math.max(0, fb.bottom - nt) : 0;
  if (next) { fig.before = Math.max(0, next.before - fh - below); next.before = below; blocks.splice(at, 0, fig); }
  else { const last = blocks[blocks.length - 1]; const lb = last?.kind === 'p' && last.base0 !== undefined ? last.base0 - last.size * 0.3 : fb.top; fig.before = Math.max(0, lb - fb.top); blocks.push(fig); }
}
/** A chart, its words over its drawing, on a page that flows: both hang from its room — an empty line as high as it — and go with the
 *  text. (In the page's head part they show only where a section begins the page.) The room stands where the chart does, and a picture
 *  under it at its place: the page's margins were measured before, off the chart's words. */
function roundChart(blocks: Block[], room: Line | undefined, pics: Pic[], boxes: TextBox[], m: PageModel['m'], H: number): void {
  const i = room ? blocks.findIndex((b) => b.kind === 'p' && !b.runs.length && b.pitch === room.spacer) : -1; if (i < 0) return;
  const top = room!.base + BASE * room!.spacer!, foot = top - room!.spacer!, art = (b?: Block) => (b?.kind === 'p' && !b.runs.some((r) => r.text.trim()) ? b.runs.find((r) => r.art)?.art : undefined);
  const under = art(blocks[i + 1]), low = i + 1 === blocks.length ? foot : art(blocks[blocks.length - 1])?.y;
  if (!i) m.top = Math.max(6, H - top);
  if (under) blocks[i + 1].before = Math.max(0, foot - under.y - under.h);
  if (low !== undefined) m.bottom = Math.max(8, Math.min(m.bottom, low - 12));
  // (The drawing: in one piece or several, in the head part, or hung from the paragraph nearest to it.)
  const own = (p: Pic) => p.y > H - top - 8 && p.y + p.h < H - foot + 8, drawn: Pic[] = [];
  for (const p of pics.filter(own)) drawn.push(...pics.splice(pics.indexOf(p), 1));
  for (const b of blocks) if (b.kind === 'p' && b.drawn) { const rest = b.drawn.filter((d) => !own(d.pic as Pic)); drawn.push(...b.drawn.filter((d) => !rest.includes(d)).map((d) => d.pic as Pic)); if (rest.length) b.drawn = rest; else delete b.drawn; }
  if (!drawn.length) return;
  (blocks[i] as Para).drawn = drawn.map((pic) => ({ pic, dy: pic.y - (H - top) }));
  drawn[drawn.length - 1].words = boxes.filter((x) => !x.rot).map((bx) => ({ ...boxes.splice(boxes.indexOf(bx), 1)[0], y: bx.y - drawn[drawn.length - 1].y }));
}
/** Words that hang in a page's head part — a chart's, over its drawing, or turned — and that neither page before has there. Only where a section
 *  begins the page are they shown: such a page begins by itself, and nothing goes on onto it. (A stamp that every page has shows with the
 *  first. A drawing alone changes nothing: see ownDrawings.) */
function headWords(pages: PageModel[], k: number): boolean {
  const text = (x: TextBox) => x.runs.map((r) => r.text).join('').trim(), before = pages.slice(Math.max(0, k - 2), k);
  return !!pages[k].boxes?.some((x) => text(x) && !before.some((p) => p.boxes?.some((y) => text(x) === text(y) && Math.abs(x.x - y.x) < 3 && Math.abs(x.y - y.y) < 3)));
}
/** Such a chart's room. */
const chartRoom = (b?: Block): boolean => b?.kind === 'p' && !!b.drawn?.some((d) => d.pic.words);

/** For a document to edit, a page whose text the file's tags tell: what is drawn in the text's room goes with the text,
 *  not with the page's head — a drawing with no words beside it (an ornament at a chapter's end) a paragraph of its own
 *  where it stands, one round or beside words (a frame round a title) anchored to their paragraph; the rule over the
 *  notes is the notes'. The head keeps what stands by the running head and foot, and a drawing as big as the page's text. */
function flowPics(pics: Pic[], blocks: Block[], body: Line[], header: Line[], footer: Line[], notes: Line[], sep: NoteSep | undefined, H: number, L: number, R: number): void {
  const headLow = header.length ? Math.min(...header.map((l) => l.base - l.size * 0.3)) : H * 0.9, footTop = footer.length ? Math.max(...footer.map((l) => l.base + l.size)) : H * 0.06;
  const noteTop = notes.length ? notes[0].base + notes[0].size * 0.5 : -1, bodyLow = body.length ? body[body.length - 1].base : H;
  for (const pic of [...pics]) {
    const top = H - pic.y, bottom = top - pic.h;
    if (top > headLow || bottom < footTop || pic.h > H * 0.5) continue;
    const take = () => pics.splice(pics.indexOf(pic), 1);
    if (sep && !sep.pic && pic.h <= 8 && bottom > noteTop && bottom - noteTop < 48 && top < bodyLow + 2) { sep.pic = pic; take(); continue; }
    if (bottom < noteTop && top < bodyLow) continue;
    // (A list's sign that is a picture — Word's own way for a sign no font of it has —, before its item's first line: the
    // item's mark, as one drawn by a font is; see markOf.)
    const item = blocks.find((b): b is Para => {
      if (b.kind !== 'p' || !b.tag?.item || b.base0 === undefined || pic.w > b.size * 0.9 || bottom < b.base0 - b.size * 0.3 || top > b.base0 + b.size) return false;
      const l = body.find((x) => x.base === b.base0), off = !l ? -1 : l.rtl ? pic.x - l.r : l.l - pic.x - pic.w; return off > -0.5 && off < b.size * 2;
    });
    if (item) {
      const l = body.find((x) => x.base === item.base0)!, art: Piece = { text: '', l: pic.x, r: pic.x + pic.w, y: bottom, h: pic.h, font: '', color: '000000', bold: false, art: true, was: pic.w > pic.h * 2.5 ? '–' : '•', pic: Object.assign(pic, { drop: 0 }) };
      item.lead = item.indStart + item.firstLine; item.firstLine -= l.rtl ? art.r - l.r : l.l - art.l;
      item.runs.unshift({ ...item.runs[0], text: '', kText: undefined, art }); take(); continue;
    }
    const beside = body.filter((l) => l.base > bottom - 1 && l.base + l.size * 0.6 < top + 1);
    if (!beside.length && pic.w <= R - L + 24) {
      const mid = Math.abs(pic.x + pic.w / 2 - (L + R) / 2) < (R - L) * 0.08;
      const art: Piece = { text: '', l: pic.x, r: pic.x + pic.w, y: bottom, h: pic.h, font: '', color: '000000', bold: false, art: true, pic: Object.assign(pic, { drop: 0 }) };
      insertFig(blocks, { fb: { l: art.l, r: art.r, top, bottom }, fig: { kind: 'p', runs: [{ text: '', font: 'Times New Roman', size: 10, bold: false, italic: false, color: '000000', rtl: false, sup: false, art }], align: mid ? 'center' : 'start', rtl: false, indStart: mid ? 0 : Math.max(0, pic.x - L), indEnd: 0, firstLine: 0, before: 0, pitch: 11.7, size: 10, base0: bottom } });
      take(); continue;
    }
    const high = beside.length ? Math.max(...beside.map((l) => l.base)) : top;
    const host = blocks.filter((b): b is Para => b.kind === 'p' && b.base0 !== undefined && !b.runs.some((r) => r.art && r.art.pic)).sort((a, b) => Math.abs(a.base0! - high) - Math.abs(b.base0! - high))[0];
    if (!host || Math.abs(host.base0! - high) > H * 0.25) continue;
    (host.drawn ??= []).push({ pic, dy: host.base0! + BASE * host.pitch - top }); take();
  }
}
function imageBoxes(pdfjs: PdfJs, ol: { fnArray: number[]; argsArray: unknown[][] }): Box[] {
  const { OPS } = pdfjs;
  const mul = (m: number[], n: number[]) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  let ctm = startAt.get(ol) ?? [1, 0, 0, 1, 0, 0]; const st: number[][] = []; const out: Box[] = [];
  for (let i = 0; i < ol.fnArray.length; i++) {
    const fn = ol.fnArray[i], a = ol.argsArray[i] as unknown[];
    if (fn === OPS.save) st.push(ctm); else if (fn === OPS.restore) ctm = st.pop() ?? ctm;
    else if (fn === OPS.transform) ctm = mul(ctm, a as number[]);
    else if (fn === OPS.paintFormXObjectBegin) { st.push(ctm); if (a[0]) ctm = mul(ctm, a[0] as number[]); }
    else if (fn === OPS.paintFormXObjectEnd) ctm = st.pop() ?? ctm;
    else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject || fn === OPS.paintImageMaskXObject) {
      const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => [ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]]);
      out.push({ l: Math.min(...pts.map((q) => q[0])), r: Math.max(...pts.map((q) => q[0])), bottom: Math.min(...pts.map((q) => q[1])), top: Math.max(...pts.map((q) => q[1])) });
    }
  }
  return out;
}
const refOf = (page: import('pdfjs-dist').PDFPageProxy): string | undefined => { const r = (page as unknown as { ref?: { num: number; gen: number } }).ref; return r ? `${r.num}_${r.gen}` : undefined; };
function findDots(pdfjs: PdfJs, ol: { fnArray: number[]; argsArray: unknown[][] }): (Box & { kind?: 'ring' | 'square' | 'dot' })[] {
  const { OPS } = pdfjs;
  const mul = (m: number[], n: number[]) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  let ctm = startAt.get(ol) ?? [1, 0, 0, 1, 0, 0]; const st: number[][] = []; const out: (Box & { kind?: 'ring' | 'square' | 'dot' })[] = [];
  for (let i = 0; i < ol.fnArray.length; i++) {
    const fn = ol.fnArray[i], a = ol.argsArray[i] as unknown[];
    if (fn === OPS.save) st.push(ctm); else if (fn === OPS.restore) ctm = st.pop() ?? ctm;
    else if (fn === OPS.transform) ctm = mul(ctm, a as number[]);
    else if (fn === OPS.paintFormXObjectBegin) { st.push(ctm); if (a[0]) ctm = mul(ctm, a[0] as number[]); }
    else if (fn === OPS.paintFormXObjectEnd) ctm = st.pop() ?? ctm;
    else if (fn === OPS.constructPath) {
      const mm = a[2] as number[] | null; if (!mm) continue;
      const pts = [[mm[0], mm[1]], [mm[2], mm[1]], [mm[0], mm[3]], [mm[2], mm[3]]].map(([x, y]) => [ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]]);
      const l = Math.min(...pts.map((q) => q[0])), r = Math.max(...pts.map((q) => q[0])), bottom = Math.min(...pts.map((q) => q[1])), top = Math.max(...pts.map((q) => q[1]));
      const w = r - l, h = top - bottom;
      if (w >= 1.5 && h >= 1.5 && w <= 12 && h <= 12 && Math.abs(w - h) < Math.max(w, h) * 0.35) {
        // (Its kind, for the list's mark: a ring drawn only as a stroke, a square of straight sides, else a dot.)
        const op = a[0] as number; const buf = (a[1] as (Float32Array | null)[] | undefined)?.[0]; let curves = 0;
        if (buf) for (let k = 0; k < buf.length;) { const o = buf[k++]; if (o === 2) { curves++; k += 6; } else if (o === 3) { curves++; k += 4; } else if (o === 0 || o === 1) k += 2; }
        // (Over 7 pt a round one alone: a slide's bullet, its text to match. A square so large is a box to tick, a key to a chart.)
        if (Math.max(w, h) <= 7 || curves) out.push({ l, r, top, bottom, kind: op === OPS.stroke || op === OPS.closeStroke ? 'ring' : buf && !curves ? 'square' : 'dot' });
      }
    } else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject || fn === OPS.paintImageMaskXObject) {
      // (A small picture as a bullet: the image's unit square where the page puts it.)
      const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => [ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]]);
      const l = Math.min(...pts.map((q) => q[0])), r = Math.max(...pts.map((q) => q[0])), bottom = Math.min(...pts.map((q) => q[1])), top = Math.max(...pts.map((q) => q[1]));
      const w = r - l, h = top - bottom;
      if (w >= 1.5 && h >= 1.5 && w <= 8 && h <= 8 && Math.abs(w - h) < Math.max(w, h) * 0.35) out.push({ l, r, top, bottom });
    }
  }
  return out;
}

/** Closed shapes drawn on the page — the boxes of a chart, frames, cells — as their extents (y up). */
function findShapes(pdfjs: PdfJs, ol: { fnArray: number[]; argsArray: unknown[][] }, thin = false): Box[] {
  const outlined = (a: unknown[]) => { const O = pdfjs.OPS, path = (Array.isArray(a[1]) ? a[1][0] : null) as ArrayLike<number> | null; return [O.stroke, O.closeStroke, O.fillStroke, O.closeFillStroke, O.eoFillStroke].includes(a[0] as number) && !!path && path.length >= 12 && path.length <= 16; };
  const { OPS } = pdfjs;
  const mul = (m: number[], n: number[]) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  let ctm = startAt.get(ol) ?? [1, 0, 0, 1, 0, 0]; const st: number[][] = []; const out: Box[] = [];
  for (let i = 0; i < ol.fnArray.length; i++) {
    const fn = ol.fnArray[i], a = ol.argsArray[i] as unknown[];
    if (fn === OPS.save) st.push(ctm); else if (fn === OPS.restore) ctm = st.pop() ?? ctm;
    else if (fn === OPS.transform) ctm = mul(ctm, a as number[]);
    else if (fn === OPS.paintFormXObjectBegin) { st.push(ctm); if (a[0]) ctm = mul(ctm, a[0] as number[]); }
    else if (fn === OPS.paintFormXObjectEnd) ctm = st.pop() ?? ctm;
    else if (fn === OPS.constructPath) {
      const mm = a[2] as number[] | null; if (!mm) continue;
      const pts = [[mm[0], mm[1]], [mm[2], mm[1]], [mm[0], mm[3]], [mm[2], mm[3]]].map(([x, y]) => [ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]]);
      const l = Math.min(...pts.map((q) => q[0])), r = Math.max(...pts.map((q) => q[0])), bottom = Math.min(...pts.map((q) => q[1])), top = Math.max(...pts.map((q) => q[1]));
      // (Thin: a rule, even a short piece of one — Word draws a cell's border in pieces, the bits at the corners a few
      // points long; without them the rule of a row does not reach the next row's and the table is not seen.)
      if ((r - l >= 8 && top - bottom >= 8) || (thin && (Math.max(r - l, top - bottom) >= 6 || (Math.max(r - l, top - bottom) >= 2 && Math.min(r - l, top - bottom) <= 1.2)))) out.push({ l, r, top, bottom, ...(a[0] === OPS.endPath ? { clip: true } : outlined(a) ? { cell: true } : {}) });
    }
  }
  return out;
}

/** A chart — words set in drawn boxes joined by lines — cannot flow as paragraphs: its lines are scattered
 *  over the boxes. Where several separate small boxes each hold a line or two of text, that part of the page
 *  is kept as drawn (a picture of it, with an empty line of its height in the text), like a formula. */
/** (labels: for a document to edit, the chart's lines go there — each a text box over the page's drawing at its
 *  place — instead of into a picture of the chart, where its words were no text at all.) */
function pullDiagrams(lines: Line[], shapes: Box[], boxes: Box[], W: number, H: number, labels?: Line[]): Line[] {
  const small = shapes.filter((s) => (s.r - s.l) < W * 0.6 && (s.top - s.bottom) < H * 0.25);
  if (small.length < 4) return lines;
  const words = (l: Line) => l.pieces.filter((p) => p.text.trim() && p.text !== '\u2009');
  const holder = (p: Piece) => { const cx = (p.l + p.r) / 2, cy = p.y + p.h * 0.3; return small.find((s) => cx > s.l && cx < s.r && cy > s.bottom && cy < s.top && p.l > s.l - 2 && p.r < s.r + 2); };
  const held = new Map<Box, Set<Line>>();
  const boxed = lines.map((l) => {
    if (l.spacer || l.grid) return false;
    const ws = words(l); if (!ws.length) return false;
    const hs = ws.map(holder);
    // (One paragraph of the file's over several boxes: a shade behind its words, no chart's.)
    if (l.tag && new Set(hs.filter(Boolean)).size > 1) return false;
    hs.forEach((h) => { if (h) (held.get(h) ?? held.set(h, new Set()).get(h)!).add(l); });
    return hs.filter(Boolean).length >= ws.length * 0.6;
  });
  // Boxes of a chart hold a word or two each and stand apart; a table's cells share their edges.
  const text = [...held.entries()].filter(([, ls]) => ls.size <= 2).map(([b]) => b);
  if (text.length < 4) return lines;
  const touches = (a: Box, b: Box) => a !== b && Math.min(a.top, b.top) - Math.max(a.bottom, b.bottom) > 2 && (Math.abs(a.r - b.l) < 1.5 || Math.abs(b.r - a.l) < 1.5)
    || a !== b && Math.min(a.r, b.r) - Math.max(a.l, b.l) > 2 && (Math.abs(a.top - b.bottom) < 1.5 || Math.abs(b.top - a.bottom) < 1.5);
  if (text.filter((a) => text.some((b) => touches(a, b))).length > text.length * 0.4) return lines;
  // The chart: its text boxes, and every other shape drawn among them (empty boxes, connectors).
  const reg: Box = { l: Math.min(...text.map((b) => b.l)), r: Math.max(...text.map((b) => b.r)), top: Math.max(...text.map((b) => b.top)), bottom: Math.min(...text.map((b) => b.bottom)) };
  for (let grew = true; grew;) {
    grew = false;
    for (const s of shapes) {
      if (s.r - s.l > W * 0.8 || s.top - s.bottom > H * 0.6) continue;
      if (s.r < reg.l - 4 || s.l > reg.r + 4 || s.top < reg.bottom - 4 || s.bottom > reg.top + 4) continue;
      if (s.l < reg.l || s.r > reg.r || s.top > reg.top || s.bottom < reg.bottom) { reg.l = Math.min(reg.l, s.l); reg.r = Math.max(reg.r, s.r); reg.top = Math.max(reg.top, s.top); reg.bottom = Math.min(reg.bottom, s.bottom); grew = true; }
    }
  }
  // Lines of the chart: those in its band (whether in a box or beside one).
  const inReg = (l: Line) => !l.spacer && !l.grid && l.base < reg.top && l.base > reg.bottom - l.size * 0.3 && l.r > reg.l - 2 && l.l < reg.r + 2;
  const taken = lines.filter(inReg);
  if (taken.filter((l) => boxed[lines.indexOf(l)]).length < taken.length * 0.6) return lines;
  reg.l -= 2; reg.r += 2; reg.top += 2; reg.bottom -= 2;
  for (const l of taken) { reg.top = Math.max(reg.top, l.base + l.size * 0.9); reg.bottom = Math.min(reg.bottom, l.base - l.size * 0.35); reg.l = Math.min(reg.l, l.l - 1); reg.r = Math.max(reg.r, l.r + 1); }
  if (labels) labels.push(...taken); else boxes.push(reg);
  if ((globalThis as { krDebugP2D?: boolean }).krDebugP2D) console.warn('P2D diagram', text.length, taken.length, JSON.stringify(reg));
  const h = reg.top - reg.bottom;
  const at = lines.indexOf(taken[0]);
  const out = lines.filter((l) => !taken.includes(l));
  out.splice(at, 0, { pieces: [], base: reg.top - BASE * h, size: Math.max(...taken.map((l) => l.size)), l: reg.l, r: reg.r, rtl: taken.some((l) => l.rtl), spacer: h });
  return out;
}

/** Ruled tables: rules drawn as thin lines or thin filled boxes (Word draws its borders so) that cross one
 *  another into a grid. The lines of text inside become the table's cells; a line outside keeps its place. */
function pullGrids(lines: Line[], shapes: Box[], W: number, H: number): Line[] {
  const inPage = shapes.filter((s) => s.l > -2 && s.r < W + 2 && s.bottom > -2 && s.top < H + 2);
  const hs = inPage.filter((s) => s.top - s.bottom <= 2 && s.r - s.l >= 2).map((s) => ({ x0: s.l, x1: s.r, y: (s.top + s.bottom) / 2, w: s.top - s.bottom }));
  const vs = inPage.filter((s) => s.r - s.l <= 2 && s.top - s.bottom >= 2).map((s) => ({ y0: s.bottom, y1: s.top, x: (s.l + s.r) / 2, w: s.r - s.l }));
  // (Cells outlined one by one, as programs that make PDFs of their own draw a table: the edges of those that stand side by side or one under another.
  // Those that touch are one table, or none: one that holds others is a frame round them; boxes of uneven heights (a chart's bars), and a single row or column
  // of uneven ones or with words beside it (a form's fields), are no table.)
  const size = (c: Box) => (c.r - c.l) * (c.top - c.bottom), drawn = inPage.filter((c) => c.cell && c.r - c.l >= 8 && c.top - c.bottom >= 8);
  const cells = drawn.filter((c) => size(c) < W * H * 0.05 || !drawn.some((o) => size(o) < size(c) * 0.95 && o.l > c.l - 1.2 && o.r < c.r + 1.2 && o.top < c.top + 1.2 && o.bottom > c.bottom - 1.2));
  const cluster = (vals: number[]) => { const out: number[] = []; for (const v of [...vals].sort((a, b) => a - b)) if (!out.length || v - out[out.length - 1] > 1.5) out.push(v); return out; };
  if (cells.length > 2) {
    const ends = new Map<string, Box[]>(), each = (c: Box) => [['x', c.l], ['x', c.r], ['y', c.top], ['y', c.bottom]] as [string, number][];
    for (const c of cells) for (const [k, v] of each(c)) { const q = `${k}${Math.round(v)}`; (ends.get(q) ?? ends.set(q, []).get(q)!).push(c); }
    const same = (a: number, b: number) => Math.abs(a - b) < 1.2, touch = (o: Box, c: Box) => ((same(o.r, c.l) || same(o.l, c.r)) && Math.min(o.top, c.top) - Math.max(o.bottom, c.bottom) > Math.min(o.top - o.bottom, c.top - c.bottom) * 0.5) || ((same(o.top, c.bottom) || same(o.bottom, c.top)) && Math.min(o.r, c.r) - Math.max(o.l, c.l) > 8);
    const seen = new Set<Box>();
    for (const c0 of cells) {
      if (seen.has(c0)) continue; const g = [c0]; seen.add(c0);
      for (const c of g) for (const [k, v] of each(c)) for (const d of [-1, 0, 1]) for (const o of ends.get(`${k}${Math.round(v) + d}`) ?? []) if (!seen.has(o) && touch(o, c)) { seen.add(o); g.push(o); }
      if (g.length < 3) continue;
      const xs = cluster(g.flatMap((c) => [c.l, c.r])), ys = cluster(g.flatMap((c) => [c.top, c.bottom])), x0 = xs[0], x1 = xs[xs.length - 1], y0 = ys[0], y1 = ys[ys.length - 1], across = xs.length - 1, down = ys.length - 1;
      const even = (f: (c: Box) => number) => { const v = g.map(f); return Math.max(...v) - Math.min(...v) < 1.5; }, beside = () => lines.some((l) => l.pieces.some((p) => p.text.trim() && p.y + p.h * 0.3 > y0 && p.y + p.h * 0.3 < y1 && (p.r < x0 + 1 || p.l > x1 - 1)));
      if (across > 1 && down > 1 ? g.reduce((a, c) => a + size(c), 0) < (x1 - x0) * (y1 - y0) * 0.7 || g.length < across * down * 0.35 : !even((c) => c.r - c.l) || !even((c) => c.top - c.bottom) || beside()) continue;
      for (const c of g) { for (const y of [c.top, c.bottom]) hs.push({ x0: c.l, x1: c.r, y, w: 0.5 }); for (const x of [c.l, c.r]) vs.push({ y0: c.bottom, y1: c.top, x, w: 0.5 }); }
    }
  }
  if (hs.length < 2 || vs.length < 2) return pullSideBySide(pullToldTables(pullOpenTables(lines, hs, vs)));
  // Rules that meet belong to one table. (Each asked only of those near it: a map holds tens of thousands of short strokes.)
  const n = hs.length + vs.length; const up = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => (up[i] === i ? i : (up[i] = find(up[i])));
  const byX = vs.map((v, j) => ({ v, j })).sort((a, b) => a.v.x - b.v.x), byY = hs.map((h, i) => ({ h, i })).sort((a, b) => a.h.y - b.h.y);
  const first = (x: number) => { let a = 0, b = byX.length; while (a < b) { const m = (a + b) >> 1; if (byX[m].v.x <= x) a = m + 1; else b = m; } return a; };
  hs.forEach((h, i) => { for (let k = first(h.x0 - 2); k < byX.length && byX[k].v.x < h.x1 + 2; k++) { const { v, j } = byX[k]; if (h.y > v.y0 - 2 && h.y < v.y1 + 2) up[find(i)] = find(hs.length + j); } });
  // (A rule drawn in pieces — one per row, as TeX does — is one rule.)
  byX.forEach(({ v, j }, a) => { for (let b = a + 1; b < byX.length && byX[b].v.x - v.x < 1.5; b++) { const { v: w, j: k } = byX[b]; if (v.y0 < w.y1 + 4 && w.y0 < v.y1 + 4) up[find(hs.length + j)] = find(hs.length + k); } });
  byY.forEach(({ h: g, i: j }, a) => { for (let b = a + 1; b < byY.length && byY[b].h.y - g.y < 1.5; b++) { const { h: w, i: k } = byY[b]; if (g.x0 < w.x1 + 4 && w.x0 < g.x1 + 4) up[find(j)] = find(k); } });
  const groups = new Map<number, number[]>();
  for (let i = 0; i < n; i++) (groups.get(find(i)) ?? groups.set(find(i), []).get(find(i))!).push(i);
  let out = lines;
  for (const idx of groups.values()) {
    let gh = idx.filter((i) => i < hs.length).map((i) => hs[i]), gv = idx.filter((i) => i >= hs.length).map((i) => vs[i - hs.length]);
    if (gh.length < 2 || gv.length < 2) continue;
    let xs = cluster(gv.map((v) => v.x)), ys = cluster(gh.map((h) => h.y)).reverse();
    // (A web page's table draws each cell's own border, a hair from the next cell's, and one round them all: two rules so near that no words
    // stand between them are one — amid the two, or at the table's edge the outer one.)
    if (p2d.edit) {
      const near = (vals: number[]) => { const g: number[][] = []; for (const v of [...vals].sort((a, b) => a - b)) if (g.length && v - g[g.length - 1][0] < 4) g[g.length - 1].push(v); else g.push([v]); const at = g.map((c, i) => (i === 0 ? c[0] : i === g.length - 1 ? c[c.length - 1] : (c[0] + c[c.length - 1]) / 2)); return { at, to: (v: number) => at[g.findIndex((c) => v >= c[0] - 1.6 && v <= c[c.length - 1] + 1.6)] ?? v }; };
      const x = near(xs), y = near(ys);
      if (x.at.length < xs.length && x.at.length > 1) { xs = x.at; gv = gv.map((v) => ({ ...v, x: x.to(v.x) })); }
      if (y.at.length < ys.length && y.at.length > 1) { ys = y.at.reverse(); gh = gh.map((h) => ({ ...h, y: y.to(h.y) })); }
    }
    // (Word's tables end at 63 columns: one of more stays text where the page has it.)
    if (xs.length < 2 || xs.length > 64 || ys.length < 2 || xs[xs.length - 1] - xs[0] < 30) continue;
    const vAt = (x: number, y: number) => gv.some((v) => Math.abs(v.x - x) < 1.6 && v.y0 <= y + 1 && v.y1 >= y - 1);
    const hAt = (y: number, x: number) => gh.some((h) => Math.abs(h.y - y) < 1.6 && h.x0 <= x + 1 && h.x1 >= x - 1);
    const rows: GridCell[][] = [];
    for (let j = 0; j + 1 < ys.length; j++) {
      const mid = (ys[j] + ys[j + 1]) / 2; const row: GridCell[] = [];
      let c0 = 0;
      for (let k = 1; k < xs.length; k++) {
        if (k < xs.length - 1 && !vAt(xs[k], mid)) continue;
        const cx = (xs[c0] + xs[k]) / 2;
        row.push({ c0, span: k - c0, cont: j > 0 && !hAt(ys[j], cx), lines: [] });
        c0 = k;
      }
      rows.push(row);
    }
    // A merge only carries on a cell of the same columns.
    rows.forEach((row, j) => row.forEach((c) => { if (c.cont && !rows[j - 1].some((a) => a.c0 === c.c0 && a.span === c.span)) c.cont = false; }));
    // The text: each piece to the cell it stands in, line by line.
    const x0 = xs[0], x1 = xs[xs.length - 1], yTop = ys[0], yBot = ys[ys.length - 1];
    let used = 0;
    const kept: Line[] = [];
    for (const l of out) {
      if (l.spacer || l.grid) { kept.push(l); continue; }
      // (A table's row told by the tags holds all its cells' lines: they are shared out one by one, those that stand side by
      // side in one cell — a verse in a frame — as one. What falls in no cell stays in the flow.)
      const inCells = new Map<GridCell, { y: number; ps: Piece[] }[]>(), out0 = kept.length; let took = false;
      for (const part of l.row ? l.row.flat() : [l]) {
        const byCell = new Map<GridCell, Piece[]>(), rest: Piece[] = [];
        for (const p of part.pieces) {
          const cx = (p.l + p.r) / 2, cy = p.y + p.h * 0.3;
          const j = cx > x0 && cx < x1 && cy < yTop && cy > yBot ? ys.findIndex((y, k) => k + 1 < ys.length && cy <= y && cy >= ys[k + 1]) : -1;
          let cell = j < 0 ? undefined : rows[j].find((c) => cx >= xs[c.c0] && cx <= xs[c.c0 + c.span]); if (!cell) { rest.push(p); continue; }
          for (let jj = j; cell.cont && jj > 0; jj--) cell = rows[jj - 1].find((a) => a.c0 === cell!.c0 && a.span === cell!.span) ?? cell;
          (byCell.get(cell) ?? byCell.set(cell, []).get(cell)!).push(p);
        }
        for (const [c, ps] of byCell) { took = true; const at = inCells.get(c) ?? inCells.set(c, []).get(c)!; const beside = at.find((o) => Math.abs(o.y - part.base) < part.size * 0.4); if (beside) beside.ps.push(...ps); else at.push({ y: part.base, ps }); }
        const ws = rest.filter((p) => (p.text.trim() && p.text !== '\u2009') || p.art);
        if (ws.length) kept.push({ ...part, tag: part.tag ?? l.tag, pieces: rest, l: Math.min(...ws.map((p) => p.l)), r: Math.max(...ws.map((p) => p.r)) });
      }
      if (!took) { kept.splice(out0, kept.length, l); continue; }
      used++;
      for (const [c, ls] of inCells) for (const { ps } of ls) c.lines.push(ps);
    }
    if (!used || !rows.some((r) => r.some((c) => c.lines.length))) continue;
    const rule = Math.max(0.25, median([...gh.map((h) => h.w), ...gv.map((v) => v.w)]));
    const spec: GridSpec = { xs, ys, rows, rule };
    // In the flow where the table stands: before the first line below its top.
    const at = kept.findIndex((l) => l.base < yTop - 1);
    const gsize = median(rows.flatMap((r) => r.flatMap((c) => c.lines.flat().map((p) => p.h)))) || 10;
    // (Its "baseline" where a line's would be for its top to be the table's top.)
    const gridLine: Line = { pieces: [], base: yTop - BASE * gsize * 1.2, size: median(rows.flatMap((r) => r.flatMap((c) => c.lines.flat().map((p) => p.h)))) || 10, l: x0, r: x1, rtl: isRtlText(rows.flatMap((r) => r.flatMap((c) => c.lines.flat().map((p) => p.text))).join('')), grid: spec };
    kept.splice(at < 0 ? kept.length : at, 0, gridLine);
    if ((globalThis as { krDebugP2D?: boolean }).krDebugP2D) console.warn('P2D grid', xs.length - 1, ys.length - 1, used, JSON.stringify(xs.map((x) => +x.toFixed(1))), JSON.stringify(ys.map((y) => +y.toFixed(1))));
    out = kept;
  }
  return pullSideBySide(pullToldTables(pullOpenTables(out, hs, vs)));
}

/** Open tables (booktabs, as LaTeX sets them): rules across — a top, a middle, a bottom one — and none down, the
 *  columns told only by the text, which lines up in them. The lines between the rules become the table's rows,
 *  the gaps that stay white down all of them its columns. (Taken for anything else, its words were lost: a
 *  diagram's picture, a designed page's boxes.) */
function pullOpenTables(lines: Line[], hs: { x0: number; x1: number; y: number; w: number }[], vs: { y0: number; y1: number; x: number; w: number }[]): Line[] {
  if (hs.length < 2) return lines;
  // Rules drawn in pieces on one line are one rule; rules of one table share their ends.
  const rules: { x0: number; x1: number; y: number; w: number; /** Where one of its pieces ends and the next begins. */ at: number[] }[] = [];
  for (const h of [...hs].sort((a, b) => b.y - a.y || a.x0 - b.x0)) { const r = rules.find((q) => Math.abs(q.y - h.y) < 1.2 && h.x0 < q.x1 + 3 && q.x0 < h.x1 + 3); if (r) { if (h.x0 > r.x1 - 0.5) r.at.push((h.x0 + r.x1) / 2); r.x0 = Math.min(r.x0, h.x0); r.x1 = Math.max(r.x1, h.x1); r.w = Math.max(r.w, h.w); } else rules.push({ ...h, at: [] }); }
  let out = lines;
  const used = new Set<number>();
  for (let i = 0; i < rules.length; i++) {
    if (used.has(i)) continue; const a = rules[i]; if (a.x1 - a.x0 < 60) continue;
    const grp = [i]; for (let j = i + 1; j < rules.length; j++) { const b = rules[j]; if (!used.has(j) && Math.abs(b.x0 - a.x0) < 3 && Math.abs(b.x1 - a.x1) < 3) grp.push(j); }
    if (grp.length < 2) continue;
    const rs = grp.map((k) => rules[k]).sort((x, y) => y.y - x.y);
    // (Consecutive rules close enough that only a few lines stand between: the table's span ends where a gap of
    // many lines starts.)
    const x0 = Math.min(...rs.map((r) => r.x0)), x1 = Math.max(...rs.map((r) => r.x1));
    let top = rs[0].y, bottom = rs[rs.length - 1].y;
    if (vs.some((v) => v.x > x0 - 2 && v.x < x1 + 2 && v.y1 > bottom + 2 && v.y0 < top - 2)) continue;
    let inside = out.filter((l) => !l.grid && !l.spacer && l.base < top && l.base > bottom && l.l > x0 - l.size && l.r < x1 + l.size && l.pieces.some((p) => p.text.trim()));
    if (inside.length < 2 || inside.some((l) => l.rtl !== inside[0].rtl && false)) continue;
    // Every line of text in the band belongs to the table: one standing out beyond the rules is not a table's.
    if (out.some((l) => !inside.includes(l) && !l.grid && !l.spacer && l.base < top && l.base > bottom && l.pieces.some((p) => p.text.trim()))) continue;
    // Columns: the stretches of x that no word of any line covers.
    const wordsOf = (ls: Line[]) => ls.flatMap((l) => l.pieces.filter((p) => p.text.trim() && p.text !== '\u2009')), size = median(inside.map((l) => l.size));
    const white = (ls: Line[]) => { const iv = wordsOf(ls).map((p) => [p.l, p.r]).sort((p, q) => p[0] - q[0]), gaps: [number, number][] = []; let hi = iv[0][1]; for (const [l0, r0] of iv.slice(1)) { if (l0 > hi + 6) gaps.push([hi, l0]); hi = Math.max(hi, r0); } return gaps; };
    // (A rule drawn in pieces, one a cell, as a web page's table has under its rows: they say where the columns part.)
    const joints = p2d.edit && rs.every((r) => r.at.length === rs[0].at.length && r.at.every((x, k) => Math.abs(x - rs[0].at[k]) < 1.6)) ? rs[0].at : [], clear = (ls: Line[]) => wordsOf(ls).every((p) => joints.every((x) => p.r < x + 1 || p.l > x - 1));
    // (Its head stands over the first rule, its last row under the last, where each row has but the rule beneath it, or over it: a line there, as near
    // as the rows' own, whose words stand in two or more of the columns, and in no gap between them.)
    if (p2d.edit && !inside.some((l) => l.tag)) {
      const parts = joints.length ? joints : white(inside).filter(([g0, g1]) => g1 - g0 >= size * 0.9).map(([g0, g1]) => (g0 + g1) / 2), step = rs.length > 2 ? median(rs.slice(1).map((r, k) => rs[k].y - r.y)) : Infinity;
      const beside = (y0: number, y1: number) => { const ls = out.filter((l) => !l.grid && !l.spacer && l.base < y0 && l.base > y1 && l.pieces.some((p) => p.text.trim())), at = new Set(wordsOf(ls).map((p) => parts.filter((x) => x < (p.l + p.r) / 2).length)); return ls.length && ls.every((l) => l.l > x0 - l.size && l.r < x1 + l.size && Math.abs(l.base - ls[0].base) < l.size * 0.5) && at.size > 1 && at.size >= (parts.length + 1) * 0.6 && wordsOf(ls).every((p) => parts.every((x) => p.r < x + 1 || p.l > x - 1)) ? ls : []; };
      const few = Math.min(step * 1.05, size * 3), over = parts.length && inside.length >= 2 ? beside(top + few, top) : [], under = parts.length && inside.length >= 2 ? beside(bottom, bottom - few) : [];
      const room = (ls: Line[], up: boolean) => { const free = out.filter((l) => !ls.includes(l) && !inside.includes(l) && l.pieces.some((p) => p.text.trim()) && (up ? l.base > ls[0].base : l.base < ls[0].base)).map((l) => (up ? l.base - l.size * 0.3 : l.base + l.size * 0.95)); return up ? Math.min(Number.isFinite(step) ? top + step : Infinity, ls[0].base + size * 1.4, ...free) : Math.max(Number.isFinite(step) ? bottom - step : -Infinity, ls[0].base - size * 0.8, ...free); };
      const y0 = over.length ? Math.max(room(over, true), over[0].base + size * 0.95) : top, y1 = under.length ? Math.min(room(under, false), under[0].base - size * 0.3) : bottom;
      if (over.length || under.length) { inside = out.filter((l) => inside.includes(l) || over.includes(l) || under.includes(l)); top = y0; bottom = y1; }
    }
    const ws = wordsOf(inside), gaps = white(inside);
    // (A gap is a column's edge only where it is wider than a word space in every line that spans it.)
    const edges = joints.length && clear(inside) ? joints : gaps.filter(([g0, g1]) => g1 - g0 >= size * 0.9).map(([g0, g1]) => (g0 + g1) / 2);
    if (!edges.length || edges.length > 12) continue;
    const xs = [Math.min(x0, Math.min(...ws.map((p) => p.l)) - 2), ...edges, Math.max(x1, Math.max(...ws.map((p) => p.r)) + 2)];
    // Rows: one per line (lines a hair apart are one), parted where a rule runs between them, else half-way.
    const rowsL: Line[][] = [];
    for (const l of [...inside].sort((p, q) => q.base - p.base)) { const last = rowsL[rowsL.length - 1]; if (last && last[0].base - l.base < l.size * 0.5) last.push(l); else rowsL.push([l]); }
    if (rowsL.length < 2) continue;
    // (Most rows fill more than one column: a table, not a paragraph between two rules.)
    const colOf = (p: Piece) => { const cx = (p.l + p.r) / 2; let k = 0; while (k + 1 < xs.length - 1 && cx > xs[k + 1]) k++; return k; };
    const filled = rowsL.map((r) => new Set(r.flatMap((l) => l.pieces.filter((p) => p.text.trim()).map(colOf))).size);
    if (filled.filter((n) => n >= 2).length < Math.max(2, rowsL.length * 0.6)) continue;
    const ys = [top], ruledAt = (y: number) => rs.some((r) => Math.abs(r.y - y) < 0.1);
    const drawn = [ruledAt(top)];
    for (let k = 0; k + 1 < rowsL.length; k++) {
      const a0 = Math.min(...rowsL[k].map((l) => l.base)), b0 = Math.max(...rowsL[k + 1].map((l) => l.base));
      const between = rs.find((r) => r.y < a0 && r.y > b0 + rowsL[k + 1][0].size * 0.6);
      ys.push(between ? between.y : (a0 - rowsL[k][0].size * 0.3 + b0 + rowsL[k + 1][0].size * 0.85) / 2); drawn.push(!!between);
    }
    ys.push(bottom); drawn.push(ruledAt(bottom));
    const rows: GridCell[][] = rowsL.map((r) => {
      const cells: GridCell[] = xs.slice(1).map((_, k) => ({ c0: k, span: 1, lines: [] }));
      for (const l of r.flatMap((x) => (x.row ? x.row.flat() : [x]))) { const by = new Map<number, Piece[]>(); for (const p of l.pieces) { if (!p.text.trim() && p.text !== '\u2009' && !p.art) continue; const k = colOf(p); (by.get(k) ?? by.set(k, []).get(k)!).push(p); } for (const [k, ps] of by) cells[k].lines.push(ps); }
      return cells;
    });
    const spec: GridSpec = { xs, ys, rows, rule: Math.max(0.25, median(rs.map((r) => r.w))), rules: drawn };
    const kept = out.filter((l) => !inside.includes(l));
    const at = kept.findIndex((l) => !l.grid && l.base < top - 1 || l.grid && l.grid.ys[0] < top);
    kept.splice(at < 0 ? kept.length : at, 0, { pieces: [], base: top - BASE * size * 1.2, size, l: xs[0], r: xs[xs.length - 1], rtl: inside.filter((l) => l.rtl).length > inside.length / 2, grid: spec });
    if ((globalThis as { krDebugP2D?: boolean }).krDebugP2D) console.warn('P2D open-table', xs.length - 1, rowsL.length, JSON.stringify(xs.map((x) => +x.toFixed(1))));
    grp.forEach((k) => used.add(k));
    out = kept;
  }
  return out;
}
/** A table the tags tell and no rule draws — a CV's dates beside its entries, a letter's two sides —: its cells' lines
 *  (each a line of its own: see taggedLines) set back in their rows and columns. One whose columns do not stand clear of
 *  each other stays in the flow, a cell after the other. */
function pullToldTables(lines: Line[]): Line[] {
  const tables = new Map<string, Line[]>();
  for (const l of lines) if (l.tag?.cell && !l.row && !l.grid && !l.spacer) (tables.get(l.tag.cell.table) ?? tables.set(l.tag.cell.table, []).get(l.tag.cell.table)!).push(l);
  let out = lines;
  for (const ls of tables.values()) {
    const byRow = new Map<string, Map<number, Line[]>>();
    for (const l of ls) { const c = l.tag!.cell!, r = byRow.get(c.row) ?? byRow.set(c.row, new Map()).get(c.row)!; (r.get(c.at) ?? r.set(c.at, []).get(c.at)!).push(l); }
    type Cell = { at: number; lo: number; hi: number; ls: Line[] };
    const told = [...byRow.values()].map((r) => ({
      of: [...r.values()][0][0].tag!.cell!.of, top: Math.max(...[...r.values()].flat().map((l) => l.base + l.size * 0.9)), low: Math.min(...[...r.values()].flat().map((l) => l.base - l.size * 0.3)),
      cells: [...r].map(([at, x]): Cell => ({ at, lo: Math.min(...x.map((l) => l.l)), hi: Math.max(...x.map((l) => l.r)), ls: x })).sort((a, b) => a.lo - b.lo) })).sort((a, b) => b.top - a.top);
    if (!told.some((r) => r.cells.length > 1)) continue;
    const n = Math.max(...told.map((r) => r.of)), ext = new Map<number, [number, number]>();
    for (const r of told) if (r.of === n) for (const c of r.cells) { const e = ext.get(c.at); ext.set(c.at, e ? [Math.min(e[0], c.lo), Math.max(e[1], c.hi)] : [c.lo, c.hi]); }
    const cols = [...ext.values()].sort((a, b) => a[0] - b[0]);
    const xs = [Math.min(...ls.map((l) => l.l)) - 2, ...cols.slice(1).map((c, k) => (cols[k][1] + c[0]) / 2), Math.max(...ls.map((l) => l.r)) + 2];
    // (A row of fewer cells — some of them merged —: each over the columns it stands across.)
    const rows = cols.length > 1 && cols.every((c, k) => !k || cols[k - 1][1] <= c[0] + 1) ? told.map((r) => {
      const row: GridCell[] = []; let k = 0; const blank = (to: number) => { while (k < to) row.push({ c0: k++, span: 1, lines: [] }); };
      for (const c of r.cells) {
        let a = k, z = xs.length - 2; while (a < z && c.lo >= xs[a + 1] - 1) a++; while (z > a && c.hi <= xs[z] + 1) z--;
        if (a >= xs.length - 1 || c.lo < xs[a] - 1) return null;
        blank(a); row.push({ c0: a, span: z - a + 1, lines: c.ls.map((l) => l.pieces) }); k = z + 1;
      }
      blank(xs.length - 1); return row;
    }) : [null];
    const mine = new Set(ls), kept = out.filter((l) => !mine.has(l)), top = told[0].top;
    const at = kept.findIndex((l) => (l.grid ? l.grid.ys[0] : l.base) < top - 1);
    if (rows.some((r) => !r)) { kept.splice(at < 0 ? kept.length : at, 0, ...told.flatMap((r) => [...r.cells].sort((a, b) => a.at - b.at).flatMap((c) => c.ls))); out = kept; continue; }
    const ys = [top]; told.slice(1).forEach((r, k) => ys.push(Math.min(ys[k] - 1, told[k].low > r.top ? (told[k].low + r.top) / 2 : r.top))); ys.push(Math.min(ys[ys.length - 1] - 1, told[told.length - 1].low));
    const size = median(ls.map((l) => l.size));
    kept.splice(at < 0 ? kept.length : at, 0, { pieces: [], base: top - BASE * size * 1.2, size, l: xs[0], r: xs[xs.length - 1], rtl: ls.filter((l) => l.rtl).length > ls.length / 2, grid: { xs, ys, rows: rows as GridCell[][], rule: 0.25, rules: ys.map(() => false), told: true } });
    out = kept;
  }
  return out;
}

/** A table neither rules nor tags tell — a glossary, a text beside its translation, a CV's dates and entries —, for a document to edit: under a
 *  white across the page all the cells of a row begin on one line, however many lines each has, and one white runs down between them past row after
 *  row. (Text set in columns goes its own way in each: once one has a line more, the next paragraphs no longer begin level.) */
function pullSideBySide(lines: Line[]): Line[] {
  if (!p2d.edit || lines.length < 5 || lines.some((l) => l.tag)) return lines;
  const ink = (l: Line) => l.pieces.filter((p) => p.text.trim() && p.text !== '\u2009'), pitchOf = pitchTable([lines]);
  type Row = { ls: Line[]; whites: [number, number][] };
  const rows: (Row | null)[] = []; let row: Row | null = null;
  const whitesIn = (ls: Line[], least = 7, em = 0.7): [number, number][] => { const at = ls.flatMap(ink).sort((a, b) => a.l - b.l), out: [number, number][] = []; let r = Infinity; for (const p of at) { if (p.l - r > Math.max(least, p.h * em)) out.push([r, p.l]); r = r === Infinity ? p.r : Math.max(r, p.r); } return out; };
  lines.forEach((l, i) => {
    if (l.grid || l.spacer || l.row || !ink(l).length) { rows.push(row = null); return; }
    const a = lines[i - 1]; if (row && a.base - l.base <= pitchOf(Math.min(a.size, l.size)) * 1.2) row.ls.push(l); else rows.push(row = { ls: [l], whites: [] });
  });
  for (const r of rows) if (r) r.whites = whitesIn(r.ls);
  const meet = (a: [number, number][], b: [number, number][], least = 6) => a.flatMap(([x0, x1]) => b.flatMap(([y0, y1]): [number, number][] => (Math.min(x1, y1) - Math.max(x0, y0) > least ? [[Math.max(x0, y0), Math.min(x1, y1)]] : [])));
  // (Where a white runs down already, a line that fills its cell may leave less than another table would show: no more than words stand apart, but at one place in all
  // the lines of a row — three of them, or two with words on both sides.)
  const near = (whites: [number, number][], r: Row): [number, number][] => {
    const now = meet(whites, r.whites); if (now.length === whites.length) return now;
    const less = meet(whites, whitesIn(r.ls, 3.5, 0.3), 3), full = less.length === whites.length && less.every(([a, b]) => r.ls.length > 2 || r.ls.filter((l) => ink(l).some((p) => p.r <= a + 1) && ink(l).some((p) => p.l >= b - 1)).length > 1);
    return full ? less : now;
  };
  // How many lines each cell has; null where they do not begin level.
  const cellsOf = (r: Row, whites: [number, number][]) => { const xs = [-Infinity, ...whites.map(([a, b]) => (a + b) / 2), Infinity], n = xs.slice(1).map((x, k) => r.ls.filter((l) => ink(l).some((p) => p.l >= xs[k] && p.r <= x))); return n.every((c) => !c.length || Math.abs(c[0].base - r.ls[0].base) < 1) ? n.map((c) => c.length) : null; };
  let out = lines;
  for (let i = 0; i < rows.length; i++) {
    let whites = rows[i]?.whites ?? [], z = i; if (!whites.length || !cellsOf(rows[i]!, whites)) continue;
    // (A row with one cell filled goes on the table only between two others.)
    for (let j = i + 1; j < rows.length; j++) { const r = rows[j]; if (!r) break; const one = !r.whites.length && whites.some(([a, b]) => r.ls.every((l) => l.r <= a + 1) || r.ls.every((l) => l.l >= b - 1)), now = one ? whites : near(whites, r); if (!now.length || !cellsOf(r, now)) break; whites = now; if (!one) z = j; }
    const mine = rows.slice(i, z + 1) as Row[], uneven = mine.slice(0, -1).filter((r) => { const n = cellsOf(r, whites)!.filter(Boolean); return n.length > 1 && Math.max(...n) > Math.min(...n); }).length;
    if (mine.length < 3 || uneven < 2 || mine.some((r) => !cellsOf(r, whites))) continue;
    const all = mine.flatMap((r) => r.ls), size = median(all.map((l) => l.size)), xs = [Math.min(...all.map((l) => l.l)) - 2, ...whites.map(([a, b]) => (a + b) / 2), Math.max(...all.map((l) => l.r)) + 2];
    const topOf = (r: Row) => r.ls[0].base + r.ls[0].size * 0.9, lowOf = (r: Row) => r.ls[r.ls.length - 1].base - r.ls[r.ls.length - 1].size * 0.3;
    const ys = [topOf(mine[0]), ...mine.slice(1).map((r, k) => (lowOf(mine[k]) + topOf(r)) / 2), lowOf(mine[mine.length - 1])];
    const cells = mine.map((r) => xs.slice(1).map((x, k): GridCell => ({ c0: k, span: 1, lines: r.ls.map((l) => l.pieces.filter((p) => (p.l + p.r) / 2 >= xs[k] && (p.l + p.r) / 2 < x)).filter((ps) => ps.some((p) => p.text.trim())) })));
    // (Marks and what they mark are a list, however far apart.)
    const side = all.filter((l) => l.rtl).length > all.length / 2 ? 1 : 0, marks = cells.map((r) => r[side].lines.map((ps) => joinLine(ps.map((p) => ({ text: p.text, l: p.l, r: p.r, h: p.h, keep: p.keep }))).text.trim()));
    if (whites.length === 1 && marks.every((m) => m.length < 2 && !/\s/.test(m[0] ?? '') && (!m[0] || LIST_MARK.test(`${m[0]} `) || (side && /^\.\p{Nd}{1,3}$/u.test(m[0]))))) { i = z; continue; }
    const set = new Set(all), at = out.findIndex((l) => set.has(l)); out = out.filter((l) => !set.has(l));
    out.splice(at, 0, { pieces: [], base: ys[0] - BASE * size * 1.2, size, l: xs[0], r: xs[xs.length - 1], rtl: all.filter((l) => l.rtl).length > all.length / 2, grid: { xs, ys, rows: cells, rule: 0.25, rules: ys.map(() => false), told: true, seen: true } });
    i = z;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Layout analysis                                                     */
/* ------------------------------------------------------------------ */

/** A drop cap: one letter at least twice the height of the text beside it, with two or more lines of smaller text starting
 *  just right of it (left of it in a right-to-left paragraph) whose baselines lie within its height. Measured on its own, its
 *  height swallows the lines it stands beside into one line and their words interleave; it is the first letter of the topmost
 *  of them — moved onto that line's baseline at that line's size, it starts the line's first word. */
function dropCaps(pieces: Piece[]) {
  const letters = pieces.filter((p) => /^\p{L}$/u.test(p.text.trim()) && !p.pic); if (!letters.length) return;
  const sizes = pieces.filter((p) => p.text.trim().length > 1).map((p) => p.h); if (sizes.length < 6) return; const body = median(sizes);
  for (const c of letters) {
    if (c.h < body * 2) continue;
    const rtl = isRtlText(c.text);
    const beside = pieces.filter((p) => p !== c && p.text.trim() && p.h < c.h * 0.6 && p.y <= c.y + c.h * 0.85 && p.y >= c.y - p.h * 0.4 && (rtl ? p.r <= c.l + 1 && c.l - p.r < c.h * 1.2 : p.l >= c.r - 1 && p.l - c.r < c.h * 1.2));
    const bases: number[] = []; for (const p of beside) if (!bases.some((b) => Math.abs(b - p.y) < p.h * 0.4)) bases.push(p.y);
    if (bases.length < 2) continue;
    const top = Math.max(...bases); const first = beside.filter((p) => Math.abs(p.y - top) < p.h * 0.4); const near = rtl ? Math.max(...first.map((p) => p.r)) : Math.min(...first.map((p) => p.l));
    // (Its line's first word starts right beside it — the letter's line, not a line that only runs past it.)
    if (rtl ? c.l - near > c.h * 0.6 : near - c.r > c.h * 0.6) continue;
    c.y = top; c.h = median(first.map((p) => p.h));
    // (The lines beside it start where it starts: they are indented only around the letter.)
    for (const p of beside) p.capEdge = rtl ? c.r : c.l;
  }
  pieces.sort((a, b) => b.y - a.y);
}
function buildLines(all: Piece[]): Line[] {
  // Drawn spaces join the line they separate words of once the lines are made: they decide nothing.
  const spaces = all.filter((p) => p.text === '\u2009');
  const pieces = all.filter((p) => p.text !== '\u2009').sort((a, b) => b.y - a.y);
  dropCaps(pieces);
  // Each line is measured from its biggest piece so far: a raised note number met first is no baseline.
  const groups: Piece[][] = []; const ref = new Map<Piece[], Piece>();
  for (const p of pieces) {
    // (The nearest, not the first: a big word is near enough to the note's number raised in its line to start the line with
    // it, and leave a smaller word before it, on its own baseline, a line of its own.)
    let g: Piece[] | undefined, gd = Infinity;
    for (const gr of groups) { const o = ref.get(gr)!, d = Math.abs(o.y - p.y); if (d < Math.max(o.h, p.h) * 0.4 && d < gd) { g = gr; gd = d; } }
    if (g) { g.push(p); if (p.h > ref.get(g)!.h * 1.05) ref.set(g, p); } else { const n = [p]; groups.push(n); ref.set(n, p); }
  }
  // (Harakat reported on their own were already put back into their words: see attachMarks.)
  // Raised, smaller pieces (note markers) belong to the line they sit on.
  // (Each line's size and extent measured once, and again only when pieces join it: measured afresh for every
  // pair of lines, a page of many lines took seconds.)
  const stats = new Map<Piece[], { size: number; lo: number; hi: number }>();
  const st = (g: Piece[]) => {
    let v = stats.get(g);
    if (!v) { let lo = Infinity, hi = -Infinity; for (const p of g) { if (p.l < lo) lo = p.l; if (p.r > hi) hi = p.r; } v = { size: median(g.map((p) => p.h)), lo, hi }; stats.set(g, v); }
    return v;
  };
  const sizeOf = (g: Piece[]) => st(g).size;
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i]; const sz = sizeOf(g);
    // (A line half of whose pieces are as small — verses with their places beside them, «[…: ٧]» — is still the bigger line its
    // note numbers stand on.)
    const marks = g.every((p) => /^\s*[()[\]]?[0-9\u0660-\u0669\u06F0-\u06F9]{0,3}[()[\]]?\s*$/.test(p.text)); // (its brackets named the other way round, «)١(», too)
    const host = groups.find((o) => { if (o === g) return false; const so = st(o); return (so.size > sz * 1.15 || (marks && o.filter((p) => p.text.trim() && p.h > sz * 1.15).length > 1)) && g[0].y > o[0].y && g[0].y - o[0].y < so.size * 0.75 && g.every((p) => p.r > so.lo - so.size * 3 && p.l < so.hi + so.size * 3); });
    if (host) { g.forEach((p) => { p.sup = true; }); host.push(...g); stats.delete(host); groups.splice(i, 1); continue; }
    // Smaller print set a little low in a gap of a bigger line (a verse citation after the verse, beside a
    // Quran font whose words sit on their own baseline) is part of that line.
    const inGap = (o: Piece[]) => { const so = st(o); return g.every((p) => p.l >= so.lo - 1 && p.r <= so.hi + 1 && !o.some((q) => q.text.trim() && q.text !== '\u2009' && q.l < p.r - 0.5 && q.r > p.l + 0.5)); };
    const low = groups.find((o) => o !== g && sizeOf(o) > sz * 1.15 && g[0].y < o[0].y && o[0].y - g[0].y < sizeOf(o) * 0.6 && inGap(o));
    if (low && !(globalThis as { krNoLow?: boolean }).krNoLow) { low.push(...g); stats.delete(low); groups.splice(i, 1); }
  }
  // A smaller piece raised above the others of its line is a superscript (a note number on a line of
  // running text), even when it sits close enough to be grouped with them.
  for (const g of groups) {
    if (g.length < 2) continue;
    const big = Math.max(...g.map((p) => p.h));
    const host = g.filter((p) => p.h > big * 0.9); const hb = median(host.map((p) => p.y));
    // (Not a short word among words of its own size on its own baseline — «4200 for the year» beside a bigger title —
    // which is text set smaller, not a mark.)
    const markish = (p: Piece) => /^[\s(\[]*[0-9\u0660-\u0669\u06F0-\u06F9*\u2020\u2021\u00a7\u00b6\u2016a-z]{1,3}[)\]]?\s*$/.test(p.text);
    const inWords = (p: Piece) => g.some((q) => q !== p && q.text.trim() && !markish(q) && Math.abs(q.h - p.h) < p.h * 0.1 && Math.abs(q.y - p.y) < p.h * 0.1 && Math.min(Math.abs(q.l - p.r), Math.abs(p.l - q.r)) < p.h * 1.2)
      || g.some((q) => q !== p && markish(q) && Math.abs(q.h - p.h) < p.h * 0.1 && Math.abs(q.y - p.y) < p.h * 0.1 && Math.min(Math.abs(q.l - p.r), Math.abs(p.l - q.r)) < p.h * 1.2 && g.some((z) => z !== q && z !== p && z.text.trim() && !markish(z) && Math.abs(z.h - q.h) < q.h * 0.1 && Math.abs(z.y - q.y) < q.h * 0.1 && Math.min(Math.abs(z.l - q.r), Math.abs(q.l - z.r)) < q.h * 1.2));
    for (const p of g) if (p.h < big * 0.85 && p.y - hb > big * 0.18 && markish(p) && !(/[a-z]{2}/.test(p.text) && inWords(p))) p.sup = true;
    // (Its brackets drawn as pieces of their own go up with it.)
    for (const q of g) if (!q.sup && /^\s*[()[\]]\s*$/.test(q.text)) for (const p of g) if (p.sup && Math.abs(q.y - p.y) < p.h * 0.2 && Math.abs(q.h - p.h) < p.h * 0.15 && Math.min(Math.abs(q.l - p.r), Math.abs(p.l - q.r)) < p.h * 0.6) { q.sup = true; break; }
  }
  // (Each line measured once, and again only when a space joins it.)
  const measure = (g: Piece[]) => {
    const words = g.filter((p) => !p.sup); if (!words.length) return null;
    let h = 0, lo = Infinity, hi = -Infinity; for (const p of words) if (p.h > h) h = p.h;
    // (As far as the raised number that ends it: a space before that one stands between two words.)
    for (const p of g) { if (p.l < lo) lo = p.l; if (p.r > hi) hi = p.r; }
    return { y: median(words.map((p) => p.y)), h, lo, hi };
  };
  const wordStats = groups.map(measure);
  for (const sp of spaces) {
    let best: Piece[] | null = null, bd = Infinity, bi = -1;
    for (let gi = 0; gi < groups.length; gi++) {
      const g = groups[gi]; const ws = wordStats[gi]; if (!ws) continue;
      const { y, h, lo, hi } = ws;
      const d = Math.abs(y - sp.y);
      // (Or one raised as a note's number is, typed after it so: it stands between two words all the same.)
      if (d >= bd || sp.l < lo - 0.5 || sp.r > hi + 0.5) continue;
      if (d < h * 0.5 || (sp.y > y && d < h * 0.75 && sp.h < h * 0.85 && !g.some((q) => q.text !== '\u2009' && q.l < sp.r - sp.h * 0.1 && q.r > sp.l + sp.h * 0.1))) { bd = d; best = g; bi = gi; }
    }
    if (best) { best.push(sp); wordStats[bi] = measure(best); }
  }
  // Drawn spaces only separate words: a line of nothing else is no line, and one at either end of a line is
  // not part of it.
  const isMark = (p: Piece) => p.text === '\u2009';
  // (A list's number with hardly any room after it — LibreOffice's, from 10 on —: that room parts them all the same.)
  if (p2d.edit) for (const g of groups) {
    const ws = g.filter((p) => p.text.trim() && !isMark(p)).sort((a, b) => a.l - b.l); if (ws.length < 2) continue;
    for (const [a, b, from, to] of [[ws[0], ws[1], ws[0].r, ws[1].l], [ws[ws.length - 1], ws[ws.length - 2], ws[ws.length - 2].r, ws[ws.length - 1].l]] as [Piece, Piece, number, number][]) {
      if (a.tag || to - from < a.h * 0.08 || !/^\s*\(?(?:\p{Nd}{1,3}|[a-zA-Z\u0621-\u064a]|[ivxIVX]{1,4})[.)]$/u.test(a.text) || !/^\p{L}/u.test(b.text) || isRtlText(b.text) !== (a !== ws[0]) || g.some((p) => isMark(p) && p.l > from - 1 && p.r < to + 1)) continue;
      g.push({ ...a, text: '\u2009', l: from, r: to, codes: undefined });
    }
  }
  const kept = groups.map((g) => {
    const words = g.filter((p) => !isMark(p));
    if (!words.length) return [];
    const lo = Math.min(...words.map((p) => p.l)), hi = Math.max(...words.map((p) => p.r));
    return g.filter((p) => !isMark(p) || (p.l >= lo - 0.5 && p.r <= hi + 0.5));
  }).filter((g) => g.length);
  return oneWay(kept.map((g) => {
    const normal0 = g.filter((p) => !p.sup && !isMark(p) && !p.art); const normal = normal0.length ? normal0 : g.filter((p) => !p.sup && !isMark(p));
    // (A stand-in for text left in the picture keeps its place among the words but sets no edge.)
    const ext0 = g.filter((p) => !isMark(p) && !p.art); const ext = ext0.length ? ext0 : g.filter((p) => !isMark(p));
    const base = median(normal.map((p) => p.y));
    const size = median(normal.flatMap((p) => Array(Math.max(1, Math.round(p.text.length))).fill(p.h)));
    const text = g.map((p) => p.text).join('');
    const rtl = isRtlText(text);
    let l = Math.min(...ext.map((p) => p.l)), r = Math.max(...ext.map((p) => p.r));
    // (Save a list's bullet kept as drawn — a symbol font's glyph — before the line's first word: the line starts
    // there, where the page has its mark.)
    for (const p of g) if (p.capEdge !== undefined) { if (rtl) r = Math.max(r, p.capEdge); else l = Math.min(l, p.capEdge); }
    if (ext0.length) for (const p of g) if (p.art && !p.pic?.w && p.r - p.l < size * 0.9 && (rtl ? p.l >= r - 0.5 && p.l - r < size * 3 : p.r <= l + 0.5 && l - p.r < size * 3)) { if (rtl) r = Math.max(r, p.r); else l = Math.min(l, p.l); }
    const last = [...ext].sort((a, b) => (rtl ? a.l - b.l : b.r - a.r))[0];
    const dash = rtl && /[-\u2010]\s*$/.test(last?.text ?? '') && spaces.some((p) => Math.abs(p.y - base) < size * 0.3 && Math.abs(p.r - l) < size * 0.15);
    return { pieces: g, base, size, l, r, rtl, ...(dash ? { dash } : {}) };
  }).sort((a, b) => b.base - a.base));
}

/** A line of both scripts is read the way its paragraph is, whichever of them has more letters in it: a line of English names in an Arabic paragraph from the right.
 *  Told by the line it goes on from, which has no room left for its first word, or else by the one that goes on from it — by such as are of one script, or told
 *  themselves —, or by where it starts: with the page's right-to-left lines, and well short of where they end. */
function oneWay(lines: Line[]): Line[] {
  const both = (l: Line) => { const t = l.pieces.map((p) => p.text).join(''); return /\p{Script=Latin}{2}/u.test(t) && /[\u0590-\u08ff\ufb1d-\ufefc]{2}/.test(t); }, ends = (l: Line, rtl: boolean) => { const w = l.pieces.filter((p) => p.text.trim() && p.text !== '\u2009'), p = w.sort((a, b) => (rtl ? a.l - b.l : b.r - a.r))[0]; return !!p && /[.!?\u061f\u06d4:]["'\u201d\u00bb)\]]*\s*$/.test(p.text.trim()); };
  const one = lines.filter((l) => !both(l) && l.pieces.some((p) => /\p{L}/u.test(p.text))), sure = new Set(one), rights = one.filter((l) => l.rtl), at = rights.length > one.length / 2 ? rights.map((l) => l.r).filter((r) => rights.filter((o) => Math.abs(o.r - r) < 1).length > 2).sort((a, b) => b - a)[0] : undefined, least = Math.min(...rights.map((l) => l.l));
  for (const l of lines) {
    if (!both(l)) continue; const s = l.size, to = !l.rtl;
    const near = lines.filter((x) => x !== l && Math.abs(x.size - s) < s * 0.15 && Math.min(x.r, l.r) - Math.max(x.l, l.l) > Math.min(x.r - x.l, l.r - l.l) * 0.5);
    const up = near.filter((x) => x.base > l.base + s * 0.5 && x.base - l.base < s * 2.4).pop(), down = near.find((x) => x.base < l.base - s * 0.5 && l.base - x.base < s * 2.4);
    // (From where one line starts, the first a little further in at most, and from its end, which the next one's first word would pass.)
    const goes = (a: Line | undefined, b: Line | undefined, rtl: boolean) => {
      if (!a || !b) return false; const start = (x: Line) => (rtl ? -x.r : x.l), end = (x: Line) => (rtl ? -x.l : x.r), at = start(a) - start(b); if (at < -s * 0.4 || at > s * 4 || ends(a, rtl)) return false;
      const w = b.pieces.filter((p) => p.text.trim() && p.text !== '\u2009').sort((p, q) => (rtl ? q.r - p.r : p.l - q.l))[0], first = w ? (w.r - w.l) / Math.max(1, w.text.trim().split(/\s+/).length) : 0;
      return end(a) + first + s * 0.2 > Math.max(end(l), up ? end(up) : -Infinity, down ? end(down) : -Infinity);
    };
    const from = up && sure.has(up) && goes(up, l, up.rtl) ? up.rtl : down && sure.has(down) && goes(l, down, down.rtl) ? down.rtl : to && at !== undefined && Math.abs(l.r - at) < s * 0.4 && l.l - least > s * 2 ? true : undefined;
    if (from !== undefined) { l.rtl = from; sure.add(l); }
  }
  return lines;
}

/** The lines of a page whose tags say what its text is: each paragraph's, note's and table's lines made of its own
 *  pieces — two paragraphs side by side, a raised number over the next line, never fall into one line — each block's
 *  lines together, the blocks from the page's top down. A row of a verse set as a table (a half, a gap or the verse's
 *  number, a half) is one line that keeps its cells. */
function taggedLines(pieces: Piece[], linesOf: (ps: Piece[]) => Line[], H: number): Line[] {
  const solid = (p: Piece) => !!p.text.trim() && p.text !== '\u2009';
  const told = pieces.filter((p) => p.tag || p.furn);
  const key = (p: Piece): string => {
    if (p.furn === 'A') return p.y > H * 0.88 ? '~T' : p.y < H * 0.1 ? '~B' : '~A';
    if (p.furn) return `~${p.furn}`;
    return p.tag ? (p.tag.cell ? `#${p.tag.cell.table}` : p.tag.el) : '~A';
  };
  const groups = new Map<string, Piece[]>();
  for (const p of pieces) {
    let q = p;
    // (A piece with no tag of its own — a list's bullet read off the page's drawing — is its nearest neighbour's.)
    if (!p.tag && !p.furn) { let d = Infinity; for (const t of told) { const dy = Math.abs(t.y - p.y); if (dy > p.h) continue; const v = Math.max(0, t.l - p.r, p.l - t.r) + dy * 2; if (v < d) { d = v; q = t; } } p.tag = q.tag; }
    const k = key(q); (groups.get(k) ?? groups.set(k, []).get(k)!).push(p);
  }
  const blocks: { top: number; order: number; lines: Line[] }[] = [];
  for (const [k, ps] of groups) {
    const zone = k === '~T' ? 'T' : k === '~B' ? 'B' : undefined;
    let ls = k[0] === '#' ? verseRows(ps, linesOf) : null;
    if (!ls) {
      // (A table's lines are its cells' own: read across it, two cells' lines side by side made one line of text.)
      const cells = new Map<string, Piece[]>(); for (const p of ps) { const c = k[0] === '#' ? p.tag?.cell : undefined, id = c ? `${c.row}|${c.at}` : ''; (cells.get(id) ?? cells.set(id, []).get(id)!).push(p); }
      ls = [...cells.values()].flatMap((x) => linesOf(x)); if (cells.size > 1) ls.sort((a, b) => b.base - a.base);
      for (const l of ls) {
        // (A line's block: the one most of its letters are in.)
        const n = new Map<Tag, number>(); for (const p of l.pieces) if (p.tag && solid(p)) { const t = [...n.keys()].find((x) => x.el === p.tag!.el) ?? p.tag; n.set(t, (n.get(t) ?? 0) + p.text.length); }
        l.tag = [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? l.pieces.find((p) => p.tag)?.tag; if (zone) l.zone = zone;
      }
    }
    ls = ls.filter((l) => l.pieces.some((p) => solid(p) || p.art)); if (!ls.length) continue;
    // (Words no tag holds — a head and a number another program stamped on the page — are no block: each line stands at its own place.)
    if (k === '~A') { for (const l of ls) blocks.push({ top: l.base, order: 0, lines: [l] }); continue; }
    blocks.push({ top: ls[0].base, order: ls[0].tag?.order ?? 0, lines: ls });
  }
  return blocks.sort((a, b) => b.top - a.top || a.order - b.order).flatMap((b) => b.lines);
}
/** The rows of a table that holds verse, each a line that keeps its cells' lines: right to left, two halves of like
 *  width with nothing, or the verse's number, between them. Null for any other table (one of a single cell a row — a
 *  half verse alone, centred — reads as the paragraph it is). */
function verseRows(pieces: Piece[], linesOf: (ps: Piece[]) => Line[]): Line[] | null {
  const rows = new Map<string, Piece[][]>(), lone: Piece[] = [];
  for (const p of pieces) {
    const c = p.tag?.cell; if (!c) return null; if (c.of === 1) { lone.push(p); continue; } if (c.of !== 2 && c.of !== 3) return null;
    const r = rows.get(c.row) ?? rows.set(c.row, Array.from({ length: c.of }, () => [])).get(c.row)!; if (r.length !== c.of) return null; r[c.at].push(p);
  }
  // (A note's call raised beside a half, in letters near the verse's own size, is a line of its own by its place: it is the half's.)
  const half = (ps: Piece[]): Line[] => {
    const ls = linesOf(ps);
    for (const c of ls.length > 1 ? [...ls] : []) {
      const on = /^\s*[()[\]]?[0-9\u0660-\u0669\u06F0-\u06F9]{1,3}[()[\]]?\s*$/.test(c.pieces.map((p) => p.text).join('')) && ls.find((o) => o !== c && c.base > o.base && c.base - o.base < o.size * 0.75); if (!on) continue;
      on.pieces.push(...c.pieces.map((p) => ({ ...p, sup: true }))); on.l = Math.min(on.l, c.l); on.r = Math.max(on.r, c.r); ls.splice(ls.indexOf(c), 1);
    }
    return ls;
  };
  const out: Line[] = []; let even = 0, long = 0;
  for (const cells of rows.values()) {
    const ls = cells.map(half);
    const [a, b, mid] = cells.length === 3 ? [ls[0], ls[2], ls[1]] : [ls[0], ls[1], []];
    const first = a[0] ?? b[0] ?? mid[0]; if (!first) continue;
    if (![...a, ...b].some((l) => l.rtl) || a.length > 3 || b.length > 3 || mid.length > 1) return null;
    if (mid.length && !/^[\s()（）[\]\-–.0-9\u0660-\u0669\u06F0-\u06F9]+$/.test(mid[0].pieces.map((p) => p.text).join(''))) return null;
    if (a[0] && b[0]) { const wa = a[0].r - a[0].l, wb = b[0].r - b[0].l; if (a[0].l < b[0].r - 1) return null; if (Math.min(wa, wb) >= Math.max(wa, wb) * 0.5) even++; }
    // (A second line of some length, not the word that ran over. And a half stretched by drawn strokes is verse, however far it
    // runs over.)
    const broad = (h: Line[]) => { const ws = h.map((l) => l.r - l.l), w = Math.max(...ws, 0); return ws.filter((x) => x > w * 0.4).length; };
    if ((broad(a) > 1 || broad(b) > 1) && ![...a, ...b].some((l) => l.pieces.some((p) => /\u0640{2}/.test(p.text)) || /\u0640{2}/.test(l.pieces.map((p) => p.text).join('')))) long++;
    const all = ls.flat(); const base = Math.max(a[0]?.base ?? -Infinity, b[0]?.base ?? -Infinity, a[0] || b[0] ? -Infinity : first.base);
    out.push({ pieces: all.flatMap((l) => l.pieces), base, size: median([...a, ...b].map((l) => l.size)) || first.size, l: Math.min(...all.map((l) => l.l)), r: Math.max(...all.map((l) => l.r)), rtl: true, tag: first.pieces.find((p) => p.tag)?.tag, row: [a, mid, b] });
  }
  // (A half now and then runs over its line; a table where most do is prose, side by side.)
  if (even < Math.max(1, out.length / 2) || long > out.length / 2) return null;
  // (A half verse alone in its row, among rows of two, is a line of its own.)
  if (lone.length) out.push(...linesOf(lone).map((l) => ({ ...l, tag: l.pieces.find((p) => p.tag)?.tag })));
  return out.sort((x, y) => y.base - x.base);
}

/** Two half-lines with a wide gap in the middle of the text block (or a verse number there): a line of verse.
 *  Returns [right half, left half, middle] in page terms. */
function splitVerse(line: Line, L: number, R: number): [Piece[], Piece[], Piece[]] | null {
  const ps = line.pieces.filter((p) => p.text.trim() && p.text !== '\u2009').sort((a, b) => a.l - b.l);
  if (ps.length < 2) return null;
  const width = R - L, mid = (L + R) / 2;
  // A number in the middle — "(12)" or "١٢" — with a half-line on each side.
  const isNum = (p: Piece) => /^[\s()（）[\]\-–.0-9\u0660-\u0669\u06F0-\u06F9]+$/.test(p.text);
  const midNums = ps.filter((p) => isNum(p) && Math.abs((p.l + p.r) / 2 - mid) < width * 0.1);
  if (midNums.length && /[0-9\u0660-\u0669\u06F0-\u06F9]/.test(midNums.map((p) => p.text).join(''))) {
    const nl = Math.min(...midNums.map((p) => p.l)), nr = Math.max(...midNums.map((p) => p.r));
    const left = ps.filter((p) => !midNums.includes(p) && p.r <= nl + 1), right = ps.filter((p) => !midNums.includes(p) && p.l >= nr - 1);
    const span = (a: Piece[]) => (a.length ? Math.max(...a.map((p) => p.r)) - Math.min(...a.map((p) => p.l)) : 0);
    // A verse number stands apart: clear space on both sides (in prose, "ج ٣، ص" sits among words).
    const gapL = left.length ? nl - Math.max(...left.map((p) => p.r)) : 0, gapR = right.length ? Math.min(...right.map((p) => p.l)) - nr : 0;
    // (Set tight, a number right at the centre between two stretched or centred halves still is one.)
    const centred = Math.abs((nl + nr) / 2 - mid) < width * 0.03;
    const stretched = [left, right].every((h) => h.some((p) => /\u0640/.test(p.text)));
    const gap = centred || stretched ? 0.3 : 0.6;
    if (left.length + right.length + midNums.length === ps.length && span(left) > width * 0.25 && span(right) > width * 0.25 && gapL > line.size * gap && gapR > line.size * gap) {
      const all = line.pieces;
      return [all.filter((p) => p.l >= nr - 1 && !midNums.includes(p)), all.filter((p) => p.r <= nl + 1 && !midNums.includes(p)), midNums];
    }
  }
  // A verse number set before the verse, at the line's start ("٥٢ ــــ", "-٦٥"), stands outside its halves: the
  // gap is looked for, and its middle measured, on the verse's own text. (Measured on the whole line, the number
  // moved the middle off the gap, and a book's numbered verses ran on as lines of one paragraph.)
  // (Short: a half-line drawn as a long stretch, «١٩٦- ـــــــ», is the verse's first half, not its number.)
  const isLabel = (p: Piece) => /^[\s\-\u2013\u0640()0-9\u0660-\u0669\u06F0-\u06F9]+$/.test(p.text) && p.r - p.l < line.size * 2.5;
  const fromStart = line.rtl ? [...ps].sort((a, b) => b.r - a.r) : ps;
  let k = 0; while (k < fromStart.length && isLabel(fromStart[k])) k++;
  const lead = fromStart.slice(0, k), text = [...fromStart.slice(k)].sort((a, b) => a.l - b.l);
  const leadText = lead.map((p) => p.text).join('');
  let numbered = false;
  if (lead.length && text.length >= 2 && /[0-9\u0660-\u0669\u06F0-\u06F9]/.test(leadText)) {
    const tlo = text[0].l, thi = Math.max(...text.map((p) => p.r));
    // (At the edge of the text block, not indented as a numbered paragraph's first line is; and set apart by a
    // dash, a stretch or a space of its own.)
    const atEdge = (line.rtl ? R - Math.max(...lead.map((p) => p.r)) : Math.min(...lead.map((p) => p.l)) - L) < line.size * 1.5;
    const apart = line.rtl ? Math.min(...lead.map((p) => p.l)) - thi : tlo - Math.max(...lead.map((p) => p.r));
    numbered = atEdge && (/[\-\u2013\u0640]/.test(leadText) || apart > line.size * 0.5);
  }
  const gs = numbered ? text : ps;
  const tw = numbered ? Math.max(...gs.map((p) => p.r)) - gs[0].l : width, tmid = numbered ? (Math.max(...gs.map((p) => p.r)) + gs[0].l) / 2 : mid;
  let best = -1, bestGap = 0;
  let edge = gs[0].r;
  for (let i = 1; i < gs.length; i++) { const gap = gs[i].l - edge; if (gap > bestGap) { bestGap = gap; best = i; } edge = Math.max(edge, gs[i].r); }
  if (best < 0 || bestGap < line.size * 0.5) return null;
  const left = gs.slice(0, best), right = gs.slice(best);
  const gapMid = (Math.max(...left.map((p) => p.r)) + Math.min(...right.map((p) => p.l))) / 2;
  const lw = Math.max(...left.map((p) => p.r)) - Math.min(...left.map((p) => p.l)), rw = Math.max(...right.map((p) => p.r)) - Math.min(...right.map((p) => p.l));
  // A wide gap near the middle, or a narrower one right at the centre with two long halves.
  // (A numbered verse is measured both ways: some books centre the gap on the verse's text, others on the whole
  // line, the number counted in its first half.)
  const spanOf = (a: Piece[]) => (a.length ? Math.max(...a.map((p) => p.r)) - Math.min(...a.map((p) => p.l)) : 0);
  const ways = numbered ? [[tw, tmid, lw, rw], [width, mid, spanOf(ps.filter((p) => p.r <= gapMid)), spanOf(ps.filter((p) => p.r > gapMid))]] : [[width, mid, lw, rw]];
  const wideGap = ways.some(([w, m, a, b]) => bestGap >= Math.max(line.size * 1.5, w * 0.045) && Math.abs(gapMid - m) <= w * 0.18 && a >= w * 0.3 && b >= w * 0.3);
  const centred = ways.some(([w, m, a, b]) => Math.abs(gapMid - m) <= w * 0.03 && a >= w * 0.35 && b >= w * 0.35 && bestGap >= line.size * (0.75 - (/\u0640/.test(left.map((p) => p.text).join('')) && /\u0640/.test(right.map((p) => p.text).join('')) ? 0.25 : 0)));
  // (Or, on a right-to-left line, two shorter halves of like length well apart, the gap at the very middle: a lone verse
  // set with its hemistichs each centred in its half of the measure.)
  const apartHalves = line.rtl && ways.some(([w, m, a, b]) => bestGap >= Math.max(line.size * 3, w * 0.2) && Math.abs(gapMid - m) <= w * 0.05 && a >= w * 0.15 && b >= w * 0.15 && Math.min(a, b) >= Math.max(a, b) * 0.6);
  if (!wideGap && !centred && !apartHalves) return null;
  const all = line.pieces;
  const inLeft = (p: Piece) => p.r <= gapMid + 0.01;
  const res: [Piece[], Piece[], Piece[]] & { weak?: number; numbered?: boolean } = [all.filter((p) => !inLeft(p)), all.filter(inLeft), []];
  // Only a narrow gap: verse if a neighbouring line splits there too (a wide space after a full stop is not).
  if (!wideGap && !apartHalves) res.weak = gapMid;
  // (A lone verse may show itself by its number: see buildBlocks.)
  if (numbered) res.numbered = true;
  return res;
}

/** A piece's text cut where its marks change colour: each mark the page colours apart (its letter and the mark
 *  are known, see keepMark) becomes a part of its own colour; the rest keeps the piece's. */
function tintParts(text: string, tints: NonNullable<Piece['tints']>, color: string): { text: string; color: string }[] {
  const left = [...tints]; const out: { text: string; color: string }[] = [];
  let base = '';
  for (const ch of text) {
    let c = color;
    if (COMBINING.test(ch)) { const k = left.findIndex((t) => t.mark === ch && (t.base === base || !t.base)); if (k >= 0) { c = left[k].color; left.splice(k, 1); } }
    else base = ch;
    const last = out[out.length - 1];
    if (last && last.color === c) last.text += ch; else out.push({ text: ch, color: c });
  }
  return out.length ? out : [{ text, color }];
}

/** A space that keeps its two words on one line (U+00A0) is drawn like any other, and the file's own map of its letters
 *  calls both a space. A justified line tells them apart: Word widens all its spaces but that one. And where the words'
 *  font has no such space Word draws it in another font, so in a line that is not widened it is told by the others drawn
 *  in that font (`odd`, see settleSpaces). Written as a common space, its words would part at a line's end. */
function noBreaks(l: Line, fonts: Map<string, FontInfo>, odd: Record<string, [number, number]>): void {
  const space = (p: Piece) => p.text === '\u2009', family = (p: Piece) => fonts.get(p.font)?.family ?? '';
  // (Its own width: what Word adds to a space may be drawn as part of it.)
  const own = (p: Piece) => { const f = fonts.get(p.font); return f?.spaceDecl && f.spaceW ? f.spaceW * p.h : p.r - p.l; };
  const ps = dropBuriedSpaces(l.pieces, space).filter((p) => space(p) || (p.text.trim() && !p.conn)).sort((a, b) => (l.rtl ? b.l - a.l || b.r - a.r : a.l - b.l || a.r - b.r));
  let gaps: { sp: Piece[]; more: number; font: string }[] = [], sp: Piece[] = [], prev: Piece | null = null;
  for (const p of ps) {
    if (space(p)) { sp.push(p); continue; }
    const gap = !prev ? 0 : l.rtl ? prev.l - p.r : p.l - prev.r;
    // (A gap with no space drawn in it is a tab's: Word widens only what comes after the last one.)
    if (prev && !sp.length && gap > p.h * 0.25) gaps = [];
    if (prev && sp.length) { const f = family(sp[0]); gaps.push({ sp, more: gap - sp.reduce((t, s) => t + own(s), 0), font: family(prev) === f || family(p) === f ? '' : f }); }
    sp = [];
    if (!prev || (l.rtl ? p.l < prev.l : p.r > prev.r)) prev = p;
  }
  const wide = gaps.length > 3 ? median(gaps.map((g) => g.more)) : 0, told = wide > Math.max(0.6, l.size * 0.04);
  for (const g of gaps) {
    const kept = told && g.more < wide * 0.3, widened = told && g.more > wide * 0.7;
    if (g.font && (kept || widened)) (odd[g.font] ??= [0, 0])[kept ? 0 : 1]++;
    if (kept || (g.font && !widened)) for (const s of g.sp) s.nb = kept || g.font;
  }
}
/** The spaces noBreaks could not tell: no-break where nearly all of the same font are. */
function settleSpaces(pages: PageModel[]): void {
  const n = new Map<string, number>();
  for (const pg of pages) for (const [f, [kept, widened]] of Object.entries(pg.odd ?? {})) n.set(f, (n.get(f) ?? 0) + kept - widened * 4);
  for (const pg of pages) eachRunList(pg, (runs) => { for (const r of runs) {
    const as = (t: string) => t.replace(/\u2000/g, (n.get(r.odd ?? '') ?? 0) > 0 ? '\u00A0' : ' ');
    r.text = as(r.text); if (r.kText !== undefined) r.kText = as(r.kText); r.odd = undefined;
  } });
}

/** How much nearer to each other a vowelled line's letters stand than their own widths say, 0 where they do not: with a
 *  mark on every letter each is a piece of its own, and the steps are those from piece to piece (the marks, the
 *  stretches and the room between words left out). Only a plain narrowing, alike all along the line: a font's own
 *  kerning is less, and here and there. */
function tightSteps(pieces: Piece[]): number {
  const gl = pieces.flatMap((p) => (p.codes ?? []).filter((u) => u[5] > 0 && /[^\s\u0640\u064b-\u065f\u0670]/.test(u[1]))).sort((a, b) => a[2] - b[2]);
  const ds = gl.slice(1).map((b, i) => [b[2] - (gl[i][2] + gl[i][5] * gl[i][4]), gl[i][4]]).filter(([d, h]) => d < h * 0.1 && d > -h * 0.3).map(([d]) => d);
  if (ds.length < 8) return 0;
  const m = median(ds);
  return m <= -0.3 && ds.filter((d) => Math.abs(d - m) <= 0.25).length >= ds.length * 0.6 ? m : 0;
}

function runsOf(pieces: Piece[], fonts: Map<string, FontInfo>, rtlLine: boolean): Run[] {
  // Order and space the pieces like the copy text does, then merge neighbours with the same look.
  const ordered: { p: Piece; space: boolean; /** That space is the piece's own, not the word's before it. */ own?: boolean; nb?: Piece['nb']; tab?: number; blank?: number; /** Where the space drawn before it ends. */ edge: number; trim?: number }[] = [];
  const marked = pieces.some((p) => p.text === '\u2009');
  // (A mark drawn by itself in a hole of a longer piece — «كتاب النهر ص ٤٥» and the comma after «النهر» —: the piece is two, one on each side of it.)
  const parted = (p: Piece): Piece[] => {
    if (!p.codes || p.codes.length < 4 || p.raw || p.art || !/[\u0621-\u064a]/.test(p.text)) return [p];
    const m = pieces.find((q) => q !== p && q.l > p.l + 1 && q.r < p.r - 1 && /^\s*[^\p{L}\p{N}\s]{1,2}\s*$/u.test(q.text) && Math.abs(q.y - p.y) < p.h * 0.2 && p.codes!.every((c) => !c[1].trim() || c[2] + c[5] * c[4] < q.l + 0.4 || c[2] > q.r - 0.4)); if (!m) return [p];
    const first = p.codes.filter((c) => c[2] > m.l), rest = p.codes.filter((c) => c[2] <= m.l), signs = (t: string) => [...t.replace(/[\s\u0640]/g, '')], told = signs(first.map((c) => c[1]).join(''));
    let k = 0; for (let n = 0; k < p.text.length && n < told.length; k++) if (!/[\s\u0640]/.test(p.text[k])) n++;
    if (!/\s/.test(p.text[k] ?? '') || signs(p.text.slice(0, k)).sort().join('') !== told.sort().join('')) return [p];
    return [{ ...p, text: p.text.slice(0, k), l: Math.min(...first.map((c) => c[2])), codes: first }, { ...p, text: p.text.slice(k).trimStart(), r: Math.max(...rest.map((c) => c[2] + c[5] * c[4])), codes: rest }];
  };
  const sorted = dropBuriedSpaces(rtlLine && pieces.length > 1 ? pieces.flatMap(parted) : pieces, (p) => p.text === '\u2009').sort((a, b) => (rtlLine ? b.l - a.l || b.r - a.r : a.l - b.l || a.r - b.r));
  // The marks a piece starts with that stand on the letter before it (`keep`, see krLead in the worker: a word drawn in
  // several pieces, «الكَلِم» as «الكَل» and «ِم») go to that letter: read alone, the piece would lose them.
  if (rtlLine) sorted.forEach((p, i) => {
    const m = p.keep ? /^[\u064B-\u0652\u0670]+/.exec(p.text) : null, q = m && sorted[i - 1]; if (!q || q.art || q.raw) return;
    const at = /[\u0620-\u063F\u0641-\u064A]([\u064B-\u0652\u0670]*)(\u0640*)$/.exec(q.text); if (!at) return;
    const cs = [...q.text.slice(0, q.text.length - at[2].length)];
    if (m[0].length === 1 && shareLigature(cs, cs.length - 2, m[0], q.codes)) { sorted[i - 1] = { ...q, text: cs.join('') + at[2] }; sorted[i] = { ...p, text: p.text.slice(1) }; return; }
    const own = [...m[0]].filter((c) => !at[1].includes(c) && !(/[\u064B-\u0650\u0652]/.test(c) && /[\u064B-\u0650\u0652]/.test(at[1]))).join('');
    sorted[i - 1] = { ...q, text: q.text.slice(0, q.text.length - at[2].length) + own + at[2] };
    sorted[i] = { ...p, text: p.text.slice(m[0].length) };
  });
  // Punctuation pieces read in the order their glyphs stand on the line (pdf.js gives them in drawing order,
  // which on a right-to-left line may run either way).
  sorted.forEach((p, i) => {
    if (!p.codes || p.codes.length < 2 || p.raw || /[\p{L}\p{N}]/u.test(p.text)) return;
    const t = [...p.codes].sort((a, b) => (rtlLine ? b[2] - a[2] : a[2] - b[2])).map((u) => u[1]).join('');
    if (t.replace(/\s/g, '') === [...p.text.replace(/\s/g, '')].sort().join('') || [...t].sort().join('') === [...p.text].sort().join('')) sorted[i] = { ...p, text: t, ordered: true };
  });
  // (A piece of a right-to-left line holding a Latin word among Arabic ones — one text item of the PDF's, its words in an
  // order of their own, «في 12 يومًا، ثم Markdown» for «Markdown في 12 يومًا، ثم» — reads its words in the order its glyphs
  // stand: the Latin words go to the places their glyphs hold, the others keep their order. Marks the item gave after a
  // Latin word go back to the Arabic word before it.)
  if (rtlLine) sorted.forEach((p, i) => {
    if (!p.codes || p.codes.length < 4 || !/[a-zA-Z]/.test(p.text) || !/[\u0621-\u064a]/.test(p.text)) return;
    const cs = [...p.codes].filter((c) => c[5] > 0 || c[1].trim()).sort((a, b) => a[2] - b[2]);
    const vis: { latin: boolean }[] = []; let end = -Infinity, cur: { latin: boolean } | null = null;
    for (const c of cs) { if (!cur || (c[2] - end) / c[4] > 0.12) { cur = { latin: false }; vis.push(cur); } if (/[a-zA-Z]/.test(c[1])) cur.latin = true; if (c[5] > 0) end = Math.max(end, c[2] + c[5] * c[4]); }
    const toks = p.text.trim().split(/\s+/).map((t) => t.replace(/^([a-zA-Z][\w.\-]*?)([\u064b-\u0652\u0670]+)$/, '$1\u0000$2'));
    if (toks.length !== vis.length) return;
    // (Marks set apart after a Latin word: back onto the word before.)
    for (let k = 0; k < toks.length; k++) { const m = /\u0000(.+)$/.exec(toks[k]); if (!m) continue; toks[k] = toks[k].slice(0, m.index); if (k > 0) toks[k - 1] += m[1]; }
    const order = [...vis].reverse(); const slots: boolean[] = [];
    for (let k = 0; k < order.length;) { if (!order[k].latin) { slots.push(false); k++; continue; } let j = k; while (j < order.length && order[j].latin) j++; for (let q = k; q < j; q++) slots.push(true); k = j; }
    const lat = toks.filter((t) => /[a-zA-Z]/.test(t)), ara = toks.filter((t) => !/[a-zA-Z]/.test(t));
    if (lat.length !== slots.filter(Boolean).length) return;
    const out = slots.map((x) => (x ? lat.shift()! : ara.shift()!)).join(' ');
    if (out !== p.text.trim()) sorted[i] = { ...p, text: out };
  });
  if ((globalThis as { krDebugLine?: string }).krDebugLine === 'mk') sorted.forEach((p) => { if (p.codes) console.warn('P2D mk', JSON.stringify([p.text, p.l, p.r, p.codes])); });
  // (Brackets drawn on their own: opening or closing by where their words are — see fixLoneBrackets.)
  fixLoneBrackets(sorted, rtlLine).forEach((t, i) => { if (t !== sorted[i].text) sorted[i] = { ...sorted[i], text: t }; });
  // (A number drawn in pieces on a right-to-left line — "١٩٧/٦" — keeps the order it shows: see numberRunsForward.)
  if (rtlLine) { const fwd = numberRunsForward(sorted); if (fwd.length !== sorted.length) sorted.splice(0, sorted.length, ...fwd); }
  // (Latin words on a right-to-left line read left to right among themselves: "John Smith", not "Smith John".
  // The gaps below are measured between the boxes whichever way the pieces go.)
  // (A run's first piece is set apart from the word before by the run's own right edge, not its own.)
  const runRight = new Map<Piece, number>();
  if (rtlLine && sorted.some((p) => /[A-Za-z]/.test(p.text))) {
    const { seq, inRun } = ltrRunsForward(sorted, (p) => p.text); sorted.splice(0, sorted.length, ...seq);
    for (let i = 0; i < sorted.length; i++) {
      if (!inRun.has(sorted[i]) || (i > 0 && inRun.has(sorted[i - 1]))) continue;
      let j = i; let r = sorted[i].r; while (j + 1 < sorted.length && inRun.has(sorted[j + 1])) { j++; r = Math.max(r, sorted[j].r); }
      runRight.set(sorted[i], r);
    }
  }
  const gapOf = (a: Piece, b: Piece) => (runRight.has(b) && a.l >= runRight.get(b)! - 0.5 ? a.l - runRight.get(b)! : Math.max(a.l - b.r, b.l - a.r));
  let prev: Piece | null = null; let pendingSpace = false; let pendingW = 0; let pendingH = 0; let pendingNb: Piece['nb']; let edge = NaN;
  // Word gaps of a stretched line are all wide: a tab is much wider than the line's usual gap.
  const gaps: number[] = [];
  for (let i = 1; i < sorted.length; i++) { const a = sorted[i - 1], b = sorted[i]; if (!b.text.trim() || !a.text.trim() || a.conn || b.conn || a.art || b.art) continue; const g = gapOf(a, b); if (g > 0.5) gaps.push(g); }
  const wideGap = gaps.length >= 3 ? median(gaps) * 2.5 : 0;
  // Letter spacing the page applies (Word's "condensed" or "expanded", drawn as Tc): each glyph set nearer to
  // (or further from) the next than its advance. Measured on the line's glyphs; Word gets the same spacing.
  const extras: number[] = [];
  // (Nor beside a bar that stretches a word, named or not: they are drawn one over another, as many as fill the line.)
  const bar = (p: Piece, u: GlyphUse) => /\u0640/.test(u[1]) || (u[1] === '\uffff' && u[0] === fonts.get(p.font)?.bar);
  for (const p of pieces) {
    const gl = (p.codes ?? []).filter((u) => u[5] > 0 && u[1] && !/^\s+$/.test(u[1]) && !bar(p, u)).sort((a, b) => a[2] - b[2]);
    // (Not between two leader marks — a row of dots to a page number is spaced by the leader, not tracked: counted as
    // tracking, the line's words lost their spaces.)
    for (let i = 1; i < gl.length; i++) { const a = gl[i - 1], b = gl[i]; if (/^[.\u00b7\u2024\u2026_\-]$/.test(a[1]) && /^[.\u00b7\u2024\u2026_\-]$/.test(b[1])) continue; const d = b[2] - (a[2] + a[5] * a[4]); if (Math.abs(d) < a[4] * 0.3) extras.push(d); }
  }
  const midCs = extras.length >= 8 ? median(extras) : p2d.edit && pieces.some((p) => p.tag) ? tightSteps(pieces) : 0;
  // (Word's letter spacing would part joined Arabic letters: the same narrowing is given as a horizontal scale.)
  const glyphs = pieces.flatMap((p) => (p.codes ?? []).filter((u) => u[5] > 0 && u[1] && !/^\s+$/.test(u[1])));
  const avgAdv = glyphs.length ? glyphs.reduce((t, u) => t + u[5] * u[4], 0) / glyphs.length : 0;
  if ((globalThis as { krDebugLine?: string }).krDebugLine === 'cs') { const all = pieces.flatMap((p) => p.codes ?? []); const adv = all.reduce((t, u) => t + u[5] * u[4], 0); const lo = Math.min(...pieces.map((p) => p.l)), hi = Math.max(...pieces.map((p) => p.r)); console.warn('P2D cs', JSON.stringify(pieces.map((p) => p.text).join('|').slice(0, 40)), (hi - lo).toFixed(1), adv.toFixed(1), all.length, extras.length, midCs.toFixed(2)); }
  // Tracking as a design tool sets it — every glyph a wide, even step from the next (a poster's title) — is
  // Word's expanded spacing, not a stretch: the glyphs are set apart by that much, and only a gap wider still
  // (a space's width on top of the step) parts words. pdf.js had put a space in each step; those go.
  const lineH = median(pieces.filter((p) => p.text.trim()).map((p) => p.h)) || 10;
  const tracked = extras.length >= 4 && midCs > lineH * 0.06 && extras.filter((d) => Math.abs(d - midCs) < Math.max(0.6, midCs * 0.3)).length >= extras.length * 0.7 ? midCs : 0;
  if (tracked) for (const p of pieces) {
    const gl = (p.codes ?? []).filter((u) => u[5] > 0 && u[1] && !/^\s+$/.test(u[1])).sort((a, b) => a[2] - b[2]);
    if (gl.length < 2 || gl.map((u) => u[1]).join('').replace(/\s+/g, '') !== p.text.replace(/\s+/g, '')) continue;
    let text = gl[0][1];
    for (let i = 1; i < gl.length; i++) { const a = gl[i - 1], b = gl[i]; const d = b[2] - (a[2] + a[5] * a[4]); text += (d > tracked + a[4] * 0.2 ? ' ' : '') + b[1]; }
    p.text = text;
  }
  // (A file Word made says which letters are whose, and Word draws its own «condensed by» on Arabic words too, in tenths of
  // a point: that setting itself, on the lines that have it.)
  const tight = p2d.edit && midCs <= -0.08 && pieces.some((p) => p.tag) ? Math.round(midCs * 10) / 10 : 0;
  const lineCs = !tracked && !tight && Math.abs(midCs) >= 0.05 && avgAdv > 0 ? Math.max(80, Math.min(110, Math.round(100 * (1 + midCs / avgAdv)))) : undefined;
  const normalY = pieces.filter((p) => !p.sup && p.text.trim()).map((p) => p.y);
  const lineBase = normalY.length ? median(normalY) : null;
  for (const p of sorted) {
    if (p.text === '\u2009') { pendingSpace = true; pendingW += p.r - p.l; pendingH = p.h; pendingNb ??= p.nb; edge = rtlLine ? p.l : p.r; continue; }
    if (p.conn) { const pv = prev as Piece | null; if (pv) prev = { ...pv, l: Math.min(pv.l, p.l), r: Math.max(pv.r, p.r) }; continue; }
    if (!p.text.trim()) { pendingSpace = true; pendingW += p.r - p.l; continue; }
    let space = pendingSpace;
    const gap = prev ? gapOf(prev, p) : 0;
    // (A line that draws its spaces has a word's gap where one is drawn, or where it is wide; but between two scripts, and after a comma, a space's width is one
    // though none is drawn: their pieces were set each in its place.)
    const meet = !!prev && !prev.sup && !p.sup && ((/\p{Script=Latin}/u.test(prev.text) && /[\u05d0-\u05ea\u0621-\u064a]/.test(p.text)) || (/[\u05d0-\u05ea\u0621-\u064a]/.test(prev.text) && /\p{Script=Latin}/u.test(p.text)) || (/[\u060c\u061b,;]\s*$/.test(prev.text) && /\p{L}/u.test(p.text)));
    if (prev && gap > Math.min(prev.h, p.h) * (marked && !meet ? 0.3 : 0.18)) space = true;
    // (A drawn space next to nothing — a sliver of a space set where a word and its comma or closing quote still
    // touch — parts nothing the page shows: the words stand where they would without it.)
    // (Not beside a word font's glyph: its box is the whole word with the room around it, which shows no gap.)
    else if (space && prev && pendingW < Math.min(prev.h, p.h) * 0.03 && gap < Math.min(prev.h, p.h) * 0.03 && !fonts.get(prev.font)?.wordFont && !fonts.get(p.font)?.wordFont) space = false;
    // (A space that is part of the glyph before it — «هـ » of KFGQPC Uthman Taha, one glyph for three characters.)
    if (rtlLine && prev && !space && prev.codes?.some((u) => /\p{L}\S*\s$/u.test(u[1]) && Math.abs(u[2] - prev!.l) < 0.1 * p.h)) space = true;
    // A stretch drawn as overlapping tatweel pieces: as many tatweels as the overlap hides are not drawn width.
    let trim = 0;
    if (prev && rtlLine && gap < -0.5 && /^\u0640/.test(p.text)) {
      const tu = p.codes?.find((u) => u[1] === '\u0640'); const tw = tu ? tu[5] * tu[4] : p.h * 0.28;
      if (tw > 0) trim = Math.round(-gap / tw);
    }
    // (A mark first in a piece stored in drawing order — "َأ" — is not a mark starting the piece.)
    if (COMBINING.test(joinLine([{ text: p.text, l: p.l, r: p.r, h: p.h, keep: p.keep }]).text[0] ?? '')) space = false;
    // A wide gap inside a line (a section number and its title, a list label, columns of figures) is a
    // tab to where the next piece starts.
    // A drawn space before it means a stretched (justified) word gap instead.
    // (With few gaps to compare, a gap of about an em — a section number before its title — already is one.)
    // (Unless the gap is mostly empty: something drawn there that is not text — a label kept in the picture.)
    const wide = prev && gap > Math.max(prev.h, p.h) * (gaps.length >= 3 ? 1.5 : 0.9) && gap > wideGap;
    // A wide gap the page leaves mostly empty — something drawn there that is not text (a label kept in the
    // picture) — stays as wide: one space widened to it (a tab would end the line's justification).
    const blank = wide && pendingSpace && pendingW < gap * 0.4 ? gap : undefined;
    const tab = blank === undefined && prev && !pendingSpace && gap > Math.max(prev.h, p.h) * (gaps.length >= 3 ? 1.5 : 0.9) && gap > wideGap ? (rtlLine ? p.r : p.l) : undefined;
    // (A space drawn at the size of the word after it, not of the one before: after a small raised note number it is the
    // text's own, as wide as the text's.)
    // (So is one the page only left room for, as LaTeX does.)
    const own = !!prev && (pendingH > 0 ? Math.abs(pendingH - p.h) < 0.3 && Math.abs(pendingH - prev.h) >= 0.3 : p2d.edit && !!prev.sup && !p.sup);
    ordered.push({ p, space: space && ordered.length > 0 && tab === undefined && blank === undefined, own, nb: pendingNb, tab, blank, edge, trim });
    pendingSpace = false; edge = NaN; pendingW = 0; pendingH = 0; pendingNb = undefined;
    prev = prev && (rtlLine ? p.l > prev.l : p.r < prev.r) ? { ...p, l: Math.min(prev.l, p.l), r: Math.max(prev.r, p.r) } : p;
  }
  // (Words of a right-to-left script in a line read from the left: they follow each other from the right, the numbers and signs between them too, up to the next Latin word.
  //  Each keeps the space that parts it from its neighbour on that side. A number left of them comes after them where a comma ends them; and the numbers, in Word,
  //  go the way their run says.)
  const turned = new Set<Piece>();
  if (!rtlLine) for (let i = 0; i < ordered.length; i++) {
    const kind = ({ p, tab, blank }: (typeof ordered)[number], first: boolean) => (p.art || p.raw || p.sup || (!first && (tab !== undefined || blank !== undefined)) || /\p{Script=Latin}/u.test(p.text) ? 0 : isRtlText(p.text) ? 2 : 1);
    if (kind(ordered[i], true) !== 2) continue; let to = i; for (let j = i + 1, k; j < ordered.length && (k = kind(ordered[j], false)); j++) if (k === 2) to = j;
    let ends = /[,\u060c;\u061b:]\s*$/.test(ordered[i].p.text), num = false;
    for (let j = i - 1; j >= 0 && ordered[j + 1].tab === undefined && ordered[j + 1].blank === undefined && kind(ordered[j], true) === 1; j--) {
      const t = ordered[j].p.text.trim();
      if (!ends && /^[,\u060c;\u061b:]$/.test(t) && (j === 0 || ordered[j + 1].p.l - ordered[j].p.r < ordered[j].p.l - ordered[j - 1].p.r)) { ends = true; i = j; continue; }
      if (ends && /^\p{Nd}[\p{Nd}.,:/\u2013-]*$/u.test(t)) { i = j; num = true; } break;
    }
    // (The number may stand in one string with the word before it.)
    const q = ordered[i - 1], cut = ends && !num && q && !q.p.art && !q.p.raw && ordered[i].tab === undefined && ordered[i].blank === undefined ? /^(.*\p{Script=Latin}\S*)\s+(\p{Nd}[\p{Nd}.,:/\u2013-]*)\s*$/u.exec(q.p.text) : null;
    if (cut) { ordered.splice(i - 1, 1, { ...q, p: { ...q.p, text: cut[1] } }, { ...q, p: { ...q.p, text: cut[2] }, space: true, own: false, nb: undefined, tab: undefined, blank: undefined, trim: 0 }); to++; }
    const all = ordered.slice(i, to + 1); for (const o of all) if (!isRtlText(o.p.text)) turned.add(o.p); all.forEach((_o, k) => { ordered[i + k] = { ...(k ? all[all.length - k] : all[0]), p: all[all.length - 1 - k].p }; }); i = to;
  }
  const runs: Run[] = [];
  // (Where each tabbed stretch of the line ends: a column's text may line up on its end, not its start.)
  let seg: Run | null = null;
  const reach = (p: Piece) => { if (seg) seg.tabEnd = rtlLine ? Math.min(seg.tabEnd ?? p.l, p.l) : Math.max(seg.tabEnd ?? p.r, p.r); };
  for (const [at, { p, space, own, nb, tab, blank, edge, trim }] of ordered.entries()) {
    const f = fonts.get(p.font) ?? { family: 'Times New Roman', bold: false, italic: false };
    // A piece stored in drawing order (mark before its letter) reads in logical order through joinLine.
    if (p.art) {
      // Text left as drawn (a sign in a font that cannot travel): its picture, in its place among the words.
      const lastA = runs[runs.length - 1];
      if (space && lastA && !lastA.art) lastA.text += ' ';
      if (tab !== undefined && lastA) lastA.text = lastA.text.replace(/\s+$/, '');
      runs.push({ text: '', font: lastA?.font ?? 'Times New Roman', size: Math.round(p.h * 2) / 2, bold: false, italic: false, color: '000000', rtl: rtlLine, sup: false, art: p });
      continue;
    }
    let text = p.ordered || p.raw ? p.text : logicalNeutral(joinLine([{ text: p.text, l: p.l, r: p.r, h: p.h, keep: p.keep }]).text, rtlLine);
    if (rtlLine && !p.raw) { const nx = ordered[at + 1]; text = balanceBrackets(text, { before: at > 0 && !space && tab === undefined && blank === undefined, after: !!nx && !nx.space && nx.tab === undefined && nx.blank === undefined, line: [runs.map((r) => r.text).join(''), ordered.slice(at + 1).map((q) => (q.space ? ' ' : '') + q.p.text).join('')] }); }
    if (trim) {
      const lastText = runs.length ? runs[runs.length - 1].text : '';
      const lead = text.match(/^\u0640+/)?.[0].length ?? 0;
      const cut = Math.min(trim, /\u0640$/.test(lastText) ? lead : lead - 1);
      if (cut > 0) text = text.slice(cut);
    }
    // (A document to edit keeps no page drawing behind its text where the page runs on into the next — a slide's full-bleed
    // fill is not shown — so text set white or near white, with no shading of its own, would be white on the white page: it
    // is set in black.)
    const look: Omit<Run, 'text'> = { ...(p.link ? { link: p.link } : {}), ...(p.u ? { u: p.u } : {}), ...(p.strike ? { strike: true } : {}), ...(p.shd ? { shd: p.shd } : {}), font: f.family, fk: p.font, ...typedAs(p.h), bold: f.bold || p.bold, italic: f.italic, color: p2d.edit && !p.shd && /^[E-F][0-9A-F][E-F][0-9A-F][E-F][0-9A-F]$/i.test(p.color) ? '000000' : p.color, rtl: !p.raw && (isRtlText(text) || turned.has(p) || (rtlLine && !/[A-Za-z0-9]/.test(text))), sup: !!p.sup, raise: p.sup && lineBase !== null ? Math.round((p.y - lineBase) * 2) / 2 : undefined, ...(tracked ? { spacing: Math.round(tracked * 4) / 4 } : tight ? { spacing: tight } : {}), cs: lineCs };
    // (Marks the page colours apart from their letters: the text cut there, each part a run in its colour.)
    const parts = p.tints ? tintParts(text, p.tints, look.color) : null;
    if (parts) text = parts[0].text;
    const rest = () => { for (const q of parts?.slice(1) ?? []) { const lr = runs[runs.length - 1]; if (lr && !lr.art && !lr.tab && lr.color === q.color && lr.font === look.font && lr.size === look.size && lr.sup === look.sup && lr.rtl === look.rtl) lr.text += q.text; else runs.push({ ...look, color: q.color, text: q.text }); } };
    if (parts) look.color = parts[0].color;
    const last = runs[runs.length - 1];
    if (tab !== undefined) { if (last) last.text = last.text.replace(/\s+$/, ''); runs.push(seg = { ...look, text, tab, tabEnd: rtlLine ? p.l : p.r }); rest(); continue; }
    reach(p);
    if (blank !== undefined && last) { last.text = last.text.replace(/\s+$/, ''); runs.push({ ...look, sup: false, raise: undefined, text: ' ', spacing: Math.max(0, blank * 0.92 - p.h * 0.3), ...(p.tag && Math.abs(edge - (rtlLine ? p.r : p.l)) < p.h * 0.1 ? { typed: rtlLine ? p.r : p.l } : {}) }); }
    const on = last?.art || own ? look : last, gapText = nb === true ? '\u00A0' : nb && on && (on.odd ?? nb) === nb ? '\u2000' : ' ';
    if (space && on && gapText === '\u2000') on.odd = nb as string;
    if (space && last && (last.art || own)) text = `${gapText}${text}`;
    else if (space && last) last.text += gapText;
    if (last && (tight ? last.spacing === tight : !last.spacing || (tracked && last.spacing === look.spacing && last.text !== ' ')) && !last.art && blank === undefined && last.font === look.font && last.size === look.size && last.bold === look.bold && last.italic === look.italic && last.color === look.color && last.sup === look.sup && last.rtl === look.rtl && last.cs === look.cs && last.link === look.link && last.u === look.u && last.strike === look.strike && last.shd === look.shd) last.text += text;
    else if (space && last && last.text.endsWith(' ')) runs.push({ ...look, text });
    else runs.push({ ...look, text });
    rest();
  }
  for (const r of runs) r.text = r.text.replace(/\s+(?=[\u064B-\u065F\u0670])/g, '').replace(/([\u060C\u061B\u061F.,:;!)(»«\]\[]+)([\u064B-\u065F\u0670]+)/g, '$2$1').replace(/\s{2,}/g, ' ');
  return fitSpaces(runs.filter((r) => r.text.length || r.art), pieces, fonts);
}

/** A printer draws letters in whole dots, and so do Word's own PDFs — 600 to the inch: 11 points are 92 of them, 11.04 —, but lays its lines out at the size typed. On a
 *  page whose sizes all stand on such dots the text is read at that one: its words are as wide, and its lines as tall, as they were set. */
function typedSizes(items: { str?: string; height?: number }[]): (h: number) => number {
  const on = (h: number) => { const n = h / 0.12; return Math.abs(n - Math.round(n)) < 0.005; }; let dots = 0, all = 0;
  for (const it of items) if (it.str?.trim() && it.height) { all += it.str.length; if (on(it.height)) dots += it.str.length; }
  return dots < all * 0.9 ? (h) => h : (h) => { const size = Math.round(h * 2) / 2; return size && Math.abs(h - size) < 0.061 && on(h) ? size : h; };
}
/** A size of the page as it is typed, in half points, and what part of that it is where it stands between two of them. */
const typedAs = (h: number): { size: number; real?: number } => { const size = Math.max(0.5, Math.round(h * 2) / 2); return Math.abs(h - size) > 0.02 ? { size, real: Math.round(h / size * 1e4) / 1e4 } : { size }; };
const realSize = (r: Run): number => r.size * (r.real ?? 1);
const sameLook = (a: Run, b: Run) => a.font === b.font && a.size === b.size && a.bold === b.bold && a.italic === b.italic && a.color === b.color && a.rtl === b.rtl && a.sup === b.sup && a.raise === b.raise && a.link === b.link && a.u === b.u && a.strike === b.strike && a.shd === b.shd && (a.spacing ?? 0) === (b.spacing ?? 0) && (a.cs ?? 100) === (b.cs ?? 100);
/** Runs of one look made one, but where a line, a note, a tab or a link's place parts them. */
function joinTo(out: Run[], r: Run): void {
  const last = out[out.length - 1];
  if (last && !last.art && !r.art && last.note === undefined && r.note === undefined && !r.br && r.tab === undefined && !r.lj && !r.ln && !r.mark && sameLook(last, r)) {
    out[out.length - 1] = { ...last, text: last.text + r.text, ...(last.kText !== undefined || r.kText !== undefined ? { kText: (last.kText ?? last.text) + (r.kText ?? r.text) } : {}) };
  } else out.push(r);
}
const joinAlike = (runs: Run[]): Run[] => { const out: Run[] = []; for (const r of runs) joinTo(out, r); return out; };
/** For a document to edit: a paragraph's runs as a word processor writes them — a space is a plain space at its
 *  neighbours' size (not the narrowed space that holds an exact line's width: see fitSpaces), the letter scale the
 *  lines were measured at one for the paragraph, and neighbouring runs of one look one run: a run ends only where the
 *  look, a link, a note mark, a picture, a tab or a line break comes. */
export function plainRuns(runs: Run[]): Run[] {
  const text = runs.filter((r) => r.text.trim() && !r.art);
  // (One letter scale for the paragraph: the one most of its letters were set at, for runs within a few per cent of it. «As printed», each
  // line has its own: by it the room it leaves was reckoned.)
  const csW = new Map<number, number>(); for (const r of text) csW.set(r.cs ?? 100, (csW.get(r.cs ?? 100) ?? 0) + r.text.length);
  const cs = [...csW].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 100;
  const out: Run[] = [];
  runs.forEach((r0, i) => {
    let r = r0;
    if (!p2d.printed && !r.art && r.cs !== cs && Math.abs((r.cs ?? 100) - cs) <= 6) r = { ...r, cs: cs === 100 ? undefined : cs };
    // (A space between words takes its neighbours' look: the one before, else the one after.)
    if (!r.art && r.text && !r.text.trim() && r.note === undefined && !r.spacing) {
      const nb = [out[out.length - 1], runs[i + 1]].find((n) => n && !n.art && n.text.trim() && n.note === undefined);
      if (nb) r = { ...r, font: nb.font, size: nb.size, bold: nb.bold, italic: nb.italic, color: nb.color, rtl: nb.rtl, sup: nb.sup, raise: nb.raise, cs: nb.cs, link: r.link ?? nb.link, u: r.u === undefined ? undefined : nb.u, strike: r.strike && nb.strike, shd: r.shd === undefined ? undefined : nb.shd };
    }
    joinTo(out, r);
  });
  return out;
}

/** A sign kept as a picture stands on the line, and its font's own line went deeper than the text's: the space beside it is
 *  set that much lower, so the line below stands where it did. (Nothing shows, and the sign and the words stay as they are.
 *  The picture itself could go lower with as much blank under its ink, but only Word lowers a picture in a line: LibreOffice
 *  leaves it on the baseline, the sign then too high.) */
function deepen(runs: Run[]): Run[] {
  const out = [...runs];
  for (let i = 0; i < out.length; i++) {
    const low = out[i].art?.low; if (!low) continue;
    const next = out[i + 1], prev = out[i - 1];
    if (next && !next.art && next.note === undefined && !next.br && next.tab === undefined && /^ ./.test(next.text)) out.splice(i + 1, 1, { ...next, text: ' ', kText: undefined, low }, { ...next, text: next.text.slice(1), mark: undefined, ...(next.kText?.[0] === ' ' ? { kText: next.kText.slice(1) } : {}) });
    else if (prev && !prev.art && prev.note === undefined && / $/.test(prev.text)) { out.splice(i - 1, 1, { ...prev, text: prev.text.slice(0, -1), ...(prev.kText?.endsWith(' ') ? { kText: prev.kText.slice(0, -1) } : {}) }, { ...prev, text: ' ', kText: undefined, br: undefined, tab: undefined, low }); i++; }
  }
  return out;
}

/** A line whose words, set with the font's own space between them, are wider than the page sets the line (Word
 *  squeezes the spaces of a justified line a little; a word processor that does not wraps its last word, and
 *  every line after it moves down — a page runs onto the next): its spaces are narrowed by as much, as character
 *  spacing on the spaces, so the line fits as the page has it. Only lines whose glyph widths are known (the
 *  PDF's own fonts, which the document carries) are measured. */
function fitSpaces(runs: Run[], pieces: Piece[], fonts: Map<string, FontInfo>): Run[] {
  if (runs.some((r) => r.tab !== undefined || r.spacing || r.art || r.sup || r.cs)) return runs;
  const words = pieces.filter((p) => p.text.trim() && p.text !== '\u2009' && !p.conn);
  if (words.length < 2 || words.some((p) => !p.codes?.length)) { if ((globalThis as { krDebugLine?: string }).krDebugLine === 'fit') console.warn('P2D fit-skip', words.length, words.filter((p) => !p.codes?.length).map((p) => p.text).join('|')); return runs; }
  let adv = 0, lo = Infinity, hi = -Infinity;
  for (const p of words) { for (const c of p.codes!) if (c[5] > 0) adv += c[5] * c[4]; lo = Math.min(lo, p.l); hi = Math.max(hi, p.r); }
  const spaces = runs.reduce((n, r) => n + (r.text.match(/[ \u00A0\u2000]/g)?.length ?? 0), 0);
  if (!spaces) return runs;
  const sw = median(words.map((p) => { const fi = fonts.get(p.font); return (fi ? spaceEm(fi) : 0.25) * p.h; }));
  const over = adv + spaces * sw - (hi - lo);
  if ((globalThis as { krDebugLine?: string }).krDebugLine === 'fit') console.warn('P2D fit', (hi - lo).toFixed(1), adv.toFixed(1), spaces, sw.toFixed(2), over.toFixed(1));
  if (over <= 0.3) return runs;
  // (Never below half a space: a line that far over is not one whose spaces were squeezed.)
  const cut = Math.min(over / spaces + 0.1, sw * 0.5);
  const out: Run[] = [];
  for (const r of runs) {
    if (!/[ \u00A0\u2000]/.test(r.text)) { out.push(r); continue; }
    // (A smaller size for the space, not negative character spacing: LibreOffice gives no letter spacing to
    // Arabic text, the space between two Arabic words included.)
    r.text.split(/([ \u00A0\u2000])/).forEach((t, i) => { if (!t) return; out.push({ ...r, text: t, ...(!t.trim() ? { size: Math.max(1, Math.floor(r.size * (1 - cut / sw) * 2) / 2) } : {}), br: i === 0 ? r.br : undefined }); });
  }
  return out;
}

/** The width a line's words take of their own, as a word processor will set them: its glyphs' advances, each space as wide as its font's
 *  (for «As printed»: the room the line leaves in its column) — at its full size, whatever `fitSpaces` made of it: the document has it so
 *  (see plainRuns). `past`: only what stands beyond that place, reading on. */
function ownWidth(pieces: Piece[], fitted: Run[], fonts: Map<string, FontInfo>, past?: (x: number) => boolean, /** Its letters alone, without the spaces between its words. */ bareOf = false): number {
  const runs = plainRuns(fitted);
  let w = 0, letters = 0, scaled = 0; const bare = new Set<string>(), bars = new Map<string, number>();
  // (Letters their writer set nearer each other, or apart, all of them, are told so in the document: what the font puts nearer is only what is so beside it.)
  const told = runs.some((r) => !r.art && r.text.trim() && (r.spacing || (r.cs ?? 100) !== 100)) ? pieces.flatMap((p) => (p.codes?.length && placed(fonts.get(p.font)) ? stepsIn(p.codes) : [])) : [], even = told.length ? median(told) : 0;
  for (const p of pieces) {
    if (past && !past((p.l + p.r) / 2) && !p.codes?.length) continue;
    if (p.art) { w += p.pic?.w ?? p.r - p.l; continue; }
    if (!p.text.trim() || p.text === '\u2009') continue;
    if (!p.codes?.length) { const f = fonts.get(p.font); w += p.r - p.l - (bareOf ? (p.text.trim().match(/\s/g)?.length ?? 0) * (f ? spaceEm(f) : 0.25) * p.h : 0); bare.add(p.text); continue; }
    // (A piece parted from another, a link's words from the line's, still has the letters of the whole: those that stand in it.)
    const bar = fonts.get(p.font)?.bar;
    const its = p.codes.filter((u) => { const at = u[2] + u[5] * u[4] / 2; return at > p.l - 1 && at < p.r + 1 && (!past || past(at)); });
    for (const u of its) if (u[5] > 0 && u[1] !== '\u0640' && !(u[0] === bar && u[1] === '\uffff') && !/^\s+$/.test(u[1])) w += u[5] * u[4];
    for (const u of p.codes) if (u[1] === '\u0640' && u[5] > 0) bars.set(p.font, Math.min(u[5], bars.get(p.font) ?? 1));
    if (placed(fonts.get(p.font))) w += drawnIn(its, even);
  }
  for (const r of runs) if (!r.art && r.text) { letters += r.text.length; scaled += r.text.length * (r.cs ?? 100) / 100; }
  if (letters) w *= scaled / letters;
  for (const r of runs) {
    if (r.art || !r.text) continue; const fi = fonts.get(r.fk ?? ''), gaps = bare.has(r.text.trim()) ? 0 : r.text.trim().match(/[ \u00a0\u2000]/g)?.length ?? 0;
    w += ((bareOf ? 0 : gaps + (/^\s/.test(r.text) ? 1 : 0) + (/\S\s+$/.test(r.text) ? 1 : 0)) * (fi ? spaceEm(fi) : 0.25) + (r.text.match(/\u0640/g)?.length ?? 0) * (bars.get(r.fk ?? '') ?? 0.3)) * realSize(r) * (r.cs ?? 100) / 100 + (r.spacing ?? 0) * spacedIn(r.text);
  }
  return w;
}

/** Whether the font sets joined letters nearer each other by itself (see drawnIn): asked of its file once. */
const placed = (f: FontInfo | undefined): boolean => !!f?.raw && (f.places ??= placesLetters(f.raw));

/** How wide a line's first word is of its own: its letters before the first space, or a gap as wide as one; of CJK one character, and a hyphen ends it too. */
function firstWord(l: Line, fonts: Map<string, FontInfo>): { w: number; text: string; to: number } {
  const ps = l.pieces.filter((p) => p.art || (p.text.trim() && p.text !== '\u2009')).sort((a, b) => (l.rtl ? b.r - a.r : a.l - b.l)); let w = 0, text = '', to: number | undefined;
  const done = () => ({ w, text, to: to ?? 0 });
  for (const p of ps) {
    const from = l.rtl ? -p.r : p.l; if (to !== undefined && from - to > p.h * 0.12) return done();
    if (p.art || !p.codes?.length) {
      const t = p.text.trimStart(), cut = t.search(/\s/), part = cut < 0 ? 1 : cut / t.length; w += (p.r - p.l) * part; text += cut < 0 ? t : t.slice(0, cut); to = from + (p.r - p.l) * part;
      if (cut >= 0) return done(); continue;
    }
    const start = (u: NonNullable<Piece['codes']>[number]) => (l.rtl ? -u[2] - u[5] * u[4] : u[2]);
    const its: GlyphUse[] = [], near = () => { if (its.length > 1 && placed(fonts.get(p.font))) w += drawnIn(its); };
    for (const u of [...p.codes].sort((a, b) => start(a) - start(b))) {
      if (/^\s+$/.test(u[1])) { if (w) { near(); return done(); } continue; }
      if (!(u[5] > 0)) continue; if (to !== undefined && w && start(u) - to > u[4] * 0.15) { near(); return done(); }
      if (u[1] !== '\u0640' && !(u[1] === '\uffff' && u[0] === fonts.get(p.font)?.bar)) w += u[5] * u[4]; text += u[1]; to = start(u) + u[5] * u[4]; its.push(u);
      if (CJK.test(u[1]) || (/[-\u2010\u2013\u2014]$/.test(u[1]) && w > u[5] * u[4] * 1.01)) return done();
    }
    near();
  }
  return done();
}
/** Where a line's letters begin and end across the page: a mark over or under the last of them may start further out, and takes no room. */
function endsOf(pieces: Piece[]): [number, number] {
  let l = Infinity, r = -Infinity;
  for (const p of pieces) {
    let a = Infinity, b = -Infinity; for (const u of p.codes ?? []) if (u[5] > 0) { a = Math.min(a, u[2]); b = Math.max(b, u[2] + u[5] * u[4]); }
    l = Math.min(l, a < p.r && a > p.l && a - p.l < p.h * 0.4 ? a : p.l); r = Math.max(r, b > p.l && b < p.r && p.r - b < p.h * 0.4 ? b : p.r);
  }
  return [l, r];
}
/** How much wider a line will be in Word than its page has it, or narrower. (Letters its program set nearer each other pair by pair are so in Word too: see kernpairs.ts.) */
const widerBy = (l: Line, runs: Run[], fonts: Map<string, FontInfo>): number => { const ink = l.pieces.filter((p) => p.text.trim() || p.art); return Math.max(-4, Math.min(8, ownWidth(l.pieces, runs, fonts) + ink.reduce((t, p) => t + (p.codes ? pulledIn(p.codes) : 0), 0) - Math.max(...ink.map((p) => p.r)) + Math.min(...ink.map((p) => p.l)))); };

/** How much narrower than their own a line's joined letters stand, where it sets them nearer each other: by their own widths, not by those of
 *  the signs among them, which may be whole words to a letter. */
function nearOf(pieces: Piece[], fitted: Run[], fonts: Map<string, FontInfo>): number | undefined {
  const runs = plainRuns(fitted).filter((r) => r.spacing && JOINED.test(r.text)), faces = new Set(runs.map((r) => r.font)), by = runs.reduce((s, r) => s + r.spacing! * spacedIn(r.text), 0);
  const wide = runs.length ? ownWidth(pieces.filter((p) => !p.art && p.codes?.length && faces.has(fonts.get(p.font)?.family ?? '')), runs, fonts) - by : 0; return wide > 0 ? Math.max(0.8, Math.min(1, 1 + by / wide)) : undefined;
}

/** (edit: lay out a paragraph to edit — see editBreak; off for a designed page's boxes, which keep their lines.) */
function buildBlocks(lines: Line[], fonts: Map<string, FontInfo>, L: number, R: number, pitchOf: (size: number) => number, prevBaseStart: number | null, edit = p2d.edit, inColumn = false, /** For a page's notes: the numbers its text calls, and the marks that are none. */ calls?: Set<number>, signs: string[] = []): Block[] {
  const blocks: Block[] = [];
  let cur: { lines: Line[] } | null = null;
  let prevBase = prevBaseStart;
  let prevPitch = 0;
  const tolOf = (l: Line) => Math.max(l.size * 0.9, 3);
  const full = (l: Line) => l.l - L < tolOf(l) && R - l.r < tolOf(l);
  const amid = (l: Line) => { const a = l.l - L, b = R - l.r; return a > l.size * 1.2 && b > l.size * 1.2 && Math.abs(a - b) < Math.max(l.size * 1.5, (R - L) * 0.04); };
  // (A document to edit: a long line set in the middle has its sides alike to a few points, and none starts where the line beside it starts
  // and ends elsewhere. A list's item only chances to look like one.)
  // (And one nearly as wide as the measure is centred where the line beside it has the same middle, both their ends apart: a title of three lines.)
  const texts = new Map<Line, string>();
  const textOf = (l: Line) => { let t = texts.get(l); if (t === undefined) { t = joinLine(l.pieces.map((p) => ({ text: p.text, l: p.l, r: p.r, h: p.h, keep: p.keep }))).text; texts.set(l, t); } return t; };
  // (A list's number on a right-to-left line, its stop drawn before it: «.2».)
  const listed = (l: Line) => LIST_MARK.test(textOf(l)) || (l.rtl && /^\s*\.[0-9\u0660-\u0669\u06f0-\u06f9]{1,3}\s/.test(textOf(l)));
  const chance = new Set<Line>(), level = new Set<Line>();
  // (A page of short lines alone, as a program's text is, shows neither its middle nor its far side by one line of them.)
  const worded = edit && !inColumn && R - L < 240 ? lines.filter((l) => !l.grid && !l.spacer && l.pieces.some((p) => p.text.trim())) : [], brief = worded.length > 3;
  if (p2d.edit) lines.forEach((l, i) => {
    if (brief && amid(l) && [lines[i - 1], lines[i + 1]].some((x) => x && Math.abs(x.base - l.base) < l.size * 1.5 && Math.abs(x.size - l.size) < 0.6 && Math.abs(x.l + x.r - l.l - l.r) > l.size)) chance.add(l);
    const n = lines[i + 1]; if (n && !listed(l) && l.base - n.base > 0 && l.base - n.base < l.size * 2.2 && Math.abs(l.size - n.size) < 0.6 && [l, n].every((x) => x.l - L > 3 && R - x.r > 3) && Math.abs(l.l - n.l) > 3 && Math.abs(l.r - n.r) > 3 && Math.abs(l.l + l.r - n.l - n.r) < 1.6 && Math.abs(l.l - L - R + l.r) < 6) { level.add(l); level.add(n); }
    if (l.r - l.l > (R - L) * 0.6 && Math.abs(l.l - L - R + l.r) >= 4) chance.add(l);
    const o = lines[i + 1]; if (o && l.base - o.base > 0 && l.base - o.base < l.size * 2.2 && Math.abs(l.size - o.size) < 0.6 && l.rtl === o.rtl && Math.abs(l.rtl ? l.r - o.r : l.l - o.l) < 0.75 && Math.abs(l.rtl ? l.l - o.l : l.r - o.r) > 3) { chance.add(l); chance.add(o); }
    // (An item's first line, as wide as it is, with the next hung under its text.)
    const hung = o && l.rtl === o.rtl ? (l.rtl ? l.r - o.r : o.l - l.l) : 0; if (hung > 3 && hung < l.size * 3.5 && l.base - o.base > 0 && l.base - o.base < l.size * 2.2 && l.r - l.l > (R - L) * 0.6 && listed(l)) { chance.add(l); chance.add(o); }
  });
  // (And with it the lines beside it that begin where it does: an abstract set in on both sides, its last line short; an item's third line, as long as its second.)
  const alike = (a?: Line, b?: Line) => !!a && !!b && a.rtl === b.rtl && a.base - b.base > 0 && a.base - b.base < a.size * 2.2 && Math.abs(a.size - b.size) < 0.6 && Math.abs(a.rtl ? a.r - b.r : a.l - b.l) < 0.75;
  if (chance.size) { for (let i = lines.length - 2; i >= 0; i--) if (chance.has(lines[i + 1]) && alike(lines[i], lines[i + 1])) chance.add(lines[i]); for (let i = 1; i < lines.length; i++) if (chance.has(lines[i - 1]) && alike(lines[i - 1], lines[i])) chance.add(lines[i]); }
  const centered = (l: Line) => (amid(l) && !chance.has(l)) || level.has(l);
  const startGap = (l: Line) => (l.rtl ? R - l.r : l.l - L);
  const endGap = (l: Line) => (l.rtl ? l.l - L : R - l.r);
  const facesOf = (l: Line): Face[] => { const m = new Map<string, Face>(); for (const p of l.pieces) if (p.text.trim() || p.art) { const f: Face = [fonts.get(p.font)?.family ?? '', p.h, p.sup ? p.y - l.base : 0]; m.set(f.join('|'), f); } return [...m.values()]; };
  const hard = new Set<Line>(); // lines a line break inside their paragraph starts (see stopsShort)
  /** Every line of the paragraph but its last ends at the margin to a hair, as several of the page's do. (Its last too, though it starts
   *  far in: the paragraph is set flush to that side.) */
  const atEnd = (l: Line) => endGap(l) < 1.2;
  const filled = (ls: Line[]) => { const z = ls[ls.length - 1], body = ls.length > 1 ? ls.filter((_l, i) => i < ls.length - 1 && !hard.has(ls[i + 1])) : startGap(z) < (R - L) / 2 ? ls : []; return body.length > 0 && body.every(atEnd) && !(z !== body[0] && atEnd(z) && startGap(z) > Math.max(...body.map(startGap)) + z.size * 4) && lines.filter(atEnd).length > 2; };
  // «As printed»: where a line ends, reading on; where most of some lines end, to a hair; and where a paragraph's lines are stretched to.
  const printed = p2d.printed && edit, endAt = (l: Line) => (l.rtl ? -l.l : l.r);
  const usualEnd = (ls: Line[], least: number): number | null => { let best: [number, number] | null = null; for (const l of ls) { const near = ls.filter((o) => o.rtl === l.rtl && Math.abs(endAt(o) - endAt(l)) <= 1).map(endAt); if (near.length >= least && (!best || near.length > best[1])) best = [median(near), near.length]; } return best && best[0]; };
  const colEnds = printed ? [false, true].map((rtl) => usualEnd(lines.filter((l) => !l.grid && !l.row && !l.spacer && l.rtl === rtl), 3) ?? (rtl ? -L : R)) : [];
  const stretchedTo = (ls: Line[]): number | null => {
    const inner = ls.slice(0, -1); if (!inner.length || ls.every(centered)) return null;
    const most = (e: number | null, least: number) => e !== null && inner.filter((l) => endAt(l) > e - 1.5 && endAt(l) < e + 4).length >= Math.max(least, inner.length * 0.6);
    const col = colEnds[ls[0].rtl ? 1 : 0]; if (most(col, 1)) return col; const own = usualEnd(inner, 2); return most(own, 2) ? own : null;
  };
  const centredAll = (ls: Line[]) => ls.some(centered) && ls.every((l) => Math.abs((l.l + l.r - L - R) / 2) < 1.5), flushAll = (ls: Line[]) => ls.length > 2 && Math.max(...ls.map(endAt)) - Math.min(...ls.map(endAt)) < 1.5 && ls.slice(2).some((l) => Math.abs(startGap(l) - startGap(ls[1])) > 2);
  /** How many of these lines one paragraph sets where the page has them: up to one that stops short of where the others are stretched to —
   *  nothing stretches it, as nothing stretches a paragraph's last — or one that starts elsewhere than the lines before it. */
  const together = (ls: Line[]): number => {
    if (ls.every(centered) || centredAll(ls) || flushAll(ls)) return ls.length;
    const e = stretchedTo(ls); for (let i = 1; i < ls.length; i++) if ((e !== null && endAt(ls[i - 1]) < e - 2) || (i > 1 && Math.abs(startGap(ls[i]) - startGap(ls[1])) > 2)) return i;
    return ls.length;
  };
  /** Where the text after a list's mark starts on the page — its indent in the list —, read off the item's first line. */
  const leadOf = (first: Line): number | undefined => {
    const ps = first.pieces.filter((p) => (p.text.trim() && p.text !== '\u2009') || p.art).sort((a, b) => (first.rtl ? b.r - a.r : a.l - b.l));
    const p0 = ps[0]; const edgeOf = (x: number) => (first.rtl ? R - x : x - L);
    const solo = /^\s*(?:[\u2022\u25e6\u25aa\u25ab\u25a0\u25cf\u25cb\u2023\u2219\u00b7\u2043\u2013\u2014*\-\uf0b7\uf0a7\uf0d8o]|\(?(?:[0-9]{1,3}|[a-zA-Z]|[ivxIVX]{1,4}|[\u0621-\u064a]|[\u0660-\u0669]{1,3})[.)]|\([0-9a-zA-Z\u0621-\u064a]{1,3}\)|\.[0-9\u0660-\u0669\u06f0-\u06f9]{1,3}|[0-9]{1,3})\s*$/;
    // (A mark drawn in pieces — «4» and «.», «(» «2» «)» —: the words start after all of them.)
    let n = 1, mark = p0?.text.trim() ?? '';
    while (n < 5 && ps[n] && !ps[n].art && /^[().\-\u20130-9\u0660-\u0669\u06f0-\u06f9]{1,3}$/.test(ps[n].text.trim()) && (first.rtl ? ps[n - 1].l - ps[n].r : ps[n].l - ps[n - 1].r) < first.size * 0.12) mark += ps[n++].text.trim();
    if (n > 1 && !solo.test(mark.replace(/^\)(.+)\($/, '($1)'))) n = 1;
    if (p0 && ps[n] && ((p0.art && p0.r - p0.l < first.size * 0.9) || n > 1 || solo.test(p0.text))) return edgeOf(first.rtl ? ps[n].r : ps[n].l);
    else if (p0 && !p0.art) {
      const m = /^\s*([\u2022\u25e6\u25aa\u25ab\u25a0\u25cf\u25cb\u2023\u2219\u00b7\u2043\u2013\u2014*\-\uf0b7\uf0a7\uf0d8]|\(?(?:[0-9]{1,3}|[a-zA-Z]|[ivxIVX]{1,4}|[\u0621-\u064a]|[\u0660-\u0669]{1,3})[.)]|\([0-9a-zA-Z\u0621-\u064a]{1,3}\)|\.[0-9\u0660-\u0669\u06f0-\u06f9]{1,3}|[0-9]{1,3})\s+\S/u.exec(p0.text);
      if (m) {
        const ns = m[1].replace(/\s/g, '').length; const gl = (p0.codes ?? []).filter((u) => u[1] && u[1].trim()).sort((a, b) => (first.rtl ? b[2] - a[2] : a[2] - b[2]));
        if (gl.length > ns) return edgeOf(first.rtl ? gl[ns][2] + gl[ns][5] * gl[ns][4] : gl[ns][2]);
        else { const k = m[0].length - 1; const f = k / Math.max(1, p0.text.length); return edgeOf(first.rtl ? p0.r - (p0.r - p0.l) * f : p0.l + (p0.r - p0.l) * f); }
      }
    }
    return undefined;
  };
  let part = false;
  const closePara = () => {
    if (!cur || !cur.lines.length) { cur = null; return; }
    if (printed) {
      const all = cur.lines, n = together(all); if (n < all.length) { cur = { lines: all.slice(0, n) }; closePara(); part = true; cur = { lines: all.slice(n) }; closePara(); part = false; return; }
    }
    const ls = cur.lines; const first = ls[0];
    const rtl = ls.filter((l) => l.rtl).length >= ls.length / 2;
    const size = median(ls.map((l) => l.size));
    let pitch = ls.length < 2 ? pitchOf(size) : printed ? (first.base - ls[ls.length - 1].base) / (ls.length - 1) : median(ls.slice(1).map((l, i) => ls[i].base - l.base));
    // A lone Latin line in a tall slot: Word puts the baseline 4/5 down an exact line, LibreOffice at the font's
    // ascent; a slot just over the type size makes both agree. The space above it carries the rest.
    if (ls.length === 1 && !first.rtl && pitch > size * 1.2) pitch = size * 1.15;
    // (A document to edit: are lines justified that end near the margin? Most end at one place, to a hair; of ragged ones only a few chance to.)
    const even = (xs: Line[]) => !edit || xs.length < 2 || xs.some((l) => xs.filter((o) => Math.abs(endAt(o) - endAt(l)) <= 1.2).length >= Math.max(2, xs.length * 0.6));
    let align: Para['align'];
    if (ls.every(centered)) align = 'center';
    // (Every line ends at the end, the last one too, though it starts far in: set flush there.)
    else if (edit && ls.length > 1 && ls.every((l) => endGap(l) < tolOf(l)) && startGap(ls[ls.length - 1]) > ls[0].size * 3) align = 'end';
    // (Two lines are not justified: the first already fills the measure, and a stretch — Word's letters being a
    // hair wider or narrower — would only shift words over a title's drawn shadow.)
    else if (ls.length > 2 && ls.slice(0, -1).every((l, i) => (i === 0 ? endGap(l) < tolOf(l) : full(l))) && even(ls.slice(0, -1))) align = 'both';
    // (An indented block — a list item whose lines all start inside the margin — fills its own width.)
    else if (ls.length > 2 && (() => { const rest = ls.slice(1, -1); const lo = Math.min(...ls.map((l) => l.l)), hi = Math.max(...rest.map((l) => l.r)); return endGap(first) < tolOf(first) && rest.every((l) => l.l - lo < tolOf(l) && hi - l.r < tolOf(l)); })() && even(ls.slice(0, -1))) align = 'both';
    // (Or a paragraph's first line, set in: as wide as the measure lets it be, it is not one flush to the far side.)
    else if (ls.length === 1 && (full(first) || (edit && endGap(first) < tolOf(first) && startGap(first) < (R - L) * 0.15))) align = 'both';
    // (A block set in on both sides, its lines all of one width, the last starting where they start and running short:
    // an abstract or a quotation set narrower and justified — not centred.)
    else if (ls.length >= 2 && (() => { const body = ls.slice(0, -1), z = ls[ls.length - 1]; return body.every((l) => amid(l) && Math.abs(l.l - first.l) < tolOf(l) * 0.5 && Math.abs(l.r - first.r) < tolOf(l) * 0.5) && Math.abs(z.l - first.l) < tolOf(z) * 0.5 && z.r < first.r - tolOf(z); })() && even(ls.slice(0, -1))) align = 'both';
    // (A paragraph the file itself names: a ragged line ends at the margin to a hair only by chance, so one whose lines all
    // do but its last is justified, however few they are.)
    else if (edit && first.pieces[0]?.tag && filled(ls)) align = 'both';
    else if (ls.every((l) => startGap(l) < tolOf(l) * 1.5) || ls.some((l) => startGap(l) < tolOf(l))) align = 'start';
    // (For a document to edit: lines set in from the start and well short of the end — a list's item, a note —
    // start where they start, set in; they are not set flush to the far side.)
    else if (p2d.edit && ls.every((l) => startGap(l) < endGap(l))) align = 'start';
    // (Nor lines that all start at one place and end at several, however far in: a quotation's two or three ragged lines. Of
    // three or more the first may be set in.)
    else if (ls.length > 1 && (() => { const rest = ls.length > 2 ? ls.slice(1) : ls, wide = (f: (l: Line) => number, x: Line[]) => Math.max(...x.map(f)) - Math.min(...x.map(f)) > tolOf(first) * 0.5; return !wide(startGap, rest) && wide(endGap, ls); })()) align = 'start';
    // (Nor a list item, however far in its mark stands: a bullet beside a picture is set in, not flush to the far side.)
    // (A right-to-left one where its next lines hang under its text; others there are typed left to right, flush to the left.)
    else if (p2d.edit && markerAt(first) && (!first.rtl || ls.slice(1).every((l) => Math.abs(startGap(l) - (leadOf(first) ?? -99)) < 1.5))) align = 'start';
    // (Nor one of such a page's lines, unless half of them end there; nor one that ends as no other does, where others start as it does and end elsewhere: a letter's closing words.)
    else if (edit && ls.length === 1 && (brief ? worded.filter((o) => endGap(o) < 1.2).length < worded.length / 2 : endGap(first) > tolOf(first) && (() => { const near = lines.filter((o) => o !== first && !o.grid && !o.spacer && o.rtl === first.rtl), at = (o: Line) => Math.abs(startGap(o) - startGap(first)) < 1, to = (o: Line) => Math.abs(endGap(o) - endGap(first)) < 1.2; return near.some((o) => at(o) && !to(o)) && !near.some((o) => to(o) && !at(o)); })())) align = 'start';
    else align = 'end';
    const to = printed ? stretchedTo(ls) : null;
    if (printed && ls.length > 1) align = ls.every(centered) || centredAll(ls) ? 'center' : flushAll(ls) ? 'end' : to !== null ? 'both' : align === 'both' ? 'start' : align;
    let indStart = 0, indEnd = 0, firstLine = 0;
    if (printed && align !== 'center') {
      // (Each line where the page has it: no indent rounded away.)
      const near = (v: number) => (Math.abs(v) < 0.75 ? 0 : v), e = align === 'end' ? median(ls.map(endGap)) : to !== null ? (first.rtl ? -to - L : R - to) : 0;
      indEnd = near(e); if (align !== 'end') { indStart = near(median((ls.length > 1 ? ls.slice(1) : ls).map(startGap))); firstLine = near(startGap(first) - indStart); }
    } else if (align !== 'center') {
      const rest = ls.length > 1 ? ls.slice(1) : ls;
      indStart = align === 'end' ? 0 : Math.max(0, Math.min(...rest.map(startGap)));
      if (indStart < tolOf(first) * 0.5) indStart = 0;
      firstLine = align === 'end' ? 0 : startGap(first) - indStart;
      if (Math.abs(firstLine) < tolOf(first) * 0.5) firstLine = 0;
      if (align === 'end') indEnd = Math.max(0, Math.min(...ls.map(endGap)));
      else if (align === 'both') indEnd = Math.max(0, Math.min(...ls.slice(0, -1).map(endGap).concat(ls.length === 1 ? [endGap(first)] : [])));
      if (indEnd < tolOf(first) * 0.5) indEnd = 0;
    }
    const runs: Run[] = [];
    const lineRuns = ls.map((l) => runsOf(l.pieces, fonts, l.rtl));
    // (Word draws a tab the writer typed as a space right before the words after it, the room of the tab empty: on a line of
    // its own, which nothing stretches, it is that tab again.)
    const tabbed = edit && ls.length === 1 && lineRuns[0].some((r) => r.typed !== undefined);
    if (tabbed) lineRuns[0] = lineRuns[0].flatMap((r, i, all) => (r.typed !== undefined && all[i + 1] && !all[i + 1].art ? [] : [all[i - 1]?.typed !== undefined && !r.art ? { ...r, tab: all[i - 1].typed, tabEnd: all[i - 1].typed } : r]));
    // (For a document to edit, the lines of a paragraph run on — Word breaks them — save where the page sets text
    // at tab stops, which only holds as lines.)
    // (The tab after a note's own mark, or an item's, is none of those: its lines hang under its text.)
    const flow = edit && !lineRuns.some((rs, i) => rs.some((r, j) => r.tab !== undefined && (i > 0 || !(first.tag ? first.tag.note : calls || markerAt(first)) || rs.slice(0, j).map((x) => x.text).join('').trim().length > 4)));
    let lastAt = 0;
    lineRuns.forEach((rs, i) => {
      lastAt = runs.length;
      // Every line ends where the page ends it (a line break inside the paragraph; justified lines
      // still stretch), so small differences in font widths cannot reflow the page.
      if (i > 0 && runs.length && rs.length) rs[0] = flow && !hard.has(ls[i]) ? { ...rs[0], lj: true } : { ...rs[0], br: true };
      if (i > 0 && ls[i - 1].dash && rs[0]?.lj && runs.length) runs[runs.length - 1] = { ...runs[runs.length - 1], text: `${runs[runs.length - 1].text.trimEnd()} ` };
      if (edit && !printed && rs.length) rs[0] = { ...rs[0], ln: { own: 0, word: firstWord(ls[i], fonts).w } };
      runs.push(...rs);
    });
    const before = prevBase === null ? 0 : Math.max(0, prevBase - first.base - (1 - BASE) * (prevPitch || pitch) - BASE * pitch);
    // Justified Arabic is stretched with tatweel glyphs that overlap in the PDF; the text keeps none of
    // them and Word stretches the lines itself (kashida justification), to the same width.
    // Only where the page stretched its lines with tatweel (Word-style); a page justified by widening spaces keeps that.
    // (A few tatweels in a page justified by its spaces — a legacy book's occasional stretch — are not that:
    // Word's kashida justification would stretch every line with them.)
    const allText = runs.map((r) => r.text).join('');
    const stretches = (allText.match(/\u0640+/g) ?? []).length, words = allText.split(/\s+/).filter(Boolean).length;
    const kashida = align === 'both' && rtl && stretches > 0 && stretches >= Math.max(1, words * 0.12);
    // In a file Word made, only a full line of a justified paragraph is stretched, and only by a kashida kind of
    // justification: every other tatweel was typed, and stays.
    const office = edit && rtl && !!first.pieces[0]?.tag, fills = (l: Line) => endGap(l) < indEnd + (office ? 1.2 : tolOf(l));
    const stretch = edit && align === 'both' ? ls.filter(fills).map((l) => {
      const by = new Map<string, number>(); for (const p of l.pieces) if (p.codes?.length) by.set(p.font, (by.get(p.font) ?? 0) + p.codes.length);
      const f = fonts.get([...by].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''); return f ? stretchOf(l.pieces.flatMap((p) => p.codes ?? []), spaceEm(f)) : null;
    }).filter((x) => !!x) : [];
    const typed = office && (align !== 'both' || justifyOf(stretch) === 'both'), upTo = office && !fills(ls[ls.length - 1]) ? lastAt : undefined;
    if (typed) { /* as written */ }
    else if (!kashida && align === 'both' && rtl) unstretch(runs, upTo);
    // (A line or two that fill the measure tell no justified paragraph, but are stretched all the same.)
    else if (!kashida && rtl && edit && ls.length < 3 && ls.some(fills)) unstretch(runs);
    // Elsewhere a stretch drawn as overlapping tatweels would come out wider than the page drew it: it goes
    // (a single tatweel — "بـ(" — is writing, not stretching, and stays).
    else if (!kashida && rtl) for (const r of runs) r.text = r.text.replace(/([\u0620-\u064a][\u064b-\u0652]*)\u0640{2,}/g, '$1');
    // (A document to edit keeps none: its lines break where Word breaks them, a stretch would stand inside a word of any
    // line, and a word written with one is not found by the search.)
    if (kashida && !typed) { if (!edit) for (const r of runs) if (r.text.includes('\u0640')) r.kText = r.text; unstretch(runs, upTo); }
    // A wide gap before a run that fills the rest of the line is a stretched word space, not a tab: a tab there
    // would leave the run no room and push it onto a line of its own.
    // (Not after a gap of several ems on a line of its own: no justified line stretches a space that far — a slide's title
    // with a note set far over at its right.)
    const farGap = ls.length === 1 && (() => { const ps = ls[0].pieces.filter((p) => p.text.trim()).sort((a, b) => a.l - b.l); let e = ps[0]?.r ?? 0, g = 0; for (const p of ps.slice(1)) { g = Math.max(g, p.l - e); e = Math.max(e, p.r); } return g > ls[0].size * 4; })();
    if (!farGap && !tabbed) for (const r of runs) if (r.tab !== undefined) {
      const pos = rtl ? R + 3 - r.tab : r.tab - (L - 3);
      if (pos + r.text.length * r.size * 0.45 > R - L + 6) { r.tab = undefined; r.text = ` ${r.text}`; }
    }
    const tabX = runs.filter((r) => r.tab !== undefined).map((r) => r.tab!);
    let tabs: Para['tabs'];
    if (tabX.length) {
      // Tab stops are measured from the text's edge (the margin, 3pt outside L/R).
      // A piece set at the very end of the line stops a little short of it, so a slightly wider font cannot push it over.
      const room = R - L + 6;
      const at = (x: number) => (rtl ? R + 3 - x : x - (L - 3));
      const half = (v: number) => Math.round(v * 2) / 2;
      // The lines' tabbed stretches gathered into columns (stretches that overlap across the lines), one stop each:
      // where a column's stretches line up — their starts, their ends (numbers set flush right), their middles.
      // (A stop per stretch, the lines of a paragraph sharing them, sent a short stretch of one line to a stop meant
      // for another's.)
      const segs = runs.filter((r) => r.tab !== undefined).map((r) => { const a = at(r.tab!), b = at(r.tabEnd ?? r.tab!); return { a: Math.min(a, b), b: Math.max(a, b), r }; }).sort((x, y) => x.a - y.a);
      const cols: (typeof segs)[] = [];
      for (const g of segs) { const c = cols[cols.length - 1]; if (c && g.a < Math.max(...c.map((x) => x.b)) + 1) c.push(g); else cols.push([g]); }
      tabs = cols.map((c) => {
        const w = Math.max(...c.map((g) => g.r.text.length * g.r.size * 0.5));
        const spread = (f: (g: (typeof segs)[number]) => number) => Math.max(...c.map(f)) - Math.min(...c.map(f));
        const left = spread((g) => g.a), right = spread((g) => g.b), mid = spread((g) => (g.a + g.b) / 2);
        if (!rtl && c.length > 1 && right + 1 < left && right <= mid) return { pos: half(Math.min(room - 3, Math.max(...c.map((g) => g.b)))), type: 'right' as const };
        if (!rtl && c.length > 1 && mid + 1 < left && mid < right) return { pos: half((Math.min(...c.map((g) => g.a)) + Math.max(...c.map((g) => g.b))) / 2), type: 'center' as const };
        // (A document to edit: where the words stand, however long — they run on over lines —; those at the end of the measure, set to it.)
        if (edit && !rtl && c.length === 1 && c[0].a > room * 0.4 && Math.abs(c[0].b - (room - 3)) < 1.5) return { pos: room - 3, type: 'right' as const };
        return { pos: half(Math.max(0, Math.min(Math.min(...c.map((g) => g.a)), tabbed || (edit && w > room * 0.4) ? Infinity : room - w * 1.25 - 3))), type: 'left' as const };
      }).filter((tb, i, all) => !all.slice(0, i).some((o) => o.pos === tb.pos)).sort((x, y) => x.pos - y.pos);
      // Positioned text: set flush from the start, no stretching (a justified line would spread the text after the last tab).
      if (align === 'center' || ls.length === 1) { indStart = 0; indEnd = 0; firstLine = Math.max(0, startGap(first)); }
      align = 'start';
    }
    const lead = edit ? leadOf(first) : undefined;
    // (What its lines take of their own: as the text is now, without the tatweels the page drew.)
    const past = lead !== undefined ? (first.rtl ? (x: number) => x < R - lead! + 0.5 : (x: number) => x > L + lead! - 0.5) : calls && ((mark) => (mark.text.length > 5 ? undefined : (x: number) => (first.rtl ? -x : x) > mark.to))(firstWord(first, fonts));
    lineRuns.forEach((rs, i) => { const ln = rs[0]?.ln; if (!ln) return; ln.own = ownWidth(ls[i].pieces, rs, fonts, undefined, true); if (!i && past) ln.after = ownWidth(first.pieces, rs, fonts, past, true); });
    const ends = printed ? ls.map((l, i): LineEnd => {
      const ink = l.pieces.filter((p) => (p.text.trim() && p.text !== '\u2009') || p.art), at = !i && lead !== undefined ? (first.rtl ? R - lead : L + lead) : undefined;
      return { base: l.base, l: Math.min(...ink.map((p) => p.l)), r: Math.max(...ink.map((p) => p.r)), own: ownWidth(l.pieces, lineRuns[i], fonts), near: nearOf(l.pieces, lineRuns[i], fonts), ...(at !== undefined ? { after: ownWidth(l.pieces, lineRuns[i], fonts, first.rtl ? (x) => x < at + 0.5 : (x) => x > at - 0.5) } : {}) };
    }) : undefined;
    blocks.push({ kind: 'p', ...(ends ? { ends, ...(part ? { part } : {}) } : {}), ...(first.tag ? { tag: first.tag.note && !first.tag.lbl && first.pieces.some((p) => p.tag?.lbl) ? { ...first.tag, lbl: true } : first.tag } : {}), ...(edit ? { laid: ls.map((l, i) => { const ink = l.pieces.filter((p) => p.text.trim() || p.art), on = ls[i + 1], [from, to] = endsOf(ink); return { base: l.base, l: from, r: to - hung(l), faces: facesOf(l), ...(on && !hard.has(on) ? { need: spaceIn(l) + firstWordW(on) } : {}), ...(!first.tag && !l.rtl && (align === 'start' || align === 'end') && !tabs ? { more: widerBy(l, lineRuns[i], fonts) } : {}) }; }) } : {}), runs, align, kashida, ...(stretch.length ? { stretch } : {}), rtl, indStart, indEnd, firstLine, before, pitch, size, tabs, base0: first.base, base1: ls[ls.length - 1].base, lead });
    prevBase = ls[ls.length - 1].base; prevPitch = pitch;
    cur = null;
  };
  // A half-line has exactly its cell's width: when its letters and word spaces (at a common space's width)
  // would not fit there — the page set its spaces narrower — it is set that much narrower, or it would
  // break onto two lines.
  const fitHalf = (ps: Piece[], runs: Run[], size: number) => {
    const iv = ps.filter((p) => p.text.trim() && p.text !== '\u2009').map((p) => [p.l, p.r]).sort((a, b) => a[0] - b[0]);
    if (!iv.length) return runs;
    let ink = 0, a = iv[0][0], b = iv[0][1];
    for (const [l, r] of iv.slice(1)) { if (l > b) { ink += b - a; a = l; b = r; } else b = Math.max(b, r); }
    ink += b - a;
    const span = Math.max(...iv.map((x) => x[1])) - iv[0][0];
    const spaces = runs.reduce((n, r) => n + (r.text.trim().match(/\s+/g)?.length ?? 0), 0);
    // (What Word will lay out is the glyphs' own advances, not the ink: a kashida drawn as tatweels set over
    // one another takes all their advances in Word, and the half-line broke in two.)
    const adv = ps.reduce((t, p) => t + (p.codes ?? []).reduce((a, u) => a + (u[5] > 0 && !/^\s+$/.test(u[1]) ? u[5] * u[4] : 0), 0), 0);
    const need = Math.max(ink, adv) + spaces * size * 0.3;
    if (need <= span * 0.99) return runs;
    const k = Math.max(0.8, (span * 0.99) / need);
    return runs.map((r) => ({ ...r, cs: Math.round((r.cs ?? 100) * k) }));
  };
  let verse: Verse | null = null;
  const closeVerse = () => { if (verse) blocks.push(verse); verse = null; };
  // (A paragraph the file's tags name is prose however its line is spaced, unless each of its lines splits as a verse does,
  // in two: a line that several tabs part is a row of short items.)
  const columns = (l: Line) => !!l.tag && runsOf(l.pieces, fonts, l.rtl).filter((r) => r.typed !== undefined).length > 1;
  const inEl = new Map<string, Line[]>(); for (const l of lines) if (l.tag) (inEl.get(l.tag.el) ?? inEl.set(l.tag.el, []).get(l.tag.el)!).push(l);
  const splits = lines.map((l) => (l.row || (l.tag && inEl.get(l.tag.el)!.some((o) => o.row || !splitVerse(o, L, R))) || columns(l) ? null : splitVerse(l, L, R)) as ReturnType<typeof splitVerse> & { weak?: number; numbered?: boolean } | null);
  const gapAt = (h: (typeof splits)[number]) => (h ? h.weak ?? (Math.max(...h[1].map((p) => p.r)) + Math.min(...h[0].map((p) => p.l))) / 2 : NaN);
  lines.forEach((l, i) => {
    const h = splits[i]; if (!h || h.weak === undefined) return;
    const near = [splits[i - 1], splits[i + 1]].some((o) => o && Math.abs(gapAt(o) - h.weak!) < l.size * 1.5);
    // (A lone verse shows itself by its halves: each stretched with tatweel to fill its half of the line.)
    const stretched = (ps: Piece[]) => ps.some((p) => /\u0640/.test(p.text));
    // (Or by its number set before it, with one half stretched: a lone verse quoted in a commentary, «-٦٥ سَلِي…».)
    if (!near && !(stretched(h[0]) && stretched(h[1])) && !(h.numbered && (stretched(h[0]) || stretched(h[1])))) splits[i] = null;
  });
  // (A left-to-right line split in two halves of running text — several words each — with no split line beside it is
  // not a table of one row: a line pair of two columns of prose was set as one, cutting the columns. A table's lone
  // row of a few words, between rows its wrapped cells keep apart, stays a row.)
  const prose = (ps: Piece[]) => ps.map((p) => p.text).join(' ').trim().split(/\s+/).length >= 4;
  const lone = lines.map((l, i) => { const h = splits[i]; return !l.rtl && !!h && !splits[i - 1] && !splits[i + 1] && prose(h[0]) && prose(h[1]); });
  lone.forEach((x, i) => { if (x) splits[i] = null; });
  // The pitch a paragraph's lines are set at, for each size: the tighter of the steps between lines here (a
  // quarter of them are at most this). The page's median step, on a page of many short paragraphs, is the wider
  // step between paragraphs.
  const tight = new Map<number, number>();
  {
    const steps = new Map<number, number[]>();
    const plain = lines.filter((l) => !l.grid && !l.spacer);
    plain.forEach((l, i) => { const n = plain[i + 1]; if (n && Math.abs(n.size - l.size) < l.size * 0.1) { const d = l.base - n.base; if (d > l.size * 0.9 && d < l.size * 2.6) { const k = Math.round(l.size); steps.set(k, [...(steps.get(k) ?? []), d]); } } });
    for (const [k, d] of steps) if (d.length >= 3) tight.set(k, [...d].sort((a, b) => a - b)[Math.floor(d.length / 4)]);
  }
  // Where the lines after a paragraph's first start, for each size (for a page's notes, set in from the text's
  // edge, that is not the edge).
  const conts = new Map<number, number[]>();
  const contsDir = new Map<string, number[]>(); // (the same, apart for each direction: see editBreak)
  const numberedAt = (l: Line) => /^\s*[(（[]?[0-9\u0660-\u0669\u06F0-\u06F9]+\s?[)）\].\-–]/.test(textOf(l));
  // For a document to edit: where one paragraph ends and the next starts, read off the page as a reader would —
  // whatever the text's alignment (ragged right, ragged left, centred, justified).
  const markerAt = (l: Line) => listed(l) || (() => { const ps = [...l.pieces].filter((p) => p.text.trim() || p.art).sort((a, b) => (l.rtl ? b.r - a.r : a.l - b.l)); return !!ps[0]?.art && ps[0].r - ps[0].l < l.size * 0.9; })();
  const firstWordW = (l: Line) => {
    const ps = l.pieces.filter((p) => p.text !== ' ' && p.text.trim()).sort((a, b) => (l.rtl ? b.r - a.r : a.l - b.l));
    if (!ps.length) return 0;
    // (Glyphs set without spaces between words: CJK breaks anywhere, a character is the word.)
    if (/^[　-鿿豈-﫿＀-￯]/.test(ps[0].text.trim())) return ps[0].h;
    let w = 0;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i]; const t = p.text.replace(/^\s+/, ''); const cut = t.search(/\s/);
      if (cut >= 0) { w += (p.r - p.l) * (cut / Math.max(1, t.length)); break; }
      w += p.r - p.l;
      const n = ps[i + 1]; if (!n || (l.rtl ? p.l - n.r : n.l - p.r) > p.h * 0.12) break;
    }
    return w;
  };
  /** The space between a line's words: of the gaps there are, the one in the middle. */
  const spaceIn = (l: Line) => { const ps = l.pieces.filter((p) => p.text.trim() && p.text !== '\u2009').sort((a, b) => a.l - b.l), g = ps.slice(1).map((p, i) => p.l - ps[i].r).filter((v) => v > l.size * 0.12 && v < l.size); return g.length ? median(g) : l.size * 0.25; };
  const boldLine = (l: Line) => { const ps = l.pieces.filter((p) => p.text.trim()); return ps.length > 0 && ps.every((p) => p.bold || /bold|black|heavy|semibold|demi/i.test(fonts.get(p.font)?.family ?? '') || !!fonts.get(p.font)?.bold); };
  /** A line that had room for the next line's first word ended there on purpose. (The measure: the text's, or the
   *  paragraph's own where its lines stop short of it all alike — an indented block, a narrower column.) */
  const stopsShort = (ls: Line[], line: Line): boolean => {
    const last = ls[ls.length - 1], all = [...ls, line];
    const own = last.rtl ? Math.min(...all.map((l) => l.l)) : Math.max(...all.map((l) => l.r));
    // (Only a measure of some length: short lines one under another — an address, a list of names — are short on
    // purpose, whatever the longest of them.)
    const ownOk = (last.rtl ? R - own : own - L) >= (R - L) * 0.6;
    const room = centered(last) ? Math.max(...all.map((l) => l.r - l.l)) - (last.r - last.l) : ownOk ? Math.min(endGap(last), last.rtl ? last.l - own : own - last.r) : endGap(last);
    return room > firstWordW(line) + last.size * 0.6 + tolOf(last) * 0.5;
  };
  // (A page's notes: the number a line begins with, and the last one a note began with.)
  const numberAt = (l: Line) => { const m = /^\s*[(（[]?([0-9٠-٩۰-۹]{1,3})(?![0-9٠-٩۰-۹])/.exec(textOf(l)); return m ? toInt(m[1]) : null; };
  let noteOn: number | null = null, signOn = 0;
  // (Entries that begin at the edge and hang under it from their second line on, a bibliography's: three or more of them, set in as deep, most
  // with their first line at no sentence's end. A paragraph's last line over another's first, set in, ends a sentence, and what follows is not set in.)
  const outHung = new Set<Line>(); if (edit) {
    const deep = new Map<number, number[]>(), goesOn = (i: number) => !END_PUNCT.test(textOf(lines[i]).trimEnd()) || (!!lines[i + 2] && Math.abs(startGap(lines[i + 2]) - startGap(lines[i + 1])) < 1);
    lines.forEach((a, i) => {
      const b = lines[i + 1], by = b && a.base - b.base; if (!b || a.grid || b.grid || a.spacer || b.spacer || a.rtl !== b.rtl || Math.abs(a.size - b.size) > 0.6 || by <= 0 || by > a.size * 1.9 || endGap(a) > a.size * 6) return;
      const d = startGap(b) - startGap(a); if (d > a.size && d < a.size * 5) { const k = Math.round(startGap(b) / 2); (deep.get(k) ?? deep.set(k, []).get(k)!).push(i); }
    });
    for (const is of deep.values()) if (is.length > 2 && is.filter(goesOn).length * 2 > is.length) for (const i of is) outHung.add(lines[i]);
  }
  const signAt = (l: Line) => (signOn < signs.length ? markAt(l.pieces.filter((p) => p.text.trim()).sort((a, b) => (l.rtl ? b.r - a.r : a.l - b.l)).slice(0, 3).map((p) => p.text), signs, signOn) : -1);
  // (The line a note's own mark begins: its next ones hang under its text.)
  let signed: Line | null = null;
  const editBreak = (ls: Line[], line: Line): boolean => {
    const why = (k: number) => { if ((globalThis as { krDebugP2D?: boolean }).krDebugP2D) console.warn('P2D break', k, textOf(line).slice(0, 30)); return true; };
    const last = ls[ls.length - 1];
    const gap = last.base - line.base;
    // (The lines' own step, or the page's tightest for that size.)
    const inner = ls.length > 1 ? median(ls.slice(1).map((l, i) => ls[i].base - l.base)) : tight.get(Math.round(last.size)) ?? pitchOf(last.size);
    if (Math.abs(line.size - last.size) > last.size * 0.12) return why(1);
    if (gap > inner * 1.3 || gap < last.size * 0.5) return why(2);
    if (line.rtl !== last.rtl) return why(3);
    if (markerAt(line)) return why(4);
    // (The next note, however full the line before it: the number after the last one's, and one the page's text calls.)
    if (signAt(line) >= 0) return why(17);
    if (calls?.size) { const n = numberAt(line); if (n !== null && calls.has(n) && n === (noteOn === null ? Math.min(...calls) : noteOn + 1)) return why(17); }
    // (Code — a monospaced line — keeps its lines.)
    if ([line, last].some((l) => l.pieces.some((p) => p.text.trim() && /mono|courier|consol|typewriter|menlo|code/i.test(fonts.get(p.font)?.family ?? '')))) return why(5);
    if (boldLine(line) !== boldLine(last) && ls.length === 1) return why(6);
    // (After a sentence's end, a line that starts with a number or a note's mark and then a capital — the next note,
    // the next numbered entry — starts anew.)
    if (END_PUNCT.test(textOf(last).trimEnd()) && /^\s*(?:[0-9]{1,3}|[*\u2020\u2021\u00a7])\s*\p{Lu}/u.test(textOf(line))) return why(7);
    // A word broken at the line's end goes on in the next line.
    const lastText = textOf(last).trimEnd();
    // (A line that leads by a row of dots to a number at its end — a contents entry, a form's fee — is a paragraph of its
    // own: the next entry starts anew however full the line.)
    if (DOTS.test(lastText)) return why(16);
    if (/\p{L}[-\u00ad\u2010]$/u.test(lastText) && /^\s*\p{L}/u.test(textOf(line))) return false;
    if (stopsShort(ls, line)) return why(8);
    // (Lines set flush to the end edge and short — an address over a letter's right side: the room is at their start. A
    // line that had room there for the next one's first word ended on purpose.)
    if (!centered(last) && endGap(last) < tolOf(last) && endGap(line) < tolOf(line) && startGap(last) > (R - L) * 0.3 && startGap(last) > firstWordW(line) + last.size * 0.6 + tolOf(last) * 0.5) return why(14);
    // (Nor does a paragraph's first line start beyond the middle of its measure: a letter's date at one side, the name it is written to at the other.)
    if (edit && ls.length === 1 && endGap(last) < tolOf(last) && startGap(last) > (R - L) * 0.5 && startGap(line) < tolOf(line) * 1.5) return why(14);
    // Centred lines go on together; a centred line after one that is not (or the reverse) starts anew.
    // (Save a block set in on both sides — a quotation — whose next line starts where it starts and runs short: its first
    // line only looks centred.)
    // (Or a block of several such lines, all with the same two edges — an abstract set narrower, justified: its last
    // line starts at their start and runs short.)
    const sameEdges = ls.every((l) => Math.abs(l.l - last.l) < tolOf(l) * 0.5 && Math.abs(l.r - last.r) < tolOf(l) * 0.5);
    const quoteGoesOn = amid(last) && !centered(line) && sameEdges && Math.abs(line.l - last.l) < tolOf(line) * 0.5 && line.r < last.r - tolOf(line) && (line.l - L) > line.size * 1.2;
    if (centered(line) !== centered(last) && !quoteGoesOn) return why(9);
    // (A centred caption's label starts the next caption: «Figure 1: …» over «Table 1: …».)
    if (centered(line) && centered(last) && /^\s*(?:figure|fig\.|table|chart|plate|exhibit|\u0634\u0643\u0644|\u062c\u062f\u0648\u0644)\s*[0-9\u0660-\u0669]{1,3}\s*[:.\-\u2013]/iu.test(textOf(line))) return why(15);
    if (centered(line) && centered(last)) return false;
    // A line set in further than the paragraph's lines start is a new paragraph's first line — save the lines
    // after a list item's mark, which start where its text does.
    // (Or after a reference's label, «[2] Rowntree, A. …»: its next lines hang under its text.)
    // (Or after a number alone, where they start as its words do: the last notes of a list of them, too few to show it by themselves.)
    const hang = ls.length === 1 && (markerAt(last) || outHung.has(last) || signed === last || /^\s*\[[0-9]{1,3}\]\s/.test(textOf(last)) || (edit && /^\s*\p{Nd}{1,3}\s+\S/u.test(textOf(last)) && Math.abs((leadOf(last) ?? -99) - startGap(line)) < 1));
    if (!hang && startGap(line) > (ls.length > 1 ? Math.min(...ls.slice(1).map(startGap)) : startGap(last)) + tolOf(line)) return why(10);
    // (Unless it is a numbered paragraph with its first line alone set in: in mid-sentence, its next one at the text's edge.)
    if (hang && startGap(line) < startGap(last) - tolOf(line) && !(edit && startGap(line) < tolOf(line) * 0.5 && !END_PUNCT.test(lastText))) return why(11);
    // (After a paragraph of one line set in — its first line's indent, where this page's paragraphs go on at their
    // edge — a line set in as far is the next paragraph's first.)
    if (ls.length === 1 && !hang && !quoteGoesOn) { const cs = contsDir.get(`${line.rtl}|${Math.round(line.size)}`); if (cs && startGap(last) > median(cs) + tolOf(last) * 0.5 && startGap(line) > startGap(last) - tolOf(line) * 0.5) return why(12); }
    if (ls.length > 1 && startGap(line) < Math.min(...ls.slice(1).map(startGap)) - tolOf(line) && startGap(last) - startGap(line) > tolOf(line)) return why(13);
    return false;
  };
  for (const [li, line] of lines.entries()) {
    if (line.grid) {
      closePara(); closeVerse();
      const g = line.grid; const rtl = line.rtl;
      // Room inside the cells: as much as the page leaves before the text starts.
      const insets = g.rows.flatMap((row) => row.flatMap((c) => { const ps = c.lines.flat().filter((p) => p.text.trim()); if (!ps.length) return []; const cl = g.xs[c.c0], cr = g.xs[c.c0 + c.span]; return [Math.min(Math.min(...ps.map((p) => p.l)) - cl, cr - Math.max(...ps.map((p) => p.r)))]; }));
      const room = g.rows.flatMap((row) => row.flatMap((c) => { const ps = c.lines.flat().filter((p) => p.text.trim()); if (!ps.length) return []; return [(g.xs[c.c0 + c.span] - g.xs[c.c0] - (Math.max(...ps.map((p) => p.r)) - Math.min(...ps.map((p) => p.l)))) / 2]; }));
      const pad = insets.length ? Math.max(0.5, Math.min(6, median(insets), Math.min(...room) * 0.6)) : 2;
      const rowsRuns: Run[][][] = [], owns: number[][][] = []; const cells: Grid['cells'] = [];
      // (How wide each cell's lines will stand in Word: the least width that holds them, and the one that would let a line take the next one's first word.)
      const holds = new Map<GridCell, [least: number, most: number]>();
      const steps = new Map<number, number[]>(), lone: [Grid['cells'][number][number], number, number][] = [];
      g.rows.forEach((row) => {
        const rr: Run[][] = [], oo: number[][] = []; const cc: Grid['cells'][number] = [];
        for (const c of row) {
          const runs: Run[] = [];
          const lineY = new Map(c.lines.map((l) => [l, median(l.map((p) => p.y))]));
          const ls = [...c.lines].sort((a, b) => lineY.get(b)! - lineY.get(a)!);
          // (A paragraph of a cell runs on over its lines, save where one ends with room left for the next one's first word — in a table told
          // by the file's tags, none of its edges drawn, room up to where its longest line ends.)
          const asLine = (ps: Piece[]): Line => subLine({ pieces: ps, base: lineY.get(ps)!, size: line.size, l: 0, r: 0, rtl }, ps);
          const told = edit && !printed && (g.told || !g.rules) ? ls.map(asLine) : [], end = rtl ? Math.min(...told.map((l) => l.l)) : Math.max(...told.map((l) => l.r)), wide = g.xs[c.c0 + c.span] - g.xs[c.c0] - 2 * pad;
          const on = (i: number) => !!told[i] && ls[i][0].tag?.el === ls[i - 1][0].tag?.el && (!g.told ? wide - told[i - 1].r + told[i - 1].l : rtl ? told[i - 1].l - end : end - told[i - 1].r) <= firstWordW(told[i]) + line.size * 0.6;
          const ow: number[] = [];
          let least = 0, most = Infinity, w0 = 0;
          ls.forEach((ps, i) => { const rs = runsOf(ps, fonts, rtl); if (printed) ow.push(ownWidth(ps, rs, fonts)); else if (edit) { const w = ownWidth(ps, rs, fonts); if (i > 0 && on(i)) most = Math.min(most, w0 + line.size * 0.22 + firstWordW(told[i])); least = Math.max(least, w); w0 = w; } if (i > 0 && runs.length && rs.length) rs[0] = { ...rs[0], ...(on(i) ? { lj: true } : { br: true }) }; runs.push(...rs); });
          const cl = g.xs[c.c0], cr = g.xs[c.c0 + c.span];
          const all = c.lines.flat().filter((p) => p.text.trim() && p.text !== '\u2009');
          let align: Para['align'] = 'start'; let pitch = all.length ? median(all.map((p) => p.h)) * 1.25 : 12;
          if (all.length) {
            const lo = Math.min(...all.map((p) => p.l)), hi = Math.max(...all.map((p) => p.r));
            const a = lo - cl, b = cr - hi;
            if (Math.abs(a - b) < Math.max(3, (cr - cl) * 0.08) && a > 3) align = 'center';
            else if (rtl ? b > a + 3 && a < 6 : a > b + 3 && b < 6) align = 'end';
            if (ls.length > 1) pitch = median(ls.slice(1).map((l, i) => lineY.get(ls[i])! - lineY.get(l)!));
            // (One line fills its row exactly, or the row grows.)
            else pitch = Math.min(pitch, g.ys[g.rows.indexOf(row)] - g.ys[g.rows.indexOf(row) + 1] - 0.3);
          }
          if (least) holds.set(c, [least, most]);
          rr.push(c.cont ? [] : runs); oo.push(ow);
          cc.push({ span: c.span, vmerge: c.cont ? 'continue' : g.rows[g.rows.indexOf(row) + 1]?.some((x) => x.cont && x.c0 === c.c0 && x.span === c.span) ? 'restart' : undefined, align, vcenter: false, pitch, ...(printed && all.length ? { base: lineY.get(ls[0]) } : {}), ...(edit && !printed && !c.cont && all.length && !c.lines.flat().some((p) => p.art) ? { laid: ls.map((ps) => ps.filter((p) => p.text.trim())).filter((ps) => ps.length).map((ps) => { const host = ps.reduce((a, p) => (a.sup || (!p.sup && p.h > a.h) ? p : a)); return { base: host.y, faces: ps.map((p): Face => [fonts.get(p.font)?.family ?? '', p.h, p.sup ? p.y - host.y : 0]) }; }) } : {}) });
          if (edit && !printed && all.length) { const k = Math.round(median(all.map((p) => p.h)) * 2); if (ls.length > 1) steps.set(k, [...(steps.get(k) ?? []), pitch]); else lone.push([cc[cc.length - 1], k, g.ys[g.rows.indexOf(row)] - g.ys[g.rows.indexOf(row) + 1] - 0.3]); }
        }
        rowsRuns.push(rr); cells.push(cc); owns.push(oo);
      });
      // (A cell of one line shows no step between lines: the table's own, where other cells have it; else none — a line of the usual height.)
      for (const [c, k, high] of lone) c.pitch = Math.min(high, median(steps.get(k) ?? [0]));
      // (An open table's columns have no edges drawn: each column's cells align as their text lines up — on its
      // right, numbers set flush; on its middle; else at its start.)
      if (g.rules) for (let k = 0; k + 1 < g.xs.length; k++) {
        const ext = g.rows.map((row) => row.find((c) => c.c0 === k)).filter((c): c is GridCell => !!c).map((c) => c.lines.flat().filter((p) => p.text.trim())).filter((ps) => ps.length).map((ps) => [Math.min(...ps.map((p) => p.l)), Math.max(...ps.map((p) => p.r))]);
        if (ext.length < 2 && !g.told) continue;
        const spread = (f: (e: number[]) => number) => Math.max(...ext.map(f)) - Math.min(...ext.map(f));
        // (By their lines, where the file's tags tell the table: most start, or end, or both, at one place.)
        const each = g.told ? g.rows.flatMap((row) => row.filter((c) => c.c0 === k && c.span === 1).flatMap((c) => c.lines.map((ps) => ps.filter((p) => p.text.trim())).filter((ps) => ps.length).map((ps, i, all) => [Math.min(...ps.map((p) => p.l)), Math.max(...ps.map((p) => p.r)), i < all.length - 1 ? 1 : 0]))) : [];
        const most = (es: number[][], at: 0 | 1) => { const v = es.map((e) => e[at]).sort((a, b) => a - b), x = at ? v[v.length - 1] : v[0]; return es.length > 1 && v.filter((y) => Math.abs(y - x) < 1.5).length >= es.length * 0.6; };
        const inner = each.filter((e) => e[2]), full = inner.length > 1 && most(inner, 0) && most(inner, 1);
        if (g.told && (full || most(each, rtl ? 1 : 0))) { g.rows.forEach((row, j) => row.forEach((c, kk) => { if (c.c0 === k) cells[j][kk].align = full ? 'both' : 'start'; })); continue; }
        const al: Para['align'] = ext.length < 2 ? 'start' : spread((e) => e[0]) < 1.5 ? 'start' : spread((e) => e[1]) < 1.5 ? 'end' : spread((e) => (e[0] + e[1]) / 2) < 1.5 ? 'center' : 'start';
        g.rows.forEach((row, j) => row.forEach((c, kk) => { if (c.c0 === k) cells[j][kk].align = rtl ? (al === 'start' ? 'end' : al === 'end' ? 'start' : al) : al; }));
        // (Where they stand between the white on both sides, their own room there: the table's is one for all its cells.)
        if (edit && !printed && !g.told && !rtl) {
          const x = Math.min(...ext.map((e) => e[0])) - g.xs[k], y = g.xs[k + 1] - Math.max(...ext.map((e) => e[1])), sides: [number, number] = al === 'start' ? [x, Math.min(pad, y * 0.6)] : al === 'end' ? [Math.min(pad, x * 0.6), y] : [x, y];
          if (al !== 'center' ? Math.abs((al === 'start' ? x : y) - pad) > 0.6 : Math.abs(x - y) > 1.2) g.rows.forEach((row, j) => row.forEach((c, kk) => { if (c.c0 === k && c.span === 1) cells[j][kk].sides = sides; }));
        }
      }
      // (The room beside a cell's words gives way where they would not fit, or a line would take a word more: on the side they do not start from.)
      if (edit && !printed) g.rows.forEach((row, j) => row.forEach((c, k) => {
        const h = holds.get(c), m = cells[j][k]; if (!h || c.cont) return; const wide = g.xs[c.c0 + c.span] - g.xs[c.c0], [x, y] = m.sides ?? [pad, pad], now = wide - x - y, lo = h[0] + 0.4, hi = Math.max(lo, h[1] - 0.3);
        if (now >= lo && now <= hi) return; const off = now - (now < lo ? Math.min(lo + 0.6, (lo + hi) / 2) : Math.max(hi - 0.6, (lo + hi) / 2)); // (off < 0: they need more)
        const start = m.align === 'start' && !rtl || m.align === 'end' && rtl, both = rtl || m.align === 'center' || m.align === 'both' && off > 0, give = (own: number, other: number): [number, number] => (other + off >= 0 ? [own, other + off] : [Math.max(0, own + other + off), 0]);
        m.sides = both ? [Math.max(0, x + off / 2), Math.max(0, y + off / 2)] : start ? give(x, y) : (give(y, x).reverse() as [number, number]);
      }));
      // A cell's text sits in the middle of its row when it has room above and below alike.
      g.rows.forEach((row, j) => row.forEach((c, k) => {
        const ps = c.lines.flat().filter((p) => p.text.trim()); if (!ps.length || c.cont) return;
        let bottomY = g.ys[j + 1]; for (let jj = j + 1; jj < g.rows.length && g.rows[jj].some((x) => x.cont && x.c0 === c.c0); jj++) bottomY = g.ys[jj + 1];
        const top = Math.max(...ps.map((p) => p.y + p.h * 0.8)), bot = Math.min(...ps.map((p) => p.y - p.h * 0.25));
        const above = g.ys[j] - top, below = bot - bottomY;
        if (Math.abs(above - below) < Math.max(2, (g.ys[j] - bottomY) * 0.15)) cells[j][k].vcenter = true;
      }));
      const size = line.size; const pitch = pitchOf(size);
      const before = prevBase === null ? 0 : Math.max(0, prevBase - (1 - BASE) * (prevPitch || pitch) - g.ys[0]);
      const colW = g.xs.slice(1).map((x, i) => x - g.xs[i]);
      const rowH = g.ys.slice(1).map((y, i) => g.ys[i] - y);
      const gt = g.rows.flatMap((row) => row.flatMap((c) => c.lines.flat())).find((p) => p.tag)?.tag;
      blocks.push({ kind: 'grid', ...(gt ? { tag: gt } : {}), ...(printed ? { own: owns } : {}), pad, rows: rowsRuns, cells, spec: g, colW, rowH, rtl, before, indStart: rtl ? R - g.xs[g.xs.length - 1] : g.xs[0] - L, size, pitch });
      prevPitch = pitch; prevBase = g.ys[g.ys.length - 1] + (1 - BASE) * pitch;
      continue;
    }
    if (line.spacer) {
      closePara(); closeVerse();
      const pitch = line.spacer;
      const before = prevBase === null ? 0 : Math.max(0, prevBase - line.base - (1 - BASE) * (prevPitch || pitch) - BASE * pitch);
      blocks.push({ kind: 'p', runs: [], align: 'start', rtl: line.rtl, indStart: 0, indEnd: 0, firstLine: 0, before, pitch, size: line.size, ...(printed ? { base0: line.base, base1: line.base } : {}) });
      prevBase = line.base; prevPitch = pitch;
      continue;
    }
    if (line.row) {
      closePara();
      const [a, mid, b] = line.row; const v = verse as Verse | null;
      // (No half is narrowed to its cell: what stretches it — Word's kashidas — leaves the text, and it fits.)
      const cell = (ls: Line[]) => ls.flatMap((l, i) => { const rs = runsOf(l.pieces, fonts, true); if (i > 0 && rs.length) rs[0] = { ...rs[0], lj: true }; return rs; });
      const row = line.tag?.cell?.of === 3 ? [cell(a), mid.length ? runsOf(mid[0].pieces, fonts, true) : [], cell(b)] : [cell(a), cell(b)];
      const midW = mid.length ? mid[0].r - mid[0].l + line.size : 0;
      const lo = a.length ? Math.min(...a.map((l) => l.l)) : (line.l + line.r) / 2, hi = b.length ? Math.max(...b.map((l) => l.r)) : (line.l + line.r) / 2;
      const gap = mid.length ? 0 : Math.max(0, lo - hi);
      const span = (ls: Line[]) => (ls.length ? Math.max(...ls.map((l) => l.r)) - Math.min(...ls.map((l) => l.l)) : 0);
      if (v && v.rows[0].length === row.length && v.tag?.cell?.table === line.tag?.cell?.table && prevBase !== null) {
        v.pitch = v.rows.length > 1 ? (v.pitch + prevBase - line.base) / 2 : prevBase - line.base;
        v.rows.push(row); v.midW = Math.max(v.midW, midW); v.gap = Math.min(v.gap, gap);
      } else {
        closeVerse(); const pitch = pitchOf(line.size);
        verse = { kind: 'verse', tag: line.tag, wide: R - L, base0: line.base, rows: [row], rtl: true, before: prevBase === null ? 0 : Math.max(0, prevBase - line.base - (1 - BASE) * (prevPitch || pitch) - BASE * pitch), pitch, size: line.size, width: line.r - line.l, indStart: Math.max(0, R - line.r), midW, gap };
      }
      const w = verse as Verse | null;
      if (w) {
        (w.exts ??= []).push([span(a), span(b)]); prevPitch = w.pitch;
        // (Each half fills its cell: the columns' edges are where the halves start and end.)
        // (A row of one half — a line's rest, come over from the page before — says nothing of the other's.)
        const e = (w.edges ??= [-Infinity, Infinity, -Infinity, Infinity]); if (a.length) { e[0] = Math.max(e[0], line.r); e[1] = Math.min(e[1], lo); } if (b.length) { e[2] = Math.max(e[2], hi); e[3] = Math.min(e[3], line.l); }
      }
      if (w) { (w.bases ??= []).push(line.base); w.ends = line.tag?.cell?.row; }
      if (w && printed) {
        (w.own ??= []).push((row.length === 3 ? [a, mid, b] : [a, b]).map((ls) => ls.map((l) => ownWidth(l.pieces, runsOf(l.pieces, fonts, true).map((r) => ({ ...r, text: dropStretch(r.text) })), fonts))));
        for (const ls of [a, b]) for (let i = 1; i < ls.length; i++) w.step = Math.min(w.step ?? Infinity, ls[i - 1].base - ls[i].base);
      }
      prevBase = line.base; continue;
    }
    const halves = splits[li];
    if (halves) {
      closePara();
      const rtl = line.rtl;
      const midRuns = halves[2].length ? runsOf(halves[2], fonts, rtl) : null;
      const first = rtl ? halves[0] : halves[1], second = rtl ? halves[1] : halves[0];
      const fit = (ps: Piece[], runs: Run[]) => (printed ? runs : fitHalf(ps, runs, line.size));
      const row: Run[][] = midRuns ? [fit(first, runsOf(first, fonts, rtl)), midRuns, fit(second, runsOf(second, fonts, rtl))] : [fit(first, runsOf(first, fonts, rtl)), fit(second, runsOf(second, fonts, rtl))];
      const midW = halves[2].length ? Math.max(...halves[2].map((p) => p.r)) - Math.min(...halves[2].map((p) => p.l)) + line.size : 0;
      const ext = (a0: Piece[]) => { const a = a0.filter((p) => p.text.trim() && p.text !== '\u2009'); return a.length ? [Math.min(...a.map((p) => p.l)), Math.max(...a.map((p) => p.r))] : [0, 0]; };
      const gap = halves[2].length ? 0 : Math.max(0, ext(halves[0])[0] - ext(halves[1])[1]);
      if (verse && prevBase !== null && prevBase - line.base < pitchOf(line.size) * 2.2 && verse.rows[0].length === row.length) { verse.rows.push(row); verse.midW = Math.max(verse.midW, midW); verse.gap = Math.min(verse.gap || gap, gap || verse.gap); }
      else {
        closeVerse();
        const pitch = pitchOf(line.size);
        verse = { kind: 'verse', base0: line.base, rows: [row], rtl, before: prevBase === null ? 0 : Math.max(0, prevBase - line.base - (1 - BASE) * (prevPitch || pitch) - BASE * pitch), pitch, size: line.size, width: line.r - line.l, indStart: Math.max(0, rtl ? R - line.r : line.l - L), midW, gap };
      }
      if (verse.rows.length > 1) verse.pitch = (verse.pitch + (prevBase! - line.base)) / 2;
      // (Each half's width, for a verse whose first half carries its number: see verseFor.)
      const span = (a: Piece[]) => { const [x0, x1] = ext(a); return x1 - x0; };
      (verse.exts ??= []).push([span(first), span(second)]);
      if (halves.numbered) verse.lead = true;
      if (printed) { (verse.bases ??= []).push(line.base); (verse.own ??= []).push((midRuns ? [first, halves[2], second] : [first, second]).map((ps, i) => [ownWidth(ps, row[i].map((r) => ({ ...r, text: dropStretch(r.text) })), fonts)])); }
      prevBase = line.base; prevPitch = verse.pitch;
      continue;
    }
    closeVerse();
    if (cur && edit && line.tag && cur.lines[0].tag) {
      // (The file says where its paragraphs end. A line of one that had room for the next one's first word ended there
      // on purpose — a line break inside the paragraph.)
      if (line.tag.el !== cur.lines[0].tag.el) closePara();
      else if (stopsShort(cur.lines, line)) hard.add(line);
    } else if (cur && edit) {
      if (editBreak(cur.lines, line)) closePara();
    } else if (cur) {
      const last = cur.lines[cur.lines.length - 1];
      const p = cur.lines.length > 1 ? cur.lines[1].base - cur.lines[0].base : 0;
      const pitch = cur.lines.length > 1 ? Math.abs(p) : pitchOf(last.size);
      const gap = last.base - line.base;
      const brk = Math.abs(line.size - last.size) > last.size * 0.12
        || gap > pitch * 1.45
        // (In a column — «Exact look» — a line ends its paragraph only where the next line's first word had room at
        // its end: a ragged column's lines all stop short of its widest.)
        || (endGap(last) > tolOf(last) * 1.2 && !centered(last) && !(inColumn && endGap(last) <= firstWordW(line) + last.size * 0.6 + tolOf(last) * 0.5))
        || (startGap(line) > startGap(last) + tolOf(line) && full(last) && !(cur.lines.length === 1 && /^\s*[(（[]?[0-9\u0660-\u0669\u06F0-\u06F9]+[)）\].\-–]/.test(joinLine(last.pieces.map((p) => ({ text: p.text, l: p.l, r: p.r, h: p.h, keep: p.keep }))).text)))
        || (cur.lines.length > 1 && Math.abs(startGap(line) - startGap(cur.lines[cur.lines.length - 1])) > tolOf(line) && startGap(cur.lines[1]) - startGap(cur.lines[0]) > tolOf(line) && full(last))
        || centered(line) !== centered(last)
        || (centered(line) && centered(last))
        || (() => {
          // A step a fifth wider than the paragraph's own, before a line that starts as a paragraph does: numbered,
          // or set in past where the paragraph's lines start — or, after a paragraph of one full line set in, set
          // in as far again. (The step alone is not enough: a line with taller glyphs, a Quran font, is set lower
          // in its paragraph by as much.)
          const inner = cur.lines.length > 1 ? Math.min(...cur.lines.slice(1).map((l, i) => cur!.lines[i].base - l.base)) : tight.get(Math.round(last.size)) ?? pitchOf(last.size);
          if (!(gap > inner * 1.2) || Math.abs(line.size - last.size) > last.size * 0.05) return false;
          if (numberedAt(line)) return true;
          if (cur.lines.length > 1) return startGap(line) - Math.min(...cur.lines.slice(1).map(startGap)) > tolOf(line) * 0.5;
          const cs = conts.get(Math.round(line.size));
          return !!cs && endGap(last) < tolOf(last) * 0.5 && startGap(last) > median(cs) + tolOf(last) * 0.5 && startGap(line) > startGap(last) - tolOf(line) * 0.5 && !numberedAt(last);
        })();
      if (brk) closePara();
    }
    if (!cur) { cur = { lines: [] }; const k = signAt(line); if (k >= 0) { signOn = k + 1; signed = line; } else if (calls) { const n = numberAt(line); if (n !== null) { noteOn = n; if (calls.has(n)) signed = line; } } }
    cur.lines.push(line);
    if (cur.lines.length > 1) { const k = Math.round(line.size); (conts.get(k) ?? conts.set(k, []).get(k)!).push(startGap(line)); const kd = `${line.rtl}|${k}`; (contsDir.get(kd) ?? contsDir.set(kd, []).get(kd)!).push(startGap(line)); }
  }
  closePara(); closeVerse();
  return blocks;
}

/** Running heads and page numbers: each item centred on where its glyphs are, so a font's slightly different
 *  width cannot move it out of its ornament. */
/** The turned glyphs gathered into lines — the same angle, the same baseline, in order along it, a space where a
 *  gap is one — each a text box turned as the page turns it (Word turns a box about its centre, clockwise). */
function turnedBoxes(items: { text: string; angle: number; e: number; f: number; w: number; h: number; font: string; color: string; bold: boolean }[], fonts: Map<string, FontInfo>, H: number): TextBox[] {
  const out: TextBox[] = []; const used = new Set<number>();
  for (let i = 0; i < items.length; i++) {
    if (used.has(i)) continue; const a = items[i]; const cs = Math.cos(a.angle), sn = Math.sin(a.angle);
    const along = (t: typeof a) => t.e * cs + t.f * sn, across = (t: typeof a) => -t.e * sn + t.f * cs;
    const line = [i]; for (let j = i + 1; j < items.length; j++) { const b = items[j]; if (used.has(j) || Math.abs(b.angle - a.angle) > 0.02 || Math.abs(across(b) - across(a)) > a.h * 0.4 || Math.abs(b.h - a.h) > a.h * 0.5) continue; line.push(j); }
    line.forEach((k) => used.add(k)); line.sort((x, y) => along(items[x]) - along(items[y]));
    const runs: Run[] = []; let end = -Infinity; const first = items[line[0]]; let last = first;
    for (const k of line) {
      const t = items[k]; const start = along(t); let text = t.text;
      if (end > -Infinity && start - end > t.h * 0.22 && !/^\s/.test(text) && !/\s$/.test(runs[runs.length - 1]?.text ?? '')) text = ' ' + text;
      end = Math.max(end, start + t.w); last = along(t) + t.w > along(last) + last.w ? t : last;
      const fi = fonts.get(t.font); const look = { font: fi?.family ?? 'Arial', size: Math.round(t.h * 2) / 2, bold: !!(fi?.bold || t.bold), italic: !!fi?.italic, color: t.color, rtl: isRtlText(text), sup: false };
      const prev = runs[runs.length - 1];
      if (prev && prev.font === look.font && prev.size === look.size && prev.bold === look.bold && prev.italic === look.italic && prev.color === look.color) prev.text += text; else runs.push({ text, ...look });
    }
    if (!runs.some((r) => r.text.trim())) continue;
    const h = first.h; const L = h * 1.3; const w = Math.max(1, along(last) + last.w - along(first)) + h * 0.3;
    // The baseline's start on the page (points, y down), and from it the centre of the unturned box: the box's
    // baseline sits BASE·L below its top, and its left edge at the first glyph.
    const p0x = first.e, p0y = H - first.f; const vx = -w / 2, vy = BASE * L - L / 2;
    const rx = vx * cs + vy * sn, ry = -vx * sn + vy * cs;   // (v turned as the text is, in y-down coordinates)
    const cx = p0x - rx, cy = p0y - ry;
    // (Word places a turned shape by the top-left of its turned bounding box; the extent stays the unturned size.)
    const bw = Math.abs(w * cs) + Math.abs(L * sn), bh = Math.abs(w * sn) + Math.abs(L * cs);
    out.push({ runs, x: cx - bw / 2, y: cy - bh / 2, w, h: L, rot: -a.angle * 180 / Math.PI, line: L });
  }
  return out;
}
function pinnedFurniture(header: Line[], footer: Line[], fonts: Map<string, FontInfo>, H: number): Furniture[] {
  const furniture: Furniture[] = [];
  for (const l of [...header, ...footer]) {
    const ps = l.pieces.filter((p) => p.text.trim() || p.text === '\u2009').sort((a, b) => a.l - b.l);
    const groups: Piece[][] = [];
    for (const p of ps) { const g = groups[groups.length - 1]; if (g && p.l - Math.max(...g.map((q) => q.r)) < l.size * 2.5) g.push(p); else groups.push([p]); }
    // (A page number at either end an item of its own even nearer its head than that, for its PAGE field.)
    const num = (g: Piece[]) => /^[\s\-\u2013\u2014()[\]]*[0-9\u0660-\u0669\u06F0-\u06F9]{1,4}[\s\-\u2013\u2014()[\]]*$/.test(g.map((p) => p.text).join(''));
    for (const end of [0, 1]) {
      const gi = end ? groups.length - 1 : 0, g = groups[gi];
      if (!g || g.length < 2) continue;
      for (let k = 1; k < g.length; k++) {
        const inner = end ? g.slice(0, g.length - k) : g.slice(k), outer = end ? g.slice(g.length - k) : g.slice(0, k);
        const gap = end ? Math.min(...outer.map((p) => p.l)) - Math.max(...inner.map((p) => p.r)) : Math.min(...inner.map((p) => p.l)) - Math.max(...outer.map((p) => p.r));
        if (gap > l.size && num(outer) && !num(inner)) { groups.splice(gi, 1, ...(end ? [inner, outer] : [outer, inner])); break; }
      }
    }
    for (const g of groups) {
      const runs = runsOf(g, fonts, l.rtl); if (!runs.length) continue;
      const from = Math.min(...g.map((p) => p.l)), to = Math.max(...g.map((p) => p.r));
      furniture.push({ runs, cx: (from + to) / 2, w: to - from, base: H - l.base, size: l.size, top: header.includes(l) });
    }
  }
  return furniture;
}

const FOLIO_MARK = /^[\s\-\u2013\u2014()[\]{}\u00ab\u00bb\ufd3e\ufd3f*\u2022|\u0640]*$/;
/** A page number in a running head's or footer's text: where it stands in the text, its value and its digits —
 *  alone or between marks ("- ١٢ -", "(xii)"), or at either end of a head, a space away from its words. */
function folioIn(text: string): Furniture['num'] | null {
  for (const m of text.matchAll(/[0-9\u0660-\u0669\u06F0-\u06F9]+|[ivxlcdm]+|[IVXLCDM]+/g)) {
    const a = m.index!, b = a + m[0].length, before = text.slice(0, a), after = text.slice(b);
    const alone = FOLIO_MARK.test(before) && FOLIO_MARK.test(after);
    const roman = /[ivxlcdm]/i.test(m[0]);
    // (At an end of a head: only digits, and a space between it and the head's words.)
    const atEnd = !roman && ((FOLIO_MARK.test(before) && /^[^\s\p{L}\p{N}]*\s/u.test(after) && /\p{L}/u.test(after)) || (FOLIO_MARK.test(after) && /\s[^\s\p{L}\p{N}]*$/u.test(before) && /\p{L}/u.test(before)));
    if (!alone && !atEnd) continue;
    if (!roman) {
      if (m[0].length > 4) continue;
      const value = [...m[0]].reduce((v, c) => v * 10 + ((c.codePointAt(0)! - (c >= '\u06F0' ? 0x6f0 : c >= '\u0660' ? 0x660 : 0x30))), 0);
      return { from: a, to: b, value, fmt: 'decimal' };
    }
    const vals: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
    const ds = [...m[0].toLowerCase()].map((c) => vals[c]);
    const value = ds.reduce((v, d, i) => v + (d < (ds[i + 1] ?? 0) ? -d : d), 0);
    // (Only a numeral written the usual way: not a word that happens to be made of those letters.)
    const roman2 = (n: number) => { let out = ''; for (const [k, r] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']] as [number, string][]) while (n >= k) { out += r; n -= k; } return out; };
    if (value > 0 && value < 400 && roman2(value) === m[0].toLowerCase()) return { from: a, to: b, value, fmt: m[0] === m[0].toLowerCase() ? 'lowerRoman' : 'upperRoman' };
  }
  return null;
}

/** Across the pages: which head or foot numbers are the pages' numbers (each in step with a number a few pages
 *  away: the same distance from its page's place in the file), made PAGE fields; and the lines taken for a
 *  running head that are none — no page number among them, their words on no other page near — go back into the
 *  text where the page has them (a heading or the text's first line at the top of a page). */
/** A paragraph that a page break cuts (its page's last, without a sentence's end; the next page's first going on
 *  in the same type, from a small letter or mid-sentence, not set in as a new paragraph is): one paragraph, on the
 *  first page, the next page going on from it without a break (see `cont`). For a document to edit. */
const END_PUNCT = /[.!?:;…"”’'»)\]؟۔。！？」』]\s*$/;
/** A note that a sign calls begins with it. */
const NOTE_SIGN = /^\s*[*\u2020\u2021\u00a7\u00b6\u2016]/;
/** A block's lists of runs: a paragraph's one, a table's or a verse's one for each cell. */
const runsIn = (b: Block): Run[][] => (b.kind === 'p' ? [b.runs] : b.rows.flat());
/** A page's notes become Word footnotes (a document to edit) when each is numbered and its number stands raised
 *  in the page's text. */
function realNotes(pg: PageModel): boolean {
  if (!p2d.edit || !pg.notes.length || pg.notes.some((n) => n.num < 0)) return false;
  const refs = new Set<number>(pg.opening?.map((r) => r.note!)); for (const b of [...pg.body, ...(pg.regions ?? []).flatMap((r) => r.cols.flat())]) { for (const runs of runsIn(b)) for (const r of runs) if (r.note !== undefined) refs.add(r.note); }
  return pg.notes.every((n) => refs.has(n.num));
}
/** For a document to edit: the end of a column region carried over to the top of a page (the gutter is not found on a
 *  page that holds only its last lines): the page's leading lines whose first splits in two at a band in the page's
 *  middle, the lines after it keeping to the two sides of that band (± 3 pt) with their left edges on the two
 *  columns' x, at one pitch; it ends at the first line that does not. Built as a region of two columns, the right
 *  column's first paragraph joined to the left column's last when that one stops mid-sentence (one paragraph
 *  flowing from one column into the next). Taken only where the page before ends in columns (mergeAcrossPages):
 *  carried for the whole page it split a table further down. Undefined when the leading lines are not that, or do
 *  not make whole blocks of the page as read in one column. */
function leadColumns(body: Line[], blocks: Block[], fonts: Map<string, FontInfo>, W: number, L: number, R: number, pitchOf: (size: number) => number): PageModel['leadCols'] {
  const ink = (l: Line) => l.pieces.filter((p) => p.text.trim() && p.text !== ' ').sort((a, b) => a.l - b.l);
  const ls = body.filter((l) => !l.grid && !l.spacer && ink(l).length);
  const l0 = ls[0]; if (!l0 || l0.rtl) return undefined;
  const ps = ink(l0); let gi = -1, gw = 0, hi = -Infinity;
  for (let i = 0; i < ps.length; i++) { if (i > 0) { const g = ps[i].l - hi; if (g >= 8 && ps[i].l > W * 0.35 && ps[i].l < W * 0.65 && g > gw) { gw = g; gi = i; } } hi = Math.max(hi, ps[i].r); }
  if (gi < 1) return undefined;
  const g0 = Math.max(...ps.slice(0, gi).map((p) => p.r)), g1 = ps[gi].l, xl = ps[0].l, xr = g1;
  if (Math.abs(xl - L) > 3) return undefined;
  const lead = [l0]; let step = 0;
  for (let k = 1; k < ls.length; k++) {
    const l = ls[k], ip = ink(l); const d = lead[lead.length - 1].base - l.base;
    if (l.rtl || (step ? d > step * 1.4 : d > l.size * 1.6)) break;
    const left = ip.filter((p) => p.r <= g0 + 3), right = ip.filter((p) => p.l >= g1 - 3);
    if (left.length + right.length !== ip.length || (left.length && Math.abs(left[0].l - xl) > 3) || (right.length && Math.abs(right[0].l - xr) > 3)) break;
    if (!step) step = d; lead.push(l);
  }
  const lastBase = lead[lead.length - 1].base;
  // (Whole blocks of the page as read in one column: those before the cut all paragraphs within the lead, the next below it.)
  let n = 0; while (n < blocks.length && blocks[n].kind === 'p' && (blocks[n] as Para).base0 !== undefined && (blocks[n] as Para).base0! >= lastBase - 0.5) n++;
  if (!n || blocks.slice(0, n).some((b) => (b as Para).base1 === undefined || (b as Para).base1! < lastBase - 0.5)) return undefined;
  const sideL = lead.map((l) => subLine(l, l.pieces.filter((p) => p.r <= g0 + 3))).filter((l) => ink(l).length);
  const sideR = lead.map((l) => subLine(l, l.pieces.filter((p) => p.l >= g1 - 3))).filter((l) => ink(l).length);
  if (!sideL.length || !sideR.length) return undefined;
  const colL = buildBlocks(sideL, fonts, xl, g0, pitchOf, null), colR = buildBlocks(sideR, fonts, xr, R, pitchOf, null);
  const a = colL[colL.length - 1], b = colR[0];
  const edges: [number, number][] = [[xl, g0], [xr, Math.max(...sideR.map((l) => l.r))]];
  if (a?.kind === 'p' && b?.kind === 'p' && a.runs.length && b.runs.length) {
    const at = a.runs.map((r) => r.text).join('').trimEnd(), bt = b.runs.map((r) => r.text).join('').trimStart();
    if (at && bt && !END_PUNCT.test(at) && /^\p{Ll}/u.test(bt)) {
      if (p2d.printed) { b.part = true; return { region: { cols: [colL, colR], edges }, n }; }
      a.runs.push({ ...b.runs[0], lj: true, br: false }, ...b.runs.slice(1)); a.base1 = b.base1;
      return { region: { cols: [[...colL, ...colR.slice(1)]], edges, flow: true }, n };
    }
  }
  return { region: { cols: [colL, colR], edges }, n };
}

/** Sets a block `by` points further in from the page's edge, with what is measured from the same edge: where its words begin after a list's
 *  mark, and its tab stops. */
function setIn(b: Block, by: number): void {
  b.indStart += by; if (b.kind !== 'p') return;
  if (b.lead !== undefined) b.lead += by; if (b.tabs) b.tabs = b.tabs.map((t) => ({ ...t, pos: t.pos + by }));
}

/** For a document to edit, the pages whose text the file's tags tell: the page setup they were written with, worked out
 *  from what they have in common. Word sets a line's baseline its font's descent above the line's foot, and a line of
 *  `pitch` whole over it: so the first lines of full pages give the top margin, the last ones the bottom margin, and the
 *  text's edges the side ones — one setup for all those pages instead of each page's own measure, and each paragraph's
 *  own space above, in place of the room its page left it. */
function pageSetup(pages: PageModel[], fonts: Map<string, FontInfo>): void {
  // (A page in columns too, each of its stretches in one column or two.)
  const inCols = (pg: PageModel) => !p2d.printed && !pg.body.length && pg.regions!.every((r) => r.edges.length <= 2 && r.cols.length === r.edges.length && r.cols.every((c) => c.length));
  const told = pages.filter((pg) => (!pg.regions?.length || inCols(pg)) && !pg.placed?.length && !pg.vert && !pg.boxes?.length && !flowBlocks(pg).some(chartRoom) && flowBlocks(pg).length + pg.notes.length);
  /** A list of a page's blocks and how far in from the page's sides the text's edges are there: the page's one, or a column's (1 the left one, 2 the right). */
  type Frame = { pg: PageModel; lo: number; hi: number; list: Block[]; side: 0 | 1 | 2 };
  const tagged = pages.some((pg) => pg.tagged);
  const splits = new Map<string, [over: number, under: number, rise: number] | null>();
  const splitOf = (runs: Run[]) => {
    const w = new Map<string, number>(); for (const r of runs) if (!r.art && r.text.trim()) w.set(r.font, (w.get(r.font) ?? 0) + r.text.length);
    const f = [...w].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
    return splitFor(f);
  };
  const splitFor = (f: string) => {
    // (One still to be rebuilt: as the PDF's copy has it, which its lines' height is taken from.)
    if (!splits.has(f)) { const own = [...fonts.values()].filter((x) => x.family === f), raw = own.find((x) => x.raw)?.raw ?? own.find((x) => x.src)?.src!.data; const v = raw && lineSplit(raw); splits.set(f, v ? [v[0] + overLine(raw!), v[1], v[0]] : null); }
    return splits.get(f)!;
  };
  const descent = (runs: Run[], size: number): number => (splitOf(runs)?.[1] || 0.25) * size;
  // (A raised sign stands no higher than the letters beside it: a hair over them, by the page's measure, and its line would grow by that.)
  if (!p2d.printed) for (const pg of pages) for (const b of [...flowBlocks(pg), ...pg.notes.flatMap((n) => n.paras)]) for (const runs of runsIn(b)) {
    if (!runs.some((r) => r.sup && r.raise)) continue; const host = runs.reduce((m: Run | null, r) => (r.sup || r.art || !r.text.trim() || (m && m.size >= r.size) ? m : r), null); if (!host) continue;
    // (A note's mark set as Word sets one — small, a third of the way up —: raised as Word raises, at its line's own size.)
    for (const r of runs) if (r.sup && r.raise && r.sign && r.note !== undefined && r.size > host.size * 0.5 && r.size < host.size * 0.72 && r.raise > host.size * 0.2 && r.raise < host.size * 0.5) { r.size = host.size; r.raise = undefined; }
    for (const r of runs) if (r.sup && r.raise) { const most = Math.floor(((splitFor(host.font)?.[2] ?? 0.89) * host.size - (splitFor(r.font)?.[2] ?? 0.89) * r.size) * 2 + 0.01) / 2; if (most < r.raise + 0.25 && most > r.raise - 1.2) r.raise = most; }
  }
  // (How tall a line stands: from its fonts' highest rise to their deepest fall.)
  const box = (fs: Face[]): [number, number] | null => { let a = 0, d = 0; for (const [f, size, raise] of fs) { const v = splitFor(f); if (!v) return null; a = Math.max(a, v[0] * size + raise); d = Math.max(d, v[1] * size - raise); } return a > 0 ? [a, d] : null; };
  const facesIn = (runs: Run[]): Face[] => runs.filter((r) => r.text.trim() && !r.art && !r.sup).map((r) => [r.font, realSize(r), 0]);
  // (Its spacing — so many lines — is of that height. Under one line Word takes both off, rise and fall; what is over one line
  // it puts under the text.)
  const spaced = ([a, d]: [number, number], k: number): [number, number] => (k < 1 ? [k * a, k * d] : [a, d + (k - 1) * (a + d)]);
  // (A paragraph's line, so spaced: one whose lines' height is told in points stands otherwise, see EASTERN.)
  const lineAt = (b: Para, l: { faces: Face[] }, k: number): [number, number] | null => { if (b.fixed) return [BASE * k * b.fixed, (1 - BASE) * k * b.fixed]; const x = box(l.faces); return x && spaced(x, k); };
  // (So many lines: a twentieth, as they are typed, when the page's places — drawn to a tenth of a point, over lines `of` points tall in all —
  // allow it; else to the step Word keeps, a 240th — the one LibreOffice, which cuts it down to a whole hundredth, takes near it too, unless many lines tell it.)
  const count = (k: number, of = 0, lines = 0) => {
    // (One line, by a hair more: a program that keeps rise and fall in whole twentieths of a point puts both up.)
    if (lines && k > 1 && (k - 1) * of < 0.08 * lines) return 1;
    const t = Math.round(k * 20) / 20; if (Math.abs(k - t) < (of ? Math.min(0.008, Math.max(0.0015, 0.3 / of)) : 0.008)) return t;
    const off = (n: number) => Math.abs(n / 240 - k) + (Math.abs(n / 240 - k) < 0.0021 && of > 1000 ? 0 : Math.abs(Math.floor(n / 2.4 + 1e-6) / 100 - k) / 2), n = Math.floor(k * 240);
    return [n - 1, n, n + 1, n + 2].reduce((a, b) => (off(b) < off(a) ? b : a)) / 240;
  };
  // A paragraph's line spacing, off its lines. (A line now and then stands taller than its letters say — a sign, a space or a
  // paragraph's end in another font —, none less tall.)
  const linesOf = (b: Para): { k: number; n: number; of: number; /** How far apart its nearest and its widest line step are, in points. */ by: number } | null => {
    const at = (b.laid ?? []).map((l) => ({ base: l.base, box: b.fixed ? lineAt(b, l, 1) : box(l.faces) })); const ks: number[] = []; let of = 0;
    for (let i = 1; i < at.length; i++) { const x = at[i].box, y = at[i - 1].box; if (!x || !y) continue; const step = at[i - 1].base - at[i].base, one = y[1] + x[0]; of += one; ks.push(step < one ? step / one : 1 + (step - one) / (y[0] + y[1])); }
    // (The mean of those that differ by no more than their places' rounding: a browser sets each line on a whole pixel.)
    ks.sort((x, y) => x - y); const mid = ks[(ks.length - 1) >> 1], near = ks.filter((x) => Math.abs(x - mid) * of < 0.8 * ks.length), k = near.reduce((x, y) => x + y, 0) / near.length;
    return k > 0.4 && k < 4 ? { k, n: ks.length, of, by: (near[near.length - 1] - near[0]) * of / ks.length } : null;
  };
  // (Space over a paragraph is typed in points: a hair from a whole one is that.)
  const whole = (gap: number) => Math.max(0, Math.abs(gap - Math.round(gap)) < 0.35 ? Math.round(gap) : gap);
  const halves = (gap: number) => Math.max(0, Math.round(gap * 2) / 2);
  // A row of a verse: over its baseline and under it. (Its cells' lines start level; the row is as tall as its tallest.)
  const rowBox = (row: Run[][], k: number): [number, number] | null => {
    const all = row.filter((c) => c.some((r) => r.text.trim())).map((c) => box(facesIn(c))); const x = all[0]; if (!x || all.some((v) => !v)) return null;
    const up = spaced(x, k)[0]; return [up, Math.max(...all.map((v) => k * (v![0] + v![1]))) - up];
  };
  // Where a block stands: the edge over its first line and the one under its last.
  const room = (e: { sz: number; space: number } | undefined) => (e ? e.space + e.sz / 8 : 0);
  const stand = (b: Block | undefined): { top: number; low: number } | null => {
    // (A paragraph that is only a picture stands on its line, over the depth of the paragraph's own type: 10 pt Times.)
    if (b?.kind === 'p' && !b.runs.some((r) => r.text.trim())) { const a = b.runs.find((r) => r.art)?.art; return a ? { top: a.y + a.h, low: a.y - 2.2 } : null; }
    if (b?.kind === 'grid') return b.tag || !tagged ? { top: b.spec.ys[0], low: b.spec.ys[b.spec.ys.length - 1] } : null;
    if (b?.kind === 'verse') { if (!b.bases || !b.gaps) return null; const n = b.rows.length - 1, x = rowBox(b.rows[0], b.lines ?? 1), y = rowBox(b.rows[n], b.lines ?? 1); return x && y ? { top: b.bases[0] + x[0], low: b.bases[n] - y[1] } : null; }
    if (b?.kind !== 'p' || b.base0 === undefined || b.base1 === undefined) return null;
    const x = b.laid?.length ? box(b.laid[0].faces) : null, y = b.laid?.length ? box(b.laid[b.laid.length - 1].faces) : null;
    // (A rule over it or under it stands in the paragraph, with its distance from the words.)
    const over = room(b.bdr?.top), under = room(b.bdr?.bottom);
    return b.lines && x && y ? { top: b.base0 + lineAt(b, b.laid![0], b.lines)![0] + over, low: b.base1 - lineAt(b, b.laid![b.laid!.length - 1], b.lines)![1] - under } : { top: b.base0 - descent(b.runs, b.size) + b.pitch + over, low: b.base1 - descent(b.runs, b.size) - under };
  };
  /** A table's rows as Word adds them up: the room over and under its cells' words, one for all of them, and where in its row each cell's words stand. The page tells
   *  where the words are, and the rows' edges where it draws them; an edge it does not draw lies so that every row has that room. */
  const settleCells = (g: Grid): void => {
    const { ys, rows, rules, rule } = g.spec, n = rows.length, drawn = ys.map((_y, i) => !rules || rules[i]), half = (i: number) => (drawn[i] ? rule / 2 : 0);
    const lastOf = (i: number, c: GridCell) => { let j = i; while (j + 1 < n && rows[j + 1].some((x) => x.cont && x.c0 === c.c0)) j++; return j; };
    const words = rows.map((row, i) => row.map((c, k) => {
      const m = g.cells[i][k]; if (!m.laid?.length) return null; const at = m.laid.map((l) => ({ base: l.base, box: box(l.faces) }));
      const x = at[0].box, y = at[at.length - 1].box; if (!x || !y) return null; const f = m.pitch ? m.pitch / (x[0] + x[1]) : 1;
      return { top: at[0].base + spaced(x, f)[0], low: at[at.length - 1].base - spaced(y, f)[1], last: lastOf(i, c), n: at.length };
    }));
    if (!words.some((ws) => ws.some(Boolean))) return;
    const hi = rows.map((_r, i) => Math.max(...words[i].map((w) => w?.top ?? -Infinity))), lo = rows.map((_r, i) => Math.min(...words.flatMap((ws) => ws.map((w) => (w?.last === i ? w.low : Infinity)))));
    const least = (v: number[]) => { const x = Math.min(...v.filter(Number.isFinite)); return Number.isFinite(x) ? Math.max(0, x) : undefined; };
    const over = least(hi.map((h, i) => (drawn[i] ? ys[i] - half(i) - h : NaN))), under = least(lo.map((l, i) => (drawn[i + 1] ? l - ys[i + 1] - half(i + 1) : NaN))), both = least(lo.slice(0, -1).map((l, i) => (drawn[i + 1] ? NaN : l - hi[i + 1])));
    const t = Math.min(6, over ?? (both === undefined ? under ?? 0 : under === undefined ? both / 2 : Math.max(0, both - under))), b = Math.min(6, both === undefined ? under ?? t : Math.min(under ?? Infinity, Math.max(0, both - t)));
    const at = ys.map((y, i) => (drawn[i] || !Number.isFinite(i < n ? hi[i] : lo[n - 1]) ? y : i < n ? hi[i] + t : lo[n - 1] - b));
    if (at.some((y, i) => i > 0 && !(y < at[i - 1] - 1))) return;
    // (What stands over it and under it keeps its place.)
    g.before = Math.max(0, g.before + ys[0] - at[0]); const down = at[n] - ys[n]; g.spec.ys = at; g.rowH = g.rowH.map((h, i) => (h ? at[i] - at[i + 1] : h)); g.room = [t, b];
    if (down) shift.set(g, down);
    // Where the words of a cell that leaves room stand: at its top, its middle or its foot. One that fills its row stands as its column's others do, or the table's.
    const votes = new Map<number, number[]>(), all = [0, 0, 0], free: [Grid['cells'][number][number], number, number][] = [];
    rows.forEach((row, i) => row.forEach((c, k) => {
      const w = words[i][k]; if (!w) return; const m = g.cells[i][k], o = at[i] - half(i) - w.top - t, u = w.low - at[w.last + 1] - half(w.last + 1) - b;
      if (o + u < 2) { free.push([m, c.c0, o]); return; }
      const off = [o, Math.abs(o - u) / 2 + 0.3, u + 0.3], v = off.indexOf(Math.min(...off)); m.at = (['top', 'center', 'bottom'] as const)[off[v] < 1.6 ? v : 0]; if (m.at === 'top' && o > 0.3) m.drop = o;
      const x = votes.get(c.c0) ?? [0, 0, 0]; x[v]++; all[v]++; votes.set(c.c0, x);
    }));
    for (const [m, c0, o] of free) { const v = votes.get(c0) ?? all; m.at = (['top', 'center', 'bottom'] as const)[v.indexOf(Math.max(...v))]; if (m.at === 'top' && o > 0.3) m.drop = o; }
  };
  const shift = new Map<Block, number>();
  if (!p2d.printed) for (const pg of pages) for (const list of [pg.body, ...(pg.regions ?? []).flatMap((r) => r.cols)]) list.forEach((b, i) => {
    if (b.kind === 'grid') settleCells(b); const by = i ? shift.get(list[i - 1]) : undefined; if (by) b.before = Math.max(0, b.before + by);
  });
  /** How tall a block that stands so on the page comes out in Word: its lines as they are told, added up. */
  const tallAs = (b: Block, at: { top: number; low: number }): number => {
    let h = 0; const line = (v: [number, number] | null, k: number) => { if (v) { const [a, d] = spaced(v, k); h += a + d; } else h = NaN; };
    if (b.kind === 'p' && b.lines && b.laid?.length && !b.runs.some((r) => r.art)) { h = room(b.bdr?.top) + room(b.bdr?.bottom); for (const l of b.laid) line(lineAt(b, l, b.lines), 1); const as = at.top - at.low; if (b.lines === 1 && as > h && as - h < 0.08 * b.laid.length) h = as; } // (a hair a line: see count)
    else if (b.kind === 'verse' && b.gaps) b.rows.forEach((r, i) => { const v = rowBox(r, b.lines ?? 1); h += v ? v[0] + v[1] + (i ? b.gaps![i] : 0) : NaN; });
    return h > 0 ? h : at.top - at.low;
  };
  /** The room over each block of a list from the top down, in the order Word adds it up (`at`: where the first may stand; the foot of the last comes back). What the
   *  lines as they are told come to more or less than the page's — a title's taller first line, one spacing for all of a kind — goes off the next room or onto it,
   *  once it is as much as shows. */
  const fair = new Map<Block, number>(), exact = (gap: number) => Math.max(0, Math.abs(gap - Math.round(gap)) < 0.1 ? Math.round(gap) : Math.round(gap * 20) / 20);
  const place = (list: Block[], at: number | null): number | null => {
    list.forEach((b, i) => {
      const x = stand(b), a = i ? stand(list[i - 1]) : null; if (!x) { at = null; return; }
      const own = fair.get(b); if (a) b.before = own ?? whole(a.low - x.top);
      const off = at === null ? 0 : at - b.before - x.top; if (Math.abs(off) > (own === undefined ? 0.75 : 0.95)) b.before = halves(b.before + off);
      at = (at === null ? x.top : at - b.before) - tallAs(b, x);
    });
    return at;
  };
  // (What a spacing of more than one line puts under a paragraph's n-th line, or its last.)
  const hangs = (b: Block | undefined, n = 0): number => { const l = b?.kind === 'p' && !b.fixed && b.lines && b.lines > 1 ? b.laid?.[n ? n - 1 : b.laid.length - 1] : undefined, x = l && box(l.faces); return x ? ((b as Para).lines! - 1) * (x[0] + x[1]) : 0; };
  // (Word keeps places to a twentieth of a point, the page draws them to a tenth or two: a value most pages share is one
  // within a third of a point; margins are given in tenths of a centimetre or an inch, or as they are.)
  const share = (vals: number[], least: number, pick: 'most' | 'low'): number | null => {
    const v = [...vals].sort((a, b) => a - b); let best: [number, number] | null = null;
    // (Each value's neighbours are a stretch of the sorted list: its two ends move on together.)
    for (let i = 0, a = 0, z = 0; i < v.length; i++) {
      while (v[i] - v[a] > 0.5) a++; while (z < v.length && v[z] - v[i] <= 0.5) z++;
      if (z - a >= least && (!best || z - a > best[1] - best[0])) { best = [a, z]; if (pick === 'low') break; }
    }
    return best && median(v.slice(...best));
  };
  /** The margin on the side where most lines of these pages end as they like (null where most are justified): as wide as the widest of them lets it be, and
   *  not so narrow that a word that went to the next line had room — what the most lines of both kinds say. The other side's margin where that fits, or a typed one. */
  const raggedSide = (frames: Frame[]): { left: boolean; at: (other: number) => number } | null => {
    const ps = frames.flatMap(({ pg, list }) => list.flatMap((b) => (b.kind === 'p' && b.laid && b.laid.length > 1 && b.align !== 'center' ? [[pg.w, b] as const] : [])));
    const lines = (x: typeof ps) => x.reduce((n, [, b]) => n + b.laid!.length, 0), rag = ps.filter(([, b]) => b.align !== 'both'); if (lines(rag) < 4 || lines(rag) < lines(ps) * 0.6) return null;
    const onLeft = (b: Para) => (b.align === 'end') !== b.rtl, left = lines(rag.filter(([, b]) => onLeft(b))) > lines(rag) / 2, ends: number[] = [], room: number[] = [];
    for (const [w, b] of rag) if (onLeft(b) === left) for (const l of b.laid!) { const d = left ? l.l : w - l.r; ends.push(d - (l.more ?? 0)); if (l.need) room.push(d - l.need); }
    ends.sort((a, b) => a - b); room.sort((a, b) => a - b);
    const under = (v: number[], x: number) => { let a = 0, z = v.length; while (a < z) { const m = (a + z) >> 1; if (v[m] < x) a = m + 1; else z = m; } return a; };
    const against = (x: number) => under(ends, x - 0.3) + room.length - under(room, x + 0.3);
    let best = ends[0], least = Infinity; for (const x of ends) { if (under(ends, x - 0.3) >= least) break; const c = against(x); if (c < least) { least = c; best = x; } }
    const from = room[under(room, best + 0.3) - 1] ?? best - 36;
    return { left, at: (other) => [other, ...[72 / 5.08, 18, 72 / 25.4, 7.2].map((u) => Math.floor((best + 0.3) / u) * u)].find((x) => x < best + 0.3 && against(x) <= least) ?? best - Math.min(0.3, Math.max(0, best - from) / 2) };
  };
  /** Pages in the order they come, parted where their setup changes for good: those before the first, or after the last, of the pages that begin highest,
   *  when two or more share a height of their own — a text under a running head, its notes after it under none. */
  const partsOf = (all: [PageModel, number | null][]): PageModel[][] => {
    const tops = (x: typeof all) => x.map((t) => t[1]).filter((t): t is number => t !== null), pagesOf = (x: typeof all) => x.map((t) => t[0]);
    // (Text that begins where other pages have their running head stands under none: a setup of its own, however few the pages.)
    const head = Math.max(0, ...all.flatMap(([pg]) => pg.furniture.flatMap((f) => (f.top ? [f.base + f.size / 4] : [])))), bare = all.map(([pg, t]) => t !== null && t < head - 1 && !pg.furniture.some((f) => f.top)), free = bare.lastIndexOf(false) + 1, first = bare.indexOf(false);
    if (free && free < all.length) return [...partsOf(all.slice(0, free)), pagesOf(all.slice(free))]; if (first > 0) return [pagesOf(all.slice(0, first)), ...partsOf(all.slice(first))];
    const low = all.length < 4 ? null : share(tops(all), Math.max(2, Math.ceil(all.length * 0.08)), 'low'); if (low === null) return [pagesOf(all)];
    const level = all.flatMap((x, i) => (x[1] !== null && Math.abs(x[1] - low) < 1.5 ? [i] : [])), a = level[0], z = level[level.length - 1] + 1, headed = (x: typeof all) => x.filter(([pg]) => pg.furniture.some((f) => f.top)).length > x.length / 2;
    const own = (x: typeof all) => { const t = share(tops(x), 2, 'low'); return t !== null && Math.abs(t - low) > 3 && (x.length > 3 || headed(x) !== headed(all.slice(a, z))); };
    const from = own(all.slice(0, a)) ? a : 0, to = own(all.slice(z)) ? z : all.length;
    return [all.slice(0, from), all.slice(from, to), all.slice(to)].filter((x) => x.length).map(pagesOf);
  };
  /** How a paragraph is set shows in its lines' edges; where they allow more than one way — ragged lines that chance to end level —, it is set as the
   *  most lines of its kind are. */
  const setAlike = (frames: Frame[], ...kinds: ((b: Para) => string)[]) => {
    // (Where a justified paragraph's lines end, from its page's margin.)
    const edgeOf = (x: (typeof ps)[number]) => median(x.e.slice(0, -1)) + (x.b.rtl ? -x.f.lo : x.f.pg.w - x.f.hi);
    type Way = 'start' | 'end' | 'both'; const level = (xs: number[]) => Math.max(...xs) - Math.min(...xs) <= 1.2;
    const ps = frames.flatMap((f) => f.list.flatMap((b) => (b.kind === 'p' && b.laid && b.laid.length > 1 && b.align !== 'center' && !b.kashida && !b.tabs ? [{ b, f, s: b.laid.map((l) => (b.rtl ? -l.r : l.l)), e: b.laid.map((l) => (b.rtl ? l.l : -l.r)) }] : [])));
    const ways = (x: (typeof ps)[number]): Record<Way, boolean> => { const start = level(x.s.slice(1)), last = x.e.length - 1; return { start, end: level(x.e), both: start && level(x.e.slice(0, -1)) && x.e[last] >= Math.min(...x.e) - 0.6 }; };
    const votes = new Map<string, Map<Way, number>>(), ends = new Map<string, number[]>();
    for (const x of ps) { const w = ways(x), n = x.s.length, said: Way | null = n > 2 && w.both ? 'both' : n > 2 && w.start && !w.end ? 'start' : w.end && !w.start ? 'end' : null; if (said) for (const k of kinds) { const m = votes.get(k(x.b)) ?? votes.set(k(x.b), new Map()).get(k(x.b))!; m.set(said, (m.get(said) ?? 0) + n); } if (said === 'both') for (const k of kinds) (ends.get(k(x.b)) ?? ends.set(k(x.b), []).get(k(x.b))!).push(edgeOf(x)); }
    for (const x of ps) {
      const { b, f } = x, v = [...(kinds.map((k) => votes.get(k(b))).find((m) => !!m) ?? [])].sort((p, q) => q[1] - p[1]); if (!v.length || v[0][1] < 1.5 * (v[1]?.[1] ?? 0)) continue;
      const to = v[0][0], w = ways(x); if (to === b.align || !w[to]) continue;
      // (Justified, its lines end where the others' do.)
      if (to === 'both') { const at = edgeOf(x); if (!kinds.some((k) => ends.get(k(b))?.some((e) => Math.abs(e - at) < 1.3))) continue; }
      const L = f.lo, R = f.pg.w - f.hi, near = (d: number) => (Math.abs(d) < 0.75 ? 0 : d), s = x.s.map((d) => (b.rtl ? R + d : d - L)), e = x.e.map((d) => (b.rtl ? d - L : R + d));
      b.align = to; b.justify = undefined; b.indStart = to === 'end' ? 0 : near(Math.max(0, median(s.slice(1)))); b.firstLine = to === 'end' ? 0 : near(s[0] - b.indStart);
      b.indEnd = to === 'start' ? 0 : near(Math.max(0, Math.min(...(to === 'both' ? e.slice(0, -1) : e))));
    }
  };
  const TYPED = [72 / 25.4, 7.2], round = (v: number) => { for (const u of TYPED) { const x = Math.round(v / u) * u; if (Math.abs(x - v) <= 0.3) return x; } return v; };
  const sizes = new Map<string, PageModel[]>(); for (const pg of told) { const k = `${Math.round(pg.w)}x${Math.round(pg.h)}`; (sizes.get(k) ?? sizes.set(k, []).get(k)!).push(pg); }
  for (const alike of sizes.values()) {
    const pgs = alike, left = (pg: PageModel) => pg.m.left + (pg.m.slack?.[0] ?? 0), right = (pg: PageModel) => pg.m.right + (pg.m.slack?.[1] ?? 0);
    // (A paragraph of one line does not show its line spacing: the paragraph's next to it of the same kind, or the one most of
    // its kind have.)
    const kind = (b: Para) => `${b.tag?.note ? 'n' : ''}${b.tag?.role}|${b.size}|${b.runs.find((r) => r.text.trim())?.bold}`, plain = (b: Para) => `${b.tag?.note ? 'n' : ''}${b.size}`;
    const many = (b: Para) => b.base0 !== undefined && b.base1 !== undefined && b.base0 - b.base1 > 1;
    const seen = new Map<string, number[]>();
    const cols = (pg: PageModel): Block[][] => (pg.regions?.length ? pg.regions.flatMap((r) => r.cols) : [pg.body]);
    // (The notes under columns are as wide as their column, which nothing says: left as they are.)
    const framesOf = (pg: PageModel): Frame[] => (pg.regions?.length ? pg.regions.flatMap((r) => r.cols.map((list, i): Frame => ({ pg, lo: r.edges[i][0], hi: pg.w - r.edges[i][1], list, side: r.edges.length < 2 ? 0 : r.edges[i][0] < r.edges[1 - i][0] ? 1 : 2 })))
      : [{ pg, lo: left(pg), hi: right(pg), list: [...pg.body, ...pg.notes.flatMap((n) => n.paras)], side: 0 }]);
    const lists = pgs.flatMap((pg) => [...cols(pg), pg.notes.flatMap((n) => n.paras)]), inNotes = (list: Block[]) => list[0]?.kind === 'p' && !!list[0].tag?.note;
    // (A browser stands each line on a whole pixel: of entries of one line at one distance some come a pixel nearer than others. They get the places that one distance gives.)
    const stepped = new Set<Block>(), single = (b: Block | undefined): b is Para => b?.kind === 'p' && b.base0 !== undefined && !many(b) && b.laid?.length === 1 && !b.bdr && !b.runs.some((r) => r.art);
    for (const list of lists) for (let i = 0; i < list.length;) {
      const a = list[i]; let z = i + 1; if (!single(a)) { i = z; continue; }
      let lo = Infinity, hi = 0; for (let b = list[z], up = a; single(b) && plain(b) === plain(a); up = b, b = list[++z]) { const d = up.base0! - b.base0!; if (d < 6 || Math.max(hi, d) - Math.min(lo, d) > 0.9) break; lo = Math.min(lo, d); hi = Math.max(hi, d); }
      const row = list.slice(i, z) as Para[], step = (a.base0! - row[row.length - 1].base0!) / (row.length - 1), at = (j: number) => a.base0! - j * step;
      if (row.length > 3 && row.every((b, j) => Math.abs(b.base0! - at(j)) < 0.8)) row.forEach((b, j) => { b.base0 = b.base1 = b.laid![0].base = at(j); if (j) stepped.add(b); });
      i = z;
    }
    const rough = new Map<Para, { k: number; n: number; of: number; by: number }>(), alikes = new Map<string, Para[]>();
    for (const list of lists) for (const b of list) if (b.kind === 'p') {
      b.fixed = undefined; if (b.laid?.length && eastern(b.runs)) { const tall = b.laid.flatMap((l) => { const x = box(l.faces); return x ? [x[0] + x[1]] : []; }); if (tall.length) b.fixed = tall.reduce((x, y) => x + y, 0) / tall.length; }
      const own = linesOf(b); b.lines = own ? count(own.k, own.of, own.n) : undefined; if (own) { rough.set(b, own); const k = kind(b); (alikes.get(k) ?? alikes.set(k, []).get(k)!).push(b); }
      for (const x of b.runs) if (x.art?.fall && x.art.fall - descent(b.runs, b.size) > 0.5) x.art.low = x.art.fall - descent(b.runs, b.size);
    }
    // (One spacing for all of a kind whose own differ by no more than their places are rounded — a printer's dot, a browser's whole pixel: as the lines of one paragraph do —:
    // the mean of all their lines tells it closer than any one of them. A few beside many, off by less than a pixel in all, are as those.)
    const steps = [...rough.values()].filter((x) => x.n > 2).map((x) => x.by), grain = steps.length > 4 ? Math.max(0.1, Math.min(0.8, median(steps) * 1.2)) : 0.8;
    for (const g of alikes.values()) {
      const made: { k: number; n: number; list: Para[] }[] = [];
      for (let rest = g.sort((a, b) => rough.get(a)!.k - rough.get(b)!.k); rest.length;) {
        const half = rest.reduce((n, b) => n + rough.get(b)!.n, 0) / 2; let at = 0; const mid = rough.get(rest.find((b) => (at += rough.get(b)!.n) >= half)!)!.k;
        const near = new Set(rest.filter((b) => { const x = rough.get(b)!; return Math.abs(x.k - mid) <= Math.max(0.003, grain / x.of); }));
        let of = 0, sum = 0, n = 0; for (const b of near) { const x = rough.get(b)!; of += x.of; sum += x.k * x.of; n += x.n; }
        made.push({ k: count(sum / of, of, n), n, list: [...near] }); rest = rest.filter((b) => !near.has(b));
      }
      for (const m of made) for (const b of m.list) {
        const x = rough.get(b)!, as = made.filter((o) => o.n > m.n * 4 && Math.abs(x.k - o.k) <= 0.8 / x.of).sort((o, q) => Math.abs(x.k - o.k) - Math.abs(x.k - q.k))[0]; b.lines = (as ?? m).k;
      }
    }
    if (!tagged) setAlike(pgs.flatMap(framesOf), kind, plain);
    const shown = new Map<string, [number, number]>();
    for (const list of lists) for (const b of list) if (b.kind === 'p' && many(b) && (b.align === 'start' || b.align === 'both')) for (const k of [kind(b), plain(b)]) (shown.get(k) ?? shown.set(k, [0, 0]).get(k)!)[b.align === 'both' ? 1 : 0]++;
    for (const list of lists) for (const b of list) if (b.kind === 'p' && many(b)) for (const k of [kind(b), plain(b)]) (seen.get(k) ?? seen.set(k, []).get(k)!).push(b.pitch);
    const usual = new Map([...seen].map(([k, v]) => [k, share(v, 1, 'most')!]));
    const spoken = new Map<string, Map<number, number>>();
    for (const list of lists) for (const b of list) if (b.kind === 'p' && b.lines) for (const k of [kind(b), plain(b)]) { const m = spoken.get(k) ?? spoken.set(k, new Map()).get(k)!; m.set(b.lines, (m.get(b.lines) ?? 0) + 1); }
    const usualLines = new Map([...spoken].map(([k, m]) => [k, [...m].sort((x, y) => y[1] - x[1])[0][0]]));
    // A verse's rows: its font's own line, and over each the room the page has there — the rows of a table have no line
    // spacing that shows, only their distance.
    for (const list of lists) for (const v of list) {
      if (v.kind !== 'verse' || !v.bases || v.bases.length !== v.rows.length) continue;
      const step = v.bases.slice(1).map((b, i) => v.bases![i] - b); if (step.some((d) => d < 6)) continue;
      const all = v.rows.map((r) => rowBox(r, 1)); if (all.some((x) => !x)) continue; const at = all as [number, number][];
      // (Rows closer than their lines: the spacing is less than one line.)
      const k = Math.min(1, ...step.map((d, i) => (d + 0.3) / (at[i][1] + at[i + 1][0]))); v.lines = k < 1 ? Math.floor(k * 100) / 100 : 1;
      if (v.lines < 0.4) { v.lines = undefined; continue; }
      const now = v.lines === 1 ? at : v.rows.map((r) => rowBox(r, v.lines!)!);
      let off = 0; v.gaps = [0, ...step.map((d, i) => { const g = d - now[i][1] - now[i + 1][0], w = Math.abs(whole(g) - g + off) > 0.75 ? halves(g - off) : whole(g); off += w - g; return w; })];
    }
    // (The room between two notes, where both show their spacing: mostly none.)
    const apart = share(lists.filter(inNotes).flatMap((list) => list.slice(1).flatMap((b, i) => { const a = list[i], x = stand(a), y = stand(b); return a.kind === 'p' && b.kind === 'p' && a.lines && b.lines && x && y ? [x.low - y.top] : []; })), 3, 'most') ?? 0;
    // (A single line set in as its page's paragraphs begin is one of them, not one set in as a whole.)
    const begun = new Map<string, number[]>(); if (!tagged) for (const list of lists) for (const b of list) if (b.kind === 'p' && many(b) && b.firstLine > 3 && b.indStart < 1) for (const k of [kind(b), plain(b)]) (begun.get(k) ?? begun.set(k, []).get(k)!).push(b.firstLine);
    if (!tagged) for (const list of lists) for (const b of list) if (b.kind === 'p' && !many(b) && b.align !== 'center' && b.align !== 'end' && b.indStart > 3 && !b.firstLine && !b.tabs) { const at = begun.get(kind(b)) ?? begun.get(plain(b)) ?? []; if (at.filter((v) => Math.abs(v - b.indStart) < 1).length > 1) { b.firstLine = b.indStart; b.indStart = 0; } }
    for (const list of lists) list.forEach((b, i) => {
      if (b.kind !== 'p' || many(b) || !b.runs.some((r) => r.text.trim())) return;
      const near = [list[i + 1], list[i - 1]].find((x): x is Para => x?.kind === 'p' && many(x) && kind(x) === kind(b));
      b.pitch = near?.pitch ?? usual.get(kind(b)) ?? usual.get(plain(b)) ?? b.pitch;
      if (b.laid) {
        const told = inNotes(list) ? list.map((x, j) => [x, Math.abs(j - i) - (j > i ? 0.5 : 0)] as const).filter((x): x is [Para, number] => x[0].kind === 'p' && many(x[0]) && !!x[0].lines).sort((x, y) => x[1] - y[1])[0]?.[0] : near;
        b.lines = told?.lines ?? usualLines.get(kind(b)) ?? usualLines.get(plain(b)) ?? 1;
        // (Its distance from the paragraph before tells it, where the room between them is known: between two notes. Two notes of
        // one line are taken alike. And nowhere is the room between two paragraphs less than none.)
        const a = list[i - 1], x = lineAt(b, b.laid[0], 1), end = stand(a), y = a?.kind === 'p' && a.laid?.length ? lineAt(a, a.laid[a.laid.length - 1], 1) : null, near1 = (v: number) => (v > 0.988 ? 1 : count(v));
        if (x && end && b.base0 !== undefined) {
          const alone = !told && y && a.kind === 'p' && !many(a) && i === 1, v = alone && y ? (a.base1! - b.base0 - apart) / (y[1] + x[0]) : (end.low - (inNotes(list) ? apart : 0) - b.base0) / x[0];
          // (What a spacing of more than one line adds goes under the text: over its baseline there is one line.)
          const over = b.fixed ? b.lines : Math.min(1, b.lines); if (inNotes(list) ? v > 0.4 && v < 1.3 && Math.abs(Math.min(v, 1) - over) > 0.012 : v > 0.4 && v < over - 0.02) { b.lines = near1(v); if (alone) (a as Para).lines = b.lines; }
        }
      }
      // (Nor whether it is justified: as most of its kind that show it are.)
      const l = b.align === 'start' || b.align === 'both' ? shown.get(kind(b)) ?? shown.get(plain(b)) : undefined; if (l && l[1] > l[0] * 1.5) b.align = 'both'; else if (l && l[0] > l[1] * 1.5 && !b.kashida) b.align = 'start';
    });
    // (Nor does a note of one line show how its text hangs beside the number: as most notes here do.)
    const hung = new Map<string, number>(), first1 = pgs.flatMap((pg) => pg.notes.flatMap((n) => (n.mark && n.paras[0]?.kind === 'p' && n.paras[0].tag ? [n.paras[0]] : [])));
    for (const b of first1) if (many(b)) { const k = `${Math.round(b.indStart * 2) / 2}`; hung.set(k, (hung.get(k) ?? 0) + (Math.abs(b.indStart + b.firstLine) < 1 ? 1 : 0)); }
    const [hang, n1] = [...hung].sort((a, b) => b[1] - a[1])[0] ?? ['0', 0];
    if (n1 >= 3 && n1 > first1.filter(many).length / 2) for (const b of first1) if (!many(b) && !b.indStart && !b.firstLine) { b.indStart = +hang; b.firstLine = -hang; }
    const topOf = (pg: PageModel) => { const ts = (pg.regions?.length ? pg.regions[0].cols : [pg.body]).flatMap((x) => stand(x[0])?.top ?? []); return ts.length ? pg.h - Math.max(...ts) : null; };
    // (Where a page's text ends: the one of its last columns that goes down furthest.)
    const lowest = (pg: PageModel): Block[] => { const at = (x: Block[]) => stand(x[x.length - 1])?.low ?? Infinity; return cols(pg).slice(pg.regions?.length ? -pg.regions[pg.regions.length - 1].cols.length : 0).reduce((a, b) => (at(b) < at(a) ? b : a)); }, lastIn = (pg: PageModel) => lowest(pg).slice(-1)[0] as Block | undefined;
    const lowOf = (pg: PageModel) => { const last = pg.regions?.length ? pg.regions[pg.regions.length - 1].cols : [pg.body], n = pg.notes.flatMap((x) => x.paras), ls = (n.length ? [n] : last).flatMap((x) => stand(x[x.length - 1])?.low ?? []); return ls.length ? Math.min(...ls) : null; };
    for (const pgs of partsOf(alike.map((pg) => [pg, topOf(pg)]))) {
    const few = pgs.length < 3, least = few ? 1 : Math.max(2, Math.ceil(pgs.length * 0.08));
    // (A page of nothing but a table tells no margin: its words stand a cell's room inside it, its rules as far outside.)
    const wordy = tagged ? pgs : pgs.filter((pg) => flowBlocks(pg).reduce((n, b) => n + (b.kind === 'p' && b.runs.some((r) => r.text.trim()) ? b.laid?.length ?? 1 : 0), 0) > 2), say = wordy.length ? wordy : pgs, least1 = say.length < 3 ? 1 : Math.max(2, Math.ceil(say.length * 0.08));
    let L0 = share(say.map(left), least1, 'most'), R0 = share(say.map(right), least1, 'most');
    // (Ragged lines show no edge at their end: of how wide they are, and of the words that found no room there, comes the one they had.)
    const frames = pgs.flatMap(framesOf), ragL = raggedSide(frames.filter((f) => f.side < 2)), rag = ragL?.left ? ragL : raggedSide(frames.filter((f) => f.side !== 1));
    if (rag?.left && R0 !== null) L0 = rag.at(R0); else if (rag && !rag.left && L0 !== null) R0 = rag.at(L0);
    // (Lines too few to say: as wide a margin as on the other side, where they leave it.)
    else if (L0 !== null && R0 === null) R0 = Math.min(L0, ...pgs.map(right)); else if (R0 !== null && L0 === null) L0 = Math.min(R0, ...pgs.map(left));
    // (Where nothing runs over a line, how far the widest goes is no margin: as wide a one as where they start, from where two of them do.)
    const lone = tagged || !frames.length ? [] : frames.flatMap((f) => f.list), short = lone.length > 3 && lone.every((b) => b.kind === 'p' && b.laid?.length === 1), rtl1 = lone.filter((b) => b.kind === 'p' && b.rtl).length > lone.length / 2;
    if (short && L0 !== null && R0 !== null && !frames.some((f) => f.side)) {
      const at = frames.flatMap((f) => f.list.flatMap((b) => (b.kind === 'p' && b.rtl === rtl1 && b.align !== 'center' && b.align !== 'end' ? [rtl1 ? f.pg.w - b.laid![0].r : b.laid![0].l] : []))), near = Math.min(...at.filter((v) => at.filter((o) => Math.abs(o - v) < 1).length > 1));
      if (near < Infinity && !rtl1) { L0 = Math.min(L0, near); R0 = Math.min(L0, R0); } else if (near < Infinity) { R0 = Math.min(R0, near); L0 = Math.min(L0, R0); }
    }
    // (Two margins a hair apart are one: justified lines end where their last letter does. Where a printer has moved the whole page a hair aside — Word's right-to-left
    // pages stand a quarter of a point to the right — it is the one between them, and a typed one tells.)
    if (L0 !== null && R0 !== null && Math.abs(L0 - R0) < 0.6) { const off = (v: number) => Math.min(...TYPED.map((u) => Math.abs(v - Math.round(v / u) * u))), less = Math.min(L0, R0), mid = (L0 + R0) / 2; L0 = R0 = off(mid) < 0.1 && off(mid) < off(less) ? mid : less; }
    // (The top margin: of the values close to the least one pages share, the one most of them have.)
    const tops = pgs.map(topOf).filter((v): v is number => v !== null), top0 = share(tops, least, 'low') ?? (pgs.length > 12 || !tops.length ? null : Math.min(...tops)), T0 = top0 === null ? null : share(tops.filter((v) => v < top0 + 1.5), least, 'most') ?? top0, feet = pgs.map(lowOf).filter((v): v is number => v !== null && v > 12), foot0 = share(feet, least, 'low'), foot1 = !feet.length || (tagged && (foot0 !== null || pgs.length > 12)) ? null : Math.min(...feet), B0 = foot1 !== null && (foot0 === null || foot0 - foot1 < 14) ? foot1 : foot0;
    // (With no tags to say what stands in the text, the page that ends lowest tells how far down it goes: where no two end alike, or by less than a line.)
    if (L0 === null || R0 === null || T0 === null || (B0 === null && !few)) continue;
    // (No higher a bottom margin than the pages' last lines stand: they would not fit.)
    // (How tall a paragraph's first lines come out, and the first of any block.)
    const tall = (b: Para, n: number): number | null => { let h = 0; for (const l of b.laid?.slice(0, n) ?? []) { const x = lineAt(b, l, b.lines ?? 1); if (!x) return null; h += x[0] + x[1]; } return h || null; };
    const firstOf = (b: Block | undefined): number => {
      const at = stand(b); if (!at || !b) return Infinity; if (b.kind === 'verse') return rowBox(b.rows[0], b.lines ?? 1)!.reduce((x, y) => x + y);
      return b.kind === 'grid' ? b.spec.ys[0] - b.spec.ys[1] : tall(b, 1) ?? at.top - at.low;
    };
    // (One page or two show no margin under them: as wide as the others, where their text leaves it; else what it leaves, and under the last page some room.)
    // (What rounding the top margin took of the page's height is given back under it; and a table's rows get room for their rounding and their rules.)
    // (Where any has notes, they stand on it.)
    const noted = tagged ? [] : pgs.filter((pg) => pg.notes.length);
    const L = round(L0), R = round(R0), T = round(T0), spare = tagged ? 0 : Math.max(0, T - T0) + (pgs.some((pg) => cols(pg).some((x) => x[x.length - 1]?.kind === 'grid')) ? 1.5 : 0); let N = few && !noted.length ? Math.min(...pgs.flatMap((pg, i) => { const low = lowOf(pg); return low === null ? [] : [i < pgs.length - 1 && low < T + 22 ? low : Math.max(12, Math.min(T, low - 6))]; }), 72) : Math.min(round(B0!), ...feet.filter((v) => Math.abs(v - B0!) <= 0.5)) - spare;
    // (No notes stand on it: it may lie anywhere between the lowest line of all, which has to fit, and so far down that a line which went to the next page would have had
    // room on its own. One of the other margins, or a typed one, that is clear of both ends; else half way between them.)
    const most = B0 ?? Infinity, need = pgs.flatMap((pg) => { const nx = pages[pages.indexOf(pg) + 1], low = lowOf(pg), b = nx && pgs.includes(nx) ? (nx.regions?.length ? nx.regions[0].cols[0] : nx.body)[0] : undefined;
      // (One line had room there, two that go together had not: the two tell.)
      const n = b?.kind === 'p' && b.laid ? b.laid.length : 1, one = b && low !== null ? low - firstOf(b) : null, two = n > 1 && low !== null ? low - (tall(b as Para, n > 3 ? 2 : n) ?? -Infinity) : Infinity;
      return one === null ? [] : [one >= most - 1 && one < most + 30 && two < most - 1 ? two : one]; }), sent = need.filter((v) => v < most - 1);
    // (Not where a page ended a line or two above though the next line had room there: something else sends lines on, and more room would let them in. Nor where one
    // page alone, far from full, would tell it: a contents, its chapter on a page of its own.)
    if (!tagged && sent.length && !noted.length && !(few && most > Math.max(T, L, R, 72) * 1.5) && need.every((v) => v < most - 1 || v > most + 30)) { const lo = Math.max(...sent), clear = (v: number) => v > lo + 1 && v < most - 1; N = [T, L, R, 72, 72 / 1.27, 90, 54, 36].find((v) => v > 12 && clear(v)) ?? (lo + most) / 2; }
    // (Word keeps the line of the notes' continuation notice free under the notes of every page that has any, whether one goes
    // on or not: the margin itself is lower by it, as the text of the pages with no notes shows, which goes down to it.)
    const bare = pgs.filter((pg) => !pg.notes.length).map((pg) => { const e = lastIn(pg), b = stand(e); return b && e && runsIn(e).flat().some((r) => r.text.trim()) ? b.low + hangs(e) : N; }).filter((v) => v > N - 20 && v < N - 1);
    // (A margin as one types it, twelve points lower — the height Word offers for a line of a height given — is taken for it;
    // else the one nearest under the lowest line.)
    const noticed = !few && pgs.some((pg) => pg.noteSep?.notice), F = Math.min(...bare), margin = round(N - 12), typed = Math.max(...[72 / 25.4, 7.2].map((u) => Math.floor((F + 0.05) / u) * u));
    const B = !noticed ? N : margin !== N - 12 && margin < F + 0.05 ? margin : !bare.length ? N - 1 : F - typed < 2 ? typed : F;
    // The room the notes' separator has under the text, off pages that end in text.
    const under = (pg: PageModel, list = lowest(pg)) => { const a = stand(list[list.length - 1]), n = stand(pg.notes[0]?.paras[0]); return a && n ? a.low - n.top : null; };
    const gaps = pgs.filter((pg) => { const e = lastIn(pg); return !!e && runsIn(e).flat().some((r) => r.text.trim()); }).map((pg) => under(pg)).filter((v): v is number => v !== null && v > 0), bar = gaps.length ? Math.min(13.8, share(gaps, 1, 'low')!) : 0;
    // (An ornament that ends a page with less room under it than a line of the text would have needed is no part of the lines:
    // it hangs from the paragraph over it, where the page has it.)
    for (const pg of pgs) {
      const e = pg.body[pg.body.length - 1], a = e?.kind === 'p' && !e.runs.some((r) => r.text.trim()) ? e.runs.find((r) => r.art?.pic)?.art : undefined, host = pg.body[pg.body.length - 2], at = stand(host), end = stand(e); if (!a || !end || !at || host?.kind !== 'p') continue;
      const room = pg.notes.length ? under(pg) : end.low - B; if (room === null || room > (pg.notes.length ? bar : 0) - 0.5) continue;
      (host.drawn ??= []).push({ pic: a.pic!, dy: at.top - a.y - a.h }); pg.body.pop();
    }
    // (Columns: the left one's end and the right one's start, as most of these pages have them; ragged lines end as those of a whole page do, the
    // two as wide as one another where that fits.)
    const c1 = frames.filter((f) => f.side === 1), c2 = frames.filter((f) => f.side === 2), some = (v: number[]) => share(v, Math.min(2, v.length), 'most'); let I1 = c1.length ? some(c1.map((f) => f.hi)) : null, I2 = c2.length ? some(c2.map((f) => f.lo)) : null;
    { const w = pgs[0].w, a = raggedSide(c1), b = raggedSide(c2); if (a && !a.left && I2 !== null) I1 = a.at(L === R ? I2 : w - (L + w - R - I2)); else if (b?.left && I1 !== null) I2 = b.at(L === R ? I1 : w - (R + w - L - I1)); }
    if (I1 !== null && I2 !== null && Math.abs(I1 - I2) < 0.6) I1 = I2 = Math.max(I1, I2);
    // (A few lines a program let run out of the measure — words it would not part, TeX's «overfull» ones — are not the page's edge: where the others keep
    // to the edges the pages share it is set up as they are, and those lines get as much more room.)
    const beyond = (l: { l: number; r: number }, w: number, lo: number, hi: number) => Math.max(lo - l.l, l.r - (w - hi));
    const strays = (list: Block[], w: number, lo: number, hi: number): boolean => {
      let all = 0, out = 0; for (const b of list) { if (b.kind === 'p' && b.laid) for (const l of b.laid) { all++; if (beyond(l, w, lo, hi) > 2) out++; } else if (b.kind === 'grid' && (b.spec.xs[0] < lo - 8 || b.spec.xs[b.spec.xs.length - 1] > w - hi + 8)) return false; }
      return out > 0 && out * 4 <= all;
    };
    const letOut = (b: Block, w: number, lo: number, hi: number) => { if (b.kind !== 'p' || b.align !== 'start' || !b.laid) return; const out = Math.max(...b.laid.map((l) => (b.rtl ? lo - l.l : l.r - (w - hi)))); if (out > 2 && b.indEnd > -out) b.indEnd = -out - 0.4; };
    // (The room between two such paragraphs is told by all of them, not by each: a browser's whole pixels put one a little nearer than the next, and five of them are no whole points.)
    const between = new Map<string, [Block, number][]>();
    for (const list of lists) list.forEach((b, i) => {
      const a = list[i - 1]; if (a?.kind !== 'p' || b.kind !== 'p') return; const x = stand(a), y = stand(b); if (!x || !y) return; const gap = x.low - y.top, k = `${kind(a)}>${kind(b)}`;
      if (stepped.has(b)) fair.set(b, exact(gap)); else (between.get(k) ?? between.set(k, []).get(k)!).push([b, gap]);
    });
    for (const g of between.values()) {
      const mid = median(g.map((x) => x[1])), near = g.filter((x) => Math.abs(x[1] - mid) <= 0.8); if (near.length < 3 || near.length * 2 < g.length) continue;
      const gap = exact(near.reduce((n, x) => n + x[1], 0) / near.length); for (const [b] of near) fair.set(b, gap);
    }
    for (const pg of pgs) if (pg.regions?.length) {
      const fs = framesOf(pg), edge = (f: Frame): [number, number] => [f.side === 2 ? I2! : L, f.side === 1 ? I1! : R], t = topOf(pg);
      if (fs.some((f) => f.side && (I1 === null || I2 === null || I1 + I2 < pg.w + 5)) || fs.some((f) => (f.lo < edge(f)[0] - 2 || f.hi < edge(f)[1] - 2) && !strays(f.list, pg.w, ...edge(f))) || (t !== null && t < T - 12)) continue;
      for (const f of fs) {
        const [lo, hi] = edge(f), dl = f.lo - lo, dr = f.hi - hi;
        for (const b of f.list) {
          if ((Math.abs(dl) > 0.4 || Math.abs(dr) > 0.4) && !(b.kind === 'p' && b.align === 'center' && b.laid?.length && b.laid.every((x) => Math.abs((x.l + x.r) / 2 - (lo + pg.w - hi) / 2) < 1.5))) { setIn(b, b.rtl ? dr : dl); if (b.kind === 'p' && (b.align !== 'start' || b.indEnd > 0)) b.indEnd += b.rtl ? dl : dr; }
          if (!tagged && b.kind === 'p' && b.laid?.length === 1 && !b.tabs && b.align !== 'center' && pg.w - lo - hi - b.indStart - b.firstLine - b.indEnd - b.laid[0].r + b.laid[0].l - (b.laid[0].more ?? 0) < 1) { if (b.align === 'end') b.indStart -= 2; else b.indEnd -= 2; }
          if (dl < -2 || dr < -2) letOut(b, pg.w, lo, hi);
        }
      }
      pg.m = { top: T, bottom: B, left: L, right: R, header: 6, footer: 6, slack: [0, 0] }; pg.setup = true;
      let at: number | null = pg.h - T;
      for (const rg of pg.regions) {
        rg.edges = rg.edges.map((e, i, all): [number, number] => (all.length < 2 ? [L, pg.w - R] : e[0] < all[1 - i][0] ? [L, pg.w - I1!] : [I2!, pg.w - R]));
        const feet: number[] = []; for (const list of rg.cols) { const x = stand(list[0]); if (at !== null && x) list[0].before = whole(at - x.top); const low = place(list, at); if (low !== null) feet.push(low); }
        at = feet.length ? Math.min(...feet) : null;
      }
    }
    for (const pg of pgs) {
      if (pg.regions?.length) continue;
      const l = left(pg), r = right(pg), whole1 = [...pg.body, ...pg.notesRaw, ...pg.notes.flatMap((n) => n.paras)];
      if ((l < L - 2 || r < R - 2) && (tagged || !strays(whole1, pg.w, L, R))) continue;
      // (A paragraph of one line shows its line spacing at a page's top: by how far under the margin it stands, if under one line.)
      const b0 = pg.body[0], x0 = b0?.kind === 'p' && b0.laid?.length === 1 && b0.lines ? box(b0.laid[0].faces) : null, k0 = x0 ? count((pg.h - (b0 as Para).base0! - T) / x0[0]) : 0;
      if (k0 > 0.8 && k0 <= 1) (b0 as Para).lines = k0;
      const dl = l - L, dr = r - R, first = pg.body[0];
      const t = first && topOf(pg);
      if (t !== null && t !== undefined && t < T - 12) continue;
      if (Math.abs(dl) > 0.4 || Math.abs(dr) > 0.4) for (const b of whole1) {
        // (Ragged lines end where they do, whatever the page's widest; what stands in the middle of the measure needs no indents to.)
        if (b.kind === 'p' && b.align === 'center' && b.laid?.length && b.laid.every((x) => Math.abs((x.l + x.r) / 2 - (L + pg.w - R) / 2) < 1.5)) continue;
        setIn(b, b.rtl ? dr : dl); if (b.kind === 'p' && (b.align !== 'start' || b.indEnd > 0)) b.indEnd += b.rtl ? dl : dr;
      }
      if (dl < -2 || dr < -2) for (const b of whole1) letOut(b, pg.w, L, R);
      if (first && (first.before < 0.5 || (t !== null && t !== undefined))) first.before = Math.max(0, whole((t ?? pg.m.top) - T));
      // (A line that fills its measure to a hair — a contents entry, its dots typed — has that hair to spare: reckoned anew, its letters might want it.)
      if (!tagged) for (const b of whole1) if (b.kind === 'p' && b.laid?.length === 1 && !b.tabs && b.align !== 'center' && pg.w - L - R - b.indStart - b.firstLine - b.indEnd - b.laid[0].r + b.laid[0].l - (b.laid[0].more ?? 0) < 1) { if (b.align === 'end') b.indStart -= 2; else b.indEnd -= 2; }
      // (Ragged lines set in at their end too, as a quotation's: words that would have had room in the page's measure went to the next line. As
      // far in as at the start where that fits every line.)
      if (!tagged) for (const b of [...pg.body, ...pg.notes.flatMap((n) => n.paras)]) {
        if (b.kind !== 'p' || b.align !== 'start' || b.tabs || !b.laid || b.laid.length < 3) continue;
        const side = b.rtl ? L : R, far = (l: { l: number; r: number }) => (b.rtl ? l.l : pg.w - l.r), most = Math.min(...b.laid.map((l) => far(l) - (l.more ?? 0))), least = Math.max(...b.laid.map((l) => (l.need ? far(l) - l.need : 0)));
        if (least > side + b.indEnd + 1 && most > least + 0.2) b.indEnd = Math.max(0, ([(b.rtl ? R : L) + b.indStart, side + b.indStart].find((x) => x > least && x < most + 0.15) ?? most - Math.min(0.3, (most - least) / 2)) - side);
      }
      pg.m = { top: T, bottom: B, left: L, right: R, header: 6, footer: 6, slack: [0, 0] }; pg.setup = true;
      place(pg.body, pg.h - T); for (const n of pg.notes) place(n.paras, null);
    }
    // Where a page ends though what comes next had room there, its writer ended it: Word must be told. What it would have had to
    // put there: the next paragraph's first line — these documents let a line stand alone —, a verse's first row, a title with the
    // same of what follows it; and as much of the notes these call for. (The notes start a separator under the text: as near
    // as any come, and no more than a plain line of twelve points.)
    // (What the page prints round notes that go on stands on these edges, whatever line Word gives it.)
    for (const pg of pgs) {
      if (!tagged && bar && pg.notes.length) pg.noteSep ??= {};
      const x = pg.noteSep; if (!x || !pg.setup) continue; if (bar) x.bar = bar;
      const n = stand(pg.notes[0]?.paras[0]), inset = (at: [number, number, number], side: 'l' | 'r') => (side === 'l' ? at[1] - L : pg.w - R - at[2]);
      if (x.contAt && n) x.contBy = [x.contAt[0] - n.top, inset(x.contAt, 'r')]; if (x.noticeAt) x.noticeBy = [x.noticeAt[0] - pg.m.bottom, inset(x.noticeAt, 'l')]; if (noticed) x.under = N - B;
    }
    // The room left under a page's last block, and the height a paragraph's first lines need of it. (On a page with no notes only
    // what a spacing of more than one line adds to the last of them may hang under the margin.)
    // (A page in columns ends with its last column and begins with its first; its notes stand under both.)
    const endOf = (pg: PageModel) => (pg.regions?.length ? pg.regions[pg.regions.length - 1].cols.slice(-1)[0] : pg.body), startOf = (pg: PageModel) => (pg.regions?.length ? pg.regions[0].cols[0] : pg.body);
    const roomIn = (pg: PageModel, list = endOf(pg)): number | null => { const end = stand(list[list.length - 1]), foot = end && (pg.notes.length ? under(pg, list) : end.low - pg.m.bottom); return foot && foot - (pg.notes.length ? bar : 0); };
    const kept = (pg: PageModel, b: Block | undefined, n = 1, by = 0.5) => { const h = n > 1 ? tall(b as Para, n) ?? Infinity : firstOf(b); return pg.notes.length ? h + 2 : h - hangs(b, n) + by; };
    const el = (b: Block | undefined) => (b?.kind === 'p' ? b.tag?.el : undefined), restOf = (pg: PageModel) => (pg.notes[0]?.num < 0 ? pg.notes[0].paras : []);
    const turns = pages.flatMap((nx, k) => { const pg = pages[k - 1]; return pg?.setup && nx.setup && pgs.includes(pg) && pgs.includes(nx) ? [[pg, nx, k] as const] : []; });
    // Whether a paragraph may leave a line of its own alone at a page's foot or head (Word's widow and orphan control): one that
    // does may, though not where its writer ended the page inside it.
    for (const [pg, nx, k] of turns) for (const [la, lb, before, after] of [[pg.body, nx.body, pages[k - 2]?.body, pages[k + 1]?.body], [pg.notes[pg.notes.length - 1]?.paras ?? [], restOf(nx), [], []]]) {
      const a = la[la.length - 1], b = lb[0]; if (a?.kind !== 'p' || b?.kind !== 'p' || el(a) !== el(b) || (el(a) === undefined && (la !== pg.body || !runsOver(a, b)))) continue;
      const lone = (a.laid?.length === 1 && !(la.length === 1 && before?.length && el(before[before.length - 1]) === el(a))) || (b.laid?.length === 1 && !(lb.length === 1 && after?.length && el(after[0]) === el(a)));
      const room = la === pg.body ? roomIn(pg) : 0; if (room === null || !lone || (room > kept(pg, b) && !b.runs.some((x) => x.note !== undefined))) continue;
      a.widow = b.widow = false;
    }
    // (A column with no room left for what the next begins with runs on into it. One its writer ended there, or that text across the page follows, keeps its break.)
    for (const pg of pgs) {
      const rg = pg.regions?.[pg.regions.length - 1], next = rg?.cols[1]?.[0], room = pg.setup && rg && next ? roomIn(pg, rg.cols[0]) : null; if (!rg || !next || room === null) continue;
      const n = next.kind === 'p' && next.laid ? next.laid.length : 1, m = n > 3 ? 2 : n;
      rg.on = room < kept(pg, next, m) || !Number.isFinite(kept(pg, next)); if (rg.on && room > kept(pg, next) && next.kind === 'p') next.widow = true;
    }
    let slack = Infinity;
    // (The size most of the pages' lines have.)
    const sizes = new Map<number, number>(); if (!tagged) for (const pg of pgs) for (const b of flowBlocks(pg)) if (b.kind === 'p' && b.laid) sizes.set(b.size, (sizes.get(b.size) ?? 0) + b.laid.length);
    const textSize = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
    for (const [pg, nx] of turns) {
      const list = startOf(nx), a = endOf(pg).slice(-1)[0], first = list[0], room = roomIn(pg); if (!first || room === null || (el(a) !== undefined && el(a) === el(first))) continue;
      let need = 0, last = 0, i = 0; const on: Block[] = [];
      for (; list[i]; i++) {
        const b = list[i]; need += last + b.before; last = firstOf(b); on.push(b);
        if (b.kind !== 'p' || b.tag?.head === undefined) break;
      }
      // (With the first line of each note called for on the lines that would come over: a run that joins a line to the one
      // before begins it.)
      const end = on[on.length - 1], upTo = (b: Block, n: number) => { let at = 1; return b.kind === 'p' ? b.runs.filter((r) => { if (r.lj || r.br) at++; return at <= n; }) : runsIn(b).flat(); };
      const over = (n: number) => {
        const calls = new Set([...on.slice(0, -1).flatMap(runsIn).flat(), ...upTo(end, n)].map((r) => r.note)); let more = 0;
        for (const x of nx.notes) if (calls.has(x.num)) more += (more || pg.notes.length ? 0 : bar) + firstOf(x.paras[0]);
        return need + more + (more ? (n > 1 ? tall(end as Para, n) ?? Infinity : last) + 2 : kept(pg, end, n, -0.3));
      };
      // (With an inch of white over its first line and no tags to tell of it, a page begins by itself: Word leaves out the room over a paragraph that the page before sent on.)
      // (Notes that stay in the text stand at the page's foot however early the text over them ends: the room over them tells.)
      const foot = tagged || pg.notes.length ? [] : endOf(pg), at = foot.length ? textSize * 0.95 : 0, white = Math.max(0, ...foot.map((x, j) => (j && x.kind === 'p' && foot.slice(j).every((y) => y.kind === 'p' && y.size < at) ? x.before : 0)));
      nx.fresh = Math.max(room, white) > over(1) || (!tagged && first.before > 72);
      // (Or its first line had room there, and not as many of its lines as go together where none may stand alone — two, or
      // all three: that is what sent it on.)
      const n = end.kind === 'p' && end.laid ? end.laid.length : 1, m = n > 3 ? 2 : n;
      if (nx.fresh && end.kind === 'p' && m > 1 && tall(end, m) && end.widow !== false && room < over(m)) { end.widow = true; nx.fresh = false; }
      // (A stanza, an address: more of its lines had room, and not all. In a page with no tags to tell its writer's mind it is kept whole.)
      else if (nx.fresh && !tagged && on.length === 1 && end.kind === 'p' && n > m && n <= 8 && tall(end, n) && room < over(n)) { end.together = true; nx.fresh = false; }
      if (!nx.fresh) slack = Math.min(slack, (end.kind !== 'p' ? over(1) : end.together ? over(n) : m > 1 && end.widow ? over(m) : over(1)) - 2 - room);
    }
    // (What was given to the last rows of a table under the text must not let a line in that the page sent on: half way between the two.)
    if (noted.length && spare > (slack + spare) / 2) for (const pg of pgs) if (pg.setup) pg.m.bottom += spare - Math.max(0, (slack + spare) / 2);
    }
  }
}
/** Word 2007 and 2010 tag the part of a paragraph on each page as a paragraph of its own. Two are one when the first ends with
 *  a full line, as only a line with another after it is, and the second begins where the paragraph's other lines do, not
 *  where its first would — or, where none is set in, the first stops short of a sentence's end: the second takes its name. */
function sameParas(pages: PageModel[]): void {
  const kind = (b: Para) => `${b.tag!.role}|${!!b.tag!.note}|${b.tag!.head}|${Math.round(b.size * 2)}`, start = (b: Para, l: { l: number; r: number }) => (b.rtl ? -l.r : l.l), end = (b: Para, l: { l: number; r: number }) => (b.rtl ? -l.l : l.r);
  const paras = (pg: PageModel) => [pg.body, ...pg.notes.map((n) => n.paras)].flat().filter((b): b is Para => b.kind === 'p' && !!b.tag && !!b.laid?.length);
  const setIn = new Map<string, [number, number]>();
  for (const pg of pages) for (const b of paras(pg)) if (b.laid!.length > 1) { const v = setIn.get(kind(b)) ?? setIn.set(kind(b), [0, 0]).get(kind(b))!; v[1]++; if (Math.abs(b.firstLine) > 5) v[0]++; }
  for (let k = 0; k + 1 < pages.length; k++) {
    const p = pages[k], q = pages[k + 1], rest = q.notes[0]?.id && q.notes[0].num < 0 ? q.notes[0].paras[0] : undefined;
    for (const [a, b] of [[p.body[p.body.length - 1], q.body[0]], [p.notes[p.notes.length - 1]?.paras.slice(-1)[0], rest]]) {
      if (a?.kind !== 'p' || b?.kind !== 'p' || !a.tag || !b.tag || !a.laid?.length || !b.laid?.length || a.tag.el === b.tag.el || a.rtl !== b.rtl || kind(a) !== kind(b) || a.align === 'center' || b.align === 'center' || a.align === 'end' || b.lead !== undefined) continue;
      const la = a.laid, lb = b.laid, full = paras(p).filter((x) => !!x.tag!.note === !!a.tag!.note && x.rtl === a.rtl && x.align === 'both').flatMap((x) => x.laid!.slice(0, -1).map((l) => end(x, l)));
      if (!full.length || Math.abs(end(a, la[la.length - 1]) - median(full)) > 2) continue;
      const own = la.length > 1 ? la.slice(1).map((l) => start(a, l)) : lb.slice(1).map((l) => start(b, l)); if (!own.length || Math.abs(start(b, lb[0]) - median(own)) > 2) continue;
      const v = setIn.get(kind(a)), t = a.runs.map((x) => x.text).join('');
      if (/[.!?\u061f\u06d4][\s)\]»"\u201d]*$/.test(t) && !(v && v[0] > v[1] / 2)) continue;
      b.tag = { ...b.tag, el: a.tag.el, item: a.tag.item };
    }
  }
}
/** The pictures that hang from the rest of a paragraph the page before begins, put in the rest's first line: what is told of a
 *  paragraph itself is lost, or hangs a page too early, once the two are one (see mergeAcrossPages). */
function pinPics(pages: PageModel[]): void {
  for (let k = 1; k < pages.length; k++) {
    const a = pages[k - 1].body[pages[k - 1].body.length - 1], b = pages[k].body[0];
    if (b?.kind !== 'p' || !b.drawn || !b.runs.length || a?.kind !== 'p' || !b.tag || a.tag?.el !== b.tag.el) continue;
    const pins = b.drawn.map(({ pic, dy }): Run => ({ text: '', font: b.runs[0].font, size: b.runs[0].size, bold: false, italic: false, color: '000000', rtl: b.rtl, sup: false, hangs: dy, art: { text: '', l: pic.x, r: pic.x + pic.w, y: 0, h: pic.h, font: '', color: '000000', bold: false, art: true, pic: Object.assign(pic, { drop: 0 }) } }));
    b.runs.splice(1, 0, ...pins); delete b.drawn;
  }
}
/** The notes the file's tags tell apart, made whole: the rest of a note, at the head of the next page's notes, goes to
 *  the note; and each is known by a number of its own in the document (a page's note 1 and the next page's meet when a
 *  paragraph runs over). */
function wholeNotes(pages: PageModel[]): void {
  let last: { n: Note; page: number } | null = null; let seq = 10000; // (well over any number a page prints)
  const ends = new Map<PageModel, Block[]>();
  const all = (pg: PageModel) => flowBlocks(pg).flatMap(runsIn).flat(), digits = (r: Run | undefined) => { const m = r && noteDigits(r); return m ? toInt(m[1]) : undefined; }, says = (n: Note) => { const m = n.id ? /\p{Nd}+/u.exec(n.mark?.text ?? '') : null; return n.id ? m && toInt(m[0]) : n.num; };
  // (A note called where its page has no room left for it is printed on the next, over that page's own: it goes to the page that calls it.)
  const late = (bf: PageModel, pg: PageModel): Note[] => {
    const here = new Set(all(pg).map((r) => r.note)), open = all(bf).filter((r) => r.note === undefined && (r.sup || r.raise) && !r.art), out: Note[] = []; let prev = bf.notes[bf.notes.length - 1];
    // (A page that holds nothing else, the document's last: small paragraphs, each under the number of one of them.)
    if (!pg.notes.length && prev && !pg.tagged && pg.body.length && !pg.regions?.length && pg.body.every((b) => b.kind === 'p' && b.size < median(flowBlocks(bf).map((x) => x.size)) * 0.97)) {
      const led = pg.body.flatMap((b) => { const m = /^\s*[([]?([0-9\u0660-\u0669\u06F0-\u06F9]{1,3})(?![0-9\u0660-\u0669\u06F0-\u06F9])/.exec((b as Para).runs.map((r) => r.text).join('')); return m ? [toInt(m[1])] : []; }), from = says(prev);
      if (led.length === pg.body.length && led.every((n, i) => (from === null || n === from + 1 + i) && open.some((r) => digits(r) === n))) { pg.notes = splitNotes(pg.body); pg.body = []; pg.cont = pg.ranOver = pg.spent = true; pg.pics = pg.pics.filter((x) => !(x.h <= 3 && x.w < pg.w * 0.5)); }
    }
    // (Under a sign this page calls nothing by, it stood there as the rest of a note.)
    const n0 = pg.notes[0], signed = n0 && !n0.id && n0.num < 0 && !n0.sign ? splitNotes(n0.paras, open.flatMap((r) => { const m = !digits(r) && SIGN.exec(r.text); return m ? [m[1]] : []; })) : [];
    if (signed[0]?.sign) pg.notes.splice(0, 1, ...signed.map((n) => ({ ...n, num: -1 })));
    for (const n of pg.notes.slice(pg.notes[0]?.num < 0 && !pg.notes[0].sign ? 1 : 0)) {
      const no = says(n), at = here.has(n.num) || (n.num < 0 && !n.sign) || (!n.sign && no === null) || (prev && !n.sign && !prev.sign && says(prev) !== null && says(prev)! + 1 !== no) ? -1 : open.findIndex((r) => (n.sign ? SIGN.exec(r.text)?.[1] === n.sign : digits(r) === no));
      if (at < 0) break; if (n.id || n.num < 0) n.num = ++seq; open[at].note = n.num; if (n.sign) open[at].sign = true; open.splice(0, at + 1); out.push(n); prev = n;
    }
    pg.notes = pg.notes.filter((n) => !out.includes(n)); return out;
  };
  pages.forEach((pg, k) => {
    const held = k && !p2d.printed && (!pages[k - 1].notes.length || realNotes(pages[k - 1])) ? late(pages[k - 1], pg) : [];
    // (No tags: what stands over the page's first note, the page before having notes and this one's others all called.)
    const [n0, ...rest] = pg.notes;
    // (Or one whose own page is not in the file, or shows none that is known, where all others here are called: they are notes all the same.)
    const lost = !!n0 && !n0.id && n0.num < 0 && !(k && realNotes(pages[k - 1])) && rest.length > 0 && !NOTE_SIGN.test(n0.paras[0]?.kind === 'p' ? n0.paras[0].runs.map((r) => r.text).join('') : '*') && n0.paras.every((p) => p.size < rest[0].paras[0].size * 1.05) && realNotes({ ...pg, notes: rest });
    if (p2d.printed && (lost || (n0 && !n0.id && n0.num < 0 && k && realNotes(pages[k - 1]) && (!rest.length || realNotes({ ...pg, notes: rest }))))) { n0.num = ++seq; callNotes(pg); return; }
    if (lost) { pg.notes = rest; pg.notesTold = true; ends.set(pg, n0.paras); }
    // (To be edited: that is the rest of the note that ends the page before, where its last line is full or its sentence not at an end.)
    const before = k ? pages[k - 1] : undefined, open = before?.notes[before.notes.length - 1], a0 = open?.paras[open.paras.length - 1], b0 = n0?.paras[0];
    if (!p2d.printed && n0 && !n0.id && n0.num < 0 && before && open && a0?.kind === 'p' && b0?.kind === 'p' && a0.rtl === b0.rtl && Math.abs(a0.size - b0.size) < 0.6 && realNotes(before) && (!rest.length || realNotes({ ...pg, notes: rest }))) {
      const lines = before.notes.flatMap((n) => n.paras.flatMap((p) => (p.kind === 'p' ? p.laid ?? [] : []))), end = (l: { l: number; r: number }) => (a0.rtl ? -l.l : l.r), low = a0.laid?.[a0.laid.length - 1];
      if (!END_PUNCT.test(a0.runs.map((r) => r.text).join('')) || (low && end(low) > Math.max(...lines.map(end)) - a0.size * 3)) { goOn(a0, b0); open.paras.push(...n0.paras.slice(1)); pg.notes = rest; if (!rest.length) pg.notesRaw = []; }
      // (Or another paragraph of that note, where this page has notes of its own under it.)
      else if ((rest.length || held.length) && !NOTE_SIGN.test(b0.runs.map((r) => r.text).join(''))) { open.paras.push(...n0.paras); pg.notes = rest; if (!rest.length) pg.notesRaw = []; }
    }
    const own = new Map<number, number>(), told = pg.notes.length > 0 && pg.notes.every((n) => n.id);
    pg.notes = pg.notes.filter((n) => {
      if (!n.id) return true;
      const to = last?.n.paras ?? [], a = to[to.length - 1], b = n.paras[0];
      const same = a?.kind === 'p' && b?.kind === 'p' ? a.tag?.el === b.tag?.el : a?.kind === 'verse' && b?.kind === 'verse' && a.tag?.cell?.table === b.tag?.cell?.table;
      // (The rest of the note before: its own paragraph going on, or another where that note was told by its mark. One that
      // begins with a mark, though none that is known, or an endnote after a footnote, is no rest of anything.)
      const marked = !!b?.tag?.lbl || (b?.kind === 'p' && !!b.runs.find((r) => r.text.trim())?.sup);
      if (n.num < 0 && last && last.page === k - 1 && !p2d.printed && (same || (last.n.mark && !marked && !a?.tag?.end === !b?.tag?.end))) {
        if (a?.kind === 'p' && b?.kind === 'p' && a.tag?.el === b.tag?.el) goOn(a, n.paras.shift() as Para);
        else if (a?.kind === 'verse' && b?.kind === 'verse' && a.tag?.cell?.table === b.tag?.cell?.table && a.rows[0].length === b.rows[0].length) { joinVerse(a, b); n.paras.shift(); }
        to.push(...n.paras); last.page = k; return false;
      }
      seq++; if (n.num >= 0 && !own.has(n.num)) own.set(n.num, seq); n.num = seq; last = { n, page: k }; return true;
    });
    if (own.size) for (const b of flowBlocks(pg)) for (const runs of runsIn(b)) for (const r of runs) if (r.note !== undefined && own.has(r.note)) r.note = own.get(r.note);
    if (held.length) { before!.notes.push(...held); if (held[0].id) before!.notesTold = true; if (!pg.notes.length) { pg.notesRaw = []; last = { n: held[held.length - 1], page: k }; } }
    if (told) pg.notesTold = true;
  });
  // (The rule over a page's notes is Word's own once they are its footnotes; left as a picture, it stayed there when the text over it grew.)
  for (const pg of pages) { const at = pg.notesBox?.top; if (at !== undefined && (realNotes(pg) || (!pg.notes.length && !pg.notesRaw.length))) pg.pics = pg.pics.filter((x) => { const its = x.h <= 8 && x.w < pg.w * 0.5 && Math.abs(x.y + x.h / 2 - at) < 3; if (its && x.h > 3 && !pg.tagged) (pg.noteSep ??= {}).pic = x; return !its; }); }
  // (When every rest is with its note: what is set in a page's flow before that would lose the rests found after.)
  for (const pg of pages) {
    // (What stays in the page's flow is what no number in its text calls — a note whose own page is not in the file — not
    // the whole page's notes because of it; and nothing of a note that went to the page before.)
    if (!pg.notesTold) continue;
    if (p2d.printed) { callNotes(pg); pg.notesRaw = []; continue; }
    const refs = new Set(flowBlocks(pg).flatMap(runsIn).flat().map((r) => r.note));
    const lone = pg.notes.filter((n) => !refs.has(n.num)); pg.notes = pg.notes.filter((n) => refs.has(n.num));
    for (const n of lone) if (n.mark && n.paras[0]?.kind === 'p') n.paras[0].runs.unshift({ ...n.mark, text: `${n.mark.text} `, note: undefined });
    pg.notesRaw = [...(ends.get(pg) ?? []), ...lone.flatMap((n) => n.paras)];
  }
}
/** Whether a tagged file's footnotes start again at 1 on every page, by the numbers it prints: more of its pages begin
 *  with 1 than go on from the last number of the page before. (Read before a page break's paragraphs are joined, which
 *  takes a note to the page before.) */
function notesAnew(pages: PageModel[]): boolean {
  let last = 0, on = 0, anew = 0;
  for (const pg of pages) { const n = pg.notes.filter((x) => x.id && x.num >= 0 && !x.sign).map((x) => x.num); if (!n.length) continue; if (last && n[0] === 1) anew++; else if (last && n[0] === last + 1) on++; last = n[n.length - 1]; }
  return anew >= on;
}
/** «As printed»: what the page's text does not call — the rest of a note from the page before, a note whose number is not there — is a note
 *  of the page all the same, at its place among them: called by a mark nobody sees, right after the note before it, or first on the page. */
function callNotes(pg: PageModel): void {
  const all = flowBlocks(pg).flatMap(runsIn), refs = new Set(all.flat().map((r) => r.note)); let prev: number | undefined;
  for (const n of pg.notes) {
    if (!refs.has(n.num)) {
      const p = n.paras[0]; n.rest = true; if (n.mark && p?.kind === 'p') p.runs.unshift({ ...n.mark, text: `${n.mark.text} `, note: undefined });
      const list = prev === undefined ? undefined : all.find((rs) => rs.some((r) => r.note === prev)), look = list?.[0] ?? all.flat().find((r) => r.text.trim());
      const call: Run = { font: 'Times New Roman', size: 10, bold: false, italic: false, color: '000000', rtl: false, ...(look ? { font: look.font, fk: look.fk, size: look.size } : {}), text: '', sup: false, note: n.num, rest: true };
      if (list) list.splice(list.findIndex((r) => r.note === prev) + 1, 0, call); else (pg.opening ??= []).push(call);
    }
    prev = n.num;
  }
}
/** «As printed»: a note whose number is not the one Word counts it by — the page's notes before it are text, or the page passes over a
 *  number — has it written as the page does. */
function numbersSaid(pages: PageModel[]): void {
  let n = 0, said = 0;
  for (const pg of pages) {
    if (notesRestart) n = 0; if (!realNotes(pg)) continue;
    for (const x of pg.notes) {
      const m = !x.rest && !x.sign && x.mark ? /[0-9\u0660-\u0669\u06f0-\u06f9]+/.exec(x.mark.text) : null; if (!m) continue;
      if (toInt(m[0]) === n + 1) { n++; continue; }
      x.sign = x.mark!.text.trim(); said++; for (const runs of flowBlocks(pg).flatMap(runsIn)) for (const r of runs) if (r.note === x.num) r.sign = true;
    }
  }
}
/** A verse table's rest, from the next page, joined to it. */
function joinVerse(a: Verse, b: Verse): void {
  // (A row the page's end cut: one row.)
  const cut = a.ends !== undefined && a.ends === b.tag?.cell?.row ? 1 : 0, last = a.rows[a.rows.length - 1];
  if (cut) b.rows[0].forEach((more, c) => { if (more.length) last[c].push(last[c].some((r) => r.text.trim()) ? { ...more[0], lj: true } : more[0], ...more.slice(1)); });
  a.ends = b.ends; a.rows.push(...b.rows.slice(cut)); a.exts?.push(...(b.exts ?? []).slice(cut)); const { gaps } = a; gaps?.push(...b.rows.map((_r, i) => (i ? b.gaps?.[i] : undefined) ?? gaps[1] ?? b.gaps?.[1] ?? 0).slice(cut));
  if (a.edges && b.edges) a.edges = a.edges.map((v, i) => (i % 2 ? Math.min : Math.max)(v, b.edges![i]));
}
/** The table of the file's a block is of, and the row the first or the last of its rows is. */
const tableOf = (b?: Block) => (b && b.kind !== 'p' ? b.tag?.cell?.table : undefined);
const rowOf = (g: Grid, i: number) => g.spec.rows[i]?.flatMap((c) => c.lines.flat()).find((p) => p.tag?.cell)?.tag!.cell!.row;
/** A verse's rows as a ruled table's: the same table may look like the one on this page and like the other on the next. */
function asGrid(v: Verse, like: Grid): Grid | null {
  const n = like.colW.length; if (v.rows.some((r) => r.length !== n)) return null;
  const line = v.pitch, ys = [0]; for (let i = 0; i < v.rows.length; i++) ys.push(ys[i] - line);
  const cell = (k: number, i: number): GridCell => ({ c0: k, span: 1, lines: i || !v.tag ? [] : [[{ tag: v.tag } as Piece]] });
  return { ...like, header: undefined, heads: undefined, tag: v.tag, rows: v.rows.map((r) => (like.rtl ? [...r].reverse() : r)), rowH: v.rows.map(() => line), pitch: line, size: v.size,
    cells: v.rows.map(() => like.colW.map((_w, k) => ({ ...(like.cells.flat().find((c, j) => c.span === 1 && like.spec.rows.flat()[j].c0 === k) ?? { align: 'start' as const, vcenter: false }), span: 1, vmerge: undefined, vcenter: false, pitch: line }))),
    spec: { ...like.spec, ys, rows: v.rows.map((_r, i) => like.colW.map((_w, k) => cell(k, i))), ...(like.spec.rules ? { rules: ys.map(() => false) } : {}) } };
}
/** A table's rows from the next page put to it, where the file says both are of one table — or, where it says nothing, the next page goes on
 *  over the same columns, its first rows the same again (those once, for Word to repeat) or no head of its own over them. A row the page's
 *  end cut is made whole. (`left`: the room the page had under the first part, which a row that may be cut would have begun in.) */
function joinGrid(a: Grid, b: Grid, left = 0): boolean {
  if (a.rtl !== b.rtl || a.colW.length !== b.colW.length || a.colW.some((w, i) => Math.abs(w - b.colW[i]) > 3) || !a.spec.rules !== !b.spec.rules) return false;
  const told = !!a.tag && !!b.tag, n = a.rows.length, said = (g: Grid, i: number) => g.rows[i].map((c) => c.map((r) => r.text).join('').replace(/\s+/g, ' ').trim()).join('\t');
  let h = 0; while (h < Math.min(n, b.rows.length, a.heads ?? 4) && said(a, h).trim() && said(a, h) === said(b, h) && (!told || !rowOf(b, h) || rowOf(b, h) === rowOf(a, h))) h++;
  const head = (g: Grid, i: number) => { const rs = g.rows[i]?.flat().filter((r) => r.text.trim()) ?? []; return rs.length > 0 && rs.every((r) => r.bold); };
  if (h === b.rows.length || (!told && !h && (Math.abs(a.spec.xs[0] - b.spec.xs[0]) > 2 || (head(b, 0) && !head(b, 1))))) return false;
  const row = told ? rowOf(a, n - 1) : undefined, cut = row !== undefined && row === rowOf(b, h) && b.spec.rows[h].every((c) => a.spec.rows[n - 1].some((x) => x.c0 === c.c0 && x.span === c.span));
  if (cut) b.spec.rows[h].forEach((c, k) => {
    const i = a.spec.rows[n - 1].findIndex((x) => x.c0 === c.c0), own = a.rows[n - 1][i], more = b.rows[h][k], to = a.spec.rows[n - 1][i];
    // (The words go on within their paragraph, or are a paragraph of their own under it.)
    const el = c.lines.flat().find((p) => p.tag)?.tag?.el, on = !!el && to.lines.some((l) => l[0]?.tag?.el === el);
    if (more.length) { if (own.some((r) => r.text.trim())) more[0] = { ...more[0], ...(on ? { lj: true, br: undefined } : { br: true, lj: undefined }) }; own.push(...more); if (!a.cells[n - 1][i].vmerge) a.cells[n - 1][i].pitch ||= b.cells[h][k].pitch; }
    to.lines.push(...c.lines);
  });
  const from = h + (cut ? 1 : 0), rules = a.spec.rules, inner = rules ? [...rules.slice(h + 1, -1), ...b.spec.rules!.slice(h + 1, -1)] : [];
  if (a.room && b.room) a.room = [Math.min(a.room[0], b.room[0]), Math.min(a.room[1], b.room[1])];
  if (cut) a.whole = false; else if (a.whole === undefined && left > (b.room?.[0] ?? 0) + Math.max(...b.cells[h].map((c) => c.pitch), b.size * 1.2)) a.whole = true;
  a.heads ??= h; if (cut) a.rowH[n - 1] = 0; a.rows.push(...b.rows.slice(from)); a.cells.push(...b.cells.slice(from)); a.rowH.push(...b.rowH.slice(from));
  for (const x of b.rowH.slice(from)) a.spec.ys.push(a.spec.ys[a.spec.ys.length - 1] - x);
  a.spec.rows.push(...b.spec.rows.slice(from));
  // (Between the two, a rule where most rows have one between them.)
  rules?.splice(-1, 1, ...(cut ? [] : [inner.filter(Boolean).length * 2 > inner.length]), ...b.spec.rules!.slice(h + 1));
  return true;
}
/** A paragraph's rest, from the next page, joined to it. */
function goOn(a: Para, b: Para): void {
  if (b.runs.length) a.runs.push({ ...b.runs[0], lj: !b.runs[0].br }, ...b.runs.slice(1));
  // (One line at a page's foot says nothing of the paragraph's setting; its longer part does.)
  if (a.align !== 'both' && b.align === 'both') { a.align = 'both'; a.kashida ||= b.kashida; }
  if (b.stretch) a.stretch = [...(a.stretch ?? []), ...b.stretch];
  // (Nor of where its other lines begin and how far apart they stand.)
  a.widow ??= b.widow;
  if (a.laid?.length === 1 && b.laid && b.laid.length > 1) {
    const sa = a.rtl ? -a.laid[0].r : a.laid[0].l, sb = b.rtl ? -b.laid[1].r : b.laid[1].l;
    a.indStart = b.indStart; a.indEnd = b.indEnd; a.firstLine = sa - sb; a.lines = b.lines; a.pitch = b.pitch;
  }
}
/** The lines at a page's head that stand in its middle by chance, for they begin where those of the paragraph before the page's end do (`off`: how much further in the text's
 *  edge is there): set as those are. */
function midByChance(last: Para, first: Para, off: number): void {
  if (first.align !== 'center' || last.align === 'center' || last.rtl !== first.rtl || !first.laid?.length || !last.laid?.length) return;
  const at = (l: { l: number; r: number }) => (last.rtl ? l.r : l.l), edge = at(last.laid[last.laid.length - 1]) + off; if (first.laid.some((l) => Math.abs(at(l) - edge) > 1.5)) return;
  first.align = last.align; first.indStart = Math.max(last.lead ?? 0, last.indStart); first.indEnd = last.indEnd; first.firstLine = 0;
}
/** Whether a paragraph no tag tells of goes on in the one after a page's or a column's end. */
function runsOver(last: Para, first: Para): boolean {
  const lt = last.runs.map((r) => r.text).join('').trimEnd(), ft = first.runs.map((r) => r.text).join('').trimStart(), end = lt.slice(-400); // (a paragraph over a hundred pages is looked at by its end, not all over again at each)
  if (!lt || !ft || END_PUNCT.test(end) || LIST_MARK.test(ft)) return false;
  // (A list's item goes on only in lines that begin where its text does.)
  const item = LIST_MARK.test(lt); if (item && !(Math.max(last.lead ?? 0, last.indStart) > 3 && Math.abs(first.indStart + first.firstLine - Math.max(last.lead ?? 0, last.indStart)) < 2)) return false;
  // (A contents entry, a form's line: words, a row of dots and a number.)
  if (last.toc || first.toc || DOTS.test(end) || DOTS.test(ft)) return false;
  if (last.rtl !== first.rtl || Math.abs(last.size - first.size) > last.size * 0.1 || last.align === 'center' || first.align === 'center') return false;
  if ((!item && first.firstLine > first.size * 0.6) || lt.length < 40) return false;
  // (Latin, Greek, Cyrillic go on with a small letter; scripts without case — Arabic, CJK — go on when the page
  // before ends mid-sentence, a word or a comma.)
  const caseless = !/[\p{Lu}\p{Ll}]/u.test(ft.slice(0, 1));
  return /^\p{Ll}/u.test(ft) || (caseless && /\p{L}/u.test(ft.slice(0, 1)));
}
const flowBlocks = (pg: PageModel): Block[] => [...pg.body, ...(pg.regions ?? []).flatMap((r) => r.cols.flat())];

function mergeAcrossPages(pages: PageModel[]): void {
  // (A page whose leading lines end the column region the page before ends in: those lines in that region's columns.)
  for (let k = 0; k < pages.length; k++) {
    const b = pages[k], lc = b.leadCols; if (!lc) continue; delete b.leadCols;
    const a = k > 0 ? pages[k - 1] : null; const last = a?.regions?.[a.regions.length - 1];
    if (!a || !last || (last.cols.length < 2 && !last.flow) || b.regions?.length || b.placed?.length || b.vert) continue;
    const rest = b.body.slice(lc.n);
    b.regions = [lc.region, ...(rest.length ? [{ cols: [rest], edges: [[b.m.left, b.w - b.m.right]] as [number, number][] }] : [])]; b.body = [];
    if ((globalThis as { krDebugP2D?: boolean }).krDebugP2D) console.warn('P2D lead-columns', k + 1, lc.n, lc.region.flow ? 'flow' : 'two');
  }
  for (const pg of pages) for (const r of pg.regions ?? []) {
    if (!r.on || r.cols.length !== 2) continue; const [x, y] = r.cols, last = x[x.length - 1], first = y[0], k = last?.kind === 'p' && last.rtl ? 1 : 0;
    if (last?.kind === 'p' && first?.kind === 'p' && !last.tag) midByChance(last, first, r.edges[1][k] - r.edges[0][k]);
    if (last?.kind === 'p' && first?.kind === 'p' && (last.tag && first.tag ? last.tag.el === first.tag.el : runsOver(last, first))) { goOn(last, first); last.base1 = first.base1; y.shift(); }
    r.cols = [[...x, ...y]]; r.flow = true;
  }
  // (A page in columns ends with its last region's last column's last paragraph; a page whose text begins in a region
  // begins with its first column's first.)
  const lastOf = (pg: PageModel): { list: Block[] } | null => { const r = pg.regions?.filter((x) => !x.foot).pop(); if (r) { const c = r.cols[r.cols.length - 1]; return c?.length ? { list: c } : null; } return pg.body.length ? { list: pg.body } : null; };
  const firstOf = (pg: PageModel): { list: Block[] } | null => { const r = pg.regions?.[0]; if (r) { const c = r.cols[0]; return c?.length ? { list: c } : null; } return pg.body.length ? { list: pg.body } : null; };
  const floor = Math.min(...pages.flatMap((pg) => pg.low ?? []));
  const under = (pg: PageModel, g: Grid) => (pg.notes.length || pg.regions?.length ? 0 : g.spec.ys[g.spec.ys.length - 1] - pg.m.bottom);
  // (A paragraph longer than a page leaves that page empty: the next page goes on from the last that has text.)
  for (let k = 0, from = 0; k + 1 < pages.length; k++) {
    if (!pages[k].spent) from = k;
    const a = pages[from], b = pages[k + 1];
    if (a.placed?.length || b.placed?.length || a.vert || b.vert || (a.notesRaw.length && !realNotes(a))) continue;
    const la = lastOf(a), fb = firstOf(b); if (!la || !fb || (!p2d.printed && headWords(pages, k + 1))) continue;
    const last = la.list[la.list.length - 1], first = fb.list[0];
    // (Where the file says which paragraph each is, that settles it.)
    if (last?.tag && first?.tag) {
      const table = !!tableOf(last) && tableOf(last) === tableOf(first), same = last.kind === 'p' && first.kind === 'p' ? last.tag.el === first.tag.el : table && (last.kind === 'grid' || (last.kind === 'verse' && first.kind === 'verse' && last.rows[0].length === first.rows[0].length));
      if (!same) continue;
      if (p2d.printed) { if (first.kind === 'p') first.part = true; continue; }
      const moved = new Set(runsIn(first).flat().map((r) => r.note).filter((n) => n !== undefined)), begun = first.kind === 'p' ? undefined : runsIn(first).flat().find((r) => r.text.trim()); if (begun) begun.begins = k + 1;
      if (last.kind === 'grid') { const g = first.kind === 'verse' ? asGrid(first, last) : first.kind === 'grid' ? first : null; if (!g || !joinGrid(last, g, under(a, last))) continue; }
      a.notes.push(...b.notes.filter((n) => moved.has(n.num))); b.notes = b.notes.filter((n) => !moved.has(n.num)); if (!b.notes.length && !b.notesTold) b.notesRaw = [];
      if (last.kind === 'p') { const at = last.runs.length; goOn(last, first as Para); if (last.runs[at]) last.runs[at].begins = k + 1; } else if (last.kind === 'verse') joinVerse(last, first as Verse);
      fb.list.shift(); b.cont = b.ranOver = true; b.spent = !flowBlocks(b).length && !b.notesRaw.length; continue;
    }
    // (Where it says nothing: the same first rows again at a page's head, over the same columns, after a page the table filled.)
    if (last?.kind === 'grid' && first?.kind === 'grid' && !p2d.printed && a.low !== undefined && a.low - floor <= 1.5 * (a.lowPitch ?? 14) + median(last.rowH) && !runsIn(first).flat().some((r) => r.note !== undefined) && joinGrid(last, first, under(a, last))) {
      fb.list.shift(); b.cont = b.ranOver = true; b.spent = !flowBlocks(b).length && !b.notesRaw.length; continue;
    }
    if (!last || !first || last.kind !== 'p' || first.kind !== 'p' || !last.runs.length || !first.runs.length) continue;
    midByChance(last, first, last.rtl ? b.w - b.m.right - (a.w - a.m.right) : b.m.left - a.m.left);
    if (!runsOver(last, first)) continue;
    if (p2d.printed) { first.part = true; continue; }
    // (A note whose number goes over with the words goes with them: Word's footnote is written where its number is, and
    // the page it leaves would print it in its flow, its number nowhere. Not when the page before has a note of that number.)
    const moved = new Set(first.runs.filter((r) => r.note !== undefined).map((r) => r.note!));
    if (moved.size && (!realNotes(b) || a.notes.some((n) => moved.has(n.num)))) continue;
    if (moved.size) { a.notes.push(...b.notes.filter((n) => moved.has(n.num))); b.notes = b.notes.filter((n) => !moved.has(n.num)); if (!b.notes.length && !b.notesTold) b.notesRaw = []; }
    first.runs[0] = { ...first.runs[0], lj: true, br: false, begins: k + 1 };
    goOn(last, first);
    fb.list.shift(); b.cont = b.ranOver = true; b.spent = !flowBlocks(b).length && !b.notesRaw.length;
    if ((globalThis as { krDebugP2D?: boolean }).krDebugP2D) console.warn('P2D cross-page', k + 1, last.runs.slice(-first.runs.length - 1)[0]?.text.slice(-30), '|', first.runs[0].text.slice(0, 30));
  }
}

/** For a document to edit: where the pages simply ran full — the page's lowest line within a line and a half of the
 *  lowest the document's pages reach — the text goes on with no page break (Word finds its own pages); a page that ends
 *  visibly early (a chapter's end) keeps its break. Pages whose margins differ by a little (under 12 pt) take the
 *  first's, the indents keeping their text where it was: one geometry, no needless section changes. */
/** A tagged page a chapter begins on: its title first, or under a line of its own in the middle («Foreword by», and then whose). */
function opens(pg: PageModel): boolean {
  const top = flowBlocks(pg).slice(0, 3); if (!top[0]?.tag) return false;
  const title = top.find((x) => !(x.kind === 'p' && x.align === 'center' && x.tag?.head === undefined));
  return title?.kind === 'p' && title.tag?.head !== undefined && title.tag.head <= 1;
}
/** How long a tagged page's full lines are, by those — three or more — that start and end where the page's text does. */
function measure(pg: PageModel): number | null {
  const ls = pg.body.flatMap((b) => (b.kind === 'p' ? b.laid ?? [] : [])); if (ls.length < 3) return null;
  const l = Math.min(...ls.map((x) => x.l)), r = Math.max(...ls.map((x) => x.r));
  return ls.filter((x) => x.l - l < 2 && r - x.r < 2).length >= 3 ? r - l : null;
}
function flowPages(pages: PageModel[]): void {
  const lows = pages.filter((p) => p.low !== undefined && !p.placed?.length && !p.vert).map((p) => p.low!);
  if (lows.length < 2) return;
  const floor = Math.min(...lows);
  // (Notes stand at a page's foot however early its text ends: more than a few lines of white over them, and it is the text that tells.)
  const endOf = (p: PageModel) => (p.notesBox && p.bodyBottom && p.bodyBottom - p.h + p.notesBox.top > Math.max(72, 5 * (p.lowPitch ?? 14)) ? p.bodyBottom : p.low!);
  // (Pages that all begin with a line of one large size at one height, a size nothing lower on them has, begin by themselves however full: slides.)
  const head = (pg: PageModel) => { const [x, ...rest] = flowBlocks(pg); return x?.kind === 'p' && !x.tag && x.base0 !== undefined && !rest.some((y) => y.kind === 'p' && y.size > x.size * 0.95) && rest.some((y) => y.kind === 'p' && y.size < x.size * 0.8) ? x : null; };
  const heads = pages.map(head), at0 = (x: Para, k: number) => pages[k].h - x.base0!, like = heads.flatMap((x, k) => (x && heads.filter((y, j) => y && Math.abs(y.size - x.size) < 0.6 && Math.abs(at0(y, j) - at0(x, k)) < 3).length >= Math.max(3, pages.length * 0.75) ? [x] : []));
  // (Do the document's titles start pages, or do most stand down one? One that then heads a page came there by itself.)
  let top = 0, down = 0;
  pages.forEach((pg, k) => flowBlocks(pg).forEach((x, i, all) => { const is = (y?: Block) => y?.kind === 'p' && y.tag?.head !== undefined && y.tag.head <= 1; if (!is(x) || is(all[i - 1])) return; if (i || pg.ranOver) down++; else if (k) top++; }));
  for (let k = 0; k + 1 < pages.length; k++) {
    const a = pages[k], b = pages[k + 1];
    if (a.low === undefined || a.placed?.length || b.placed?.length || a.vert || b.vert || a.w !== b.w || a.h !== b.h) continue;
    // (A page its writer left empty is one all the same, however full the page before.)
    if (!flowBlocks(b).length && !b.notesRaw.length && !b.notes.length && (!b.pics.length || !b.ranOver)) continue;
    // (A page that begins with a chart begins by itself, the chart at its place on it.)
    if (!b.ranOver && (chartRoom(flowBlocks(b)[0]) || headWords(pages, k + 1) || like.includes(flowBlocks(b)[0] as Para))) continue;
    // (Where every page ends well above its foot — slides — none is full, and each begins by itself.)
    const early = floor > b.h * 0.25;
    if (!early && endOf(a) - floor <= 1.5 * (a.lowPitch ?? 14)) b.cont = true;
    // (A page whose first lines went to the paragraph they end: its next block follows them, title or not.)
    // (Tagged pages: a chapter's title keeps its page break however full the page before is, where titles have one; anything else goes on from a
    // page that ends less than a third of the page early — a verse or a note that found no room there.)
    if (b.ranOver) continue;
    // (Nor from one whose lines are of another length: a section set in narrower margins starts and ends its pages.)
    const wa = measure(a), wb = measure(b), other = !!wa && !!wb && Math.abs(wa - wb) > 12;
    if (!flowBlocks(b)[0]?.tag && a.setup && b.setup && b.fresh !== undefined) b.cont = !b.fresh && !other && !early;
    else if (flowBlocks(b)[0]?.tag) b.cont = opens(b) && top >= down ? false : b.fresh !== undefined ? !b.fresh && !early : b.cont || (!other && !early && endOf(a) - floor < b.h / 3);
  }
  for (let k = 1; k < pages.length; k++) {
    const a = pages[k - 1], b = pages[k];
    if (!b.cont || a.w !== b.w || a.h !== b.h || (a.setup && b.setup)) continue;
    const dl = b.m.left - a.m.left, dr = b.m.right - a.m.right;
    if (Math.abs(dl) >= 12 || Math.abs(dr) >= 12) continue;
    const sl = (b.m.slack?.[0] ?? 0) + dl, sr = (b.m.slack?.[1] ?? 0) + dr;
    if (sl < -0.5 || sr < -0.5) continue;
    b.m = { ...b.m, left: a.m.left, right: a.m.right, top: a.m.top, bottom: Math.min(a.m.bottom, b.m.bottom), slack: [sl, sr] };
  }
}

/** What stands behind or over a page's text and not on the others the text runs on over — a coloured ground, a drawing of its own — goes into the text, by words in
 *  the page's middle, at its place on the page. (One head part serves all the pages that run on from its section's first, and the page a section ends on.) */
function ownDrawings(pages: PageModel[]): void {
  const starts = new Map<number, [Run[], Run]>(), said = (x: TextBox) => x.runs.map((r) => r.text).join('').trim();
  for (const pg of pages) for (const b of flowBlocks(pg)) if (b.kind === 'p') for (const r of b.runs) if (r.begins !== undefined && !starts.has(r.begins)) starts.set(r.begins, [b.runs, r]);
  const at = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.w - b.w), Math.abs(a.h - b.h)) < 1.5;
  for (let i = 0, n = 0; i < pages.length; i = n) {
    n = i + 1; while (n < pages.length && pages[n].cont) n++;
    const run = pages.slice(i, n); if (n - i < 2 || !run.some((p) => p.pics.length || p.boxes?.length)) continue;
    // (On every page, or on every other one where they are numbered: the section's odd and even heads. Its first may have neither head nor foot: see Section.first.)
    const told = run.every((p) => p.furniture.some((f) => f.num)), bare = !run[0].furniture.length && !run[0].pics.length && !run[0].boxes?.length;
    const common = (k: number, has: (p: PageModel) => boolean) => [1, 2].some((step) => (step === 1 || told) && run.every((p, j) => (j - k) % step !== 0 || (bare && !j) || has(p)));
    run.forEach((pg, k) => {
      const twin = (p: Pic) => (q: PageModel) => q.pics.find((x) => at(x, p) && (x.png === p.png || Math.min(p.w, p.h) <= 3));
      const pics = pg.pics.filter((p) => !common(k, (q) => !!twin(p)(q))), boxes = (pg.boxes ?? []).filter((x) => !common(k, (q) => !!q.boxes?.some((y) => at(x, y) && said(x) === said(y))));
      if (!pics.length && !boxes.length) return;
      const words: [Run[], Run][] = [], see = (runs: Run[], from?: Run) => { for (const r of from ? runs.slice(runs.indexOf(from)) : runs) { if (r.begins !== undefined && r !== from) return; if (r.text.trim() && !r.art && r.note === undefined) words.push([runs, r]); } };
      const begun = starts.get(i + k); if (begun) see(...begun);
      for (const b of flowBlocks(pg)) if (b.kind === 'p' && !b.toc) see(b.runs);
      const host = words[words.length >> 1]; if (!host) return;
      const [runs, r] = host, pic = pics[0]; runs.splice(runs.indexOf(r) + 1, 0, { text: '', font: r.font, fk: r.fk, size: r.size, bold: false, italic: false, color: '000000', rtl: r.rtl, sup: false, page: { pics, boxes }, art: { text: '', l: pic?.x ?? 0, r: pic?.x ?? 0, y: 0, h: r.size, font: '', color: '000000', bold: false, art: true, ...(pic ? { pic: Object.assign(pic, { drop: 0 }) } : {}) } });
      pg.pics = pg.pics.filter((p) => !pics.includes(p)); if (boxes.length) pg.boxes = pg.boxes!.filter((x) => !boxes.includes(x));
    });
  }
}

/** The kind of justification each right-to-left paragraph had. One whose own lines tell little (a single line, or lines
 *  that had no room to fill) goes with the paragraphs of its size about it. */
function settleJustify(pages: PageModel[]): void {
  const by = new Map<number, Para[]>();
  const see = (bs: Block[]) => { for (const b of bs) if (b.kind === 'p' && b.rtl && b.align === 'both' && b.runs.some((r) => r.text.trim())) { const k = Math.round(b.size * 2); by.set(k, [...(by.get(k) ?? []), b]); } };
  for (const pg of pages) for (const bs of [pg.body, ...(pg.regions ?? []).flatMap((r) => r.cols), pg.notes.flatMap((n) => n.paras)]) see(bs);
  for (const ps of by.values()) ps.forEach((p, i) => {
    let own = p.stretch ?? [], k = own.filter((s) => s.runs.length || s.room > 1.5).length > 1 ? justifyOf(own) : null;
    for (let d = 1; !k && d <= 8 && (i - d >= 0 || i + d < ps.length); d++) { own = [...own, ...(ps[i - d]?.stretch ?? []), ...(ps[i + d]?.stretch ?? [])]; if (own.filter((s) => s.runs.length || s.room > 1.5).length > 2) k = justifyOf(own); }
    if (k && k !== 'both') p.justify = k;
  });
}

const CJK = /[　-鿿豈-﫿＀-￯]/;
/** East Asian letters. Word sets a line of a font made for them three tenths taller than the font says (as its code pages tell it), a line of any other font not:
 *  the lines of a paragraph that has any are given their height in points, four fifths of it over the baseline whatever the font — save where it has letters
 *  of quite different sizes, which one height would cut. */
const EASTERN = /[\u1100-\u11ff\u3000-\u30ff\u3130-\u318f\u31f0-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/, eastern = (runs: Run[]) => { const z = runs.filter((r) => r.text.trim() && !r.art && !r.sup).map((r) => r.size); return runs.some((r) => EASTERN.test(r.text)) && !runs.some((r) => r.art && r.art.h > r.size) && Math.max(...z) <= Math.min(...z) * 1.2; };
/** How far a line of Chinese or Japanese may stand out of its measure: by the comma or the full stop it ends with, which Word and LibreOffice let
 *  hang there (whether this one does, nobody can tell: without it in the measure the paragraph breaks the same). */
const hung = (l: Line): number => { let last: Piece | undefined; if (l.rtl) return 0; for (const p of l.pieces) if (p.text.trim() && (!last || p.r > last.r)) last = p; return last && /[\u3001\u3002\uff0c\uff0e]$/.test(last.text.trimEnd()) ? Math.min(last.h, last.r - last.l) : 0; };
/** The lines of a paragraph to edit made one text: where a line joins the one before, a space — none between CJK
 *  characters — and a word broken by a hyphen at the line's end whole again, when it reads as one word: a small
 *  letter on both sides, no digit or capital at the joint, and the document never writing it with its hyphen
 *  inside a line (a soft hyphen always goes). The place stays one where Word may break the word. */
function joinLines(pages: PageModel[]): void {
  const plain = new Map<string, number>(), hyph = new Map<string, number>();
  const count = (t: string) => { for (const m of t.matchAll(/\p{L}+(?:-\p{L}+)*/gu)) { const w = m[0].toLowerCase(); if (w.includes('-')) { hyph.set(w, (hyph.get(w) ?? 0) + 1); for (const part of [w.replace(/-/g, '')]) plain.set(part, (plain.get(part) ?? 0)); } else plain.set(w, (plain.get(w) ?? 0) + 1); } };
  const lists: Run[][] = [];
  for (const pg of pages) eachRunList(pg, (runs) => { if (runs.some((r) => r.lj)) lists.push(runs); for (const r of runs) count(r.text.replace(/\u00ad/g, '')); });
  for (const runs of lists) for (let i = 1; i < runs.length; i++) {
    const r = runs[i]; if (!r.lj) continue; r.lj = undefined;
    let j = i - 1; while (j > 0 && !runs[j].text && !runs[j].art) j--;
    // (A sign kept as a picture is a word like another, at the end of a line or at the start of the next.)
    const prev = runs[j]; if (r.art && !r.text && /\S$/.test(prev.text) && !CJK.test(prev.text.slice(-1))) { prev.text += ' '; if (prev.kText !== undefined) prev.kText += ' '; continue; }
    const a = prev.art && !prev.text ? '\ufffc' : prev.text, b = r.text;
    if (!a || !b) continue;
    // (A place where the word may be broken, and where it was: a browser writes the sign for it and the hyphen it draws. The word is whole
    // again, and may be broken there still.)
    const soft = /\u00ad+[\u2010-]?\s*$/.exec(a); if (soft) { prev.text = `${a.slice(0, soft.index)}\u00ad`; r.text = b.replace(/^\s+/, ''); continue; }
    const m = /(\p{L}+)[-\u2010]\s*$/u.exec(a);
    // (No Arabic word is broken by a hyphen: a dash there with its space after it is one the author typed.)
    if (m && /\p{Script=Arabic}[-\u2010]\s+$/u.test(a)) { r.text = b.replace(/^\s+/, ''); continue; }
    if (m) {
      const left = m[1], right = (/^\s*(\p{L}+)/u.exec(b) ?? [])[1];
      if (right && /^\p{Ll}/u.test(right) && /\p{Ll}$/u.test(left) && !/\d/.test(left + right)) {
        const joined = (left + right).toLowerCase(), withH = `${left}-${right}`.toLowerCase();
        if ((hyph.get(withH) ?? 0) === 0 || (plain.get(joined) ?? 0) > 0) { prev.text = `${a.slice(0, m.index + left.length)}\u00ad`; r.text = b.replace(/^\s+/, ''); continue; }
      }
      // (A compound broken at its own hyphen: the hyphen stays, no space after it.)
      prev.text = a.replace(/\s+$/, ''); r.text = b.replace(/^\s+/, ''); continue;
    }
    if (/\s$/.test(a) || /^\s/.test(b)) continue;
    if (CJK.test(a.slice(-1)) || CJK.test(b[0])) continue;
    // (The words as the page stretched them, where they are the ones written, part there too.)
    r.text = ' ' + b; if (r.kText !== undefined) r.kText = ' ' + r.kText;
  }
}

/** «As printed»: each line of a paragraph ends where the page ends it, in a line break, with the space there is between its last word and
 *  the next line's first before it — none between CJK characters, none after a word's hyphen. */
function breakLines(pages: PageModel[]): void {
  const lines = (runs: Run[], tiny: boolean) => {
    for (let i = 1; i < runs.length; i++) {
      const r = runs[i]; if (!r.lj && !r.br) continue; r.lj = undefined; r.br = true;
      let j = i - 1; while (j > 0 && !runs[j].text && !runs[j].art) j--;
      const prev = runs[j], lead = /^\s+/.exec(r.text)?.[0].length ?? 0; if (lead) { r.text = r.text.slice(lead); if (r.kText !== undefined) r.kText = r.kText.replace(/^\s+/, ''); }
      const a = prev.art ? '\ufffc' : prev.text.replace(/\u00ad+([-\u2010]?)\s*$/, (_m, h: string) => h || '-'); if (!prev.art) prev.text = a;
      if (!a || CJK.test(a.slice(-1)) || CJK.test(r.text[0] ?? '') || /[\p{L}\p{N}][-\u2010]$/u.test(a)) continue;
      // (Where a line is not stretched it stands by its end or its middle: the space there takes as good as no room.)
      if (tiny && !prev.art) { prev.text = a.trimEnd(); if (prev.kText !== undefined) prev.kText = prev.kText.trimEnd(); }
      if (tiny || prev.art) { runs.splice(i, 0, { ...prev, art: undefined, note: undefined, br: undefined, tab: undefined, kText: undefined, u: undefined, strike: undefined, shd: undefined, text: ' ', ...(tiny ? { size: 1 } : {}) }); i++; }
      else if (!/\s$/.test(a)) { prev.text += ' '; if (prev.kText !== undefined) prev.kText += ' '; }
    }
  };
  const block = (b: Block) => { if (b.kind === 'p') lines(b.runs, b.align === 'center' || b.align === 'end'); else b.rows.forEach((row, i) => row.forEach((c, k) => lines(c, b.kind === 'grid' && b.cells[i][k].align !== 'start' && b.cells[i][k].align !== 'both'))); };
  for (const pg of pages) for (const b of [...flowBlocks(pg), ...pg.notesRaw, ...pg.notes.flatMap((n) => n.paras)]) block(b);
}

/** The document's outline (its bookmarks): each entry's title, depth (1 for the top) and page (0-based, or -1). */
/** The language of a document's words, as Word asks for it: one for its East Asian letters, one for those written from the right, one for all others. By the file's own
 *  word (`told`) for its kind, by the letters for the other two; the last only as the file says. Word checks the spelling by it, and picks the letters' forms. */
function langsOf(pages: PageModel[], told?: string): { val?: string; eastAsia?: string; bidi?: string } | undefined {
  const kinds = { arabic: /[\u0621-\u064a]/g, persian: /[\u067e\u0686\u0698\u06af]/g, urdu: /[\u0679\u0688\u0691\u06ba\u06d2]/g, hebrew: /[\u05d0-\u05ea]/g, kana: /[\u3041-\u30ff]/g, hangul: /[\uac00-\ud7a3]/g, han: /[\u4e00-\u9fff]/g, plain: /[这们国时会个来对说为]/g, full: /[這們國時會個來對說為]/g };
  const n = Object.fromEntries(Object.keys(kinds).map((k) => [k, 0])) as Record<keyof typeof kinds, number>; let read = 0;
  for (const pg of pages) { if (read > 60000) break; eachRunList(pg, (runs) => { for (const r of runs) { read += r.text.length; for (const k in kinds) n[k as keyof typeof kinds] += r.text.match(kinds[k as keyof typeof kinds])?.length ?? 0; } }); }
  const land: Record<string, string> = { ar: 'ar-SA', fa: 'fa-IR', ur: 'ur-PK', he: 'he-IL', zh: 'zh-CN', ja: 'ja-JP', ko: 'ko-KR', en: 'en-US', fr: 'fr-FR', de: 'de-DE', es: 'es-ES', it: 'it-IT', pt: 'pt-PT', nl: 'nl-NL', tr: 'tr-TR', ru: 'ru-RU', id: 'id-ID', ms: 'ms-MY', sv: 'sv-SE', pl: 'pl-PL' };
  const own = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(told ?? '') ? told! : '', main = own.slice(0, own.indexOf('-') < 0 ? undefined : own.indexOf('-')).toLowerCase(), tag = land[own.toLowerCase()] ?? own;
  const right = /^(ar|fa|ur|he|yi|ps|ckb|ug|sd|syr|dv)$/.test(main), east = /^(zh|ja|ko)$/.test(main), arabic = n.arabic + n.persian + n.urdu;
  const bidi = right ? tag : n.hebrew > arabic ? 'he-IL' : !arabic ? undefined : n.urdu > arabic * 0.01 ? 'ur-PK' : n.persian > arabic * 0.01 ? 'fa-IR' : 'ar-SA';
  const eastAsia = east ? tag : n.hangul > n.kana + n.han * 0.2 ? 'ko-KR' : n.kana > n.han * 0.05 ? 'ja-JP' : !n.han ? undefined : n.full > n.plain ? 'zh-TW' : 'zh-CN', val = right || east ? undefined : tag || undefined;
  return val || eastAsia || bidi ? { val, eastAsia, bidi } : undefined;
}
async function readOutline(doc: import('pdfjs-dist').PDFDocumentProxy): Promise<{ title: string; depth: number; page: number }[]> {
  const out: { title: string; depth: number; page: number }[] = [];
  const items = await doc.getOutline(); if (!items) return out;
  const walk = async (list: typeof items, depth: number) => {
    for (const it of list) {
      if (out.length > 2000) return;
      let page = -1;
      try { const d = typeof it.dest === 'string' ? await doc.getDestination(it.dest) : it.dest; if (Array.isArray(d) && d[0] && typeof d[0] === 'object') page = await doc.getPageIndex(d[0] as Parameters<typeof doc.getPageIndex>[0]); else if (Array.isArray(d) && typeof d[0] === 'number') page = d[0]; } catch { /* no page */ }
      out.push({ title: it.title, depth, page });
      if (it.items?.length) await walk(it.items, depth + 1);
    }
  };
  await walk(items, 1);
  return out;
}

/** Lists of a document to edit, as numbering.xml has them: each list's levels (filled in when the document is
 *  written — see structure). */
type ListDef = { fmt: string; text: string; start: number; left: number; hanging: number; font?: string; color?: string; lang?: string }[];
const writerLists: ListDef[] = [];

/** A document to edit gets the structure its pages show: headings — named by the document's outline when it has
 *  one, else told by their size and weight beside the text's — as Title and Heading 1–3, and lists — a bullet
 *  (a glyph, a symbol font's, or a small picture) or a number, letter or numeral with its stop or brackets at a
 *  paragraph's start — as Word lists: each list's kind, start and levels (by the marks' indents), the typed mark
 *  taken out of the text. Tables whose first row stands apart (bold) get a header row. */
function structure(pages: PageModel[], outline: { title: string; depth: number; page: number }[], lists: ListDef[], fonts: Map<string, FontInfo>): void {
  lists.length = 0;
  const textOf = (b: Para) => b.runs.map((r) => r.text).join('').replace(/\s+/g, ' ').trim();
  const fold = (t: string) => t.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const flowOf = (pg: PageModel): Block[][] => [pg.body, ...(pg.regions ?? []).filter((r) => !r.foot).flatMap((r) => r.cols)];
  // ---- headings
  const sizes = new Map<number, number>();
  for (const pg of pages) for (const bs of flowOf(pg)) for (const b of bs) if (b.kind === 'p') for (const r of b.runs) { const k = Math.round(r.size * 2) / 2; sizes.set(k, (sizes.get(k) ?? 0) + r.text.length); }
  const bodySize = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 11;
  const lines = (b: Para) => 1 + b.runs.filter((r) => r.lj || r.br).length;
  const bold = (b: Para) => b.runs.filter((r) => r.text.trim()).every((r) => r.bold);
  const cands: { b: Para; page: number; key: number }[] = [];
  // (A document whose file names its headings: those, and no others.)
  const named = pages.some((pg) => flowBlocks(pg).some((b) => b.tag?.head !== undefined));
  pages.forEach((pg, k) => { for (const bs of flowOf(pg)) for (const b of bs) {
    if (b.kind !== 'p' || !b.runs.length || b.part || (b.toc && !b.tag)) continue; const t = textOf(b);
    if (named && b.tag) { if (b.tag.head !== undefined && t) b.heading = Math.min(3, b.tag.head); continue; }
    if (!t || t.length > 150 || lines(b) > 2 || /[.,;:]$/.test(t) || LIST_MARK.test(t) || /^\d+$/.test(t)) continue;
    if (!/\p{L}/u.test(t)) continue;
    // (Nor two labels a wide gap parts — a form's columns, «Emergency contact      Club use only»: a heading's only tab
    // follows its number.)
    { const ti = b.runs.findIndex((r) => r.tab !== undefined); if (ti > 0 && !/^\s*[0-9ivxIVX.]+\s*$/.test(b.runs.slice(0, ti).map((r) => r.text).join(''))) continue; }
    const big = b.size >= bodySize * 1.12, strong = bold(b) && b.size >= bodySize * 0.95 && t.length < 80;
    if (big || strong) cands.push({ b, page: k, key: Math.round(b.size * 2) / 2 + (bold(b) ? 0.25 : 0) });
  } });
  const keys = [...new Set(cands.map((c) => c.key))].sort((a, b) => b - a);
  // (On a scan their sizes are guesses: those within a twelfth of the largest of them are one size, the middle one.)
  if (pages.filter((pg) => pg.scan).length * 2 > pages.length) for (let i = 0; i < keys.length; i++) {
    const one = cands.filter((c) => c.key <= keys[i] && c.key > keys[i] * 11 / 12), size = median(one.map((c) => c.b.size));
    for (const c of one) { for (const r of c.b.runs) r.size *= size / c.b.size; c.b.size = size; c.key = keys[i]; }
    keys.splice(i + 1, keys.filter((k) => k < keys[i] && k > keys[i] * 11 / 12).length);
  }
  // (The title: the first page's one paragraph in the biggest type, well over the text's.)
  const top = keys[0]; const tops = cands.filter((c) => c.key === top);
  const title = tops.length === 1 && tops[0].page === 0 && tops[0].b.size >= bodySize * 1.6 ? tops[0].b : null;
  const ranked = keys.filter((k) => !(title && k === top));
  for (const c of cands) c.b.heading = c.b === title ? 0 : Math.min(3, ranked.indexOf(c.key) + 1);
  // The outline, where it names a heading, says its level.
  if (outline.length && !named) {
    const want = new Map<string, number>(); for (const o of outline) { const f = fold(o.title); if (f && !want.has(f)) want.set(f, o.depth); }
    const minDepth = Math.min(...outline.map((o) => o.depth));
    // (An outline whose one top entry is on the first page and holds all the others is the document's title over its
    // headings: that entry is the Title, the levels under it Heading 1, 2, 3.)
    const tops = outline.filter((o) => o.depth === minDepth);
    const titleKey = tops.length === 1 && outline.length > 1 && tops[0].page === 0 ? fold(tops[0].title) : null;
    if (titleKey) for (const pg of pages) for (const bs of flowOf(pg)) for (const b of bs) if (b.kind === 'p' && b.heading === 0 && fold(textOf(b)) !== titleKey) b.heading = 1;
    for (const pg of pages) for (const bs of flowOf(pg)) for (const b of bs) if (b.kind === 'p') {
      const k = fold(textOf(b)); const d = want.get(k); if (d === undefined || textOf(b).length > 200 || b.part) continue;
      if (titleKey && k === titleKey) b.heading = 0; else if (b.heading !== 0 || titleKey) b.heading = Math.max(1, Math.min(3, d - minDepth + (titleKey ? 0 : 1)));
    }
  }
  // ---- lists
  type Item = { b: Para; kind: 'bullet' | 'number'; fmt: string; text: string; start: number; at: number; mark: string; /** Its number as the page has it. */ sign?: string; letter?: string; font?: string; color?: string; lang?: string };
  // (A letter alone marks a list only where one before or after it goes on from it: «A. Writer» and «د. خالد» are names.)
  const lone = new Set<Block>();
  { const all = pages.flatMap((pg) => flowOf(pg).flat()), seq = all.flatMap((b) => { const m = b.kind === 'p' && !b.tag ? /^\s*(\()?([A-Za-z]|[ivx]{1,4}|[IVX]{1,4}|[\u0621-\u064a])([.)]|\s*[-\u2013](?=\s))\s/u.exec(textOf(b)) : null; return m ? [{ b, at: placesOf(m[2]), as: `${m[1] ?? ''}${m[3].trim()}`, cap: /^[A-Z]$/.test(m[2]) && m[3] === '.' && !m[1], roman: /^[IVX]{2,4}$/.test(m[2]) }] : []; });
    // (A capital and a stop may be a name's as well, «J. Smith», «K. Brown»: a list's go up one by one, from the first letter or number, or three of them. Not «A. Keller», «B. Durand» with «D. Okada» next.)
    const caps = seq.filter((x) => x.cap), row = (i: number, p: number, by: 1 | -1): number => (caps[i + by]?.at.includes(p + by) ? 1 + row(i + by, p + by, by) : 0);
    const first = [placesOf('A')[0], placesOf('I')[1]], apart = (a: number, b: number) => !caps[a] || !caps[b] || Math.abs(all.indexOf(caps[a].b) - all.indexOf(caps[b].b)) > 1;
    // (Or a numeral stands next to it: «II.» after «I.», whatever hangs under that.)
    const numbered = (x: typeof seq[0]) => { const k = seq.indexOf(x); return seq.slice(Math.max(0, k - 12), k + 13).some((y) => y.roman && x.at.some((p) => y.at.includes(p - 1) || y.at.includes(p + 1))); };
    caps.forEach((x, i) => { if (!x.at.some((p) => { const down = row(i, p, -1), n = 1 + down + row(i, p, 1); return n > 2 || (n === 2 && first.includes(p - down) && apart(i - down - 1, i - down) && apart(i - down + 1, i - down + 2)); }) && !numbered(x)) lone.add(x.b); });
    seq.forEach((x, i) => { if (!seq.slice(Math.max(0, i - 6), i + 7).some((y) => y !== x && y.as === x.as && x.at.some((p) => y.at.includes(p - 1) || y.at.includes(p + 1)))) lone.add(x.b); }); }
  // (What a novel's speakers say, a dash before it and set in as its paragraphs are, is no list: known by the first line of those that have more than one, on
  // its page or the ones beside it; after a shorter dash, a list's as often, by those of them that begin with a dash. Nor where paragraphs are not set in, and
  // the lines after a long dash go back under it.)
  const spoken = new Set<Block>(), DASH = /^\s*[-\u2013\u2014]\s/, LONG = /^\s*\u2014\s/, set = (b: Para): boolean => p2d.edit && !b.tag && (b.firstLine > 3 || (Math.abs(b.firstLine) < 1 && LONG.test(textOf(b)))) && b.indStart < 1 && (b.laid?.length ?? 1) > 1;
  { const ins = pages.map((pg) => flowOf(pg).flat().filter((b): b is Para => b.kind === 'p' && set(b))); pages.forEach((pg, k) => { for (const b of flowOf(pg).flat()) if (b.kind === 'p' && p2d.edit && !b.tag && DASH.test(textOf(b))) { const near = ins.slice(Math.max(0, k - 1), k + 2).flat(), at = b.indStart + b.firstLine; if (set(b) || near.some((x) => x.rtl === b.rtl && Math.abs(x.firstLine - at) < 1.5 && (LONG.test(textOf(b)) || DASH.test(textOf(x))))) spoken.add(b); } }); }
  const markOf = (b: Para): Item | null => {
    if (p2d.edit && !b.tag && (b.align === 'center' || lone.has(b))) return null;
    if (spoken.has(b)) return null;
    // (A line of marks and nothing else — an ornament, «* * *» — is no list item: nothing follows its mark.)
    if (!b.runs.some((r) => r.art) && !/[\p{L}\p{N}]/u.test(b.runs.map((r) => r.text).join(''))) return null;
    const i = b.runs.findIndex((r) => r.text.trim() || r.art); if (i < 0) return null;
    const r = b.runs[i];
    // (A bullet kept as drawn — a symbol font's glyph — is the list's mark: the glyph it stands for, Word's own.)
    const glyph = (c: string) => ({ '\uf0b7': '•', '\uf0a7': '▪', '\uf0d8': '➢', '\uf06f': '◦', o: '◦', '\uf0fc': '✓', '\u25cf': '•', '\u25cb': '◦', '\u25a0': '▪', '\u25aa': '▪', '\u2043': '–' } as Record<string, string>)[c.trim()] ?? (/^[•◦▪▫‣∙·–—]$/.test(c.trim()) ? c.trim() : '•');
    // (One of the symbol fonts every Word has — Wingdings and its like — keeps its own mark, that font named.)
    const symbol = (c: string, font: string): { text: string; font?: string } => {
      const g = glyph(c), own = fonts.get(font)?.family ?? font, k = c.trim();
      return g === '•' && k !== '\uf0b7' && /^[\uf020-\uf0ff]$/.test(k) && /^(Wingdings( [23])?|Webdings|Symbol)$/i.test(own) ? { text: k, font: own } : { text: g };
    };
    let it: Item | null = null; let m: RegExpExecArray | null = null;
    if (r.art) { if (r.art.r - r.art.l > b.size * 0.9) return null; b.runs.splice(i, 1); it = { b, kind: 'bullet', fmt: 'bullet', ...(b.tag ? { ...symbol(r.art.was ?? '', r.art.font), color: r.art.color } : { text: glyph(r.art.was ?? '') }), start: 1, at: 0, mark: '' }; }
    // (A tab between the mark and the text counts as the space after the mark.)
    const t = it ? '' : b.runs.slice(i).map((x, k) => (k > 0 && x.tab !== undefined ? '\t' : '') + x.text).join('');
    if (it) { /* a drawn bullet */ }
    else if ((m = /^\s*([•◦▪▫■●○‣∙·⁃–—*\-\uf0b7\uf0a7\uf0d8o])(?:\s+)/.exec(t)) && (m[1] !== 'o' || /\t/.test(m[0]))) it = { b, kind: 'bullet', fmt: 'bullet', ...(b.tag && m[1] === '-' ? { font: r.font } : {}), text: b.tag && m[1] === '-' ? '-' : m[1] === '-' || m[1] === '–' || m[1] === '⁃' ? '–' : m[1] === '*' ? '•' : glyph(m[1]), start: 1, at: 0, mark: m[0] };
    else if ((m = /^\s*(\()?([0-9]{1,3}|[٠-٩]{1,3}|[a-z]|[A-Z]|[ivx]{1,4}|[IVX]{1,4}|[ء-ي])([.)])?(?:\s*[\-–]\s|\s+)/u.exec(t)) && (m[3] || m[1] || /[\-–]\s$/.test(m[0]))) {
      const v = m[2]; let fmt = 'decimal', start = 1;
      if (/^[0-9]+$/.test(v)) start = +v; else if (/^[٠-٩]+$/.test(v)) start = +v.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660));
      else if (/^[ivx]+$/.test(v) && v !== 'i' || v === 'i' && false) { fmt = 'lowerRoman'; start = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'].indexOf(v) + 1 || 1; }
      else if (/^[IVX]+$/.test(v) && v.length > 1) { fmt = 'upperRoman'; start = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'].indexOf(v) + 1 || 1; }
      else if (/^[a-z]$/.test(v)) { fmt = 'lowerLetter'; start = v.charCodeAt(0) - 96; }
      else if (/^[A-Z]$/.test(v)) { fmt = 'upperLetter'; start = v.charCodeAt(0) - 64; }
      else if (/^[ء-ي]$/.test(v)) { fmt = 'arabicAlpha'; start = HIJAI.indexOf(v.replace(/[أإآ]/, 'ا')) + 1 || 1; }
      const lvlText = `${m[1] ? '(' : ''}%1${m[3] ?? (m[1] ? ')' : ' -')}`;
      it = { b, kind: 'number', fmt, text: lvlText, start, at: 0, mark: m[0], sign: v, lang: digitsOf(v).lang, ...(fmt === 'arabicAlpha' ? { letter: v.replace(/[أإآ]/, 'ا') } : {}) };
    }
    if (!it) return null;
    // The mark leaves the text (and the tab or spaces after it).
    if (it.mark) { let left = it.mark.replace(/\t/g, '').length; for (let k = i; k < b.runs.length && left > 0; k++) { const x = b.runs[k]; const n = Math.min(left, x.text.length); x.text = x.text.slice(n); left -= n; } }
    const j = b.runs.findIndex((x) => x.text.trim() || x.art); if (j >= 0) { b.runs[j] = { ...b.runs[j], tab: undefined, tabEnd: undefined, text: b.runs[j].text.replace(/^\s+/, '') }; }
    b.runs = b.runs.filter((x, k) => k >= j || x.br || x.art);
    return it;
  };
  const bullets = new Map<string, number>(); // lists of marks alike: one list of the document's
  // (A list goes on over the end of a column, or of a page laid out as the next is: one of the document's, that counts on by itself.)
  const flows = [...pages.flatMap((pg) => flowOf(pg).map((bs) => ({ pg, bs, text: true }))), ...pages.flatMap((pg) => (pg.tagged ? pg.notes.map((n) => ({ pg, bs: n.paras, text: false })) : []))];
  let group: Item[] = [], slackStart = 0;
  const close = () => {
    if (!group.length) return;
    // (Arabic letters count in two orders, أ ب ت and أ ب ج: the one these go on in — the second, where they do not say.)
    const letters = group.filter((g) => g.letter), goOnIn = (o: string) => letters.slice(1).filter((g, i) => o.indexOf(g.letter!) === o.indexOf(letters[i].letter!) + 1).length;
    if (letters.length && goOnIn(ABJAD) >= goOnIn(HIJAI)) for (const g of letters) { g.fmt = 'arabicAbjad'; g.start = ABJAD.indexOf(g.letter!) + 1 || 1; }
    // Levels by where the marks stand; a mark of another kind at the first level starts another list. (A number that goes on from the one
    // before it is of its level wherever it stands: «10.» after «9.», both set flush to their stops.)
    const place = new Map<Item, number>();
    group.forEach((g, i) => { const here = Math.round(g.at / 6), prev = g.kind === 'number' && ![...place.values()].includes(here) ? group.slice(0, i).reverse().find((q) => q.kind === 'number' && q.fmt === g.fmt && q.text === g.text) : undefined; place.set(g, prev && prev.start + 1 === g.start ? place.get(prev)! : here); });
    const starts = [...new Set(place.values())].sort((a, b) => a - b);
    const lvlOf = (g: Item) => Math.min(8, starts.indexOf(place.get(g)!));
    // (i, v and x — I, V and X — are a letter and a Roman number: what the ones before and after them at their place count in.)
    group.forEach((g, i) => {
      if (!/^[ivxIVX]$/.test(g.sign ?? '')) return; const at = ROMAN.indexOf(g.sign!.toLowerCase()) + 1, up = g.sign! < 'a', near = (list: Item[]) => list.find((q) => lvlOf(q) <= lvlOf(g));
      const y = near(group.slice(i + 1)), x = near(group.slice(0, i).reverse()), is = (q: Item | undefined, n: number) => !!q && lvlOf(q) === lvlOf(g) && q.text === g.text && !!q.sign && q.sign < 'a' === up && ROMAN[n - 1] === q.sign.toLowerCase();
      if (is(y, at + 1) || is(x, at - 1)) { g.fmt = up ? 'upperRoman' : 'lowerRoman'; g.start = at; } else { g.fmt = up ? 'upperLetter' : 'lowerLetter'; g.start = g.sign!.toLowerCase().charCodeAt(0) - 96; }
    });
    // (A level has one kind of mark, and its numbers count on from one another — from its first again after an item of an outer level: one
    // at that place with another sign, or a number that does not go on, is another list's.)
    const fits = (p: Item[], g: Item) => {
      const l = lvlOf(g), same = p.filter((q) => lvlOf(q) === l), first = same[0], last = same[same.length - 1]; if (!first) return g.kind === p[0].kind || l > lvlOf(p[0]);
      if (g.kind !== first.kind || g.text !== first.text || (g.kind === 'bullet' ? g.font !== first.font : g.fmt !== first.fmt)) return false;
      return g.kind === 'bullet' || g.start === (p.slice(p.indexOf(last) + 1).some((q) => lvlOf(q) < l) ? first.start : last.start + 1);
    };
    const parts: Item[][] = []; for (const g of group) { const p = parts[parts.length - 1]; if (p && fits(p, g)) p.push(g); else parts.push([g]); }
    for (const items of parts) {
      const base = Math.min(...items.map(lvlOf));
      const levels: ListDef = [];
      for (const g of items) {
        // (Where the page has the text after the mark, and the mark: the level's indent and hanging, measured from the
        // margin — the text's edge and the room the page's margins leave before it.)
        const l = lvlOf(g) - base; const text = g.b.lead !== undefined && g.b.lead > g.at + 1 ? g.b.lead : Math.max(g.b.indStart, g.at + g.b.size * 1.1); const hang = text - g.at;
        const tw = Math.round((text + slackStart) * 20), hw = Math.round(hang * 20);
        if (!levels[l]) levels[l] = { fmt: g.fmt, text: g.kind === 'bullet' ? g.text : g.text.replace('%1', `%${l + 1}`), start: g.start, left: tw, hanging: hw, ...(g.font ? { font: g.font } : {}), ...(g.color && g.color !== '000000' ? { color: g.color } : {}), ...(g.lang ? { lang: g.lang } : {}) };
        g.b.list = { id: lists.length + 1, lvl: l };
        // (A numbered paragraph whose first line alone is set in goes on at the text's edge.)
        const inset = p2d.edit && !g.b.tag && g.b.firstLine > 3 && g.b.indStart < 1 && (g.b.laid?.length ?? 1) > 1;
        if ((g.b.ends && g.b.ends.length > 1) || inset) { g.b.firstLine = g.at - g.b.indStart; g.b.tabs = Math.abs(text - g.b.indStart) < 1 ? undefined : [{ pos: text + (inset ? 0.5 : 3), type: 'left' }]; } else { g.b.indStart = text; g.b.firstLine = -hang; g.b.tabs = undefined; }
        g.b.listInd = !g.b.ends && !inset && Math.abs(levels[l].left - tw) <= 20 && Math.abs(levels[l].hanging - hw) <= 20 && g.b.indEnd === 0;
      }
      for (let l = 0; l < levels.length; l++) levels[l] ??= { fmt: 'bullet', text: '•', start: 1, left: 720 * (l + 1), hanging: 360 };
      // (Items whose places differ by a hair — 455 twips here, 454 there — are of one list.)
      const alike = items[0].b.tag && levels.every((l) => l.fmt === 'bullet') ? JSON.stringify(levels.map((l) => [l.text, l.font, l.color, Math.round(l.left / 16), Math.round(l.hanging / 16)])) : '', had = bullets.get(alike);
      if (had) { for (const g of items) g.b.list!.id = had; continue; }
      lists.push(levels); if (alike) bullets.set(alike, lists.length);
    }
    group = [];
  };
  type Seat = { n: string; at: number; rtl: boolean; size: number }; let ran: Seat | undefined;
  for (const [i, { pg, bs, text }] of flows.entries()) {
    const was = flows[i - 1], after = text && !!was && (was.pg === pg || (!!was.pg.setup && !!pg.setup));
    // (Numbers without a stop — "1 Calibrate", "2 Run" — make a list only as a run of them counting up at one place: from one, or three of
    // them. A letter's «3 May 2024» at one side and its «4 Low Road» at the other are none.)
    // (Not contents entries — a row of dots to a page number at the end: «1 The Lamp Keeper . . . 1» is no list item.)
    const bare = (b: Block) => (b.kind === 'p' && !/(?:\.\s?){4,}\s*[0-9ivxlcdm][0-9.,ivxlcdm]*\s*$/i.test(textOf(b)) ? /^\s*([0-9]{1,3})\s+\p{L}/u.exec(textOf(b))?.[1] : undefined);
    const counted = new Set<Block>();
    // (A raised one is a note's.)
    const seats = bs.map((b): Seat | undefined => { const n = bare(b); return n && b.kind === 'p' && !b.runs.find((r) => r.text.trim())!.sup && b.align !== 'end' && b.align !== 'center' ? { n, at: b.indStart + b.firstLine, rtl: b.rtl, size: b.size } : undefined; });
    const goes = (a?: Seat, b?: Seat) => !!a && !!b && +b.n === +a.n + 1 && a.rtl === b.rtl && Math.abs(a.at - b.at) < (b.n.length > a.n.length ? a.size : 3);
    // (Or as one that goes on counting from the page before.)
    for (let k = 0, z = 0; k < bs.length; k = z + 1) { z = k; while (goes(seats[z], seats[z + 1])) z++; if ((!k && after && goes(ran, seats[0])) || (z > k && (z - k > 1 || +seats[k]!.n < 2))) for (let i = k; i <= z; i++) counted.add(bs[i]); }
    if (bs.length) ran = counted.has(bs[bs.length - 1]) ? seats[bs.length - 1] : undefined;
    // (Word may tag a list's part on each page as a list: its numbers tell.)
    if (!after) close(); const over = group.length > 0;
    for (const b of bs) {
      if (b.kind === 'p' && b.part) continue;
      if (b.kind !== 'p' || b.heading !== undefined) { close(); continue; }
      // (The file says which paragraphs are a list's items: «٣- » at a verse's head, «(١)» at a line's are text.)
      if (b.tag && !b.tag.item) { close(); continue; }
      if (group.length && group[0].b.tag?.item?.list !== b.tag?.item?.list && (b.tag?.item?.depth ?? 1) <= 1 && !(over && b === bs[0])) close();
      const at = b.indStart + b.firstLine;
      if (counted.has(b)) { const r0 = b.runs.findIndex((x) => x.text.trim()); const m = /^\s*([0-9]{1,3})(\s+|$)/.exec(b.runs[r0].text); if (m && !LIST_MARK.test(textOf(b))) b.runs[r0] = { ...b.runs[r0], text: `${m[1]}.${m[2] && ' '}${b.runs[r0].text.slice(m[0].length)}` }; }
      const g = b.toc && !b.tag ? null : markOf(b);
      if (!g) { close(); continue; }
      if (counted.has(b)) g.text = g.text.replace(/\.$/, '');
      // (The room the page's margins leave beyond the text's start edge: see indentOf.)
      if (!group.length) slackStart = (b.rtl ? pg.m.slack?.[1] : pg.m.slack?.[0]) ?? 0;
      g.at = at; group.push(g);
    }
  }
  close();
  // ---- tables: a first row all bold over rows that are not
  for (const pg of pages) for (const bs of flowOf(pg)) for (const b of bs) if (b.kind === 'grid' && b.rows.length >= 2) {
    const boldRow = (row: Run[][]) => { const rs = row.flat().filter((r) => r.text.trim()); return rs.length > 0 && rs.every((r) => r.bold); };
    if (boldRow(b.rows[0]) && !b.rows.slice(1).every(boldRow)) b.header = true;
  }
}

/** The two orders Arabic letters are counted in, and where a list's letter or Roman number stands in each order it may be of. */
const HIJAI = 'ابتثجحخدذرزسشصضطظعغفقكلمنهوي', ABJAD = 'ابجدهوزحطيكلمنسعفصقرشتثخذضظغ', ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii', 'xiii', 'xiv', 'xv'];
function placesOf(v: string): number[] {
  const c = v.replace(/[أإآ]/, 'ا'), up = /[A-Z]/.test(v) ? 500 : 0, r = ROMAN.indexOf(v.toLowerCase());
  return /[ء-ي]/.test(c) ? [1000 + HIJAI.indexOf(c) * 2, 2001 + ABJAD.indexOf(c) * 2].map((n) => Math.floor(n / 1000) * 1000 + (n % 1000 >> 1)) : [...(v.length === 1 ? [v.toLowerCase().charCodeAt(0) + up] : []), ...(r >= 0 ? [300 + r + up] : [])];
}
/** A row of dots to a number, at the end of a contents entry or of a form's line. */
const DOTS = /\s*(?:(?:[.\u00b7\u2024_]\s?){4,}|(?:\u2026\s?){2,})\s*([0-9\u0660-\u0669\u06f0-\u06f9ivxlcdm][0-9\u0660-\u0669\u06f0-\u06f9.,\u066b\u066civxlcdm]*)\s*$/i;
/** The contents list of a document without tags: two entries or more, one under the other, each words, a row of dots and a page's number. */
function dotted(pages: PageModel[]): void {
  if (pages.some((pg) => pg.tagged)) return;
  const is = (b: Block | undefined) => { if (b?.kind !== 'p' || b.align === 'center') return false; const t = b.runs.map((r) => r.text).join(''); return DOTS.test(t) && /\p{L}.*?(?:[.\u00b7\u2024\u2026_]\s?){2}/u.test(t); };
  for (const pg of pages) pg.body.forEach((b, i) => { if (b.kind === 'p' && is(b) && (is(pg.body[i - 1]) || is(pg.body[i + 1]))) b.toc = { level: 1 }; });
}

/** A Word file's tables of contents (its tags name their entries): each entry its title, one tab with a leader, and its
 *  page's number, in place of the dots the page draws, and the whole list Word's own field, so that it can be brought up
 *  to date. The field's code (which levels of heading, and which part of the document when it holds several lists, as
 *  volumes put together do) is the one that gives the entries the page has; where the headings do not answer them the
 *  list is no field: updating it would lose what it says. */
function contents(pages: PageModel[]): void {
  const letters = (t: string) => t.normalize('NFKC').replace(/[^\p{L}]|\u0640/gu, '');
  const textOf = (b: Para) => b.runs.map((r) => r.text).join('');
  const flow = pages.flatMap((pg) => flowBlocks(pg).map((b) => ({ b, pg }))), lists: { from: number; to: number; at: number[] }[] = [];
  flow.forEach(({ b }, i) => {
    if (b.kind !== 'p' || !(b.tag?.toc || b.toc) || b.heading !== undefined || (b.tag?.toc && !/[.\u00b7\u2024\u2026_]{3,}\s*[0-9\u0660-\u0669\u06f0-\u06f9ivxlc]{1,6}\s*$/i.test(textOf(b)))) return;
    const l = lists[lists.length - 1];
    if (l && flow.slice(l.to + 1, i).every((x) => x.b.kind === 'p' && (x.b.tag?.toc || x.b.toc || !textOf(x.b).trim()))) { l.to = i; l.at.push(i); } else lists.push({ from: i, to: i, at: [i] });
  });
  lists.forEach((l, k) => {
    // (A list its file does not name: its levels by how far in they stand.)
    const inAt = (b: Para) => Math.round((b.indStart + b.firstLine) / 4), steps = [...new Set(l.at.map((i) => inAt(flow[i].b as Para)))].sort((a, b) => a - b);
    // (And dots that lead to anything but pages, which count up, are no contents: a form's fees. They keep the tab and its dots.)
    const sums = l.at.every((i) => !(flow[i].b as Para).tag) ? l.at.map((i) => DOTS.exec(textOf(flow[i].b as Para))?.[1].normalize('NFKC').replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0)) ?? '') : [], counts = sums.filter((v) => /^\d+$/.test(v)).map(Number);
    const other = sums.some((v) => /[.,\u066b\u066c]\d/.test(v)) || counts.some((v, i) => i > 0 && v < counts[i - 1]);
    for (const i of l.at) {
      const { b, pg } = flow[i] as { b: Para; pg: PageModel }, t = textOf(b), level = b.tag ? 1 : Math.min(6, steps.indexOf(inAt(b)) + 1), m = (b.tag ? /\s*[.\u00b7\u2024\u2026_][.\u00b7\u2024\u2026_\s]*([0-9\u0660-\u0669\u06f0-\u06f9ivxlc]{1,6})\s*$/i : DOTS).exec(t); if (!m) { b.toc = undefined; continue; }
      const cut = (from: number, to: number) => { let at = 0; return b.runs.flatMap((r) => { const a = Math.max(0, from - at), z = Math.min(r.text.length, to - at), e = at; at += r.text.length; return r.art ? (e >= from && (e < to || (!from && e === to)) ? [r] : []) : z > a ? [{ ...r, text: r.text.slice(a, z), kText: undefined, ...(a ? { br: undefined, lj: undefined } : {}) }] : []; }); };
      const num = cut(t.lastIndexOf(m[1]), t.lastIndexOf(m[1]) + m[1].length); if (!num.length) continue;
      const width = pg.w - pg.m.left - pg.m.right;
      // (A sign kept as a picture ends the title as a word does: up to it.)
      let end = m.index + (/^\.\s+[.\u00b7\u2024_]{3}/.test(m[0]) ? 1 : 0), at = 0; for (const r of b.runs) { if (r.art && at <= m.index + m[0].search(/\S/)) end = Math.max(end, at); at += r.text.length; }
      b.runs = [...cut(0, end), { ...num[0], tab: b.rtl ? 0 : width }, ...num.slice(1)]; b.tabs = [{ pos: width, type: 'right', dots: true }]; b.align = 'start'; b.kashida = false; b.justify = undefined; if (!b.tag) b.indEnd = 0; b.toc = other ? undefined : { level };
    }
    if (other) return;
    const mine = new Set(l.at.map((i) => letters(textOf(flow[i].b as Para).replace(/[0-9\u0660-\u0669\u06f0-\u06f9]+\s*$/, ''))));
    // The headings before the list, back to the one before, or those after it, up to the next: a book has it at either end.
    const heads = (from: number, to: number) => flow.slice(from, to).map((x) => x.b).filter((b): b is Para => b.kind === 'p' && !!b.heading && b.runs.length > 0);
    const [hs] = [heads(k ? lists[k - 1].to + 1 : 0, l.from), heads(l.to + 1, lists[k + 1]?.from ?? flow.length)].map((h) => ({ h, n: h.filter((b) => mine.has(letters(textOf(b)))).length })).sort((a, b) => b.n - a.n);
    const has = (n: number) => hs.h.filter((b) => b.heading! <= n), level = Math.max(0, ...[1, 2, 3].filter((n) => hs.h.some((b) => b.heading === n && mine.has(letters(textOf(b))))));
    if (!level || hs.n < mine.size / 2 || hs.n < has(level).length / 2) return;
    const by = new Map(hs.h.map((b) => [letters(textOf(b)), b.heading!])), part = lists.length > 1 ? `Contents${k + 1}` : '';
    for (const i of l.at) { const b = flow[i].b as Para; if (b.toc) b.toc.level = by.get(letters(textOf(b).replace(/[0-9\u0660-\u0669\u06f0-\u06f9]+\s*$/, ''))) ?? 1; }
    const first = flow[l.from].b as Para, end = flow[l.to].b as Para; if (!first.toc || !end.toc) return;
    first.toc.field = `TOC \\o "1-${level}" \\h \\z${part ? ` \\b ${part}` : ''}`; end.toc.end = true;
    if (part) { hs.h[0].from = part; hs.h[hs.h.length - 1].upTo = part; }
  });
}

/** Links inside the document: each to its page's bookmark (the page marked to carry one, or the words it begins with
 *  where they stand in a paragraph that began on the page before); one to a page this conversion cannot name is no link. */
function placeLinks(pages: PageModel[]): void {
  const byRef = new Map(pages.map((p, i) => [p.ref, i] as const)), begins = new Map<number, Run>();
  for (const pg of pages) for (const runs of flowBlocks(pg).flatMap(runsIn)) for (const r of runs) if (r.begins !== undefined && !begins.has(r.begins)) begins.set(r.begins, r);
  // (Nothing of its own, and no paragraph's words either — a table goes on over it: the page before.)
  const at = (i: number) => { while (i > 0 && !begins.has(i) && pages[i].spent) i--; return i; };
  for (const pg of pages) eachRunList(pg, (runs) => { for (const r of runs) if (r.link?.startsWith('#ref')) { const to = byRef.get(r.link.slice(4)); if (to === undefined) { r.link = undefined; continue; } const i = at(to), name = `_Page${i + 1}`; (begins.get(i) ?? pages[i]).mark = name; r.link = `#${name}`; } });
}

function sortFurniture(pages: PageModel[]): void {
  const textOf = (f: Furniture) => f.runs.map((r) => r.text).join('');
  const found = pages.map((pg) => pg.furniture.map((f) => ({ f, n: folioIn(textOf(f)) })).filter((c): c is { f: Furniture; n: NonNullable<Furniture['num']> } => !!c.n));
  // (Every number that counts with the pages, «Chapter 3» at the head and «3» at the foot: one typed out would make each page's
  // foot another. Those that say the same as the first: a section's pages count but one way.)
  found.forEach((cs, k) => {
    let told: Furniture['num'];
    for (const c of cs) {
      const off = c.n.value - k, roman = c.n.fmt.endsWith('Roman');
      let near = false;
      for (let j = Math.max(0, k - 3); j <= Math.min(pages.length - 1, k + 3) && !near; j++) if (j !== k) near = found[j].some((d) => d.n.value - j === off && d.n.fmt.endsWith('Roman') === roman);
      if (near && (!told || (told.value === c.n.value && told.fmt === c.n.fmt))) c.f.num = told = c.n;
    }
  });
  // (A number set from an edge: «Page 9» and «Page 10» begin, or end, at one place. Of the pages' two sides each by itself.)
  const alike = new Map<string, Furniture[]>();
  for (const pg of pages) for (const f of pg.furniture) if (f.num) { const said = textOf(f), k = [said.slice(0, f.num.from), said.slice(f.num.to), f.top, f.num.value % 2, Math.round(f.size)].join('\n'); (alike.get(k) ?? alike.set(k, []).get(k)!).push(f); }
  for (const fs of alike.values()) {
    const off = (by: number) => { const at = fs.map((f) => f.cx + by * f.w / 2); return at.reduce((a, b) => Math.max(a, b)) - at.reduce((a, b) => Math.min(a, b)); }, [l, m, r] = [off(-1), off(0), off(1)];
    if (m > 0.5 && Math.min(l, r) < m / 3) for (const f of fs) f.side = l < r ? 'left' : 'right';
  }
  // (A head's words without marks, vowels, tatweels or digits: the same head on the next pages reads alike.)
  const key = (f: Furniture) => textOf(f).replace(/[\s\u0640\u064B-\u065F\u0670\u06D6-\u06ED.,:;!?\u060C\u061B\u061F()[\]{}\u00ab\u00bb\-\u2013\u2014*0-9\u0660-\u0669\u06F0-\u06F9]/g, '');
  const heads = pages.map((pg) => new Set(pg.furniture.filter((f) => f.top).map(key).filter(Boolean)));
  pages.forEach((pg, k) => {
    const u = pg.uncut; delete pg.uncut;
    const top = pg.furniture.filter((f) => f.top);
    if (!u || !flowBlocks(pg).length || !top.length || top.some((f) => f.num)) return;
    const keys = top.map(key).filter(Boolean);
    if (!keys.length) return; // (a number or a mark alone stays where it was put)
    for (let j = Math.max(0, k - 4); j <= Math.min(pages.length - 1, k + 4); j++) if (j !== k && keys.some((x) => heads[j].has(x))) return;
    // (A head that repeats the title of a heading on its page or one near — a chapter's title over its pages, «Low Water» over
    // «2 Low Water» — is a running head too, met once when the chapter is short.)
    for (let j = Math.max(0, k - 4); j <= Math.min(pages.length - 1, k + 4); j++) for (const b of flowBlocks(pages[j]).slice(0, 4)) if (b.kind === 'p' && b.size > Math.max(...top.map((f) => f.size)) * 1.15) { const hk = b.runs.map((r) => r.text).join('').replace(/[\s\u0640\u064B-\u065F\u0670\u06D6-\u06ED.,:;!?\u060C\u061B\u061F()[\]{}\u00ab\u00bb\-\u2013\u2014*0-9\u0660-\u0669\u06F0-\u06F9]/g, ''); if (hk && keys.some((x) => x.length >= 4 && hk.endsWith(x) && hk.length <= x.length + 12)) return; }
    // (The text's first line keeps its place: the room between the lines put back and it goes before it.)
    const rg = pg.regions?.[0], under = !rg ? [pg.body] : rg.cols, gap = Math.max(0, pg.m.top - u.bottom); for (const c of under) if (c[0]) c[0].before += gap;
    if (rg && rg.edges.length > 1) pg.regions!.unshift({ cols: [u.blocks], edges: [[Math.min(...rg.edges.map((e) => e[0])), Math.max(...rg.edges.map((e) => e[1]))]] }); else under[0].unshift(...u.blocks);
    pg.m.top = Math.max(6, u.top);
    pg.furniture = pg.furniture.filter((f) => !f.top);
    // (Its rule goes out of the page's drawing, being its border now; or stays there, if it is one piece with more.)
    const drawnAs = u.rules.map((r) => pg.pics.filter((x) => x.x > r.l - 3 && x.x + x.w < r.r + 3 && x.y > pg.h - r.top - 3 && x.y + x.h < pg.h - r.bottom + 3));
    if (drawnAs.every((xs) => xs.length)) pg.pics = pg.pics.filter((x) => !drawnAs.some((xs) => xs.includes(x))); else for (const b of u.blocks) if (b.kind === 'p') delete b.bdr;
  });
  // A running foot repeats: a foot with no page's number in it whose words no page near has at its foot (the same
  // words, or the same around a changing number) goes back into the text after the page's last line — a table's row
  // a page break cut took for one, «Mill Quay», printed at the foot of every page. (A number alone, «- 3 -», is a
  // page's number even on a document of one page.)
  const feet = pages.map((pg) => new Set(pg.furniture.filter((f) => !f.top).map(key).filter(Boolean)));
  pages.forEach((pg, k) => {
    const u = pg.uncutFoot; delete pg.uncutFoot;
    const foot = pg.furniture.filter((f) => !f.top);
    if (!u || !foot.length || foot.some((f) => f.num || folioIn(textOf(f)))) return;
    const keys = foot.map(key).filter(Boolean); if (!keys.length) return;
    for (let j = Math.max(0, k - 4); j <= Math.min(pages.length - 1, k + 4); j++) if (j !== k && keys.some((x) => feet[j].has(x))) return;
    if (pg.regions?.length) pg.regions.push({ cols: [u.blocks], edges: [[pg.m.left, pg.w - pg.m.right]] });
    else if (pg.notesRaw.length && !realNotes(pg)) pg.notesRaw.push(...u.blocks);
    else pg.body.push(...u.blocks);
    pg.m.bottom = Math.min(pg.m.bottom, u.bottom);
    pg.furniture = pg.furniture.filter((f) => f.top);
  });
}

const uncutHead = (blocks: Block[], header: Line[], H: number, rules: Box[]): NonNullable<PageModel['uncut']> => ({ blocks, rules, top: H - header[0].base - BASE * blocks[0].pitch, bottom: H - header[header.length - 1].base + (1 - BASE) * blocks[blocks.length - 1].pitch });
/** Typical baseline-to-baseline pitch for a given size, measured on runs of consecutive lines. */
function pitchTable(runs: Line[][]): (size: number) => number {
  const pitches = new Map<number, number[]>();
  for (const ls of runs) ls.forEach((l, i) => { const n = ls[i + 1]; if (n && Math.abs(n.size - l.size) < l.size * 0.1) { const d = l.base - n.base; if (d > l.size * 0.9 && d < l.size * 2.6) { const k = Math.round(l.size); pitches.set(k, [...(pitches.get(k) ?? []), d]); } } });
  return (size: number) => { const p = pitches.get(Math.round(size)); return p?.length ? median(p) : size * 1.65; };
}

/** A vertical gutter through the middle of the text: page x range [g0, g1], or null. */
// (A document to edit: failing a gutter down the page, a narrow one — TeX's, some 10 pt — down a part of it only: the same
// empty band on six lines or more one after another, the right column's lines starting at one x and the left one's
// ending at one x, as set columns do.)
function findGutter(lines: Line[], W: number): [number, number] | null {
  return findGutterWide(lines, W) ?? (p2d.edit ? narrowGutter(lines.filter((l) => l.pieces.some((p) => p.text.trim())), W) : null);
}
function findGutterWide(lines: Line[], W: number): [number, number] | null {
  const ls = lines.filter((l) => l.pieces.some((p) => p.text.trim()));
  if (ls.length < 8) return null;
  const x0 = Math.floor(W * 0.25), x1 = Math.ceil(W * 0.75);
  const cover = new Array(x1 - x0).fill(0);
  for (const l of ls) {
    const hit = new Uint8Array(x1 - x0);
    for (const p of l.pieces) { if (!p.text.trim() || p.text === '\u2009') continue; for (let x = Math.max(x0, Math.floor(p.l)); x < Math.min(x1, Math.ceil(p.r)); x++) hit[x - x0] = 1; }
    for (let i = 0; i < hit.length; i++) cover[i] += hit[i];
  }
  // Titles, a wide table or an equation may run across; most lines must stop short of the gutter.
  const allowed = Math.max(2, Math.floor(ls.length * 0.25));
  let best: [number, number] | null = null;
  for (let i = 0; i < cover.length;) {
    if (cover[i] > allowed) { i++; continue; }
    let j = i; while (j < cover.length && cover[j] <= allowed) j++;
    if (j - i >= 6 && (!best || j - i > best[1] - best[0])) best = [x0 + i, x0 + j];
    i = j;
  }
  const dbg = (globalThis as { krDebugP2D?: boolean }).krDebugP2D;
  if (dbg) console.warn('P2D gutter-scan', JSON.stringify(best), allowed, JSON.stringify(cover.map((c, i) => [x0 + i, c]).filter(([, c]) => c <= allowed + 3)));
  if (!best) return null;
  // (A justified column line may reach a few points into the band — LibreOffice's «…on the old signal» beside «and the
  // small difference…»: a line of both columns whose only ink in the band enters it from one edge, short of its
  // middle, narrows the gutter to clear it. It is its column's line, not one across both columns that cut the column region in three.)
  { let a = best[0], b = best[1]; const mid = (a + b) / 2;
    for (const l of ls) {
      const ink = l.pieces.filter((p) => p.text.trim() && p.text !== '\u2009'); const inb = ink.filter((p) => p.r > best![0] && p.l < best![1]);
      if (inb.length !== 1) continue; const p = inb[0];
      // (A pair: the line has its other column's text too, beyond the band's far edge — or that stands beside it, its lines a step of their own apart.)
      const beside = (on: (q: Piece) => boolean) => ink.some(on) || (p2d.edit && ls.some((o) => o !== l && Math.abs(o.base - l.base) < l.size * 1.2 && o.pieces.every((q) => !q.text.trim() || q.text === '\u2009' || on(q))));
      if (p.l < best[0] && p.r < mid && beside((q) => q.l >= best![1] - 1)) a = Math.max(a, Math.ceil(p.r) + 1);
      else if (p.r > best[1] && p.l > mid && beside((q) => q.r <= best![0] + 1)) b = Math.min(b, Math.floor(p.l) - 1);
    }
    if (b - a >= 6) best = [a, b]; }
  const [g0, g1] = best;
  // Both sides must carry text on many lines (a centred title over empty space is not a gutter).
  // (A line that runs on across the gutter is a line of neither column: a page in one column whose stretched lines
  // happen to leave a gap there counted the ends of its long lines as a column's, and its short lines' last words
  // were set apart in a column of their own — a list item cut in two, the items above run together.)
  const across = (l: Line) => l.pieces.some((p) => p.text.trim() && p.text !== '\u2009' && p.l < g1 - 1 && p.r > g0 + 1);
  const side = (inSide: (p: Piece) => boolean) => ls.filter((l) => !across(l)).map((l) => l.pieces.filter((p) => p.text.trim() && p.text !== '\u2009' && inSide(p))).filter((ps) => ps.length);
  const left = side((p) => p.r <= g0 + 1), right = side((p) => p.l >= g1 - 1);
  if (left.length < 4 || right.length < 4) return null;
  // Columns of running text, not a table: the lines on each side carry several words.
  const words = (ps: Piece[]) => ps.map((p) => p.text).join(' ').trim().split(/\s+/).length;
  const prose = (rows: Piece[][]) => {
    const lo = Math.min(...rows.flat().map((p) => p.l)), hi = Math.max(...rows.flat().map((p) => p.r));
    const n = rows.filter((ps) => words(ps) >= 4 && Math.max(...ps.map((p) => p.r)) - Math.min(...ps.map((p) => p.l)) >= (hi - lo) * 0.6).length;
    return n >= Math.max(4, rows.length * 0.3);
  };
  if (dbg) console.warn('P2D gutter-sides', left.length, right.length, prose(left), prose(right));
  if (!prose(left) || !prose(right)) return null;
  // Right-to-left verse sets its two halves on the same baselines, line after line; columns of prose drift
  // apart (paragraph ends, headings). Without that drift an Arabic page is verse, not columns.
  const rtl = ls.filter((l) => l.rtl).length > ls.length / 2;
  if (rtl) {
    const baseOf = (ps: Piece[]) => median(ps.map((p) => p.y)), sz = median(ls.map((l) => l.size));
    const rb = right.map(baseOf);
    const paired = left.filter((ps) => rb.some((b) => Math.abs(b - baseOf(ps)) < sz * 0.3)).length / Math.max(left.length, right.length);
    if (paired >= 0.85) return null;
  }
  return best;
}

function narrowGutter(ls: Line[], W: number): [number, number] | null {
  // (Not on a right-to-left page: verse sets its halves that way, and a long line's last words would be cut off.)
  if (ls.filter((l) => l.rtl).length > ls.length / 3) return null;
  // (The two columns' lines need not share baselines: a line may hold one column's text, or both.)
  const ink = ls.map((l) => l.pieces.filter((p) => p.text.trim() && p.text !== '\u2009'));
  // Candidate starts of a right column: x where three lines or more start a piece in the middle half of the page.
  const starts: number[] = []; for (const ps of ink) for (const p of ps) if (p.l > W * 0.3 && p.l < W * 0.7 && !ps.some((q) => q !== p && q.r > p.l - 6 && q.l < p.l - 0.5)) starts.push(p.l);
  starts.sort((x, y) => x - y);
  let best: [number, number] | null = null; let bestN = 0;
  for (let k = 0; k < starts.length; k++) {
    const x = starts[k]; if (k > 0 && x - starts[k - 1] < 1.5) continue;
    if (starts.filter((v) => Math.abs(v - x) <= 1.5).length < 3) continue;
    // Runs of lines one after another that leave [x - 6, x] empty.
    let i = 0;
    while (i < ink.length) {
      if (ink[i].some((p) => p.l < x - 0.5 && p.r > x - 6)) { i++; continue; }
      let j = i; while (j < ink.length && !ink[j].some((p) => p.l < x - 0.5 && p.r > x - 6)) j++;
      const run = ink.slice(i, j);
      const rights = run.filter((ps) => ps.some((p) => Math.abs(p.l - x) <= 1.5)).length;
      const ends = run.map((ps) => Math.max(-Infinity, ...ps.filter((p) => p.r <= x - 6).map((p) => p.r))).filter((e) => e > x - 40);
      const top = ends.length ? Math.max(...ends) : -Infinity; const flush = ends.filter((e) => top - e <= 1.5).length;
      if (j - i >= 6 && rights >= 3 && flush >= 3 && flush >= ends.length * 0.5 && j - i > bestN) { best = [top, x]; bestN = j - i; }
      i = j;
    }
  }
  return best;
}

/** Notes with such marks are counted from here within their page: over any number a page prints. */
const SIGNS = 5000;
/** A note's mark that is no number — «*», «b», «iv» —, without its brackets. */
const SIGN = /^\s*[(\[]?([*\u2020\u2021\u00a7\u00b6#\u2016]{1,4}|\p{Lu}{1,2}|[a-z]{1,2}|[ivxlc]{1,7}|[\u0621-\u064a]{1,2})[)\]]?\.?\s*$/u;
/** (Only where the page tells it from the text: raised, or an element of its own. «A» may be a rest's first word.) */
function signOf(b: Para): { sign: string; text: string } | null {
  const at = b.runs.findIndex((r) => r.text.trim()), f = b.runs[at]; if (at < 0 || f.art) return null;
  const n = f.sup || f.raise ? at + 1 : b.tag?.lbl ? b.runs.findIndex((r, i) => i > at && (r.tab !== undefined || r.br || r.art)) : 0;
  let t = b.runs.slice(0, n < 0 ? undefined : n).map((r) => r.text).join(''); if (b.tag?.lbl) t = /^\s*\S+/.exec(t)?.[0] ?? '';
  const m = SIGN.exec(t); return m ? { sign: m[1], text: t } : null;
}
/** The marks that are no numbers a page's text calls, in their order: small raised signs and letters. */
const signsIn = (blocks: Block[]): string[] => blocks.flatMap((b) => runsIn(b).flat()).flatMap((r) => { const m = (r.sup || r.raise) && !r.art && !noteDigits(r) ? SIGN.exec(r.text) : null; return m ? [m[1]] : []; });
/** How many letters of `t` are that mark, its brackets and the space after it (0: it does not begin with it). A letter is one only where it stands alone — a space or a piece of its own (`own`: where the pieces end). */
function markIn(t: string, sign: string, own: number[]): number {
  let n = /^\s*[(\[]?/.exec(t)![0].length; if (!t.startsWith(sign, n)) return 0;
  n += sign.length; n += /^[)\]]?\.?/.exec(t.slice(n))![0].length;
  return /^\s|^$/.test(t.slice(n)) || own.includes(n) || !/\p{L}$/u.test(sign) ? n + /^\s*/.exec(t.slice(n))![0].length : 0;
}
/** Where among the marks still to come the one is that `texts` — pieces or runs, one after the other — begin with (-1: none). */
function markAt(texts: string[], signs: string[], from: number): number {
  let at = 0; const t = texts.join(''), own = texts.map((x) => (at += x.length));
  return signs.findIndex((s, i) => i >= from && markIn(t, s, own) > 0);
}
/** The first `n` letters of a paragraph taken off it. */
const cutLead = (b: Para, n: number): void => { while (n > 0 && b.runs.length) { const r = b.runs[0], k = Math.min(n, r.text.length); r.text = r.text.slice(k); n -= k; if (!r.text) { b.runs.shift(); if (r.ln && b.runs.length) b.runs[0].ln ??= r.ln; } } };
/** A page's notes, split at their numbers, or at the marks `signs` its text calls (a table or verse belongs to the note it follows). */
function splitNotes(blocks: Block[], signs: string[] = []): Note[] {
  const notes: Note[] = []; let signOn = 0, style: { at: string; num: number } | null = null;
  const NUM = /^\s*[(（]?([0-9٠-٩۰-۹]+)[)）]?\s*/;
  for (const b of blocks) {
    // (The file says these are notes, and where each paragraph of them ends — not where one note ends and the next
    // starts, Word writes a page's notes as one: at the next number, written as the first one is, at a paragraph's start.
    // What stands before the first number is the rest of a note from the page before.)
    if (b.tag?.note) {
      const last = notes[notes.length - 1];
      const m = b.kind === 'p' && !b.tag.item ? /^\s*([(（[]?)([0-9٠-٩۰-۹]{1,3})([)）\]]?)(?=[\s\p{L}\-–:.]|$)\s*/u.exec(b.runs.map((r) => r.text).join('')) : null;
      const at = m ? `${m[1]}${m[3]}` : '';
      if (m && b.kind === 'p' && (!style || (at === style.at && toInt(m[2]) === style.num + 1) || (b.tag.lbl && b.tag.note !== last?.paras[0].tag?.note))) {
        style = { at, num: toInt(m[2]) }; const mark = { ...(b.runs.find((r) => r.text.includes(m[2])) ?? b.runs[0]), text: `${m[1]}${m[2]}${m[3]}` };
        cutLead(b, m[0].length);
        notes.push({ num: style.num, paras: [b], id: `${b.tag.note}/${style.num}`, mark }); continue;
      }
      const s = b.kind === 'p' && !b.tag.item ? signOf(b) : null;
      if (s && b.kind === 'p') { const mark = { ...b.runs.find((r) => r.text.trim())!, text: s.text.trim(), tab: undefined, br: undefined }; cutLead(b, s.text.length); notes.push({ num: SIGNS + notes.length, paras: [b], id: `${b.tag.note}/${s.sign}`, mark, sign: s.sign }); }
      else if (last) last.paras.push(b); else notes.push({ num: -1, paras: [b], id: `${b.tag.note}/` });
      continue;
    }
    if (b.kind !== 'p') { if (notes.length) notes[notes.length - 1].paras.push(b); else notes.push({ num: -1, paras: [b] }); continue; }
    const texts = b.runs.map((r) => r.text), at = signOn < signs.length ? markAt(texts, signs, signOn) : -1;
    if (at >= 0) {
      let n = 0; const own = texts.map((x) => (n += x.length)), whole = texts.join(''), cut = markIn(whole, signs[at], own);
      const mark = { ...b.runs.find((r) => r.text.trim())!, text: whole.slice(0, cut).trim(), tab: undefined, br: undefined }; signOn = at + 1;
      cutLead(b, cut); notes.push({ num: SIGNS + notes.length, paras: [b], mark, sign: signs[at] }); continue;
    }
    const first = b.runs[0];
    const m = first && NUM.exec(first.text);
    if (m) {
      // (For Word to set as the page does, brackets round it and all.)
      const mark = p2d.edit ? { ...first, text: m[0].trim() } : undefined;
      const lead = { ...first, text: m[0] };
      first.text = first.text.slice(m[0].length);
      if (!first.text) { b.runs.shift(); if (first.ln && b.runs.length) b.runs[0].ln ??= first.ln; }
      notes.push({ num: toInt(m[1]), paras: [b], lead, ...(mark ? { mark } : {}) });
    } else if (notes.length) notes[notes.length - 1].paras.push(b);
    else notes.push({ num: -1, paras: [b] });
  }
  return notes;
}
/** The numbers a page's text calls: its small raised ones. */
const callsIn = (blocks: Block[]) => { const calls = new Set<number>(); for (const b of blocks) for (const runs of runsIn(b)) for (const r of runs) { const m = noteDigits(r); if (m) calls.add(toInt(m[1])); } return calls; };
/** A page's notes by the numbers their paragraphs begin with, less what only looks like one — «2 …» of a list inside note 1, «1999 was …»
 *  — which goes on with the note before it: Word shows no note that nothing calls, nor two by one call. The notes are those the page's
 *  text calls, going up from its first; of two alike the later, for a list stands inside a note and ends before the next. */
function trueNotes(notes: Note[], calls: Set<number>): Note[] {
  const from = notes[0]?.num < 0 ? 1 : 0, n = notes.length; if (n - from < 2 || notes.some((x, i) => x.id || x.sign || (i >= from && x.num < 0))) return notes;
  const told = (i: number) => calls.has(notes[i].num); if (!told(from) || (new Set(notes.map((x) => x.num)).size === n && notes.every((_x, i) => i < from || told(i)))) return notes;
  // (The longest row of them: from each, how many go up after it, and the next.)
  const far: number[] = [], next: number[] = [];
  for (let i = n - 1; i >= from; i--) { far[i] = 1; next[i] = n; if (told(i)) for (let j = n - 1; j > i; j--) if (told(j) && notes[j].num > notes[i].num && far[j] + 1 > far[i]) { far[i] = far[j] + 1; next[i] = j; } }
  const row = new Set<number>(); for (let i = from; i < n; i = next[i]) row.add(i);
  const nums = new Set([...row].map((i) => notes[i].num)), out: Note[] = []; let on = from;
  notes.forEach((x, i) => {
    if (row.has(i)) on = i;
    const a = notes[on].num, b = notes[next[on]]?.num;
    if (i <= from || row.has(i) || !(nums.has(x.num) || (!told(i) && (x.num <= a || (b === undefined ? x.num > a + 1 : x.num >= b))))) { out.push(x); return; }
    const p = x.paras[0]; if (x.lead && p?.kind === 'p') p.runs.unshift(x.lead);
    out[out.length - 1].paras.push(...x.paras);
  });
  return out;
}
/** One reference per note: where several raised numbers name the same note of the page — an author's affiliation mark,
 *  an exponent, then the note's own number in the text — the last in reading order is the note's; the others stay raised
 *  text (made notes, each became a footnote of its own, empty). */
function oneRefPerNote(blocks: Block[]) {
  const last = new Map<number, Run>();
  for (const b of blocks) for (const runs of runsIn(b)) for (const r of runs) if (r.note !== undefined) last.set(r.note, r);
  for (const b of blocks) for (const runs of runsIn(b)) for (const r of runs) if (r.note !== undefined && last.get(r.note) !== r) delete r.note;
}
/** Note references in blocks (small raised numbers that name a note of the page); whether every note is referenced. */
function markNoteRefs(blocks: Block[], notes: Note[]): boolean {
  const nums = new Set(notes.map((n) => n.num)); const refs = new Set<number>();
  // (Marks that are no numbers, by the mark: two notes «*» on a page are called in their order.)
  const signs = new Map<string, number[]>(); for (const n of notes) if (n.sign) (signs.get(n.sign) ?? signs.set(n.sign, []).get(n.sign)!).push(n.num);
  for (const b of blocks) for (const runs of runsIn(b)) for (const r of runs) {
    const m = noteDigits(r); if (m && nums.has(toInt(m[1]))) { r.note = toInt(m[1]); refs.add(r.note); continue; }
    const of = signs.size && (r.sup || r.raise) && !r.art ? signs.get(SIGN.exec(r.text)?.[1] ?? '') : undefined;
    if (of) { r.note = of.length > 1 ? of.shift()! : of[0]; r.sign = true; refs.add(r.note); }
  }
  oneRefPerNote(blocks);
  return notes.length > 0 && notes.every((n) => n.num >= 0 && refs.has(n.num));
}

/** Text boxes scattered over a designed page (a worksheet, a slide): lines cut where a wide gap separates
 *  side-by-side texts, then gathered into boxes by nearness and overlap. Null for a page of running text —
 *  one column of lines down the page, verse in two halves, a title over a text — which flows as a document. */
function findPlacedBoxes(body: Line[], W: number, H: number, edit = false): { lines: Line[]; l: number; r: number }[] | null {
  if (body.length < 4) return null;
  // Segments: the stretches of each line between gaps wider than three letters' heights.
  const segs: Line[] = [];
  for (const l of body) {
    const ps = l.pieces.filter((p) => p.text.trim() && p.text !== ' ').sort((a, b) => a.l - b.l);
    if (!ps.length) continue;
    let cur: Piece[] = [ps[0]]; let hi = ps[0].r; const cut: Piece[][] = [];
    for (let i = 1; i < ps.length; i++) { const p = ps[i]; if (p.l - hi > Math.max(l.size * 3, 14)) { cut.push(cur); cur = []; } cur.push(p); hi = Math.max(hi, p.r); }
    cut.push(cur);
    // (The drawn spaces go with the stretch they stand in: without them a box's words were spaced by their gaps
    // alone, and a page that sets its words close — a narrow drawn space — lost every space in its boxes.)
    // (Its extent stays its words'.)
    const parts = cut.map((ws) => subLine(l, ws));
    for (const sp of l.pieces) if (sp.text === '\u2009') { const s = parts.find((x) => sp.l >= x.l - 0.5 && sp.r <= x.r + 0.5); if (s) s.pieces.push(sp); }
    segs.push(...parts);
  }
  if (segs.length === body.length) {
    // (No line is cut: scattered only if the lines themselves stand at many different places.)
    const lefts = new Set(body.map((l) => Math.round(l.l / 12))), rights = new Set(body.map((l) => Math.round(l.r / 12)));
    if (lefts.size < 4 || rights.size < 4) return null;
  }
  // Boxes: a segment joins the box whose last line is just above it and overlaps it sideways.
  type B = { lines: Line[]; l: number; r: number };
  const boxes: B[] = [];
  const overlap = (a: { l: number; r: number }, b: { l: number; r: number }) => Math.min(a.r, b.r) - Math.max(a.l, b.l);
  for (const s of segs.sort((a, b) => b.base - a.base)) {
    let best: B | null = null; let bestGap = Infinity;
    for (const b of boxes) {
      const last = b.lines[b.lines.length - 1]; const gap = last.base - s.base;
      if (gap < -0.5 || gap > Math.max(last.size, s.size) * 2.2) continue;
      if (overlap(b, s) < Math.min(b.r - b.l, s.r - s.l) * 0.3) continue;
      if (gap < bestGap) { best = b; bestGap = gap; }
    }
    if (best) { best.lines.push(s); best.l = Math.min(best.l, s.l); best.r = Math.max(best.r, s.r); } else boxes.push({ lines: [s], l: s.l, r: s.r });
  }
  const dbg = (globalThis as { krDebugP2D?: boolean }).krDebugP2D;
  if (dbg) console.warn('P2D placed-scan', segs.length, body.length, boxes.length, JSON.stringify(boxes.map((b) => [Math.round(b.l), Math.round(b.r), b.lines.length, b.lines[0].pieces.map((p) => p.text).join('').slice(0, 15)])));
  if (boxes.length < 3) return null;
  // Scattered: boxes stand beside one another at heights of their own (not the two halves of verse, whose
  // lines share every baseline), and no box is a column of text down the page.
  const spanOf = (b: B) => [b.lines[b.lines.length - 1].base, b.lines[0].base];
  let beside = 0;
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j]; if (overlap(a, b) > 0) continue;
    const [a0, a1] = spanOf(a), [b0, b1] = spanOf(b); if (Math.min(a1, b1) - Math.max(a0, b0) < 0) continue;
    const shared = a.lines.every((la) => b.lines.some((lb) => Math.abs(la.base - lb.base) < 1)) || b.lines.every((lb) => a.lines.some((la) => Math.abs(la.base - lb.base) < 1));
    if (!shared) beside++;
  }
  // Or boxes narrow and set at many different places across the page, off its middle (a page of running text
  // has its paragraphs between two edges, its headings in the middle; a poem its halves in two columns).
  const span = [Math.min(...boxes.map((b) => b.l)), Math.max(...boxes.map((b) => b.r))];
  const narrow = boxes.filter((b) => b.r - b.l < (span[1] - span[0]) * 0.55);
  const offMid = narrow.filter((b) => Math.abs((b.l + b.r) / 2 - (span[0] + span[1]) / 2) > W * 0.08);
  const scattered = boxes.length >= 4 && narrow.length >= boxes.length * 0.6 && offMid.length >= 3 && new Set(narrow.map((b) => Math.round(b.l / 12))).size >= 3 && new Set(narrow.map((b) => Math.round(b.r / 12))).size >= 3;
  if (dbg) console.warn('P2D placed-beside', beside, 'scattered', scattered, narrow.length, offMid.length);
  if (beside < 2 && !scattered) return null;
  // (For a document to edit, boxes only stacked one under another — none beside another — are the page's text in
  // its order: a heading set in the middle, a list set in, a caption under a figure. Paragraphs, not frames.)
  if (edit && beside < 2) return null;
  // (Boxes whose edges all fall on two lines down the page are columns, whatever cut them.)
  if (new Set(boxes.map((b) => Math.round(b.l / 12))).size <= 2 && new Set(boxes.map((b) => Math.round(b.r / 12))).size <= 2) return null;
  const tall = boxes.filter((b) => b.lines.length >= 6 && b.r - b.l > W * 0.5);
  if (tall.length && tall.reduce((n, b) => n + b.lines.length, 0) > body.length * 0.6) return null;
  if (H <= 0) return null;
  return boxes.map((b) => ({ ...b, lines: b.lines.sort((x, y) => y.base - x.base) }));
}

function subLine(l: Line, pieces: Piece[]): Line {
  return { ...(l.tag ? { tag: l.tag } : {}), pieces, base: l.base, size: l.size, l: Math.min(...pieces.map((p) => p.l)), r: Math.max(...pieces.map((p) => p.r)), rtl: isRtlText(pieces.map((p) => p.text).join('')) };
}

const PRESENTATION = /^[\ufb50-\ufdff\ufe70-\ufefc]$/u;
/** Is this a word font — a glyph per word, under presentation-form codes (the King Fahd Complex QCF fonts)? */
function isWordFont(f: FontInfo, seq: GlyphUse[]): boolean {
  if (f.wordFont) return true;
  if (/^QCF/i.test(f.family)) return seq.every((u) => !u[1] || PRESENTATION.test(u[1]) || !u[1].trim());
  const pres = seq.filter((u) => PRESENTATION.test(u[1]));
  if (seq.length < 3 || pres.length < seq.length * 0.8) return false;
  // Words of a page run through consecutive codes; letters of real text do not.
  let run = 0; const cps = pres.map((u) => u[1].codePointAt(0)!).sort((a, b) => a - b);
  for (let i = 1; i < cps.length; i++) if (cps[i] - cps[i - 1] === 1) run++;
  return run >= (cps.length - 1) * 0.6;
}

/** Rebuild the embedded fonts from their glyphs and how the document uses them (see fontfix.ts). Fonts
 *  that are one face (same family and style: subsets of one font) or that share words (legacy Arabic fonts
 *  holding different letter forms) become one font. Returns family renames for the runs. */
async function buildDocFonts(fonts: Map<string, FontInfo>, store: UseStore, stretched: Set<string>, tick?: (done: number) => Promise<void>): Promise<{ alias: Map<string, string>; byKey: Map<string, string> }> {
  const alias = new Map<string, string>(); const byKey = new Map<string, string>();
  const parent = new Map<string, string>();
  const find = (k: string): string => { let r = k; while (parent.get(r) !== r) r = parent.get(r)!; parent.set(k, r); return r; };
  const union = (a: string, b: string) => { const x = find(a), y = find(b); if (x !== y) parent.set(y, x); };
  const used = [...fonts].filter(([, f]) => f.uses && f.src);
  if ((globalThis as { krDebugP2D?: boolean }).krDebugP2D) for (const [k, f] of fonts) if (!(f.uses && f.src)) console.warn('P2D font-unused', k, f.family, f.uses, !!f.src, !!f.raw, f.legacy, f.wordFont);
  for (const [k] of used) parent.set(k, k);
  // Fonts of one name and style are subsets of one face — unless they draw the same characters with other
  // glyphs: two fonts that only share a name (a maker's own "Times New Roman" that draws Arabic under Latin
  // codes beside the real one; two different fonts a PDF tool called alike). Merged, each character got one of
  // the two glyphs and the other font's text drew the wrong ones; they stay apart, the second under a name of
  // its own. (Told by the characters both set: none of them drawn with the same outline.)
  const drawn = new Map<string, Map<string, Set<string>>>(); // font key → character → its glyphs' outlines
  let index: Map<string, number[]> | null = null; // font key → the lines it sets (worked out when first asked)
  const seqsOf = () => { if (!index) { index = new Map(); for (let si = 0; si < store.seqs.length; si++) { let last = ''; for (const font of store.seqs.fontsAt(si)) if (font !== last) { last = font; const l = index!.get(font) ?? index!.set(font, []).get(font)!; if (l[l.length - 1] !== si) l.push(si); } } } return index; };
  const drawnBy = (k: string): Map<string, Set<string>> => {
    let m = drawn.get(k); if (m) return m; m = new Map(); drawn.set(k, m);
    const f = fonts.get(k)!; const sf = readSfnt(f.src!.data); if (!sf) return m;
    try {
      const r = glyphReader(sf); const cm = cmapGlyphs(sf); const pairs = new Set<string>();
      for (const si of seqsOf().get(k) ?? []) for (const [font, u] of store.seqs.at(si)) if (font === k && u[1] && [...u[1]].length === 1 && u[1].trim() && !COMBINING.test(u[1])) pairs.add(`${u[0]}|${u[1]}`);
      const sc = 1000 / r.upem; const keyOf = new Map<number, string>();
      for (const pr of pairs) {
        const at = pr.indexOf('|'); const g = cm.get(f.src!.toFontChar[pr.slice(0, at)]); if (!g) continue;
        let key = keyOf.get(g);
        if (key === undefined) { const o = r.outline(g); key = o.contours.length ? o.contours.map((c) => c.map((q) => `${Math.round(q.x * sc)},${Math.round(q.y * sc)}`).join(';')).join('|') : ''; keyOf.set(g, key); }
        if (!key) continue;
        const ch = pr.slice(at + 1); (m.get(ch) ?? m.set(ch, new Set()).get(ch)!).add(key);
      }
    } catch { /* unreadable: no evidence either way */ }
    return m;
  };
  // (Two subsets are of one face when no character is drawn with different outlines in them: a character each draws
  // with ONE outline, and another one in the other, is a clash — never merged, whatever else they share. Letters
  // that take several forms (Arabic) can differ by the forms each subset happens to hold; those are not told apart
  // that way: the subsets are one face when they share an outline or too few characters meet to tell.)
  // (Outlines are told the same glyph when they have the same extent, within 12 units of 1000: two subsets of one font drew
  // 港 of Noto Sans CJK JP from contours made another way — one a unit off here, whole contours cut otherwise there — and
  // were taken for two fonts. Another font's glyph under the same character differs in its extent.)
  const extents = new Map<string, [number, number, number, number]>();
  const extentOf = (k: string): [number, number, number, number] => {
    let e = extents.get(k); if (e) return e;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const pt of k.split(/[|;]/)) { const c = pt.indexOf(','); const x = +pt.slice(0, c), y = +pt.slice(c + 1); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    e = [x0, y0, x1, y1]; extents.set(k, e); return e;
  };
  const sameOutline = (p: string, q: string): boolean => {
    if (p === q) return true;
    const a = extentOf(p), b = extentOf(q);
    return a.every((v, i) => Math.abs(v - b[i]) <= 24);
  };
  const anySame = (gs: Set<string>, o: Set<string>): boolean => { for (const g of gs) { if (o.has(g)) return true; for (const h of o) if (sameOutline(g, h)) return true; } return false; };
  const clash = (a: string, b: string): boolean => {
    const x = drawnBy(a), y = drawnBy(b);
    for (const [ch, gs] of x) { const o = y.get(ch); if (o && gs.size === 1 && o.size === 1 && !anySame(gs, o)) { if ((globalThis as { krDebugP2D?: boolean }).krDebugP2D) console.warn('P2D clash', fonts.get(a)!.family, ch, JSON.stringify(extentOf([...gs][0])), JSON.stringify(extentOf([...o][0]))); return true; } }
    return false;
  };
  const alike = (a: string, b: string): boolean => {
    if (clash(a, b)) return false;
    const x = drawnBy(a), y = drawnBy(b); let common = 0;
    for (const [ch, gs] of x) { const o = y.get(ch); if (!o) continue; common++; if (anySame(gs, o)) return true; }
        return common < 3;
  };
  // (A PDF joined from several — a book's volumes — holds a font once for each: copies of one file, told by their glyphs'
  // numbers, are one font whatever each happens to draw — a letter met joined in one and alone in the other is no clash.)
  const copies = new Map<string, Copy | null>();
  const copyOf = (k: string): Copy | null => { let c = copies.get(k); if (c === undefined) { const f = fonts.get(k)!; c = f.wordFont ? null : readCopy(f.raw); copies.set(k, c); } return c; };
  const oneFile = (a: string, b: string): boolean => { const x = copyOf(a), y = copyOf(b); return !!x && !!y && sameFile(x, y); };
  // (A subset joins a group when it is alike to its first member and clashes with none of the others: it was put with
  // a second one that draws a letter another way when it met only the first.)
  const byFace = new Map<string, string[][]>();
  const firstName = new Map<string, string>(); // a group's first font → the name its font gets
  const taken = new Set([...fonts.values()].map((f) => f.family));
  for (const [k, f] of used) {
    const key = `${f.family}|${f.bold}|${f.italic}`; const gs = byFace.get(key);
    if (!gs) { byFace.set(key, [[k]]); continue; }
    const o = gs.find((m) => m.some((r) => oneFile(r, k))) ?? gs.find((m) => alike(m[0], k) && m.every((r) => !clash(r, k)));
    if (o) { union(o[0], k); o.push(k); continue; }
    gs.push([k]);
    let n = gs.length, name: string; do { const no = ` (${n++})`; name = f.family.slice(0, 31 - no.length).trimEnd() + no; } while (taken.has(name));
    taken.add(name); firstName.set(k, name);
  }
  // Legacy fonts are one font when they meet inside words often (a bold face meets the regular one only now
  // and then, where a phrase in bold runs into its quote mark).
  const meet = new Map<string, number>();
  for (let si = 0; si < store.seqs.length; si++) for (let i = 1, seq = store.seqs.fontsAt(si); i < seq.length; i++) {
    const a = seq[i - 1], b = seq[i];
    if (a !== b && parent.has(a) && parent.has(b) && fonts.get(a)!.legacy && fonts.get(b)!.legacy) { const k = a < b ? `${a}\n${b}` : `${b}\n${a}`; meet.set(k, (meet.get(k) ?? 0) + 1); }
  }
  const most = new Map<string, number>();
  for (const [k, n] of meet) for (const f of k.split('\n')) most.set(f, Math.max(most.get(f) ?? 0, n));
  for (const [k, n] of meet) {
    const [a, b] = k.split('\n');
    if (n >= 3 && n >= most.get(a)! * 0.2 && n >= most.get(b)! * 0.2) union(a, b);
  }
  const groups = new Map<string, string[]>();
  for (const [k] of used) { const r = find(k); (groups.get(r) ?? groups.set(r, []).get(r)!).push(k); }
  // (A font told apart from its namesake: it and its subsets go by their own name, and so do their runs.)
  const ownFamily = new Map<string, string>(); // font key → the family it had (what `stretched` knows it by)
  for (const keys of groups.values()) {
    const name = keys.map((k) => firstName.get(k)).find(Boolean); if (!name) continue;
    for (const k of keys) { const f = fonts.get(k)!; ownFamily.set(k, f.family); f.family = name; byKey.set(k, name); }
  }
  const debug = (globalThis as { krDebugP2D?: boolean }).krDebugP2D;
  // (A font's lines found from the index of the lines each font sets, in the book's order — not by going through
  // every line of the book for each font: a book of a thousand pages has a hundred and fifty thousand.)
  const linesOf = (keys: string[]): number[] => {
    if (keys.length === 1) return seqsOf().get(keys[0]) ?? [];
    const all = new Set<number>(); for (const k of keys) for (const si of seqsOf().get(k) ?? []) all.add(si);
    return [...all].sort((a, b) => a - b);
  };
  // The glyph each code of a font draws.
  const glyphsOf = (k: string): Map<number, number> => { const m = new Map<number, number>(), f = fonts.get(k)!, sf = readSfnt(f.src!.data); if (sf) try { const cm = cmapGlyphs(sf); for (const [code, fc] of Object.entries(f.src!.toFontChar)) { const g = cm.get(fc); if (g) m.set(+code, g); } } catch { /* unreadable: none */ } return m; };
  let nGroup = 0, lastTick = performance.now();
  // (Each font built by the font workers while the next is got ready here; put in place in the groups' order.)
  const builder = fontBuilder();
  const builds: { keys: string[]; lead: FontInfo; lines: ReturnType<LinePack['done']>; built: Promise<Uint8Array | null> }[] = [];
  for (const keys of groups.values()) {
    if (tick && performance.now() - lastTick > 30) { await tick(nGroup / groups.size); lastTick = performance.now(); }
    nGroup++;
    keys.sort((a, b) => (fonts.get(b)!.uses ?? 0) - (fonts.get(a)!.uses ?? 0));
    const lead = fonts.get(keys[0])!;
    // A complete TrueType font with a Unicode map is carried as it is.
    // A font of its own with a Unicode map that has the characters the document sets in it is carried as it is.
    // (Its characters as the runs will have them: a presentation form read as its letter — a word font's codes
    // stay as they are — and a sign font's symbol table counted, where its kept codes are looked up. Measured on
    // the glyphs' own text, the forms a Word-made subset maps passed, the letters the runs carry did not, and the
    // font was neither rebuilt nor embedded: "Droid Arabic Naskh" fell back to whatever Word had.)
    // (Every Arabic letter must be there: a letter that falls back to another font breaks its word's joining —
    // a «خ» missing from a subset showed 55 times in a stranger's shape. A missing sign or digit or two still may.)
    // (Copies of one file count as one font: see fontjoin.ts. So does a copy that lacks only letters its pages draw joined.)
    const files: string[][] = []; for (const k of keys) { const f = files.find((m) => oneFile(m[0], k)); if (f) f.push(k); else files.push([k]); }
    if (files.length === 1 && lead.raw && !lead.legacy) {
      const cov = new Set<number>(); try { for (const k of keys) for (const w of [false, true]) for (const c of cmapCoverage(fonts.get(k)!.raw!, w)) cov.add(c); } catch { /* unreadable */ }
      if (cov.size) {
        const used = new Set<number>(), own = new Set(keys);
        const asRun = (s: string) => (lead.wordFont || !/[ﭐ-﷯ﹰ-﻿]/.test(s) ? s : s.normalize('NFKC'));
        const each = (f: (k: string, u: GlyphUse) => void) => { for (const si of linesOf(keys)) for (const [font, u] of store.seqs.at(si)) if (own.has(font)) f(font, u); };
        each((_, u) => { for (const ch of asRun(u[1])) { const c = ch.codePointAt(0)!; if (c > 0x20 && !(c >= 0x200b && c <= 0x200f) && c !== 0xffff && !COMBINING.test(ch)) used.add(c); } });
        let ok = 0, letters = 0; for (const c of used) if (cov.has(c)) ok++; else if (ARABIC_LETTER.test(String.fromCodePoint(c))) letters++;
        const whole = !used.size || (ok / used.size >= 0.97 && !letters);
        if (keys.length === 1 && whole) continue;
        const cs = keys.map(copyOf); let raw: Uint8Array | null = null;
        if (cs.every((c) => c)) try {
          // (Which glyphs the pages draw for each of its letters: asked only where one is missing.)
          const drawn = new Map<string, Set<number>>();
          if (letters) { const of = new Map(keys.map((k) => [k, glyphsOf(k)])); each((k, u) => { const g = of.get(k)!.get(u[0]), t = [...asRun(u[1])].filter((c) => !COMBINING.test(c)).join(''); if (g && t) (drawn.get(t) ?? drawn.set(t, new Set()).get(t)!).add(g); }); }
          raw = carriedWhole(cs as Copy[], used, drawn);
        } catch (e) { if (debug) console.warn('P2D font not joined', lead.family, e); }
        // (Only a font that may travel in a document to edit; another is made anew from the pages' glyphs, as before.)
        if (raw && embeddable(raw)) {
          lead.raw = raw; lead.cov = undefined; lead.winCov = undefined; lead.noUnicode = false;
          for (const k of keys.slice(1)) { const f = fonts.get(k)!; if (f.family !== lead.family) alias.set(f.family, lead.family); f.raw = undefined; }
          continue;
        }
      }
    }
    // (One source for each file: its copies' glyphs under the numbers they share.)
    const sources: GlyphSource[] = []; const c2g = new Map<string, Map<number, number>>(); const idx = new Map<string, number>(); const datas: Uint8Array[] = [];
    for (const file of files) {
      const one = file.map((k) => fonts.get(k)!.src!.data), cs = file.length > 1 ? one.map(readCopy) : [];
      const units: [Uint8Array, string[]][] = cs.length && cs.every((c) => c && c.n === cs[0]!.n) ? [[joinCopies(cs as Copy[]), file]] : file.map((k, i) => [one[i], [k]]);
      for (const [data, ks] of units) {
        const sf = readSfnt(data); if (!sf) continue;
        try {
          const r = glyphReader(sf); const vm = verticalMetrics(sf);
          for (const k of ks) { c2g.set(k, glyphsOf(k)); idx.set(k, sources.length); }
          sources.push({ outline: r.outline, upem: r.upem, ...vm }); datas.push(data);
        } catch (e) { if (debug) console.warn('P2D font read failed', lead.family, e); }
      }
    }
    if (!sources.length) continue;
    const member = new Set(keys);
    // (Its lines packed as they are made — for the font worker, and never all of them as arrays at once — with the
    // screen given its turn every 30 ms: a book's main font sets most of its glyphs.)
    const pack = new LinePack(); let slice = performance.now();
    for (const si of linesOf(keys)) {
      const seq = store.seqs.at(si);
      let cur: Use[] = [];
      const push = (x: Use[]) => pack.add(x, seq.rtl);
      for (const [font, u] of seq) {
        const i = member.has(font) ? idx.get(font) : undefined;
        if (i === undefined) { if (cur.length) push(cur); cur = []; continue; }
        const g = c2g.get(font)!.get(u[0]); if (!g) continue;
        cur.push([i * 65536 + g, u[1], u[2], u[3], u[4], u[5], u[6]]);
      }
      if (cur.length) push(cur);
      if (tick && performance.now() - slice > 30) { await tick(nGroup / groups.size); slice = lastTick = performance.now(); }
    }
    const lines = pack.done();
    // The space code's glyph, when it is a blank one (a legacy font's "space" may be a letter).
    let sp = !lead.legacy && lead.spaceCode !== undefined && idx.has(keys[0]) ? c2g.get(keys[0])!.get(lead.spaceCode) : undefined;
    if (sp !== undefined) { try { if (sources[idx.get(keys[0])!].outline(sp).contours.length) sp = undefined; } catch { sp = undefined; } }
    const meta = { family: lead.family, bold: lead.bold, italic: lead.italic, raw: !!lead.wordFont, tatweel: keys.some((k) => stretched.has(ownFamily.get(k) ?? fonts.get(k)!.family)), space: spaceEm(lead, keys.flatMap((k) => fonts.get(k)!.gaps ?? [])) };
    const spaceGid = sp === undefined ? undefined : idx.get(keys[0])! * 65536 + sp;
    const family = lead.family;
    builds.push({ keys, lead, lines, built: builder.build(datas, lines, meta, spaceGid, () => buildFont(sources, unpackLines(lines), meta, spaceGid)).catch((e) => { console.warn('P2D font rebuild failed', family, e); return null; }) });
  }
  try {
    for (let bi = 0; bi < builds.length; bi++) {
      const { keys, lead, lines, built: pending } = builds[bi]; (builds as unknown[])[bi] = null; // (each let go once in place)
      if (tick && performance.now() - lastTick > 30) { await tick(bi / builds.length); lastTick = performance.now(); }
      const built = await pending;
      if (debug) console.warn('P2D rebuilt', lead.family, keys.length, lines.rtl.length, built?.length, built ? (() => { try { const c = cmapCoverage(built); return `cov=${c.size} ${[...c].slice(0, 12).map((x) => x.toString(16)).join(' ')}`; } catch (e) { return `cov-err ${String(e)}`; } })() : '', JSON.stringify(unpackLines(lines).slice(0, 2).map((l) => l.slice(0, 4).map((u) => [u[0] >> 16, u[0] & 0xffff, u[1]]))));
      if (!built) continue;
      // (Its coverage is the new font's: the symbol table read from the PDF's copy no longer describes it.)
      lead.raw = built; lead.cov = undefined; lead.winCov = undefined; lead.rebuilt = true; lead.noUnicode = false;
      for (const k of keys.slice(1)) { const f = fonts.get(k)!; if (f.family !== lead.family) alias.set(f.family, lead.family); f.raw = undefined; }
    }
  } finally { builder.end(); }
  return { alias, byKey };
}

/** The font workers of a job (src/pdf2docx.fonts.worker.ts: one, two where there are cores to spare), started when
 *  the first font is sent and ended with the job. A font is built here instead where workers cannot start or one
 *  fails: the same font, on this thread. */
function fontBuilder(): { build(datas: Uint8Array[], lines: ReturnType<LinePack['done']>, meta: Parameters<typeof buildFont>[2], spaceGid: number | undefined, here: () => Uint8Array | null): Promise<Uint8Array | null>; end(): void } {
  type Wait = { res: (b: Uint8Array | null) => void; rej: (e: unknown) => void; here: () => Uint8Array | null };
  const pool: { w: Worker; waiting: Map<number, Wait> }[] = []; let broken = (globalThis as { krFontWorkers?: boolean }).krFontWorkers === false || typeof Worker === 'undefined';
  let n = 0;
  const fallBack = (waiting: Map<number, Wait>) => { for (const x of waiting.values()) { try { x.res(x.here()); } catch (e) { x.rej(e); } } waiting.clear(); };
  const start = () => {
    const size = Math.min(2, Math.max(1, Math.floor((navigator.hardwareConcurrency || 2) / 4)));
    for (let i = 0; i < size; i++) {
      try {
        const w = new Worker(new URL('./pdf2docxfonts.js', import.meta.url), { type: 'module' }); liveWorkers.add(w);
        const s = { w, waiting: new Map<number, Wait>() }; pool.push(s);
        w.onmessage = (e: MessageEvent<import('./fontpack').FontDone>) => { const x = s.waiting.get(e.data.id); if (!x) return; s.waiting.delete(e.data.id); if (e.data.error) x.rej(new Error(e.data.error)); else x.res(e.data.built); };
        w.onerror = (e) => { e.preventDefault(); broken = true; fallBack(s.waiting); };
      } catch { broken = true; }
    }
  };
  return {
    build(datas, lines, meta, spaceGid, here) {
      if (!broken && !pool.length) start();
      const s = pool.filter(() => !broken).sort((a, b) => a.waiting.size - b.waiting.size)[0];
      if (broken || !s) return Promise.resolve().then(here);
      const id = ++n;
      return new Promise((res, rej) => {
        s.waiting.set(id, { res, rej, here });
        // (A font's bytes that are part of a bigger buffer are sent alone: a view is sent with its whole buffer.)
        const own = datas.map((d) => (d.byteOffset === 0 && d.byteLength === d.buffer.byteLength ? d : d.slice()));
        s.w.postMessage({ id, datas: own, meta, spaceGid, ...lines } satisfies import('./fontpack').FontJob);
      });
    },
    end() { for (const s of pool) { s.w.terminate(); liveWorkers.delete(s.w); fallBack(s.waiting); } pool.length = 0; },
  };
}

/** An Arabic letter (one that joins its word, or a hamza / alef form): not a mark, digit, sign or punctuation. */
const ARABIC_LETTER = /[ؠ-ؿف-يٮٯٱ-ۓەۮۯۺ-ۼۿ]/;

/** The width of a font's space (em): the width it declares where it has a space (its Unicode map has one, or
 *  the page draws it); else a monospaced face's advance; else the word gap the page shows in it — the median of
 *  its gaps near the narrowest (a justified line's gaps sit about the natural one; bold and italic faces are
 *  measured on their own lines); else by weight. (The 25th percentile of the gaps, or code 32's width taken for a space, gave TeX's
 *  faces a space of half an em: headings letter-spaced, justified lines that no longer fit.) */
function spaceEm(fi: FontInfo, gaps = fi.gaps ?? []): number {
  if (fi.spaceW !== undefined && (fi.spaceDecl || fi.drawnSp)) return fi.spaceW;
  if (fi.adv) return fi.adv;
  // (The gaps about the narrow end only: a wrapped title's stretched first line, the quad after a section's
  // number and a sentence's wider end are not the font's space — TeX's bold title showed 0.47 em on one line,
  // 0.375 on the next.)
  if (gaps.length >= 5) { const s = [...gaps].sort((x, y) => x - y); const q = s[Math.floor(s.length / 4)]; return Math.min(0.5, Math.max(0.2, median(s.filter((g) => g <= q * 1.2)))); }
  return fi.bold ? 0.38 : 0.33;
}

/** Runs set in fonts merged into another take its name, and runs that now match are joined (Arabic joins only
 *  within a run). */
function renameRuns(pg: PageModel, alias: Map<string, string>, byKey = new Map<string, string>()) {
  const fix = (runs: Run[]) => {
    for (const r of runs) r.font = (r.fk !== undefined ? byKey.get(r.fk) : undefined) ?? alias.get(r.font) ?? r.font;
    for (let i = runs.length - 1; i > 0; i--) {
      const a = runs[i - 1], b = runs[i];
      if (a.font === b.font && a.size === b.size && a.bold === b.bold && a.italic === b.italic && a.color === b.color && a.sup === b.sup && a.rtl === b.rtl && a.raise === b.raise
        && a.cs === b.cs && a.spacing === b.spacing && !(a.spacing! > 0) && !a.art && !b.art
        && a.note === undefined && b.note === undefined && !a.br && !b.br && b.tab === undefined && !b.ln) {
        if (a.kText !== undefined || b.kText !== undefined) a.kText = (a.kText ?? a.text) + (b.kText ?? b.text);
        a.text += b.text; runs.splice(i, 1);
      }
    }
  };
  eachRunList(pg, fix);
}

/** Every list of runs a page holds: its paragraphs', table cells', notes', running heads', boxes'. */
export function eachRunList(pg: PageModel, fix: (runs: Run[]) => void): void {
  const over = (pic?: Omit<Pic, 'y'>) => { for (const bx of pic?.words ?? []) fix(bx.runs); };
  const block = (b: Block) => { if (b.kind === 'p') { fix(b.runs); for (const d of b.drawn ?? []) over(d.pic); for (const r of b.runs) over(r.art?.pic); } else for (const row of b.rows) for (const cell of row) fix(cell); };
  for (const b of [...pg.body, ...pg.header, ...pg.footer, ...pg.notesRaw, ...pg.notes.flatMap((n) => n.paras), ...(pg.regions ?? []).flatMap((r) => r.cols.flat()), ...(pg.leadCols?.region.cols.flat() ?? []), ...(pg.placed ?? []).flatMap((x) => x.blocks)]) block(b);
  for (const f of pg.furniture) fix(f.runs);
  for (const pp of pg.vert?.paras ?? []) fix(pp.runs);
  for (const bx of pg.boxes ?? []) fix(bx.runs);
}

/** Code points a word font's glyphs are filed under when fonts of them are merged: Arabic presentation forms
 *  (letters, so right to left like the codes the Quran fonts use themselves — a private-use code is left to
 *  right, and a verse's words would come out in the wrong order — and none the shapers treat apart: no
 *  harakat forms, no word ligatures like ﷲ). */
const WORD_CODES: number[] = (() => { const out: number[] = []; for (const [a, z] of [[0xfb50, 0xfdc7], [0xfe80, 0xfefc]]) for (let c = a; c <= z; c++) if (/\p{Script=Arabic}/u.test(String.fromCharCode(c)) && /\p{Lo}/u.test(String.fromCharCode(c))) out.push(c); return out; })();

/**
 * The Quran's word fonts (QCF: a font per page of the mushaf, each glyph a whole word filed under a code that
 * every page's font uses again for another word) put together into a few fonts: each word's glyph copied as it
 * is — outline and advance — under a code of its own, the runs' codes changed to match. A book quoting the
 * Quran carried a font per page it quotes (263 in one, Word's font list full of them); now a font for each set
 * of fonts that measure alike (units per em, ascent and descent, space), as many words as there are codes.
 * The runs' text was never the words (presentation-form codes standing for glyphs); it stays codes. A font
 * with shaping or kerning tables, a code it has no glyph for, or more words than codes, stays as it is.
 */
function mergeWordFonts(fonts: Map<string, FontInfo>, pages: PageModel[]): void {
  // (Of a name's copies, the one the text was set in — rebuilt or carried — as the font table would pick it; two
  // such copies of one name are left alone.)
  const cand = new Map<string, FontInfo[]>();
  for (const f of fonts.values()) if (f.wordFont && f.raw && /^QCF/i.test(f.family)) (cand.get(f.family) ?? cand.set(f.family, []).get(f.family)!).push(f);
  const fam = new Map<string, FontInfo>();
  for (const [k, list] of cand) { const live = list.filter((f) => f.uses || f.rebuilt); const pick = live.length ? live : list; if (pick.length === 1) fam.set(k, pick[0]); }
  if (fam.size < 2) return;
  const used = new Map<string, Set<number>>();
  for (const pg of pages) eachRunList(pg, (runs) => { for (const r of runs) if (fam.has(r.font)) { const u = used.get(r.font) ?? used.set(r.font, new Set()).get(r.font)!; for (const ch of r.text + (r.kText ?? '')) u.add(ch.codePointAt(0)!); } });
  const i16 = (t: Uint8Array | undefined, o: number) => (t && t.length >= o + 2 ? new DataView(t.buffer, t.byteOffset, t.byteLength).getInt16(o) : 0);
  const lookups = (t: Uint8Array | undefined) => { if (!t || t.length < 10) return 0; const d = new DataView(t.buffer, t.byteOffset, t.byteLength); const ll = d.getUint16(8); return ll && ll + 2 <= t.length ? d.getUint16(ll) : 0; };
  type Word = { outline: Outline; key: string };
  const groups = new Map<string, { name: string; words: Map<number, Word>; space?: Outline; upem: number; asc: number; desc: number; gap: number; os2: Uint8Array; rebuilt: boolean }[]>();
  for (const [name, f] of fam) {
    const chars = used.get(name); if (!chars?.size) continue;
    const sf = readSfnt(f.raw!); if (!sf || sf.cff) continue;
    const os2 = sf.tables.get('OS/2'); if (!os2 || os2.length < 78) continue;
    if (lookups(sf.tables.get('GSUB')) || lookups(sf.tables.get('GPOS')) || sf.tables.has('kern')) continue;
    let cm: Map<number, number>, rd: ReturnType<typeof glyphReader>;
    try { cm = cmapGlyphs(sf); rd = glyphReader(sf); } catch { continue; }
    const words = new Map<number, Word>(); let space: Outline | undefined; let ok = true;
    for (const c of chars) {
      if (c === 0xa0) continue; // (a no-break space Word finds elsewhere, as it did for the page)
      const g = cm.get(c); if (!g) { ok = false; break; }
      let o: Outline; try { o = rd.outline(g); } catch { ok = false; break; }
      if (c === 0x20) { space = o; continue; }
      words.set(c, { outline: o, key: `${o.adv}|${JSON.stringify(o.contours)}` });
    }
    if (!ok || words.size > WORD_CODES.length) continue;
    const hh = sf.tables.get('hhea');
    // (Fonts that measure alike: the merged font's lines and spaces are each of theirs.)
    const key = [rd.upem, i16(hh, 4), i16(hh, 6), i16(hh, 8), ...[68, 70, 72, 74, 76].map((o) => i16(os2, o)), space ? space.adv : -1, f.rebuilt ? 1 : 0].join('|');
    (groups.get(key) ?? groups.set(key, []).get(key)!).push({ name, words, space, upem: rd.upem, asc: i16(hh, 4), desc: i16(hh, 6), gap: i16(hh, 8), os2, rebuilt: !!f.rebuilt });
  }
  const taken = new Set([...fonts.values()].map((f) => f.family));
  let n = 0;
  const rename = new Map<string, { to: string; map: Map<number, number> }>();
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    members.sort((a, b) => a.name.localeCompare(b.name));
    let chunk: typeof members = [];
    const flush = () => {
      if (chunk.length < 2) { chunk = []; return; }
      let to: string; do { to = `QCF Merged ${++n}`; } while (taken.has(to));
      const outlines: Outline[] = [{ contours: [], adv: 0 }]; const map = new Map<number, number>(); const byKey = new Map<string, number>();
      const m0 = chunk[0];
      if (m0.space) { outlines.push(m0.space); map.set(0x20, outlines.length - 1); }
      for (const m of chunk) {
        const conv = new Map<number, number>();
        for (const [c, w] of m.words) {
          // (One word drawn alike on two pages is one glyph, under one code.)
          let code = byKey.get(w.key);
          if (code === undefined) { code = WORD_CODES[byKey.size]; byKey.set(w.key, code); outlines.push(w.outline); map.set(code, outlines.length - 1); }
          conv.set(c, code);
        }
        rename.set(m.name, { to, map: conv });
      }
      const data = plainFont({ family: to, upem: m0.upem, asc: m0.asc, desc: m0.desc, gap: m0.gap }, outlines, map, m0.os2);
      fonts.set(`kr-words-${n}`, { family: to, bold: false, italic: false, raw: data, rebuilt: m0.rebuilt, wordFont: true, uses: chunk.reduce((a, m) => a + (fam.get(m.name)!.uses ?? 0), 0) });
      taken.add(to); chunk = [];
    };
    for (const m of members) {
      // (Distinct words so far in this font, give or take one drawn alike on two pages.)
      const have = new Set(chunk.flatMap((x) => [...x.words.values()].map((w) => w.key)));
      const more = [...m.words.values()].filter((w) => !have.has(w.key)).length;
      if (have.size + more > WORD_CODES.length) flush();
      chunk.push(m);
    }
    flush();
  }
  if (!rename.size) return;
  for (const pg of pages) eachRunList(pg, (runs) => {
    for (const r of runs) {
      const x = rename.get(r.font); if (!x) continue;
      const conv = (t: string) => [...t].map((ch) => { const c = x.map.get(ch.codePointAt(0)!); return c === undefined ? ch : String.fromCharCode(c); }).join('');
      r.text = conv(r.text); if (r.kText !== undefined) r.kText = conv(r.kText); r.font = x.to;
    }
  });
  for (const f of fonts.values()) if (rename.has(f.family)) f.raw = undefined;
  if ((globalThis as { krDebugP2D?: boolean }).krDebugP2D) console.warn('P2D words', JSON.stringify([...rename].map(([k, v]) => [k, v.to, [...v.map].map(([a, b]) => [a.toString(16), b.toString(16)])])));
}

/** A short hash of a font file (its first and last kilobytes and its length), to know it again. */
function fnv(b: Uint8Array): number { let h = 0x811c9dc5; const step = (i: number) => { h ^= b[i]; h = Math.imul(h, 0x01000193); }; for (let i = 0; i < Math.min(1024, b.length); i++) step(i); for (let i = Math.max(1024, b.length - 1024); i < b.length; i++) step(i); return h >>> 0; }

/** A haraka drawn on its own (another colour than its letter, so the page draws it apart) goes into its letter's
 *  text (see attachMarks). What it was is kept: its glyph goes with the letter's, so the rebuilt font learns the
 *  mark's glyph and where it sits on that letter (lost, the font had an empty mark and the haraka vanished); and
 *  its colour, when not the letter's, so the run can be cut there — Word colours a mark of its own run. */
function keepMark(m: Piece, host: Piece, base: string): void {
  const mark = m.text.trim();
  if (m.color !== host.color && !m.hidden) (host.tints ??= []).push({ base, mark, color: m.color });
  if (!m.codes?.length || !host.codes?.length || m.font !== host.font) return;
  const cx = (m.l + m.r) / 2;
  for (const u of m.codes) {
    if (!u[0]) continue;
    // (The letter's glyph the mark stands over — or the nearest — takes the mark into its text.)
    let k = -1, bd = Infinity;
    host.codes.forEach((h, i) => { if (!h[1] || !h[5]) return; const x0 = h[2], x1 = h[2] + h[5] * h[4]; const d = cx < x0 ? x0 - cx : cx > x1 ? cx - x1 : 0; if (d < bd) { bd = d; k = i; } });
    if (k < 0) return;
    const h = host.codes[k];
    const ch = u[1] && [...u[1]].every((c) => COMBINING.test(c)) ? u[1] : mark;
    // (Not onto a glyph whose text is not trusted, nor twice onto one that names the mark already.)
    if (h[1] !== '\uffff' && !h[1].includes(ch)) host.codes[k] = [h[0], h[1] + ch, h[2], h[3], h[4], h[5], h[6]];
    host.codes.splice(k + 1, 0, [u[0], '', u[2], u[3], u[4], 0, h[6]]);
  }
}

/** A page's words, each with its place; its numbers apart. */
type Said = { t: string; n: number; l: number; r: number; y: number; h: number }[];
type Near = { pages: number; on: (n: number) => Promise<Said | null>; /** Lines at one place on page after page that are no page furniture (a table's head). */ never: Set<string> };
function saidOn(items: unknown[]): Said {
  return (items as { str?: string; transform: number[]; width: number; height: number }[]).flatMap((it) => {
    const s = it.str?.trim(); if (!s) return []; const d = /\p{Nd}+/u.exec(s);
    return [{ t: s.replace(/\p{Nd}+/gu, '#'), n: d ? [...d[0]].reduce((v, c) => v * 10 + ((c.charCodeAt(0) - (c >= '\u06f0' ? 0 : 0x30)) & 15), 0) : -1, l: it.transform[4], r: it.transform[4] + it.width, y: it.transform[5], h: it.height }];
  });
}
/** Another page's words, the last few pages' kept: page after page asks for the same ones. */
export function nearPages(pages: number, get: (n: number) => Promise<import('pdfjs-dist').PDFPageProxy>): Near {
  const kept = new Map<number, Promise<Said | null>>();
  return { pages, never: new Set(), on: (n) => {
    if (n < 1 || n > pages) return Promise.resolve(null);
    let v = kept.get(n); if (!v) { kept.set(n, v = get(n).then(async (pg) => { const tc = await (prefetched.get(pg) ?? pg.getTextContent()); shown(pg, tc); return saidOn(tc.items); }).catch(() => null)); if (kept.size > 12) kept.delete(kept.keys().next().value!); }
    return v;
  } };
}
/** Which words of a page with no tags are its running head or foot by the pages near it having them too, at the same place, a page number in
 *  step. (Asked only where the white round them cannot tell: more than one short line at the page's edge, or one the text comes close to.) */
async function repeated(items: unknown[], page: number, H: number, near: Near): Promise<Set<number> | null> {
  const all = (items as { str?: string; transform: number[]; width: number; height: number }[]).map((it, i) => ({ i, ...(saidOn([it])[0] ?? { t: '' }) })).filter((x): x is Said[0] & { i: number } => !!x.t);
  type Row = { y: number; at: typeof all }; const rows: Row[] = [];
  for (const x of [...all].sort((a, b) => b.y - a.y)) { const o = rows[rows.length - 1]; if (o && o.y - x.y < 0.3) o.at.push(x); else rows.push({ y: x.y, at: [x] }); }
  if (rows.length < 3) return null;
  const wide = Math.max(...all.map((x) => x.r)) - Math.min(...all.map((x) => x.l)), size = median(all.map((x) => x.h));
  const short = (o: Row) => o.at.reduce((v, x) => v + x.r - x.l, 0) < wide * 0.55 || o.at.every((x) => x.h < size * 0.85);
  const edge = (from: Row[], inBand: (y: number) => boolean) => {
    const got: Row[] = []; for (const o of from) { if (got.length > 7 || !inBand(o.y) || !short(o)) break; got.push(o); }
    const next = from[got.length], last = got[got.length - 1];
    return got.length === 1 && next && Math.abs(last.y - next.y) > 2.2 * Math.max(last.at[0].h, next.at[0].h) ? [] : got;
  };
  // (The page number stands higher on a page of other margins: a lone number at the foot of the page, as on the pages near it.)
  const low = rows[rows.length - 1], alone = low.at.length === 1 && low.at[0].t === '#' && low.y < H * 0.25 ? low.at[0] : undefined;
  const maybe = [...edge(rows, (y) => y > H * 0.82), ...edge([...rows].reverse(), (y) => y < H * 0.16)]; if (!maybe.length && !alone) return null;
  const by: { d: number; said: Said }[] = []; for (const d of [-2, -1, 1, 2]) { const said = await near.on(page + d); if (said) by.push({ d, said }); }
  const need = near.pages <= 3 ? 1 : 2, spot = (a: Said[0], b: Said[0], up = 1) => Math.abs(a.y - b.y) < up && (Math.abs(a.l - b.l) < 2 || Math.abs(a.r - b.r) < 2 || Math.abs(a.l + a.r - b.l - b.r) < 4);
  // (A number that counts up with the pages may stand a hair higher on the left ones than on the right.)
  const same = (a: Said[0], b: Said[0], d: number) => a.t === b.t && (/^[^\p{L}#]*#[^\p{L}#]*$/u.test(a.t) ? b.n - a.n === d && spot(a, b, 3) : spot(a, b) && (a.n === b.n || (b.n - a.n === d && a.h < size * 1.2)));
  const out = new Set<number>(), counts = (x: Said[0]) => x.n >= 0 && by.filter(({ d, said }) => said.some((q) => q.n - x.n === d && same(x, q, d))).length >= need;
  if (alone && by.filter(({ d, said }) => { const y = Math.min(...said.map((q) => q.y)), q = said.filter((x) => x.y < y + 1); return q.length === 1 && q[0].t === '#' && q[0].n - alone.n === d; }).length >= need) out.add(alone.i);
  // (The page's notes are no running foot, «Ibid.» on page after page at one height either: small lines, from one that begins with a number — before it on its line or
  // raised over it, and called in the text where it counts up with the pages as a foot's would — down to a wide gap.)
  const notes = new Set<Row>(); { let last: { o: Row; h: number } | undefined;
    for (const o of rows) {
      if (o.y > H * 0.75 || !o.at.some((x) => /\p{L}/u.test(x.t))) continue; const h = median(o.at.map((x) => x.h)), small = h < size * 0.97;
      const led = small && all.some((x) => {
        if (x.n < 0 || x.n > 999 || x.y - o.y > h * 0.7 || o.y - x.y > 0.3 || !/^[([]?#[)\].]?(\s*\p{L}|$)/u.test(x.t)) return false; const more = o.at.filter((q) => q !== x), l = Math.min(...more.map((q) => q.l)), r = Math.max(...more.map((q) => q.r));
        return (!more.length || (x.r < l + 1 && l - x.r < h * 6) || (x.l > r - 1 && x.l - r < h * 6)) && (!counts(x) || all.some((q) => q.n === x.n && q.y > o.y + h && q.h < size * 0.85 && /^[([]?#[)\]]?$/.test(q.t)));
      });
      if (led || (small && last && last.o.y - o.y < 1.9 * Math.max(h, last.h))) { notes.add(o); last = { o, h }; } else last = undefined;
    } }
  for (const o of maybe) {
    const hits = o.at.filter((x) => by.filter(({ d, said }) => said.some((q) => same(x, q, d))).length >= need); if (!hits.length || (o.y < H / 2 && notes.has(o))) continue;
    // (A letter or a full stop of a longer line that chances to stand where one does on the pages near is no foot of theirs.)
    { const ink = (v: typeof all) => v.reduce((n, x) => n + x.r - x.l, 0); if (!hits.some(counts) && ink(hits) < ink(o.at) * 0.5) continue; }
    // (A number with other words right beside it, be it raised over them, only chances to count up with the pages: a note's or a list's own.)
    if (!hits.some((x) => /\p{L}/u.test(x.t)) && all.some((x) => Math.abs(x.y - o.y) < 0.6 * Math.max(x.h, hits[0].h) && !hits.includes(x) && hits.some((q) => Math.max(q.l - x.r, x.l - q.r) < size * 2))) continue;
    // (Said on a page near at another height too, it is that page's text — a table's column heads, said again where the table goes on.)
    const t = [...hits].sort((a, b) => a.l - b.l).map((x) => x.t).join(''), key = `${t}|${Math.round(o.y)}`;
    if (/\p{L}/u.test(t) && (near.never.has(key) || by.some(({ said }) => { const at = new Map<number, Said>(); for (const q of said) if (Math.abs(q.y - o.y) > 3) (at.get(Math.round(q.y)) ?? at.set(Math.round(q.y), []).get(Math.round(q.y))!).push(q); return [...at.values()].some((v) => v.sort((a, b) => a.l - b.l).map((q) => q.t).join('').includes(t)); }))) { near.never.add(key); continue; }
    // (A number or a mark that never changes goes with words that repeat beside it.)
    for (const x of o.at) if (hits.includes(x) || by.filter(({ said }) => said.some((q) => q.t === x.t && q.n === x.n && spot(x, q))).length >= need) out.add(x.i);
  }
  return out.size ? out : null;
}

/** Text already asked of the worker for a page (the next page's, fetched while this one is being laid out). */
/** A page's drawing and text asked of pdf.js now, to be ready when the page is read. */
export function askAhead(pg: import('pdfjs-dist').PDFPageProxy): void { void pg.getOperatorList(); prefetched.set(pg, pg.getTextContent()); }
/** The pictures of the pages read so far, still being encoded (taken: the next page starts a new list). */
export function takePendingPngs(): Promise<void>[] { const p = pendingPngs; pendingPngs = []; return p; }
const prefetched = new WeakMap<object, Promise<Awaited<ReturnType<import('pdfjs-dist').PDFPageProxy['getTextContent']>>>>();

export async function analysePage(pdfjs: PdfJs, page: import('pdfjs-dist').PDFPageProxy, fonts: Map<string, FontInfo>, withGraphics: boolean, store: UseStore = { seqs: new GlyphRuns(), seen: new Map() }): Promise<PageModel> {
  const T = (globalThis as { krTiming?: Record<string, number> }).krTiming; let t0 = performance.now();
  const lap = (k: string) => { if (T) { const n = performance.now(); T[k] = (T[k] ?? 0) + n - t0; t0 = n; } };
  const ol = await page.getOperatorList(); lap('ops');
  const tc = await (prefetched.get(page) ?? page.getTextContent()); lap('text');
  prefetched.delete(page);
  const { w: W, h: H, m: put } = shown(page, tc); if (put) startAt.set(ol, put);
  let tags: PageTags | null = p2d.edit ? await readTags(page) : null; lap('tags');
  // (A page with no tags: which of its words the pages near have at the same place, in the top or bottom of the page.)
  const again0 = p2d.edit && !tags && store.near ? await repeated(tc.items, page.pageNumber, H, store.near) : null, seen0 = again0 ? new Map(tc.items.map((it, i) => [it as unknown, i])) : null;
  const pieces: Piece[] = [];
  const turnedItems: { text: string; angle: number; e: number; f: number; w: number; h: number; font: string; color: string; bold: boolean }[] = [];
  let spanSeq = 0;
  const typed = p2d.edit ? typedSizes(tc.items as { str?: string; height?: number }[]) : (h: number) => h;
  // (Words recognised on a scan, laid unseen over its picture: a line of a page that lay askew runs askew. All set straight, about the page's middle.)
  const unseen = (tc.items as { str?: string; transform: number[]; hidden?: boolean }[]).filter((it) => it.hidden && it.str?.trim()), lean = (t: number[]) => { const v = Math.atan2(t[1], t[0]); return Math.abs(v) > Math.PI / 2 ? v - Math.sign(v) * Math.PI : v; };
  // (Each word may be told level, and only their places follow the line: how far those of a line rise from its first to its last.)
  const rises: number[] = []; for (let i = 0, j = 0; j < unseen.length; i = ++j) {
    const [, , , , x0, y0] = unseen[i].transform; for (let way = 0; j + 1 < unseen.length; j++) { const [, , , , x, y] = unseen[j].transform, [, , , d, u, v] = unseen[j + 1].transform; if (Math.abs(v - y) > Math.abs(d) * 0.35 || way * (u - x) < 0 || u === x) break; way = u - x; }
    const [, , , , x, y] = unseen[j].transform; if (Math.abs(x - x0) > W * 0.2) rises.push(Math.atan((y - y0) / (x - x0)));
  }
  const tilt = rises.length > 2 ? median(rises) : median(unseen.map((it) => lean(it.transform))), cs = Math.cos(tilt), sn = Math.sin(tilt), askew = Math.abs(tilt) > 0.002 && Math.abs(tilt) < 0.2;
  for (const it of tc.items as { str: string; transform: number[]; width: number; height: number; fontName: string; color?: string; fakeBold?: boolean; hidden?: boolean; strokeEm?: number; krCodes?: (number | string)[]; krSpan?: number; krLead?: boolean; krTints?: Piece['tints']; krInked?: boolean; krMc?: number; krArt?: Piece['furn'] }[]) {
    if (typeof it.str !== 'string') continue;
    let text = cleanPdfText(it.str);
    // (A font may name its ordinary hyphen by the sign for a place where a word may be broken.)
    if (!it.krSpan && it.width > (it.height || 10) * 0.1) text = text.replace(/\u00ad/g, '-');
    if (/^\u2009+$/.test(text)) text = '\u2009'; else if (!text.trim()) continue;
    // A legacy font's kashida connector (a sliver joining two letter forms, several on a stretched line) is
    // no letter: the rebuilt font joins the letters itself, and Word stretches lines its own way. It still
    // tells that the letters on either side are one word.
    const conn = /^\u0640+$/.test(text) && it.width < (it.height || 10) * 0.12;
    let [a, b, c, d, e, f] = it.transform;
    if (it.hidden && askew && Math.abs(lean(it.transform) - tilt) < 0.05) { const m = Math.hypot(a, b); [a, b, c, d] = [a < 0 ? -m : m, 0, 0, Math.hypot(c, d)]; [e, f] = [W / 2 + (e - W / 2) * cs + (f - H / 2) * sn, H / 2 - (e - W / 2) * sn + (f - H / 2) * cs]; it.krCodes = undefined; }
    const h = typed(it.height || Math.hypot(a, b) || 10);
    // (Text set at an angle — a poster's diagonal stamp, a label up its side — goes to a turned text box of its own.)
    { const angle = Math.atan2(b, a); if (Math.abs(angle) > 0.03 && text.trim() && text !== '\u2009') { turnedItems.push({ text, angle, e, f, w: it.width, h, font: it.fontName, color: it.color || '000000', bold: !!it.fakeBold }); continue; } }
    // (A font met before under another name — the second copy's — is called by the first name here; the
    // drawing keeps the copy's own name, which is the one pdf.js draws with.)
    const drawnAs = it.fontName;
    if (store.same?.has(it.fontName)) it.fontName = store.same.get(it.fontName)!;
    // Fill+stroke "bold": Word's own synthetic bold strokes about 1/35 em; a much thinner stroke is
    // not bold in Word's terms (setting bold would draw it heavier than the page shows).
    pieces.push({ text, l: e, r: e + it.width, y: f, h, font: it.fontName, color: it.color || '000000', bold: !!it.fakeBold && (it.strokeEm ?? 0.03) >= 0.014, ...(conn ? { conn: true } : {}), ...(it.hidden ? { hidden: true } : {}), ...(it.krLead ? { keep: true } : {}), ...(it.krInked ? { inked: true } : {}), ...(drawnAs !== it.fontName ? { drawnAs } : {}), ...(it.krTints?.length ? { tints: it.krTints } : {}), ...(it.krArt && tags ? { furn: it.krArt } : again0?.has(seen0!.get(it)!) ? { furn: it.transform[5] > H / 2 ? 'T' as const : 'B' as const } : it.krMc !== undefined && tags?.has(it.krMc) ? { tag: tags.get(it.krMc) } : {}) });
    if (it.fontName && !fonts.has(it.fontName)) {
      let fo: { name?: string; bold?: boolean; black?: boolean; italic?: boolean; krRaw?: Uint8Array; krLine?: [number, number]; krNoToUnicode?: boolean; isSymbolicFont?: boolean; isSerifFont?: boolean; isMonospace?: boolean; krSpaceCode?: number; krLegacy?: boolean; data?: Uint8Array; toFontChar?: Record<string, number>; widths?: Record<string, number>; defaultWidth?: number; fontMatrix?: number[] } | null = null;
      try { fo = page.commonObjs.has(it.fontName) ? page.commonObjs.get(it.fontName) : null; } catch { /* not loaded */ }
      // The same font file seen already (under the first copy's name): one font, not two.
      if (store.same && fo) {
        const r = fo.krRaw; const key = `${fo.name ?? ''}|${r ? `${r.length}|${fnv(r)}` : `0|${fo.isSymbolicFont ? 1 : 0}${fo.bold ? 1 : 0}${fo.italic ? 1 : 0}`}`;
        const first = (store.byFile ??= new Map()).get(key);
        if (first && first !== it.fontName && fonts.has(first)) { store.same.set(it.fontName, first); it.fontName = first; Object.assign(pieces[pieces.length - 1], { font: first, drawnAs }); }
        else store.byFile.set(key, it.fontName);
      }
    }
    if (store.pageFonts && it.fontName && !store.pageFonts.includes(it.fontName)) store.pageFonts.push(it.fontName);
    if (it.fontName && !fonts.has(it.fontName)) {
      let fo: { name?: string; bold?: boolean; black?: boolean; italic?: boolean; krRaw?: Uint8Array; krLine?: [number, number]; krNoToUnicode?: boolean; isSymbolicFont?: boolean; isSerifFont?: boolean; isMonospace?: boolean; krSpaceCode?: number; krLegacy?: boolean; data?: Uint8Array; toFontChar?: Record<string, number>; widths?: Record<string, number>; defaultWidth?: number; fontMatrix?: number[] } | null = null;
      try { fo = page.commonObjs.has(it.fontName) ? page.commonObjs.get(it.fontName) : null; } catch { /* not loaded */ }
      const tall = (b?: Uint8Array) => (b && fo?.krLine ? toldLines(b, ...fo.krLine) : b);
      const info: FontInfo = { ...parseFontName(fo?.name, fo), raw: tall(fo?.krRaw), noUnicode: !!fo?.krNoToUnicode, symbolic: !!fo?.isSymbolicFont, serif: !!fo?.isSerifFont, mono: !!fo?.isMonospace, spaceCode: fo?.krSpaceCode, legacy: !!fo?.krLegacy, src: fo?.data && fo.toFontChar ? { data: tall(fo.krRaw ? ownTable(fo.data, fo.krRaw) : fo.data)!, toFontChar: fo.toFontChar } : undefined };
      // Word carries TrueType outlines only: a CFF-flavoured OpenType file is rebuilt, never embedded as is.
      if (info.raw && info.raw[0] === 0x4f) info.raw = undefined;
      // The width of its space (em), for a rebuilt font whose space glyph pdf.js dropped.
      // (A width the font declares at its space code counts only when the font has a space there — its Unicode map
      // says so, or the page draws it (spaceEm): TeX's fonts draw none, and their code 32 is the visible-space
      // glyph, half an em wide.)
      { const sc = fo?.krSpaceCode ?? 32; const w = fo?.widths?.[sc]; if (w) { info.spaceW = w * (fo?.fontMatrix?.[0] ?? 0.001); info.spaceDecl = fo?.krSpaceCode !== undefined; } }
      // (A monospaced face's space is its glyphs' advance: one the file calls fixed-pitch, or whose dozen or more
      // widths are all one; a CID face with no widths of its own has its default; never a CJK face's, all an em wide.)
      if (fo) { const ws = Object.values(fo.widths ?? {}).filter((w) => w > 0); if (!ws.length && fo.defaultWidth) ws.push(fo.defaultWidth); const m = median(ws); const em = m * (fo.fontMatrix?.[0] ?? 0.001); if (ws.length && em < 0.9 && (fo.isMonospace || (ws.length >= 12 && ws.every((w) => Math.abs(w - m) <= m * 0.01)))) info.adv = em; }
      // The font file says whether it is a bold (or italic) face.
      const os2 = fo?.krRaw ? readOs2(fo.krRaw) : null;
      // (A face whose own tables say regular is regular, even named "… Bold": "AL-Mohanad Bold" is a family.)
      if (os2) { info.weight = os2.weight; if (info.named) info.bold = false; else if (os2.weight >= 600 || os2.bold) info.bold = true; else if (os2.weight > 0 && os2.weight < 600 && /\bbold\b/i.test(info.family)) info.bold = false; if (os2.italic) info.italic = true; }
      // The font's own family name is what Word looks for ("KFGQPC Uthman Taha Naskh", not its PostScript name).
      const own = fo?.krRaw ? fontFamilyName(fo.krRaw) : null;
      if (own) info.family = own.replace(/\s+(Regular)$/i, '');
      else if (!/\s/.test(info.family)) info.family = info.family.replace(/CJK(jp|kr|sc|tc|hk)$/i, (_m, r: string) => `CJK ${r.toUpperCase()}`).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
      info.family = wordName(info.family);
      if ((globalThis as { krDebugP2D?: boolean }).krDebugP2D) console.warn('P2D fontname', fo?.name, '→', info.family, '| own:', own);
      fonts.set(it.fontName, info);
      store.onFont?.(it.fontName, info, fo);
      if ((globalThis as { krDebugP2D?: boolean }).krDebugP2D) { const x = fo as unknown as { data?: Uint8Array; type?: string; subtype?: string; toFontChar?: Record<string, number>; mimetype?: string; composite?: boolean }; console.warn('P2D fontdata', info.family, x?.type, x?.subtype, x?.mimetype, x?.composite, x?.data?.length, x?.data ? String.fromCharCode(...x.data.subarray(0, 4)).replace(/[^\x20-\x7e]/g, '.') : '', JSON.stringify(Object.entries(x?.toFontChar ?? {}).slice(0, 5))); }
    }
    // (The glyphs of one /ActualText span are one cluster: its letter and that letter's marks.)
    if (it.krCodes) { const k = it.krCodes; const g = it.krSpan ? ++spanSeq : 0; const seq: GlyphUse[] = []; for (let i = 0; i + 5 < k.length; i += 6) seq.push([k[i] as number, k[i + 1] as string, k[i + 2] as number, k[i + 3] as number, typed(k[i + 4] as number), k[i + 5] as number, g]); pieces[pieces.length - 1].codes = seq;
      // A glyph the page draws and then steps back over (Word's "هي" ligature at a word's end: its ink lies before
      // its origin, the next letter starts at that origin) comes as a piece of no width. It is read after the
      // letters that start at its origin — it stands a hair before it, to the left in right-to-left text — so the
      // word's letters keep their order and no gap opens in the word.
      { const pc = pieces[pieces.length - 1]; const adv = seq.reduce((t, u) => t + (u[5] > 0 ? u[5] * u[4] : 0), 0);
        if (pc.r - pc.l < h * 0.02 && adv > h * 0.3 && isRtlText(pc.text)) pc.l = pc.r - h * 0.05; }
      // A Quran word font (QCF): each glyph is a whole word, filed under an Arabic presentation-form code. Read as
      // letters, those codes are gibberish that sets nothing like the word; kept as they are, the font (carried
      // in the document) draws each word exactly as the page does.
      const fi = fonts.get(it.fontName);
      // (A browser writes the place where a word may be broken as the font's space, and takes it back: it has no width, and comes before the letters that begin there.)
      if (text === '\u00ad' && it.krSpan && seq[0]?.[0] === (fi?.spaceCode ?? 32)) { const pc = pieces[pieces.length - 1]; pc.l = pc.r = e - h * 0.01; pc.codes = undefined; }
      const wf = !!fi && seq.length > 0 && isWordFont(fi, seq);
      // (A reader of only some of the pages tells which fonts a word font met on an earlier page would change.)
      if (fi && seq.length && !fi.wordFont && !wf) store.stickyMiss?.add(it.fontName);
      if (fi && wf) {
        fi.wordFont = true;
        const ordered = [...seq].sort((a, b) => b[2] - a[2]); // right to left: reading order
        let txt = ''; let edge = Infinity;
        for (const u of ordered) { if (edge - (u[2] + u[5] * u[4]) > u[4] * 0.12 && txt) txt += ' '; txt += u[1]; edge = u[2]; }
        pieces[pieces.length - 1].text = txt;
      }
    }
  }
  // Text drawn twice in the same place (a design tool's "bold" made of two prints a hair apart, or a stray
  // second print) is one piece of text, not two words run together ("أحوالأحوال").
  if (pieces.length > 1) {
    const seen = new Map<string, Piece>();
    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i]; if (p.text === ' ' || p.conn) continue;
      const key = `${p.font}|${p.text}`;
      const q = seen.get(key);
      if (q && Math.abs(q.l - p.l) <= Math.max(0.8, p.h * 0.06) && Math.abs(q.y - p.y) <= Math.max(0.8, p.h * 0.06)) {
        if (Math.abs(q.l - p.l) > 0.15 || Math.abs(q.y - p.y) > 0.15) q.bold = true;
        // (The drawn copy stays, not an invisible one laid over it.)
        if (q.hidden && !p.hidden) { q.hidden = false; q.color = p.color; }
        pieces.splice(i, 1); i--; continue;
      }
      seen.set(key, p);
    }
  }
  // Invisible text (render mode 3) over a page that has text of its own: words laid over a title drawn as
  // outlines or a picture, so that it can be searched. The drawing shows those words; set again as text they
  // would show twice. (A scanned page carries only such text — that stays, there is nothing else to read.)
  if ((globalThis as { krDebugP2D?: boolean }).krDebugP2D) console.warn('P2D hidden', pieces.filter((p) => p.hidden).length, '/', pieces.length);
  scanned = null;
  if (pieces.some((p) => p.hidden)) {
    // (A scan: its words lie on the page's picture, with a library's stamp or a number in print beside them at most. They are the page's text, and the picture that shows them goes: renderGraphics.)
    { const words = pieces.filter((p) => p.hidden && p.text.trim()), on = imageBoxes(pdfjs, ol), n = (v: Piece[]) => v.reduce((m, p) => m + p.text.trim().length, 0), at = (p: Piece) => on.some((b) => (p.l + p.r) / 2 > b.l && (p.l + p.r) / 2 < b.r && p.y + p.h * 0.3 > b.bottom && p.y + p.h * 0.3 < b.top);
      if (n(words.filter(at)) > n(words) * 0.8 && n(pieces.filter((p) => !p.hidden)) * 4 < n(words) && on.reduce((m, b) => m + (b.r - b.l) * (b.top - b.bottom), 0) > W * H * 0.4) {
        fairHeights(words); for (const [p, l, r] of wholeWords(words)) pieces.splice(pieces.indexOf(p) + 1, 0, { ...p, text: '\u2009', l, r });
        // (The page is drawn as it lay: there a word stands where it was before all were set straight.)
        const turned = (b: { l: number; r: number }, y: number, by: 1 | -1): [number, number] => { if (!askew) return [0, 0]; const u = (b.l + b.r) / 2 - W / 2, v = y - H / 2, s = sn * by; return [u * cs - v * s - u, u * s + v * cs - v]; };
        const lay = words.map((p) => { const [x, y] = turned(p, p.y, 1); return { text: p.text, l: p.l + x, r: p.r + x, y: p.y + y, h: p.h, of: p }; }), none = { pics: [], paper: '#fff', noise: [] };
        const seen = withGraphics ? await scanPictures(page, lay, on, W, H).catch(() => none) : none, noise = seen.noise.map((q) => q.of);
        const pics: ScanPic[] = seen.pics.map(({ box: b, own, alt }) => { const [x, y] = turned(b, (b.top + b.bottom) / 2, -1); return { box: b, own: own.map((q) => q.of), ...(alt ? { alt } : {}), ...(askew ? { at: { l: b.l + x, r: b.r + x, top: b.top + y, bottom: b.bottom + y } } : {}) }; });
        const own = new Set([...noise, ...pics.flatMap((p) => p.own)]), text = words.filter((p) => !own.has(p));
        for (let i = pieces.length - 1; i >= 0; i--) if (own.has(pieces[i])) pieces.splice(i, 1);
        // (Their font draws nothing, or its letters are not the page's: a word is as wide as it stands there, and the document carries none.)
        for (const p of text) { p.codes = undefined; const f = fonts.get(p.font); if (f && !pieces.some((q) => !q.hidden && q.font === p.font && q.text.trim())) f.raw = f.src = undefined; }
        evenSizes(text); fitSizes(text); scanned = { words: lay.filter((q) => !own.has(q.of)).map(wordBox), pics, paper: seen.paper };
      } }
    const visible = !scanned && pieces.some((p) => !p.hidden && p.text.trim() && p.text !== '\u2009');
    // (Small drawn paths — letters as outlines — where the invisible words stand: the drawing has the words.)
    const inks = visible ? [] : findShapes(pdfjs, ol, true).filter((b) => b.top - b.bottom < 80 && b.r - b.l < 120);
    const outlined = (p: Piece) => { let n = 0; for (const b of inks) { const cx = (b.l + b.r) / 2, cy = (b.top + b.bottom) / 2; if (cx > p.l - 2 && cx < p.r + 2 && cy > p.y - p.h * 0.4 && cy < p.y + p.h * 1.1) n++; } return n >= 2; };
    for (let i = pieces.length - 1; i >= 0; i--) if (pieces[i].hidden && (visible || outlined(pieces[i]))) pieces.splice(i, 1);
  }
  // An honorific drawn as one glyph ("ﷺ" read out as "صلى الله عليه وسلم"): its one character, or the words
  // would take a phrase's room where the page has a sign's.
  for (const p of pieces) {
    const lig = HONORIFICS[p.text.replace(/[\s\u0640]+/g, ' ').trim()];
    if (!lig || p.r - p.l > p.h * 2.5) continue;
    const glyphs = p.codes?.filter((u) => u[5] > 0) ?? [];
    // (Only where its own glyph will carry the character: a font rebuilt from the page's glyph uses.)
    if (glyphs.length !== 1) continue;
    p.text = lig;
    for (const u of p.codes!) u[1] = ''; glyphs[0][1] = lig;
  }
  // Text in a decorative font that carries no letters (private-use codes, or Latin codes standing for
  // Arabic word art on an Arabic page) is not text a reader could use: it stays in the picture.
  const pageRtl = isRtlText(pieces.map((p) => p.text).join(''));
  const keepFonts = new Set<string>();
  for (let i = pieces.length - 1; i >= 0; i--) {
    const p = pieces[i]; const f = fonts.get(p.font);
    if (p.text === '\u2009' || !f) continue;
    const pua = /[\uE000-\uF8FF]/.test(p.text);
    // (A sign font's glyph under a Latin code — "$" drawn as «رحمه الله» — shows itself by its width too: a
    // whole phrase is far wider than any one Latin character.)
    const wideSign = pageRtl && /^[\x21-\x2F\x3A-\x40\x5B-\x60\x7B-\x7E]$/.test(p.text.trim()) && (p.codes?.length ?? 0) === 1 && p.codes![0][5] > 1.2;
    const latinArt = pageRtl && (f.noUnicode || wideSign) && /^[\x20-\x7E]+$/.test(p.text) && !/^[\s\d().,:;\-–]+$/.test(p.text);
    // Codes the font itself has no character for (no ToUnicode, not in its own Unicode table): what is drawn
    // is not what the codes say (page numbers set in an ornamental font read "31" for "٤٠").
    let foreign = false;
    if (!pua && !latinArt && f.noUnicode && f.raw) { f.cov ??= cmapCoverage(f.raw); foreign = f.cov.size > 0 && [...p.text].some((c) => c.trim() && !f.cov!.has(c.codePointAt(0)!)); }
    if (!pua && !latinArt && !foreign) continue;
    // Private-use codes the embedded font itself draws (a heading font with a symbol cmap whose ToUnicode is
    // wrong, e.g. AL-Mateen), or Latin codes of a font that draws Arabic word signs under them ("$" for
    // "رحمه الله"): kept as those codes in drawing order, set in that font, they show exactly as the page draws
    // them, in their line (copying gives the codes, as copying the PDF itself would).
    // (Only a font its maker lets be embedded for editing: a "preview & print" font is not loaded by editors.)
    // (Not under a system font's name: the document would get the system's font, which lacks these codes.)
    if ((pua || latinArt) && f.raw && editableFont(f.raw) && !/^(Times New Roman|Arial|Calibri|Cambria|Tahoma|Verdana|Segoe UI|Courier New|Georgia|Traditional Arabic|Simplified Arabic|Arabic Typesetting|Sakkal Majalla|Liberation \w+|DejaVu \w+|Noto \w+|Wingdings|Webdings|Symbol|Marlett|MT Extra)\b/i.test(f.family)) {
      // (Codes the font's Windows table maps — the one Word and LibreOffice look in.)
      f.winCov ??= cmapCoverage(f.raw, true);
      if ([...p.text].every((c) => !c.trim() || f.winCov!.has(c.codePointAt(0)!))) {
        p.raw = true;
        // (In drawing order, left to right: pdf.js may have turned an item round.)
        if (p.codes?.length && p.codes.every((u) => u[1])) p.text = [...p.codes].sort((x, y) => x[2] - y[2]).map((u) => u[1]).join('');
        continue;
      }
    }
    if ((globalThis as { krDebugP2D?: boolean }).krDebugP2D) console.warn('P2D art', f.family, pua, latinArt, foreign, JSON.stringify(p.text.slice(0, 40)));
    // (Its place stays taken: a stand-in that sets nothing keeps the line's extent and its gaps true.)
    keepFonts.add(p.font); if (p.drawnAs) keepFonts.add(p.drawnAs); const up = p.tag && f.raw ? lineSplit(f.raw) : null;
    pieces[i] = { ...p, text: '\uFFFC', art: true, was: p.text, codes: undefined, ...(up ? { rise: up[0] * p.h, fall: up[1] * p.h } : {}) };
  }
  // (Tags that miss some of the page's words — a page put in by another program, a tagger that gave up — are not
  // followed: a paragraph with a hole in it is worse than one guessed.)
  if (tags) {
    let all = 0, told = 0; for (const p of pieces) if (p.text.trim() && p.text !== '\u2009') { all += p.text.length; if (p.tag || p.furn) told += p.text.length; }
    if (told < all * 0.97) { tags = null; for (const p of pieces) { p.tag = undefined; p.furn = undefined; } }
  }
  const boxes = turnedBoxes(turnedItems, fonts, H);
  // Vertical writing (tategaki): its columns are read as paragraphs, set in a section whose text runs top
  // to bottom, columns right to left, as Word and LibreOffice set Japanese and Chinese; the pieces leave the
  // line reading below (a running head or folio across the page stays as it is).
  let vert: VPage | undefined;
  {
    const solid = pieces.filter((p) => p.text.trim() && p.text !== '\u2009').length;
    const vf = findVertical(pieces.map((p) => ({ text: p.text, l: p.l, r: p.r, y: H - p.y, h: p.h })));
    if (vf.vertical.size >= 8 && vf.vertical.size >= solid * 0.5) {
      const segs = vf.segments; const cxs = (g: { l: number; r: number }) => (g.l + g.r) / 2;
      const steps: number[] = []; for (let k = 0; k + 1 < segs.length; k++) { const d = Math.abs(cxs(segs[k]) - cxs(segs[k + 1])); if (d > segs[k].size * 0.8 && d < segs[k].size * 4) steps.push(d); }
      const size = median(segs.map((g) => g.size)) || 10;
      const head = Math.min(...segs.map((g) => g.t)), foot = Math.max(...segs.map((g) => g.b));
      const paras: VPage['paras'] = []; let cur: Run[] = []; let first = -1;
      for (const g of segs) {
        if (first < 0) first = Math.max(0, g.t - head);
        // (The column's text as read — its spaces and punctuation put right — in the look of its main characters.)
        const main = pieces[g.items.find((i) => /[\p{L}\p{N}]/u.test(pieces[i].text)) ?? g.items[0]];
        const f = fonts.get(main.font);
        const look = { font: f?.family ?? 'MS Mincho', size: Math.round(main.h * 2) / 2, bold: !!(f?.bold || main.bold), italic: !!f?.italic, color: main.color, rtl: false, sup: false };
        const text = plainVerticalForms(g.text);
        const last = cur[cur.length - 1];
        if (last && !p2d.printed && last.font === look.font && last.size === look.size && last.bold === look.bold && last.color === look.color) last.text += text; else cur.push({ text, ...look, ...(last && p2d.printed ? { br: true } : {}) });
        if (g.breakAfter) { if (cur.length) paras.push({ runs: cur, firstLine: first }); cur = []; first = -1; }
      }
      if (cur.length) paras.push({ runs: cur, firstLine: Math.max(0, first) });
      vert = { paras, pitch: steps.length ? median(steps) : size * 1.7, size, top: head, bottom: H - foot, left: Math.min(...segs.map((g) => g.l)), right: W - Math.max(...segs.map((g) => g.r)) };
      for (let i = pieces.length - 1; i >= 0; i--) if (vf.vertical.has(i)) pieces.splice(i, 1);
    }
  }
  // (For a document to edit: a list's bullets drawn as small shapes — a dot, a square — just before a line's first
  // word become the line's mark, a bullet the list takes; the shape leaves the page's drawing.)
  // (For a document to edit: the page's link annotations — a URL, or a place in the file — on the words under them.)
  if (p2d.edit) {
    const annots = await page.getAnnotations().catch(() => [] as unknown[]) as { subtype?: string; rect?: number[]; url?: string; unsafeUrl?: string; dest?: unknown }[];
    for (const a of annots) {
      if (a.subtype !== 'Link' || !a.rect) continue;
      const d = a.dest as { num?: number; gen?: number }[] | undefined;
      const target = a.url ?? (a.unsafeUrl && /^(https?|mailto|ftp):/i.test(a.unsafeUrl) ? a.unsafeUrl : undefined) ?? (Array.isArray(d) && d[0] && typeof d[0].num === 'number' ? `#ref${d[0].num}_${d[0].gen ?? 0}` : undefined);
      if (!target) continue;
      if (put) { const [x0, y0, x1, y1] = a.rect, m = put; a.rect = [m[0] * x0 + m[2] * y0 + m[4], m[1] * x0 + m[3] * y0 + m[5], m[0] * x1 + m[2] * y1 + m[4], m[1] * x1 + m[3] * y1 + m[5]]; }
      const [x0, y0, x1, y1] = [Math.min(a.rect[0], a.rect[2]), Math.min(a.rect[1], a.rect[3]), Math.max(a.rect[0], a.rect[2]), Math.max(a.rect[1], a.rect[3])];
      for (let k = 0; k < pieces.length; k++) {
        const p = pieces[k]; const cy = p.y + p.h * 0.3;
        if (cy < y0 - 1 || cy > y1 + 1 || p.r <= x0 || p.l >= x1 || p.art || p.pic) continue;
        // (A piece that holds more than the link's words — a whole line, as TeX draws it — is cut at the link's
        // edges, at the word boundaries nearest them.)
        if (p.l < x0 - 1 || p.r > x1 + 1) {
          const n = p.text.length; const at = (x: number) => { const raw = Math.round(((x - p.l) / Math.max(1e-6, p.r - p.l)) * n); let best = raw, d = Infinity; for (let j = 0; j <= n; j++) if ((j === 0 || j === n || /\s/.test(p.text[j - 1]) || /\s/.test(p.text[j])) && Math.abs(j - raw) < d) { d = Math.abs(j - raw); best = j; } return Math.max(0, Math.min(n, best)); };
          const a = p.l < x0 - 1 ? at(x0) : 0, b = p.r > x1 + 1 ? at(x1) : n;
          if (b <= a || !p.text.slice(a, b).trim()) continue;
          const xAt = (j: number) => p.l + ((p.r - p.l) * j) / n;
          // (Each part without the spaces at its ends, which stay as the gap between the parts.)
          const part = (i: number, j: number, link?: string): Piece => { const t = p.text.slice(i, j); const lead = t.length - t.trimStart().length, trail = t.length - t.trimEnd().length; return { ...p, text: t.trim(), l: xAt(i + lead), r: xAt(j - trail), codes: undefined, link }; };
          const parts = [a > 0 ? part(0, a) : null, part(a, b, target), b < n ? part(b, n) : null].filter((x): x is Piece => !!x && !!x.text);
          // (Its glyphs stay with the first part, for the font's sake.)
          parts[0].codes = p.codes;
          pieces.splice(k, 1, ...parts); k += parts.length - 1; continue;
        }
        p.link = target;
      }
    }
  }
  eraseNow = []; figNow = []; keptNow = imageBoxes(pdfjs, ol);
  // (For a document to edit: underlines, strikes and shading go onto their words; the rules left over may be paragraphs' borders.)
  const leftRules = p2d.edit ? decorate(pieces, findStrokes(pdfjs, ol), fonts) : [];
  if (p2d.edit) for (const d of findDots(pdfjs, ol)) {
    const cy = (d.top + d.bottom) / 2;
    const band = pieces.filter((p) => p.text.trim() && cy > p.y - p.h * 0.1 && cy < p.y + p.h * 0.8);
    // (Before the line's first word: to its left, or — right-to-left text — to its right.)
    let next: Piece | undefined = band.filter((p) => p.l >= d.r - 0.5 && p.l - d.r < p.h * 2.5).sort((a, b) => a.l - b.l)[0];
    if (next && (band.some((p) => p.r <= d.l + 0.5 && d.l - p.r < next!.h * 6) || isRtlText(next.text))) next = undefined;
    if (!next) { next = band.filter((p) => p.r <= d.l + 0.5 && d.l - p.r < p.h * 2.5).sort((a, b) => b.r - a.r)[0]; if (next && (!isRtlText(next.text) || band.some((p) => p.l >= d.r - 0.5 && p.l - d.r < next!.h * 6))) next = undefined; }
    if (!next || d.r - d.l > next.h * 0.6) continue;
    pieces.push({ text: d.kind === 'ring' ? '\u25e6' : d.kind === 'square' ? '\u25aa' : '\u2022', l: d.l, r: d.r, y: next.y, h: next.h, font: next.font, color: next.color, bold: false });
    eraseNow.push({ l: d.l - 0.5, r: d.r + 0.5, top: d.top + 0.5, bottom: d.bottom - 0.5 });
  }
  const arts = pieces.filter((p) => p.art);
  const linesOf = (ps: Piece[]) => buildLines(attachMarks(ps, keepMark).filter((p) => !/^[\u064B-\u065F\u0670\u06D6-\u06ED\s]+$/.test(p.text) || p.text === "\u2009"));
  // (The spaces between a running head's words go with them.)
  if (again0) pieces.forEach((p, i) => { if (p.text === '\u2009') { const q = [pieces[i - 1], pieces[i + 1]].find((x) => x?.furn && Math.abs(x.y - p.y) < 0.5 && p.l < x.r + x.h && p.r > x.l - x.h); if (q) p.furn = q.furn; } });
  const lines = tags ? taggedLines(pieces, linesOf, H) : again0 ? [undefined, 'T' as const, 'B' as const].flatMap((z) => linesOf(pieces.filter((p) => p.furn === z)).map((l): Line => (z ? { ...l, zone: z } : l))).sort((a, b) => b.base - a.base) : linesOf(pieces);
  sideBrackets(lines.filter((l) => l.rtl).map((l) => dropBuriedSpaces(l.pieces, (p) => p.text === '\u2009').sort((a, b) => b.l - a.l || b.r - a.r)), (p, c) => { const u = p.codes?.find((x) => BRACKETS[x[1]]?.[0] === BRACKETS[c][0]); return u && `${p.font}|${BRACKETS[c][0]}|${u[0]}`; });
  if (p2d.edit && !p2d.printed) for (const l of lines) if (l.rtl && !l.grid && !l.row) { const ink = l.pieces.filter((p) => p.art || (p.text.trim() && p.text !== '\u2009')), [from, to] = ink.length ? endsOf(ink) : [l.l, l.r]; if (from > l.l && from - l.l < 4) l.l = from; if (to < l.r && l.r - to < 4) l.r = to; }
  const odd: Record<string, [number, number]> = {}; if (tags) for (const l of lines.flatMap((x) => (x.row ? x.row.flat() : [x]))) noBreaks(l, fonts, odd);
  // How embedded fonts are used: their glyphs along each line, in drawing order, cut where a word ends (a gap,
  // a space) so each glyph's joining form can be told.
  const pairs = p2d.edit ? (store.pairs ??= new Map<string, Seen>()) : null;
  for (const l of lines.flatMap((x) => (x.row ? x.row.flat() : [x]))) {
    if (pairs) for (const p of l.pieces) if (p.codes && p.codes.length > 1 && !fonts.get(p.font)?.wordFont) seePairs(p.codes, pairs.get(p.font) ?? pairs.set(p.font, new Map()).get(p.font)!);
    let seq: [string, GlyphUse][] = []; let prevR = -Infinity;
    const flush = () => {
      if (!seq.length) return;
      let keep = false;
      for (const [font, u] of seq) {
        const fi = fonts.get(font); if (!fi) continue;
        const seen = store.seen.get(font) ?? store.seen.set(font, new Set()).get(font)!;
        if ((fi.uses ?? 0) < USE_CAP || !seen.has(u[0]) || store.keepAll) keep = true;
      }
      if (keep) for (const [font, u] of seq) { const fi = fonts.get(font)!; fi.uses = (fi.uses ?? 0) + 1; store.seen.get(font)!.add(u[0]); }
      if (keep) store.seqs.push(seq, l.rtl);
      seq = [];
    };
    for (const p of [...l.pieces].sort((a, b) => a.l - b.l)) {
      if (!p.codes) {
        // (A drawn space's width is the font's space, which a rebuilt font must have.)
        if (p.text === '\u2009' && p.r - p.l > 0.05 * p.h) { const fi = fonts.get(p.font); if (fi) { fi.drawnSp = (fi.drawnSp ?? 0) + 1; if ((fi.gaps ??= []).length < GAP_CAP) fi.gaps.push((p.r - p.l) / p.h); } }
        if (p.text === '\u2009' || p.l - prevR > 0.5) flush(); prevR = Math.max(prevR, p.r); continue;
      }
      if (p.l - prevR > p.h * 0.12) flush();
      // Words inside one piece (a PDF that draws no spaces) are cut where the glyphs leave a gap; the gaps
      // tell how wide the font's space is when the PDF has none.
      let end = NaN;
      for (const c of p.codes) {
        const gap = (c[2] - end) / c[4];
        if (gap > 0.12) { flush(); if (gap < 1) { const fi = fonts.get(p.font); if (fi && (fi.gaps ??= []).length < GAP_CAP) fi.gaps.push(gap); } }
        seq.push([p.font, c]);
        if (c[1] === '\u0640' && c[5] > 0) { const fi = fonts.get(p.font); if (fi) fi.bar ??= c[0]; }
        if (c[5] > 0) end = c[2] + c[5] * c[4];
      }
      prevR = Math.max(prevR, p.r);
    }
    flush();
  }
  if ((globalThis as { krDebugLine?: string }).krDebugLine) for (const l of lines) if ((globalThis as { krDebugLine?: string }).krDebugLine === '*' || l.pieces.some((p) => p.text.includes((globalThis as { krDebugLine?: string }).krDebugLine!))) console.warn('P2D line', JSON.stringify(l.pieces.map((p) => [p.text, +p.l.toFixed(1), +p.r.toFixed(1), p.font])));
  const textLines = lines.filter((l) => l.pieces.some((p) => p.text.trim() && p.text !== '\u2009'));
  // Typical baseline-to-baseline pitch for a given size, measured on this page.
  const pitchOf = pitchTable([textLines]);
  // Header / footer: lines in the top / bottom band of the page (running head, page number),
  // or a little further in when a clear gap cuts them off from the text.
  const header: Line[] = [], footer: Line[] = [];
  let body = [...textLines];
  // (The file's own word on it, where it has one: its running head and foot are artifacts, not text.)
  // (An artifact it says no more of, inside a ruled table, is that table's: its head row, said again on each page it runs over.)
  const again = tags ? body.filter((l) => l.zone && l.pieces.every((p) => p.furn === 'A' || !p.text.trim())) : body.filter((l) => l.zone);
  if (again.length) { const gs = pullGrids(body.filter((l) => !l.zone), findShapes(pdfjs, ol, true), W, H).filter((l) => l.grid && !l.grid.told).map((l) => l.grid!.ys); for (const l of again) if (gs.some((ys) => l.base < ys[0] && l.base > ys[ys.length - 1])) delete l.zone; }
  if (tags || again0) { header.push(...body.filter((l) => l.zone === 'T')); footer.push(...body.filter((l) => l.zone === 'B')); body = body.filter((l) => !l.zone); }
  // A running head or page number is sparse — a short title, a number, wide gaps — never a full line of text.
  const sparse = (l: Line) => {
    const ps = l.pieces.filter((p) => p.text.trim() && p.text !== '\u2009').sort((a, b) => a.l - b.l);
    let ink = 0, x0 = -Infinity, x1 = -Infinity;
    for (const p of ps) { if (p.l > x1 + l.size * 2.5) { if (x1 > x0) ink += x1 - x0; x0 = p.l; x1 = p.r; } else x1 = Math.max(x1, p.r); }
    if (x1 > x0) ink += x1 - x0;
    return ink < W * 0.42;
  };
  // A lone page number may sit well inside the page (TeX leaves wide bottom margins).
  const folio = (l: Line) => /^[\s\-\u2013\u2014(\[]*([0-9\u0660-\u0669\u06F0-\u06F9]{1,4}|[ivxlcdm]{1,6})[\s\-\u2013\u2014)\]]*$/i.test(l.pieces.map((p) => p.text).join(''));
  // A number standing apart at either end of a line ("١٤      بلوغ المرام"), or alone: a page number.
  const edgeFolio = (l: Line) => {
    if (folio(l)) return true;
    const ps = l.pieces.filter((p) => p.text.trim() && p.text !== '\u2009').sort((a, b) => a.l - b.l);
    for (const seq of [ps, [...ps].reverse()]) {
      const g: Piece[] = [];
      for (const p of seq) { const q = g[g.length - 1]; if (q && (seq === ps ? p.l - q.r : q.l - p.r) > l.size) break; g.push(p); }
      if (g.length < ps.length && /^[\s\-\u2013\u2014()[\]]*[0-9\u0660-\u0669\u06F0-\u06F9]{1,4}[\s\-\u2013\u2014()[\]]*$/.test(g.map((p) => p.text).join(''))) return true;
    }
    return false;
  };
  // (A line with a page number in the top or bottom band is the page's furniture even when the text starts close
  // below it, or its running head is long: books set their text nearer the head on some pages than on others.
  // Whether the number is the page's — it follows the pages' sequence — and whether a head without one repeats
  // is settled across the pages, and a line that turns out to be neither goes back into the text: see
  // sortFurniture.)
  const nearGap = (gap: number, next: Line) => gap > Math.max(pitchOf(next.size) * 0.85, next.size * 1.5);
  // (A head set smaller than the text under it stands apart by its size: the white between its baseline and the next line's
  // top a little over its own size will do — Writer sets its header's line about 1.15 pitches over the text, and a title
  // set close under a small head has a pitch of its own far over the gap.)
  const apart = (i: number) => { const a = body[i], b = body[i + 1], gap = a.base - b.base; return a.size <= b.size * 0.9 && a.base > H * 0.88 ? gap - b.size * 0.75 > a.size * 0.8 && gap > pitchOf(a.size) : gap > pitchOf(b.size) * 1.2; };
  // (A little lower when a wide gap — over two pitches — parts it from the text: TeX's books set by lines leave a deep top margin.)
  const cutTop = (i: number) => ((body[i].base > H * 0.88 || (body[i].base > H * 0.75 && folio(body[i])) || (body[i].base > H * 0.84 && body[i].base - body[i + 1].base > pitchOf(body[i + 1].size) * 2.2)) && apart(i) && sparse(body[i]))
    || (body[i].base > H * 0.85 && nearGap(body[i].base - body[i + 1].base, body[i + 1]) && edgeFolio(body[i]));
  // (For a document to edit, a further line is the head's only when it stands nearer the head than the text: the
  // first lines of a page set close under a short head are the text's.)
  const nearerHead = () => !p2d.edit || !header.length || body.length < 2 || (body[0].size <= header[header.length - 1].size * 1.25 && header[header.length - 1].base - body[0].base < body[0].base - body[1].base);
  // (On a page read by its tags, only lines that no tag holds, where the file names no head or foot of its own.)
  const loose = (l: Line, got: Line[]) => !tags || (!l.tag && !again.includes(l) && !got.some((x) => x.zone));
  while (body.length > 1 && loose(body[0], header) && header.length < 3 && cutTop(0) && nearerHead()) header.push(body.shift()!);
  const cutBottom = (i: number) => ((body[i].base < H * 0.08 || (body[i].base < H * 0.25 && folio(body[i]))) && body[i - 1].base - body[i].base > pitchOf(body[i].size) * 1.2 && sparse(body[i]))
    || (body[i].base < H * 0.12 && nearGap(body[i - 1].base - body[i].base, body[i - 1]) && folio(body[i]));
  // (A further line is the foot's only when it stands nearer the foot's line than the text above it: a page's last
  // footnote set close over a running foot is a note, not the foot — in either result.)
  // (Nor is a line that reads as a note — its number or mark, then words — whatever its place.)
  const noteLike = (l: Line) => { const t = l.pieces.map((p) => p.text).join(' ').replace(/\s+/g, ' ').trim(); return /^([0-9]{1,3}|[*\u2020\u2021\u00a7])\s?\p{L}/u.test(t) && t.split(/\s+/).length >= 3 && !edgeFolio(l) && !/\d\s*$/.test(t); };
  const nearerFoot = () => !noteLike(body[body.length - 1]) && (!footer.length || body.length < 2 || body[body.length - 1].base - footer[0].base < body[body.length - 2].base - body[body.length - 1].base);
  // (Nor a line inside a ruled table: the first cell of a row a page break cuts — «Mill Quay» — is the table's.)
  const preGrids = body.length > 1 ? pullGrids(body, findShapes(pdfjs, ol, true), W, H).filter((l) => l.grid).map((l) => l.grid!) : [];
  const inGrid = (l: Line) => preGrids.some((g) => l.base < g.ys[0] + 1 && l.base > g.ys[g.ys.length - 1] - 1 && l.l > g.xs[0] - 2 && l.r < g.xs[g.xs.length - 1] + 2);
  while (body.length > 1 && loose(body[body.length - 1], footer) && footer.length < 2 && cutBottom(body.length - 1) && nearerFoot() && !inGrid(body[body.length - 1])) footer.unshift(body.pop()!);
  // (A page of nothing but its number — a blank left page of a book — has that number for furniture, not for text.)
  if (!tags && body.length === 1 && !footer.length && folio(body[0]) && (body[0].base < H * 0.25 || body[0].base > H * 0.75)) (body[0].base > H / 2 ? header : footer).push(body.pop()!);
  // Columns: a gutter down the middle splits the text into regions — full-width lines (titles, an abstract)
  // and runs of lines set in two columns.
  // (A ruled table's columns are not the page's: its lines are left out when looking for a gutter, or a table of
  // two or three columns down the page reads as a page set in columns and its cells come apart.)
  const ruledLines = pullGrids(body, findShapes(pdfjs, ol, true), W, H).filter((l) => l.grid);
  const ruled = ruledLines.map((l) => l.grid!);
  const inRuled = (l: Line) => ruled.some((g) => g.told && !g.seen ? g.rows.some((r) => r.some((c) => c.lines.includes(l.pieces))) : l.base < g.ys[0] + 1 && l.base > g.ys[g.ys.length - 1] - 1 && l.l > g.xs[0] - 2 && l.r < g.xs[g.xs.length - 1] + 2);
  const findNoteRules = (told?: Line[], wide = false, drawn = false): Rule[] => {
    const rules = findRules(pdfjs, ol, drawn), first = told?.reduce((a, l) => (l.base > a.base ? l : a));
    const Lb = median(body.map((l) => l.l)), Rb = median(body.map((l) => l.r));
    return rules.filter((r) => r.y < H * 0.75 && r.y > H * 0.05 && (wide || r.x1 - r.x0 < (Rb - Lb) * 0.75))
      .filter((r) => body.some((l) => l.base < r.y) && body.some((l) => l.base > r.y))
      // (A border of a ruled table is no footnote rule: the table's lower rows are not footnotes.)
      .filter((r) => !ruled.some((g) => r.y <= g.ys[0] + 2 && r.y >= g.ys[g.ys.length - 1] - 2 && r.x0 >= g.xs[0] - 2 && r.x1 <= g.xs[g.xs.length - 1] + 2))
      // (Nor is a line under words — a link's underline: text stands on it, where a footnote rule has room above.)
      .filter((r) => !body.some((l) => l.base >= r.y - 0.5 && l.base - r.y < l.size * 0.45 && l.l < r.x1 && l.r > r.x0))
      // (Where the file tells its notes: the one close over the first of them, not an ornament's that ends the text above.)
      .filter((r) => !first || (r.y > first.base && r.y < first.base + first.size * 3))
      // (A flat shape with words beside it, or with others like it down the lines under it, is a chart's bar.)
      .filter((r) => !drawn || !(rules.some((o) => o.y < r.y && Math.abs(o.y1 - o.y0 - r.y1 + r.y0) < 0.5 && body.some((l) => l.base < o.y)) || body.some((l) => l.base < r.y1 && l.base + l.size * 0.7 > r.y0 && (l.r <= r.x0 || l.l >= r.x1))))
      // (Of ornaments, the lowest first: one may end the text above, too, or stand under the title.)
      .sort((a, b) => (first || drawn ? a.y - b.y : b.y - a.y));
  }, findNoteRule = (told?: Line[], wide = false, drawn = false): Rule | undefined => findNoteRules(told, wide, drawn)[0];
  let early = null as { rule?: Rule; lines: Line[] } | null;
  if (tags) {
    // (The notes are what the file calls notes, whatever their size and with a rule over them or none.)
    const notes = body.filter((l) => l.tag?.note);
    if (notes.length) { early = { rule: findNoteRule(notes), lines: notes }; body = body.filter((l) => !l.tag?.note); }
  } else if (p2d.edit) {
    // (One as wide as the text, as a web page's have: over smaller lines, the first of them close under it and beginning with a number that stands raised in the text.)
    // (Or a flat ornament, as an Arabic book's often is: over smaller lines, one of which begins with such a number.)
    const under = (r0: Rule | undefined, short: boolean, drawn = false): boolean => {
      if (!r0) return false;
      const below = body.filter((l) => l.base < r0.y), above = body.filter((l) => l.base >= r0.y), small = median(below.map((l) => l.size)) < median(above.map((l) => l.size)) * 0.97;
      // (Notes as large as the text: under a short rule, and one of them begins with a number that stands raised in the text.)
      const calls = new Set((short && small) || !below.length || (short && r0.x1 - r0.x0 > (median(above.map((l) => l.r)) - median(above.map((l) => l.l))) * 0.4) ? [] : above.flatMap((l) => runsOf(l.pieces, fonts, true)).filter((r) => r.sup).map((r) => r.text.replace(/[()[\]\s]/g, '')));
      // (Its bracket may be drawn by itself.)
      const starts = (l: Line) => { const ps = l.pieces.filter((p) => p.text.trim()), rtl = ps.some((p) => /[\u0590-\u08ff]/.test(p.text)), [p, q] = ps.sort((a, b) => (rtl ? b.r - a.r : a.l - b.l)); return calls.has(/^\s*[([]?(\p{Nd}{1,3})(?!\p{Nd})/u.exec(/^\s*[()[\]]\s*$/.test(p.text) && q ? `(${q.text}` : p.text)?.[1] ?? ''); };
      const topmost = (ls: Line[]) => (ls.length ? ls.reduce((a, l) => (l.base > a.base ? l : a)) : null), next = short ? null : topmost(below), note = drawn && next ? topmost(below.filter(starts)) : next && starts(next) ? next : null;
      // (Notes are of one size: an article's own text, larger, under its authors' addresses is none.)
      if (!(short ? small || (calls.size && below.some(starts)) : small && next && note && r0.y - next.base < next.size * 3 && below.filter((l) => l.size > note.size * 1.05).length * 4 <= below.length)) return false;
      early = { rule: r0, lines: below }; body = above; return true;
    }, thin = findNoteRule();
    if (!under(thin ?? findNoteRule(undefined, true), !!thin)) findNoteRules(undefined, false, true).some((r) => under(r, false, true));
    // (Where an ornament ends the text above them too, the one close over the first of them is theirs.)
    else if (early) { const own = findNoteRule(early.lines, false, true); if (own) early.rule = own; }
  }
  const gutter = findGutter(ruled.length ? body.filter((l) => !inRuled(l)) : body, W);
  if ((globalThis as { krDebugP2D?: boolean }).krDebugP2D) console.warn('P2D gutter', JSON.stringify(gutter), body.length);
  // A designed page (a worksheet, a slide, an infographic): text in boxes scattered over the page, not a column
  // of text. Each box keeps its place on the page as a frame, over the page's drawing.
  // (Every line of the page is a candidate: a designed page has no running head to set apart.)
  // (A ruled table's cells are not boxes of a design: its lines are left out, or a page with a table of a few
  // columns reads as a designed page and the table comes apart into frames.)
  // (Save a page number alone at the head or foot: that is the page's, not a box of the design.)
  const placedBoxes = gutter ? null : findPlacedBoxes([...header, ...body, ...footer].filter((l) => !inRuled(l) && !((header.includes(l) || footer.includes(l)) && folio(l))).sort((a, b) => b.base - a.base), W, H, p2d.edit);
  if (placedBoxes) {
    const pitchP = pitchTable(placedBoxes.map((b) => b.lines));
    const placed: PlacedBox[] = placedBoxes.map((b) => {
      const first = b.lines[0], last = b.lines[b.lines.length - 1];
      const top = H - (first.base + BASE * pitchP(first.size));
      const bottom = H - (last.base - (1 - BASE) * pitchP(last.size));
      return { x: b.l, y: top, w: b.r - b.l, h: Math.max(bottom - top, first.size), blocks: buildBlocks(b.lines, fonts, b.l, b.r, pitchP, null, false) };
    });
    // A ruled table on a designed page is a box of its own, at its place: its lines were set apart from the boxes
    // above, and without this its words were in neither the text nor the drawing.
    for (const gl of ruledLines) {
      const g = gl.grid!; const x0 = g.xs[0], x1 = g.xs[g.xs.length - 1];
      placed.push({ x: x0, y: H - g.ys[0], w: x1 - x0, h: g.ys[0] - g.ys[g.ys.length - 1], blocks: buildBlocks([gl], fonts, x0, x1, pitchP, null) });
    }
    placed.sort((a, b) => a.y - b.y);
    if ((globalThis as { krDebugP2D?: boolean }).krDebugP2D) console.warn('P2D placed', JSON.stringify(placed.map((b) => [Math.round(b.x), Math.round(b.y), Math.round(b.w), Math.round(b.h), b.blocks.map((k) => (k.kind === 'p' ? k.runs.map((x) => x.text).join('').slice(0, 20) : k.kind))])));
    const furnitureP = pinnedFurniture(header.filter(folio), footer.filter(folio), fonts, H);
    const picsP = withGraphics ? await renderGraphics(page, 2, keepFonts, ruled, arts, !drawsGraphics(pdfjs, ol)).catch(() => [] as Pic[]) : [];
    page.cleanup();
    return { ref: refOf(page), odd, vert, w: W, h: H, pics: picsP, boxes, furniture: furnitureP, placed, header: [], footer: [], body: [], notes: [], notesRaw: [], notesBox: null, bodyBottom: 0, m: { top: 18, bottom: 18, left: 18, right: 18, header: 6, footer: 6 } };
  }
  if (gutter) {
    const [g0, g1] = gutter;
    const crosses = (l: Line) => l.pieces.some((p) => p.text.trim() && p.l < g1 - 1 && p.r > g0 + 1);
    type Raw = { full?: Line[]; left?: Line[]; right?: Line[]; orig?: Line[] };
    const raw: Raw[] = [];
    // (The short last line of a full-width paragraph — an abstract's «and test it on the next.» — leaves the gutter
    // blank but is that paragraph's: right under its lines, at their step, from their start, with more room below it.)
    const endsFull = (l: Line, k: number): boolean => {
      const f = raw[raw.length - 1]?.full; if (!f || f.length < 2) return false;
      const a = f[f.length - 1], b = f[f.length - 2], step = b.base - a.base, nx = body[k + 1];
      return Math.abs(l.size - a.size) < a.size * 0.12 && Math.abs(a.size - b.size) < a.size * 0.12 && step > 0 && Math.abs(a.base - l.base - step) < a.size * 0.25
        && (l.rtl ? Math.abs(l.r - a.r) : Math.abs(l.l - a.l)) < a.size * 0.5 && (!nx || l.base - nx.base > step * 1.4);
    };
    for (const [k, l] of body.entries()) {
      if (crosses(l) || endsFull(l, k)) { const cur = raw[raw.length - 1]; if (cur?.full) cur.full.push(l); else raw.push({ full: [l] }); continue; }
      let cur = raw[raw.length - 1]; if (!cur || cur.full) raw.push(cur = { left: [], right: [], orig: [] });
      cur.orig!.push(l);
      const lp = l.pieces.filter((p) => p.r <= g0 + 1), rp = l.pieces.filter((p) => p.l >= g1 - 1);
      if (lp.some((p) => p.text.trim() || p.art)) cur.left!.push(lp.length === l.pieces.length ? l : subLine(l, lp));
      if (rp.some((p) => p.text.trim() || p.art)) cur.right!.push(rp.length === l.pieces.length ? l : subLine(l, rp));
    }
    // (A stretch whose one side holds no line of running text — a table's last column of figures beside its first
    // ones, «Tide (cm) / 35 / 31» — is not in columns: its rows read across.)
    const wordy = (ls: Line[]) => ls.some((l) => l.pieces.map((p) => p.text).join(' ').trim().split(/\s+/).length >= 4);
    // (A document to edit: lines of running text on one side only under such a stretch — a column's text going on under a
    // table set across the page — are that column's, not the table's: apart from it.)
    if (p2d.edit) for (let i = 0; i < raw.length; i++) {
      const r = raw[i]; if (r.full || !r.left!.length || !r.right!.length || (wordy(r.left!) && wordy(r.right!))) continue;
      const lo = r.orig!; let k = lo.length; const side = (l: Line) => (!l.pieces.some((p) => p.text.trim() && p.l >= g1 - 1) ? 'L' : !l.pieces.some((p) => p.text.trim() && p.r <= g0 + 1) ? 'R' : '');
      const s0 = side(lo[lo.length - 1]); if (!s0) continue;
      while (k > 0 && side(lo[k - 1]) === s0) k--;
      const tail = lo.slice(k), head = lo.slice(0, k); if (tail.length < 2 || !head.length || !wordy(tail)) continue;
      const cut = (ls: Line[]) => ({ orig: ls, left: r.left!.filter((x) => ls.some((l) => l.base === x.base)), right: r.right!.filter((x) => ls.some((l) => l.base === x.base)) });
      raw.splice(i, 1, cut(head), cut(tail));
    }
    for (let i = 0; i < raw.length; i++) { const r = raw[i]; if (!r.full && r.left!.length && r.right!.length && !(wordy(r.left!) && wordy(r.right!))) raw[i] = { full: r.orig }; }
    for (let i = raw.length - 1; i > 0; i--) if (raw[i].full && raw[i - 1].full) { raw[i - 1].full!.push(...raw[i].full!); raw.splice(i, 1); }
    // A line or two between full-width ones that merely leaves the gutter blank (authors set apart under a
    // title) belongs with them, not in columns.
    for (let i = 0; i < raw.length; i++) {
      const r = raw[i];
      if (r.full || r.orig!.length > 2) continue;
      if ((i > 0 && !raw[i - 1].full) || (i < raw.length - 1 && !raw[i + 1].full)) continue;
      raw[i] = { full: r.orig };
    }
    // (A document to edit: lines under the columns that stand on one side only, well below the other side's last line, are
    // the text after the columns — a short line, code — not a column's.)
    if (p2d.edit) for (let i = 0; i < raw.length; i++) {
      const r = raw[i]; if (r.full || !r.left!.length || !r.right!.length) continue;
      const lowL = Math.min(...r.left!.map((l) => l.base)), lowR = Math.min(...r.right!.map((l) => l.base));
      const cut = Math.max(lowL, lowR) - 1.5 * median(r.orig!.map((l) => l.size));
      const tail = r.orig!.filter((l) => l.base < cut); if (!tail.length) continue;
      // (Unless they go on with that side's text: four lines or more, the first at its pitch from its last line above, most
      // of them filled out to its edges — a long column beside a short one, its lower part read before the other column. Or
      // fewer, all of them so filled but a paragraph's last.)
      const side = tail.every((l) => !crosses(l) && l.r <= g0 + 1) ? r.left! : tail.every((l) => !crosses(l) && l.l >= g1 - 1) ? r.right! : null;
      if (side) {
        const above = side.filter((l) => l.base >= cut), sz = median(side.map((l) => l.size));
        if (above.length) {
          const lastAbove = Math.min(...above.map((l) => l.base)), firstTail = Math.max(...tail.map((l) => l.base)), colL = Math.min(...above.map((l) => l.l)), colR = Math.max(...above.map((l) => l.r));
          const filled = (by: number) => tail.filter((l) => l.r >= colR - sz * by && l.l <= colL + sz * by).length;
          if (lastAbove - firstTail <= sz * 2.6 && (tail.length >= 4 ? filled(3) >= tail.length / 2 : filled(0.5) >= Math.max(1, tail.length - 1))) continue;
        }
      }
      r.orig = r.orig!.filter((l) => l.base >= cut); r.left = r.left!.filter((l) => l.base >= cut); r.right = r.right!.filter((l) => l.base >= cut);
      raw.splice(i + 1, 0, { full: tail });
    }
    for (let i = raw.length - 1; i > 0; i--) if (raw[i].full && raw[i - 1].full) { raw[i - 1].full!.push(...raw[i].full!); raw.splice(i, 1); }
    // Lines were grouped across the whole page: a big title in one column can have swallowed the other
    // column's lines beside it (as raised pieces). Regroup each column on its own.
    // (Read by the file's tags no line holds another block's words: each block's lines on their own, named as they were.)
    const regroup = (ls: Line[]): Line[] => {
      const again = (x: Line[]) => buildLines(x.flatMap((l) => l.pieces.map((p) => ({ ...p, sup: undefined })))); if (!tags) return again(ls);
      const of = new Map<string, Line[]>(), out: Line[] = [];
      for (const l of ls) if (l.row) out.push(l); else (of.get(l.tag?.el ?? '') ?? of.set(l.tag?.el ?? '', []).get(l.tag?.el ?? '')!).push(l);
      for (const x of of.values()) out.push(...again(x).map((l) => ({ ...l, tag: x[0].tag })));
      return out.sort((a, b) => b.base - a.base);
    };
    for (const r of raw) if (!r.full) { r.left = regroup(r.left!); r.right = regroup(r.right!); }
    const rtlPage = body.filter((l) => l.rtl).length > body.length / 2;
    // (A document to edit: a heading right over columns that both begin under it is no line of the first one's, short as it may be.)
    if (p2d.edit) for (let i = 0; i < raw.length; i++) {
      const r = raw[i]; if (r.full || !r.left!.length || !r.right!.length) continue;
      const own = rtlPage ? r.right! : r.left!, y = (rtlPage ? r.left! : r.right!)[0].base, over = own.filter((l) => l.base > y + 1.5), from = own[over.length], next = own[over.length + 1];
      if (!over.length || over.length > 3 || !from || !next || Math.abs(from.base - y) > 1 || over[over.length - 1].base - from.base < (from.base - next.base) * 1.3) continue;
      own.splice(0, over.length); if (raw[i - 1]?.full) raw[i - 1].full!.push(...over); else { raw.splice(i, 0, { full: over }); i++; }
    }
    const formulasC: Box[] = [];
    const shapesC = findShapes(pdfjs, ol, true);
    if ((globalThis as { krDebugLine?: string }).krDebugLine === 'shapes') console.warn('P2D shapes', JSON.stringify(shapesC.map((s) => [+s.l.toFixed(1), +s.r.toFixed(1), +s.bottom.toFixed(1), +s.top.toFixed(1)])));
    const tidy = (ls: Line[]) => pullFormulas(pullGrids(ls, shapesC, W, H), formulasC);
    for (const r of raw) { if (r.full) r.full = tidy(r.full); else { r.left = tidy(r.left!); r.right = tidy(r.right!); } }
    // Pitches measured within each column (lines of two columns interleave on the page).
    const pitchCol = pitchTable(raw.flatMap((r) => (r.full ? [r.full] : [r.left!, r.right!])));
    const edgesOf = (ls: Line[]): [number, number] => [Math.min(...ls.map((l) => l.l)), Math.max(...ls.map((l) => l.r))];
    const regions: Region[] = []; let prevBase: number | null = null; let colTop: number | null = null;
    // (The next region's space above is measured from the foot of what stands above it — a table's last rule, not its
    // first line: «Exact look» too, where a figure's caption under a table otherwise sat the table's height too low.)
    const endOf = (l: Line) => (l.grid ? l.grid.ys[l.grid.ys.length - 1] + (1 - BASE) * pitchCol(l.size) : l.base);
    const pageLo = Math.min(...body.map((l) => l.l)), pageHi = Math.max(...body.map((l) => l.r));
    for (const r of raw) {
      if (r.full) {
        regions.push({ cols: [buildBlocks(r.full, fonts, pageLo, pageHi, pitchCol, prevBase)], edges: [[pageLo, pageHi]] });
        prevBase = endOf(r.full[r.full.length - 1]);
      } else {
        const sides = [r.left!, r.right!].filter((x) => x.length);
        if (sides.length < 2) {
          const ls = sides[0] ?? []; if (!ls.length) continue;
          // (A document to edit: one column's text alone under a full-width figure or table keeps its column's measure —
          // set in from the far side — not the page's.)
          const e = edgesOf(ls), sz = median(ls.map((l) => l.size)), isL = ls === r.left;
          const own = p2d.edit && ls.length >= 2 && (isL ? e[1] <= g0 + 1 && e[1] > g0 - sz * 2 : e[0] >= g1 - 1 && e[0] < g1 + sz * 2);
          const bs = buildBlocks(ls, fonts, own ? e[0] : pageLo, own ? e[1] : pageHi, pitchCol, prevBase);
          if (own) for (const b of bs) if (b.kind === 'p') { const a = e[0] - pageLo, z = pageHi - e[1]; setIn(b, b.rtl ? z : a); b.indEnd += b.rtl ? a : z; }
          regions.push({ cols: [bs], edges: [[pageLo, pageHi]] });
          prevBase = endOf(ls[ls.length - 1]); continue;
        }
        const ordered = rtlPage ? [r.right!, r.left!] : [r.left!, r.right!];
        // Columns at the top of the page start where the page's top line starts: each column's first line keeps
        // its own height below it (a title in one column, text higher up in the other).
        let start = prevBase;
        if (start === null && !regions.length) { const t = [...r.left!, ...r.right!].reduce((a, b) => (b.base > a.base ? b : a)); start = t.base + BASE * pitchCol(t.size); colTop = start; }
        regions.push({ cols: ordered.map((ls) => { const e = edgesOf(ls); return buildBlocks(ls, fonts, e[0], e[1], pitchCol, start, p2d.edit, true); }), edges: ordered.map(edgesOf) });
        prevBase = Math.min(...[...r.left!, ...r.right!].map(endOf));
      }
    }
    // (A document to edit: regions of one column one after another are one — a section break only where the columns change.)
    if (p2d.edit) for (let i = regions.length - 1; i > 0; i--) if (regions[i].cols.length === 1 && regions[i - 1].cols.length === 1) { regions[i - 1].cols[0].push(...regions[i].cols[0]); regions.splice(i, 1); }
    // (Figures, a document to edit: into the region and column they stand in — the first whose text goes on below
    // the figure's top, its column under the figure's middle.)
    if (p2d.edit && !p2d.printed) figsInCells(regions.flatMap((rg) => rg.cols.flat()), imageBoxes(pdfjs, ol));
    if (p2d.edit) for (const f of findFigs(pdfjs, ol, body, W, H, pageLo, pageHi)) {
      const cx = (f.fb.l + f.fb.r) / 2;
      let put = false;
      for (const rg of regions) {
        const k = rg.cols.length > 1 ? rg.edges.findIndex(([a, b]) => cx >= a - 10 && cx <= b + 10) : 0; if (k < 0) continue;
        const bs = rg.cols[k]; if (!bs.some((b) => { const t = topOfBlock(b); return t !== null && t < f.fb.top - 1; })) continue;
        insertFig(bs, f); put = true; break;
      }
      if (!put && regions.length) insertFig(regions[regions.length - 1].cols[0], f);
    }
    if ((globalThis as { krDebugP2D?: boolean }).krDebugP2D) console.warn('P2D regions', JSON.stringify(regions.map((r) => r.cols.map((c) => c.map((b) => (b.kind === 'p' ? b.runs.map((x) => x.text).join('').slice(0, 25) : 'verse'))))));
    // (Save the rule over the notes, which is theirs.)
    const notesRule = early?.rule, notNotes = (ss: Stroke[]) => (notesRule ? ss.filter((s) => Math.abs((s.y0 + s.y1) / 2 - notesRule.y) > 1 || s.x0 > notesRule.x1 || s.x1 < notesRule.x0) : ss), rulesC = notNotes(rulesIn(leftRules, header, body, footer));
    if (p2d.edit) for (const rg of regions) rg.cols.forEach((bs, k) => ruleBorders(bs, rulesC, rg.edges[k][0], rg.edges[k][1]));
    const lowestL = body[body.length - 1];
    const lo = Math.min(...regions.flatMap((r) => r.edges.map((e) => e[0]))), hi = Math.max(...regions.flatMap((r) => r.edges.map((e) => e[1])));
    const furnitureC = pinnedFurniture(header, footer, fonts, H);
    const firstPitchC = regions[0]?.cols[0]?.[0]?.pitch ?? pitchOf(body[0].size);
    const mC = {
      top: Math.max(6, colTop !== null ? H - colTop : H - body[0].base - BASE * firstPitchC),
      // Generous room below: a column that runs a little long must not push the next column onto a new page.
      bottom: Math.max(8, Math.min(lowestL.base - (1 - BASE) * pitchOf(lowestL.size) - 3 * pitchOf(lowestL.size), ...footer.map((l) => l.base + l.size * 1.2 + 4))),
      left: Math.max(10, lo - 3), right: Math.max(10, W - hi - 3), header: 6, footer: 6, slack: [3, 3] as [number, number],
    };
    // (A document to edit: the page's notes, found before the columns.)
    let notesC: Note[] = [], notesRawC: Block[] = [];
    if (early) {
      const nl = pullGrids(early.lines, shapesC, W, H);
      // («As printed»: Word sets a page's notes in the columns of its text, narrower and taller than a page has them that sets them across:
      // they stay text at the page's foot, under the page's own rule.)
      if (p2d.printed) regions.push({ cols: [buildBlocks(nl, fonts, pageLo, pageHi, pitchCol, null)], edges: [[pageLo, pageHi]], foot: true });
      else { notesRawC = buildBlocks(nl, fonts, pageLo, pageHi, pitchCol, null); const all = regions.flatMap((r) => r.cols.flat()), signs = tags ? [] : signsIn(all); notesC = splitNotes(buildBlocks(nl, fonts, pageLo, pageHi, pitchCol, null, p2d.edit, false, callsIn(all), signs), signs); }
      if (notesC.length && markNoteRefs(regions.flatMap((r) => r.cols.flat()), notesC) && early.rule) eraseNow.push(overRule(early.rule));
    }
    // (What was taken for the page's head or foot, as text across the page, should no page near say it again: a title over the columns.)
    const headC = p2d.edit && !header[0]?.zone && header.length && regions.length ? buildBlocks(header, fonts, pageLo, pageHi, pitchOf, null) : [], under = early?.lines[early.lines.length - 1] ?? lowestL;
    const footC = p2d.edit && !footer[0]?.zone && footer.length && regions.length ? buildBlocks(footer, fonts, pageLo, pageHi, pitchOf, under.base) : [], end = footer[footer.length - 1];
    const rulesH: Box[] = []; if (headC.length) ruleBorders(headC, notNotes(leftRules), pageLo, pageHi, rulesH);
    const gridsC = [...new Set(raw.flatMap((r) => (r.full ? [r.full] : [r.left!, r.right!])).flat().filter((l) => l.grid).map((l) => l.grid!))];
    const picsC = withGraphics ? await renderGraphics(page, 2, keepFonts, gridsC, arts, !drawsGraphics(pdfjs, ol)).catch(() => [] as Pic[]) : [];
    if (withGraphics) picsC.push(...await renderRegions(page, 3, formulasC).catch(() => [] as Pic[]));
    page.cleanup();
    return { ref: refOf(page), odd, ...(scanned ? { scan: true } : {}), vert, w: W, h: H, pics: picsC, boxes, furniture: furnitureC, regions, header: [], footer: [], body: [], notes: notesC, notesRaw: notesRawC, notesBox: null, bodyBottom: 0, m: mC, ...(headC.length ? { uncut: uncutHead(headC, header, H, rulesH) } : {}), ...(footC.length ? { uncutFoot: { blocks: footC, bottom: Math.max(8, end.base - (2 - BASE) * pitchOf(end.size)) } } : {}), low: Math.min(lowestL.base, ...(early ? early.lines.map((l) => l.base) : [])), lowPitch: pitchOf(lowestL.size) };
  }
  let noteSep: NoteSep | undefined;
  if (tags && early) {
    // (Word's own marks round its notes — what its continuation separator and its notice hold, a «=» where a note goes on
    // over the page — stand among the notes: no foot of the page.)
    const sign = (l: Line) => !/[\p{L}\p{N}]/u.test(l.pieces.map((p) => p.text).join('')), first = early.lines[0], low = early.lines[early.lines.length - 1].base;
    noteSep = {};
    // (The one over the notes that go on takes no room of its own: it stands a hair under their first line, at the side they
    // begin; the notice, as close under the last.)
    const over = (l: Line) => { const d = Math.abs(l.base - first.base) - Math.abs(l.base - low); return Math.abs(d) > 0.1 ? d < 0 : (l.l + l.r > first.l + first.r) === /[\u0590-\u08ff]/.test(first.pieces.map((p) => p.text).join('')); };
    for (const l of footer.filter(sign)) { const on = over(l); noteSep[on ? 'cont' : 'notice'] = runsOf(l.pieces, fonts, true); noteSep[on ? 'contAt' : 'noticeAt'] = [l.base, l.l, l.r]; footer.splice(footer.indexOf(l), 1); }
  }
  // Footnotes: below a short rule in the lower part of the page, in a smaller size.
  // (A document to edit finds them before looking for columns — see early — so a page in columns keeps its notes too.)
  let notesLines: Line[] = early ? early.lines : [];
  const rule = early ? early.rule : findNoteRule();
  if (rule && !early) {
    const below = body.filter((l) => l.base < rule.y);
    const above = body.filter((l) => l.base >= rule.y);
    if (below.length && median(below.map((l) => l.size)) < median(above.map((l) => l.size)) * 0.97) { notesLines = below; body = above; }
  }
  // Text block edges: where the wide lines (body and notes) start and end.
  // (A table's words stand a cell's room inside it: they are no edge of the text's.)
  const beside = p2d.edit && !tags && ruled.length ? body.filter((l) => !inRuled(l)) : [];
  const block = [...(beside.length ? beside : body), ...notesLines];
  const widest = Math.max(0, ...block.map((l) => l.r - l.l));
  const wide = block.filter((l) => l.r - l.l > widest * 0.6);
  const ref = wide.length ? wide : block.length ? block : textLines;
  // The edge most lines share (a cluster of equal starts/ends), the outermost such cluster winning.
  const edge = (vals: number[], outer: (a: number, b: number) => boolean, fallback: number) => {
    if (!vals.length) return fallback;
    const tol = 2.5; let best = vals[0], bestN = 0;
    for (const v of vals) {
      const n = vals.filter((x) => Math.abs(x - v) <= tol).length;
      if (n > bestN || (n >= Math.max(2, bestN * 0.6) && outer(v, best) && n >= 2)) { if (n > bestN || outer(v, best)) { best = v; bestN = Math.max(n, bestN); } }
    }
    // An outer edge that several full lines reach is the text's edge, even when more lines (notes set narrower,
    // indented quotations) share an inner one: text set out to it must fit.
    for (const v of vals) {
      const n = vals.filter((x) => Math.abs(x - v) <= tol).length;
      if (n >= 3 && outer(v, best) && Math.abs(v - best) > tol) best = v;
    }
    const near = vals.filter((x) => Math.abs(x - best) <= tol);
    return outer(1, 0) ? Math.max(...near) : Math.min(...near);
  };
  const endOf = (l: Line) => l.r - (p2d.edit ? hung(l) : 0);
  let L = edge(ref.map((l) => l.l), (a, b) => a < b, W * 0.1);
  let R = edge(ref.map(endOf), (a, b) => a > b, W * 0.9);
  // A line of the text wider than the measure the others set (a title over a narrow list) must fit too, or
  // it wraps and pushes the page's end onto another page; a short note out in the margin does not count.
  for (const l of block) if (l.r - l.l >= (R - L) * 0.6) { if (l.l < L - 1) L = l.l; if (endOf(l) > R + 1) R = endOf(l); }
  // (But a table shows how wide the text's measure is where the lines are short: it is as wide — or by as much wider as it stands out on the side the text begins.)
  if (beside.length) for (const g of ruled) { const a = g.xs[0], b = g.xs[g.xs.length - 1], out = Math.min(8, Math.max(0, body.filter((l) => l.rtl).length * 2 > body.length ? b - R : L - a)); if (b - out > R + 1 && b - out < W - 10) R = b - out; if (a + out < L - 1 && a + out > 10) L = a + out; }
  const bodySize = median(body.flatMap((l) => Array(Math.max(1, l.pieces.reduce((n, p) => n + p.text.length, 0))).fill(l.size))) || 12;
  if ((globalThis as { krDebugP2D?: boolean }).krDebugP2D) console.warn('P2D page', JSON.stringify({ W, H, L, R, bodySize, rule, lines: textLines.map((l) => ({ b: +l.base.toFixed(1), s: +l.size.toFixed(1), l: +l.l.toFixed(1), r: +l.r.toFixed(1), g: l.tag ? `${l.tag.role}${l.tag.el}${l.tag.note ? '@' + l.tag.note : ''}` : '', z: header.includes(l) ? 'H' : footer.includes(l) ? 'F' : notesLines.includes(l) ? 'N' : 'B', t: l.pieces.map((p) => p.text).join('|').slice(0, 60), x: l.pieces.map((p) => p.text).join(''), ps: l.pieces.map((p) => [p.text.slice(0, 12), +p.l.toFixed(0), +p.r.toFixed(0), +p.y.toFixed(1), +p.h.toFixed(1)]), gaps: l.pieces.filter((p) => p.text.trim()).sort((x, y) => x.l - y.l).map((p, i, a) => (i ? +(p.l - a[i - 1].r).toFixed(1) : 0)).filter((g) => g > 8) })) }));
  const formulas: Box[] = [];
  const shapes = findShapes(pdfjs, ol, true);
  if ((globalThis as { krDebugLine?: string }).krDebugLine === 'shapes') console.warn('P2D shapes', JSON.stringify(shapes.map((s) => [+s.l.toFixed(1), +s.r.toFixed(1), +s.bottom.toFixed(1), +s.top.toFixed(1)])));
  const boxShapes = shapes.filter((s) => s.r - s.l >= 8 && s.top - s.bottom >= 8);
  // (The boxes text is only cut to, as Word does each cell of a table, speak against a chart and never for one: no one sees them.)
  const charts = (ls: Line[]): Line[] => (pullDiagrams(ls, boxShapes, [], W, H) === ls ? ls : pullDiagrams(ls, boxShapes.filter((s) => !s.clip), formulas, W, H, labels));
  const labels: Line[] | undefined = p2d.edit ? [] : undefined;
  const flowed = pullFormulas(charts(pullGrids(body, shapes, W, H)), formulas), bodyBlocks = buildBlocks(flowed, fonts, L, R, pitchOf, null);
  // Figures (a document to edit): a picture standing in the text, no words over it, its own paragraph where it stands.
  if (p2d.edit && !p2d.printed) figsInCells(bodyBlocks, imageBoxes(pdfjs, ol));
  if (p2d.edit) for (const f of findFigs(pdfjs, ol, body, W, H, L, R)) insertFig(bodyBlocks, f);
  const leadCols = p2d.edit ? leadColumns(body, bodyBlocks, fonts, W, L, R, pitchOf) : undefined;
  for (const l of labels ?? []) {
    const runs = runsOf(l.pieces, fonts, l.rtl); if (!runs.some((r) => r.text.trim())) continue;
    const lh = l.size * 1.3;
    boxes.push({ runs, x: l.l - 1, y: H - l.base - BASE * lh, w: (l.r - l.l) * 1.08 + l.size, h: lh, rot: 0, line: lh });
  }
  const furniture = pinnedFurniture(header, footer, fonts, H);
  const headerBlocks: Block[] = [];
  const footerBlocks: Block[] = [];
  // Footnotes, split at their numbers (and kept whole, for pages whose notes cannot be Word footnotes).
  // In the page's flow the notes follow the text at the distance the page has between them.
  notesLines = pullGrids(notesLines, shapes, W, H);
  const notesRaw = buildBlocks(notesLines, fonts, L, R, pitchOf, body.length ? body[body.length - 1].base : null);
  const notesBox = notesLines.length ? { top: H - (rule ? rule.y : notesLines[0].base + notesLines[0].size), bottom: H - notesLines[notesLines.length - 1].base + notesLines[notesLines.length - 1].size * 0.4, l: L, r: R } : null;
  const calls = callsIn(bodyBlocks), signs = tags ? [] : signsIn(bodyBlocks), notes = trueNotes(splitNotes(buildBlocks(notesLines, fonts, L, R, pitchOf, null, p2d.edit, false, calls, signs), signs), calls);
  // Note references in the body: small raised numbers, or marks.
  markNoteRefs(bodyBlocks, notes);
  if (p2d.edit) {
    // (A document to edit: the notes' separator goes when the notes become Word's footnotes, which draw their own.)
    const refs = new Set<number>(); for (const b of bodyBlocks) for (const runs of runsIn(b)) for (const r of runs) if (r.note !== undefined) refs.add(r.note);
    if (rule && notes.length && notes.every((n) => n.num >= 0 && refs.has(n.num))) eraseNow.push(overRule(rule));
    ruleBorders(bodyBlocks, rulesIn(leftRules, header, [...body, ...notesLines], footer).filter((s) => !rule || Math.abs((s.y0 + s.y1) / 2 - rule.y) > 1 || s.x0 > rule.x1 || s.x1 < rule.x0), L, R);
  }
  // Margins from where the text sits.
  const top = body.length ? body[0] : textLines[0];
  // (A ruled table's line stands at the table's top: its foot is where the table ends. Or a table round the notes
  // takes the bottom margin up to its top, above the text, and the page's margins overlap.)
  const lowest0 = (notesLines.length ? notesLines : body).slice(-1)[0];
  const lowest = lowest0?.grid ? { ...lowest0, base: lowest0.grid.ys[lowest0.grid.ys.length - 1] + (1 - BASE) * pitchOf(lowest0.size) } : lowest0;
  const firstPitch = bodyBlocks[0]?.pitch ?? (top ? pitchOf(top.size) : 14);
  const m = {
    // The first line's baseline lands where the page has it; the last line's box ends just above the bottom margin.
    top: top ? Math.max(6, H - top.base - BASE * firstPitch) : 72,
    // About a line to spare below the last line: invisible, and it absorbs small drift instead of spilling a line.
    bottom: lowest ? Math.max(8, lowest.base - (1 - BASE) * pitchOf(lowest.size) - pitchOf(lowest.size)) : 72,
    // A little tolerance on each side: another font's slightly wider glyphs must not push a word to a new line.
    // (Three points and a little over one per cent of the measure on each side: a reader's font sets a word
    // a hair wider than the page's and justified text hides the difference, but a word wrapped to a new line
    // pushes the page's last line onto the next.)
    left: Math.max(10, L - 3 - (R - L) * 0.012), right: Math.max(10, W - R - 3 - (R - L) * 0.012),
    header: 6, footer: 6, slack: [0, 0] as [number, number],
  };
  m.slack = [L - m.left, W - R - m.right];
  // (Never margins that meet: Word would spread the page over several.)
  if (m.top + m.bottom > H - 36) m.bottom = Math.max(8, H - 36 - m.top);
  const grids = [...bodyBlocks, ...notesRaw].filter((b): b is Grid => b.kind === 'grid').map((b) => b.spec);
  lap('layout');
  const headBlocks = !header[0]?.zone && header.length && bodyBlocks.length ? buildBlocks(header, fonts, L, R, pitchOf, null) : [];
  // The lines taken as the running head, set as the text would have them — for sortFurniture to put back.
  // (A rule under a title taken for the running head goes with it, should it come back to the text.)
  const headRules: Box[] = []; if (p2d.edit && headBlocks.length) ruleBorders(headBlocks, leftRules, L, R, headRules);
  const pics = withGraphics ? await renderGraphics(page, 2, keepFonts, [...new Set(grids)], arts, !drawsGraphics(pdfjs, ol)).catch(() => [] as Pic[]) : [];
  lap('graphics');
  if (withGraphics) pics.push(...await renderRegions(page, 3, formulas).catch(() => [] as Pic[]));
  if (tags && p2d.edit) flowPics(pics, bodyBlocks, body, header, footer, notesLines, noteSep, H, L, R);
  if (labels?.length && tags && !p2d.printed) roundChart(bodyBlocks, flowed.find((l) => l.spacer && l.base + BASE * l.spacer > labels[0].base && l.base - (1 - BASE) * l.spacer < labels[0].base), pics, boxes, m, H);
  lap('regions');
  page.cleanup();
  const lastBody = body[body.length - 1];
  if ((globalThis as { krDebugP2D?: boolean }).krDebugP2D) console.warn('P2D notes', JSON.stringify({ lastBody: lastBody?.base, firstNote: notesLines[0]?.base, before: notesRaw[0] && notesRaw[0].before, pitch: notesRaw[0] && notesRaw[0].pitch, bodyBlocks: bodyBlocks.map((b) => [b.kind, +b.before.toFixed(1), +b.pitch.toFixed(1)]) }));
  const notesAt = notesLines.length && notesRaw[0] ? H - notesLines[0].base - BASE * notesRaw[0].pitch : undefined;
  // (The lines taken as the running foot, the same way: a foot seen on one page only is the text's — see sortFurniture.)
  const footFrom = notesLines.length ? notesLines[notesLines.length - 1] : body[body.length - 1];
  const footBlocks = !footer[0]?.zone && footer.length && bodyBlocks.length && footFrom ? buildBlocks(footer, fonts, L, R, pitchOf, footFrom.base) : [];
  const uncutFoot = footBlocks.length ? { blocks: footBlocks, bottom: Math.max(8, footer[footer.length - 1].base - (1 - BASE) * pitchOf(footer[footer.length - 1].size) - pitchOf(footer[footer.length - 1].size)) } : undefined;
  const uncut = headBlocks.length ? uncutHead(headBlocks, header, H, headRules) : undefined;
  if (noteSep) noteSep.goesOn = !!notes.length && notes[0].num < 0;
  return { ref: refOf(page), odd, ...(tags ? { tagged: true } : {}), ...(scanned ? { scan: true } : {}), ...(noteSep ? { noteSep } : {}), vert, w: W, h: H, pics, boxes, furniture, header: headerBlocks, footer: footerBlocks, body: bodyBlocks, ...(leadCols ? { leadCols } : {}), notes, notesRaw, notesBox, notesAt, bodyBottom: lastBody ? lastBody.base - lastBody.size * 0.4 : 0, m, uncut, ...(uncutFoot ? { uncutFoot } : {}), low: lowest0?.base, lowPitch: lowest0 ? pitchOf(lowest0.size) : undefined };
}

/* ------------------------------------------------------------------ */
/* Writing                                                             */
/* ------------------------------------------------------------------ */

/** How many lanes (page readers in workers of their own, see pdf2docx.lane.ts) a book is read in: at least one
 *  wherever workers can draw (OffscreenCanvas) — the pages are then laid out and drawn off the app's thread, which
 *  only puts them together and stays free for the screen, and everything a lane held goes when its worker ends —
 *  and one for each two cores beyond that, up to six on a computer and two on a phone; as many as its memory holds
 *  (each lane is a whole reader: its copy of the document in its pdf.js worker, a canvas), and fewer for a big
 *  file. One lane costs what reading on this thread costs (one copy of the document); none only for a short book
 *  (a lane's start-up is not worth it) or where workers cannot draw. */
function laneCount(pages: number, size: number): number {
  const forced = (globalThis as { krLanes?: number }).krLanes;
  if (forced !== undefined) return forced;
  if (pages < 8 || typeof OffscreenCanvas === 'undefined' || typeof Worker === 'undefined' || typeof MessageChannel === 'undefined') return 0;
  const cores = navigator.hardwareConcurrency || 2;
  const phone = (globalThis as { krPhone?: boolean }).krPhone ?? (typeof window !== 'undefined' && onPhone());
  return Math.max(1, Math.min(phone ? 2 : 6, Math.floor(cores / 2), Math.ceil(pages / 8), size > 80 * 1024 * 1024 ? 1 : size > 40 * 1024 * 1024 ? 2 : 6, lanesForMemory(phone)));
}
/** The device's memory in gigabytes (navigator.deviceMemory: rounded down to a power of two, at most 8; unknown
 *  where the browser does not tell). */
const deviceGb = (): number | undefined => (globalThis as { krDeviceMemory?: number }).krDeviceMemory ?? (navigator as { deviceMemory?: number }).deviceMemory;
/** The lanes the device's memory allows: one on a device of 2 GB or less and on a phone of 4 (one of 6 says 4
 *  too; a second lane holds some 300 MB more, where the system ends an app that asks for too much), two under 8 GB;
 *  unknown leaves the cores to decide. */
function lanesForMemory(phone: boolean): number {
  const gb = deviceGb();
  return gb === undefined ? 6 : gb <= (phone ? 4 : 2) ? 1 : gb < 8 ? 2 : 6;
}
/** The workers of the lanes of the conversions under way (theirs and their pdf.js workers'), for a test to see that
 *  none outlives its job. */
const liveWorkers = new Set<Worker>();
(globalThis as { krConvWorkers?: () => number }).krConvWorkers = () => liveWorkers.size;

/**
 * The pages read in lanes, put together here in page order exactly as one reader would have them: each font
 * known by its id in the file, first met where one reader would first meet it; glyph runs kept under the cap in
 * page order; and a page that a font of whole-word glyphs met on an earlier page (read in another lane) would
 * have read otherwise, read again. Null when the lanes could not do it (the caller reads the pages itself).
 */
async function readInLanes(file: Blob, nPages: number, nLanes: number, fonts: Map<string, FontInfo>, store: UseStore, progress: Progress): Promise<PageModel[] | null> {
  type Lane = { w: Worker; pw: Worker; out: number; ready: boolean; heard: number; said: string };
  const lanes: Lane[] = [];
  const done = new Map<number, import('./pdf2docx.lane').LanePage>();
  const defs = new Map<string, FontInfo>();
  let next = 1, failed: string | null = null, wake: (() => void) | null = null, heard = Date.now();
  const poke = () => { const w = wake; wake = null; w?.(); };
  const QUEUE = 3;
  // (A lane that says nothing for this long before it is ready — its script, pdf.js or pdf.js's worker never
  // started — is given up, and the pages are read here: a conversion never waits on lanes that cannot answer.)
  const OPEN_WAIT = Number((globalThis as { krLaneWait?: number }).krLaneWait ?? 20000);
  // (Never far ahead of the page being put together: pages done early wait here, pictures and all.)
  let at = 1; const AHEAD = 8 * nLanes;
  const feed = (l: Lane) => { while (l.out < QUEUE && next <= nPages && next < at + AHEAD) { l.w.postMessage({ t: 'page', n: next++ }); l.out++; } };
  const redoing = new Set<number>(), redone = new Set<number>();
  try {
    for (let i = 0; i < nLanes; i++) {
      // Each lane and its pdf.js worker are both started here, on the page, and joined by a channel: a worker
      // cannot start a worker everywhere (Windows' WebView2), and a lane that tried gave up there.
      const pw = new Worker(new URL('./pdfjsport.js', import.meta.url), { type: 'module' }); liveWorkers.add(pw);
      const w = new Worker(new URL('./pdf2docxlane.js', import.meta.url), { type: 'module' }); liveWorkers.add(w);
      const l: Lane = { w, pw, out: 0, ready: false, heard: Date.now(), said: 'nothing' }; lanes.push(l);
      w.onerror = (e) => { failed = failed ?? `lane ${i}: ${e.message || 'its script did not start'}`; poke(); };
      // (pdf.js listens to none of its worker's failures when given a channel: one that cannot start would leave
      // the lane waiting for ever. Seen here instead, so the pages are read on this thread at once.)
      pw.onerror = (e) => { e.preventDefault(); failed = failed ?? `pdf.js's worker for lane ${i} did not start (${e.message || 'no message'})`; poke(); };
      pw.onmessage = (e: MessageEvent<{ krPdfjs?: string; message?: string }>) => { if (e.data?.krPdfjs === 'failed') { failed = failed ?? `pdf.js's worker for lane ${i} did not start (${e.data.message})`; poke(); } };
      w.onmessage = (e: MessageEvent<import('./pdf2docx.lane').LaneOut>) => {
        const m = e.data; heard = l.heard = Date.now();
        if (m.t === 'step') l.said = m.s;
        else if (m.t === 'closed') endLane(l);
        else if (m.t === 'ready') { if (m.pages !== nPages) failed = failed ?? 'pages'; else l.ready = true; poke(); }
        else if (m.t === 'error') { failed = failed ?? m.message; poke(); }
        else { l.out--; done.set(m.n, m); redoing.delete(m.n); feed(l); poke(); }
      };
      // (The file itself goes, not its bytes: a Blob is passed, not copied — each lane reads it once and hands it
      // over to its pdf.js worker; nothing of it is kept here.)
      const ch = new MessageChannel();
      pw.postMessage({ krPort: ch.port1 }, [ch.port1]);
      w.postMessage({ t: 'open', file, lane: i, port: ch.port2, edit: p2d.edit, printed: p2d.printed } satisfies import('./pdf2docx.lane').LaneIn, [ch.port2]);
    }
    while (!lanes.every((l) => l.ready)) {
      if (failed) throw new Error(failed);
      const t = Date.now();
      if (lanes.some((l) => !l.ready && t - l.heard > OPEN_WAIT)) throw new Error(`lanes silent ${Math.round(OPEN_WAIT / 1000)} s before they were ready; last heard: ${lanes.map((l, i) => `lane ${i} «${l.ready ? 'ready' : l.said}»`).join(', ')}`);
      await new Promise<void>((r) => { wake = r; setTimeout(r, Math.min(1000, OPEN_WAIT)); });
    }
    for (const l of lanes) feed(l);
    const pages: PageModel[] = [];
    const words = new Set<string>();
    for (let n = 1; n <= nPages; n++) {
      while (!done.has(n) || redoing.has(n)) {
        if (failed) throw new Error(failed);
        // (A lane that went quiet — its worker gone without a word — is given up after two minutes.)
        if (Date.now() - heard > 120000) throw new Error('lanes went quiet');
        await new Promise<void>((r) => { wake = r; setTimeout(r, 5000); });
      }
      const r = done.get(n)!;
      // (The fonts a lane tells of once, the first time it meets them: kept even from a page read again.)
      for (const [id, info] of r.fonts) if (!defs.has(id)) defs.set(id, info);
      // A font of whole-word glyphs met on an earlier page that this page's lane did not know of: read again.
      if (!redone.has(n) && r.stickyMiss.some((id) => words.has(id))) {
        done.delete(n); redoing.add(n); redone.add(n);
        const l = lanes.reduce((a, b) => (b.out < a.out ? b : a)); l.out++;
        l.w.postMessage({ t: 'page', n, force: [...words] }); n--; continue;
      }
      done.delete(n);
      // (Each lane's pictures came as its own copies: one held for all that are the same.)
      for (const p of r.model.pics) p.png = samePng(p.png);
      eachRunList(r.model, (runs) => { for (const x of runs) if (x.art?.pic) x.art.pic.png = samePng(x.art.pic.png); });
      for (const [id, info] of r.fonts) if (!defs.has(id)) defs.set(id, info);
      for (const id of r.pageFonts) if (!fonts.has(id)) { const d = defs.get(id); if (d) fonts.set(id, { ...d }); }
      for (const s of r.seqs) {
        let keep = false;
        for (const [font, u] of s.uses) {
          const fi = fonts.get(font); if (!fi) continue;
          const seen = store.seen.get(font) ?? store.seen.set(font, new Set()).get(font)!;
          if ((fi.uses ?? 0) < USE_CAP || !seen.has(u[0])) keep = true;
        }
        if (keep) { for (const [font, u] of s.uses) { const fi = fonts.get(font)!; fi.uses = (fi.uses ?? 0) + 1; store.seen.get(font)!.add(u[0]); } store.seqs.push(s.uses, s.rtl); }
      }
      for (const id of r.drawn ?? []) { const fi = fonts.get(id); if (fi) fi.drawnSp = (fi.drawnSp ?? 0) + 1; }
      for (const [id, add] of r.pairs ?? []) { const m = (store.pairs ??= new Map()).get(id) ?? store.pairs.set(id, new Map()).get(id)!; for (const [k, v] of add) m.set(k, (m.get(k) ?? 0) + v); }
      for (const [id, add] of r.gaps) { const fi = fonts.get(id); if (!fi) continue; const g = (fi.gaps ??= []); for (const x of add) { if (g.length >= GAP_CAP) break; g.push(x); } }
      const found = r.wordFound.filter((id) => !words.has(id));
      if (found.length) { for (const id of found) { words.add(id); const fi = fonts.get(id); if (fi) fi.wordFont = true; } for (const l of lanes) l.w.postMessage({ t: 'word', ids: found }); }
      pages.push(r.model);
      at = n + 1; for (const l of lanes) feed(l);
      progress('pdfPage', Math.round((n / nPages) * 80));
    }
    return pages;
  } catch (e) {
    console.warn('[kurokawa] PDF → Word lanes: reading on this thread instead', e);
    return null;
  } finally {
    // (Each lane closes its document and says so, and is ended with its pdf.js worker then — or after a moment,
    // whatever it is doing: all that the lane and pdf.js held goes with them.)
    for (const l of lanes) { l.w.postMessage({ t: 'close' }); setTimeout(() => endLane(l), 1000); }
  }
}
function endLane(l: { w: Worker; pw: Worker }): void {
  l.w.onmessage = null; l.w.terminate(); l.pw.terminate();
  liveWorkers.delete(l.w); liveWorkers.delete(l.pw);
}

/** PDF → Word. `opts.fonts`: 'embed' (the default) puts the PDF's own fonts inside the file; 'folder' leaves them out
 *  (use pdfToDocxWithFonts to get them: here they are not returned). */
export async function pdfToDocx(book: Book, file: Blob, progress: Progress, password?: string, opts: { exact?: boolean; printed?: boolean; fonts?: 'embed' | 'folder' } = {}): Promise<Blob> {
  return (await pdfToDocxWithFonts(book, file, progress, password, opts)).blob;
}

/** PDF → Word, with the fonts beside the document: for `fonts: 'folder'` the document carries none and names the
 *  same families; `fonts` are the files to install (src/fontfolder.ts), none when the PDF has no font of its own to
 *  write. For 'embed' (the default) `fonts` is empty and the document is what pdfToDocx makes. */
export async function pdfToDocxWithFonts(book: Book, file: Blob, progress: Progress, password?: string, opts: { exact?: boolean; printed?: boolean; fonts?: 'embed' | 'folder' } = {}): Promise<{ blob: Blob; fonts: import('./fontfolder').FolderFont[] }> {
  // One at a time: what a conversion keeps while it runs (its mode, its lists, its pictures, its canvases) is this module's,
  // and a phone holds one book being read, not two.
  const before = lastJob; let over!: () => void; lastJob = new Promise<void>((r) => { over = r; });
  if (jobsOn++) progress('wait');
  await before;
  p2d.edit = !opts.exact; p2d.printed = !opts.exact && !!opts.printed;
  const sink: FontSink | undefined = opts.fonts === 'folder' ? { fonts: [] } : undefined;
  // Whatever the job opened or drew on is let go when it ends — done, failed or cancelled: pdf.js's documents
  // (and the worker each keeps), the canvases kept from page to page, the pictures met. (A document left open by a
  // job that failed half-way held its whole file and pdf.js's caches until the app was closed.)
  const docs = new Set<{ destroy(): unknown }>();
  try { const blob = await convertPdf(book, file, progress, password, (o) => { docs.add(o); return o; }, sink); return { blob, fonts: sink?.fonts ?? [] }; }
  finally {
    for (const o of docs) { try { await o.destroy(); } catch { /* gone */ } }
    for (const c of [graphicsCanvas, scanCanvas]) if (c) { c.width = 0; c.height = 0; }
    graphicsCanvas = null; scanCanvas = null;
    pngSeen.clear(); pendingPngs = []; writerLists.length = 0;
    jobsOn--; over();
  }
}
/** The conversion begun last (over, or not yet), and how many are begun and not over. */
let lastJob: Promise<void> = Promise.resolve(), jobsOn = 0;

/** Where a conversion for «Fonts: in a folder» puts the font files it wrote (none: the fonts go inside the document). */
type FontSink = { fonts: import('./fontfolder').FolderFont[] };
async function convertPdf(book: Book, file: Blob, progress: Progress, password: string | undefined, track: <T extends { destroy(): unknown }>(o: T) => T, sink?: FontSink): Promise<Blob> {
  const pdfjs = await loadPdfjs();
  const { yieldNow } = await import('./jobs');
  const RES = new URL('./pdfjs/', import.meta.url).href;
  // A protected file opens with the password given or remembered for it; one whose text pdf.js cannot read
  // (it comes out as control characters) is read from a copy decrypted here instead.
  const { openPdfjs, reopenDecrypted, looksGarbled } = await import('./pdfkeys');
  const jsOpts = { fontExtraProperties: true, useSystemFonts: false, cMapUrl: cmapsUrl(RES), cMapPacked: true, standardFontDataUrl: `${RES}standard_fonts/`, wasmUrl: `${RES}wasm/`, iccUrl: `${RES}iccs/` };
  let opened = track(await openPdfjs(pdfjs, new Uint8Array(await file.arrayBuffer()), jsOpts, { password }));
  if (opened.encrypted) {
    const p1 = await opened.doc.getPage(1); const tc = await p1.getTextContent();
    const text = (tc.items as { str?: string }[]).map((i) => i.str ?? '').join('');
    if (looksGarbled(text, text.length)) opened = track((await reopenDecrypted(pdfjs, opened, jsOpts)) ?? opened);
  }
  let doc = opened.doc;
  // (For a document to edit: the document's outline — its bookmarks — names its headings.)
  const outline = p2d.edit ? await readOutline(doc).catch(() => []) : [];
  const language = await doc.getMetadata().then((m) => (m.info as { Language?: string }).Language, () => undefined);
  const fonts = new Map<string, FontInfo>();
  pngSeen.clear();
  let store: UseStore = { seqs: new GlyphRuns(), seen: new Map() };
  let pages: PageModel[] = [];
  pendingPngs = [];
  // On a device with cores to spare, the pages are read in lanes (workers of their own, each with its copy of
  // the document) and only put together here.
  // (Not a protected file: the lanes read the file as it is, without its password — and a copy decrypted here,
  // the bytes pdf.js was given and kept, is not that file.)
  const nLanes = opened.encrypted || opened.bytes.byteLength > 0 ? 0 : laneCount(doc.numPages, file.size);
  let laned: PageModel[] | null = null;
  if (nLanes >= 1) {
    // (The copy opened here to count the pages is closed while the lanes read theirs — on a phone, the memory
    // of a whole document that only waits — and opened again only if the lanes could not do it.)
    const nPages = doc.numPages;
    await opened.destroy();
    laned = await readInLanes(file, nPages, nLanes, fonts, store, progress);
    if (!laned) { opened = track(await openPdfjs(pdfjs, new Uint8Array(await file.arrayBuffer()), jsOpts, { password })); doc = opened.doc; }
  }
  if (laned) pages = laned;
  else {
    fonts.clear();
    // On a device with cores to spare, a second copy of the document in a worker of its own reads the even pages
    // while the first reads the odd ones: pdf.js parses a page's drawing and its text in one thread, and that
    // thread, not this one, is what a long book waits on. (The fonts the second copy loads are the first's again
    // under other names; buildDocFonts makes one of each face.)
    // (Not where memory is short: the second copy is another document parsed in full.)
    const twice = doc.numPages >= 6 && !opened.encrypted && file.size < 60 * 1024 * 1024 && ((globalThis as { krTwoWorkers?: boolean }).krTwoWorkers ?? ((navigator.hardwareConcurrency ?? 2) >= 4 && (deviceGb() ?? 4) > 2));
    const opened2 = twice ? await openPdfjs(pdfjs, new Uint8Array(await file.arrayBuffer()), jsOpts, { password }).then(track).catch(() => null) : null;
    const doc2 = opened2 && opened2.doc.numPages === doc.numPages ? opened2.doc : null;
    if (opened2 && !doc2) void opened2.destroy();
    const docOf = (n: number) => (doc2 && n % 2 === 0 ? doc2 : doc);
    const task = { destroy: async () => { await opened.destroy(); if (doc2) await opened2!.destroy(); } };
    store = { seqs: new GlyphRuns(), seen: new Map(), ...(doc2 ? { same: new Map(), byFile: new Map() } : {}) };
    pages = [];
    pendingPngs = [];
    // The worker reads the next pages (their drawing and their text) while this one is laid out here — a couple
    // ahead, so that neither side waits for the other (each page's pictures let go once it is laid out).
    const AHEAD = Number((globalThis as { krAhead?: number }).krAhead ?? (doc2 ? 3 : 2));
    const ask = (n: number) => docOf(n).getPage(n).then((pg) => { void pg.getOperatorList(); prefetched.set(pg, pg.getTextContent()); return pg; });
    const asked = new Map<number, Promise<import('pdfjs-dist').PDFPageProxy>>();
    store.near = nearPages(doc.numPages, (n) => asked.get(n) ?? docOf(n).getPage(n));
    for (let p = 1; p <= doc.numPages; p++) {
      for (let k = p; k <= Math.min(doc.numPages, p + AHEAD); k++) if (!asked.has(k)) asked.set(k, ask(k));
      progress('pdfPage', Math.round((p / doc.numPages) * 80));
      const page = await asked.get(p)!; asked.delete(p);
      pages.push(await analysePage(pdfjs, page, fonts, true, store));
      if (p % 8 === 0) await yieldNow();
    }
    await task.destroy();
    await Promise.all(pendingPngs); pendingPngs = [];
  }
  progress('build', 85);
  memMark('read');
  const TT = (globalThis as { krTiming?: Record<string, number> }).krTiming; const tb = performance.now();

  // The PDF's embedded fonts, rebuilt as TrueType fonts Word can carry (subsets of one face merged, and the
  // several fonts a legacy Arabic book spreads its letter forms over made one), then runs renamed to them.
  // Fonts whose text Word stretches with kashidas (verses, tatweel-justified paragraphs, tatweels kept in the
  // text) keep their tatweel; the others lose it, or LibreOffice would stretch every justified line with it.
  // Page numbers and running heads, across the pages.
  sortFurniture(pages);
  // For a document to edit: a paragraph cut by a page break is one again, and a paragraph's lines are one text. («As printed»:
  // it is only marked as one, each page keeps its part, and each line its end.)
  let anew = true;
  // (Between the passes over the whole book, the screen gets its turn: each is tens of milliseconds on a long one.)
  const passes: ((p: PageModel[]) => void)[] = !p2d.edit ? [] : [settleSpaces, sameParas, dotted, (p) => pageSetup(p, fonts), (p) => { anew = notesAnew(p); }, ...(p2d.printed ? [wholeNotes, mergeAcrossPages] : [pinPics, wholeNotes, mergeAcrossPages, flowPages]),
    (p) => structure(p, outline, writerLists, fonts), settleJustify, p2d.printed ? breakLines : joinLines, contents, placeLinks, ...(p2d.printed ? [(p: PageModel[]) => settlePages(p, realNotes)] : [])];
  for (const pass of passes) { pass(pages); await yieldNow(); }
  // (Footnotes numbered on from page to page — a later page's first note not 1 — count on in Word too.)
  notesRestart = anew && !pages.some((pg) => { const own = pg.notes.filter((n) => !n.rest); return own.length > 0 && !own[0].id && realNotes(pg) && Math.min(...own.map((n) => n.num)) > 1; });
  if (p2d.printed) numbersSaid(pages);
  await yieldNow();
  const stretched = new Set<string>();
  for (const pg of pages) for (const b of [...pg.body, ...pg.notesRaw, ...pg.notes.flatMap((n) => n.paras), ...(pg.regions ?? []).flatMap((r) => r.cols.flat()), ...(pg.placed ?? []).flatMap((x) => x.blocks)]) {
    if (b.kind === 'verse') { for (const row of b.rows) for (const cell of row) for (const r of cell) stretched.add(r.font); }
    else if (b.kind === 'grid') { for (const row of b.rows) for (const cell of row) for (const r of cell) if (r.text.includes('\u0640')) stretched.add(r.font); }
    else for (const r of b.runs) if (b.kashida || r.text.includes('\u0640')) stretched.add(r.font);
  }
  await yieldNow();
  // (The fonts take a while on a long book — seconds here, more on a phone: the progress moves on with them.)
  const { alias, byKey } = await buildDocFonts(fonts, store, stretched, async (done) => { progress('build', 85 + Math.round(done * 4)); await yieldNow(); });
  memMark('docFonts');
  store.seqs = new GlyphRuns();
  memMark('runsFreed');
  await yieldNow();
  if (alias.size || byKey.size) for (const pg of pages) renameRuns(pg, alias, byKey);
  for (const d of writerLists) for (const l of d) if (l.font) l.font = alias.get(l.font) ?? l.font;
  mergeWordFonts(fonts, pages);
  await yieldNow();
  // In a font rebuilt from the PDF's own glyphs, the page's own tatweels give its lines exactly their width:
  // they stay, and Word adds none.
  const exact = new Set([...fonts.values()].filter((f) => f.rebuilt && f.raw).map((f) => f.family));
  for (const [a, b] of alias) if (exact.has(b)) exact.add(a);

  // The document's XML, written straight (src/docxwrite.ts): a paragraph, a run, a table each a string.
  const W_ = await import('./docxwrite');
  // (Counted, not kept: a list of every block of the book would hold every page until the end.)
  let nBlocks = 0, nRtl = 0;
  for (const p of pages) for (const b of [...p.body, ...(p.regions ?? []).flatMap((r) => r.cols.flat()), ...(p.placed ?? []).flatMap((x) => x.blocks)]) { nBlocks++; if (b.rtl) nRtl++; }
  const rtlDoc = nRtl > nBlocks / 2;
  const vertLeft = new Map<string, number>(); for (const p of pages) if (p.vert) { const k = `${p.w} ${p.h}`; vertLeft.set(k, Math.min(p.vert.left, vertLeft.get(k) ?? Infinity)); }
  const writer = new W_.DocxWriter({ creator: book.author?.trim() || 'KurokawaReader', title: book.title, rtl: rtlDoc, lang: langsOf(pages, language), defaultFont: rtlDoc ? { ascii: 'Times New Roman', cs: 'Traditional Arabic', hAnsi: 'Times New Roman', eastAsia: 'Times New Roman' } : 'Times New Roman' });
  // (A document to edit: its heading styles, and its lists in the order structure() numbered them.)
  if (p2d.edit) { writer.structure = true; writer.thinSections = true; for (const l of writerLists) writer.listOf(l); writerLists.length = 0; }

  const usedChars = new Map<string, Set<number>>();
  // Word knows no sizes between half points, pages have them: TeX's 10.909, a browser's 11.25. So a font the document carries is drawn by as much smaller, or
  // larger, than its letters are typed (its em is written so much larger, or smaller) as its most used size stands from the half point beside it: its words, and so
  // its lines, are as wide as the page's, and as tall.
  const grain = new Map<string, number>();
  if (p2d.edit) {
    const carried = new Set([...fonts.values()].filter((f) => f.raw && f.raw[0] !== 0x4f && (f.rebuilt || embeddable(f.raw))).map((f) => f.family)), used = new Map<string, Map<number, number>>();
    for (const pg of pages) for (const b of [...flowBlocks(pg), ...pg.notes.flatMap((n) => n.paras)]) for (const runs of runsIn(b)) for (const r of runs) { if (r.art || !carried.has(r.font)) continue; const m = used.get(r.font) ?? used.set(r.font, new Map()).get(r.font)!, v = realSize(r); m.set(v, (m.get(v) ?? 0) + r.text.trim().length); }
    for (const [f, m] of used) { const v = [...m].reduce((a, b) => (b[1] > a[1] ? b : a))[0], k = v / typedAs(v).size; if (Math.abs(k - 1) > 0.0015) grain.set(f, k); }
  }
  // The size a run is typed at, and what its letters then are of the page's.
  const typedSize = (font: string, v: number): number => Math.max(1, Math.round(v / (grain.get(font) ?? 1) * 2) / 2), drawnBy = (r: Run): number => { const v = realSize(r); return typedSize(r.font, v) * (grain.get(r.font) ?? 1) / v; };
  // How wide a run's space is, as large as the page's: the one of the font the document carries for it, else as the page's gaps tell.
  const blanks = new Map<string, number>();
  const blankOf = (r: Run): number => {
    const k = `${r.font}|${r.bold ? 1 : 0}${r.italic ? 1 : 0}`; let em = blanks.get(k);
    if (em === undefined) {
      const mine = [...fonts.values()].filter((f) => f.family === r.font), had = mine.filter((f) => f.raw && (f.rebuilt || embeddable(f.raw))), f = had.find((x) => !!x.bold === r.bold && !!x.italic === r.italic) ?? had[0];
      blanks.set(k, em = (f && blankAdvance(f.raw!)) ?? spaceEm(fonts.get(r.fk ?? '') ?? mine[0] ?? {} as FontInfo));
    }
    return em * realSize(r) * (r.cs ?? 100) / 100;
  };
  // The pairs of letters each face's text has nearer each other than they are of their own: Word is told to look for them, in the document's own fonts by the table
  // written into them, in the reader's by the font's. As most of the text has it is what the document says once.
  const kerns = new Map<string, Kerning>(), joins = new Map<string, boolean>(), faceKey = (f: { family?: string; font?: string; bold: boolean; italic: boolean }) => `${f.family ?? f.font}|${f.bold ? 1 : 0}${f.italic ? 1 : 0}`;
  if (p2d.edit && store.pairs) {
    const by = new Map<string, Seen[]>(); for (const [name, seen] of store.pairs) { const f = fonts.get(name); if (!f || f.wordFont) continue; const k = faceKey(f); by.get(k)?.push(seen) ?? by.set(k, [seen]); }
    for (const [k, l] of by) { const t = p2d.printed ? null : kerningOf(l), one = joinsOf(l); if (t?.size) kerns.set(k, t); if (one !== undefined) joins.set(k, one); }
    let on = 0, as1 = 0; for (const pg of pages) for (const b of [...flowBlocks(pg), ...pg.notes.flatMap((n) => n.paras)]) for (const runs of runsIn(b)) for (const r of runs) if (!r.art) { const k = faceKey(r); on += (kerns.has(k) ? 1 : -1) * r.text.length; as1 += (joins.get(k) ? 1 : -1) * r.text.length; }
    writer.kerned = on > 0; writer.joined = as1 > 0;
  }
  const pullIn = (r: Run): number => { const k = kerns.size && !r.art && kerns.get(faceKey(r)); return k ? pullOf(r.text, k) * realSize(r) * (r.cs ?? 100) / 100 : 0; };
  const propsOf = (r: Run): import('./docxwrite').RunProps => ({
    font: r.font, size: typedSize(r.font, realSize(r)) * 2,
    scale: r.cs && r.cs !== 100 ? r.cs : undefined,
    spacing: r.spacing ? Math.round(r.spacing * PT) : undefined,
    kern: kerns.has(faceKey(r)) === writer.kerned ? undefined : !writer.kerned,
    joins: (joins.get(faceKey(r)) ?? writer.joined) === writer.joined ? undefined : !writer.joined,
    bold: r.bold, italic: r.italic,
    color: r.color && r.color !== '000000' ? r.color : undefined,
    rtl: r.rtl || undefined,
    // Raised by exactly what the page raises it, at its own size (Word's superscript would shrink it again).
    ...(r.low ? { position: -Math.round(r.low * 2) } : {}),
    ...(r.sup ? (r.raise ? { position: Math.round(r.raise * 2) } : { superScript: true }) : {}),
    ...(r.u ? { underline: r.u } : {}), ...(r.strike ? { strike: true } : {}), ...(r.shd ? { shading: r.shd } : {}),
  });
  /** The letters a font sets here: a font that sets none is not carried in the file. */
  const sets = (r: Run) => {
    const key = `${r.font}|${r.bold && r.italic ? 'BoldItalic' : r.bold ? 'Bold' : r.italic ? 'Italic' : 'Regular'}`;
    let set = usedChars.get(key); if (!set) usedChars.set(key, set = new Set());
    for (const ch of r.text) set.add(ch.codePointAt(0)!);
  };
  /** A picture that hangs from the line it is told in, at its place across the page. */
  const hung = (part: InstanceType<typeof W_.Part>, { pic, dy }: NonNullable<Para['drawn']>[number]): string => W_.anchoredImage(part, pic.png, pic.kind ?? 'png', Math.max(1, Math.round(pic.w * 96 / 72)), Math.max(1, Math.round(pic.h * 96 / 72)), Math.round(pic.x * EMU), Math.round(dy * EMU), 1, true, pic.alt)
    + (pic.words ?? []).map((bx, i) => boxed(part, bx, dy + bx.y, 100 + i, part.doc.nextDrawing++, true)).join('');
  // Words at a place of their own, over a drawing or turned: a text box — on the page, or `inLine` so far under the line it stands in.
  const boxed = (part: InstanceType<typeof W_.Part>, bx: TextBox, y: number, z: number, id: number, inLine = false): string => { const rtl = !bx.rot && bx.runs.some((r) => r.rtl && r.text.trim());
    return W_.anchoredTextBox(Math.max(1, bx.w * 96 / 72), Math.max(1, bx.h * 96 / 72), bx.x * EMU, y * EMU, bx.rot, W_.paragraph({ bidi: rtl, align: rtl ? 'end' : 'left', widowControl: false, indent: { left: 0, right: 0 }, spacing: { before: 0, after: 0, line: Math.round(bx.line * PT), lineRule: 'exact' } }, bx.runs.map((r) => runFor(r, null, part)).join('')), z, id, inLine); };
  const runFor = (r: Run, footnotes: Map<number, number> | null, part: InstanceType<typeof W_.Part>): string => {
    if (r.page) return r.page.pics.map((p, i) => W_.anchoredImage(part, p.png, p.kind ?? 'png', Math.max(1, Math.round(p.w * 96 / 72)), Math.max(1, Math.round(p.h * 96 / 72)), Math.round(p.x * EMU), Math.round(p.y * EMU), 1 + i, false, p.alt)).join('') + r.page.boxes.map((bx, i) => boxed(part, bx, bx.y, 100 + r.page!.pics.length + i, part.doc.nextDrawing++)).join('');
    if (r.art) {
      const pic = r.art.pic;
      if (!pic) { if ((globalThis as { krDebugP2D?: boolean }).krDebugP2D) console.warn('P2D art-nopic', r.art.font, r.art.l.toFixed(1), r.art.y.toFixed(1)); return ''; }
      if (r.hangs !== undefined) return hung(part, { pic, dy: r.hangs });
      return (r.br || r.tab !== undefined ? W_.textRun('', propsOf(r), { br: !!r.br, tab: r.tab !== undefined }) : '') + W_.inlineImage(part, pic.png, pic.kind ?? 'png', Math.max(1, Math.round(pic.w * 96 / 72)), Math.max(1, Math.round(pic.h * 96 / 72)), pic.alt);
    }
    if (r.note !== undefined && footnotes?.has(r.note) && (!r.br || p2d.printed)) {
      if (r.br) return W_.textRun('', propsOf(r), { br: true }) + runFor({ ...r, br: undefined }, footnotes, part);
      if (r.rest) return W_.footnoteRef(footnotes.get(r.note)!, propsOf(r), W_.NO_MARK);
      // (The number in the page's brackets, raised and coloured as the page has it: «(١)».)
      // (And the spaces about it: the word after it is a word of its own.)
      const b = /^(\s*[(（[]).*([)）\]]\s*)$/u.exec(r.text); const id = footnotes.get(r.note)!;
      if (b && !r.sign) sets(r);
      if (b && !r.sign) return W_.textRun(b[1], propsOf(r)) + W_.footnoteRef(id, { ...propsOf(r), ...digitsOf(r.text) }) + W_.textRun(b[2], propsOf(r));
      if (r.sign) sets(r);
      const sp = (at: RegExp) => (at.test(r.text) ? W_.textRun(' ', propsOf({ ...r, sup: false, raise: undefined })) : '');
      return sp(/^\s/) + (r.sign ? W_.footnoteRef(id, propsOf(r), r.text.trim()) : W_.footnoteRef(id, { superScript: true, ...digitsOf(r.text) })) + sp(/\s$/);
    }
    sets(r);
    return W_.textRun(r.text, propsOf(r), { br: !!r.br, tab: r.tab !== undefined });
  };
  // A running head's or page number's runs: the page number a PAGE field (its digits, as the page has them, its
  // last result), the marks and words round it plain text.
  const furnitureRuns = (f: Furniture, part: InstanceType<typeof W_.Part>): string => {
    if (!f.num) return f.runs.map((r) => runFor(r, null, part)).join('');
    const { from, to } = f.num;
    let at = 0, out = '', result = '', look: Run | null = null;
    const digits = digitsOf(f.runs.map((r) => r.text).join('').slice(from, to));
    const close = () => { if (result) out += W_.field('PAGE', result, { ...propsOf(look!), ...digits }); result = ''; };
    for (const r of f.runs) {
      const a = at; at += r.text.length;
      const i = Math.max(0, Math.min(r.text.length, from - a)), j = Math.max(0, Math.min(r.text.length, to - a));
      if (i >= j || r.art) { if (a >= to) close(); out += runFor(r, null, part); continue; }
      // (A line break or tab before the number stays outside the field.)
      if (i > 0 || r.br || r.tab !== undefined) out += runFor({ ...r, text: r.text.slice(0, i) }, null, part);
      look ??= r;
      result += runFor({ ...r, text: r.text.slice(i, j), br: false, tab: undefined }, null, part);
      if (j < r.text.length) { close(); out += runFor({ ...r, text: r.text.slice(j), br: false, tab: undefined }, null, part); }
    }
    close();
    return out;
  };
  const alignOf = (a: Para['align']): import('./docxwrite').Align => (a === 'center' ? 'center' : a === 'both' ? 'both' : a === 'end' ? 'end' : 'start');
  // (A paragraph's mark is set as its last words are. Word draws it, a space after them in a font and size of its own, but in
  // the pages it made that never moved a line; and Word counts what is told here in the last line's height. A raised number
  // after them is not their type: who writes on there would write as small.)
  const markRun = (b: { runs?: Run[]; rtl: boolean; size: number }): import('./docxwrite').RunProps => {
    const said = b.runs?.filter((x) => x.text.trim()), r = said?.filter((x) => !x.sup && !x.raise && x.note === undefined).pop() ?? said?.pop(); const half = r ? typedSize(r.font, realSize(r)) * 2 : Math.max(2, Math.round(b.size * 2));
    return r ? { font: r.font, size: half, rtl: b.rtl || undefined } : { size: half, rtl: b.rtl || undefined };
  };
  // A stretched paragraph set in a rebuilt font keeps the page's tatweels and is justified by its spaces.
  const ownStretch = (b: Para): Para => (b.kashida && b.runs.every((r) => !r.text.trim() || exact.has(r.font)) ? { ...b, kashida: false, runs: b.runs.map((r) => (r.kText ? { ...r, text: r.kText } : r)) } : b);
  // The page's margins leave a little room beyond the text's edges (see analysePage): a paragraph takes it back
  // on the side it is aligned to, so its text stands where the page has it, and keeps it on the other side as
  // the room a slightly wider rendering may need.
  let slackNow: [number, number] = [0, 0];
  // (A measured indent's last hair: half a point is where a margin missed by that, not one a writer sets; one beside another far more used is that one.
  // Settled here, before a paragraph's lines are reckoned: how much room they have hangs on it.)
  const inds = new Map<number, number>(), ind = (v: number): number => (Math.abs(v) <= 13 ? 0 : inds.get(v) ?? v);
  const indentOf = (b: Para): { start: number; end: number; firstLine?: number; hanging?: number } => {
    const [sl, sr] = slackNow; const start = b.rtl ? sr : sl, end = b.rtl ? sl : sr;
    const addStart = b.align === 'start' || b.align === 'both' || b.align === 'center' ? start : 0;
    // (For a document to edit a stretched line too ends where the page's does: a wider one would take the next line's first word.)
    // (But for a third of a point: a line must have all its words' room, their widths rounded as they may be.)
    const addEnd = b.align === 'end' || b.align === 'center' ? end : p2d.edit && b.align === 'both' ? (p2d.printed ? end : Math.max(0, end - 0.3)) : 0;
    return { start: ind(Math.round((b.indStart + addStart) * PT)), end: ind(Math.round((b.indEnd + addEnd) * PT)), ...(b.firstLine >= 0 ? { firstLine: ind(Math.round(b.firstLine * PT)) } : { hanging: -ind(Math.round(b.firstLine * PT)) }) };
  };
  if (p2d.edit) {
    const seen = new Map<number, number>();
    for (const pg of pages) { slackNow = pg.m.slack ?? [0, 0]; for (const b of [...flowBlocks(pg), ...pg.notes.flatMap((n) => n.paras)]) if (b.kind === 'p') { const i = indentOf(b); for (const v of [i.start, i.end, i.firstLine ?? -(i.hanging ?? 0)]) if (v) seen.set(v, (seen.get(v) ?? 0) + 1); } }
    slackNow = [0, 0]; for (const [v, n] of [...seen].sort((a, b) => b[1] - a[1])) if (!inds.has(v)) { inds.set(v, v); for (const [w, k] of seen) if (!inds.has(w) && Math.abs(w - v) <= 8 && k <= n) inds.set(w, v); }
  }
  // (For a document to edit: a paragraph's lines at the page's pitch, as a multiple of the "single" line of the font its
  // text is set in — the font the file carries, known once the fonts are built, so the body's and the footnotes' paragraphs
  // hold a token filled in then: see lineFix.)
  const lineFix: { pitch: number; size: number; font: string; most: number; others?: [string, number][]; fixed?: boolean }[] = [];
  // (As its writer set it — single, 1.08, 1.15, 1.5 — where the page's step is that but for a measure's rounding.)
  const usual = (v: number) => [240, 259, 276, 288, 300, 312, 324, 336, 360, 480].find((u) => Math.abs(v - u) <= 1.2) ?? Math.round(v);
  const domFont = (runs: Run[]) => { const w = new Map<string, number>(); for (const r of runs) if (!r.art && r.text.trim()) w.set(r.font, (w.get(r.font) ?? 0) + r.text.length); return [...w].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''; };
  const autoLine = (pitch: number, size: number, runs: Run[], part: InstanceType<typeof W_.Part>, most = 720): { line: number | string; lineRule: 'auto' | 'exact' } => {
    const fixed = eastern(runs);
    if (part !== writer.body && part !== writer.notesPart) return fixed ? { line: Math.round(pitch * PT), lineRule: 'exact' } : { line: Math.max(200, Math.min(most, usual(240 * pitch / (size * (NAMED_LINE[domFont(runs)] ?? 1.17))))), lineRule: 'auto' };
    // (Word and LibreOffice set a line as tall as its tallest font: a formula's sign in a math font of tall metrics
    // beside the text's makes the line that much taller — so each other font of the line is known too.)
    const dom = domFont(runs); const others = new Map<string, number>();
    for (const r of runs) if (!r.art && r.text.trim() && r.font !== dom) others.set(r.font, Math.max(others.get(r.font) ?? 0, typedSize(r.font, realSize(r))));
    lineFix.push({ pitch, size: typedSize(dom, size), font: dom, most, others: others.size ? [...others] : undefined, fixed }); return { line: `\u00a7${lineFix.length - 1}\u00a7`, lineRule: 'auto' };
  };
  // (No line alone at a page's end: as most of the paragraphs that show it have it, one or two of them being few to go by.)
  const widows = pages.flatMap((pg) => [...flowBlocks(pg), ...pg.notes.flatMap((n) => n.paras)]).reduce((n, b) => n + (b.kind !== 'p' || b.widow === undefined ? 0 : b.widow ? 1 : -1), 0) > 2;
  // («As printed»: the width between the margins, or a column's, and the fonts the document holds — or any system does —: a line's room.)
  let columnNow = 0;
  const held = new Set([...[...fonts.values()].filter((f) => f.raw && (f.rebuilt || embeddable(f.raw))).map((f) => f.family), 'Times New Roman', 'Arial', 'Courier New']);
  const carried = (r: Run) => held.has(r.font);
  const paraFor = (b0: Para, footnotes: Map<number, number> | null, part: InstanceType<typeof W_.Part>, extra: { before?: number; colBreak?: boolean; frame?: import('./docxwrite').Frame; /** Its first words stand after a number and a tab. */ marked?: boolean; /** After a sign set so far in from the side, and a tab. */ hang?: number } = {}): string => {
    const b1 = p2d.printed ? b0 : ownStretch(b0), told = p2d.printed && !extra.frame;
    const at0 = indentOf(b1), text0 = at0.start + (at0.firstLine ?? -(at0.hanging ?? 0)), from0 = extra.hang === undefined ? undefined : Math.min(text0, Math.round(extra.hang * PT)), at = from0 === undefined ? at0 : { start: at0.start, end: at0.end, ...(from0 < at0.start ? { hanging: at0.start - from0 } : { firstLine: from0 - at0.start }) };
    const own = told && b1.ends, lead = from0 !== undefined ? text0 : own && b1.tabs?.length ? Math.round(b1.tabs[0].pos + (b1.rtl ? slackNow[1] : slackNow[0]) - 3) * PT : at.start, marked = !!b1.list || !!extra.marked || from0 !== undefined;
    const roomOf = (i: number) => columnNow - ((i ? at.start : marked ? lead : at.start + (at.firstLine ?? -(at.hanging ?? 0))) + at.end) / PT;
    // (Its lines end where the page's do: by its own end, where the page does not show it — ragged lines —, else by some of a line's words.)
    const set = !p2d.edit || extra.frame || told ? null : setLines(plainRuns(b1.runs), roomOf, b1.align === 'both' ? [-0.5, 0.5] : b1.align === 'center' ? [0, 0] : [-12, columnNow * 0.4], marked, b1.align === 'both' && writer.compat > 14, blankOf, drawnBy, pullIn);
    if (set?.end) { if (b1.align === 'end') at.start += Math.round(set.end * PT); else at.end += Math.round(set.end * PT); }
    const b = !p2d.edit || extra.frame ? b1 : { ...b1, runs: told ? fitLines(plainRuns(b1.runs), b1.ends, roomOf, b1.align === 'both' ? 'lines' : 'none', carried, marked) : deepen(joinAlike(set!.runs)) };
    // (What Word stretches or lets break as it likes has its lines told; one that is only a picture is as tall as the picture.)
    const exactly = told && b.runs.some((r) => r.text.trim());
    return W_.paragraph({
      style: b.toc && setUp ? `TOC${b.toc.level}` : b.heading === undefined ? undefined : b.heading === 0 ? 'Title' : `Heading${b.heading}`,
      outline: b.heading ? b.heading - 1 : undefined,
      num: b.list ? { id: b.list.id, lvl: b.list.lvl } : undefined,
      bidi: b.rtl, mark: markRun(b), widowControl: !p2d.printed && (b.widow ?? widows), together: b.together,
      // (Justified by its spaces even where the page used tatweels: a line ending in a line break is stretched by
      // Word and LibreOffice alike only that way.)
      align: b.justify ? `${b.justify}Kashida` : alignOf(b.align),
      indent: b.list && b.listInd && b.align !== 'center' && b.align !== 'end' && !set?.end ? undefined : at,
      // (For a document to edit, the lines' pitch as a multiple of the type's own line — Word's automatic spacing,
      // which grows with a bigger letter or a picture in the line instead of cutting it off. A paragraph holding
      // only a picture is single-spaced: under a multiple below one LibreOffice lifts the picture by the
      // paragraph's space before, onto the table above it, and leaves a hole under it.)
      spacing: p2d.edit && !extra.frame && !exactly && b.runs.length ? { before: Math.round((extra.before ?? b.before) * PT), after: 0, ...(b.runs.every((r) => r.art || !r.text.trim()) ? { line: 240, lineRule: 'auto' as const } : b.lines && setUp ? (b.fixed ? { line: Math.round(b.lines * b.fixed * PT), lineRule: 'exact' as const } : { line: Math.round(240 * b.lines), lineRule: 'auto' as const }) : autoLine(b.pitch, b.size, b.runs, part)) } : { before: Math.round((extra.before ?? b.before) * PT), after: 0, line: Math.round(b.pitch * PT), lineRule: 'exact' },
      // (Stops are measured from the text's edge less 3 pt; the margin stands further out by the page's slack — see
      // indentOf: a stop is set from the margin, as Word measures it.)
      tabs: from0 !== undefined ? [{ type: 'left', pos: text0 }] : b.tabs?.map((t) => (t.dots ? { type: t.type, pos: Math.round(t.pos * PT), dots: true } : { type: t.type, pos: Math.round((t.pos + (extra.frame ? 0 : (b.rtl ? slackNow[1] : slackNow[0]) - 3)) * PT) })),
      frame: extra.frame, borders: b.bdr,
    }, (b.from ? W_.bookmark(b.from, 'start') : '') + (b.toc?.field ? W_.fieldStart(b.toc.field) : '') + (extra.colBreak ? W_.columnBreak() : '') + (b.drawn ?? []).map((d) => hung(part, d)).join('') + wordsFor(b.runs, footnotes, part) + (b.toc?.end ? W_.fieldEnd : '') + (b.upTo ? W_.bookmark(b.upTo, 'end') : ''));
  };
  // (LibreOffice puts a table of a note into a line set as the paragraph before it, and cuts it to that line's height where one is
  // told: a line of its own goes before it, as tall as type of one point, set in as the table is.)
  const overTable = (rtl: boolean, indent: number, part: InstanceType<typeof W_.Part>) => (p2d.printed && part === writer.notesPart ? W_.paragraph({ bidi: rtl, indent: { start: indent }, spacing: { before: 0, after: 0, line: 240, lineRule: 'auto' }, mark: { size: 2 } }, '') : '');
  // (Word 2010 and before stands a table's text, not its edge, where its indent says: the room its first cell has beside it.)
  const old = (room: number): number | undefined => (writer.compat < 15 ? room : undefined);
  const none: import('./docxwrite').Border = { style: 'none', size: 0, color: 'FFFFFF' };
  // Runs under one link together in a w:hyperlink: out of the document by its relationship, inside it by a bookmark.
  // (Not round a note's number: that Word links to its note itself.)
  function linked(runs: Run[], one: (r: Run) => string, part: InstanceType<typeof W_.Part>, footnotes: Map<number, number> | null): string {
    const linkOf = (r: Run) => (footnotes?.has(r.note ?? NaN) ? undefined : r.link);
    let out = ''; let i = 0;
    while (i < runs.length) {
      const l = linkOf(runs[i]); if (!l) { out += one(runs[i++]); continue; }
      let j = i; let inner = ''; while (j < runs.length && linkOf(runs[j]) === l) inner += one(runs[j++]);
      out += l.startsWith('#') ? `<w:hyperlink w:anchor="${W_.esc(l.slice(1))}" w:history="1">${inner}</w:hyperlink>` : `<w:hyperlink r:id="${writer.link(part, l)}" w:history="1">${inner}</w:hyperlink>`;
      i = j;
    }
    return out;
  }
  /** Runs as Word's, their links live and a page's bookmark before the one it begins with. */
  const wordsFor = (runs: Run[], footnotes: Map<number, number> | null, part: InstanceType<typeof W_.Part>): string => linked(runs, (r) => (r.mark ? W_.bookmark(r.mark, 'start') + W_.bookmark(r.mark, 'end') : '') + runFor(r, footnotes, part), part, footnotes);
  const verseFor = (v0: Verse, footnotes: Map<number, number> | null, part: InstanceType<typeof W_.Part>): string => {
    // (A table of the file's own: its halves as they were typed, the spaces between their words their own size.)
    // (Of one whose halves the page does not show both — a line's rest, come over from the page before — two of half the measure.)
    const whole = !v0.edges || v0.edges.every(Number.isFinite), v1 = whole ? v0 : { ...v0, edges: undefined, width: v0.wide ?? v0.width, indStart: 0 };
    const v = p2d.edit && (v1.tag || p2d.printed) ? { ...v1, rows: v1.rows.map((r) => r.map(plainRuns)) } : v1;
    const cols = v.rows[0].length;
    const midW = cols === 3 ? Math.round(Math.max(v.midW, v.size * 2.5) * PT) : 0;
    // The gap between the halves becomes cell padding (half on each side of each cell), so the table grows by it.
    const pad = cols === 2 ? Math.round((v.gap / 2) * PT) : 0;
    const colW = Math.round(((v.width * PT) - midW) / 2) + pad;
    // A verse numbered at its start ("٥٢ ــــ نَكِرَةٌ…"): its first half is wider by the number, the second
    // narrower; each column as wide as its widest half, or the first half, in a column of half the line, broke
    // in two.
    const lead = cols === 2 && v.lead && v.exts?.length ? [0, 1].map((i) => Math.max(...v.exts!.map((e) => e[i]))) : null;
    // (Read from the file's own table: its columns, each half a point more than its text — a word processor's measure
    // of it is a hair off the page's, and a half that breaks in two is no half — and what stands between them all the rest.)
    const e = v.edges && v.edges[1] - v.edges[2] > 4 ? v.edges : null;
    const own = e ? [e[0] - e[1] + 1, e[1] - e[2] - 2, e[2] - e[3] + 1].map((w) => Math.round(w * PT)) : null;
    const widths = own ? (cols === 3 ? own : [own[0] + Math.round(own[1] / 2), own[2] + Math.round(own[1] / 2)]) : cols === 3 ? [colW, midW, colW] : lead ? lead.map((w) => Math.round(w * PT) + 2 * pad) : [colW, colW];
    const indent = Math.round((v.indStart + (v.rtl ? slackNow[1] : slackNow[0])) * PT) - (own ? 0 : pad);
    // («As printed»: each line of a half made sure of the room its cell has.)
    const roomIn = (c: number) => (own ? (cols === 2 ? own[c * 2] : own[c]) : widths[c] - 2 * pad) / PT;
    const said = (runs: Run[], i: number, c: number) => (p2d.printed ? fitLines(runs, v.own?.[i]?.[c]?.map((w) => ({ base: 0, l: 0, r: w, own: w })), () => roomIn(c), 'all', carried) : runs);
    return overTable(v.rtl, indent, part) + W_.table({ old: old(own ? 0 : pad), rtl: v.rtl, width: widths.reduce((a, b) => a + b, 0), columns: widths, indent: indent || undefined, borders: none },
      v.rows.map((row, i) => W_.tableRow({}, row.map((runs, c) => W_.tableCell({ width: widths[c], margins: own ? { top: 0, bottom: 0, left: cols === 2 && c === 0 ? Math.round(own[1] / 2) : 0, right: cols === 2 && c === 1 ? Math.round(own[1] / 2) : 0 } : { top: 0, bottom: 0, left: pad, right: pad } },
        W_.paragraph({
          // (An empty cell is a line of its row's type: no taller than the text beside it.)
          bidi: v.rtl, ...(v.gaps ? { mark: markRun({ runs: runs.some((r) => r.text.trim()) ? runs : row.flat(), rtl: v.rtl, size: v.size }) } : {}),
          // Each half-line fills its cell the way the book stretches it (Word adds the kashidas).
          // (In a rebuilt font the half-line keeps the page's own tatweels, which give it its width.)
          align: cols === 3 && c === 1 ? 'center' : 'distribute',
          widowControl: false,
          spacing: p2d.printed ? { before: Math.round((i === 0 ? v.before : v.gaps?.[i] ?? 0) * PT), after: 0, line: Math.round(v.pitch * PT), lineRule: 'exact' } : v.gaps ? { before: Math.round((i === 0 ? v.before : v.gaps[i]) * PT), after: 0, ...(v.lines ? { line: Math.round(240 * v.lines), lineRule: 'auto' as const } : autoLine(v.pitch, v.size, runs, part)) } : { before: i === 0 ? Math.round(v.before * PT) : 0, after: 0, line: Math.round(v.pitch * PT), lineRule: 'exact' },
        }, wordsFor(said(runs, i, c).map((r) => (exact.has(r.font) && !p2d.edit ? r : { ...r, text: dropStretch(r.text) })), footnotes, part)))).join(''))).join(''));
  };
  // A ruled table: its columns and rows as the page draws them, each cell's lines as the page breaks them.
  const gridFor = (g: Grid, footnotes: Map<number, number> | null, part: InstanceType<typeof W_.Part>, float?: { x: number; y: number }): string => {
    const pad = g.pad; // points of room inside each cell
    const order = <T,>(a: T[]) => (g.rtl ? [...a].reverse() : a);
    const sz = Math.max(2, Math.min(24, Math.round(g.spec.rule * 8)));
    const line: import('./docxwrite').Border = { style: 'single', size: sz, color: '000000' };
    const colTw = g.colW.map((w) => Math.round(w * PT));
    const colsIn = (c0: number, span: number) => colTw.slice(c0, c0 + span).reduce((a, b) => a + b, 0);
    // («As printed»: a cell's lines no taller together than its row, which would grow with them.)
    // Its first line where the page has it, one that stands alone no taller than the room over it.
    const cellSpace = (i: number, meta: Grid['cells'][number][number], n?: number) => {
      const high = g.rowH[i] - g.spec.rule, line = p2d.printed && n !== undefined && !meta.vmerge ? Math.min(meta.pitch, Math.max(1, high / Math.max(1, n))) : meta.pitch;
      if (!p2d.printed || meta.base === undefined) return { before: 0, after: 0, line: Math.round(line * PT), lineRule: 'exact' as const };
      const at = g.spec.ys[i] - g.spec.rule / 2 - meta.base, own = n === 1 ? Math.min(line, at / BASE) : line, over = Math.max(0, at - BASE * own);
      return { before: Math.round(Math.max(0, meta.vmerge ? over : Math.min(over, high - (n ?? 1) * own)) * PT), after: 0, line: Math.max(20, Math.round(own * PT)), lineRule: 'exact' as const };
    };
    // (The room over and under the words, the least a row of several lines leaves: the cells' own margins, so that a row that a page's
    // end cuts, or one that grows, keeps it.)
    const rooms = p2d.edit && !g.own ? g.rowH.flatMap((h, i) => { const hs = g.spec.rows[i].flatMap((c, k) => (c.lines.length > 1 && !g.cells[i][k].vmerge ? [c.lines.length * g.cells[i][k].pitch] : [])); return h && hs.length ? [(h - g.spec.rule - Math.max(...hs)) / 2] : []; }) : [];
    const room = rooms.length ? Math.round(Math.max(0, Math.min(6, ...rooms) - 0.4) * PT) : 0, long = Math.max(1, ...g.spec.rows.flat().map((c) => c.lines.length));
    // (A hair less under them than the page has: lines put up to a twentieth of a point each would make the row grow.)
    const [over, under] = g.room && !g.own ? [Math.round(g.room[0] * PT), Math.round(Math.max(0, g.room[1] - 0.1 - 0.05 * Math.min(10, long)) * PT)] : [room, room];
    // (A line as tall as it would be in any paragraph, but no taller than its row, which would grow.)
    const roomIn = (i: number) => (g.rowH[i] ? g.rowH[i] - g.spec.rule - (over + under) / PT - 0.3 : 72);
    return overTable(g.rtl, Math.round((g.indStart + (g.rtl ? slackNow[1] : slackNow[0])) * PT), part) + W_.table({ old: old(Math.round(pad * PT)), rtl: g.rtl, width: colTw.reduce((a, b) => a + b, 0), columns: order(colTw), indent: float ? undefined : Math.round((g.indStart + (g.rtl ? slackNow[1] : slackNow[0])) * PT), borders: line, float },
      g.rows.map((row, i) => W_.tableRow({ whole: g.whole, height: g.rowH[i] ? { value: Math.round(g.rowH[i] * PT), rule: 'atLeast' } : undefined, header: g.heads === undefined ? i === 0 && g.header : i < g.heads },
        order(row.map((runs, k) => ({ runs: p2d.printed && g.own ? fitLines(plainRuns(runs), g.own[i][k].map((w) => ({ base: 0, l: 0, r: w, own: w })), () => colsIn(g.spec.rows[i][k].c0, g.spec.rows[i][k].span) / PT - 2 * pad, g.cells[i][k].align === 'both' ? 'lines' : 'none', carried) : runs, meta: g.cells[i][k], spec: g.spec.rows[i][k], n: g.own?.[i][k].length }))).map(({ runs, meta, spec, n }) => W_.tableCell({
          width: colsIn(spec.c0, spec.span), span: meta.span > 1 ? meta.span : undefined, vMerge: meta.vmerge, vAlign: meta.at ?? (meta.vcenter && meta.base === undefined ? 'center' : 'top'), fill: spec.fill,
          // (An open table: only the rules the page draws across, each at its row's edge.)
          borders: g.spec.rules ? { top: g.spec.rules[i] ? line : none, bottom: g.spec.rules[i + 1] ? line : none, left: none, right: none } : undefined,
          margins: { top: over, bottom: under, left: Math.round((meta.sides?.[0] ?? pad) * PT), right: Math.round((meta.sides?.[1] ?? pad) * PT) },
        }, W_.paragraph({ bidi: g.rtl, widowControl: false, align: alignOf(meta.align), spacing: p2d.edit && !g.own && runs.some((r) => r.text.trim()) ? { before: Math.round((meta.drop ?? 0) * PT), after: 0, ...autoLine(meta.pitch || roomIn(i), median(runs.filter((r) => r.text.trim()).map((r) => r.size)), runs, part, meta.pitch ? undefined : 240) } : cellSpace(i, meta, n) }, wordsFor(p2d.edit && !g.own ? plainRuns(runs) : runs, footnotes, part)))).join(''))).join(''));
  };
  const hairline = (before: number, children = '', high = 1): string => W_.paragraph({ spacing: { before: Math.round(before), after: 0, line: Math.round(high * PT), lineRule: 'exact' } }, children || W_.textRun('', { size: 2 }));
  // (A table has no space above of its own: an empty line of that height goes before it.)
  // (As space before a hairline paragraph, so it goes where a paragraph's space before would — none at the top
  // of a column.)
  const gridBlock = (g: Grid, footnotes: Map<number, number> | null, part: InstanceType<typeof W_.Part>): string => (g.before > 1 ? hairline((g.before - 1) * PT) : '') + gridFor(g, footnotes, part);
  // (Two tables that touch are one to Word and to LibreOffice, each with the other's columns: a hairline keeps them apart.)
  const blocksFor = (bs: Block[], footnotes: Map<number, number> | null, part: InstanceType<typeof W_.Part>): string => bs.map((b) => (b.kind === 'p' ? paraFor(b, footnotes, part) : b.kind === 'grid' ? gridBlock(b, footnotes, part) : verseFor(b, footnotes, part))).reduce((a, x) => a + (a.endsWith('</w:tbl>') && x.startsWith('<w:tbl>') ? hairline(0) : '') + x, '');
  const emptyPara = p2d.printed ? hairline(0) : '<w:p/>';
  // (A sign the page sets beside the notes: a line `high` points tall, its letters raised or lowered to where the page has them.)
  const signAt = (runs: Run[], up: number, inset: number, side: 'start' | 'end', high: number) => W_.paragraph({ bidi: rtlDoc, align: side, indent: Math.abs(inset) > 1 ? { [side]: Math.round(inset * PT) } : undefined, spacing: { before: 0, after: 0, line: Math.round(high * PT), lineRule: 'exact' } }, runs.map((r) => runFor({ ...r, low: 0.2 * high - up }, null, writer.notesPart)).join(''));

  const sectionsOf = (pg: PageModel): import('./docxwrite').Section[] => {
    slackNow = pg.m.slack ?? [0, 0]; columnNow = pg.w - pg.m.left - pg.m.right;
    const body = writer.body;
    const map = new Map<number, number>();
    // (Real Word footnotes are off — REAL_FOOTNOTES — so the note area stays in the page's flow, numbers and all,
    // right where the page has it.)
    let flowNotes = pg.notesRaw;
    // (A document to edit: the page's notes, when each answers a number in its text, are Word footnotes — out of
    // the flow, each its number Word's own.)
    if (realNotes(pg)) {
      // («As printed», the signs of a note that goes on, or came over, are the page's own notes': the one before the first line it stands
      // beside, the other, which stands beside the last, on a line under it: nothing of a line that is stretched hangs beyond its end.)
      const told = p2d.printed ? pg.noteSep : undefined, beside = told && besideRest(pg), signLine = (runs: Run[], inset: number, side: 'start' | 'end') => signAt(runs, 0.2 * signHigh(runs), inset, side, signHigh(runs));
      const over = told?.cont && told.contBy && pg.notes[0].rest && !beside ? signLine(told.cont, told.contBy[1], 'start') : '', under = told?.notice && told.noticeBy ? signLine(told.notice, told.noticeBy[1], 'end') : '';
      for (const n of pg.notes) {
        const xml = n.paras.map((b, i) => {
          // (The notes of a page set as the document is keep their setting: the text hung beside its number, the space between paragraphs, lists.)
          const own = b.kind === 'p' && (!!b.tag || !!pg.setup);
          // (The space after its number is written with the number, below.)
          const runs = b.kind === 'p' && !i ? b.runs.map((r, j) => (j || r.art ? r : { ...r, text: r.text.replace(/^\s+/, ''), kText: r.kText?.replace(/^\s+/, '') })).filter((r, j) => j || r.art || r.text || r.br || r.tab !== undefined) : undefined;
          const hung = own && b.kind === 'p' && b.firstLine < -2;
          const x = b.kind !== 'p' ? blocksFor([b], null, writer.notesPart) : p2d.printed ? paraFor({ ...b, runs: runs ?? b.runs, heading: undefined }, null, writer.notesPart, { marked: !i && !n.rest && hung, hang: !i && n === pg.notes[0] ? beside?.by : undefined })
            : paraFor(own ? { ...b, runs: runs ?? b.runs, before: i ? b.before : 0, heading: undefined } : { ...b, runs: runs ?? b.runs, before: 0, indStart: 0, firstLine: 0, heading: undefined, list: undefined }, null, writer.notesPart, { marked: !i && !n.rest && hung });
          const first = /^(<w:p>(?:<w:pPr>[\s\S]*?<\/w:pPr>)?)/;
          if (!i && beside && n === pg.notes[0]) return x.replace(first, (m) => m + told!.cont!.map((r) => runFor({ ...r, low: beside.low }, null, writer.notesPart)).join('') + W_.tabRun());
          if (i !== 0 || b.kind !== 'p' || n.rest) return x;
          // (The number alone: brackets written round it, LibreOffice — which sets the note's number itself — leaves behind it. A
          // Word file's own come back as they were typed, for Word to set «(١)» again.)
          const br = (own || p2d.printed) && n.mark ? /^\s*([(（[]).*([)）\]])\s*$/u.exec(n.mark.text) : null; const look = n.mark ? propsOf(n.mark) : undefined, count = look && { ...look, ...digitsOf(n.mark!.text) };
          if (n.mark) sets(n.mark);
          const num = n.sign && look ? W_.textRun(n.mark!.text, look) : br && look ? W_.textRun(br[1], look) + W_.footnoteNum(count) + W_.textRun(br[2], look) : W_.footnoteNum(count);
          return x.replace(first, (m) => m + num + (own && (runs ?? b.runs)[0]?.tab !== undefined ? '' : hung ? W_.tabRun() : '<w:r><w:t xml:space="preserve"> </w:t></w:r>'));
        }).join('');
        const whole = (n === pg.notes[0] ? over : '') + xml + (n === pg.notes[pg.notes.length - 1] ? (n.after ? hairline(0, '', n.after) : '') + under : '');
        map.set(n.num, writer.footnote(whole, W_.fitOf(pg.w * PT, pg.h * PT)));
      }
      if (!pg.notesTold) flowNotes = [];
    }
    const hdr = writer.newPart(), ftr = writer.newPart();
    // (Stacked in the order the page has them: its drawing first, a formula's or a diagram's picture with its
    // words over it — not by their heights, which is what Word goes by when it is not told.)
    const picRuns = pg.pics.map((pic, i) => W_.anchoredImage(hdr, pic.png, pic.kind ?? 'png', Math.max(1, Math.round(pic.w * 96 / 72)), Math.max(1, Math.round(pic.h * 96 / 72)), Math.round(pic.x * EMU), Math.round(pic.y * EMU), 1 + i, false, pic.alt)).join('');
    // Running heads and page numbers: plain header/footer paragraphs placed by spacing (the 4/5 baseline rule)
    // with each item on a centre tab stop at its original centre — exact in any word processor and font.
    const pinned = (items: Furniture[], startAt: number, part: InstanceType<typeof W_.Part>) => {
      const lines: Furniture[][] = [];
      for (const f of [...items].sort((a, b) => a.base - b.base)) { const g = lines.find((x) => Math.abs(x[0].base - f.base) < 3); if (g) g.push(f); else lines.push([f]); }
      let cursor = startAt; let out = '';
      for (const ln of lines) {
        const size = Math.max(...ln.map((f) => f.size)); const L = Math.max(size * 1.3, 6);
        const top = ln[0].base - BASE * L;
        const sorted = [...ln].sort((a, b) => a.cx - b.cx), stops = sorted.map((f) => Math.round((f.cx + (f.side ? (f.side === 'left' ? -f.w : f.w) / 2 : 0) - pg.m.left) * PT)), wide = Math.round((pg.w - pg.m.left - pg.m.right) * PT);
        // (A head wider than its page's text, a chart's say: a line passes over a stop at its own start or before it, so it
        // begins before its first item, and ends after its last.)
        const last = sorted[sorted.length - 1], [left, right] = stops[0] > 0 ? [0, 0] : [(sorted[0].cx - sorted[0].w / 2 - pg.m.left) * PT, (pg.w - pg.m.right - last.cx - last.w / 2) * PT].map((v) => Math.min(0, Math.floor(v) - 40));
        out += W_.paragraph({
          align: 'left', widowControl: false, indent: { left, right },
          spacing: { before: Math.max(0, Math.round((top - cursor) * PT)), after: 0, line: Math.round(L * PT), lineRule: 'exact' },
          // (One that ends at the text's edge, a hair past it by the reckoning, at the edge: past it a stop is not the line's.)
          tabs: stops.map((pos, i) => ({ type: sorted[i].side ?? ('center' as const), pos: sorted[i].side === 'right' && pos > wide && pos < wide + 30 ? wide : pos })),
        }, sorted.map((f) => W_.tabRun() + furnitureRuns(f, part)).join(''));
        cursor = top + L;
      }
      return { paras: out, end: cursor };
    };
    const headerPinned = pinned(pg.furniture.filter((f) => f.top), pg.m.header + (pg.pics.length ? 1 : 0), hdr);
    const footerItems = pg.furniture.filter((f) => !f.top);
    let footerPinned = { paras: '', end: 0 };
    let footerDist = pg.m.footer;
    if (footerItems.length) {
      // The footer's top is where its first line's box starts; Word then measures the footer distance from its bottom.
      const firstTop = Math.min(...footerItems.map((f) => f.base - BASE * Math.max(f.size * 1.3, 6)));
      footerPinned = pinned(footerItems, firstTop, ftr);
      footerDist = Math.max(4, pg.h - footerPinned.end);
    }
    const boxRuns = (pg.boxes ?? []).map((bx, i) => boxed(hdr, bx, bx.y, 100 + pg.pics.length + i, 5000 + i)).join('');
    const headerXml = (picRuns || boxRuns ? hairline(0, picRuns + boxRuns + W_.textRun('', { size: 2 })) : '') + headerPinned.paras + blocksFor(pg.header, null, hdr);
    const footerXml = footerPinned.paras + blocksFor(pg.footer, null, ftr);
    // The pinned lines live in the page's header part with the decorations: positioned against the page, taking
    // no room, and keeping the body free to start like any page (LibreOffice mis-reads a section that opens
    // with frames before a table).
    const page: import('./docxwrite').PageSetup = { width: Math.round(pg.w * PT), height: Math.round(pg.h * PT), margin: { top: Math.round(pg.m.top * PT), bottom: Math.round(pg.m.bottom * PT), left: Math.round(pg.m.left * PT), right: Math.round(pg.m.right * PT), header: Math.round(pg.m.header * PT), footer: Math.round(footerDist * PT), gutter: 0 } };
    const header = { xml: headerXml || emptyPara, part: hdr };
    // (A page without a foot still has a footer of its own, empty: given none, its section shows the previous section's —
    // a page number printed twice where the page's foot is pinned in its frame. A hairline: it takes no room from the text.)
    const footer = { xml: footerXml || hairline(0), part: ftr };
    // («As printed»: a page that begins lower than the margin the pages share has a line of that height at its head, and in it
    // what calls the notes that go on from the page before.)
    const atHead = (): string => {
      const calls = (pg.opening ?? []).map((r) => runFor(r, map, body)).join('');
      return p2d.printed && (pg.drop || calls) ? W_.paragraph({ widowControl: false, spacing: { before: 0, after: 0, line: Math.max(20, Math.round((pg.drop ?? 0) * PT)), lineRule: 'exact' } }, calls || W_.textRun('', { size: 2 })) : '';
    };
    if (pg.vert) {
      // Vertical writing: the page's text flows top to bottom, columns right to left; the margins are where its
      // columns stand, the line pitch the distance between columns, a paragraph's first column set lower by its
      // indent.
      const v = pg.vert;
      // (The last page's columns end before the others': it keeps their margin, or what is typed there runs over at once.)
      const least = p2d.edit ? Math.min(v.left, vertLeft.get(`${pg.w} ${pg.h}`) ?? v.left) : v.left;
      const vpage: import('./docxwrite').PageSetup = { ...page, margin: { ...page.margin, top: Math.round(Math.max(18, v.top - v.size * 0.1) * PT), bottom: Math.round(Math.max(p2d.printed ? 6 : 18, v.bottom - v.size * (p2d.printed ? 1 : 0.05)) * PT), left: Math.round(Math.max(18, least - v.pitch * 1.2) * PT), right: Math.round(Math.max(18, v.right - (v.pitch - v.size) / 2) * PT) }, textDirection: 'tbRl' };
      const kids = v.paras.map((pp) => W_.paragraph({
        widowControl: false,
        indent: pp.firstLine > v.size * 0.4 ? { firstLine: Math.round(pp.firstLine * PT) } : undefined,
        spacing: { before: 0, after: 0, line: Math.round(v.pitch * PT), lineRule: 'exact' },
        // (Two or three digits or letters stand across in their column, as the page sets them: tate-chu-yoko.)
      }, pp.runs.flatMap((r) => r.text.split(/([0-9A-Za-z]{1,3}(?![0-9A-Za-z]))/).filter(Boolean).map((t, k) => runFor({ ...r, br: k ? undefined : r.br, text: /^[0-9A-Za-z]{1,3}$/.test(t) && /[0-9A-Za-z]/.test(t) ? `${t}` : t }, null, body))).join('')));
      const rest = blocksFor(pg.body, map, body) + blocksFor(flowNotes, null, body);
      return [{ type: 'nextPage', page: vpage, header, footer, children: kids.length || rest ? [...kids, rest] : [emptyPara] }];
    }
    if (pg.placed?.length) {
      // A designed page: each box of text is a frame at its own place on the page (paragraphs with the same
      // frame settings, one after another, are one frame in Word), over the page's drawing in the header.
      const kids: string[] = [];
      for (const b of pg.placed) {
        // (A hairline of plain text between two frames: LibreOffice otherwise lets a frame's paragraphs loose
        // into the page's own text when another frame follows them.)
        if (kids.length) kids.push(hairline(0));
        // (The slack goes on the side the text runs away from: a right-to-left box keeps its right edge.)
        const rtlBox = b.blocks.filter((k) => k.rtl).length * 2 >= b.blocks.length;
        const fw = b.w * 1.04 + 6;
        const frame: import('./docxwrite').Frame = { x: Math.round((rtlBox ? b.x + b.w + 2 - fw : b.x - 2) * PT), y: Math.round(b.y * PT), w: Math.round(fw * PT), h: Math.round(b.h * PT), rule: 'atLeast', anchorLock: true };
        for (const k of b.blocks) {
          // (A ruled table: floating at its place, as the frames are.)
          if (k.kind === 'grid') { kids.push(gridFor(k, null, body, { x: Math.round(b.x * PT), y: Math.round(b.y * PT) })); continue; }
          if (k.kind !== 'p') { kids.push(blocksFor([k], null, body)); continue; }
          kids.push(paraFor(k, null, body, { frame }));
        }
      }
      if (!kids.length) kids.push(emptyPara);
      return [{ type: 'nextPage', page, header, footer, children: kids }];
    }
    if (pg.regions?.length) {
      // A page in columns: one continuous section per region, each with its own column layout; the columns'
      // widths and gap follow the page, and a column break starts each column after the first.
      const textL = pg.m.left, textR = pg.w - pg.m.right, wide = columnNow;
      return pg.regions.map((rg, i): import('./docxwrite').Section => {
        const kids: string[] = i ? [] : [atHead()];
        let columns: import('./docxwrite').Columns | undefined, wides: number[] = [];
        // (A region that flows one paragraph from one column into the next has one list of blocks, two columns.)
        if (rg.cols.length > 1 || (rg.flow && rg.edges.length > 1)) {
          // Visual left-to-right column boxes, then in the section's reading order.
          const boxes = rg.edges.map(([a, b]) => (pg.setup ? [a, b] : [Math.max(textL, a - 3), Math.min(textR, b + 3)]) as [number, number]).sort((x, y) => x[0] - y[0]);
          const widths = [boxes[0][1] - textL, textR - boxes[1][0]];
          const space = Math.max(6, textR - textL - widths[0] - widths[1]);
          const rtlCols = rg.edges[0][0] > rg.edges[1][0];
          wides = rtlCols ? [widths[1], widths[0]] : widths;
          columns = { space: Math.round(space * PT), widths: wides.map((w) => Math.round(w * PT)) };
        }
        // (For a document to edit: what all the columns stand lower by is room over the section. Under a column break Word leaves none
        // over a paragraph, and the line the break is on must fit under the column before: a line of its own, a hair high.)
        const over = pg.regions![i - 1], above = p2d.edit && columns && over && over.cols.length === 1 && !(over.flow && over.edges.length > 1) ? Math.max(0, Math.min(...rg.cols.map((bs) => bs[0]?.before ?? 0)) - 1) : 0;
        rg.cols.forEach((bs0, c) => {
          columnNow = wides[c] ?? wide;
          const room = (bs0[0]?.before ?? 0) - above, own = p2d.edit && c > 0 && bs0.length > 0, bs = above || own ? [{ ...bs0[0], before: own && room >= 1 ? room - 1 : room }, ...bs0.slice(1)] : bs0;
          if (own) { kids.push(hairline(0, W_.columnBreak(), room >= 1 ? 1 : 0.05), blocksFor(bs, map.size ? map : null, body)); return; }
          // The second column starts with a column break inside its first paragraph (a paragraph of its own
          // would add its height to the column).
          // (The page's notes, when Word footnotes, are referenced from the columns: see map.)
          const fm = map.size ? map : null;
          if (c > 0 && bs[0]?.kind === 'p') { kids.push(paraFor(bs[0], fm, body, { colBreak: true }), blocksFor(bs.slice(1), fm, body)); return; }
          // (A table first in its column: the break goes in the hairline paragraph that sets its space above.)
          if (c > 0 && bs[0]?.kind === 'grid') { const g = bs[0]; kids.push(hairline(Math.max(0, g.before - 1) * PT, W_.columnBreak()), gridFor(g, fm, body), blocksFor(bs.slice(1), fm, body)); return; }
          if (c > 0) kids.push(hairline(0, W_.columnBreak()));
          kids.push(blocksFor(bs, fm, body));
        });
        // (Notes that are not Word footnotes follow the page's last region, in the flow.)
        if (i === pg.regions!.length - 1 && flowNotes.length) kids.push(blocksFor(flowNotes, null, body));
        columnNow = wide; if (!kids.join('')) kids.push(emptyPara);
        return { type: i === 0 ? 'nextPage' : 'continuous', page, columns, ...(i === 0 ? { header, footer } : {}), ...(above ? { above: Math.round(above * PT) } : {}), ...(acrossNotes ? { noteCols: 1 } : {}), children: kids };
      });
    }
    // Text far below the rest (a short page, its notes or a closing line at the foot): a frame at its own place
    // on the page — the gap above it no longer a fixed space in the flow, which a line the reader's font wraps
    // one word sooner would push, notes and all, onto a page of their own.
    const all = [...pg.body, ...flowNotes];
    let foot = -1;
    // (Not in a document to edit: there the text flows, and Word finds its pages.)
    for (let i = all.length - 1; i > 0 && !p2d.edit; i--) {
      const b = all[i];
      if (b.kind !== 'p') break;
      if (b.before > 4 * b.pitch && b.base0 !== undefined && b.base0 < pg.h * 0.45) { foot = i; break; }
    }
    if (foot > 0) {
      const b0 = all[foot] as Para;
      const at = pg.h - b0.base0! - BASE * b0.pitch;
      // (A line of it that starts out in the margin — a slide's source line under a picture, left of the text beside it — has a
      // first line set out before the frame's edge, where LibreOffice cuts it off: the frame reaches out to it instead.)
      const tail = all.slice(foot).filter((b): b is Para => b.kind === 'p');
      const reach = tail.some((b) => b.rtl) ? 0 : Math.min(0, ...tail.map((b) => b.indStart + Math.min(0, b.firstLine)));
      const out = Math.min(Math.max(0, pg.m.left - 1), -reach);
      if (out > 0) for (let i = foot; i < all.length; i++) { const b = all[i]; if (b.kind === 'p') all[i] = { ...b, indStart: b.indStart + out }; }
      const frame: import('./docxwrite').Frame = { x: Math.round((pg.m.left - out) * PT), y: Math.round(at * PT), w: Math.round((pg.w - pg.m.left - pg.m.right + out) * PT), h: Math.round(b0.pitch * PT), rule: 'atLeast', anchorLock: true };
      const nBody = pg.body.length;
      const above = all.slice(0, foot);
      const aboveXml = blocksFor(above.slice(0, Math.min(foot, nBody)), map, body) + blocksFor(above.slice(nBody), null, body);
      const footXml = all.slice(foot).map((b, i) => paraFor(i === 0 ? { ...(b as Para), before: 0 } : (b as Para), foot + i < nBody ? map : null, body, { frame })).join('');
      // (A hairline between the text and the frame: LibreOffice otherwise takes the frame's paragraphs into the text.)
      return [{ type: 'nextPage', page, header, footer, children: [(aboveXml || emptyPara) + hairline(0) + footXml] }];
    }
    const children = atHead() + blocksFor(pg.body, map, body) + blocksFor(flowNotes, null, body);
    return [{ type: 'nextPage', page, header, footer, children: [children || emptyPara] }];
  };
  // The document's body is written page by page (each page's sections turned to bytes at once — see
  // DocxWriter.addSection — with the finishing pass's changes to them made there), and each page let go once
  // written: the book is never held twice, as pages and as text.
  if (p2d.edit) {
    // (The notes' separator as the pages draw it, and what stands over and under a note that goes on: Word's own places for
    // them. The commonest of each. A separator's page is one whose notes start on it.)
    const seps = pages.flatMap((p) => (p.noteSep ? [p.noteSep] : [])), text = (rs?: Run[]) => rs?.map((r) => r.text).join('') ?? '';
    const common = <T,>(xs: T[], key: (x: T) => string): T | undefined => { const n = new Map<string, T[]>(); for (const x of xs) (n.get(key(x)) ?? n.set(key(x), []).get(key(x))!).push(x); return [...n.values()].sort((a, b) => b.length - a.length)[0]?.[0]; };
    // (The line itself Word's, in the drawing's colour: a picture there LibreOffice puts into the first note's text.)
    const line = (bar: string, pic: Pic | undefined, runs?: Run[]) => W_.paragraph({ bidi: rtlDoc, spacing: { before: 0, after: 0, ...(bar && room ? { line: Math.round(room * PT), lineRule: 'exact' as const } : { line: 240, lineRule: 'auto' as const }) } }, `${bar ? `<w:r>${pic?.tint ? `<w:rPr><w:color w:val="${pic.tint}"/></w:rPr>` : ''}<w:${bar}/></w:r>` : ''}${(runs ?? []).map((r) => runFor(r, null, writer.notesPart)).join('')}`);
    // (A sign the page sets beside the notes takes no room of theirs: a line of a point — or the line the page keeps for it —, the
    // sign raised or lowered to its place from where Word stands a line of a height given: a fifth of it over its foot.)
    const sign = (runs: Run[], by: [number, number][], side: 'start' | 'end', high = 1) => (by.length ? signAt(runs, median(by.map((b) => b[0])), median(by.map((b) => b[1])), side, high) : line('', undefined, runs));
    const box = (x: NoteSep) => `${Math.round(x.pic!.w)}x${Math.round(x.pic!.h)}`, room = p2d.printed ? SEP : seps.find((x) => x.bar)?.bar;
    const fresh = common(seps.filter((x) => !x.goesOn && x.pic), box), on = common(seps.filter((x) => x.goesOn && x.cont), (x) => text(x.cont)), under = common(seps.filter((x) => x.notice), (x) => text(x.notice));
    if (p2d.printed) writer.separators = { sep: line('separator', fresh?.pic), cont: line('separator', fresh?.pic) };
    if ((fresh || room) && !p2d.printed) writer.separators.sep = line('separator', fresh?.pic);
    if ((on || fresh || room) && !p2d.printed) writer.separators.cont = line('separator', on?.pic ?? fresh?.pic) + (on ? sign(on.cont!, seps.flatMap((x) => (x.contBy ? [x.contBy] : [])), 'start') : '');
    if (under && !p2d.printed) writer.separators.notice = sign(under.notice!, seps.flatMap((x) => (x.noticeBy ? [x.noticeBy] : [])), 'end', seps.find((x) => x.under)?.under);
  }
  const eaSeq = { n: 1 };
  writer.fixBody = (xml) => fixBodyXml(xml, rtlDoc, eaSeq);
  // Each page with its number in a PAGE field starts its section at that number, in the page's digits: Word shows
  // the number the page shows, whatever came before (a page the reader's fonts spill onto a second one included).
  // (Not on a page's later, continuous sections: a number set there would count the page again.)
  const nums = pages.map((p) => p.furniture.find((f) => f.num)?.num);
  // (For a document to edit, pages of one setup that run on (see pageSetup, flowPages) are one section, as they were
  // written: a break only where a page must start, the heads differ or the numbering skips. Two heads that take turns — the
  // book's on one side, the chapter's on the other — are the section's odd and even ones, told by the pages' numbers.)
  // (A place is one of those met before it when it is near one: rounded, two heads a hair apart would be another's wherever the
  // hair falls between two whole numbers — the middle of a Letter page, 306 points, by fours.)
  const places = (by: number) => { const seen: number[] = []; return (v: number) => { const i = seen.findIndex((x) => Math.abs(x - v) <= by); return i < 0 ? seen.push(v) - 1 : i; }; };
  const across = places(2), down = places(1), drawn = places(0.6);
  const headOf = (p: PageModel) => JSON.stringify([p.furniture.map((f) => [f.num ? `${f.runs.map((r) => r.text).join('').slice(0, f.num.from)}#${f.runs.map((r) => r.text).join('').slice(f.num.to)}` : f.runs.map((r) => r.text).join(''), f.side ?? '', across(f.cx + (f.side ? (f.side === 'left' ? -f.w : f.w) / 2 : 0)), down(f.base), f.top]), p.pics.map((x) => [x.x, x.y, x.w, x.h].map(drawn))]);
  if (p2d.edit && !p2d.printed) ownDrawings(pages);
  const heads = pages.map((p) => (p.setup ? headOf(p) : '')), NONE = '[[],[]]';
  type Sect = import('./docxwrite').Section;
  // (Heads that change where a page begins with a title: a new part, begun by its writer however full the page before.)
  pages.forEach((p, i) => { const b = flowBlocks(p)[0], apart = (...js: number[]) => js.every((j) => !pages[j] || heads[j] !== heads[i]); if (i && p.cont && !p.ranOver && p.setup && pages[i - 1].setup && b?.kind === 'p' && b.heading && ((i > 1 && apart(i - 1, i - 2)) || (!!pages[i + 1] && apart(i - 1, i + 1, i + 2)))) p.cont = false; });
  // (one: the side whose head the section's first page alone has said so far.)
  type Open = { s: Sect; heads: (string | null)[]; last: number; pg: PageModel; one: number | null };
  let open: Open | null = null;
  const inTurn = (i: number) => !!nums[i] && !!nums[i - 1] && nums[i]!.value === nums[i - 1]!.value + 1;
  writer.evenOdd = pages.some((p, i) => i > 1 && p.setup && inTurn(i) && inTurn(i - 1) && heads[i] !== heads[i - 1] && heads[i] === heads[i - 2]);
  const flush = (next?: Sect, i = 0) => {
    if (!open) return;
    // (One page of a pair of heads: the other side's is the next page's, for when its text runs over.)
    if (next && writer.evenOdd && inTurn(i)) { if (!open.s.header) { open.s.header = next.header; open.s.footer = next.footer; } else if (!open.s.evenHeader) { open.s.evenHeader = next.header; open.s.evenFooter = next.footer; } }
    writer.addSection(open.s); open = null;
  };
  const setUp = pages.some((p) => p.setup);
  // (Word sets a page's notes in as many columns as its text, where it is not told otherwise.)
  const acrossNotes = pages.some((p) => p.regions?.length && p.notes.length && realNotes(p));
  // (Every chapter's title first on its page: its style starts the page, as an author sets it once for them all.)
  const chapter = (b?: Block) => b?.kind === 'p' && b.heading === 1;
  writer.pagesTold = p2d.printed; writer.chapterBreaks = setUp && !p2d.printed && pages.some((p) => chapter(p.body[0])) && !pages.some((p, i) => flowBlocks(p).some((b, k) => (k > 0 || (i > 0 && !!p.cont)) && chapter(b)));
  const sideOf = (i: number) => (nums[i] && writer.evenOdd ? (nums[i]!.value & 1 ? 0 : 1) : 0);
  // (A new page a table begins has a line of its own before it, a point high, which the first row gives back: LibreOffice passes over
  // about one in four page breaks said inside a table, and in a document with notes a section's.)
  const noted = pages.some((p) => p.notes.length > 0 && realNotes(p)), ledIn = (xml: string, brk = '') => hairline(0).replace('<w:pPr>', `$&${brk}`) + xml.replace(/^[\s\S]*?<\/w:tr>/, (row) => row.replace(/w:before="(\d+)"/g, (_m, v) => `w:before="${Math.max(0, v - 20)}"`));
  // Which Word laid the text out: by its lines, or, «as printed», where each of them is ended, by whether any was narrowed.
  const paras = pages.flatMap((pg) => [...flowBlocks(pg), ...pg.notes.flatMap((n) => n.paras)]).filter((b): b is Para => b.kind === 'p');
  if (p2d.printed) {
    const rooms = paras.flatMap((b) => (b.stretch && !b.runs.some((r) => r.spacing! < 0) ? b.stretch.map((l) => l.room) : []));
    if (rooms.length >= 20 && rooms.filter((v) => v < -0.3).length < rooms.length * 0.05) writer.compat = 14;
  } else writer.compat = wordOf(paras, blankOf, pullIn);
  // (The same columns, by the page's measure: drawn a hair apart from page to page.)
  const sameCols = (a: Sect['columns'], b: Sect['columns']) => { const x = JSON.stringify(a ?? null).match(/\d+(?:\.\d+)?/g) ?? [], y = JSON.stringify(b ?? null).match(/\d+(?:\.\d+)?/g) ?? []; return !a === !b && x.length === y.length && x.every((v, i) => Math.abs(+v - +y[i]) <= 10); };
  let pi = -1, slice = performance.now();
  for (let i = 0; i < pages.length; i++) {
    const cont = !!pages[i].cont, num0 = nums[i], side = sideOf(i), title = chapter(pages[i].body[0]);
    for (const [k, s] of sectionsOf(pages[i]).map(W_.fitted).entries()) {
      if (s.type === 'nextPage' || (cont && k === 0)) pi++;
      // (A page a paragraph runs onto, in a document to edit: no break before it — Word breaks the page where its
      // text fills it.)
      if (cont && k === 0) s.type = 'continuous';
      if (pages[i].spent) s.children = s.children.filter((x) => x !== emptyPara);
      // (A page a link lands on: its bookmark at its first paragraph, in a table's first cell where it begins with one.)
      const mark = pages[i].mark, first = mark ? s.children.findIndex((x) => x.includes('<w:p>')) : -1;
      if (mark && first >= 0) { s.children[first] = s.children[first].replace(/<w:p>(?:<w:pPr>[\s\S]*?<\/w:pPr>)?/, (m) => m + W_.bookmark(mark, 'start') + W_.bookmark(mark, 'end')); pages[i].mark = undefined; }
      const num = nums[pi];
      if (num) s.pageNumbers = { fmt: num.fmt, ...(s.type === 'nextPage' ? { start: num.value } : {}) };
      const o = open as Open | null;
      // (A page that must start where nothing else changes — here or on the page after — is a page break, no section.)
      const alike = (j: number) => !pages[j]?.setup || o!.heads[sideOf(j)] === null || o!.heads[sideOf(j)] === heads[j];
      const starts = !!o && !cont && k === 0 && (s.children[0]?.startsWith('<w:p><w:pPr>') || (s.children[0]?.startsWith('<w:tbl>') && pages[i].body[0]?.kind === 'verse')) && !s.children[0].includes('<w:framePr') && alike(i) && alike(i + 1);
      const fits = !!o && k === 0 && (cont || starts) && !!pages[i].setup && sameCols(o.s.columns, s.columns) && !s.above && o.pg.w === pages[i].w && o.pg.h === pages[i].h, inCount = num0 ? !!o && num0.value === o.last + 1 && nums[i - 1]?.fmt === num0.fmt : !nums[i - 1];
      // (A section's first page with a head and foot of its own, or none — a chapter's opening —, whose text runs on under the others': Word's
      // «different first page». The room to the head and the foot is what the pages that have them say.)
      const led = fits && cont && o!.one !== null && ((side === o!.one && o!.heads[side] !== heads[i]) || (o!.heads[o!.one] === NONE && heads[i] !== NONE)) && !o!.s.first, had = (p: PageModel, top: boolean) => p.furniture.some((f) => f.top === top);
      if (led && (inCount || (num0 && !nums[i - 1] && o!.s.type === 'nextPage'))) {
        const was = o!.pg, now = pages[i], m = { ...now.m, header: had(now, true) ? now.m.header : was.m.header, footer: had(now, false) ? now.m.footer : was.m.footer };
        if (JSON.stringify(m) === JSON.stringify({ ...was.m, header: had(was, true) ? was.m.header : m.header, footer: had(was, false) ? was.m.footer : m.footer })) {
          const sect = o!.s, at = o!.one!; sect.first = { header: at ? sect.evenHeader : sect.header, footer: at ? sect.evenFooter : sect.footer }; sect[at ? 'evenHeader' : 'header'] = undefined; sect[at ? 'evenFooter' : 'footer'] = undefined;
          o!.heads[at] = null; o!.one = null; sect.page = { ...sect.page, margin: { ...sect.page.margin, ...(had(now, true) ? { header: s.page.margin.header } : {}), ...(had(now, false) ? { footer: s.page.margin.footer } : {}) } };
          o!.pg = { ...now }; if (!inCount) { sect.pageNumbers = { fmt: num0!.fmt, start: num0!.value - 1 }; o!.last = num0!.value - 1; }
        }
      }
      if (fits && JSON.stringify(o!.pg.m) === JSON.stringify(pages[i].m) && (num0 ? num0.value === o!.last + 1 && (o!.s.first || nums[i - 1]?.fmt === num0.fmt) : !nums[i - 1]) && (o!.heads[side] === null || o!.heads[side] === heads[i])) {
        if (o!.heads[side] !== null && side === o!.one) o!.one = null;
        if (o!.heads[side] === null) { o!.heads[side] = heads[i]; o!.s[side ? 'evenHeader' : 'header'] = s.header; o!.s[side ? 'evenFooter' : 'footer'] = s.footer; }
        if (starts && !(title && writer.chapterBreaks)) s.children[0] = s.children[0].startsWith('<w:tbl>') ? ledIn(s.children[0], '<w:pageBreakBefore/>')
          : s.children[0].replace(/<w:p><w:pPr>((?:<w:pStyle [^>]*\/>)?)/, '<w:p><w:pPr>$1<w:pageBreakBefore/>');
        o!.last = num0?.value ?? 0; o!.s.children.push(...s.children); writer.flow(o!.s); continue;
      }
      if (noted && pi > 0 && s.type === 'nextPage' && s.children[0]?.startsWith('<w:tbl>')) s.children[0] = ledIn(s.children[0]);
      flush(s, i);
      if (!pages[i].setup) { writer.addSection(s); continue; }
      open = { s: side ? { ...s, header: undefined, footer: undefined, evenHeader: s.header, evenFooter: s.footer } : s, heads: side ? [null, heads[i]] : [heads[i], null], last: num0?.value ?? 0, pg: { ...pages[i] }, one: side };
    }
    (pages as (PageModel | null)[])[i] = null;
    // (Every 30 ms of work the screen gets its turn: a page with many runs takes several.)
    if (performance.now() - slice > 30) { progress('build', 89 + Math.round((i / pages.length) * 3)); await yieldNow(); slice = performance.now(); }
  }
  flush();
  pages = [];

  memMark('sections');
  // Embed the PDF's own fonts — each face (regular, bold, …) under its family — where they can draw
  // every character used with them in that style.
  type Face = 'Regular' | 'Bold' | 'Italic' | 'BoldItalic';
  const faceOf = (bold: boolean, italic: boolean): Face => (bold && italic ? 'BoldItalic' : bold ? 'Bold' : italic ? 'Italic' : 'Regular');
  const faces = new Map<string, Map<Face, Uint8Array>>();
  const best = new Map<string, { score: number }>();
  // (A copy of a face whose glyphs no text of the document used — a subset met only for its spaces — does not
  // compete with the copy rebuilt or carried for the text: an equal score let it in, missing what the text set.)
  const usedFace = new Set([...fonts.values()].filter((f) => f.raw && (f.uses || f.rebuilt)).map((f) => `${f.family}|${faceOf(f.bold && (f.weight ?? (f.bold ? 700 : 400)) >= 600, f.italic)}`));
  for (const f of fonts.values()) {
    if (!f.raw) continue;
    const face = faceOf(f.bold && (f.weight ?? (f.bold ? 700 : 400)) >= 600, f.italic);
    if (!f.uses && !f.rebuilt && usedFace.has(`${f.family}|${face}`)) continue;
    // (A font carried as the PDF has it whose maker allows no editable embedding — "preview & print" or
    // restricted — is not put in an editable document: Word may open such a file read-only, and LibreOffice
    // leaves the font out. Its runs keep its name, declared for Word to substitute.)
    if (!f.rebuilt && !embeddable(f.raw)) continue;
    const used = usedChars.get(`${f.family}|${face}`); if (!used?.size) continue;
    // (Its symbol table too: codes kept as drawn — a sign font's — are looked up there.)
    const cov = new Set([...(f.cov ??= cmapCoverage(f.raw)), ...(f.winCov ??= cmapCoverage(f.raw, true))]);
    let ok = 0, total = 0;
    for (const c of used) { if (c <= 0x20 || c === 0xa0 || (c >= 0x200b && c <= 0x200f) || c === 0x2060 || c === 0xfeff || COMBINING.test(String.fromCodePoint(c))) continue; total++; if (cov.has(c)) ok++; }
    if ((globalThis as { krDebugP2D?: boolean }).krDebugP2D) console.warn('P2D font', f.family, face, ok, '/', total, [...used].filter((c) => c > 0x20 && !COMBINING.test(String.fromCodePoint(c)) && !cov.has(c)).map((c) => c.toString(16)).join(' '));
    if (!total || ok / total < 0.97) continue; // a missing character or two falls back in Word
    // (Several fonts of one family and style — subsets of it — compete: the one that covers most, a rebuilt
    // one on a tie.)
    const score = ok / total + (f.rebuilt ? 0.001 : 0);
    const k = `${f.family}|${face}`; if ((best.get(k)?.score ?? -1) >= score) continue;
    best.set(k, { score });
    let m = faces.get(f.family); if (!m) faces.set(f.family, m = new Map());
    const by = grain.get(f.family), near = kerns.get(faceKey(f)), raw = (near && withKerning(f.raw, near)) || f.raw; m.set(face, (by && emScaled(raw, by)) || raw);
  }
  // What the font table says of each font the document names, for Word to find a stand-in when it has not got
  // it (or cannot load the copy carried): taken from the PDF's own copy of the font when there is one, else
  // from what the text set in it is (Arabic, Latin), with a common font of that kind as its other name.
  const KNOWN: Record<string, import('./docxwrite').FontDecl> = {
    'Times New Roman': { panose: '02020603050405020304', family: 'roman', sig: { usb: [0xe0002eff, 0xc000785b, 0x00000009, 0], csb: [0x000001ff, 0] } },
    'Arial': { panose: '020B0604020202020204', family: 'swiss', sig: { usb: [0xe0002eff, 0xc000785b, 0x00000009, 0], csb: [0x000001ff, 0] } },
    'Traditional Arabic': { charset: 'B2', family: 'roman', sig: { usb: [0x00002003, 0x80000000, 0x00000008, 0], csb: [0x00000041, 0] } },
    'Courier New': { panose: '02070309020205020404', family: 'modern', pitch: 'fixed', sig: { usb: [0xe0002eff, 0xc0007843, 0x00000009, 0], csb: [0x000001ff, 0] } },
    'Microsoft YaHei': { panose: '020B0503020204020204', charset: '86', family: 'swiss', sig: { usb: [0x80000287, 0x2acf3c50, 0x00000016, 0], csb: [0x0004001f, 0] } },
    'SimSun': { panose: '02010600030101010101', charset: '86', family: 'auto', sig: { usb: [0x00000003, 0x288f0000, 0x00000016, 0], csb: [0x00040001, 0] } },
    'MS Gothic': { panose: '020B0609070205080204', charset: '80', family: 'modern', pitch: 'fixed' },
    'MS Mincho': { panose: '02020609040205080304', charset: '80', family: 'modern', pitch: 'fixed' },
  };
  const declOf = (name: string, data?: Uint8Array): import('./docxwrite').FontDecl => {
    if (KNOWN[name]) return KNOWN[name];
    const info = [...fonts.values()].find((f) => f.family === name && (f.raw || f.src)) ?? [...fonts.values()].find((f) => f.family === name);
    const raw = data ?? info?.raw;
    const os2 = raw ? readOs2(raw) : null;
    const chars = [...usedChars.entries()].filter(([k]) => k.startsWith(`${name}|`)).flatMap(([, s]) => [...s]);
    const arabic = chars.some((c) => (c >= 0x600 && c <= 0x6ff) || (c >= 0x750 && c <= 0x77f) || (c >= 0xfb50 && c <= 0xfeff));
    const hangul = chars.some((c) => c >= 0xac00 && c <= 0xd7a3), kana = chars.some((c) => c >= 0x3041 && c <= 0x30ff), cjk = hangul || chars.some((c) => (c >= 0x3000 && c <= 0x9fff) || (c >= 0xff00 && c <= 0xffef));
    // (A font whose only map is the symbol one draws signs under its codes: Word's symbol character set.)
    const symbol = !!raw && cmapCoverage(raw).size === 0 && cmapCoverage(raw, true).size > 0;
    const p = os2?.panose && os2.panose !== '0'.repeat(20) ? os2.panose : undefined;
    const pb = p ? p.match(/../g)!.map((h) => parseInt(h, 16)) : null;
    // (An Arabic font's PANOSE often says nothing true — old makers left "monospaced" in it.)
    const mono = !!info?.mono || (!!pb && pb[3] === 9 && !arabic);
    const family: import('./docxwrite').FontDecl['family'] = symbol ? 'decorative' : mono ? 'modern' : pb?.[0] === 3 ? 'script' : pb?.[0] === 4 || pb?.[0] === 5 ? 'decorative' : pb?.[0] === 2 ? (pb[1] >= 11 && pb[1] <= 13 ? 'swiss' : 'roman') : info?.serif ? 'roman' : 'auto';
    const sig = os2 && (os2.usb.some((x) => x) || os2.csb.some((x) => x)) ? { usb: os2.usb, csb: os2.csb } : { usb: [(arabic && !chars.some((c) => c < 0x600) ? 0 : 1) | (arabic ? 0x2000 : 0), 0, 0, 0], csb: [(arabic && !chars.some((c) => c < 0x600) ? 0 : 1) | (arabic ? 0x40 : 0) | (symbol ? 0x80000000 : 0), 0] };
    const sub = fontSubstitute(name, info);
    const sansLike = /kufi|sans|arial|tahoma|frutiger|gess|helvet|verdana|segoe|calibri/i.test(name) || family === 'swiss';
    return {
      panose: p, family, pitch: mono ? 'fixed' : 'variable',
      charset: symbol ? '02' : arabic || (os2 && os2.csb[0] & 0x40 && !(os2.csb[0] & 1)) ? 'B2' : cjk ? (kana || /^(MS |Yu |Meiryo)/.test(name) ? '80' : hangul ? '81' : '86') : '00',
      sig,
      alt: symbol || COMMON_FONTS.test(name) ? undefined : arabic ? (sansLike ? 'Arial' : 'Traditional Arabic') : cjk ? sub?.ea : sub?.latin,
    };
  };
  const embedded: import('./docxwrite').EmbeddedFont[] = [];
  const extraFaces: { family: string; face: Face; data: Uint8Array }[] = [];
  const sigs = new Map<string, Os2>();
  // «Fonts: in a folder»: each face written as a font file of its own, under the name the runs will ask for (a font
  // that goes by a name a computer already has — Times New Roman — under one of its own: «… (PDF)»); the document
  // carries none, and a family none of whose faces could be written is left as the PDF named it.
  const asked = new Map<string, string>();
  if (sink) {
    const { folderFamily, standaloneFont, postScriptName } = await import('./fontstandalone');
    const taken = new Set<string>([...faces.keys(), ...[...fonts.values()].map((f) => f.family), ...usedChars.keys()].map((x) => x.split('|')[0]));
    const ps = new Set<string>();
    for (const [family, m] of faces) {
      const name = folderFamily(family, taken); taken.add(name);
      const mine: import('./fontfolder').FolderFont[] = [];
      for (const [face, data] of m) { const style = face === 'BoldItalic' ? 'Bold Italic' : face; const f = standaloneFont(data, name, style, postScriptName(name, style, ps)); if (f) mine.push(f); }
      if (mine.length) { sink.fonts.push(...mine); asked.set(family, name); }
    }
  }
  for (const [family, m] of faces) {
    if (sink) {
      // (A family with no file written is not in the document's table as a font it carries: its runs keep their name.)
      const name = asked.get(family); if (!name) continue;
      const first = (m.get('Regular') ?? m.values().next().value)!;
      const arabic = [...(usedChars.get(`${family}|Regular`) ?? []), ...(usedChars.get(`${family}|Bold`) ?? [])].some((c) => c >= 0x600 && c <= 0x6ff);
      embedded.push({ name, data: first, arabic, ...declOf(family, first), alt: undefined });
      const os2 = readOs2(first); if (os2) sigs.set(name, os2);
      continue;
    }
    const arabic = [...(usedChars.get(`${family}|Regular`) ?? []), ...(usedChars.get(`${family}|Bold`) ?? [])].some((c) => c >= 0x600 && c <= 0x6ff);
    const first = (m.get('Regular') ?? m.values().next().value)!;
    const firstFace = [...m.entries()].find(([, v]) => v === first)![0];
    // (Every face named after the family the runs ask for, in all its records: see renamedFont.)
    const sub = (f: Face) => (f === 'BoldItalic' ? 'Bold Italic' : f), ours = (raw: Uint8Array, f: Face) => renamedFont(numbersToo(raw), family, sub(f)) ?? raw;
    embedded.push({ name: family, data: ours(first, firstFace), arabic, ...declOf(family, first), alt: undefined });
    for (const [face, data] of m) if (data !== first) extraFaces.push({ family, face, data: ours(data, face) });
    if (firstFace !== 'Regular') extraFaces.push({ family, face: firstFace, data: new Uint8Array(0) }); // marks: move embedRegular to this face
    const os2 = readOs2(first); if (os2) sigs.set(family, os2);
  }

  progress('build', 92);
  if (TT) TT.build = performance.now() - tb;
  // Fonts that are neither carried in the file nor common: named after a common font of the same kind.
  const subs = new Map<string, { latin: string; cs: string; ea: string }>();
  // (The runs ask for the folder's name of a font that goes by another there.)
  for (const [family, name] of asked) if (name !== family) { const e = name.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'); subs.set(family, { latin: e, cs: e, ea: e }); }
  for (const key of usedChars.keys()) {
    const family = key.split('|')[0];
    if (faces.has(family) || subs.has(family)) continue;
    // Arabic book faces keep their name: readers of such books mostly have them, and no common font
    // looks like a given naskh.
    const arabicUse = [...usedChars.entries()].some(([k, set]) => k.startsWith(`${family}|`) && [...set].some((c) => (c >= 0x600 && c <= 0x6ff) || (c >= 0x750 && c <= 0x77f) || (c >= 0xfb50 && c <= 0xfeff)));
    if (arabicUse) continue;
    const info = [...fonts.values()].find((f) => f.family === family);
    const sub = fontSubstitute(family, info);
    if (sub) subs.set(family, sub);
  }
  // (The body's line spacing, now the fonts it carries are known: see autoLine.)
  if (lineFix.length) {
    const fac = new Map<string, number>();
    const factorOf = (font: string) => { let f = fac.get(font); if (f === undefined) { const m = faces.get(font); const bytes = m ? m.get('Regular') ?? m.values().next().value : undefined; const own = bytes ? lineFactor(bytes) : null;
      // (A carried font whose metrics are its glyphs' extremes — some PDFs' CJK subsets say nearly three lines — is not
      // what a word processor sets it at: the name's own line, else 1.2. An Arabic face is as tall as it says: marks over
      // and under its letters, a Naskh for books is 1.7 ems and a Nastaliq over two.)
      f = own && own <= (own > 1.6 && bytes && (setUp || cmapCoverage(bytes).has(0x628)) ? 2.6 : 1.6) ? own : NAMED_LINE[font] || (own ? Math.min(own, 1.2) : 1.2); fac.set(font, f); } return f; };
    const spl = new Map<string, [number, number] | null>();
    const splitOf = (font: string) => { if (!spl.has(font)) { const m = faces.get(font); const bytes = m ? m.get('Regular') ?? m.values().next().value : undefined; spl.set(font, bytes ? lineSplit(bytes) : null); } return spl.get(font)!; };
    await writer.mapText((xml) => xml.replace(/w:line="\u00a7(\d+)\u00a7" w:lineRule="auto"/g, (_m, i: string) => { const x = lineFix[+i]; let tall = x.size * factorOf(x.font);
      // (Several fonts in the line: the highest ascent over the deepest descent, where the fonts carried say them.)
      // (A font not carried — a common one a run asks for by name — is taken at its named line, four fifths above.)
      if (x.others) { const all: [string, number][] = [[x.font, x.size], ...x.others]; const sp = all.map(([f, sz]) => { const v = splitOf(f) ?? [factorOf(f) * 0.78, factorOf(f) * 0.22]; return [v[0] * sz, v[1] * sz]; }); tall = Math.max(tall, Math.max(...sp.map((v) => v[0])) + Math.max(...sp.map((v) => v[1]))); }
      return x.fixed ? `w:line="${Math.round(Math.min(x.pitch, tall * x.most / 240) * PT)}" w:lineRule="exact"` : `w:line="${Math.max(120, Math.min(x.most, usual(240 * x.pitch / tall)))}" w:lineRule="auto"`; }), yieldNow);
  }
  // (A document whose file told its paragraphs: the few looks they share as Word's styles.)
  if (setUp) {
    const { StyleFinder } = await import('./docxstyles'); const f = new StyleFinder();
    await writer.mapBody((x) => { f.read(x, false); return x; }, yieldNow); writer.mapNotes((x) => { f.read(x, true); return x; });
    f.find();
    await writer.mapBody((x) => f.write(x, false), yieldNow); writer.mapNotes((x) => f.write(x, true)); writer.looks = f.xml();
  }
  const tc0 = performance.now();
  const zip = await writer.pack(embedded, !sink);
  memMark('pack');
  await finishDocx(zip as unknown as ZipLike, rtlDoc, extraFaces, sigs, subs, declOf, writer, yieldNow, !sink);
  if (TT) TT.compile = performance.now() - tc0;
  memMark('finish');
  progress('build', 95);
  const { zipOut } = await import('./ziputil');
  const blob = await zipOut(zip as unknown as ZipLike, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', undefined, new Map([['word/document.xml', writer.documentBlob()]]));
  if (TT) TT.pack = performance.now() - tb - TT.build;
  pngSeen.clear();
  memMark('zip');
  progress('build', 100);
  return blob;
}


/** The finishing pass's changes to the document's own XML, each local to a run or to a section's properties (so
 *  made on the body piece by piece as it is written, in order — `ea` numbers the vertical runs on): characters
 *  set upright in vertical text, the notes' numbering and the sections' direction, raised runs in half-points. */
function fixBodyXml(xml: string, rtl: boolean, ea: { n: number }): string {
  const fixed = (!xml.includes('\uE000') ? xml : xml.replace(/<w:r>(<w:rPr>(?:(?!<\/w:rPr>)[\s\S])*)<\/w:rPr>(<w:t[^>]*>)\uE000([^<]*)<\/w:t>/g, (_m, pr: string, t: string, txt: string) => `<w:r>${pr}<w:eastAsianLayout w:id="${ea.n++}" w:vert="1" w:vertCompress="1"/></w:rPr>${t}${txt}</w:t>`))
    // (Each where the schema has it — the notes' settings after the header and footer references, the
    // direction just before the grid — or Word may call the file damaged.)
    .replace(/<w:sectPr>((?:<w:(?:header|footer)Reference [^>]*\/>)*)/g, (_m, refs: string) => `<w:sectPr>${refs}<w:footnotePr><w:numRestart w:val="${notesRestart ? 'eachPage' : 'continuous'}"/></w:footnotePr>`)
    .replace(/(<w:sectPr[^>]*>[\s\S]*?)(<w:docGrid [^>]*\/>)?(<\/w:sectPr>)/g, (m, a: string, g: string | undefined, b: string) => (rtl && !a.includes('<w:bidi') ? `${a}<w:bidi/>${g ?? ''}${b}` : m));
  return fixed.includes('<w:position w:val="') ? positionsInHalfPoints(fixed) : fixed;
}
/** A raised run's position in half-points (docx wrote "4pt", which LibreOffice and older Words ignore). */
const positionsInHalfPoints = (xml: string): string => xml.replace(/<w:position w:val="(-?[\d.]+)pt"\/>/g, (_m, v: string) => `<w:position w:val="${Math.round(+v * 2)}"/>`);

/** Word details the library has no option for: right-to-left sections, footnote numbers restart on each page. */
async function finishDocx(zip: ZipLike, rtl: boolean, extraFaces: { family: string; face: string; data: Uint8Array }[] = [], sigs = new Map<string, Os2>(), subs = new Map<string, { latin: string; cs: string; ea: string }>(), declOf?: (name: string) => import('./docxwrite').FontDecl, writer?: { looks: Map<string, unknown>; separators: { sep?: string }; mapBody(fix: (xml: string) => string, pause?: () => Promise<void>): Promise<void> }, pause?: () => Promise<void>, carry = true): Promise<void> {
  // (The document's own XML — word/document.xml, a placeholder in the zip — was written by the writer piece by
  // piece and changed as it was written (fixBodyXml); what is done to it here is done to its pieces.)
  const DOC = 'word/document.xml';
  // Fonts: the other faces of each embedded family (bold, …), the fonts' own signatures, and the switch that
  // tells Word the document carries its fonts.
  const ft = zip.file('word/fontTable.xml');
  if (ft) {
    let table = await ft.async('string');
    let rels = (await zip.file('word/_rels/fontTable.xml.rels')?.async('string')) ?? '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
    let n = 100;
    const hex8 = (v: number) => (v >>> 0).toString(16).toUpperCase().padStart(8, '0');
    for (const [family, o] of sigs) {
      const esc = family.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
      table = table.replace(new RegExp(`(<w:font w:name="${esc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}">[\\s\\S]*?)<w:sig [^>]*/>`), `$1<w:sig w:usb0="${hex8(o.usb[0])}" w:usb1="${hex8(o.usb[1])}" w:usb2="${hex8(o.usb[2])}" w:usb3="${hex8(o.usb[3])}" w:csb0="${hex8(o.csb[0])}" w:csb1="${hex8(o.csb[1])}"/>`);
    }
    for (const { family, face, data } of extraFaces) {
      const esc = family.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!)).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(<w:font w:name="${esc}">[\\s\\S]*?)(</w:font>)`);
      if (!data.length) { table = table.replace(re, (m) => m.replace('<w:embedRegular ', `<w:embed${face} `)); continue; }
      const guid = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
      const key = `{${guid.slice(0, 8)}-${guid.slice(8, 12)}-${guid.slice(12, 16)}-${guid.slice(16, 20)}-${guid.slice(20)}}`;
      const kb = (guid.match(/../g) ?? []).map((h) => parseInt(h, 16)).reverse();
      const ob = (await import('./docxwrite')).editableEmbedding(data.slice()); for (let i = 0; i < 32 && i < ob.length; i++) ob[i] ^= kb[i % 16];
      const id = `rIdK${n++}`;
      zip.file(`word/fonts/kr-${id}.odttf`, ob);
      rels = rels.replace('</Relationships>', `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/font" Target="fonts/kr-${id}.odttf"/></Relationships>`);
      table = table.replace(re, `$1<w:embed${face} r:id="${id}" w:fontKey="${key}"/>$2`);
    }
    // (A family's faces in the order the format has them.)
    const FACES = ['Regular', 'Bold', 'Italic', 'BoldItalic'], face = (x: string) => FACES.indexOf(/^<w:embed(\w+)/.exec(x)![1]);
    table = table.replace(/(?:<w:embed\w+ [^>]*\/>){2,}/g, (m) => m.match(/<[^>]*>/g)!.sort((a, b) => face(a) - face(b)).join(''));
    zip.file('word/fontTable.xml', table);
    if (carry) zip.file('word/_rels/fontTable.xml.rels', rels);
  }
  if (!writer) { const docXml = await zip.file(DOC)!.async('string'); zip.file(DOC, fixBodyXml(docXml, rtl, { n: 1 })); }
  // Full-width punctuation keeps its full width (as the PDF sets it): no squeezing that would fit more
  // characters into a line or column than the page has.
  const st = zip.file('word/settings.xml');
  if (st) { const x = await st.async('string'); if (!x.includes('characterSpacingControl')) zip.file('word/settings.xml', x.replace(/(<w:compat>)/, '<w:characterSpacingControl w:val="doNotCompress"/>$1')); }
  // A raised run's position in half-points (docx writes "4pt", which LibreOffice and older Words ignore).
  for (const name of Object.keys(zip.files).filter((n) => /^word\/(document|header\d*|footer\d*|footnotes)\.xml$/.test(n))) {
    if (writer && name === DOC) continue; // (done as it was written: fixBodyXml)
    const xml = await zip.file(name)!.async('string');
    if (xml.includes('<w:position w:val="')) zip.file(name, positionsInHalfPoints(xml));
  }
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const bySlot = new Map([...subs].map(([k, v]) => [esc(k), v]));
  const subbed = (xml: string) => xml.replace(/w:(ascii|hAnsi|cs|eastAsia)="([^"]*)"/g, (m, slot: string, v: string) => {
    const sub = bySlot.get(v); if (!sub) return m;
    return `w:${slot}="${slot === 'cs' ? sub.cs : slot === 'eastAsia' ? sub.ea : sub.latin}"`;
  });
  // (The body's pieces read once here: the fonts' stand-ins put in, and the font names its runs give noted, in
  // order, for the font table below.)
  const bodyNames: string[] = [];
  if (writer) {
    const noted = new Set<string>();
    await writer.mapBody((xml) => {
      const out = subs.size ? subbed(xml) : xml;
      for (const m of out.matchAll(/w:(?:ascii|hAnsi|cs|eastAsia)="([^"]*)"/g)) if (!noted.has(m[1])) { noted.add(m[1]); bodyNames.push(m[1]); }
      return out;
    }, pause);
  }
  if (subs.size) {
    for (const name of Object.keys(zip.files).filter((n) => /^word\/(document|header\d*|footer\d*|footnotes)\.xml$/.test(n) || (n === 'word/styles.xml' && !!writer?.looks.size))) {
      if (writer && name === DOC) continue;
      const xml = await zip.file(name)!.async('string');
      zip.file(name, subbed(xml));
    }
  }
  // Every font a run, a paragraph mark or the defaults name is in the font table — the ones the document does not
  // carry too, with what Word needs to pick a stand-in of the same kind (unlisted, Word substitutes blindly:
  // "Droid Arabic Naskh", "louts shamy" and the default "Traditional Arabic" were named and never declared).
  if (ft && declOf) {
    const unesc = (t: string) => t.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    let table = await zip.file('word/fontTable.xml')!.async('string');
    const have = new Set([...table.matchAll(/<w:font w:name="([^"]*)"/g)].map((m) => unesc(m[1])));
    const named: string[] = [];
    for (const name of Object.keys(zip.files).filter((n) => /^word\/(document|header\d*|footer\d*|footnotes|endnotes|styles)\.xml$/.test(n))) {
      const values = writer && name === DOC ? bodyNames : Array.from((await zip.file(name)!.async('string')).replace(/<w:lang [^>]*>/g, '').matchAll(/w:(?:ascii|hAnsi|cs|eastAsia)="([^"]*)"/g), (m) => m[1]);
      for (const raw of values) { const v = unesc(raw); if (v && !have.has(v)) { have.add(v); named.push(v); } }
    }
    if (named.length) {
      const { fontEntry } = await import('./docxwrite');
      table = table.replace('</w:fonts>', `${named.map((n) => fontEntry(n, declOf(n))).join('')}</w:fonts>`);
      zip.file('word/fontTable.xml', table);
    }
  }
  // The page already shows the book's own rule above the notes (in the background): Word's separator goes.
  const fn = zip.file('word/footnotes.xml');
  // (The page's look has no separator line over its notes; a document to edit keeps Word's.)
  if (fn && !p2d.edit) zip.file('word/footnotes.xml', (await fn.async('string')).replace(/<w:separator\/>|<w:continuationSeparator\/>/g, ''));
  const settings = zip.file('word/settings.xml');
  if (settings) {
    let s = await settings.async('string');
    const pr = (ids = '') => `<w:footnotePr><w:numRestart w:val="${notesRestart ? 'eachPage' : 'continuous'}"/>${ids}</w:footnotePr>`;
    // (A document with separators of its own names them here, or Word draws its usual ones.)
    if (writer?.separators.sep && fn) { const ids = [...(await fn.async('string')).matchAll(/<w:footnote w:type="\w+" w:id="(-?\d+)"/g)].map((m) => `<w:footnote w:id="${m[1]}"/>`).join(''); s = s.replace('<w:compat>', `${pr(ids)}<w:compat>`); }
    else if (!s.includes('w:footnotePr')) s = s.replace('<w:compat>', `${pr()}<w:compat>`);
    if (ft && carry && !s.includes('w:embedTrueTypeFonts')) s = s.replace(/<w:settings([^>]*)>/, (m) => `${m}<w:embedTrueTypeFonts/>`);
    zip.file('word/settings.xml', s);
  }
}
