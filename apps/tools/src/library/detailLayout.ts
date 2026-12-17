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
/** The keys in the profile's order. A section the layout does not know (new in the app, or one that came late — a
 *  service's card, the extra details) keeps its default place beside its neighbours: right after the section above it
 *  on the page's own order; those with no known section below them (the page's own last ones) at the end. */
export function orderedKeys(available: string[], l: DetailLayout): string[] {
  const out = l.order.filter((k) => available.includes(k)); const known = new Set(out);
  available.forEach((k, i) => {
    if (known.has(k)) return;
    if (i === 0 || !available.slice(i + 1).some((x) => known.has(x))) { if (i === 0) out.unshift(k); else out.push(k); return; }
    out.splice(out.indexOf(available[i - 1]) + 1, 0, k);
  });
  return out;
}
/** One section moved up (-1) or down (+1) among those shown (those this title has), on the page's whole order — so the
 *  sheet and the page agree, and a section this title lacks keeps the place the profile gave it. */
export function moveKey(l: DetailLayout, available: string[], key: string, delta: -1 | 1, shown: string[] = available): DetailLayout {
  const o = orderedKeys(available, l); const v = o.filter((k) => shown.includes(k)); const i = v.indexOf(key); const j = i + delta; if (i < 0 || j < 0 || j >= v.length) return l;
  const a = o.indexOf(v[i]); const b = o.indexOf(v[j]); [o[a], o[b]] = [o[b], o[a]]; return { ...l, order: o };
}
/** The page's sections as the profile wants them: ordered, the hidden left out, the absent (null) skipped. */
export function arrangeSections(page: DetailPage, sections: [string, HTMLElement | null][]): HTMLElement[] {
  const l = detailLayout(page); const m = new Map(sections); const hidden = new Set(l.hidden);
  return orderedKeys(sections.map(([k]) => k), l).filter((k) => !hidden.has(k)).map((k) => m.get(k)).filter((e): e is HTMLElement => !!e);
}
