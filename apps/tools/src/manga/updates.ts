import { infosFor } from './adopt';
import { bellOf, joinDue, official, sort, type DueRow } from './bell';
import { toldOf } from './chapterAddress';
import type { SourceList, ChapterTable } from './chapters';
import { buildChapters, oneshot } from './chapters';
import { inParts, partOfRef, partsKept, partsKnown, workOfRef } from './partPlace';
import { EngineError, type EngineChapter, type EngineErrorKind, type EngineSource, type MangaEngine } from './engine';
import { checkPeople, type Person } from './follow';
import { mayKeep } from './gate';
import { inOneGo, listsShown, rowsShown } from './policy';
import { numberOf, oneGiven, placeKey, sameList, speaksFor, type Ground, type Tie } from './samePlace';
import { choice, keep, obj, oneOf, strings, type Keep, type LibraryPort, type Op } from './keep';
import { chaptersIn, counted, infoKey, isRead, joinKnown, knownKey, marksIn, tidy, toKnown, unlearn, unsaid, type KnownChapter, type WorkInfo } from './known';
import { langMatch } from './lang';
import type { PhoneLine, PhoneRound } from './phonePlan';
import { heardIds, heardList, idsQuiet, judged, looked, meets, readList, short, stood, type Heard, type Ids, type Look, type Sig } from './latest';
import { sourceMarks } from './releaseMarks';
import { shownTitle } from './titles';
import type { ChapterKey, ChapterRow, Lang, LibraryEntry, Release, SourceRef, Work } from './types';
import { dayOf, dayStart, expectNext, inCategories, liveCats, notYet, type InOut } from './upcoming';
import { DAY, entriesOf, groundOf, groupOf, HOUR, HOW, isOver, lagsOf, PARTS_MOST, pickSources, placesOf, watchers, type Asking, type Candidate } from './watch';
export { isOver, pickSources, PER_WORK, type Asking, type Candidate } from './watch';

export const EVERY = [0, 6, 12, 24, 48, 72, 168] as const;
export interface UpdatePrefs {
  every: typeof EVERY[number];
  wifi: boolean; unmetered: boolean; charging: boolean; battery: boolean;
  cats: InOut;
  unread: boolean; finished: boolean; unstarted: boolean; early: boolean;
  facts: boolean;
  notify: boolean;
}
const bool = (x: unknown, or: boolean): boolean => (typeof x === 'boolean' ? x : or);
export const updatePrefs = choice<UpdatePrefs>('kt.manga.updates', (x) => { const o = obj(x), c = obj(o.cats); return { every: oneOf(o.every, EVERY, 12), wifi: bool(o.wifi, true), unmetered: bool(o.unmetered, false), charging: bool(o.charging, false), battery: bool(o.battery, true), cats: { in: strings(c.in), out: strings(c.out) }, unread: bool(o.unread, true), finished: bool(o.finished, true), unstarted: bool(o.unstarted, true), early: bool(o.early, true), facts: bool(o.facts, false), notify: bool(o.notify, true) }; });
export interface Wish { lang?: Lang; key?: ChapterKey; from?: number; at: number }
export interface Watched { work: Work; wishes: Wish[] }
const watchKey = (work: string): string => `watch:${work}`;
const card = (w: Work): Work => ({ ...w, synopses: [], relations: undefined, books: undefined, parts: partsKept(w), titles: w.titles.slice(0, 6) });
const sameWish = (a: Omit<Wish, 'at'>, b: Omit<Wish, 'at'>): boolean => a.lang === b.lang && a.key === b.key && a.from === b.from;
export const watched = (k: Keep = keep()): Promise<Map<string, Watched>> => k.many<Watched>('watch:');
export const wishFor = (w: Work, wish: Omit<Wish, 'at'>, now = Date.now(), k: Keep = keep()): Promise<Watched | undefined> => k.change<Watched>(watchKey(w.key), (o) => ({ work: card(w), wishes: [...(o?.wishes ?? []).filter((x) => !sameWish(x, wish)), { ...wish, at: now }].slice(-20) }));
export const unwish = (work: string, wish?: Omit<Wish, 'at'>, k: Keep = keep()): Promise<Watched | undefined> => k.change<Watched>(watchKey(work), (o) => { const wishes = wish ? (o?.wishes ?? []).filter((x) => !sameWish(x, wish)) : []; return o && wishes.length ? { ...o, wishes } : undefined; });
const comes = (c: KnownChapter, w: Wish): boolean => (!w.lang || c.l.some((l) => langMatch(l, w.lang!) > 0)) && (w.key !== undefined ? c.k === w.key : w.from !== undefined ? c.n !== undefined && c.n >= w.from : true);

export type Skip = 'once' | 'finished' | 'unread' | 'unstarted' | 'early' | 'resting' | 'nowhere' | 'quiet' | 'later' | 'failed';
export type Cause = 'asked' | 'wish' | 'moved' | 'due' | 'check' | 'first';
export interface Go { c: Candidate; refs: SourceRef[]; next: SourceRef[]; why: Cause; since?: number }
export interface Plan { go: Go[]; skipped: { key: string; why: Skip }[] }
export function skipOf(c: Candidate, p: UpdatePrefs, now: number): Skip | null {
  if (c.wishes.length || !c.info.checkedAt) return null; const i = c.info, e = c.entry; const started = !!e && (e.readKeys.length > 0 || !!e.last);
  if (p.unread && i.unread) return 'unread';
  if (p.unstarted && i.total && !started) return 'unstarted';
  if (c.work.format === 'oneshot' && i.total) return 'once';
  if (p.finished && isOver(c.work, i, now)) return 'finished';
  return p.early && notYet(i.next, now) ? 'early' : null;
}
export const OURS: ReadonlySet<Skip> = new Set<Skip>(['once', 'finished', 'early']);
export interface Planning extends Asking {
  langs: (c: Candidate) => readonly Lang[]; show?: (w: Work) => boolean;
  only?: ReadonlySet<string>; at?: string; hand?: boolean;
  watch?: ReadonlyMap<string, readonly SourceRef[]>;
  heard?: ReadonlyMap<string, Heard>;
  limits?: { works: number; site: number; left?: (site: string) => number };
}
export const meant = (c: Candidate, p: UpdatePrefs, show: (w: Work) => boolean): boolean => show(c.work) && (!c.entry || !!c.wishes.length || inCategories(c.entry.category, p.cats));
const RANK: Record<Cause, number> = { asked: 0, wish: 0, moved: 1, due: 2, check: 3, first: 3 };
export function planUpdate(all: readonly Candidate[], p: UpdatePrefs, o: Planning): Plan {
  const show = o.show ?? ((w: Work): boolean => mayKeep(w)); const go: Go[] = [], skipped: Plan['skipped'] = [], hot = new Set<string>();
  for (const c of all) {
    if (o.only) { if (!o.only.has(c.key) || !show(c.work)) continue; } else if (!meant(c, p, show)) continue; const langs = o.langs(c), skip = (why: Skip): void => { skipped.push({ key: c.key, why }); };
    if (o.only) {
      const line = pickSources(c, langs, { ...o, rests: undefined }), at = o.at ? line.filter((r) => r.sourceId === o.at) : []; if (!line.length) { skip('nowhere'); continue; }
      const now = at.length ? at.slice(0, 1) : o.hand && o.only.size <= 3 ? line : line.slice(0, 1); go.push({ c, refs: now, next: at.length ? [] : line.filter((r) => !now.includes(r)), why: 'asked' }); continue;
    }
    const why = skipOf(c, p, o.now); if (why && !OURS.has(why)) { skip(why); continue; } const line = o.watch ? o.watch.get(c.key) ?? [] : pickSources(c, langs, o);
    const hits = o.heard ? c.work.sourceRefs.filter((r) => o.heard!.get(r.sourceId)?.moved.has(r.url)) : [], moved = hits.length ? placesOf(c, langs, o).map((x) => x.ref).filter((r) => hits.some((h) => h === r || (r.part && h.sourceId === r.sourceId))) : [];
    if (moved.length) { go.push({ c, refs: moved.slice(0, 1), next: [...moved.slice(1), ...line.filter((r) => !moved.includes(r))].slice(0, 2), why: c.wishes.length ? 'wish' : 'moved', since: o.heard!.get(moved[0].sourceId)!.before }); continue; }
    if (why) { skip(why); continue; } if (!line.length) { skip(pickSources(c, langs, { ...o, rests: undefined }).length ? 'resting' : 'nowhere'); continue; }
    const i = c.info, w = line[0], asked = i.from?.[w.sourceId]?.at, first = !i.checkedAt, group = groupOf(c, o.now), old = asked === undefined || o.now - asked >= (group === 'rests' || group === 'over' ? HOW.again.rests : HOW.again.runs) * DAY;
    const quiet = !!o.heard?.get(w.sourceId)?.quiet(w.url, asked); if (quiet && !first && !old && !c.wishes.length && !(i.foundAt && o.now - i.foundAt < HOW.just * DAY)) { skip('quiet'); continue; }
    const over = !first && i.newestAt && i.every && !i.paused && !i.guess && o.now - i.newestAt > (i.every + HOW.late) * DAY, since = o.now - (over ? i.every! : HOW.again.rests) * DAY; const also = over || (old && !first) ? line.slice(1).filter((r) => (i.from?.[r.sourceId]?.at ?? 0) < since).slice(0, 1) : [];
    if (group === 'hot') hot.add(c.key); go.push({ c, refs: [w, ...also], next: line.slice(1).filter((r) => !also.includes(r)), why: c.wishes.length ? 'wish' : first ? 'first' : quiet ? 'check' : 'due' });
  }
  go.sort((a, b) => RANK[a.why] - RANK[b.why] || Number(hot.has(b.c.key)) - Number(hot.has(a.c.key)) || (a.c.info.checkedAt ?? 0) - (b.c.info.checkedAt ?? 0) || (b.c.entry?.last?.at ?? 0) - (a.c.entry?.last?.at ?? 0)); const L = o.limits; if (!L || o.only) return { go, skipped };
  const n = new Map<string, number>(), stay: Go[] = []; for (const g of go) { const sites = g.refs.map((r) => o.site?.(r.sourceId) ?? r.sourceId), free = g.why === 'moved' || g.why === 'wish' ? L.site : Math.min(L.site, L.left?.(sites[0]) ?? L.site); if (stay.length >= L.works || (n.get(sites[0]) ?? 0) >= free) { skipped.push({ key: g.c.key, why: 'later' }); continue; } for (const x of sites) n.set(x, (n.get(x) ?? 0) + 1); stay.push(g); }
  return { go: stay, skipped };
}

export interface LogRow { c?: Work; w: string; k: ChapterKey; n?: number; t?: string; l: Lang; g?: string[]; s: string; u: string; at?: number; f: number }
export interface Found { key: string; work: Work; rows: LogRow[]; told: Wish[] }
const LOG_MAX = 2000, LOG_DAYS = 90;
const NEW_MAX = 150; const logsOf = (m: ReadonlyMap<string, unknown>, now: number): LogRow[] => { const old = (m.get('log') ?? []) as LogRow[], last = (m.get('lognew') ?? []) as LogRow[]; return last.length ? intoLog(old, [...last].reverse(), now) : old; };
export const updatesLog = async (k: Keep = keep()): Promise<LogRow[]> => logsOf(await k.some<unknown>(['log', 'lognew']), 0);

export type Said = Record<ChapterKey, [day: number, lang: Lang]>;
const SAID_MAX = 300; export const saidKey = (work: string): string => `told:${work}`;
export interface Due { at: number; rows: DueRow[]; wishes: Wish[]; work?: Work }
export const dueKey = (work: string): string => `due:${work}`;
export const dues = (k: Keep = keep()): Promise<Map<string, Due>> => k.many<Due>('due:');

interface Lists { lists: SourceList[]; failed: string[]; all: boolean; since?: number; marks?: ReadonlyMap<string, string>; ground?: Ground }
export interface Learned { known: KnownChapter[]; info: WorkInfo; rows: LogRow[]; now: LogRow[]; told: Wish[]; said: Said; due: DueRow[] }
function ownLang(c: Candidate, old: readonly KnownChapter[], langs: readonly Lang[]): Lang {
  if (c.entry?.lang) return c.entry.lang; let best = langs[0], top = -Infinity; for (const l of langs) { const t = Math.max(-Infinity, ...old.filter((k) => k.l.some((x) => langMatch(x, l) > 0)).map((k) => k.n ?? 0)); if (t > (top < 0 ? top : top + HOW.ahead)) { top = t; best = l; } } return best;
}
function placeOfList(w: Work, l: SourceList): SourceRef | undefined { return w.sourceRefs.find((r) => r.sourceId === l.sourceId && (l.url !== undefined ? r.url === l.url : l.part === undefined || r.part === l.part)); }
const top = (l: readonly number[]): number => l.reduce((a, b) => Math.max(a, b), -1), numbers = (l: SourceList): number[] => l.chapters.flatMap((x) => numberOf(x) ?? []);
const speaks = (w: Work, l: SourceList, g: Ground): 'yes' | 'no' | 'open' => { const r = placeOfList(w, l); return r ? speaksFor(w, r, g) : 'yes'; };
function itsOwn(w: Work, lists: readonly SourceList[], g: Ground): SourceList[] {
  const as = lists.map((l) => speaks(w, l, g)), sure = lists.filter((_, i) => as[i] === 'yes'); return lists.filter((l, i) => as[i] === 'yes' || (as[i] === 'open' && sure.some((x) => sameList(x.chapters, l.chapters))));
}
export function learn(c: Candidate, x: Lists, old: readonly KnownChapter[], langs: readonly Lang[], now: number, before: Said = {}): Learned {
  const shown = listsShown(c.work, x.lists), g = x.ground ?? groundOf(c), lists = itsOwn(c.work, shown, g); if (x.lists.length && !shown.length) return { known: [...old], info: c.info, rows: [], now: [], told: [], said: before, due: [] };
  const table: ChapterTable = buildChapters({ lists, resets: c.work.resetsPerVolume, oneshot: oneshot(c.work), languages: langs, parts: partsKnown(c.work) }); const marks = marksIn(c.entry?.readKeys ?? []); const fresh = toKnown(table.rows, table.volumes, now, c.info.groupsOut);
  const keepKeys = new Set<ChapterKey>([...(c.info.marks ?? []), ...(c.entry?.readKeys ?? [])]); const known = joinKnown(old, fresh, x.all && !x.failed.length && lists.length > 0 && !shown.some((l) => !lists.includes(l) && speaks(c.work, l, g) === 'open'), keepKeys);
  const rank = (ls: readonly Lang[]): number => { let b = langs.length; for (const l of ls) langs.forEach((w, i) => { if (i < b && langMatch(l, w) > 0) b = i; }); return b; };
  const named = [...old, ...fresh].some((k) => rank(k.l) < langs.length); const mayRead = (ls: readonly Lang[]): boolean => rank(ls) < langs.length || (!named && unsaid(ls));
  const reads = ownLang(c, old, langs), own = (ls: readonly Lang[]): boolean => unsaid(ls) || ls.some((l) => langMatch(l, reads) > 0);
  const silent = !old.some((k) => own(k.l) && now - (k.at ?? k.f) < HOW.silent * DAY), bell = bellOf(c.info), far = new Set<ChapterKey>(), after = (c.info.checkedAt ?? 0) - HOW.just * DAY;
  const was = new Map(old.map((k) => [k.k, k])), topOf = (f: (ls: readonly Lang[]) => boolean): number => Math.max(-1, ...old.filter((k) => k.n !== undefined && f(k.l)).map((k) => k.n!)), top = { own: topOf(own), any: topOf(mayRead) }; const from0 = c.info.from ?? {};
  const byKey = new Map<ChapterKey, ChapterRow>([...table.rows, ...table.volumes].map((r) => [r.key, r])); const rows: LogRow[] = [], again: LogRow[] = [], joined: LogRow[] = []; const out = new Set(c.info.groupsOut);
  const offered = (row: ChapterRow): Release[] => [...row.releases, ...(row.parts ?? []).flatMap((p) => p.releases)].filter((q) => q.access !== 'gone' && !(q.groups.length && q.groups.every((g) => out.has(g)))).sort((a, b) => Number(own([b.lang])) - Number(own([a.lang])) || rank([a.lang]) - rank([b.lang]));
  const off: Parameters<typeof sort>[0]['off'] = new Map(bell !== 'official' ? [] : fresh.flatMap((k) => { const row = byKey.get(k.k), q = row && offered(row).find((r) => official(r) && mayRead([r.lang])); return q ? [[k.k, { n: k.n, read: isRead(k, marks), row: () => line(c, k, row, q, q.places[0], now) }] as const] : []; }));
  const since = c.info.checkedAt ? (old.length ? 0 : Infinity) : (x.since ?? Infinity) - DAY / 2;
  if (since < Infinity) for (const k of fresh) {
    const mine = own(k.l), o = was.get(k.k), told = before[k.k]; if ((since && !(k.at && k.at > since)) || !mayRead(k.l) || isRead(k, marks) || (o && own(o.l)) || (told && (!mine || own([told[1]]))) || (!mine && (o || !(silent || bell === 'all' || off.has(k.k))))) continue; if (!mine && !silent) far.add(k.k);
    const row = byKey.get(k.k); const rel = row && offered(row); if (!rel?.length) continue; if (told) { again.push(line(c, k, row!, rel[0], rel[0].places[0], now)); continue; }
    if (since) { rows.push(line(c, k, row!, rel[0], rel[0].places[0], now)); continue; }
    const usual = rel.find((q) => (!mine || own([q.lang])) && q.places.some((p) => from0[p.sourceId]?.at)); if (usual) { rows.push(line(c, k, row!, usual, usual.places[0], now)); continue; }
    if (k.n === undefined || k.n <= (mine ? top.own : top.any)) continue; joined.push(line(c, k, row!, rel[0], rel[0].places[0], now));
  }
  rows.push(...(joined.length <= HOW.joined ? joined : joined.filter((r) => r.at !== undefined && r.at > after)));
  const told: Wish[] = [], wished = new Set<ChapterKey>(); for (const w of c.wishes) {
    const hit = fresh.filter((k) => comes(k, w)).sort((a, b) => (a.n ?? Infinity) - (b.n ?? Infinity))[0]; if (!hit) continue; told.push(w); wished.add(hit.k); if (rows.some((x) => x.k === hit.k)) continue; const row = byKey.get(hit.k)!;
    const q = offered(row).find((x) => !w.lang || langMatch(x.lang, w.lang) > 0); if (q) rows.push(line(c, hit, row, q, q.places[0], now));
  }
  const news = sort({ bell, rows, foreign: far, now: again.filter((a) => !rows.some((r) => r.k === a.k)), wished, offTop: c.info.offTop, off, since: after, few: HOW.joined });
  const lang = c.entry?.lang ?? langs.find((l) => known.some((k) => rank(k.l) === langs.indexOf(l))) ?? langs[0]; const mine = chaptersIn(known, lang); const found = rows.length > 0;
  const next = mine.length ? expectNext(mine.map((k) => ({ at: k.at, seen: k.f })), { now, own: c.info.own, expected: c.info.next, found, changedAt: c.info.foundAt }) : undefined;
  const from: NonNullable<WorkInfo['from']> = { ...from0 }, lags = x.lists.length > 1 ? lagsOf(table.rows) : new Map<string, number>(); for (const l of x.lists) {
    if (!lists.some((y) => y.sourceId === l.sourceId)) { const b = from0[l.sourceId]; from[l.sourceId] = b?.at ? { ...b, at: now } : { n: 0, at: 0 }; continue; }
    const has = table.rows.filter((r) => r.number !== null && r.releases.some((q) => q.places.some((p) => p.sourceId === l.sourceId) && (!lang || unsaid([q.lang]) || langMatch(q.lang, lang) > 0))), lag = lags.get(l.sourceId) ?? from0[l.sourceId]?.lag; from[l.sourceId] = { n: x.lists.reduce((n, y) => n + (y.sourceId === l.sourceId ? y.chapters.length : 0), 0), ...(has.length ? { top: Math.max(...has.map((r) => r.number!)) } : {}), at: now, ...(lag !== undefined ? { lag } : {}), ...(l.marks?.includes('publisher') ? { p: 1 as const } : {}), ...(x.marks?.has(l.sourceId) ? { h: x.marks.get(l.sourceId)! } : {}) }; } for (const id of x.failed) from[id] = { ...(from[id] ?? { n: 0 }), at: from[id]?.at ?? 0, fails: (from[id]?.fails ?? 0) + 1 };
  const info = tidy({ ...c.info, ...counted(known, marks, lang), checkedAt: now, ...(found ? { foundAt: now } : {}), next: next?.next, every: next?.every, paused: next?.paused, guess: next?.guess, from, offTop: news.top });
  const day = dayOf(now), here = new Set(known.map((k) => k.k)); const said: Said = { ...before }; for (const k of old) if (!here.has(k.k) && !said[k.k]) said[k.k] = [day, k.l[0]]; for (const r of [...rows, ...again]) said[r.k] = [day, r.l];
  const all = Object.entries(said); return { known, info, rows, now: again.filter((a) => !rows.some((r) => r.k === a.k)), told, said: all.length > SAID_MAX ? Object.fromEntries(all.sort((a, b) => b[1][0] - a[1][0]).slice(0, SAID_MAX)) : said, due: news.due };
}
const LENS = 1;
export const lens = (c: Candidate, langs: readonly Lang[]): string => short(JSON.stringify([LENS, langs, c.entry?.lang, bellOf(c.info), c.info.groupsOut ?? [], c.work.resetsPerVolume, c.work.format]));
export function unchanged(i: WorkInfo, id: string, at: number, known?: readonly KnownChapter[]): WorkInfo {
  const { fails: _, ...from } = i.from![id]; const x: WorkInfo = { ...i, checkedAt: Math.max(at, i.checkedAt ?? 0), from: { ...i.from, [id]: { ...from, at: Math.max(at, from.at) } } }; if (!known) return x;
  const mine = chaptersIn(known, i.lang), next = mine.length ? expectNext(mine.map((k) => ({ at: k.at, seen: k.f })), { now: at, own: i.own, expected: i.next, found: false, changedAt: i.foundAt }) : undefined; return next ? tidy({ ...x, next: next.next, every: next.every, paused: next.paused, guess: next.guess }) : x;
}
export const passed = (i: WorkInfo, now: number): boolean => i.next !== undefined && dayOf(i.next) < dayOf(now);
const line = (c: Candidate, k: KnownChapter, row: ChapterRow, q: Release, p: { sourceId: string; url: string }, now: number): LogRow => ({ ...(c.entry ? {} : { c: card(c.work) }), w: c.key, k: k.k, ...(k.n !== undefined ? { n: k.n } : {}), ...(row.title ? { t: row.title.slice(0, 120) } : {}), l: q.lang, ...(q.groups.length ? { g: q.groups.slice(0, 4) } : {}), s: p.sourceId, u: p.url, ...(k.at ? { at: k.at } : {}), f: now });

export type Why = EngineErrorKind | 'timeout' | 'resting' | 'empty';
export interface Trouble { sourceId: string; why: Why; works: string[]; until?: number; url?: string; said?: string }
export interface RunState {
  at: number; by: 'user' | 'auto'; ended?: number; stopped?: 'user' | 'offline' | 'no-engine' | 'closed' | 'store';
  total: number; done: number; left: string[]; works: number; chapters: number; byPeople?: number;
  lists?: [number, number]; asked?: number;
  skipped: Plan['skipped']; troubles: Trouble[]; rests: Record<string, number>;
}
type Asks = Pick<MangaEngine, 'chapters'> & Partial<Pick<MangaEngine, 'moved'>>;
export interface UpdateDeps {
  engine: Asks & Partial<Pick<MangaEngine, 'latest' | 'newest'>>; tapped?: Asks;
  many?: { site: string; id: (url: string) => string | undefined; ask: (ids: readonly string[], signal: AbortSignal) => Promise<ReadonlyMap<string, string>> };
  site?: (s: EngineSource) => string; resting?: (s: EngineSource) => { until: number; why: EngineErrorKind; url?: string } | null; pace?: (s: EngineSource) => number;
  phone?: () => boolean; perDay?: () => number;
  library: Pick<LibraryPort, 'all' | 'get' | 'on'>; sources: () => Promise<readonly EngineSource[]>;
  langs: (e?: LibraryEntry) => readonly Lang[]; order?: () => readonly string[]; off?: () => readonly string[];
  keep?: Keep; prefs?: () => UpdatePrefs; cats?: () => readonly string[]; show?: (w: Work) => boolean; now?: () => number; online?: () => boolean;
  refresh?: (w: Work, signal: AbortSignal) => Promise<unknown>;
  onFound?: (f: Found) => void;
  worksOf?: (p: Person, signal: AbortSignal) => Promise<readonly Work[]>;
  newParts?: (w: Work, sourceId: string, signal: AbortSignal) => Promise<readonly SourceRef[]>; keepEntries?: (key: string, refs: readonly SourceRef[]) => void;
  weigh?: (w: Work, ref: SourceRef, signal: AbortSignal) => Promise<Tie | null>;
  keepLists?: (key: string, heard: readonly { ref: SourceRef; chapters: readonly EngineChapter[] }[], at?: number) => void;
  reading?: () => boolean;
  sideBySide?: number; timeout?: number; saveEvery?: number; tellEvery?: number;
}
interface Job { ref: SourceRef; w: Collect; tries: number }
interface Collect { c: Candidate; langs: readonly Lang[]; waiting: number; next: SourceRef[]; since?: number; lists: SourceList[]; asked: SourceRef[]; failed: string[]; marks: Map<string, string>; same?: string; at?: number; rested?: boolean; looked?: string[]; found?: SourceRef[]; odd?: string[] }
type Odd = WorkInfo & { odd?: string[] };
const OTHERS = 3;
interface Start { by?: 'user' | 'auto'; only?: readonly string[]; at?: string }
interface Asked { day: number; n: Record<string, number> }
type Here = Map<string, Map<string, Candidate>>;
function hereOf(all: readonly Candidate[]): Here { const here: Here = new Map(); for (const c of all) for (const r of c.work.sourceRefs) { const m = here.get(r.sourceId); if (m) m.set(r.url, c); else here.set(r.sourceId, new Map([[r.url, c]])); } return here; }
const owes = (here: Here, id: string, urls: readonly string[], since: number): string[] => urls.filter((u) => { const f = here.get(id)?.get(u)?.info.from?.[id]; return !!here.get(id)?.has(u) && (f?.at ?? 0) < since && (f?.fails ?? 0) < 3; });
const refsOf = (w: Work, g: Ground): number => new Set(w.sourceRefs.filter((r) => r.sure !== false || speaksFor(w, r, g) !== 'no').map((r) => `${r.sourceId}|${r.url}`)).size;

const NEVER: ReadonlySet<Why> = new Set<Why>(['untrusted', 'unsupported', 'own-solver']), OWN: ReadonlySet<Why> = new Set<Why>([...NEVER, 'source-error', 'crashed', 'empty']);
const ALONE = 'left alone for now';
const NAP = 600_000;
const SIDE = 12, SIDE_PHONE = 5;
const SETTLE = 40, SETTLE_MS = 3000, SAVE_MS = 10_000;
const phoneOr = (phone: boolean | undefined): number => (phone ? HOW.pages.phone : HOW.pages.computer);

export class Updates {
  state: RunState | null = null; running = false;
  private entries: Map<string, LibraryEntry> | null = null;
  private heard = new Set<(s: RunState) => void>(); private stopper: AbortController | null = null; private saved = 0; private saving: Promise<void> = Promise.resolve();
  constructor(private d: UpdateDeps) {}
  private get k(): Keep { return this.d.keep ?? keep(); }
  private now(): number { return this.d.now?.() ?? Date.now(); }
  on(f: (s: RunState) => void): () => void { this.heard.add(f); return () => { this.heard.delete(f); }; }
  private tell(now = false): void {
    const every = this.d.tellEvery ?? 500, wait = this.toldAt + every - Date.now(); if (!now && every && wait > 0) { this.telling ??= setTimeout(() => this.tell(true), wait); return; }
    clearTimeout(this.telling); this.telling = undefined; this.toldAt = Date.now(); if (this.state) for (const f of [...this.heard]) f(this.state);
  }
  private toldAt = 0; private telling: ReturnType<typeof setTimeout> | undefined;
  async last(): Promise<RunState | null> { if (!this.state) { const s = await this.k.get<RunState>('run'); if (s && !this.state) this.state = !s.ended && !s.stopped ? { ...s, stopped: 'closed' } : s; } return this.state; }
  canResume(): boolean { return !this.running && !!this.state?.left.length && !this.state.ended; }

  async candidates(): Promise<Candidate[]> {
    const entries = this.d.library.all(); this.entries = new Map(entries.map((e) => [e.workKey, e])); const infos = await infosFor(entries, this.k), wishes = await watched(this.k); const here = new Set(entries.map((e) => e.workKey));
    const out: Candidate[] = entries.map((e) => ({ key: e.workKey, work: e.work, entry: e, info: infos.get(e.workKey) ?? {}, wishes: wishes.get(e.workKey)?.wishes ?? [] }));
    for (const [key, w] of wishes) if (!here.has(key)) out.push({ key, work: w.work, info: infos.get(key) ?? {}, wishes: w.wishes }); return out;
  }
  async start(o: Start = {}): Promise<RunState> { if (!o.only && this.few) await this.few; if (this.current) return this.current; const run = (this.current = this.begin(o).finally(() => { this.current = null; this.few = null; })); if (o.only) this.few = run.then(() => undefined, () => undefined); return run; }
  async idle(): Promise<void> { await this.current?.catch(() => undefined); }
  private current: Promise<RunState> | null = null; few: Promise<void> | null = null;
  private async begin(o: Start): Promise<RunState> {
    this.running = true; const whole = await this.last().catch(() => null);
    try {
      const s = await this.go(o, null); if (!o.only || !whole) return s; const asked = new Set(o.only);
      const meant = (id: string): boolean => !o.at || o.at === id; const kept = whole.troubles.map((t) => ({ ...t, works: meant(t.sourceId) ? t.works.filter((w) => !asked.has(w)) : [...t.works] })).filter((t) => t.works.length); for (const t of s.troubles) { const x = kept.find((y) => y.sourceId === t.sourceId && y.why === t.why); if (x) x.works.push(...t.works); else kept.push(t); }
      const rests = { ...whole.rests }; for (const t of whole.troubles) if (meant(t.sourceId) && t.works.some((w) => asked.has(w)) && !s.troubles.some((x) => x.sourceId === t.sourceId)) delete rests[t.sourceId];
      const left = whole.left.filter((x) => !asked.has(x)); this.todo = new Set(left); const open = (x: { why: Skip }): boolean => x.why === 'resting' || x.why === 'failed'; this.state = { ...whole, left, done: whole.done + whole.left.length - left.length, ...(whole.left.length && !left.length ? { stopped: undefined, ended: this.now() } : {}), skipped: [...whole.skipped.filter((x) => !open(x) || !asked.has(x.key)), ...s.skipped.filter(open)], troubles: kept, rests: { ...rests, ...s.rests }, works: whole.works + s.works, chapters: whole.chapters + s.chapters }; await this.save(true).catch(() => undefined); return s;
    } finally { this.running = false; this.tell(true); }
  }
  async resume(): Promise<RunState | null> {
    await this.last(); if (this.current) return this.current; if (!this.canResume()) return null; const s = this.state!; this.running = true;
    return (this.current = this.go({ by: s.by, only: s.left }, s).finally(() => { this.running = false; this.current = null; this.tell(true); }));
  }
  retry(sourceId?: string): Promise<RunState> { const keys = new Set((this.state?.troubles ?? []).filter((t) => !sourceId || t.sourceId === sourceId).flatMap((t) => t.works)); return this.start({ by: 'user', only: [...keys], ...(sourceId ? { at: sourceId } : {}) }); }
  stop(why: NonNullable<RunState['stopped']> = 'user'): void { if (this.running && this.state && !this.state.stopped) { this.state.stopped = why; this.stopper?.abort(); } }

  private async go(o: Start, was: RunState | null): Promise<RunState> {
    const d = this.d, now = this.now(), said = (d.prefs ?? updatePrefs.get)(), p = d.cats ? { ...said, cats: liveCats(said.cats, d.cats()) } : said; await this.last(); const rests: Record<string, number> = o.by === 'auto' || was ? Object.fromEntries(Object.entries((was ?? this.state)?.rests ?? {}).filter(([, t]) => t > now)) : {};
    const all = await this.candidates(), sources = (this.sources = new Map((await d.sources()).map((s) => [s.id, s]))); const langs = (c: Candidate): readonly Lang[] => d.langs(c.entry), phone = d.phone?.() ?? false;
    const waits = new Map<string, { until: number; why: EngineErrorKind; url?: string }>(); if (!o.only || was) for (const s of sources.values()) { const r = d.resting?.(s); if (r) { waits.set(s.id, r); rests[s.id] = Math.max(rests[s.id] ?? 0, r.until); } }
    const stopper = (this.stopper = new AbortController()); this.quiet = !!o.only && !was; this.side = d.sideBySide ?? (phone && (o.by === 'auto') ? SIDE_PHONE : SIDE); this.tally.clear(); this.heardNow = new Map(); const at: Asking = { sources, off: d.off?.(), order: d.order?.(), rests, now, site: (id) => this.siteOf(id), ...(d.pace ? { pace: d.pace } : {}) };
    this.state = was ? { ...was, stopped: undefined, rests } : { at: now, by: o.by ?? 'user', total: 0, done: 0, left: [], works: 0, chapters: 0, skipped: [], troubles: [], rests, asked: 0 }; this.todo = new Set(was?.left); this.counts = ((await this.k.get<Asked>('asks')) ?? { day: 0, n: {} }); if (this.counts.day !== dayOf(now)) this.counts = { day: dayOf(now), n: {} };
    const watch = o.only ? undefined : watchers(all.filter((c) => meant(c, p, d.show ?? ((w) => mayKeep(w)))).map((c) => ({ c, langs: langs(c) })), at); if (watch) { this.tell(true); await this.listen(all, watch, p, at); if (this.stopped()) { this.stopper = null; await this.save(true).catch(() => undefined); return this.state; } }
    const plan = planUpdate(all, p, { ...at, langs, only: o.only ? new Set(o.only) : undefined, at: o.at, hand: !was && o.by !== 'auto', show: d.show, watch, heard: this.heardNow, ...(o.by === 'auto' && !o.only ? { limits: { works: phone ? HOW.slice.phone : HOW.slice.computer, site: HOW.site, left: (site: string) => (d.perDay?.() ?? Infinity) - (this.counts.n[site] ?? 0) } } : {}) });
    const s = this.state; Object.assign(s, was ? { total: was.done + plan.go.length } : { total: plan.go.length, skipped: plan.skipped }, { left: plan.go.map((g) => g.c.key) }); const by = new Map(all.map((c) => [c.key, c])); for (const x of plan.skipped) if (x.why === 'resting') { const c = by.get(x.key)!; for (const r of c.work.sourceRefs) { const w = waits.get(r.sourceId); if (w) this.trouble(r.sourceId, w.why, x.key, w.url ? { url: w.url } : {}, w.until); } }
    this.todo = new Set(s.left); this.tell(true); try { await this.save(true); } catch { s.stopped = 'store'; this.stopper = null; return s; } const deaf = d.library.on?.(() => { this.entries = null; });
    try { await this.ask(plan, langs, !!o.only && !was && o.by !== 'auto' ? d.tapped ?? d.engine : d.engine); } finally { deaf?.(); }
    await this.settle().catch(() => this.stop('store')); s.left = [...this.todo]; await this.judge().catch(() => undefined); await this.fold().catch(() => undefined); if (!s.stopped && !o.only && d.worksOf) s.byPeople = (await checkPeople({ worksOf: d.worksOf, now: () => this.now(), keep: this.k, signal: stopper.signal, show: d.show }).catch(() => [])).length || undefined;
    if (!s.stopped) { s.ended = this.now(); s.left = []; } this.stopper = null; await this.save(true).catch(() => undefined); return s;
  }
  private stopped(): boolean { return !!this.state?.stopped; }
  private sources = new Map<string, EngineSource>(); private counts: Asked = { day: 0, n: {} };
  private siteOf(id: string): string { const s = this.sources.get(id); return (s && this.d.site?.(s)) || id; }
  private count(site: string): void { this.state!.asked = (this.state!.asked ?? 0) + 1; this.counts.n[site] = (this.counts.n[site] ?? 0) + 1; }

  private heardNow = new Map<string, Heard>(); private tally = new Map<string, [number, number]>();
  private async listen(all: readonly Candidate[], watch: ReadonlyMap<string, readonly SourceRef[]>, p: UpdatePrefs, at: Asking): Promise<void> {
    const d = this.d, s = this.state!, stop = this.stopper!.signal, now = this.now(), show = d.show ?? ((w: Work): boolean => mayKeep(w)); const newest = d.engine.newest ?? d.engine.latest; if (!newest && !d.many) return; const sigs: Op[] = []; let wrote = Date.now(); const put = async (op?: Op): Promise<void> => { if (op) sigs.push(op); if (sigs.length && (!op || sigs.length >= SETTLE || Date.now() - wrote > SETTLE_MS)) { wrote = Date.now(); await this.k.write(sigs.splice(0)); } };
    const n = new Map<string, number>(), here = hereOf(all.filter((c) => meant(c, p, show))); for (const line of watch.values()) n.set(line[0].sourceId, (n.get(line[0].sourceId) ?? 0) + 1);
    const kept = await this.k.many<Sig | Ids>('sig:'); const jobs: { site: string; run: () => Promise<void> }[] = []; const ids = d.many && [...at.sources.values()].filter((x) => this.siteOf(x.id) === d.many!.site && here.has(x.id));
    const lists = (): void => { for (const [id, k] of n) {
      const src = at.sources.get(id)!, was = kept.get(id) as Sig | undefined, old = was?.v === src.version ? was : undefined; if (k < HOW.list || !src.latest || !newest || this.heardNow.has(id) || (at.rests?.[id] ?? 0) > now || ((old?.bad ?? 0) >= HOW.bad && now - (old!.badAt ?? 0) < HOW.badRest * DAY)) continue;
      jobs.push({ site: this.siteOf(id), run: async () => {
        const read = old && old.top.length ? old : undefined; let look; try { look = await readList(read, (x) => { this.count(this.siteOf(id)); return orStopped(newest!(id, x, stop), stop); }, phoneOr(d.phone?.())); if (!look.top.length) throw new Error('empty'); }
        catch (e) { if (this.gone(e) || (e as EngineError).detail?.retryAfter !== undefined) return; await put([`sig:${id}`, { ...(old ?? { v: src.version, top: [], since: now, looks: 0, shown: 0, missed: 0 }), at: old?.at ?? now, bad: (old?.bad ?? 0) + 1, badAt: now } satisfies Sig]); return; }
        await put([`sig:${id}`, this.heardIt(here, id, read, look, src.version, now)]);
      } });
    } };
    if (ids?.length) {
      const M = d.many!, of = new Map<string, [string, string][]>(); for (const x of ids) for (const u of here.get(x.id)!.keys()) { const id = M.id(u); if (id) of.set(id, [...(of.get(id) ?? []), [x.id, u]]); }
      const want = [...of.keys()], was = kept.get(M.site) as Ids | undefined; if (want.length >= HOW.list) {
        const said = new Map<string, string>(); s.lists = [0, Math.ceil(want.length / 100)]; this.tell(); let ok = true;
        for (let i = 0; ok && i < want.length && !stop.aborted; i += 100) try { this.count(M.site); for (const [id, c] of await orStopped(M.ask(want.slice(i, i + 100), stop), stop)) said.set(id, c); s.lists[0]++; this.tell(); } catch { ok = false; }
        if (ok && !stop.aborted) {
          await this.k.set(`sig:${M.site}`, this.heardMany(here, of, was, said, now));
        }
      }
    }
    lists(); const first = s.lists?.[1] ?? 0; s.lists = [first, first + jobs.length]; this.tell(); const queues = new Map<string, typeof jobs>(); for (const j of jobs) { const q = queues.get(j.site); if (q) q.push(j); else queues.set(j.site, [j]); }
    const open = [...queues.values()], one = async (): Promise<void> => { for (let q = open.shift(); q; q = open.shift()) for (const j of q) { if (this.busy()) return; await j.run().catch((e) => { if ((e as Error)?.name !== 'AbortError') console.warn('latest', e); }); s.lists![0]++; this.tell(); } };
    await Promise.all(Array.from({ length: Math.min(open.length, this.side) }, one)); await put();
  }
  private heardIt(here: Here, id: string, was: Sig | undefined, look: Look, v: number, now: number): Sig { const left = [...new Set([...look.moved.filter((u) => here.get(id)?.has(u)), ...(was ? owes(here, id, was.left ?? [], was.at) : [])])], sig = looked(was, look, { v, now, left }); this.heardNow.set(id, heardList(was, sig, look, left)); return sig; }
  private heardMany(here: Here, of: ReadonlyMap<string, readonly (readonly [string, string])[]>, was: Ids | undefined, said: ReadonlyMap<string, string>, now: number): Ids {
    const owed = (was?.left ?? []).filter((id) => (of.get(id) ?? []).some(([src, u]) => owes(here, src, [u], was!.at).length)), r = heardIds(was && { ...was, last: Object.fromEntries(Object.entries(was.last).filter(([id]) => of.has(id))) }, said, now, owed); const moved = new Set(r.moved), urls = new Set(r.moved.flatMap((id) => (of.get(id) ?? []).map(([, u]) => u)));
    for (const x of new Set([...of.values()].flatMap((l) => l.map(([src]) => src)))) this.heardNow.set(x, { moved: urls, ...(was ? { before: was.at } : {}), quiet: (u, asked) => { const id = this.d.many!.id(u); return !!id && idsQuiet(r.ids, id, moved, asked); } }); return r.ids;
  }
  private gone(e: unknown): boolean {
    if (this.stopper?.signal.aborted) return true; const kind = (e as Partial<EngineError> | null)?.kind; if (kind === 'no-engine') this.stop('no-engine'); else if (kind === 'network' && this.d.online?.() === false) this.stop('offline'); else return false; return true;
  }
  private async judge(): Promise<void> { for (const [id, [shown, missed]] of this.tally) await this.k.change<Sig>(`sig:${id}`, (x) => (x ? judged(x, shown, missed, this.now()) : x)); }

  private ask(plan: Plan, langs: (c: Candidate) => readonly Lang[], engine: Asks): Promise<void> {
    const d = this.d, s = this.state!, stop = this.stopper!.signal, show = d.show ?? ((w: Work): boolean => mayKeep(w)); const queues = new Map<string, Job[]>(), busy = new Set<string>(), until = new Map<string, number>(), naps = new Map<string, number>(), inRow = new Map<string, number>(); let active = 0, writing = 0;
    const shut = new Set<string>(); const site = (id: string): string => this.siteOf(id), closed = (id: string): boolean => shut.has(site(id)) || shut.has(`src:${id}`);
    const put = (j: Job, first = false): void => { const q = queues.get(site(j.ref.sourceId)); if (!q) queues.set(site(j.ref.sourceId), [j]); else if (first) q.unshift(j); else q.push(j); };
    const stand = (w: Collect, ref: SourceRef): void => { const l = entriesOf(w.c.work, ref); w.waiting += l.length - 1; for (const r of l) put({ ref: r, w, tries: 0 }); };
    for (const g of plan.go) { const w: Collect = { c: g.c, langs: langs(g.c), waiting: g.refs.length, next: [...g.next], since: g.since, lists: [], asked: [], failed: [], marks: new Map() }; for (const ref of g.refs) stand(w, ref); }
    return new Promise<void>((over) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const pump = (): void => {
        clearTimeout(timer); if (stop.aborted) { if (!active && !writing) over(); return; } const now = this.now(); let soon = Infinity;
        while (active < this.side) {
          let best: string | null = null; soon = Infinity; for (const [id, q] of queues) { if (!q.length || busy.has(id)) continue; const t = until.get(id) ?? 0; if (t > now) { soon = Math.min(soon, t); continue; } if (best === null || q.length > queues.get(best)!.length) best = id; }
          if (best === null) break; const id = best, job = queues.get(id)!.shift()!; busy.add(id); active++; void one(id, job).finally(() => { busy.delete(id); active--; pump(); });
        }
        if (!active && !writing) { if (soon === Infinity) over(); else timer = setTimeout(pump, Math.max(1, soon - now)); } else if (soon < Infinity) timer = setTimeout(pump, Math.max(1, soon - now));
      };
      stop.addEventListener('abort', pump);
      const part = (j: Job): void => { if (--j.w.waiting === 0 && j.w.same) { writing++; void this.leave(j.w).catch(() => this.stop('store')).finally(() => { writing--; pump(); }); } else if (j.w.waiting === 0) { writing++; void this.finish(j.w).catch(() => this.stop('store')).finally(() => { writing--; pump(); }); } };
      const fail = (j: Job, why: Why, e?: Partial<EngineError>, rest?: number): void => {
        const w = j.w; this.trouble(j.ref.sourceId, why, w.c.key, { ...e?.detail, said: e?.message }, rest); if (rest) w.rested = true; else w.failed.push(j.ref.sourceId);
        if (!w.lists.length && w.waiting === 1) { const n = w.next.findIndex((r) => !closed(r.sourceId)); if (n >= 0) { stand(w, w.next.splice(n, 1)[0]); return; } } part(j);
      };
      const shutDown = (id: string, all: boolean, why: Why, e?: EngineError, wait = DAY): void => { shut.add(all ? site(id) : `src:${id}`); const t = this.now() + wait; s.rests[id] = t; const q = queues.get(site(id)) ?? [], go = q.filter((j) => closed(j.ref.sourceId)); queues.set(site(id), q.filter((j) => !go.includes(j))); for (const j of go) { s.rests[j.ref.sourceId] = t; fail(j, why, e, t); } };
      const one = async (at: string, j: Job): Promise<void> => {
        if (this.busy()) return;
        const id = j.ref.sourceId, c = new AbortController(); const off = (): void => c.abort(); if (!show(j.w.c.work)) { part(j); return; } stop.addEventListener('abort', off); let late = false; const t = d.timeout ? setTimeout(() => { late = true; c.abort(); }, d.timeout) : undefined;
        try {
          this.count(at); const had = j.w.c.info.from?.[id], mark = `.${lens(j.w.c, j.w.langs)}`;
          const alone = !!engine.moved && j.w.waiting === 1 && !j.w.lists.length && !j.w.failed.length && !j.w.c.wishes.length && !!j.w.c.info.total && !inParts(j.w.c.work) && !!had?.h?.endsWith(mark) && !(had.top !== undefined && had.top < (j.w.c.info.top ?? 0) && j.w.next.some((r) => !j.w.c.info.from?.[r.sourceId]));
          const said = engine.moved ? await orStopped(engine.moved(id, j.ref.url, alone ? had!.h!.slice(0, -mark.length) : '', c.signal, workOfRef(j.ref)), c.signal) : { items: await orStopped(engine.chapters(id, j.ref.url, c.signal, workOfRef(j.ref)), c.signal) }; if (stop.aborted) return;
          if (alone && said.same) { inRow.delete(at); inRow.delete(id); j.w.same = id; part(j); return; } const list = said.items ?? []; if (said.hash) j.w.marks.set(id, said.hash + mark);
          if (!list.length && had?.n && (had.fails ?? 0) < 3) { fail(j, 'empty'); return; } inRow.delete(at); inRow.delete(id); const lang = this.sources.get(id)?.lang;
          j.w.lists.push({ sourceId: id, url: j.ref.url, edition: j.ref.edition, title: j.ref.title, ...partOfRef(j.ref), chapters: list, ...(lang && lang !== 'all' && lang !== 'multi' ? { lang } : {}), marks: sourceMarks(this.sources.get(id) ?? {}) }); j.w.asked.push(j.ref);
          await this.more(id, j.w, c.signal, (ref) => { j.w.waiting++; put({ ref, w: j.w, tries: 0 }, true); }); if (stop.aborted) return;
          const more = j.w.waiting === 1 && Math.max(0, ...list.map((x) => x.number ?? 0)) < (j.w.c.info.top ?? 0) ? j.w.next.findIndex((r) => !closed(r.sourceId) && !j.w.c.info.from?.[r.sourceId]) : -1; if (more >= 0) { j.w.waiting++; stand(j.w, j.w.next.splice(more, 1)[0]); } part(j);
        } catch (err) {
          if (stop.aborted) return; const e = err instanceof EngineError ? err : undefined; const why: Why = late ? 'timeout' : e?.kind ?? 'source-error'; if (this.gone(late ? { kind: 'network' } : e)) return;
          const left = e?.message === ALONE, wait = (e?.detail.retryAfter ?? (why === 'limited' ? 30 * 2 ** j.tries : DAY / 1000)) * 1000;
          if (why === 'limited' && wait <= NAP && (naps.get(at) ?? 0) < 3) { naps.set(at, (naps.get(at) ?? 0) + 1); j.tries++; until.set(at, this.now() + wait); put(j, true); return; }
          if (left || why === 'limited') { if (!left) { fail(j, why, e); shutDown(id, true, why, e, wait); } else { shutDown(id, !OWN.has(why), why, e, wait); fail(j, why, e, this.now() + wait); } return; }
          fail(j, why, e); if (why === 'gone' || why === 'locked') return;
          const who = OWN.has(why) ? id : at, n = (inRow.get(who) ?? 0) + 1; inRow.set(who, n); if (n >= 3 || why === 'needs-page' || NEVER.has(why)) shutDown(id, !OWN.has(why), why, e);
        } finally { clearTimeout(t); stop.removeEventListener('abort', off); }
      };
      pump();
    });
  }
  private quiet = false; private side = SIDE; private todo = new Set<string>();
  private busy(): boolean { if (this.state!.by === 'auto' && !this.quiet && this.d.reading?.()) this.stop('closed'); return this.stopped(); }
  private trouble(sourceId: string, why: Why, work: string, e: { url?: string; said?: string } = {}, until?: number): void {
    if (why === 'needs-page' && !e.url) { const home = this.sources.get(sourceId)?.home; if (home) e = { ...e, url: home }; }
    const t = this.state!.troubles.find((x) => x.sourceId === sourceId && x.why === why); if (t) { if (!t.works.includes(work)) t.works.push(work); if (!t.url && e.url) t.url = e.url; if (!until) delete t.until; return; }
    this.state!.troubles.push({ sourceId, why, works: [work], ...(until ? { until } : {}), ...(e.url ? { url: e.url } : {}), ...(e.said && !until ? { said: e.said.slice(0, 300) } : {}) });
  }

  private async more(id: string, w: Collect, signal: AbortSignal, add: (r: SourceRef) => void): Promise<void> {
    const look = this.d.newParts, k = `${id}|${w.c.key}`; if (!look || !inParts(w.c.work) || !w.c.work.sourceRefs.some((r) => r.sourceId === id && r.part) || this.looked.has(k) || this.now() - (w.c.info.looked?.[id] ?? 0) < 3 * DAY) return; this.looked.add(k);
    try { const more = await look(w.c.work, id, signal); if (signal.aborted) return; (w.looked ??= []).push(id); if (more.length) { w.c = { ...w.c, work: { ...w.c.work, sourceRefs: [...w.c.work.sourceRefs, ...more] } }; for (const r of more.slice(0, PARTS_MOST)) add(r); (w.found ??= []).push(...more); } } catch { }
  }
  private looked = new Set<string>();

  private ground(w: Collect): Ground { const off = this.d.off?.(); return groundOf({ ...w.c, info: { ...w.c.info, ...(w.odd?.length ? { odd: [...((w.c.info as Odd).odd ?? []), ...w.odd] } : {}) } }, (id) => !!this.sources.get(id)?.supported && !off?.includes(id)); }
  private unweighed(w: Collect, l: SourceList): boolean {
    const ref = placeOfList(w.c.work, l), was = w.c.info.from?.[l.sourceId], g = this.ground(w); if (!ref || speaksFor(w.c.work, ref, g) !== 'open' || itsOwn(w.c.work, w.lists, g).includes(l)) return false;
    return !(w.c.info.checkedAt && was?.n === l.chapters.length && top(numbers(l)) <= (was.top ?? -1));
  }
  private async weigh(w: Collect): Promise<void> {
    const stop = this.stopper?.signal, ask = this.d.weigh; if (!ask || !stop) return;
    const page = async (ref: SourceRef): Promise<Tie | null> => {
      const c = new AbortController(), off = (): void => c.abort(), t = this.d.timeout ? setTimeout(off, this.d.timeout) : undefined; stop.addEventListener('abort', off); this.count(this.siteOf(ref.sourceId));
      try { return await orStopped(ask(w.c.work, ref, c.signal), c.signal).catch(() => null); } finally { clearTimeout(t); stop.removeEventListener('abort', off); }
    };
    const mark = (ref: SourceRef, tie: Tie): SourceRef => { const now = { ...ref, sure: tie === 'sure' }; w.c = { ...w.c, work: { ...w.c.work, sourceRefs: w.c.work.sourceRefs.map((r) => (r === ref ? now : r)) } }; (w.found ??= []).push(now); if (tie === 'other') (w.odd ??= []).push(placeKey(ref)); return now; };
    for (const l of w.lists) {
      const id = l.sourceId, ref = placeOfList(w.c.work, l); if (!ref || speaksFor(w.c.work, ref, this.ground(w)) !== 'open') continue; let tie: Tie | null = oneGiven(w.c.work) && itsOwn(w.c.work, w.lists, this.ground(w)).includes(l) ? 'sure' : null;
      if (!tie) { if (!this.unweighed(w, l)) continue; tie = await page(ref); if (stop.aborted) return; if (!tie) continue; }
      const now = mark(ref, tie);
      if (tie === 'weak') for (const r of w.c.work.sourceRefs.filter((x) => x.sure === undefined && this.sources.get(x.sourceId)?.supported).slice(0, OTHERS)) { if (oneGiven(w.c.work)) break; const t = await page(r); if (stop.aborted) return; if (t) mark(r, t); }
      const g = this.ground(w); if (tie === 'sure' || !w.c.entry || speaksFor(w.c.work, now, g) !== 'no' || (tie === 'weak' && !oneGiven(w.c.work))) continue;
      const rest = top([...w.lists.filter((x) => x !== l && speaks(w.c.work, x, g) !== 'no').flatMap(numbers), ...Object.entries(w.c.info.from ?? {}).flatMap(([x, f]) => (x !== id && f.top !== undefined && w.c.work.sourceRefs.some((r) => r.sourceId === x && speaksFor(w.c.work, r, g) !== 'no') ? [f.top] : []))]);
      if (rest >= 0) { const its = new Set(numbers(l)); await unlearn(w.c.entry, w.c.entry.lang ?? w.langs[0], (n) => its.has(n), rest, this.k); }
    }
  }

  async take(rounds: readonly PhoneRound[], sources: readonly EngineSource[], rest: () => Promise<void> = async () => undefined): Promise<RunState | null> {
    while (this.current) await this.current.catch(() => undefined); if (!rounds.length) return this.last();
    return (this.current = this.took(rounds, sources, rest).finally(() => { this.running = false; this.current = null; this.tell(true); }));
  }
  private async took(rounds: readonly PhoneRound[], sources: readonly EngineSource[], rest: () => Promise<void>): Promise<RunState> {
    await this.last(); this.running = true; const d = this.d, p = (d.prefs ?? updatePrefs.get)(), show = d.show ?? ((w: Work): boolean => mayKeep(w)); this.sources = new Map(sources.map((s) => [s.id, s])); this.quiet = false; const unseen = new Set<string>();
    for (const r of rounds) {
      const all = await this.candidates(), by = new Map(all.map((c) => [c.key, c])), here = hereOf(all), was = this.state, on = was?.at === r.at, end = r.end; if (on && was.ended) continue; const asked = [...r.works].filter(([key]) => by.has(key)), left = new Set(on ? was.left : end?.left ?? []); for (const [key, l] of asked) { for (const x of l) if (x.t === 'work' && !x.same) { if (x.items) unseen.delete(key); else unseen.add(key); } if (unseen.has(key)) { left.add(key); r.works.delete(key); } else left.delete(key); }
      const s: RunState = (this.state = on ? { ...was, stopped: undefined, ended: undefined } : { at: r.at, by: r.by, total: 0, done: 0, left: [], works: 0, chapters: 0, skipped: [], troubles: [], rests: {}, asked: 0 }); const n = asked.filter(([key]) => r.works.has(key)).length; s.total = on ? Math.max(was.total, was.done + n + left.size) : n + left.size; this.todo = new Set([...left, ...r.works.keys()]); this.heardNow = new Map(); this.tally.clear();
      const kept = await this.k.many<Sig | Ids>('sig:'), ops = new Map<string, Sig | Ids>(); for (const l of r.lists) {
        await rest(); s.asked = (s.asked ?? 0) + 1; if (l.t === 'md') { const M = d.many; if (!M) continue; const of = new Map<string, [string, string][]>(); for (const [src, m] of here) if (this.siteOf(src) === M.site) for (const u of m.keys()) { const id = M.id(u); if (id && id in l.said) of.set(id, [...(of.get(id) ?? []), [src, u]]); } const had = kept.get(M.site) as Ids | undefined; if (had && had.at >= l.at) continue; const ids = this.heardMany(here, of, had, new Map(Object.entries(l.said)), l.at); kept.set(M.site, ids); ops.set(`sig:${M.site}`, ids); continue; }
        const x = kept.get(l.s) as Sig | undefined, old = x?.v === l.v ? x : undefined; if (old && Math.max(old.at, old.badAt ?? 0) >= l.at) continue; const read = old?.top.length ? old : undefined;
        const sig: Sig = l.bad || !l.urls?.length ? { ...(old ?? { v: l.v, top: [], since: l.at, looks: 0, shown: 0, missed: 0 }), at: old?.at ?? l.at, bad: (old?.bad ?? 0) + 1, badAt: l.at } : this.heardIt(here, l.s, read, stood(read, l.urls, read ? meets(l.urls.map(short), read.top, !l.more) : -1), l.v, l.at); kept.set(l.s, sig); ops.set(`sig:${l.s}`, sig);
      }
      if (ops.size) await this.k.write([...ops]); if (r.lists.length) s.lists = [r.lists.length, r.lists.length];
      for (const [key, l] of asked) if (r.works.has(key)) { await rest(); if (!(await this.told(by.get(key)!, l, d.langs(by.get(key)!.entry)))) { left.add(key); r.works.delete(key); } } await rest(); await this.settle(); await this.judge().catch(() => undefined);
      if (!on) for (const c of all) { if (r.works.has(c.key) || left.has(c.key) || !meant(c, p, show)) continue; const why = skipOf(c, p, r.at); s.skipped.push({ key: c.key, why: why ?? (r.quiet.has(c.key) ? 'quiet' : c.work.sourceRefs.some((x) => this.sources.get(x.sourceId)?.supported) ? 'later' : 'nowhere') }); }
      s.left = [...left]; this.todo = new Set(left); if (r.stopped) s.stopped = 'user'; else if (left.size || end?.cut || !end) s.stopped = 'closed'; else s.ended = end.at; if (was && !on && was.at > r.at) this.state = was;
    }
    this.todo = new Set(this.state!.left); await this.fold().catch(() => undefined); await this.save(true); return this.state!;
  }
  private async told(c: Candidate, l: readonly PhoneLine[], langs: readonly Lang[]): Promise<boolean> {
    const s = this.state!, w: Collect = { c, langs, waiting: 0, next: [], lists: [], asked: [], failed: [], marks: new Map() }; const same: Same[] = []; for (const x of l) {
      if ((x.t === 'work' || x.t === 'no') && !this.sources.has(x.s)) continue;
      if (x.t === 'no') { if (!x.until) s.asked = (s.asked ?? 0) + 1; this.trouble(x.s, x.why, c.key, { url: x.link, said: x.said }, x.until); if (x.until) { w.rested = true; s.rests[x.s] = Math.max(s.rests[x.s] ?? 0, x.until); } else w.failed.push(x.s); continue; }
      if (x.t !== 'work') continue; s.asked = (s.asked ?? 0) + 1; if ((c.info.from?.[x.s]?.at ?? 0) >= x.at) continue; if (x.same) { same.push({ id: x.s, at: x.at }); continue; } const ref = c.work.sourceRefs.find((r) => r.sourceId === x.s && r.url === x.u); if (!ref || !x.items) continue; const src = this.sources.get(x.s), heard = this.heardNow.get(x.s);
      w.lists.push({ sourceId: x.s, url: x.u, edition: ref.edition, title: ref.title, ...partOfRef(ref), chapters: toldOf(x.items, x.u), ...(src?.lang && src.lang !== 'all' && src.lang !== 'multi' ? { lang: src.lang } : {}), marks: sourceMarks(src ?? {}) }); w.asked.push(ref); w.at = Math.max(w.at ?? 0, x.at); if (x.h) w.marks.set(x.s, `${x.h}.${lens(c, langs)}`); if (heard?.moved.has(x.u) && heard.before) w.since = heard.before;
    }
    if (this.d.weigh && w.lists.some((x) => this.unweighed(w, x))) return false;
    if (same.length) w.same = same[0].id; if (w.lists.length || w.failed.length || w.rested) await this.finish(w); else s.done++; if (same.length) { this.same.set(c.key, same); if (this.same.size >= SETTLE) await this.settle(); } this.tell(); return true;
  }

  private same = new Map<string, readonly Same[]>(); private settled = 0;
  private async leave(w: Collect): Promise<void> { if (!this.same.size) this.settled = Date.now(); this.same.set(w.c.key, [{ id: w.same!, at: this.now() }]); this.state!.done++; this.tell(); await this.facts(w.c.work); if (this.same.size >= SETTLE || Date.now() - this.settled > SETTLE_MS) await this.settle(); }
  private async facts(w: Work): Promise<void> { if (this.d.refresh && (this.d.prefs ?? updatePrefs.get)().facts && this.stopper) await this.d.refresh(w, this.stopper.signal).catch(() => undefined); }
  private async settle(): Promise<void> {
    const l = new Map(this.same); if (!l.size) return; this.same.clear(); try { await settleSame(this.k, l); } catch (e) { for (const [key, x] of l) this.same.set(key, x); throw e; } for (const key of l.keys()) this.todo.delete(key); await this.save(false);
  }
  private async finish(w: Collect): Promise<void> {
    const s = this.state!, key = w.c.key, now = w.at ?? this.now(), k = this.k, INFO = infoKey(key), KNOWN = knownKey(key), WATCH = watchKey(key), SAID = saidKey(key), DUE = dueKey(key);
    if (!(this.d.show ?? ((x: Work): boolean => mayKeep(x)))(w.c.work)) { this.over(key); return; }
    await this.weigh(w); if (w.lists.length) {
      const entry = (this.entries ? this.entries.get(key) : this.d.library.get(key)) ?? undefined; if (!entry && w.c.entry) { this.over(key); return; }
      let bad: unknown = null; const r = await k.together([INFO, KNOWN, WATCH, SAID, DUE], async (is) => {
        const info = (is.get(INFO) ?? {}) as WorkInfo, before = is.get(SAID) as Said | undefined; let r: Learned; try { r = learn({ ...w.c, info, entry }, { ...w, ground: this.ground(w), all: w.asked.length >= refsOf(w.c.work, this.ground(w)) }, (is.get(KNOWN) ?? []) as KnownChapter[], w.langs, now, before); } catch (e) { bad = e; return null; }
        if (w.odd) (r.info as Odd).odd = [...new Set([...((info as Odd).odd ?? []), ...w.odd])];
        if (w.looked) r.info.looked = { ...info.looked, ...Object.fromEntries(w.looked.map((id) => [id, now])) }; const ops: Op[] = [[KNOWN, r.known], [INFO, r.info]]; if (Object.keys(r.said).length && JSON.stringify(r.said) !== JSON.stringify(before ?? {})) ops.push([SAID, r.said]); const o = is.get(WATCH) as Watched | undefined;
        if (r.told.length && o) { const wishes = o.wishes.filter((x) => !r.told.some((y) => sameWish(x, y))); ops.push([WATCH, wishes.length ? { ...o, wishes } : undefined]); if (!wishes.length && !entry) ops.splice(0, ops.length, [KNOWN, undefined], [INFO, undefined], [SAID, undefined], [WATCH, undefined]); }
        if (r.due.length || r.told.length) { const due = is.get(DUE) as Due | undefined; ops.push([DUE, { at: now, rows: joinDue(due?.rows ?? [], r.due).slice(-100), wishes: [...(due?.wishes ?? []), ...r.told], ...(entry ? {} : { work: card(w.c.work) }) } satisfies Due]); }
        if (!r.rows.length && !r.now.length) await k.write(ops); else await k.together(['lognew'], async (l) => { const last = intoLog((l.get('lognew') ?? []) as LogRow[], r.rows, now); await k.write([...ops, ...(r.now.length || last.length > NEW_MAX ? await this.folded(last, r.now) : [['lognew', last] satisfies Op])]); }); return r;
      });
      if (!r) { console.error(bad); this.trouble(w.lists[0].sourceId, 'source-error', key); this.over(key); await this.save(false); return; }
      for (const ref of w.asked) { const saw = this.heardNow.get(ref.sourceId)?.saw?.(ref.url, w.c.info.from?.[ref.sourceId]?.at || undefined); if (saw === undefined || !r.rows.some((x) => x.s === ref.sourceId && (saw || !(x.at && x.at > s.at - HOUR)))) continue; const t = this.tally.get(ref.sourceId) ?? [0, 0]; t[saw ? 0 : 1]++; this.tally.set(ref.sourceId, t); }
      if (entry && w.lists.some((l) => w.lists.reduce((n, y) => n + (y.sourceId === l.sourceId ? y.chapters.length : 0), 0) !== w.c.info.from?.[l.sourceId]?.n)) this.d.keepLists?.(key, w.asked.map((ref, i) => ({ ref, chapters: w.lists[i].chapters })), w.at);
      if (w.found?.length) this.d.keepEntries?.(key, w.found); if (r.rows.length) { s.works++; s.chapters += r.rows.length; } if (r.rows.length || r.told.length) try { this.d.onFound?.({ key, work: w.c.work, rows: r.rows, told: r.told }); } catch (e) { console.error(e); }
      await this.facts(w.c.work);
    } else {
      if (w.failed.length) await k.change<WorkInfo>(INFO, (i) => { const from = { ...i?.from }; for (const id of w.failed) from[id] = { ...(from[id] ?? { n: 0, at: 0 }), fails: (from[id]?.fails ?? 0) + 1 }; return { ...i, from }; });
      if (!w.same) s.skipped.push({ key, why: w.failed.length ? 'failed' : 'resting' });
    }
    this.over(key); await this.save(false);
  }
  private async folded(last: readonly LogRow[], other: readonly LogRow[] = []): Promise<Op[]> { return [['log', changed(logsOf(new Map<string, unknown>([['log', await this.k.get('log')], ['lognew', last]]), this.now()), other)], ['lognew', undefined]]; }
  private fold(): Promise<void> { return this.k.together(['lognew'], async (l) => { const last = l.get('lognew') as LogRow[] | undefined; if (last?.length) await this.k.write(await this.folded(last)); }); }
  private over(key: string): void { this.todo.delete(key); this.state!.done++; this.tell(); }
  private save(now: boolean): Promise<void> {
    if (!now && Date.now() - this.saved < (this.d.saveEvery ?? SAVE_MS)) return this.saving; this.saved = Date.now(); if (this.running && this.state && !this.state.ended) this.state.left = [...this.todo];
    return (this.saving = this.saving.catch(() => undefined).then(async () => { const s = this.quiet && this.running ? null : structuredClone(this.state); if (s) s.done = Math.max(0, s.done - this.same.size); if (s) await this.k.write([['run', s], ['asks', this.counts]]); }));
  }
}
export interface Same { id: string; at: number }
export async function settleSame(k: Keep, l: ReadonlyMap<string, readonly Same[]>): Promise<void> {
  await k.together([...l.keys()].map(infoKey), async (is) => {
    const infoIs = (key: string): WorkInfo | undefined => is.get(infoKey(key)) as WorkInfo | undefined;
    const late = [...l].filter(([key, x]) => { const i = infoIs(key); return !!i && x.some((y) => passed(i, y.at)); }).map(([key]) => key), known = late.length ? await k.some<KnownChapter[]>(late.map(knownKey)) : null;
    await k.write([...l].flatMap(([key, x]): Op[] => { const was = infoIs(key), i = x.reduce((i, y) => (i?.from?.[y.id] ? unchanged(i, y.id, y.at, known?.get(knownKey(key))) : i), was); return i && i !== was ? [[infoKey(key), i]] : []; }));
  });
}
const orStopped = <T>(p: Promise<T>, signal: AbortSignal): Promise<T> => new Promise<T>((res, rej) => { const no = (): void => rej(new DOMException('stopped', 'AbortError')); if (signal.aborted) no(); signal.addEventListener('abort', no, { once: true }); p.then(res, rej).finally(() => signal.removeEventListener('abort', no)); });
function changed(old: readonly LogRow[], rows: readonly LogRow[]): readonly LogRow[] { if (!rows.length) return old; const by = new Map(rows.map((r) => [`${r.w} ${r.k}`, r])); return old.map((o) => { const r = by.get(`${o.w} ${o.k}`); return r ? { ...r, f: o.f, ...(o.c ? { c: o.c } : {}) } : o; }); }
export function intoLog(old: readonly LogRow[], rows: readonly LogRow[], now: number): LogRow[] { const seen = new Set<string>(), out: LogRow[] = []; for (const r of [...rows].reverse().concat(old)) { const k = `${r.w} ${r.k}`; if (seen.has(k) || now - r.f > LOG_DAYS * DAY) continue; seen.add(k); out.push(r); } return out.slice(0, LOG_MAX); }

export function unchecked(s: RunState, here: (work: string) => boolean): { n: number; why?: Why } {
  const out = new Set(s.skipped.filter((x) => (x.why === 'failed' || x.why === 'resting') && here(x.key)).map((x) => x.key)); if (!out.size) return { n: 0 };
  const by = new Map<Why, number>(); for (const t of s.troubles) { const n = t.works.filter((w) => out.has(w)).length; if (n) by.set(t.why, (by.get(t.why) ?? 0) + n); } const why = [...by].sort((a, b) => b[1] - a[1])[0]?.[0]; return { n: out.size, ...(why ? { why } : {}) };
}

export function leftAlone(s: RunState, here: (work: string) => boolean): { n: number; why: [Skip, number][] } {
  const by = new Map<Skip, number>(); let n = 0; for (const x of s.skipped) if ((x.why === 'unread' || x.why === 'unstarted' || OURS.has(x.why)) && here(x.key)) { n++; by.set(x.why, (by.get(x.why) ?? 0) + 1); }
  return { n, why: [...by].sort((a, b) => b[1] - a[1]) };
}

export type UpdateFlag = 'unread' | 'downloaded' | 'started' | 'bookmarked';
export interface UpdateItem { row: LogRow; read: boolean; marked: boolean; downloaded: boolean; fresh: boolean }
export interface UpdateDay { day: number; at: number; works: { key: string; work: Work; title: string; items: UpdateItem[] }[]; n: number }
export interface UpdatesIn { log: readonly LogRow[]; entries: readonly LibraryEntry[]; infos: ReadonlyMap<string, WorkInfo>; filter?: Partial<Record<UpdateFlag, 1 | -1>>; cats?: InOut; groupsOut?: boolean; seenAt?: number; downloaded?: (work: string, chapter: ChapterKey) => boolean; title?: Parameters<typeof shownTitle>[1]; show?: (w: Work) => boolean }
export function updateDays(o: UpdatesIn): UpdateDay[] {
  const show = o.show ?? ((w: Work): boolean => mayKeep(w)); const lib = new Set(o.entries.map((e) => e.workKey)); const by = new Map(inOneGo(() => o.entries.filter((e) => show(e.work))).map((e) => [e.workKey, { e, m: marksIn(e.readKeys), i: o.infos.get(e.workKey) ?? {} }])); const days = new Map<number, Map<string, UpdateItem[]>>(); const f = o.filter ?? {};
  for (const row of rowsShown(o.log, (r) => by.get(r.w)?.e.work ?? r.c, (r) => r.t)) {
    let x = by.get(row.w); if (!x && row.c && !lib.has(row.w) && show(row.c)) by.set(row.w, (x = { e: { workKey: row.w, work: row.c, category: [], preferredGroups: [], readKeys: [], addedAt: 0 }, m: marksIn([]), i: o.infos.get(row.w) ?? {} })); if (!x || (o.cats && !inCategories(x.e.category, o.cats)) || (!o.groupsOut && row.g?.length && x.i.groupsOut?.length && row.g.every((g) => x.i.groupsOut!.includes(g)))) continue;
    const it: UpdateItem = { row, read: x.m.has(row.k), marked: !!x.i.marks?.includes(row.k), downloaded: !!o.downloaded?.(row.w, row.k), fresh: row.f > (o.seenAt ?? 0) }; const has = { unread: !it.read, downloaded: it.downloaded, bookmarked: it.marked, started: x.e.readKeys.length > 0 || !!x.e.last };
    if ((Object.entries(f) as [UpdateFlag, 1 | -1 | undefined][]).some(([k, v]) => v && has[k] !== (v === 1))) continue;
    const d = dayOf(row.f); let ws = days.get(d); if (!ws) days.set(d, ws = new Map()); const l = ws.get(row.w); if (l) l.push(it); else ws.set(row.w, [it]);
  }
  return [...days].sort((a, b) => b[0] - a[0]).map(([day, ws]) => ({ day, at: dayStart(day), n: [...ws.values()].reduce((n, l) => n + l.length, 0), works: [...ws].map(([key, items]) => { const w = by.get(key)!.e.work; return { key, work: w, title: shownTitle(w, o.title), items: items.sort((a, b) => (b.row.n ?? Infinity) - (a.row.n ?? Infinity)) }; }) }));
}
export const freshCount = (o: Omit<UpdatesIn, 'filter'>): number => updateDays(o).reduce((n, d) => n + d.works.reduce((m, w) => m + w.items.filter((i) => i.fresh && !i.read).length, 0), 0);

export interface Notice { key: string; work: Work; title: string; chapters: number; numbers: number[]; more: number; told: boolean; rows: LogRow[] }
export function notices(found: readonly Found[], o: { title?: Parameters<typeof shownTitle>[1]; show?: (w: Work) => boolean } = {}): Notice[] {
  const show = o.show ?? ((w: Work): boolean => mayKeep(w, 'notify')); return found.filter((f) => show(f.work)).map((f) => { const nums = [...new Set(f.rows.map((r) => r.n).filter((n): n is number => n !== undefined))].sort((a, b) => a - b); const numbers = nums.slice(0, 5); return { key: f.key, work: f.work, title: shownTitle(f.work, o.title), chapters: f.rows.length, numbers, more: numbers.length ? f.rows.length - numbers.length : 0, told: f.told.length > 0, rows: f.rows }; });
}
