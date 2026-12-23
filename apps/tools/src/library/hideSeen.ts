// «Hide what I have watched» (off by default, per profile): the films, series and anime already finished stay out of the
// home's rows of titles — popular, new, best rated, the season, the genres, the add-ons' catalogues — and of its hero.
// What is the reader's own (Continue watching, new episodes, the watchlist, collections, history), the film lists, the
// search and the «See all» pages show them as before. Finished is: a film marked seen; a series marked seen as a whole,
// or with every episode out by now seen, when the home has read its page; an anime Completed on the list. Started,
// paused and dropped titles stay. A row left short takes the next pages of its catalogue, and a ranked row keeps each
// title's own place.
import { layout, setLayout, type HomePage } from './homeLayout';
import { keyFor, activeId } from './profiles';
import { seen } from '../tv/library';
import { store } from '../anime/myLibrary';
import type { TvMeta } from '../tv/cinemeta';

/** A row with fewer titles left than this asks for more, this many pages at most. */
export const MIN_LEFT = 8; export const MORE_PAGES = 2;

export const hideSeenOn = (): boolean => !!layout().hideSeen;
/** The switch: the homes kept behind the page in front are drawn anew when they are opened again. */
export function setHideSeen(on: boolean): void { setLayout({ hideSeen: on }); window.dispatchEvent(new Event('kt:forget')); }

/* ---------- series seen to the last episode out (noted when the home reads a series' page) ---------- */
/** `n`: the episodes out then, all seen; `until`: when that stops being known (0: the series has ended). */
interface Note { n: number; until: number }
const NOTES = (): string => keyFor('kt.tv.doneSeries', activeId()); const DAY = 864e5; const NOTES_MAX = 400;
const read = <T>(k: string): T | null => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') as T | null; } catch { return null; } };
const notes = (): Record<string, Note> => { const j = read<Record<string, Note>>(NOTES()); return j && typeof j === 'object' ? j : {}; };
/** A series' page as just read: noted when every episode out by now is seen — until its next one airs, two weeks when no
 *  day is known, for good once the series has ended —, its note let go when not. Answers the series, to be used in passing. */
export function noteSeries<M extends Pick<TvMeta, 'id' | 'videos' | 'status'>>(m: M, now = Date.now()): M {
  const s = seen(); const eps = (m.videos ?? []).filter((v) => v.season > 0); const at = (r?: string): number => (r ? Date.parse(r) || 0 : 0);
  const out = eps.filter((v) => at(v.released) <= now); const all = notes(); const had = all[m.id];
  if (!out.length || !out.every((v) => s[`${m.id}:${v.season}:${v.episode}`])) { if (!had) return m; delete all[m.id]; }
  else {
    const next = Math.min(...eps.map((v) => at(v.released)).filter((x) => x > now));
    const until = Number.isFinite(next) ? next : /^\s*(ended|cancell?ed|finished|completed)/i.test(m.status ?? '') ? 0 : now + 14 * DAY;
    if (had && had.n === out.length && !!had.until === !!until && Math.abs(had.until - until) < DAY) return m;
    delete all[m.id]; all[m.id] = { n: out.length, until };
  }
  try { localStorage.setItem(NOTES(), JSON.stringify(Object.fromEntries(Object.entries(all).slice(-NOTES_MAX)))); } catch { /* full */ }
  return m;
}

/* ---------- what counts as finished ---------- */
/** Films and series, by their ids (the marks read once). */
export function tvDone(now = Date.now()): (x: { id: string }) => boolean {
  const s = seen(); const ns = notes(); const n = new Map<string, number>();
  for (const k of Object.keys(s)) { const [id, season] = k.split(':'); if (Number(season) > 0 && ns[id]) n.set(id, (n.get(id) ?? 0) + 1); }
  return ({ id }) => { if (s[id]) return true; const o = ns[id]; return !!o && (!o.until || o.until > now) && (n.get(id) ?? 0) >= o.n; };
}
interface AnimeLike { id: number; entry?: { status: string } }
/** Anime: the app's own list first (anime/myLibrary.ts: what the reader has with no account, and the newest word when
 *  there is one; a title there only for its files says nothing), else the account's list as the page has it. (As the
 *  list stands when asked: a change made after it is the next drawing's.) */
export function animeDone(): (a: AnimeLike) => boolean {
  const mine = new Map(Object.entries(store().items).map(([id, e]) => [Number(id), { status: e.status as string, src: e.src }]));
  return (a) => { const o = mine.get(a.id); return (o && o.src !== 'files' ? o.status : a.entry?.status ?? o?.status) === 'COMPLETED'; };
}

/* ---------- one drawing of a home ---------- */
// (Marked from a card's menu, a title keeps its place while the page is drawn again for its mark, and leaves with the
// page's next drawing: what was judged before the tap stands.)
interface Drawing { done: (x: never) => boolean; hold: boolean; changed: () => boolean }
const drawings = new Map<HomePage, Drawing>(); const AGAIN_MS = 2000; let again = 0;
/** The page is about to be drawn again because of a card's own menu. */
export const sameDrawing = (): void => { again = Date.now(); };
/** Asked once as a home is drawn: which titles it leaves out (none while the switch is off). */
export function leftOut(page: 'tv'): (x: { id: string }) => boolean;
export function leftOut(page: 'anime'): (x: AnimeLike) => boolean;
export function leftOut(page: HomePage): (x: never) => boolean {
  const had = drawings.get(page); const same = Date.now() - again < AGAIN_MS; again = 0;
  if (had && same) { had.hold = true; return had.done; }
  const hiding = hideSeenOn(); const judge = (page === 'tv' ? tvDone() : animeDone()) as (x: { id: string | number }) => boolean;
  const said = new Map<string | number, { x: { id: string | number }; v: boolean }>();
  const d: Drawing = { hold: false, done: ((x: { id: string | number }) => { const was = said.get(x.id); const v = d.hold && was ? was.v : judge(x); if (!was || was.v !== v) said.set(x.id, { x, v }); return hiding && v; }) as Drawing['done'],
    changed: () => { const now = (page === 'tv' ? tvDone() : animeDone()) as typeof judge; return [...said.values()].some(({ x, v }) => now(x) !== v); } };
  drawings.set(page, d); return d.done;
}
/** A home put away under the page opened from it and come back to (main.ts) stays as it was — but when one of its titles
 *  has been finished since, or is no longer: `again` fills it anew, for what it leaves out and for the marks on its
 *  cards. Answers how to stop. */
export function whenBack(page: HomePage, body: Element, again: () => void): () => void {
  let mine = drawings.get(page); const on = (): void => { if (body.isConnected && mine?.changed()) { again(); mine = drawings.get(page); } };
  window.addEventListener('kt:returned', on); return () => window.removeEventListener('kt:returned', on);
}

/** Of a tracking service's suggestions (views/trackRails.ts), those not left out; one with no IMDb id has no mark: it stays. */
export const suggested = <T extends { imdb?: string }>(l: T[], done: (x: { id: string }) => boolean): T[] => l.filter((x) => !x.imdb || !done({ id: x.imdb }));

/* ---------- rows left short, and places ---------- */
/** A catalogue's first titles and, while the switch leaves fewer than MIN_LEFT of them (`left`), those of its next pages
 *  (`next`: the first, the second), MORE_PAGES at most; a page that fails or brings nothing ends it. */
export async function enough<T extends { id: string | number }>(first: T[], left: (xs: T[]) => T[], next: (n: number) => Promise<T[]>): Promise<T[]> {
  let all = first; if (!hideSeenOn()) return all;
  for (let n = 1; n <= MORE_PAGES && left(all).length < MIN_LEFT; n++) {
    const had = new Set(all.map((x) => x.id)); const got = await next(n).catch(() => [] as T[]); if (!got.length) break;
    all = [...all, ...got.filter((x) => !had.has(x.id) && !!had.add(x.id))];
  }
  return all;
}
/** Each title's place in its list (from 0): a ranked row with titles left out keeps the numbers of the whole list. */
export const placesOf = (xs: { id: string | number }[]): Map<string | number, number> => new Map(xs.map((x, i) => [x.id, i]));
