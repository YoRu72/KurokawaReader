// Which extensions were seen to carry a group the reader starred: whom.ts asks them right after those he pinned. Learned from
// the chapter lists that come in anyway — nobody is asked for it — and from the list on the screen when he stars a group
// there. (Kept beside the caches: it is learned again by itself.)
import { groupsIn } from '../releases/groups';
import { favouriteNames, placeOf } from '../releases/favourites';
import type { ChapterRow } from './types';

const KEY = 'kt.cache.manga.carriers', SOURCES = 300, EACH = 12;
type Book = Record<string, string[]>;
let book: { raw: string | null; of: Book } | null = null;
function read(): Book { let raw: string | null = null; try { raw = localStorage.getItem(KEY); } catch { /* no storage */ } if (book?.raw !== raw || !book) { let of: Book = {}; try { const x = JSON.parse(raw ?? '{}') as unknown; if (x && typeof x === 'object' && !Array.isArray(x)) of = Object.fromEntries(Object.entries(x).filter((e): e is [string, string[]] => Array.isArray(e[1]) && e[1].every((g) => typeof g === 'string'))); } catch { /* begun anew */ } book = { raw, of }; } return book.of; }
/** What a work's chapters say of the extensions they are at. */
export function noteCarriers(rows: readonly Pick<ChapterRow, 'releases'>[]): void {
  if (!favouriteNames('manga').length) return; const place = placeOf('manga'), was = read(), news: Book = {};
  for (const r of rows) for (const x of r.releases) if (x.groups.length && place(x.groups) < Infinity) for (const g of x.groups.flatMap(groupsIn)) if (place([g]) < Infinity) for (const p of x.places) { const had = news[p.sourceId] ?? was[p.sourceId] ?? []; if (!had.includes(g)) news[p.sourceId] = [g, ...had].slice(0, EACH); }
  if (!Object.keys(news).length) return; const of = Object.fromEntries([...Object.entries(news), ...Object.entries(was).filter(([id]) => !news[id])].slice(0, SOURCES)), raw = JSON.stringify(of);
  book = { raw, of }; try { localStorage.setItem(KEY, raw); } catch { /* full: known until the app is closed */ }
}
/** Whether this one is known to carry a group that is starred now. */
export function carries(): (id: string) => boolean { if (!favouriteNames('manga').length) return () => false; const place = placeOf('manga'), of = read(); return (id) => !!of[id] && place(of[id]) < Infinity; }
