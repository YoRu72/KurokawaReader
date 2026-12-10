// The face a styled subtitle's missing fonts are drawn in — and, with «Never use system fonts for subtitles» on (off by
// default), the fonts only the device's system has: the user's chosen subtitle font when it has the text's letters,
// else for Arabic-script text the main Arabic font (Bahij Nassim) when the device has it, else the app's own Uthman Taha
// Naskh meanwhile; for any other script the app's own Inter. Never an installed system font, never the renderer's own guess.
import { getPrefs } from './prefs';
import { UTHMAN_SUB_FONT, PLACEHOLDER_AR } from './fontResolve';
import { covers, sampleOf } from './fontCover';

/** The rule: off (system fonts allowed) unless the user turned it on. */
export const noSystemFonts = (): boolean => getPrefs().subNoSystemFonts === true;
/** A subtitle's dialogue text split by script (Arabic-script lines, the others). */
export function scriptTexts(ass: string): { ar: string; other: string } {
  const ar: string[] = [], other: string[] = [];
  for (const l of ass.split('\n')) if (/^Dialogue:/i.test(l)) { const t = l.split(',').slice(9).join(','); (arabicLine(t) ? ar : other).push(t); }
  return { ar: ar.join(' ').slice(0, 20000), other: other.join(' ').slice(0, 20000) };
}
/** The text a subtitle draws (its dialogue lines' text), for the script check. */
export const dialogueText = (ass: string): string => ass.split('\n').filter((l) => /^Dialogue:/i.test(l)).map((l) => l.split(',').slice(9).join(',')).join(' ').slice(0, 20000);
export const LATIN_DEFAULT = 'Inter';
/** The CJK face bundled with the app (scripts/fetch-fonts.mjs, put in mpv's fonts folder at start). */
export const CJK_DEFAULT = 'Noto Sans JP';

export interface FallbackFace { family: string; ref: 'bundled' | 'latin' | 'cjk' | string }
/** Pure: the family chosen from what is there. `have`: a family's font reference among the app's fonts and the user's
 *  folder (null when absent); `bytes`: its bytes for the letters check (null: not known, taken). */
export async function pickFallback(text: string, o: { userFont: string; /** The main Arabic font wanted (its switch on). */ main?: boolean; have: (family: string) => Promise<string | null>; bytes: (ref: string) => Promise<Uint8Array | null>; /** Noto Sans JP is here (bundled, seeded). */ cjk?: boolean }): Promise<FallbackFace> {
  const cps = sampleOf(text, 40); const arabic = arabicLine(text);
  if (o.userFont) { const ref = await o.have(o.userFont).catch(() => null); if (ref) { const b = await o.bytes(ref).catch(() => null); if (!b || covers(b, cps) !== false) return { family: o.userFont, ref }; } }
  if (arabic) {
    if (o.main !== false) for (const ph of PLACEHOLDER_AR) { const ref = await o.have(ph).catch(() => null); if (ref) return { family: ph, ref }; }
    return { family: UTHMAN_SUB_FONT, ref: 'bundled' };
  }
  // (Chinese, Japanese or Korean text with no face of its own: the bundled Noto Sans JP, when it is here — Inter has none of it.)
  if (o.cjk && cjkLine(text)) return { family: CJK_DEFAULT, ref: 'cjk' };
  return { family: LATIN_DEFAULT, ref: 'latin' };
}
/** Whether a line's letters are mostly Chinese, Japanese or Korean (counted, against Latin letters). */
export const cjkLine = (text: string): boolean => { const s = text.replace(/\{[^}]*\}/g, ''); const c = (s.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff\uff66-\uff9f]/g) ?? []).length; const l = (s.match(/[A-Za-zÀ-ɏ]/g) ?? []).length; return c > 0 && c >= l; };
/** Whether a line's letters are mostly Arabic-script (counted, not distinct). */
export const arabicLine = (text: string): boolean => { const s = text.replace(/\{[^}]*\}/g, ''); const a = (s.match(/[؀-ۿݐ-ݿﭐ-﻿]/g) ?? []).length; const l = (s.match(/[A-Za-zÀ-ɏ]/g) ?? []).length; return a > 0 && a >= l; };
/** Each dialogue line whose style's font is missing (`missing`, any case) begins with the face for its own script —
 *  the renderer has one fallback family and no letter fallback of its own, so an Arabic file's Latin lines (songs,
 *  signs) would lose their letters in an Arabic-only face, and the other way round. The line's own \fn tags still win. */
export function lineFaces(ass: string, missing: string[], face: (arabic: boolean) => string): string {
  const miss = new Set(missing.map((x) => x.trim().replace(/^@/, '').trim().toLowerCase())); if (!miss.size) return ass;
  const styleFont = new Map<string, string>(); let sFmt: string[] = []; let eFmt: string[] = []; let sec = '';
  return ass.split('\n').map((raw) => {
    const line = raw.replace(/\r$/, ''); const m = /^\s*\[(.+)\]\s*$/.exec(line); if (m) { sec = m[1].toLowerCase(); return raw; }
    if (/^Format:/i.test(line)) { const f = line.slice(7).split(',').map((x) => x.trim().toLowerCase()); if (sec.includes('style')) sFmt = f; else if (sec === 'events') eFmt = f; return raw; }
    if (/^Style:/i.test(line)) { const p = line.slice(6).split(','); const ni = Math.max(0, sFmt.indexOf('name')); const fi = sFmt.indexOf('fontname'); styleFont.set((p[ni] ?? '').trim().toLowerCase(), (p[fi >= 0 ? fi : 1] ?? '').trim().replace(/^@/, '').trim().toLowerCase()); return raw; }
    if (!/^Dialogue:/i.test(line)) return raw;
    const fmt = eFmt.length ? eFmt : ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'];
    const head = line.slice(line.indexOf(':') + 1); const parts = head.split(','); const ti = fmt.indexOf('text'); if (ti < 0 || parts.length <= ti) return raw;
    const style = (parts[Math.max(0, fmt.indexOf('style'))] ?? '').trim().replace(/^\*/, '').toLowerCase(); const font = styleFont.get(style) ?? styleFont.get('default') ?? '';
    if (!miss.has(font)) return raw;
    const text = parts.slice(ti).join(','); const fam = face(arabicLine(text)).replace(/[{}\\]/g, '');
    return `Dialogue:${parts.slice(0, ti).join(',')},{\\fn${fam}}${text}${raw.endsWith('\r') ? '\r' : ''}`;
  }).join('\n');
}
/** Each style whose font is missing (`missing`, any case) → the face for its lines' script (the renderer has one
 *  fallback family and no letter fallback of its own: an Arabic file's Latin songs and signs would lose their letters
 *  in an Arabic-only face, and the other way round). Handed to assStyle.ts stylePatches. */
export function styleFaces(ass: string, missing: string[], face: (arabic: boolean) => string): Record<string, string> {
  const miss = new Set(missing.map((x) => x.trim().replace(/^@/, '').trim().toLowerCase())); const out: Record<string, string> = {}; if (!miss.size) return out;
  const fonts = new Map<string, string>(); const text = new Map<string, string[]>(); let sFmt: string[] = []; let eFmt: string[] = []; let sec = '';
  for (const raw of ass.split('\n')) {
    const line = raw.replace(/\r$/, ''); const m = /^\s*\[(.+)\]\s*$/.exec(line); if (m) { sec = m[1].toLowerCase(); continue; }
    if (/^Format:/i.test(line)) { const f = line.slice(7).split(',').map((x) => x.trim().toLowerCase()); if (sec.includes('style')) sFmt = f; else if (sec === 'events') eFmt = f; continue; }
    if (/^Style:/i.test(line)) { const p = line.slice(6).split(','); const ni = Math.max(0, sFmt.indexOf('name')); const fi = sFmt.indexOf('fontname'); fonts.set((p[ni] ?? '').trim(), (p[fi >= 0 ? fi : 1] ?? '').trim().replace(/^@/, '').trim().toLowerCase()); continue; }
    if (!/^Dialogue:/i.test(line)) continue;
    const fmt = eFmt.length ? eFmt : ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'];
    const parts = line.slice(line.indexOf(':') + 1).split(','); const ti = fmt.indexOf('text'); if (ti < 0 || parts.length <= ti) continue;
    const st = (parts[Math.max(0, fmt.indexOf('style'))] ?? '').trim().replace(/^\*/, ''); const l = text.get(st) ?? []; if (l.length < 200) l.push(parts.slice(ti).join(',')); text.set(st, l);
  }
  for (const [name, font] of fonts) if (miss.has(font)) out[name] = face(arabicLine((text.get(name) ?? []).join(' '))).replace(/[,{}\\]/g, ' ');
  return out;
}
/** The app's fonts and the user's folder asked for a family (any case): its font reference. */
export async function haveFamily(family: string): Promise<string | null> {
  const F = await import('./fonts'); const k = family.trim().toLowerCase();
  const lib = (await F.library()).find((x) => x.families.some((n) => n.toLowerCase() === k)); if (lib) return `db:${lib.id}`;
  const ix = (await F.folderIndex().catch(() => null)) ?? []; const g = ix.find((x) => x.families.some((n) => n.toLowerCase() === k));
  return g ? `path:${g.path}` : null;
}
/** The fallback for this subtitle text, with the app's places. */
export async function fallbackFor(text: string): Promise<FallbackFace> {
  const FS = await import('./fontSources');
  return pickFallback(text, { userFont: getPrefs().subFont, main: getPrefs().subFontAutoGet !== false, have: haveFamily, bytes: (r) => FS.fontBytes(r), cjk: await FS.cjkSeeded() });
}
/** The fallback as a file for libass (clips, Capture, GIFs): its family, a file name and its bytes. A WOFF/WOFF2 font
 *  (which libass cannot read) gives way to the app's own for the script. */
export async function fallbackFile(text: string): Promise<{ family: string; name: string; bytes: Uint8Array }> {
  const FS = await import('./fontSources'); const fb = await fallbackFor(text);
  if (fb.ref !== 'bundled' && fb.ref !== 'latin') { const b = await FS.fontBytes(fb.ref).catch(() => null); if (b && b.length > 12 && !(b[0] === 0x77 && b[1] === 0x4f && b[2] === 0x46)) return { family: fb.family, name: `KT-Fallback-${fb.family.replace(/[^\w-]+/g, '_').slice(0, 40)}.ttf`, bytes: b }; }
  if (fb.ref === 'latin' || (fb.ref !== 'bundled' && !arabicLine(text))) return { family: LATIN_DEFAULT, name: FS.LATIN_FILE, bytes: await FS.latinFileBytes() };
  return { family: UTHMAN_SUB_FONT, name: FS.BUNDLED_FILE, bytes: await FS.bundledFileBytes() };
}
