// Checking the library for new chapters: which works are worth asking for now, from which sources, one request at a
// time to each site and a few sites side by side, what is really new, what failed and why. A check can be stopped, and
// goes on where it was — also after the app was closed. It never opens a site's page: a site that wants to see the
// reader waits (its other works go on elsewhere), and the page is the reader's to open.
// The rules of what to skip are ported from Mihon's LibraryUpdateJob.kt and LibraryUpdateNotifier.kt
// (commit e432937015fd6a8ba91f9cfec4e1692e6a265c3c), Copyright © 2015 Javier Tomás, © 2024 Mihon Open Source Project,
// Apache License 2.0 (NOTICE.md). Changed: a work has several sources, of which the best few are asked; a finished series
// is still asked for until its translation is finished too; a first look only learns what is there.
import { infosFor } from './adopt';
import type { SourceList, ChapterTable } from './chapters';
import { buildChapters, oneshot } from './chapters';
import { EngineError, type EngineErrorKind, type EngineSource, type MangaEngine } from './engine';
import { checkPeople, type Person } from './follow';
import { mayKeep } from './gate';
import { choice, keep, obj, oneOf, strings, type Keep, type LibraryPort, type Op } from './keep';
import { chaptersIn, counted, infoKey, isRead, joinKnown, knownKey, marksIn, tidy, toKnown, unsaid, type KnownChapter, type WorkInfo } from './known';
import { langMatch } from './lang';
import { shownTitle } from './titles';
import type { ChapterKey, ChapterRow, Lang, LibraryEntry, Release, SourceRef, Work } from './types';
import { dayOf, dayStart, expectNext, inCategories, liveCats, notYet, type InOut } from './upcoming';

/* ---------- the reader's choices ---------- */
export const EVERY = [0, 6, 12, 24, 48, 72, 168] as const;
export interface UpdatePrefs {
  /** Hours between two checks; 0: only by hand. */
  every: typeof EVERY[number];
  /** Only on Wi-Fi, only where data is not counted, only while charging. */
  wifi: boolean; unmetered: boolean; charging: boolean;
  /** Categories checked and left out ('': works in none). */
  cats: InOut;
  /** Not asked for: works with chapters left to read, finished ones, ones not begun, ones whose next chapter is not expected yet. */
  unread: boolean; finished: boolean; unstarted: boolean; early: boolean;
  /** Names, covers and tags asked for again along the way. */
  facts: boolean;
  notify: boolean;
}
const bool = (x: unknown, or: boolean): boolean => (typeof x === 'boolean' ? x : or);
export const updatePrefs = choice<UpdatePrefs>('kt.manga.updates', (x) => { const o = obj(x), c = obj(o.cats); return { every: oneOf(o.every, EVERY, 12), wifi: bool(o.wifi, false), unmetered: bool(o.unmetered, false), charging: bool(o.charging, false), cats: { in: strings(c.in), out: strings(c.out) }, unread: bool(o.unread, false), finished: bool(o.finished, true), unstarted: bool(o.unstarted, false), early: bool(o.early, true), facts: bool(o.facts, false), notify: bool(o.notify, true) }; });
export interface Conditions { online: boolean; wifi?: boolean; metered?: boolean; charging?: boolean }
/** Whether a check by itself is due, and may run as things are; else when it is, or what it waits for. */
export function due(p: UpdatePrefs, lastAt: number | undefined, now: number, c: Conditions): 'now' | { at: number } | 'off' | 'offline' | 'wifi' | 'metered' | 'charging' {
  if (!p.every) return 'off'; const at = (lastAt ?? 0) + p.every * 36e5; if (lastAt && at > now && lastAt <= now) return { at };
  return !c.online ? 'offline' : p.wifi && !c.wifi ? 'wifi' : p.unmetered && c.metered ? 'metered' : p.charging && !c.charging ? 'charging' : 'now';
}

/* ---------- told when it is out ---------- */
/** One wish: this chapter, any from this number on, or — with neither — the first there is; in this language or any. */
export interface Wish { lang?: Lang; key?: ChapterKey; from?: number; at: number }
export interface Watched { work: Work; wishes: Wish[] }
const watchKey = (work: string): string => `watch:${work}`;
const card = (w: Work): Work => ({ ...w, synopses: [], relations: undefined, titles: w.titles.slice(0, 6) });
const sameWish = (a: Omit<Wish, 'at'>, b: Omit<Wish, 'at'>): boolean => a.lang === b.lang && a.key === b.key && a.from === b.from;
export const watched = (k: Keep = keep()): Promise<Map<string, Watched>> => k.many<Watched>('watch:');
/** Works need not be in the library for this: they are asked for with it until it is out. */
export const wishFor = (w: Work, wish: Omit<Wish, 'at'>, now = Date.now(), k: Keep = keep()): Promise<Watched | undefined> => k.change<Watched>(watchKey(w.key), (o) => ({ work: card(w), wishes: [...(o?.wishes ?? []).filter((x) => !sameWish(x, wish)), { ...wish, at: now }].slice(-20) }));
export const unwish = (work: string, wish?: Omit<Wish, 'at'>, k: Keep = keep()): Promise<Watched | undefined> => k.change<Watched>(watchKey(work), (o) => { const wishes = wish ? (o?.wishes ?? []).filter((x) => !sameWish(x, wish)) : []; return o && wishes.length ? { ...o, wishes } : undefined; });
const comes = (c: KnownChapter, w: Wish): boolean => (!w.lang || c.l.some((l) => langMatch(l, w.lang!) > 0)) && (w.key !== undefined ? c.k === w.key : w.from !== undefined ? c.n !== undefined && c.n >= w.from : true);

/* ---------- which works ---------- */
/** `resting`: every source it has is left alone for now; `nowhere`: no source to ask. */
export type Skip = 'once' | 'finished' | 'unread' | 'unstarted' | 'early' | 'resting' | 'nowhere';
export interface Candidate { key: string; work: Work; entry?: LibraryEntry; info: WorkInfo; wishes: Wish[] }
export interface Plan { go: { c: Candidate; refs: SourceRef[] }[]; skipped: { key: string; why: Skip }[] }
/** Its translation is finished too: every chapter there is, or nothing new for four months when nobody says how many. */
export function isOver(w: Pick<Work, 'status' | 'chapters' | 'format'>, i: Pick<WorkInfo, 'top' | 'total' | 'newestAt'>, now: number): boolean {
  if (w.status !== 'finished' && w.status !== 'cancelled') return false; if (w.chapters && w.status === 'finished') return (i.top ?? 0) >= w.chapters; return !!i.total && now - (i.newestAt ?? 0) > 120 * 864e5;
}
function skipOf(c: Candidate, p: UpdatePrefs, now: number): Skip | null {
  if (c.wishes.length || !c.info.checkedAt) return null; const i = c.info, e = c.entry; const started = !!e && (e.readKeys.length > 0 || !!e.last);
  if (c.work.format === 'oneshot' && i.total) return 'once';
  if (p.finished && isOver(c.work, i, now)) return 'finished';
  if (p.unread && i.unread) return 'unread';
  if (p.unstarted && i.total && !started) return 'unstarted';
  return p.early && notYet(i.next, now) ? 'early' : null;
}
export interface Asking { sources: ReadonlyMap<string, EngineSource>; /** Switched off by the reader. */ off?: readonly string[]; /** The reader's order. */ order?: readonly string[]; /** Resting until then. */ rests?: Readonly<Record<string, number>>; now: number; most?: number }
export const PER_WORK = 3;
/** The few sources worth asking for a work: in its language, the one it is read from, those that were furthest along,
 *  and one never asked, so that each gets its chance. */
export function pickSources(c: Pick<Candidate, 'work' | 'entry' | 'info'>, langs: readonly Lang[], o: Asking): SourceRef[] {
  const from = c.info.from ?? {}; const best = Math.max(0, ...Object.values(from).map((f) => f.top ?? 0)); const last = c.entry?.last?.releaseId.split('|', 1)[0]; const rank = new Map((o.order ?? []).map((id, i) => [id, i]));
  const seen = new Set<string>(); const list = c.work.sourceRefs.filter((r) => { const k = `${r.sourceId}|${r.url}`; const s = o.sources.get(r.sourceId); if (seen.has(k) || !s?.supported || o.off?.includes(r.sourceId) || (o.rests?.[r.sourceId] ?? 0) > o.now) return false; seen.add(k); return true; });
  const speaks = (r: SourceRef): number => { const l = o.sources.get(r.sourceId)!.lang; return l === 'all' || l === 'multi' || l === '' || langs.some((x) => langMatch(l, x) > 0) ? 1 : 0; };
  const own = list.filter(speaks); const score = (r: SourceRef): number => { const f = from[r.sourceId]; return (r.sourceId === last ? 8 : 0) + (f ? (f.n ? 2 : -4) + (best && f.top === best ? 3 : 0) - Math.min(6, 2 * (f.fails ?? 0)) : 4) + (r.edition === 'main' ? 1 : 0); };
  return (own.length ? own : list).sort((a, b) => score(b) - score(a) || (rank.get(a.sourceId) ?? 1e6) - (rank.get(b.sourceId) ?? 1e6)).slice(0, o.most ?? PER_WORK);
}
/** What a check would do. Works that may not be shown are not asked for and not told about. `only`: these works, whatever
 *  the rules say (a work's own «check now», a retry). */
export function planUpdate(all: readonly Candidate[], p: UpdatePrefs, o: Asking & { langs: (c: Candidate) => readonly Lang[]; only?: ReadonlySet<string>; show?: (w: Work) => boolean }): Plan {
  const show = o.show ?? ((w: Work): boolean => mayKeep(w)); const go: Plan['go'] = [], skipped: Plan['skipped'] = [];
  for (const c of all) {
    if (!show(c.work) || (o.only && !o.only.has(c.key)) || (!o.only && c.entry && !c.wishes.length && !inCategories(c.entry.category, p.cats))) continue;
    const why = o.only ? null : skipOf(c, p, o.now); if (why) { skipped.push({ key: c.key, why }); continue; }
    const refs = pickSources(c, o.langs(c), o.only ? { ...o, rests: undefined } : o); if (refs.length) go.push({ c, refs }); else skipped.push({ key: c.key, why: pickSources(c, o.langs(c), { ...o, rests: undefined }).length ? 'resting' : 'nowhere' });
  }
  // (Those wished for first, then those not looked at for longest: a check that is cut short did the best it could.)
  go.sort((a, b) => Number(b.c.wishes.length > 0) - Number(a.c.wishes.length > 0) || (a.c.info.checkedAt ?? 0) - (b.c.info.checkedAt ?? 0)); return { go, skipped };
}

/* ---------- what was found ---------- */
/** One new chapter, as the Updates page lists it: `s` the source, `u` its address there, `f` when it was found. */
export interface LogRow { /** The work itself, when it is not in the library: one asked to be told about. */ c?: Work; w: string; k: ChapterKey; n?: number; t?: string; l: Lang; g?: string[]; s: string; u: string; at?: number; f: number }
export interface Found { key: string; work: Work; rows: LogRow[]; /** Wishes that came true. */ told: Wish[] }
const LOG_MAX = 2000, LOG_DAYS = 90;
export const updatesLog = async (k: Keep = keep()): Promise<LogRow[]> => (await k.get<LogRow[]>('log')) ?? [];

interface Lists { lists: SourceList[]; asked: string[]; failed: string[]; all: boolean }
/** What the answers mean for one work: its chapters as they are known now, and what of them is news. */
export function learn(c: Candidate, x: Lists, old: readonly KnownChapter[], langs: readonly Lang[], now: number): { known: KnownChapter[]; info: WorkInfo; rows: LogRow[]; told: Wish[] } {
  const table: ChapterTable = buildChapters({ lists: x.lists, resets: c.work.resetsPerVolume, oneshot: oneshot(c.work), languages: langs }); const marks = marksIn(c.entry?.readKeys ?? []); const fresh = toKnown(table.rows, table.volumes, now, c.info.groupsOut);
  const keepKeys = new Set<ChapterKey>([...(c.info.marks ?? []), ...(c.entry?.readKeys ?? [])]); const known = joinKnown(old, fresh, x.all && !x.failed.length, keepKeys);
  const rank = (ls: readonly Lang[]): number => { let b = langs.length; for (const l of ls) langs.forEach((w, i) => { if (i < b && langMatch(l, w) > 0) b = i; }); return b; };
  // (Chapters that say no language are read as they are where none says one of his; and one known without a language is
  // the same chapter when its source says it at last.)
  const named = [...old, ...fresh].some((k) => rank(k.l) < langs.length); const place = (ls: readonly Lang[]): number => { const r = rank(ls); return r < langs.length || named || !unsaid(ls) ? r : langs.length - 1; };
  const was = new Map(old.map((k) => [k.k, k])); const top = langs.map((_, i) => Math.max(-1, ...old.filter((k) => k.n !== undefined && (unsaid(k.l) || rank(k.l) <= i)).map((k) => k.n!))); const before = c.info.from ?? {};
  const byKey = new Map<ChapterKey, ChapterRow>([...table.rows, ...table.volumes].map((r) => [r.key, r])); const rows: LogRow[] = []; const out = new Set(c.info.groupsOut);
  const offered = (row: ChapterRow): Release[] => [...row.releases, ...(row.parts ?? []).flatMap((p) => p.releases)].filter((q) => q.access !== 'gone' && !(q.groups.length && q.groups.every((g) => out.has(g)))).sort((a, b) => rank([a.lang]) - rank([b.lang]));
  if (old.length) for (const k of fresh) {
    const r = place(k.l), o = was.get(k.k); if (r >= langs.length || (o && (unsaid(o.l) || rank(o.l) <= r)) || isRead(k, marks)) continue;
    const row = byKey.get(k.k); const rel = row && offered(row); if (!rel?.length) continue;
    // (A source only just linked brings its whole list: of that only what goes further than before is new.)
    const usual = rel.find((q) => q.places.some((p) => before[p.sourceId])); if (!usual && !(k.n !== undefined && k.n > top[r])) continue; const q = usual ?? rel[0], p = q.places[0];
    rows.push(line(c, k, row!, q, p, now));
  }
  const told: Wish[] = []; for (const w of c.wishes) {
    const hit = fresh.filter((k) => comes(k, w)).sort((a, b) => (a.n ?? Infinity) - (b.n ?? Infinity))[0]; if (!hit) continue; told.push(w); if (rows.some((x) => x.k === hit.k)) continue; const row = byKey.get(hit.k)!;
    const q = offered(row).find((x) => !w.lang || langMatch(x.lang, w.lang) > 0); if (q) rows.push(line(c, hit, row, q, q.places[0], now));
  }
  const lang = c.entry?.lang ?? langs.find((l) => known.some((k) => rank(k.l) === langs.indexOf(l))) ?? langs[0]; const mine = chaptersIn(known, lang); const found = rows.length > 0;
  const next = mine.length ? expectNext(mine.map((k) => ({ at: k.at, seen: k.f })), { now, own: c.info.own, expected: c.info.next, found, changedAt: c.info.foundAt }) : undefined;
  const from: NonNullable<WorkInfo['from']> = { ...before }; for (const l of x.lists) { const own = table.rows.filter((r) => r.number !== null && r.releases.some((q) => q.places.some((p) => p.sourceId === l.sourceId) && (!lang || unsaid([q.lang]) || langMatch(q.lang, lang) > 0))); from[l.sourceId] = { n: l.chapters.length, ...(own.length ? { top: Math.max(...own.map((r) => r.number!)) } : {}), at: now }; } for (const id of x.failed) from[id] = { ...(from[id] ?? { n: 0 }), at: from[id]?.at ?? now, fails: (from[id]?.fails ?? 0) + 1 };
  const info = tidy({ ...c.info, ...counted(known, marks, lang), checkedAt: now, ...(found ? { foundAt: now } : {}), next: next?.next, every: next?.every, paused: next?.paused, guess: next?.guess, from });
  return { known, info, rows, told };
}
const line = (c: Candidate, k: KnownChapter, row: ChapterRow, q: Release, p: { sourceId: string; url: string }, now: number): LogRow => ({ ...(c.entry ? {} : { c: card(c.work) }), w: c.key, k: k.k, ...(k.n !== undefined ? { n: k.n } : {}), ...(row.title ? { t: row.title.slice(0, 120) } : {}), l: q.lang, ...(q.groups.length ? { g: q.groups.slice(0, 4) } : {}), s: p.sourceId, u: p.url, ...(k.at ? { at: k.at } : {}), f: now });

/* ---------- a check under way ---------- */
/** `empty`: a site that had chapters of a work answered with none. */
export type Why = EngineErrorKind | 'timeout' | 'resting' | 'empty';
export interface Trouble { sourceId: string; why: Why; works: string[]; /** The site's page, when it wants to see the reader. */ url?: string; said?: string }
export interface RunState {
  at: number; by: 'user' | 'auto'; ended?: number; /** Why it stopped before the end; it can go on. */ stopped?: 'user' | 'offline' | 'no-engine' | 'closed' | /** What was found could not be written down. */ 'store';
  total: number; done: number; /** Works still to be asked for (as last written down). */ left: string[]; works: number; chapters: number; /** New works by people followed. */ byPeople?: number;
  skipped: Plan['skipped']; troubles: Trouble[]; /** Sources left alone until then. */ rests: Record<string, number>;
}
export interface UpdateDeps {
  engine: Pick<MangaEngine, 'chapters'>; library: Pick<LibraryPort, 'all' | 'get' | 'on'>; sources: () => Promise<readonly EngineSource[]>;
  /** The languages a work is read in, the first one first. */
  langs: (e?: LibraryEntry) => readonly Lang[]; order?: () => readonly string[]; off?: () => readonly string[];
  keep?: Keep; prefs?: () => UpdatePrefs; /** The categories there are: one that is gone asks for nothing. */ cats?: () => readonly string[]; show?: (w: Work) => boolean; now?: () => number; online?: () => boolean;
  /** A work's names, cover and tags asked for again; what goes wrong there is nobody's concern. */
  refresh?: (w: Work, signal: AbortSignal) => Promise<unknown>;
  /** Everything a work brought: for the notification, and for downloading new chapters. */
  onFound?: (f: Found) => void;
  /** Everything by one person, for those followed (people.ts). */
  worksOf?: (p: Person, signal: AbortSignal) => Promise<readonly Work[]>;
  sideBySide?: number; timeout?: number; saveEvery?: number;
}
interface Job { ref: SourceRef; w: Collect; tries: number }
interface Collect { c: Candidate; langs: readonly Lang[]; waiting: number; lists: SourceList[]; asked: string[]; failed: string[]; all: boolean }
const DAY = 864e5;

export class Updates {
  state: RunState | null = null; running = false;
  /** The library as it was when the check began, until something changes in it. */
  private entries: Map<string, LibraryEntry> | null = null;
  private heard = new Set<(s: RunState) => void>(); private stopper: AbortController | null = null; private saved = 0; private saving: Promise<void> = Promise.resolve();
  constructor(private d: UpdateDeps) {}
  private get k(): Keep { return this.d.keep ?? keep(); }
  private now(): number { return this.d.now?.() ?? Date.now(); }
  on(f: (s: RunState) => void): () => void { this.heard.add(f); return () => { this.heard.delete(f); }; }
  private tell(): void { if (this.state) for (const f of [...this.heard]) f(this.state); }
  /** The last check as it was left; one that never ended was cut short by the app closing. */
  async last(): Promise<RunState | null> { if (!this.state) { const s = await this.k.get<RunState>('run'); if (s && !this.state) this.state = !s.ended && !s.stopped ? { ...s, stopped: 'closed' } : s; } return this.state; }
  canResume(): boolean { return !this.running && !!this.state?.left.length && !this.state.ended; }

  async candidates(): Promise<Candidate[]> {
    const entries = this.d.library.all(); this.entries = new Map(entries.map((e) => [e.workKey, e])); const infos = await infosFor(entries, this.k), wishes = await watched(this.k); const here = new Set(entries.map((e) => e.workKey));
    const out: Candidate[] = entries.map((e) => ({ key: e.workKey, work: e.work, entry: e, info: infos.get(e.workKey) ?? {}, wishes: wishes.get(e.workKey)?.wishes ?? [] }));
    for (const [key, w] of wishes) if (!here.has(key)) out.push({ key, work: w.work, info: infos.get(key) ?? {}, wishes: w.wishes }); return out;
  }
  /** A check of the library, or of some works whatever the rules say. One runs at a time: asked again, it is the one
   *  that runs. The check of a few works answers for itself, and mends what the last whole one says of them. */
  start(o: { by?: 'user' | 'auto'; only?: readonly string[] } = {}): Promise<RunState> { return (this.current ??= this.begin(o).finally(() => { this.current = null; })); }
  private current: Promise<RunState> | null = null;
  private async begin(o: { by?: 'user' | 'auto'; only?: readonly string[] }): Promise<RunState> {
    this.running = true; const whole = await this.last().catch(() => null);
    try {
      const s = await this.go(o, null); if (!o.only || !whole) return s; const asked = new Set(o.only);
      const kept = whole.troubles.map((t) => ({ ...t, works: t.works.filter((w) => !asked.has(w)) })).filter((t) => t.works.length); for (const t of s.troubles) { const x = kept.find((y) => y.sourceId === t.sourceId && y.why === t.why); if (x) x.works.push(...t.works); else kept.push(t); }
      const rests = { ...whole.rests }; for (const t of whole.troubles) if (t.works.some((w) => asked.has(w)) && !s.troubles.some((x) => x.sourceId === t.sourceId)) delete rests[t.sourceId];
      this.state = { ...whole, troubles: kept, rests: { ...rests, ...s.rests }, works: whole.works + s.works, chapters: whole.chapters + s.chapters }; await this.save(true).catch(() => undefined); return s;
    } finally { this.running = false; this.tell(); }
  }
  /** Goes on where the last one stopped; null: nothing was left. */
  async resume(): Promise<RunState | null> {
    await this.last(); if (this.current) return this.current; if (!this.canResume()) return null; const s = this.state!; this.running = true;
    return (this.current = this.go({ by: s.by, only: s.left }, s).finally(() => { this.running = false; this.current = null; this.tell(); }));
  }
  /** The works a source failed on asked for again (after its page was passed, or by hand). */
  retry(sourceId?: string): Promise<RunState> { const keys = new Set((this.state?.troubles ?? []).filter((t) => !sourceId || t.sourceId === sourceId).flatMap((t) => t.works)); return this.start({ by: 'user', only: [...keys] }); }
  stop(why: NonNullable<RunState['stopped']> = 'user'): void { if (this.running && this.state && !this.state.stopped) { this.state.stopped = why; this.stopper?.abort(); } }

  private async go(o: { by?: 'user' | 'auto'; only?: readonly string[] }, was: RunState | null): Promise<RunState> {
    const d = this.d, now = this.now(), said = (d.prefs ?? updatePrefs.get)(), p = d.cats ? { ...said, cats: liveCats(said.cats, d.cats()) } : said; await this.last(); const rests = o.by === 'auto' || was ? Object.fromEntries(Object.entries((was ?? this.state)?.rests ?? {}).filter(([, t]) => t > now)) : {};
    const all = await this.candidates(), sources = new Map((await d.sources()).map((s) => [s.id, s])); const langs = (c: Candidate): readonly Lang[] => d.langs(c.entry);
    const plan = planUpdate(all, p, { sources, off: d.off?.(), order: d.order?.(), rests, now, langs, only: o.only ? new Set(o.only) : undefined, show: d.show });
    this.state = was ? { ...was, stopped: undefined, total: was.done + plan.go.length, left: plan.go.map((g) => g.c.key), rests } : { at: now, by: o.by ?? 'user', total: plan.go.length, done: 0, left: plan.go.map((g) => g.c.key), works: 0, chapters: 0, skipped: plan.skipped, troubles: [], rests };
    const stopper = (this.stopper = new AbortController()); this.todo = new Set(this.state.left); this.quiet = !!o.only && !was; this.tell(); try { await this.save(true); } catch { this.state.stopped = 'store'; this.stopper = null; return this.state; } const deaf = d.library.on?.(() => { this.entries = null; });
    try { await this.ask(plan, langs); } finally { deaf?.(); }
    const s = this.state; s.left = [...this.todo]; if (!s.stopped && !o.only && d.worksOf) s.byPeople = (await checkPeople({ worksOf: d.worksOf, now: () => this.now(), keep: this.k, signal: stopper.signal, show: d.show }).catch(() => [])).length || undefined;
    if (!s.stopped) { s.ended = this.now(); s.left = []; } this.stopper = null; await this.save(true).catch(() => undefined); return s;
  }

  private ask(plan: Plan, langs: (c: Candidate) => readonly Lang[]): Promise<void> {
    const d = this.d, s = this.state!, stop = this.stopper!.signal; const queues = new Map<string, Job[]>(), busy = new Set<string>(), until = new Map<string, number>(), inRow = new Map<string, number>(); let active = 0, writing = 0;
    for (const g of plan.go) { const w: Collect = { c: g.c, langs: langs(g.c), waiting: g.refs.length, lists: [], asked: [], failed: [], all: g.refs.length === new Set(g.c.work.sourceRefs.map((r) => `${r.sourceId}|${r.url}`)).size }; for (const ref of g.refs) { const q = queues.get(ref.sourceId); const j = { ref, w, tries: 0 }; if (q) q.push(j); else queues.set(ref.sourceId, [j]); } }
    return new Promise<void>((over) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const pump = (): void => {
        clearTimeout(timer); if (stop.aborted) { if (!active && !writing) over(); return; } const now = this.now(); let soon = Infinity;
        while (active < (d.sideBySide ?? 5)) {
          // (The longest queue first, so that the sources are done at about the same time.)
          let best: string | null = null; soon = Infinity; for (const [id, q] of queues) { if (!q.length || busy.has(id)) continue; const t = until.get(id) ?? 0; if (t > now) { soon = Math.min(soon, t); continue; } if (best === null || q.length > queues.get(best)!.length) best = id; }
          if (best === null) break; const id = best, job = queues.get(id)!.shift()!; busy.add(id); active++; void one(id, job).finally(() => { busy.delete(id); active--; pump(); });
        }
        if (!active && !writing) { if (soon === Infinity) over(); else timer = setTimeout(pump, Math.max(1, soon - now)); } else if (soon < Infinity) timer = setTimeout(pump, Math.max(1, soon - now));
      };
      stop.addEventListener('abort', pump);
      const part = (j: Job): void => { if (--j.w.waiting === 0) { writing++; void this.finish(j.w).catch(() => this.stop('store')).finally(() => { writing--; pump(); }); } };
      const fail = (j: Job, why: Why, e?: EngineError): void => { this.trouble(j.ref.sourceId, why, j.w.c.key, e); j.w.failed.push(j.ref.sourceId); part(j); };
      const rest = (id: string, why: Why, e?: EngineError): void => { s.rests[id] = this.now() + DAY; const q = queues.get(id) ?? []; queues.set(id, []); for (const j of q) fail(j, why, e); };
      const one = async (id: string, j: Job): Promise<void> => {
        const c = new AbortController(); const off = (): void => c.abort(); stop.addEventListener('abort', off); let late = false; const t = setTimeout(() => { late = true; c.abort(); }, d.timeout ?? 60_000);
        try {
          const list = await orStopped(d.engine.chapters(id, j.ref.url, c.signal), c.signal); if (stop.aborted) return; const had = j.w.c.info.from?.[id];
          // (Nothing, where there was something: a site in trouble far more often than a work taken down. Believed the fourth time.)
          if (!list.length && had?.n && (had.fails ?? 0) < 3) { fail(j, 'empty'); return; } inRow.delete(id);
          j.w.lists.push({ sourceId: id, edition: j.ref.edition, title: j.ref.title, chapters: list, ...(langOf(id) ? { lang: langOf(id) } : {}) }); j.w.asked.push(id); part(j);
        } catch (err) {
          if (stop.aborted) return; const e = err instanceof EngineError ? err : undefined; const why: Why = late ? 'timeout' : e?.kind ?? 'source-error';
          if (why === 'no-engine') { this.stop('no-engine'); return; } if ((why === 'network' || why === 'timeout') && d.online?.() === false) { this.stop('offline'); return; }
          if (why === 'limited') { const wait = (e?.detail.retryAfter ?? 30 * 2 ** j.tries) * 1000; if (wait <= 600_000 && j.tries < 3) { j.tries++; until.set(id, this.now() + wait); queues.get(id)!.unshift(j); return; } fail(j, why, e); rest(id, why, e); return; }
          fail(j, why, e); if (why === 'gone' || why === 'locked') return;
          const n = (inRow.get(id) ?? 0) + 1; inRow.set(id, n); if (n >= 3 || why === 'needs-page' || why === 'untrusted' || why === 'unsupported' || why === 'own-solver') rest(id, why, e);
        } finally { clearTimeout(t); stop.removeEventListener('abort', off); }
      };
      const langOf = (id: string): Lang | undefined => this.langs.get(id);
      void d.sources().then((l) => { this.langs = new Map(l.filter((x) => x.lang && x.lang !== 'all' && x.lang !== 'multi').map((x) => [x.id, x.lang])); pump(); }, () => pump());
    });
  }
  private langs = new Map<string, Lang>(); private quiet = false; private todo = new Set<string>();
  private trouble(sourceId: string, why: Why, work: string, e?: EngineError): void { const t = this.state!.troubles.find((x) => x.sourceId === sourceId && x.why === why); if (t) { if (!t.works.includes(work)) t.works.push(work); if (!t.url && e?.detail.url) t.url = e.detail.url; return; } this.state!.troubles.push({ sourceId, why, works: [work], ...(e?.detail.url ? { url: e.detail.url } : {}), ...(e?.message ? { said: e.message.slice(0, 300) } : {}) }); }

  /** One work's answers are in. What is known of it and what is news are written at once: neither is there without the
   *  other, whenever the app is closed. */
  private async finish(w: Collect): Promise<void> {
    const s = this.state!, key = w.c.key, now = this.now(), k = this.k, INFO = infoKey(key), KNOWN = knownKey(key), WATCH = watchKey(key);
    if (w.lists.length) {
      const entry = (this.entries ? this.entries.get(key) : this.d.library.get(key)) ?? undefined; if (!entry && w.c.entry) { this.over(key); return; } // (taken out of the library meanwhile)
      let bad: unknown = null; const r = await k.together([INFO, KNOWN, WATCH], async (is) => {
        // (Read again: a chapter may have been read, a note written while the sites were asked.)
        const info = (is.get(INFO) ?? {}) as WorkInfo; let r: ReturnType<typeof learn>; try { r = learn({ ...w.c, info, entry }, w, (is.get(KNOWN) ?? []) as KnownChapter[], w.langs, now); } catch (e) { bad = e; return null; }
        const ops: Op[] = [[KNOWN, r.known], [INFO, r.info]]; const o = is.get(WATCH) as Watched | undefined;
        if (r.told.length && o) { const wishes = o.wishes.filter((x) => !r.told.some((y) => sameWish(x, y))); ops.push([WATCH, wishes.length ? { ...o, wishes } : undefined]); if (!wishes.length && !entry) ops.splice(0, 2, [KNOWN, undefined], [INFO, undefined]); }
        if (!r.rows.length) await k.write(ops); else await k.together(['log'], (l) => k.write([...ops, ['log', intoLog((l.get('log') ?? []) as LogRow[], r.rows, now)]])); return r;
      });
      if (!r) { console.error(bad); this.trouble(w.lists[0].sourceId, 'source-error', key); this.over(key); await this.save(false); return; }
      if (r.rows.length) { s.works++; s.chapters += r.rows.length; } if (r.rows.length || r.told.length) try { this.d.onFound?.({ key, work: w.c.work, rows: r.rows, told: r.told }); } catch (e) { console.error(e); }
      if (this.d.refresh && (this.d.prefs ?? updatePrefs.get)().facts && this.stopper) await this.d.refresh(w.c.work, this.stopper.signal).catch(() => undefined);
    } else await k.change<WorkInfo>(INFO, (i) => { const from = { ...i?.from }; for (const id of w.failed) from[id] = { ...(from[id] ?? { n: 0, at: now }), fails: (from[id]?.fails ?? 0) + 1 }; return { ...i, from }; });
    this.over(key); await this.save(false);
  }
  private over(key: string): void { this.todo.delete(key); this.state!.done++; this.tell(); }
  /** How far it is, written every few seconds. */
  private save(now: boolean): Promise<void> {
    if (!now && Date.now() - this.saved < (this.d.saveEvery ?? 3000)) return this.saving; this.saved = Date.now(); if (this.running && this.state && !this.state.ended) this.state.left = [...this.todo];
    return (this.saving = this.saving.catch(() => undefined).then(async () => { const s = this.quiet && this.running ? null : structuredClone(this.state); if (s) await this.k.set('run', s); }));
  }
}
/** An answer, or the end of waiting for it, whatever the other side does with the signal. */
const orStopped = <T>(p: Promise<T>, signal: AbortSignal): Promise<T> => new Promise<T>((res, rej) => { const no = (): void => rej(new DOMException('stopped', 'AbortError')); if (signal.aborted) no(); signal.addEventListener('abort', no, { once: true }); p.then(res, rej).finally(() => signal.removeEventListener('abort', no)); });
/** The newest first; the same chapter once (in the language that came last). */
export function intoLog(old: readonly LogRow[], rows: readonly LogRow[], now: number): LogRow[] { const seen = new Set<string>(), out: LogRow[] = []; for (const r of [...rows].reverse().concat(old)) { const k = `${r.w} ${r.k}`; if (seen.has(k) || now - r.f > LOG_DAYS * DAY) continue; seen.add(k); out.push(r); } return out.slice(0, LOG_MAX); }

/* ---------- the Updates page ---------- */
export type UpdateFlag = 'unread' | 'downloaded' | 'started' | 'bookmarked';
export interface UpdateItem { row: LogRow; read: boolean; marked: boolean; downloaded: boolean; /** Found since the page was last looked at. */ fresh: boolean }
export interface UpdateDay { day: number; at: number; works: { key: string; work: Work; title: string; items: UpdateItem[] }[]; n: number }
export interface UpdatesIn { log: readonly LogRow[]; entries: readonly LibraryEntry[]; infos: ReadonlyMap<string, WorkInfo>; filter?: Partial<Record<UpdateFlag, 1 | -1>>; /** Categories shown and left out ('': works in none, and those not in the library). */ cats?: InOut; /** Chapters found before their group was left out are listed too. */ groupsOut?: boolean; seenAt?: number; downloaded?: (work: string, chapter: ChapterKey) => boolean; title?: Parameters<typeof shownTitle>[1]; show?: (w: Work) => boolean }
/** What was found, by day and work, the newest first. Works no longer in the library (unless they were asked to be told
 *  about), or not to be shown, and chapters of
 *  groups left out are not there. */
export function updateDays(o: UpdatesIn): UpdateDay[] {
  const show = o.show ?? ((w: Work): boolean => mayKeep(w)); const lib = new Set(o.entries.map((e) => e.workKey)); const by = new Map(o.entries.filter((e) => show(e.work)).map((e) => [e.workKey, { e, m: marksIn(e.readKeys), i: o.infos.get(e.workKey) ?? {} }])); const days = new Map<number, Map<string, UpdateItem[]>>(); const f = o.filter ?? {};
  for (const row of o.log) {
    let x = by.get(row.w); if (!x && row.c && !lib.has(row.w) && show(row.c)) by.set(row.w, (x = { e: { workKey: row.w, work: row.c, category: [], preferredGroups: [], readKeys: [], addedAt: 0 }, m: marksIn([]), i: o.infos.get(row.w) ?? {} })); if (!x || (o.cats && !inCategories(x.e.category, o.cats)) || (!o.groupsOut && row.g?.length && x.i.groupsOut?.length && row.g.every((g) => x.i.groupsOut!.includes(g)))) continue;
    const it: UpdateItem = { row, read: x.m.has(row.k), marked: !!x.i.marks?.includes(row.k), downloaded: !!o.downloaded?.(row.w, row.k), fresh: row.f > (o.seenAt ?? 0) }; const has = { unread: !it.read, downloaded: it.downloaded, bookmarked: it.marked, started: x.e.readKeys.length > 0 || !!x.e.last };
    if ((Object.entries(f) as [UpdateFlag, 1 | -1 | undefined][]).some(([k, v]) => v && has[k] !== (v === 1))) continue;
    const d = dayOf(row.f); let ws = days.get(d); if (!ws) days.set(d, ws = new Map()); const l = ws.get(row.w); if (l) l.push(it); else ws.set(row.w, [it]);
  }
  return [...days].sort((a, b) => b[0] - a[0]).map(([day, ws]) => ({ day, at: dayStart(day), n: [...ws.values()].reduce((n, l) => n + l.length, 0), works: [...ws].map(([key, items]) => { const w = by.get(key)!.e.work; return { key, work: w, title: shownTitle(w, o.title), items: items.sort((a, b) => (b.row.n ?? Infinity) - (a.row.n ?? Infinity)) }; }) }));
}
/** How many new chapters wait on the Updates page, for its badge: only of works that may be shown. */
export const freshCount = (o: Omit<UpdatesIn, 'filter'>): number => updateDays(o).reduce((n, d) => n + d.works.reduce((m, w) => m + w.items.filter((i) => i.fresh && !i.read).length, 0), 0);

/* ---------- the notification ---------- */
export interface Notice { key: string; work: Work; title: string; chapters: number; /** Up to five numbers in order; `more`: how many besides. */ numbers: number[]; more: number; told: boolean; /** The chapters themselves: their keys to mark them as read, their place to download them. */ rows: LogRow[] }
/** What to tell, a work at a time: nothing of works that may not be shown. */
export function notices(found: readonly Found[], o: { title?: Parameters<typeof shownTitle>[1]; show?: (w: Work) => boolean } = {}): Notice[] {
  const show = o.show ?? ((w: Work): boolean => mayKeep(w, 'notify')); return found.filter((f) => show(f.work)).map((f) => { const nums = [...new Set(f.rows.map((r) => r.n).filter((n): n is number => n !== undefined))].sort((a, b) => a - b); const numbers = nums.slice(0, 5); return { key: f.key, work: f.work, title: shownTitle(f.work, o.title), chapters: f.rows.length, numbers, more: numbers.length ? f.rows.length - numbers.length : 0, told: f.told.length > 0, rows: f.rows }; });
}
