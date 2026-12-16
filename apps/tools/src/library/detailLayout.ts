// The order of a title's page and the sections it hides (an anime's page, a film's or a series' page), per profile:
// «kt.detail.layout» through pk. The head (picture, name, actions) always stays first; a section the page has that the
// layout does not know yet takes its default place.
import { pk } from './profiles';

export type DetailPage = 'anime' | 'tv';
export interface DetailLayout { order: string[]; hidden: string[] }
const KEY = (): string => pk('kt.detail.layout');
const strs = (x: unknown): string[] => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string' && /^[a-z]{2,16}$/.test(s)).slice(0, 40) : []);
type All = Partial<Record<DetailPage, DetailLayout>>;
const all = (): All => { try { return (JSON.parse(localStorage.getItem(KEY()) ?? '{}') as All) ?? {}; } catch { return {}; } };
export function detailLayout(page: DetailPage): DetailLayout { const l = all()[page]; return { order: strs(l?.order), hidden: strs(l?.hidden) }; }
export function setDetailLayout(page: DetailPage, l: DetailLayout | null): void {
  const a = all(); if (l && (l.order.length || l.hidden.length)) a[page] = { order: strs(l.order), hidden: strs(l.hidden) }; else delete a[page];
  try { if (Object.keys(a).length) localStorage.setItem(KEY(), JSON.stringify(a)); else localStorage.removeItem(KEY()); } catch { /* full */ }
}
/** The keys in the profile's order: those it placed first (still on the page), then the rest in the page's own order. */
export function orderedKeys(available: string[], l: DetailLayout): string[] {
  const out = l.order.filter((k) => available.includes(k)); for (const k of available) if (!out.includes(k)) out.push(k); return out;
}
/** One section moved up (-1) or down (+1) among those available. */
export function moveKey(l: DetailLayout, available: string[], key: string, delta: -1 | 1): DetailLayout {
  const o = orderedKeys(available, l); const i = o.indexOf(key); const j = i + delta; if (i < 0 || j < 0 || j >= o.length) return l;
  [o[i], o[j]] = [o[j], o[i]]; return { ...l, order: o };
}
/** The page's sections as the profile wants them: ordered, the hidden left out, the absent (null) skipped. */
export function arrangeSections(page: DetailPage, sections: [string, HTMLElement | null][]): HTMLElement[] {
  const l = detailLayout(page); const m = new Map(sections); const hidden = new Set(l.hidden);
  return orderedKeys(sections.map(([k]) => k), l).filter((k) => !hidden.has(k)).map((k) => m.get(k)).filter((e): e is HTMLElement => !!e);
}
