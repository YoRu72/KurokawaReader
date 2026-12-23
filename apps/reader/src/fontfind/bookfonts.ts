// A text book's fonts: what its styles ask for, which of those it does not bring (or brings in a file nobody can read),
// and a font put into the page under the name the book asks by, so that its own styles draw with it.
import { epubStyles } from '../formats/epub';
import { normFamily } from '../../../../shared/font-ts/normalise';
import { fontsInCss, isFontFile, worthFinding } from './cssfonts';
import type { OpenBook } from './open';
import type { Lack } from './missing';

const LETTERS = 90;
/** A piece of the text a rule draws, or of the book. */
function textOf(root: HTMLElement, selectors: string[]): string {
  const inBook = [...root.querySelectorAll<HTMLElement>('.kr-content')];
  for (const sel of selectors.flatMap((s) => s.split(',')).slice(0, 24)) {
    const own = sel.trim().replace(/^(html|body)\b\s*/i, ''); if (!own) continue;
    for (const c of inBook) { try { for (const el of c.querySelectorAll<HTMLElement>(own)) { const x = el.textContent?.replace(/\s+/g, ' ').trim(); if (x && x.length > 1) return cut(x); } } catch { break; /* a rule the page cannot read */ } }
  }
  return selectors.some((s) => /(^|[\s,])(html|body|p|div|\*)\b/i.test(s)) ? sampleOfBook(root) : '';
}
const cut = (s: string): string => { if (s.length <= LETTERS) return s; const x = s.slice(0, LETTERS); const at = x.lastIndexOf(' '); return at > 30 ? x.slice(0, at) : x; };
/** The line being read (the first paragraph on the screen), else the book's first: what the samples are written in. */
export function sampleOfBook(root: HTMLElement, fits: (s: string) => boolean = () => true): string {
  const ps = [...root.querySelectorAll<HTMLElement>('.kr-content p, .kr-content h1, .kr-content h2, .kr-content li')]; let first = '';
  for (const p of ps) { const x = p.textContent?.replace(/\s+/g, ' ').trim() ?? ''; if (x.length < 12 || !fits(x)) continue; first ||= x; const r = p.getBoundingClientRect(); if (r.bottom > 60 && r.top < innerHeight && r.height) return cut(x); if (r.top > innerHeight * 3) break; }
  return cut(first);
}

/** Whether the device draws this name itself (an installed font): its letters are not as wide as the stand-ins'. */
export function installed(family: string): boolean {
  const c = document.createElement('canvas').getContext('2d'); if (!c) return false; const q = `"${family.replace(/["\\]/g, '')}"`; const line = 'mmMwWil10 أبجد هوز 漢字';
  return ['monospace', 'serif'].every((g) => { c.font = `40px ${g}`; const w = c.measureText(line).width; c.font = `40px ${q}, ${g}`; return Math.abs(c.measureText(line).width - w) > 0.5; });
}
/** In the app's own styles, or in the page; one the book's styles bring (`brought`) only when its file was read: a face
 *  whose file is not there stands in that list all the same. */
const drawnHere = (family: string, brought: boolean): boolean => { const n = normFamily(family); return [...document.fonts].some((f) => !own.has(f) && (!brought || f.status === 'loaded') && normFamily(f.family.replace(/^['"]|['"]$/g, '')) === n && !/^(KR-|kf-|XF-)/.test(f.family.replace(/^['"]/, ''))); };

/** The fonts the open book's styles ask for and do not find. */
export async function lacksOf(b: OpenBook): Promise<Lack[]> {
  const out = new Map<string, Lack>();
  for (const book of b.books) {
    if (book.format !== 'epub') continue; const file = await b.file(book); if (!file) continue; const s = await epubStyles(file, book.id).catch(() => null); if (!s) continue;
    const good = new Set<string>(); const said = new Set<string>(); const bad = new Set<string>(); const asked = new Map<string, { family: string; selectors: string[] }>();
    for (const css of s.css) {
      const { faces, asked: a } = fontsInCss(css.text);
      for (const f of faces) { const k = normFamily(f.family); said.add(k); if (good.has(k)) continue; let ok = false; for (const src of f.src) { const bytes = await s.read(css.path, src).catch(() => null); if (bytes && isFontFile(bytes)) { ok = true; break; } if (bytes) bad.add(k); } if (ok) good.add(k); }
      for (const x of a) { const k = normFamily(x.family); const had = asked.get(k); if (had) had.selectors.push(...x.selectors); else asked.set(k, { family: x.family, selectors: [...x.selectors] }); }
    }
    for (const [k, x] of asked) {
      if (!k || good.has(k) || out.has(k) || !worthFinding(x.family) || drawnHere(x.family, said.has(k)) || installed(x.family)) continue;
      const sample = textOf(b.root, x.selectors);
      out.set(k, { key: k, name: x.family, sample, ...(bad.has(k) ? { locked: true } : {}) });
    }
  }
  // (What the reader sees first: the names that draw text here.)
  return [...out.values()].sort((x, y) => Number(!!y.sample) - Number(!!x.sample));
}

/* ---------- put into the page under the book's own name ---------- */
export interface Face { data: ArrayBuffer | string; weight?: string; italic?: boolean; range?: string }
const own = new Set<FontFace>(); const under = new Map<string, FontFace[]>();
const ARABIC = 'U+0600-06FF, U+0750-077F, U+0870-08FF, U+200C-200F, U+FB50-FDFF, U+FE70-FEFF';
export async function wearAs(name: string, faces: Face[]): Promise<boolean> {
  takeOff(name); const l: FontFace[] = [];
  for (const f of faces) { try { const x = new FontFace(name, f.data, { ...(f.weight ? { weight: f.weight } : {}), ...(f.italic ? { style: 'italic' } : {}), ...(f.range ? { unicodeRange: f.range } : {}) }); await x.load(); own.add(x); document.fonts.add(x); l.push(x); } catch { /* not drawn: the next one */ } }
  if (l.length) under.set(name, l); return l.length > 0;
}
export function takeOff(name?: string): void { for (const k of name === undefined ? [...under.keys()] : [name]) { for (const f of under.get(k) ?? []) { document.fonts.delete(f); own.delete(f); } under.delete(k); } }
/** The app's own Arabic page font under that name, for its Arabic letters: a name nobody has leaves them to whatever the
 *  device would draw. */
export async function standIn(name: string): Promise<boolean> {
  for (const sheet of document.styleSheets) {
    let rules: CSSRuleList; try { rules = sheet.cssRules; } catch { continue; }
    for (const r of rules) if (r instanceof CSSFontFaceRule && /Uthman TN1/.test(r.style.getPropertyValue('font-family'))) {
      const url = /url\(\s*["']?([^"')]+)/.exec(r.style.getPropertyValue('src'))?.[1]; if (url) return wearAs(name, [{ data: `url("${new URL(url, sheet.href ?? document.baseURI).href}")`, range: ARABIC }]);
    }
  }
  return false;
}
