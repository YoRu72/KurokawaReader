// The library's order and filters, remembered per profile: by when added, by title, by year, by rating (when the title
// has one; those without go last); kept to a type, to watched or not, to one collection; and the toolbar's words.
import { pk } from './profiles';
import { fold } from '../util/arNorm';

export type LibSort = 'recent' | 'title' | 'year' | 'rating';
export type LibType = 'all' | 'series' | 'movie';
export type LibWatched = 'all' | 'watched' | 'unwatched';
export interface LibViewPrefs { sort: LibSort; type: LibType; watched: LibWatched; col: string }
export const LIB_DEFAULT: LibViewPrefs = { sort: 'recent', type: 'all', watched: 'all', col: '' };
const key = (): string => pk('kt.lib.view');
export function libView(): LibViewPrefs {
  try {
    const j = JSON.parse(localStorage.getItem(key()) ?? 'null') as Partial<LibViewPrefs> | null; if (!j) return { ...LIB_DEFAULT };
    return { sort: (['recent', 'title', 'year', 'rating'] as const).includes(j.sort as LibSort) ? j.sort! : 'recent', type: (['all', 'series', 'movie'] as const).includes(j.type as LibType) ? j.type! : 'all', watched: (['all', 'watched', 'unwatched'] as const).includes(j.watched as LibWatched) ? j.watched! : 'all', col: typeof j.col === 'string' ? j.col.slice(0, 40) : '' };
  } catch { return { ...LIB_DEFAULT }; }
}
export function setLibView(p: Partial<LibViewPrefs>): LibViewPrefs { const n = { ...libView(), ...p }; try { localStorage.setItem(key(), JSON.stringify(n)); } catch { /* full */ } return n; }

export interface LibItem { id: string; type: 'series' | 'movie'; name: string; year?: string; rating?: string; added: number }
const yearOf = (x: LibItem): number => Number(/\d{4}/.exec(x.year ?? '')?.[0] ?? 0);
const rateOf = (x: LibItem): number => { const n = Number(x.rating); return Number.isFinite(n) && n > 0 ? n : -1; };
/** The titles kept by the filters, in the order chosen. `watched(id)`: seen; `inCol(id)`: in the collection chosen. */
export function libShown<T extends LibItem>(items: T[], v: LibViewPrefs, o: { watched: (x: T) => boolean; inCol?: (x: T) => boolean; q?: string; collator?: Intl.Collator }): T[] {
  const q = fold(o.q ?? '');
  const kept = items.filter((x) => (v.type === 'all' || x.type === v.type) && (v.watched === 'all' || o.watched(x) === (v.watched === 'watched')) && (!v.col || !o.inCol || o.inCol(x)) && (!q || fold(x.name).includes(q)));
  const c = o.collator ?? new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
  const by: Record<LibSort, (a: T, b: T) => number> = {
    recent: (a, b) => b.added - a.added,
    title: (a, b) => c.compare(a.name, b.name),
    year: (a, b) => (yearOf(b) || -1) - (yearOf(a) || -1) || c.compare(a.name, b.name),
    rating: (a, b) => rateOf(b) - rateOf(a) || c.compare(a.name, b.name),
  };
  return [...kept].sort(by[v.sort]);
}
