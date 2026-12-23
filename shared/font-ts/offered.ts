// What a source's answer offers: every font it names, readable, with what the answer says of it (weights, scripts,
// licence, size, kind) where it is a list of entries. Read with the source's own definition (match.ts tapNames), so a
// source needs nothing more to be searched. Pure; tests/fontnetsearch.cjs.
import { tapNames } from './match';
import { isBlocked, normFamily, weightOf } from './normalise';
import type { Script, SourceDef } from './source';

/** What is said of a family in a list. */
export interface About { weights?: number[]; italic?: boolean; /** Faces, when only their number is said. */ faces?: number; scripts?: Script[]; licence?: string; category?: string; size?: number }
/** `apart`: in the list of a catalogue's keeper, but not the catalogue's own (its other copies lack it). */
export interface Offered extends About { name: string; apart?: true; /** (In a kept list) its words made plain and its keys (match.ts matchKeys), so a list of thousands is searched at once. */ w?: string; k?: string[] }
/** A name's words as compared with what is typed: small letters, no marks, one way of writing each Arabic letter. */
export const plainWord = (s: string): string => s.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[أإآٱ]/g, 'ا').replace(/[ىی]/g, 'ي').replace(/ة/g, 'ه').replace(/ک/g, 'ك');
export const wordsOf = (s: string): string[] => plainWord(s.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
const JUNK = /\b(free|download(?:s|ed)?|fonts?|typeface|webfont|ttf|otf|zip)\b|字体|字體|下载|下載|免费|フォント|無料|ダウンロード|폰트|무료|글꼴|다운로드|تحميل|خطوط/gi;
/** A name fit to be read: tags, entities and «… font download» taken off; an address's «open-sans» as «Open Sans».
 *  Null: nothing that names a font. */
export function readable(raw: string): string | null {
  let s = raw.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;|&rsquo;/g, '’').replace(/&[a-z]+;|&#\d+;/gi, ' '); try { if (/%[0-9a-f]{2}/i.test(s)) s = decodeURIComponent(s); } catch { /* as it is */ }
  const slug = /^[a-z0-9]+([-_][a-z0-9]+)*$/.test(s.trim()); s = s.replace(JUNK, ' ').replace(/[\s|–—:»«"“”]+$|^[\s|–—:»«"“”]+/g, ' ');
  if (slug) s = s.replace(/[-_]+/g, ' ').replace(/(^|\s)[a-z]/g, (c) => c.toUpperCase());
  s = s.replace(/_/g, (c, i: number) => (i > 0 && i <= 4 ? c : ' ')).replace(/\s+/g, ' ').replace(/^[-.\s]+|[-.\s]+$/g, '').trim();
  return s.length > 1 && s.length <= 60 && /\p{L}/u.test(s) && normFamily(s) ? s : null;
}
/** Of the ways one entry is named, the one to show: with spaces and capitals before an address's or a file's. */
export function bestName(names: string[]): string | null {
  let best: string | null = null, top = -1;
  for (const [i, n] of names.entries()) { const r = readable(n); if (!r) continue; const s = (/\s/.test(r) && !/[-_]/.test(n) ? 2 : 0) + (/\p{Lu}/u.test(n) || /[^\x20-\x7e]/.test(n) ? 1 : 0) - i * 0.1; if (s > top) { top = s; best = r; } }
  return best;
}

const NAME_KEYS = ['family', 'family_name', 'familyName', 'name', 'title', 'displayName'];
const nameOf = (o: Obj): string | null => { for (const k of NAME_KEYS) { const v = o[k]; if (typeof v === 'string' && v.trim()) return v; if (isObj(v) && typeof v.rendered === 'string') return v.rendered; } return null; };
const SUBSET: Record<string, Script> = { arabic: 'arabic', persian: 'arabic', urdu: 'arabic', latin: 'latin', cyrillic: 'cyrillic', greek: 'greek', hebrew: 'hebrew', thai: 'thai', japanese: 'cjk', korean: 'cjk', 'chinese-simplified': 'cjk', 'chinese-traditional': 'cjk', 'chinese-hongkong': 'cjk', devanagari: 'indic', bengali: 'indic', tamil: 'indic', telugu: 'indic', gujarati: 'indic', gurmukhi: 'indic', kannada: 'indic', malayalam: 'indic', sinhala: 'indic' };
const strs = (x: unknown): string[] => (Array.isArray(x) ? x.flatMap((y) => (typeof y === 'string' || typeof y === 'number' ? [String(y)] : isObj(y) ? [String(nameOf(y) ?? y.id ?? y.style ?? '')] : [])) : isObj(x) ? Object.keys(x) : typeof x === 'string' ? x.split(/[,|]/) : []).map((s) => s.trim()).filter(Boolean);
/** What an entry of a list says of its font. */
export function aboutOf(o: Obj): About {
  const out: About = {}; const ws = new Set<number>(); let italic = false; let faces = 0;
  for (const k of ['weights', 'variants', 'styles', 'fonts']) {
    const l = strs(o[k]); if (k !== 'weights') faces = Math.max(faces, l.length);
    for (const s of l) { const n = Number(/^(\d00)/.exec(s)?.[1] ?? 0); if (n) ws.add(n); else if (/^(regular|normal|italic|oblique|book|roman)$/i.test(s)) { if (k !== 'styles' || l.length > 2 || !o.weights) ws.add(400); } else { const w = weightOf(`x ${s}`); if (w) ws.add(w); } if (/italic|oblique/i.test(s)) italic = true; }
  }
  if (ws.size) out.weights = [...ws].sort((a, b) => a - b); if (italic) out.italic = true;
  const n = Number(o.font_count ?? o.family_count ?? o.styles_count ?? 0); if (n > 0) out.faces = n; else if (faces > 1) out.faces = faces;
  const sc = new Set<Script>(); for (const k of ['subsets', 'scripts', 'script', 'languages']) for (const s of strs(o[k])) { const x = SUBSET[s.toLowerCase().replace(/-ext$/, '')]; if (x) sc.add(x); } if (sc.size) out.scripts = [...sc];
  const l = o.license ?? o.licence ?? o.license_type ?? o.licenseType; const lic = typeof l === 'string' ? l : isObj(l) ? nameOf(l) ?? String(l.type ?? '') : ''; if (lic.trim()) out.licence = lic.trim().slice(0, 80);
  const c = o.category ?? o.classification; if (typeof c === 'string' && c.trim()) out.category = c.trim().slice(0, 40);
  const z = Number(o.size ?? o.file_size ?? o.fileSize ?? o.filesize ?? 0); if (z > 1000 && z < 1e9) out.size = Math.round(z);
  return out;
}
/** Every entry with a name in a JSON answer, however it is wrapped (at most a few thousand). */
export function entriesOf(body: string, max = 6000): { name: string; o: Obj }[] {
  let j: unknown; try { j = JSON.parse(body.replace(/^\)\]\}'\s*/, '')); } catch { return []; } const out: { name: string; o: Obj }[] = [];
  const walk = (x: unknown, depth: number): void => {
    if (out.length >= max || depth > 5) return; if (Array.isArray(x)) { for (const y of x) walk(y, depth + 1); return; } if (!isObj(x)) return;
    const n = nameOf(x); if (n) out.push({ name: n, o: x }); for (const v of Object.values(x)) if (Array.isArray(v) || (isObj(v) && depth < 3)) walk(v, depth + 1);
  };
  walk(j, 0); return out;
}
/** A whole list's families (sources' `all`): its entries only, not what is inside them. */
export function wholeList(body: string): Offered[] {
  let j: unknown; try { j = JSON.parse(body); } catch { return []; } const l = Array.isArray(j) ? j : isObj(j) ? Object.values(j).find((v) => Array.isArray(v) && v.some((y) => isObj(y) && nameOf(y))) : null; const out: Offered[] = [];
  for (const x of Array.isArray(l) ? l : []) { if (!isObj(x)) continue; const n = nameOf(x); const name = n ? readable(n) ?? n.trim() : ''; if (name && normFamily(name) && !isBlocked(name)) out.push({ name, ...aboutOf(x), ...(x.type === 'other' ? { apart: true as const } : {}) }); }
  return out;
}

/** What one answer of a source offers for `query`: the fonts it names (the user's never-drawn ones left out). `more`:
 *  it named none and sends to another address; `itself`: it hands over the font asked for by that very name. */
export function offeredIn(def: SourceDef, a: { status: number; body: string }, query: string, n: number, url: string): { fonts: Offered[]; more?: string; itself?: boolean } {
  const groups: string[][] = []; const on = (ns: string[]): void => { groups.push(ns); };
  if (def.kind === 'index') { try { tapNames(on, () => def.step(a, query, n, url, query)); } catch { /* not its usual answer */ } }
  else if (def.kind === 'catalogue') { for (const e of entriesOf(a.body)) groups.push([e.name]); }
  else { try { tapNames(on, () => def.pickResult(a.body, query, url)); } catch { /* as above */ } }
  const about = new Map<string, About>(); if (/^\s*(?:\)\]\}'\s*)?[[{]/.test(a.body)) for (const e of entriesOf(a.body)) { const k = normFamily(e.name); if (k && !about.has(k)) about.set(k, aboutOf(e.o)); }
  const seen = new Map<string, Offered>();
  for (const g of groups) {
    const name = bestName(g); if (!name || g.some(isBlocked) || isBlocked(name)) continue; const k = normFamily(name); const w = weightOf(name); const had = seen.get(k);
    if (had) { if (w && !about.has(k)) had.weights = [...new Set([...(had.weights ?? []), w])].sort((x, y) => x - y); continue; }
    seen.set(k, { name, ...(w && !about.has(k) ? { weights: [w] } : {}), ...about.get(k) });
  }
  const fonts = [...seen.values()]; if (def.kind !== 'index') return { fonts };
  let s: ReturnType<typeof def.step> = null; try { s = def.step(a, query, n, url, query); } catch { s = null; }
  return s && 'files' in s ? { fonts, itself: true } : s && !fonts.length ? { fonts, more: s.next } : { fonts };
}
