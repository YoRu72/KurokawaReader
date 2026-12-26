import { inSeries, oneChapter, partKey, partNamed, partsOf, type Part } from './parts';
import type { EngineWork } from './engine';
import { langMatch } from './lang';
import { scriptOf, type Script } from './titles';
import type { Lang, SourceRef, Work } from './types';

declare module './types' {
  interface Work { parts?: Pick<Part, 'n' | 'names'>[] }
  interface WorkFacts { parts?: Work['parts'] }
  interface ChapterRow { sub?: string; piece?: true }
}
export interface PartsKnown { parts: readonly Pick<Part, 'n' | 'names'>[]; names: readonly string[] }
export const inParts = (w: Pick<Work, 'sourceRefs'>): boolean => w.sourceRefs.some((r) => r.part);
export function partsKnown(w: Pick<Work, 'titles' | 'synopses' | 'parts'>): PartsKnown | undefined {
  const l = partsOf(w.synopses), parts = l.length ? (l.some((p) => p.book) ? [] : l) : w.parts ?? []; return { parts, names: w.titles.filter((t) => t.kind === 'main').map((t) => t.text) };
}
export function partYears(w: Pick<Work, 'synopses'>): [number, number] | null {
  const ys = partsOf(w.synopses).flatMap((p) => { const y = /(?:19|20)\d\d/.exec(p.out ?? '')?.[0]; if (y) return [Number(y)]; const c = Number(/\b(?:C|Comiket |Comic Market )(\d{2,3})\b/i.exec(p.out ?? '')?.[1] ?? 0); return c >= 99 && c < 140 ? [2021 + Math.ceil((c - 99) / 2)] : c >= 60 && c <= 97 ? [2019 - Math.floor((97 - c) / 2)] : []; }); return ys.length ? [Math.min(...ys), Math.max(...ys)] : null;
}
export const partsKept = (w: Pick<Work, 'titles' | 'synopses' | 'parts' | 'sourceRefs'> & Partial<Pick<Work, 'authors'>>): Pick<Part, 'n' | 'names'>[] | undefined => (inParts(w) || (w.authors?.length && (partsKnown(w)?.parts.length ?? 0) > 1) ? partsKnown(w)?.parts.slice(0, 60).map((p) => ({ n: p.n, names: p.names.slice(0, 4).map((x) => x.slice(0, 200)) })) : undefined);
export const partOfRef = (r: Pick<SourceRef, 'part'>): { part?: number } => (r.part ? { part: r.part } : {});
export const workOfRef = (r: Pick<SourceRef, 'title'>): EngineWork | undefined => (r.title ? { title: r.title } : undefined);

const WRITTEN: [Lang, Script][] = [['ja', 'cjk'], ['zh', 'cjk'], ['ko', 'hangul'], ['ar', 'arabic'], ['ru', 'cyrillic'], ['uk', 'cyrillic']];
const KANA = /^(?:(?:([kgsztdpbcj])(?=\1|ch))?(?:[kgnhbpmr]y|sh|ch|ts|[kgsztdnhbpmyrwfjv])?[aeiouāīūēō]|n(?![aeiouy])'?)+$/i;
export const romaji = (s: string): boolean => { const w = s.match(/[\p{Script=Latin}']+/gu) ?? []; return w.length > 0 && w.filter((x) => KANA.test(x)).length >= w.length * 0.6; };
export const englishOf = (p: Pick<Part, 'names'>): string | undefined => p.names.find((x) => scriptOf(x) === 'latin' && !romaji(x));
export function partNames(p: Pick<Part, 'names'>, langs: readonly Lang[] = []): { title?: string; sub?: string } {
  const own = WRITTEN.find(([l]) => langs[0] && langMatch(langs[0], l) > 0)?.[1]; const title = (own && p.names.find((x) => scriptOf(x) === own)) ?? englishOf(p) ?? p.names[0]; if (!title) return {};
  const sub = p.names.find((x) => x !== title); return { title, ...(sub ? { sub } : {}) };
}
export function partSaid(title: string, of: PartsKnown): number | 'book' | null {
  const k = partKey(title), whole = new Set(of.names.map(partKey)); const s = inSeries(title); if (s?.gathered) return 'book';
  const named = partNamed(of.parts, title, of.names); if (named) return named.n; const one = oneChapter(title); if (one && whole.has(partKey(one.title))) return one.n;
  if (s?.n && whole.has(s.key) && !whole.has(k)) return s.n;
  const first = of.parts[0]; return whole.has(k) && first?.names.length && !first.names.some((x) => whole.has(partKey(x))) ? 'book' : null;
}

export interface PartRead { n: number | null; d: number | null; part: number | null; exact: number | null; after: number | null; at: number; slug: string; generic: boolean; extra: boolean; wholeVolume: boolean; season: boolean; volume?: string; range?: [number, number]; release: { title?: string; pages?: number } }
export interface PartList<R extends PartRead> { source: string; part?: number; title?: string; groups: readonly (readonly R[])[] }
export interface Placed { top: number; seasons: boolean }

const value = (r: PartRead): number | null => (r.exact ?? (r.n === null ? null : r.n + (r.d ?? 0) / 10 + (r.part ?? 0) / 100));
const plainly = (r: PartRead, n: number): void => { r.n = n; r.d = r.part = r.exact = r.after = null; r.at = 1e6; r.extra = r.wholeVolume = r.season = false; delete r.range; delete r.volume; };
function heads<R extends PartRead>(g: readonly R[]): { all: string[]; of: (r: R) => string } { const main = g.some((r) => !r.extra) ? g.filter((r) => !r.extra) : g; const of = (r: R): string => (r.range ? `r${r.range.join('-')}` : r.wholeVolume ? `v${r.volume}` : value(r) === null ? `x${r.slug}` : `n${value(r)}`); return { all: [...new Set(main.map(of))], of }; }
const middle = (l: number[]): number => (l.length ? [...l].sort((a, b) => a - b)[l.length >> 1] : 0);

export function placeParts<R extends PartRead>(lists: readonly PartList<R>[], of: PartsKnown = { parts: [], names: [] }): Placed {
  const held = lists.flatMap((l) => (l.part ? [l.part] : [])); const none = { top: 0, seasons: false }; if (!held.length) return none;
  const known = of.parts.at(-1)?.n ?? 0, top = Math.max(known, ...held);
  const others = lists.filter((l) => (l.part ?? 0) > 1), ahead = known > 1 && new Set(others.map((l) => l.part)).size > 1 && others.every((l) => l.groups.every((g) => heads(g).all.length <= 1)) ? 3 : 0;
  const numbers = (g: readonly R[]): number[] => g.flatMap((r) => (r.n !== null && !r.extra ? [r.n] : [])), counts = (p: number, g: readonly R[]): boolean => { const ns = numbers(g); return ns.length > 0 && heads(g).all.length > 1 && ((p === 1 && Math.max(...ns) > 1 && Math.max(...ns) <= known + ahead) || (p > 1 && Math.min(...ns) === p)); };
  const seasons = lists.some((l) => !!l.part && l.groups.some((g) => heads(g).all.length > 3 && !counts(l.part!, g)));
  if (seasons) { for (const l of lists) if (l.part) for (const g of l.groups) { const one = heads(g).all.length === 1; for (const r of g) { r.volume = String(l.part); r.season = true; if (r.wholeVolume || (one && r.n === null && !r.extra && !r.range)) { r.wholeVolume = false; r.n = 1; } } } return { top, seasons }; }

  const pages = new Map<number, number[]>(); let last = top;
  for (const l of lists) if (l.part) for (const g of l.groups) {
    const p = l.part, h = heads(g); if (counts(p, g)) { for (const r of g) delete r.volume; if (p === 1) last = Math.max(last, Math.floor(Math.max(...numbers(g)))); continue; }
    if (h.all.length <= 1) { for (const r of g) { if (r.extra && h.all[0] !== h.of(r)) after(r, p); else plainly(r, p); if (r.release.pages) pages.set(p, [...(pages.get(p) ?? []), r.release.pages]); } continue; }
    const main = g.filter((r) => h.all.includes(h.of(r))), ordered = [...new Set([...main].map((r, i) => ({ r, i })).sort((a, b) => (value(a.r) ?? 1e6) - (value(b.r) ?? 1e6) || b.i - a.i).map((x) => h.of(x.r)))];
    for (const r of g) { const i = ordered.indexOf(h.of(r)); if (i < 0) after(r, p); else { plainly(r, p); r.part = i + 1; } }
  }
  const usual = middle([...pages.values()].map(middle));
  for (const l of lists) if (!l.part) for (const g of l.groups) {
    const ns = new Set(g.flatMap((r) => (r.n === null ? [] : [r.n]))); for (const r of g) { const p = r.n === null && r.release.title ? partNamed(of.parts, r.release.title, of.names) : null; if (p && !ns.has(p.n)) plainly(r, p.n); }
    const h = heads(g); if (h.all.length !== 1 || g.some((r) => (r.n ?? 0) > 1 || r.range)) continue;
    const said = l.title ? partSaid(l.title, of) : null, size = middle(g.flatMap((r) => (r.release.pages ? [r.release.pages] : []))), other = lists.some((x) => x.source === l.source && x.part === 1);
    const book = said === 'book' ? !(size && usual && size < usual * 1.4) : typeof said === 'number' ? false : size && usual && top > 1 ? size > usual * 1.8 : other;
    for (const r of g) if (book && top > 1) { plainly(r, 1); r.n = null; r.range = [1, top]; } else if (h.of(r) === h.all[0]) plainly(r, typeof said === 'number' ? said : 1); else after(r, 1);
  }
  return { top: last, seasons };
}
function after(r: PartRead, p: number): void { r.after = p; r.at = p + 0.55; r.n = r.d = r.part = r.exact = null; delete r.volume; delete r.range; r.wholeVolume = r.season = false; r.generic = true; }
