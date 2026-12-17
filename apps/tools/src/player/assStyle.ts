// How a styled (ASS) subtitle takes the reader's subtitle style (A; S10, Harbor's three ways as mpv's sub-ass-override
// sees them): 'no' — the file as it is; 'scale' — the file's look kept, its DIALOGUE styles only resized by the size
// setting and moved by the position; 'force' (mpv «force», but kinder on the page) — its dialogue styles drawn in the
// reader's font, colours, outline, box and size (and above the controls when they show, C). Signs, songs and typesetting (styles named so, or
// whose lines are placed by hand: \pos, \move, \org, \clip, drawings) are never touched. Pure (tests/assstyle.cjs).
export interface AssStyleRow { name: string; fontName: string; fontSize: number; primary: string; outlineColour: string; back: string; bold: boolean; italic: boolean; borderStyle: number; outline: number; shadow: number; alignment: number; marginV: number }
export interface AssHead { playResY: number; styles: AssStyleRow[]; /** Style name → its lines, and how many are placed by hand. */ use: Record<string, { lines: number; placed: number }> }
export interface ReaderStyle { size: number; pos: number; color: string; outline: string; outlineWidth: number; background: 'none' | 'shadow' | 'box'; bgOpacity: number; bold: boolean; italic: boolean; font: string; /** Where the dialogue sits across (override only). */ align?: 'left' | 'center' | 'right';
  /** The whole line's opacity 0.2–1 (every colour's alpha times it) and the box's colour; left out, opaque and black. */ opacity?: number; boxColor?: string;
  /** (REX) The text's and the outline's own opacity (0–1, solid when absent; times `opacity`), the drop shadow's offset
   *  (the shadow background; 1.4 when absent), the lines' justification and «Scale by window». */
  colorAlpha?: number; outlineAlpha?: number; shadow?: number; justify?: 'auto' | 'left' | 'center' | 'right'; scaleByWindow?: boolean }
/** The fields of a style to set (libass's names, as JASSUB's setStyle takes them); only those that change. */
export type StylePatch = Partial<{ FontName: string; FontSize: number; PrimaryColour: number; OutlineColour: number; BackColour: number; Bold: number; Italic: number; BorderStyle: number; Outline: number; Shadow: number; MarginV: number; Alignment: number }>;

const SIGN_NAME = /sign|song|kara|lyric|romaji|kanji|title|note|typeset|^ts\b|insert|logo|credit|staff|\bop\b|\bed\b|opening|ending|screen|card|eyecatch|preview/i;
const DIALOGUE_NAME = /^(default|main|dialog(ue)?|text|top|bottom|italics?|alt|flashback|narrat|thoughts?|overlap|internal|sub(title)?s?|speech|regular|normal)/i;

const num = (s: string | undefined, d: number) => { const n = Number(String(s ?? '').trim()); return Number.isFinite(n) ? n : d; };
/** The head of an ASS file: PlayResY, its styles and how each is used by the lines. */
export function readAssHead(text: string): AssHead {
  let section = ''; let fmt: string[] | null = null; let evFmt: string[] | null = null; let resX = 0, resY = 0;
  const styles: AssStyleRow[] = []; const use: AssHead['use'] = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim(); const sec = /^\[(.+)\]$/.exec(line); if (sec) { section = sec[1].toLowerCase(); continue; }
    if (section === 'script info') { const m = /^PlayRes([XY])\s*:\s*(\d+)/i.exec(line); if (m) { if (m[1].toUpperCase() === 'X') resX = Number(m[2]); else resY = Number(m[2]); } continue; }
    if (/styles/.test(section)) {
      if (/^Format:/i.test(line)) { fmt = line.slice(7).split(',').map((x) => x.trim().toLowerCase()); continue; }
      if (!/^Style:/i.test(line)) continue;
      const cols = fmt ?? ['name', 'fontname', 'fontsize', 'primarycolour', 'secondarycolour', 'outlinecolour', 'backcolour', 'bold', 'italic', 'underline', 'strikeout', 'scalex', 'scaley', 'spacing', 'angle', 'borderstyle', 'outline', 'shadow', 'alignment', 'marginl', 'marginr', 'marginv', 'encoding'];
      const v = line.slice(6).split(','); const r: Record<string, string> = {}; cols.forEach((c, i) => { r[c] = (v[i] ?? '').trim(); });
      styles.push({ name: r.name ?? '', fontName: r.fontname ?? '', fontSize: num(r.fontsize, 20), primary: r.primarycolour ?? '', outlineColour: r.outlinecolour ?? '', back: r.backcolour ?? '', bold: num(r.bold, 0) !== 0, italic: num(r.italic, 0) !== 0, borderStyle: num(r.borderstyle, 1), outline: num(r.outline, 2), shadow: num(r.shadow, 2), alignment: num(r.alignment, 2), marginV: num(r.marginv, 10) });
      continue;
    }
    if (section === 'events') {
      if (/^Format:/i.test(line)) { evFmt = line.slice(7).split(',').map((x) => x.trim().toLowerCase()); continue; }
      if (!/^Dialogue:/i.test(line)) continue;
      const cols = evFmt ?? ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'];
      const v = line.slice(9).split(','); const si = cols.indexOf('style'); const ti = cols.indexOf('text'); const st = (v[si] ?? '').trim().replace(/^\*/, '');
      const tx = v.slice(ti).join(','); const u = (use[st] ??= { lines: 0, placed: 0 }); u.lines++;
      if (/\\(pos|move|org|i?clip)\s*\(|\\p[1-9]/.test(tx)) u.placed++;
    }
  }
  const playResY = resY || (resX ? Math.round((resX * 3) / 4) : 288);
  return { playResY, styles, use };
}
/** Whether a style carries the dialogue (true) or signs/typesetting (false). */
export function isDialogueStyle(s: AssStyleRow, head: AssHead): boolean {
  if (SIGN_NAME.test(s.name)) return false;
  const u = head.use[s.name] ?? { lines: 0, placed: 0 }; const all = Object.values(head.use).reduce((a, x) => a + x.lines, 0) || 1;
  if (u.lines && u.placed / u.lines > 0.3) return false;
  if (s.alignment >= 4 && s.alignment <= 6) return false;   // (middle of the picture: a sign)
  return DIALOGUE_NAME.test(s.name) || u.lines / all >= 0.15;
}
/** A #rrggbb colour (and an opacity 0–1) as libass holds it in a style: 0xRRGGBBAA, AA the transparency. */
export function libassColour(hex: string, opacity = 1): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim()); const rgb = m ? parseInt(m[1], 16) : 0xffffff;
  const a = Math.round((1 - Math.max(0, Math.min(1, opacity))) * 255);
  return ((rgb << 8) | a) >>> 0;
}
/** The patch of each dialogue style (by name): `clearPx` — how far above the picture's bottom edge the lines must
 *  stay (the controls showing; override only), `videoH` — the picture's height on screen, both in screen pixels (to
 *  turn them into the file's units). Signs get nothing but `faces`: a style whose font is found nowhere (subFallback.ts
 *  styleFaces) drawn in the face for its lines' script — unless the reader's own font overrides it. */
export function stylePatches(head: AssHead, rs: ReaderStyle, mode: import('./subPrefs').AssMode, clearPx = 0, videoH = 0, faces: Record<string, string> = {}): Record<string, StylePatch> {
  const out: Record<string, StylePatch> = {}; const unit = videoH > 0 ? head.playResY / videoH : 0;
  // (The position setting: 100 is the bottom; below 100 the line rises by that share of the picture, as the plain lines do.)
  const rise = (Math.max(0, 100 - rs.pos) / 100) * head.playResY; const k = Math.max(0.2, rs.size / 100);
  for (const s of head.styles) {
    const face = faces[s.name];
    if (mode === 'no' || !isDialogueStyle(s, head)) { if (face) out[s.name] = { FontName: face }; continue; } const p: StylePatch = {};
    if (face && !(mode === 'force' && rs.font)) p.FontName = face;
    const bottom = s.alignment >= 1 && s.alignment <= 3;
    const clear = mode === 'force' && bottom ? clearPx * unit : 0;
    if (mode === 'scale') { if (k !== 1) p.FontSize = Math.round(s.fontSize * k * 10) / 10; }
    else {
      // (The reader's size as the plain lines have it: 5.8 % of the picture's height at 100 %.)
      p.FontSize = Math.round(head.playResY * 0.058 * k * 10) / 10;
      if (rs.font) p.FontName = rs.font;
      const op = rs.opacity ?? 1; p.PrimaryColour = libassColour(rs.color, op * (rs.colorAlpha ?? 1)); p.OutlineColour = libassColour(rs.outline, op * (rs.outlineAlpha ?? 1));
      p.Bold = rs.bold ? -1 : 0; p.Italic = rs.italic ? -1 : 0;
      const w = Math.max(0, rs.outlineWidth) * (head.playResY / 720);
      if (rs.background === 'box') { p.BorderStyle = 3; p.BackColour = libassColour(rs.boxColor || '#000000', rs.bgOpacity * op); p.Outline = Math.max(1, w); p.Shadow = 0; }
      else { p.BorderStyle = 1; p.Outline = w; p.Shadow = rs.background === 'shadow' ? Math.round((head.playResY / 720) * (rs.shadow ?? 1.4) * 1.43 * 10) / 10 : 0; p.BackColour = libassColour('#000000', 0.6 * op); }      // (The alignment chosen on the appearance bar — left or right; centre leaves the file's —, the bottom row kept.)
      if (bottom && rs.align && rs.align !== 'center') { const a = rs.align === 'left' ? 1 : 3; if (a !== s.alignment) p.Alignment = a; }
    }
    const mv = bottom ? Math.round(Math.max(s.marginV + rise, clear)) : s.marginV; if (mv !== s.marginV) p.MarginV = mv;
    if (Object.keys(p).length) out[s.name] = p;
  }
  return out;
}
/** mpv's options for the same choices (Android, and mpv on a computer): the size as sub-scale, the
 *  colours with their opacity as #AARRGGBB, the box or shadow, the sound descriptions filter, and how ASS takes them
 *  (the mode as mpv's sub-ass-override; mpv cannot spare the signs with «force»). `assScale`: «Normalize embedded
 *  subtitle size» (assHeader.ts) — the styled track's own scale, mpv's «scale» with it (0.2–6). Re-sent on every change. */
export function mpvSubProps(rs: ReaderStyle, mode: import('./subPrefs').AssMode, o: { sdh: boolean; assScale?: number | null }): [string, string | number | boolean][] {
  const col = (hex: string, a = 1) => { const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim()); return `#${Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, '0').toUpperCase()}${(m ? m[1] : 'FFFFFF').toUpperCase()}`; };
  const box = rs.background === 'box'; const op = rs.opacity ?? 1;
  return [
    ['sub-scale', o.assScale != null ? Math.round(Math.min(6, Math.max(0.2, o.assScale)) * 1000) / 1000 : Math.min(4, Math.max(0.4, rs.size / 100))], ['sub-color', col(rs.color, op * (rs.colorAlpha ?? 1))], ['sub-border-color', col(rs.outline, op * (rs.outlineAlpha ?? 1))], ['sub-border-size', Math.max(0, rs.outlineWidth)],
    ['sub-back-color', box ? col(rs.boxColor || '#000000', rs.bgOpacity * op) : '#00000000'], ['sub-border-style', box ? 'background-box' : 'outline-and-shadow'], ['sub-shadow-offset', rs.background === 'shadow' ? Math.round(Math.max(0, Math.min(20, rs.shadow ?? 1.4)) * 100) / 100 : 0],
    // (REX: the lines justified — styled tracks too while a side is chosen —, and «Scale by window», the second's too.)
    ['sub-justify', rs.justify ?? 'auto'], ['sub-ass-justify', !!rs.justify && rs.justify !== 'auto'],
    ...(rs.scaleByWindow === undefined ? [] : (['sub-scale-by-window', 'sub-use-margins', 'secondary-sub-scale-by-window', 'secondary-sub-use-margins'] as const).map((k): [string, boolean] => [k, k.endsWith('scale-by-window') ? true : rs.scaleByWindow!])),
    ['sub-bold', rs.bold ? 'yes' : 'no'], ['sub-italic', rs.italic ? 'yes' : 'no'], ['sub-filter-sdh', o.sdh], ['sub-filter-sdh-harder', false],
    ['sub-ass-override', o.assScale != null ? 'scale' : mode],
  ];
}
