// The library's shelf: categories, filters with three states (only these, not these, never mind), a sort for each
// category, search, badges and counts, and many works changed at once. Plain data in and out, so it is quick for
// thousands of works: names are folded and put in order once, not at every look.
// The rules are ported from Mihon's LibraryViewModel.kt, LibrarySort.kt and LibraryPreferences.kt
// (commit e432937015fd6a8ba91f9cfec4e1692e6a265c3c), Copyright © 2015 Javier Tomás, © 2024 Mihon Open Source Project,
// Apache License 2.0 (NOTICE.md). Changed: filters by type, status, language, tag and source are added.
import { hanForms } from './han';
import { fold } from '../util/arNorm';
import { mayKeep } from './gate';
import { choice, obj, oneOf, type LibraryChange } from './keep';
import { OLD_OTHER, TYPES, typeOfLang, type HomeType } from './kinds';
import type { WorkInfo } from './known';
import { shelfQuery, shelfSound } from './shelfSearch';
import type { Sounds } from './sound';
import { soundsOf } from './sound';
import { wordOf } from './tagFind';
import { tagName } from './tags';
import { inOneGo, wordsShown } from './policy';
import { shownTitle } from './titles';
import type { Lang, LibraryEntry, Work } from './types';

export type Tri = 1 | -1;
export type Three = Record<string, Tri>;
export const SORTS = ['title', 'chapters', 'lastRead', 'checked', 'unread', 'newest', 'found', 'added', 'score', 'mine', 'random'] as const;
export interface Sort { by: typeof SORTS[number]; desc: boolean }
/** As manga/library.ts keeps them, in their order. */
export interface Category { id: string; name: string }
export const FLAGS = ['downloaded', 'unread', 'started', 'bookmarked', 'finished', 'tracked', 'every'] as const;
export type Flag = typeof FLAGS[number];
/** `every`: works with an update interval of the reader's own. In a list, a work fits when it has any of those wanted and
 *  none of those left out; of tags it must have every one wanted. */
export interface ShelfFilter { flags: Partial<Record<Flag, Tri>>; kinds: Three; status: Three; langs: Three; tags: Three; sources: Three }
export const LAYOUTS = ['compact', 'comfortable', 'covers', 'list'] as const;
export const BADGES = ['downloaded', 'unread', 'local', 'lang'] as const;
export interface ShelfPrefs {
  /** Where a work goes when it is added: a category, '' for none, 'ask'. */
  into: string;
  /** The library's order, and those of categories that have their own. */
  sort: Sort; catSort: Record<string, Sort>; seed: number;
  tabs: boolean; counts: boolean; layout: typeof LAYOUTS[number];
  /** Works in a row; 0: as many as fit. */
  upright: number; sideways: number;
  badges: Record<typeof BADGES[number], boolean>; resume: boolean;
  onlyDownloaded: boolean; filter: ShelfFilter;
}

/* ---------- the reader's choices ---------- */
const three = (x: unknown, max = 200): Three => { const out: Three = {}; let n = 0; for (const [k, v] of Object.entries(obj(x))) if ((v === 1 || v === -1) && k.length <= 200 && k !== '__proto__' && n++ < max) out[k] = v; return out; };
const cleanSort = (x: unknown, or: Sort): Sort => { const o = obj(x); return { by: oneOf(o.by, SORTS, or.by), desc: typeof o.desc === 'boolean' ? o.desc : or.desc }; };
const TITLE: Sort = { by: 'title', desc: false };
const bool = (x: unknown, or: boolean): boolean => (typeof x === 'boolean' ? x : or);
const int = (x: unknown, lo: number, hi: number, or: number): number => (typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, Math.round(x))) : or);
export function cleanShelf(x: unknown): ShelfPrefs {
  const o = obj(x); const catSort: Record<string, Sort> = {}; for (const [k, v] of Object.entries(obj(o.catSort)).slice(0, 200)) if (k !== '__proto__') catSort[k] = cleanSort(v, TITLE);
  const f = obj(o.filter), b = obj(o.badges); const flags: ShelfFilter['flags'] = {}; for (const [k, v] of Object.entries(three(f.flags))) if (FLAGS.includes(k as Flag)) flags[k as Flag] = v;
  return {
    into: typeof o.into === 'string' && o.into.length <= 100 ? o.into : 'ask', sort: cleanSort(o.sort, TITLE), catSort, seed: int(o.seed, 0, 2 ** 31, 1),
    tabs: bool(o.tabs, true), counts: bool(o.counts, true), layout: oneOf(o.layout, LAYOUTS, 'comfortable'), upright: int(o.upright, 0, 12, 0), sideways: int(o.sideways, 0, 20, 0),
    badges: { downloaded: bool(b.downloaded, false), unread: bool(b.unread, true), local: bool(b.local, true), lang: bool(b.lang, false) }, resume: bool(o.resume, true),
    onlyDownloaded: bool(o.onlyDownloaded, false), filter: { flags, kinds: kindsKept(three(f.kinds)), status: three(f.status), langs: three(f.langs), tags: three(f.tags), sources: three(f.sources) },
  };
}
export const shelfPrefs = choice('kt.manga.shelf', cleanShelf);
export const noFilter = (): ShelfFilter => ({ flags: {}, kinds: {}, status: {}, langs: {}, tags: {}, sources: {} });
/** As they hold now: a tag that may not be named (18+ is off) is neither shown among the filters nor empties the shelf
 *  unseen. It is kept for when it may be again. */
export function filtersNow(p: ShelfPrefs): ShelfPrefs { const all = Object.keys(p.filter.tags), may = new Set(wordsShown(all)); return may.size === all.length ? p : { ...p, filter: { ...p.filter, tags: Object.fromEntries(Object.entries(p.filter.tags).filter(([k]) => may.has(k))) } }; }
export const filtersOn = (p: Pick<ShelfPrefs, 'filter' | 'onlyDownloaded'>): number => Object.values(p.filter).reduce((n, g) => n + Object.keys(g).length, 0) + (p.onlyDownloaded ? 1 : 0);
/** A switch with three states: off → only these → not these → off. */
export const turn = <T extends Record<string, Tri | undefined>>(g: T, key: string): T => { const out: Record<string, Tri | undefined> = { ...g }; if (!g[key]) out[key] = 1; else if (g[key] === 1) out[key] = -1; else delete out[key]; return out as T; };

/* ---------- categories ---------- */
/** Where a new work goes, or null: the reader is asked. (No categories: nothing to ask; the one chosen is gone: asked again.) */
export const intoOnAdd = (p: Pick<ShelfPrefs, 'into'>, cats: readonly Category[]): string[] | null => (!cats.length || p.into === '' ? [] : cats.some((c) => c.id === p.into) ? [p.into] : null);
/** The categories of several works, for the chooser: 1 all of them are in it, -1 some are. */
export function sharedCategories(cats: readonly Category[], entries: readonly LibraryEntry[]): Three { const out: Three = {}; for (const c of cats) { const n = entries.filter((e) => e.category.includes(c.id)).length; if (n) out[c.id] = n === entries.length ? 1 : -1; } return out; }
/** The chooser's answer: 1 put in, -1 taken out, those not named stay as they are. */
export const recategorised = (entries: readonly LibraryEntry[], want: Three): LibraryChange[] => entries.map((e) => ({ key: e.workKey, category: [...new Set([...e.category.filter((c) => want[c] !== -1), ...Object.keys(want).filter((c) => want[c] === 1)])] }));

/* ---------- a work on the shelf ---------- */
/** The search's own types (kinds.ts), then the form. */
export type Kind = HomeType | 'rest' | 'longstrip' | 'oneshot' | 'doujinshi' | 'novel';
export const KINDS: readonly Kind[] = [...(TYPES as readonly Kind[]), 'longstrip', 'oneshot', 'doujinshi', 'novel'];
/** Under the names the search's filters give them. */
export const kindName = (k: Kind, lang: string): string => tagName((TYPES as readonly string[]).includes(k) ? `type:${k}` : k === 'longstrip' ? 'long-strip' : k, lang);
/** «Other» as it was kept or typed when only three countries had a type of their own. */
export const kindsNamed = (k: string): string[] => (k === 'other' ? [...OLD_OTHER] : [k]);
const kindsKept = (g: Three): Three => Object.fromEntries(Object.entries(g).flatMap(([k, v]) => kindsNamed(k).map((x) => [x, v] as const)));
/** What a work is: where it is from, and what form it has. */
export function kindsOf(w: Pick<Work, 'origin' | 'format' | 'longStrip' | 'doujinshi'>): Kind[] {
  const out: Kind[] = [typeOfLang(w.origin) ?? 'rest'];
  if (w.longStrip) out.push('longstrip'); if (w.format === 'oneshot') out.push('oneshot'); if (w.format === 'novel') out.push('novel'); if (w.doujinshi) out.push('doujinshi'); return out;
}
export interface ShelfRow {
  key: string; entry: LibraryEntry; info: WorkInfo; title: string;
  lang?: Lang; kinds: Kind[]; status?: Work['status']; sources: string[]; sourceNames: string[]; catNames: string[]; local: boolean;
  total: number; unread: number; read: number; downloaded: number; started: boolean; marks: number; tracked: boolean; /** What readers give it, and what this one gave it: out of 100. */ score?: number; mine?: number;
  /** Its place by name. */ rank: number;
  /** Everything a plain word is looked for in, folded; the synopsis apart, as few searches need it. */
  words(): string; synopsis(): string; /** Its names as they sound. */ sounds(): Sounds;
}
export interface ShelfIn {
  entries: readonly LibraryEntry[]; infos: ReadonlyMap<string, WorkInfo>; cats: readonly Category[];
  /** How many chapters of it are on the device. */
  downloaded?: (work: string) => number;
  /** A source's name, and whether it is the device's own folder. */
  source?: (id: string) => { name: string; local?: boolean } | undefined;
  /** How titles are shown, and in what order they go. */
  title?: Parameters<typeof shownTitle>[1]; locale?: string;
}
/** The reader's own score, when the tracker's entry carries one. */
const own = (e: LibraryEntry): number | undefined => (e.al as { score?: number } | undefined)?.score || undefined;
/** (Which of its names is shown is weighed among all of them: once for a work, as long as it is asked for the same way.) */
const titled = new WeakMap<Work, { of: Work['titles']; how: string; title: string }>();
export function shelfRows(o: ShelfIn): ShelfRow[] {
  const how = JSON.stringify(o.title ?? null), named = (w: Work): string => { let x = titled.get(w); if (!x || x.how !== how || x.of !== w.titles) titled.set(w, (x = { of: w.titles, how, title: shownTitle(w, { origin: w.origin, ...o.title }) })); return x.title; };
  const names = new Map(o.cats.map((c) => [c.id, c.name]));
  const rows = o.entries.map((entry): ShelfRow => {
    const w = entry.work, info = o.infos.get(entry.workKey) ?? {}; const total = info.total ?? w.chapters ?? 0, unread = Math.min(total, info.unread ?? Math.max(0, total - entry.readKeys.length));
    const sources = [...new Set(w.sourceRefs.map((r) => r.sourceId))]; const src = sources.map((id) => o.source?.(id)); const title = named(w); let words: string | undefined, syn: string | undefined, heard: Sounds | undefined;
    const kinds = kindsOf(w), sourceNames = src.map((s) => s?.name ?? '').filter(Boolean);
    // (His own word for it, else the one its chapters were counted in.)
    const lang = entry.lang ?? (info.total ? info.lang : undefined);
    return {
      key: entry.workKey, entry, info, title, kinds, sources, sourceNames, catNames: entry.category.map((c) => names.get(c) ?? '').filter(Boolean), local: src.some((s) => s?.local), rank: 0,
      ...(lang ? { lang } : {}), ...(w.status ? { status: w.status } : {}), ...(w.score !== undefined ? { score: w.score } : {}), ...(own(entry) ? { mine: own(entry) } : {}),
      total, unread, read: total - unread, downloaded: o.downloaded?.(entry.workKey) ?? 0, started: entry.readKeys.length > 0 || (entry.last?.page ?? 0) > 0, marks: info.marks?.length ?? 0, tracked: !!(entry.al && (entry.al.status || entry.al.progress)),
      words: () => (words ??= hanForms(fold([title, ...w.titles.map((t) => t.text), ...w.authors, ...(w.genres ?? []), ...kinds, ...sourceNames, info.note ?? ''].join('\n'))).join('\n')), synopsis: () => (syn ??= hanForms(fold(w.synopses.map((s) => s.text).join('\n'))).join('\n')),
      sounds: () => (heard ??= soundsOf([title, ...w.titles.map((t) => t.text)])),
    };
  });
  const by = new Intl.Collator(o.locale, { numeric: true, sensitivity: 'base' }); [...rows].sort((a, b) => by.compare(a.title, b.title)).forEach((r, i) => { r.rank = i; }); return rows;
}

/* ---------- filters ---------- */
/** One tag under the names the sources give it («Slice of Life», «slice-of-life»): what is counted and compared. */
export const tagKey = (word: string): string => wordOf(word) ?? fold(word);
const flag = (r: ShelfRow, f: Flag): boolean => (f === 'downloaded' ? r.downloaded > 0 || r.local : f === 'unread' ? r.unread > 0 : f === 'started' ? r.started : f === 'bookmarked' ? r.marks > 0 : f === 'finished' ? r.status === 'finished' : f === 'tracked' ? r.tracked : !!r.info.own);
/** `every`: all of those wanted, not just one. */
export function fits(g: Three, has: readonly string[], every = false): boolean {
  let want = 0, got = 0; for (const [k, v] of Object.entries(g)) { const h = has.includes(k); if (v === -1) { if (h) return false; } else { want++; if (h) got++; } } return !want || (every ? got === want : got > 0);
}
const tagsFit = (g: Three, genres: readonly string[]): boolean => !Object.keys(g).length || fits(Object.fromEntries(Object.entries(g).map(([k, v]) => [tagKey(k), v])), genres.map(tagKey), true);
export function passes(r: ShelfRow, p: Pick<ShelfPrefs, 'filter' | 'onlyDownloaded'>): boolean {
  const f = p.filter; if (p.onlyDownloaded && !flag(r, 'downloaded')) return false;
  for (const [k, v] of Object.entries(f.flags) as [Flag, Tri][]) if (flag(r, k) !== (v === 1)) return false;
  return fits(f.kinds, r.kinds) && fits(f.status, [r.status ?? 'unknown']) && fits(f.langs, r.lang ? [r.lang] : ['']) && tagsFit(f.tags, r.entry.work.genres ?? []) && fits(f.sources, r.sources);
}
/** Spellings of one tag counted as one, under the one used most. */
function words(l: { id: string; n: number }[]): { id: string; n: number }[] { const by = new Map<string, { id: string; n: number }>(); for (const x of l) { const k = tagKey(x.id), had = by.get(k); if (had) had.n += x.n; else by.set(k, { ...x }); } return [...by.values()].sort((a, b) => b.n - a.n || (a.id < b.id ? -1 : 1)); }
/** What the library has of each choice, the most first: the filter sheet offers only what would find something. */
export function choices(rows: readonly ShelfRow[]): Record<'kinds' | 'status' | 'langs' | 'tags' | 'sources', { id: string; n: number }[]> {
  const count = (of: (r: ShelfRow) => readonly string[]): { id: string; n: number }[] => { const m = new Map<string, number>(); for (const r of rows) for (const x of new Set(of(r))) m.set(x, (m.get(x) ?? 0) + 1); return [...m].map(([id, n]) => ({ id, n })).sort((a, b) => b.n - a.n || (a.id < b.id ? -1 : 1)); };
  return { kinds: count((r) => r.kinds), status: count((r) => [r.status ?? 'unknown']), langs: count((r) => (r.lang ? [r.lang] : [])), tags: words(count((r) => [...new Map((r.entry.work.genres ?? []).map((g) => [tagKey(g), g])).values()])), sources: count((r) => r.sources) };
}

/* ---------- order ---------- */
const shuffled = (key: string, seed: number): number => { let h = seed ^ 0x9e3779b9; for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); return (h ^ (h >>> 12)) >>> 0; };
const value = (r: ShelfRow, by: Sort['by']): number | undefined => (by === 'chapters' ? r.total : by === 'lastRead' ? r.entry.last?.at : by === 'checked' ? r.info.checkedAt : by === 'unread' ? r.unread || undefined : by === 'newest' ? r.info.newestAt : by === 'found' ? r.info.foundAt : by === 'added' ? r.entry.addedAt : by === 'score' ? r.score : by === 'mine' ? r.mine : undefined);
/** In order; those with nothing to compare (never read, no score, nothing left to read) always come last. */
export function sorted(rows: readonly ShelfRow[], s: Sort, seed = 1): ShelfRow[] {
  const dir = s.desc ? -1 : 1; if (s.by === 'title') return [...rows].sort((a, b) => (a.rank - b.rank) * dir);
  if (s.by === 'random') return rows.map((r) => [shuffled(r.key, seed), r] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  return rows.map((r) => [value(r, s.by), r] as const).sort(([a, x], [b, y]) => (a === undefined || b === undefined ? (a === b ? 0 : a === undefined ? 1 : -1) : (a - b) * dir) || x.rank - y.rank).map((x) => x[1]);
}

/* ---------- the shelf ---------- */
export interface Tab { /** '' : works in no category. */ id: string; name: string; rows: ShelfRow[]; /** What the reader has to read there, over the works shown. */ unread: number }
export interface Shelf { tabs: Tab[]; /** Works shown, each counted once; and in the library (those that may be shown). */ shown: number; all: number; /** Everything shown, once, for «select all» and the random one. */ rows: ShelfRow[] }
/** The works as they stand on the shelf. Those that may not be shown (18+ switched off) are not in any number either.
 *  `''` is a tab only when a work is in no category, or when there are no categories. */
export function shelve(rows: readonly ShelfRow[], p: ShelfPrefs, cats: readonly Category[], o: { q?: string; show?: (w: Work) => boolean } = {}): Shelf {
  const show = o.show ?? ((w: Work): boolean => mayKeep(w)); const here = inOneGo(() => rows.filter((r) => show(r.entry.work))); const q = o.q ? shelfQuery(o.q) : null, ear = o.q ? shelfSound(o.q) : null; const near = new Set<ShelfRow>();
  const hit = here.filter((r) => passes(r, p) && (!q || q(r) || (!!ear?.(r) && !!near.add(r)))); const known = new Set(cats.map((c) => c.id)); const by = new Map<string, ShelfRow[]>(cats.map((c) => [c.id, []])); const loose: ShelfRow[] = [];
  for (const r of hit) { let n = 0; for (const c of r.entry.category) { const l = by.get(c); if (l) { l.push(r); n++; } } if (!n) loose.push(r); }
  // (Found by its letters first, by its sound after.)
  const exact = (l: ShelfRow[]): ShelfRow[] => (near.size ? [...l.filter((r) => !near.has(r)), ...l.filter((r) => near.has(r))] : l);
  const tab = (id: string, name: string, l: ShelfRow[], s?: Sort): Tab => ({ id, name, rows: exact(sorted(l, s ?? p.sort, p.seed)), unread: l.reduce((n, r) => n + r.unread, 0) });
  const free = !cats.length || here.some((r) => !r.entry.category.some((c) => known.has(c)));
  const tabs = p.tabs ? [...(free ? [tab('', '', loose)] : []), ...cats.map((c) => tab(c.id, c.name, by.get(c.id)!, p.catSort[c.id]))] : [tab('', '', hit)];
  return { tabs, shown: hit.length, all: here.length, rows: hit };
}
/** One work of those shown, by chance (not the one just opened, when there are others). */
export function anyOne(rows: readonly ShelfRow[], last?: string, chance = Math.random()): ShelfRow | undefined { const l = rows.length > 1 ? rows.filter((r) => r.key !== last) : rows; return l[Math.min(l.length - 1, Math.floor(chance * l.length))]; }
export const badges = (r: ShelfRow, p: Pick<ShelfPrefs, 'badges'>): { downloaded?: number; unread?: number; local?: true; lang?: Lang } => ({ ...(p.badges.downloaded && r.downloaded ? { downloaded: r.downloaded } : {}), ...(p.badges.unread && r.unread ? { unread: r.unread } : {}), ...(p.badges.local && r.local ? { local: true as const } : {}), ...(p.badges.lang && r.lang ? { lang: r.lang } : {}) });

/* ---------- many at once ---------- */
export class Picked {
  readonly keys = new Set<string>(); private last: string | null = null;
  toggle(key: string): void { if (!this.keys.delete(key)) this.keys.add(key); this.last = key; }
  /** From the one touched last to this one, as they stand in the tab. */
  through(key: string, rows: readonly ShelfRow[]): void { const a = rows.findIndex((r) => r.key === this.last), b = rows.findIndex((r) => r.key === key); if (a < 0 || b < 0) { this.toggle(key); return; } for (let i = Math.min(a, b); i <= Math.max(a, b); i++) this.keys.add(rows[i].key); this.last = key; }
  all(rows: readonly ShelfRow[]): void { for (const r of rows) this.keys.add(r.key); }
  opposite(rows: readonly ShelfRow[]): void { for (const r of rows) if (!this.keys.delete(r.key)) this.keys.add(r.key); }
  /** Only works still there and still shown stay picked. */
  keepOnly(rows: readonly ShelfRow[]): void { const here = new Set(rows.map((r) => r.key)); for (const k of [...this.keys]) if (!here.has(k)) this.keys.delete(k); }
  clear(): void { this.keys.clear(); this.last = null; }
  of(entries: readonly LibraryEntry[]): LibraryEntry[] { return entries.filter((e) => this.keys.has(e.workKey)); }
}

/* ---------- the list as a file ---------- */
export const COLUMNS = ['title', 'authors', 'type', 'status', 'language', 'read', 'total', 'score', 'added', 'address'] as const;
/** The library as a table (CSV) for a spreadsheet: only the works that may be shown. */
export function asTable(rows: readonly ShelfRow[], heads: Partial<Record<typeof COLUMNS[number], string>>, show: (w: Work) => boolean = (w) => mayKeep(w)): string {
  const cols = COLUMNS.filter((c) => heads[c]); const cell = (v: string): string => { const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v; return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const of = (r: ShelfRow, c: typeof COLUMNS[number]): string => { const w = r.entry.work; switch (c) { case 'title': return r.title; case 'authors': return w.authors.join('; '); case 'type': return r.kinds.join(' '); case 'status': return r.status ?? ''; case 'language': return r.lang ?? ''; case 'read': return String(r.read); case 'total': return String(r.total); case 'score': return r.score === undefined ? '' : String(r.score); case 'added': return new Date(r.entry.addedAt).toISOString().slice(0, 10); default: return w.ids.al ? `https://anilist.co/manga/${w.ids.al}` : w.ids.md?.[0] ? `https://mangadex.org/title/${w.ids.md[0]}` : ''; } };
  return `\ufeff${[cols.map((c) => cell(heads[c]!)), ...sorted(rows.filter((r) => show(r.entry.work)), TITLE).map((r) => cols.map((c) => cell(of(r, c))))].map((l) => l.join(',')).join('\r\n')}\r\n`;
}
