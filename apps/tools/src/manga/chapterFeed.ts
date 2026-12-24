// The chapters of one work, asked from every extension that may be used: first those known to have it, then the others by
// its names, eight at once on a phone and sixteen on a computer. What came is shown as it comes. Which extensions have it
// is remembered for a week, their lists too, so the second opening is immediate and only the lists are looked at again.
// An extension that failed three times in a row rests for a day; one whose site wants to see the reader waits for him and
// stops nobody (sourceHealth.ts, the one record the search uses too); none is ever asked twice for the same thing by itself.
// A work that came out in parts has an entry for each of them: all of an extension's are asked, a few at a time, and once a
// day it is looked whether there are more.
import { db } from '../db';
import { buildChapters, buildChaptersLater, oneshot, type ChapterTable, type ChaptersIn, type Outline, type SourceList } from './chapters';
import { EngineError, mangaEngine, type EngineChapter, type EngineErrorKind, type EngineManga, type EngineSource, type MangaEngine } from './engine';
import { sourceFacts } from './facts';
import { handLinks } from './library';
import { langMatch, langTag, UNKNOWN } from './lang';
import { few, firstIsWhole, partQueries } from './partFind';
import { inParts, partsKnown, type PartsKnown } from './partPlace';
import { onPassed } from './passes';
import { asAsked, entrySays, isNever, listsShown, mayShow, sourcesFor, type Asked } from './policy';
import { mangaPrefs, readingLangs } from './prefs';
import { sourceMarks } from './releaseMarks';
import { didWell, resting, wake, wantsReader, went } from './sourceHealth';
import { normTitle, readTitle } from './titles';
import type { EditionId, Lang, SourceRef, Work, WorkFacts } from './types';
import { entryMarks } from './verTags';
import { keysOf, WorkPool } from './works';
import { uploadsIn } from './workRows';
import { setsOf } from './workStore';

/** `none`: it does not have the work. `check`: the site wants to see the reader. `maybe`: it has something of that name,
 *  and nothing says whether it is this work. */
export type AskState = 'waiting' | 'asking' | 'ok' | 'none' | 'maybe' | 'check' | 'failed' | 'resting';
export interface FeedSource {
  source: Slim; state: AskState; /** Switched off for this work. */ off: boolean; first: boolean;
  /** Its address of the work, and how many chapters it has in which languages. */
  url?: string; title?: string; /** Every entry it has of it, when the parts are entries of their own. */ urls?: string[]; count: number; langs: Lang[];
  /** The page to show the reader, when the site asks for him. */ page?: string; why?: EngineErrorKind;
  maybe?: { url: string; title: string }[];
}
export interface Feed { table: ChapterTable; sources: FeedSource[]; asked: number; of: number; done: boolean; /** When the lists shown were asked for. */ at?: number; /** Extensions that are here and may not be used for this work (for adults, and they are switched off). */ barred?: ReadonlySet<string> }

type Slim = Pick<EngineSource, 'id' | 'name' | 'lang' | 'home' | 'repo' | 'pkg' | 'version' | 'warning' | 'ownServer' | 'supported' | 'filters' | 'prefs' | 'latest'> & { icon?: string };
/** One entry's list; `p`: which part of the work it is. */
interface List { s: Slim; u: string; t?: string; e: EditionId; p?: number; at: number; c: EngineChapter[] }
interface Entry { u: string; t?: string; e: EditionId; p?: number }
interface Kept { v: 1; at: number; lists: List[]; /** When an extension was last looked through for more parts; -1: one of them did not answer. */ looked?: Record<string, number>; /** Asked and without it, when. */ none: Record<string, number> }

const DAY = 864e5, HOUR = 36e5; export const KEEP = 7 * DAY; const LOOK = 10_000, LIST = 20_000, BUILD = 250;
const KEY = 'mgc:';
/** Where the engine that runs the extensions is reached (its two shells put it there; the tests a made-up one). */
export const engineNow = (): MangaEngine | null => mangaEngine();

const slim = (s: EngineSource & { icon?: string }): Slim => ({ id: s.id, name: s.name, lang: s.lang, home: s.home, repo: s.repo, pkg: s.pkg, version: s.version, warning: s.warning, ownServer: s.ownServer, supported: s.supported, filters: s.filters, prefs: s.prefs, latest: s.latest, ...(s.icon ? { icon: s.icon } : {}) });
const kindOf = (e: unknown): EngineErrorKind | 'aborted' => { const x = e as Partial<EngineError> & { name?: string }; return x?.kind ?? (x?.name === 'AbortError' ? 'aborted' : 'source-error'); };
const FIRST = 3; const listKey = (l: List): string => `${l.s.id}|${l.u}`;
/** Entries of one extension that are asked, searches for its missing parts, and how many at once. */
const ENTRIES = 40, LOOKS = 6, SIDE = 3;
/** The names to look for it by, the likeliest first for this extension's language: three are tried everywhere, up to three
 *  more only where the reader's languages are and the first ones found nothing. */
export function namesFor(w: Pick<Work, 'titles' | 'origin'>, lang: string): string[] {
  const main = w.titles.filter((t) => t.kind === 'main'), all = [...main, ...w.titles.filter((t) => t.kind !== 'main')]; const tag = langTag(lang); const of = (f: (l: Lang) => boolean): string[] => all.filter((t) => f(t.lang ?? UNKNOWN)).map((t) => t.text);
  const en = of((l) => langMatch(l, 'en') > 0), roma = of((l) => /-Latn$/.test(l)), own = tag === UNKNOWN || langMatch(tag, 'en') > 0 ? [] : of((l) => langMatch(l, tag) > 0);
  const latin = all.filter((t) => /\p{Script=Latin}/u.test(t.text) && (!t.lang || t.lang === UNKNOWN || langMatch(t.lang, 'en') > 0 || /-Latn$/.test(t.lang))).map((t) => t.text); const out: string[] = [], seen = new Set<string>();
  // (Initials alone find everything and nothing.)
  for (const x of [own[0], en[0], roma[0], ...own.slice(1, 3), ...en.slice(1), ...latin, ...(tag === UNKNOWN ? [] : [all[0]?.text])]) { const k = x ? normTitle(x) : ''; if (!x || k.length < 2 || (/^[A-Z]{2,4}$/.test(x) && out.length) || seen.has(k)) continue; seen.add(k); out.push(x); if (out.length >= 2 * FIRST) break; } return out;
}
/** What is known of the work as one more answer beside the extensions' (when its catalogues' own are not at hand). */
export function factsOfWork(w: Work): WorkFacts {
  const from = w.ids.al ? 'al' : w.ids.md?.length ? 'md' : w.ids.mb ? 'mb' : w.key.replace(/^src:/, '').split('|')[0];
  return { from, at: w.key, ids: w.ids, titles: w.titles, authors: w.authors, year: w.year, format: w.format, origin: w.origin, status: w.status, genres: w.genres, synopses: w.synopses, ...(w.parts ? { parts: w.parts } : {}), cover: w.cover, banner: w.banner, adult: w.adult || undefined, full: true, ...(w.doujinshi ? { doujinshi: true } : {}), ...(w.longStrip ? { longStrip: true } : {}), relations: w.relations, score: w.score, chapters: w.chapters, volumes: w.volumes, ...(w.resetsPerVolume ? { resetsPerVolume: true } : {}), ...(w.magazines ? { magazines: w.magazines } : {}), ...(w.publishers ? { publishers: w.publishers } : {}), ...(w.began ? { began: w.began } : {}), ...(w.ended ? { ended: w.ended } : {}), ...(w.books ? { books: w.books } : {}) };
}

/** The names and the makers' spellings that other databases proved to be this work's (`tie`), put to its catalogue's own entry:
 *  an extension's entry is weighed against them as well. */
function alsoCalled(facts: readonly WorkFacts[]): readonly WorkFacts[] {
  const side = facts.filter((f) => f.tie), own = [...facts].reverse().find((f) => !f.tie && /^(?:al|md|mb)$/.test(f.from)); if (!side.length || !own) return facts; const have = new Set(own.titles.map((t) => normTitle(t.text)));
  const titles = side.flatMap((f) => f.titles).filter((t) => { const k = normTitle(t.text); if (have.has(k)) return false; have.add(k); return true; }); return [...facts, { ...own, titles: [...own.titles, ...titles], authorsAlt: [...new Set([...(own.authorsAlt ?? []), ...side.flatMap((f) => [...f.authors, ...(f.authorsAlt ?? [])])])] }];
}

export interface FeedOpts { engine: MangaEngine; work: Work; facts?: readonly WorkFacts[]; /** A computer: more at once. */ wide?: boolean; on: (f: Feed) => void; /** A list came that brought facts of its own (another name, a synopsis). */ onFacts?: (f: WorkFacts[]) => void }
export class ChapterFeed {
  private pool: WorkPool; private work: Work; private all = new Map<string, Slim>(); private state = new Map<string, AskState>(); private extra = new Map<string, Partial<FeedSource>>();
  /** By extension and address. */ private lists = new Map<string, List>(); private looked: Record<string, number> = {}; private none: Record<string, number> = {}; private outline: Outline | undefined; private table: ChapterTable = { rows: [], volumes: [], resets: false };
  private stopper = new AbortController(); private building: AbortController | null = null; private timer = 0; private done = false; private asked = new Set<string>(); private queue: Slim[] = []; private second: Slim[] = []; private tried = new Map<string, number>(); private busy = 0; private at?: number;
  constructor(private o: FeedOpts) { this.work = o.work; this.pool = new WorkPool(handLinks()).add(...(o.facts?.length ? alsoCalled(o.facts) : [factsOfWork(o.work)]));
    // (Every extension of a site goes on after one pass, from wherever its page was opened.)
    this.offPassed = onPassed((stands) => { for (const s of [...this.all.values()]) { const x = this.extra.get(s.id); if (x?.why === 'needs-page' && (stands(s.home) || stands(x.page ?? ''))) this.again(s.id); } });
  }
  private offPassed: () => void;

  now(): Feed {
    const sets = setsOf(this.work), off = new Set([...(sets.off ?? []), ...mangaPrefs().off]);
    // (18+ switched off while the page is open: what it hides goes at once.)
    const may = this.allowed(), sources = [...this.all.values()].filter((s) => may.has(s.id)).map((source): FeedSource => { const ls = this.of(source.id), l = ls[0]; return { source, state: this.state.get(source.id) ?? 'waiting', off: off.has(source.id), first: !!sets.first?.includes(source.id), count: ls.reduce((n, x) => n + x.c.length, 0), langs: this.langsOf(ls), ...(l ? { url: l.u, title: l.t } : {}), ...(ls.length > 1 ? { urls: ls.map((x) => x.u) } : {}), ...this.extra.get(source.id) }; })
      .map((f) => { if (!f.maybe) return f; const maybe = f.maybe.filter((m) => { const as = this.rated.get(`src:${f.source.id}|${m.url}`); return !!as && mayShow(as, 'library'); }); return maybe.length ? { ...f, maybe } : { ...f, maybe: undefined, state: f.state === 'maybe' ? 'none' as const : f.state }; });
    return { table: this.table, sources, asked: [...this.asked].filter((x) => may.has(x)).length, of: may.size, done: this.done, ...(this.at ? { at: this.at } : {}), barred: new Set([...this.barred, ...[...this.all.keys()].filter((x) => !may.has(x))]) };
  }
  private barred: string[] = []; private rated = new Map<string, Asked>();
  private allowed(): Set<string> { return new Set(sourcesFor(this.work, [...this.all.values()] as EngineSource[]).map((s) => s.id)); }
  /** An extension's lists: one, or one for each part or edition it has as an entry of its own. */
  private of(id: string): List[] { const out: List[] = []; for (const l of this.lists.values()) if (l.s.id === id) out.push(l); return out; }
  private has(id: string): boolean { for (const l of this.lists.values()) if (l.s.id === id) return true; return false; }
  private known: { w: Work; is: PartsKnown | undefined } | null = null;
  private get parts(): PartsKnown | undefined { return (this.known?.w === this.work ? this.known : (this.known = { w: this.work, is: partsKnown(this.work) })).is; }
  /** Which part of the work an entry is: as the page's work says, or what was found out here. */
  private partAt(id: string, u: string): number | undefined { const f = (r: { sourceId: string; url: string }): boolean => r.sourceId === id && r.url === u; return this.work.sourceRefs.find(f)?.part ?? this.pool.get(this.work.key)?.sourceRefs.find(f)?.part; }
  /** Where it was found, to be kept with the work (library.ts addEntries): the best few, and whoever has a part the others lack. */
  found(): SourceRef[] {
    const off = new Set([...(setsOf(this.work).off ?? []), ...mangaPrefs().off]), pool = this.pool.get(this.work.key)?.sourceRefs ?? [], by = new Map<string, List[]>(), may = this.allowed(); for (const l of this.lists.values()) if (may.has(l.s.id) && !off.has(l.s.id)) by.set(l.s.id, [...(by.get(l.s.id) ?? []), l]);
    const size = (ls: List[]): number => ls.reduce((n, l) => n + l.c.length, 0), parts = new Set<number>(), out: SourceRef[] = []; let n = 0;
    for (const ls of [...by.values()].sort((a, b) => Number(this.reads(b[0].s)) - Number(this.reads(a[0].s)) || size(b) - size(a))) {
      const mine = ls.map((l) => this.partAt(l.s.id, l.u) ?? l.p); if (n >= 4 && !mine.some((p) => p && !parts.has(p))) continue; n++;
      ls.slice(0, ENTRIES).forEach((l, i) => { const p = mine[i], had = pool.find((r) => r.sourceId === l.s.id && r.url === l.u); if (p) parts.add(p); out.push({ ...(had ?? { sourceId: l.s.id, url: l.u, ...(l.t ? { title: l.t } : {}), edition: l.e, linkedBy: 'title' as const, ...(l.s.warning === 'adult' ? { adult: true } : l.s.warning === 'mixed' && !this.work.rating ? { mixed: true } : {}) }), ...(p ? { part: p } : {}) }); });
    }
    return out.slice(0, 60);
  }
  /** (Asked of it: the entries it is known to have. Where none is a part, the first of them speaks for all.) */
  private entries(id: string): Entry[] {
    const out = new Map<string, Entry>(); for (const l of this.of(id)) out.set(l.u, { u: l.u, t: l.t, e: l.e, p: this.partAt(id, l.u) ?? l.p }); const refs = this.work.sourceRefs.filter((r) => r.sourceId === id);
    if (refs.some((r) => r.part) || this.apart) for (const r of refs) if (!out.has(r.url)) out.set(r.url, { u: r.url, t: r.title, e: r.edition, p: r.part });
    for (const x of this.proved.get(id) ?? []) if (!out.has(x.u) && (!out.size || this.apart)) out.set(x.u, { ...x, p: this.partAt(id, x.u) });
    if (!out.size && refs[0]) out.set(refs[0].url, { u: refs[0].url, t: refs[0].title, e: refs[0].edition }); return [...out.values()].slice(0, ENTRIES);
  }
  /** Entries that could not be told at first, and are its own after all. */ private proved = new Map<string, Entry[]>();
  /** One chapter is all there is of a work of several parts that is called like its first: the others stand under their
   *  own names, if anywhere. */
  private get onlyFirst(): boolean { return !!this.parts && firstIsWhole(this.parts) && this.lists.size > 0 && [...this.lists.values()].every((l) => new Set(l.c.map((c) => normTitle(c.name))).size === 1); }
  /** The work's parts are entries of their own somewhere. */
  private get apart(): boolean { if (inParts(this.work)) return true; for (const l of this.lists.values()) if (l.p) return true; return false; }
  private langsOf(ls: List[]): Lang[] { return [...new Set(ls.flatMap((l) => l.c.map((c) => langTag(c.lang ?? l.s.lang))))].filter((x) => x !== UNKNOWN).slice(0, 12); }
  /** Which work an extension's entry is; the same one, another, or it cannot be told. */
  private verdict(at: string): 'yes' | 'maybe' | 'no' {
    const out = this.pool.out(), mine = new Set(keysOf(this.work).map((k) => out.of.get(k)).filter(Boolean)), its = out.of.get(at); if (its && mine.has(its)) return 'yes';
    return out.maybe.some((m) => (mine.has(m.a) && m.b === its) || (mine.has(m.b) && m.a === its)) ? 'maybe' : 'no';
  }

  async start(o: { fresh?: boolean } = {}): Promise<void> {
    if (isNever(this.work)) { this.leave(); return; }
    const signal = this.stopper.signal; const kept = o.fresh ? null : await this.load(); if (signal.aborted) return;
    if (kept) {
      // (Its own list of extensions stands in until the engine has started, so a work opened before is there at once.)
      this.looked = kept.looked ?? {}; for (const l of sourcesOf(this.work, kept.lists)) { this.lists.set(listKey(l), l); this.all.set(l.s.id, l.s); this.state.set(l.s.id, 'ok'); } this.none = kept.none; this.at = kept.at;
      if (this.lists.size) { await this.build(); if (signal.aborted) return; }
    }
    let list: EngineSource[];
    try { await this.o.engine.start(); const able = (await this.o.engine.sources()).filter((s) => s.supported); list = sourcesFor(this.work, able); const ok = new Set(list.map((s) => s.id)); this.barred = able.filter((s) => !ok.has(s.id)).map((s) => s.id); } catch (e) { if (signal.aborted) return; this.done = true; this.tell(); if (!this.lists.size) throw e; return; }
    if (signal.aborted) return; const off = new Set([...(setsOf(this.work).off ?? []), ...mangaPrefs().off]); const known = new Set(this.work.sourceRefs.map((r) => r.sourceId));
    // (An extension taken away since: its list goes with it.)
    const here = new Set(list.map((s) => s.id)); let gone = false; for (const id of [...this.all.keys()]) if (!here.has(id)) { this.all.delete(id); for (const l of this.of(id)) gone = this.lists.delete(listKey(l)) || gone; }
    const sets = setsOf(this.work), langs = readingLangs(), order = mangaPrefs().sources; const now = Date.now();
    const rank = (s: EngineSource): number[] => { const f = (sets.first ?? []).indexOf(s.id), p = order.indexOf(s.id), l = langs.findIndex((x) => langMatch(s.lang, x) > 0); return [f < 0 ? 999 : f, Number(!this.has(s.id) && !known.has(s.id)), p < 0 ? 999 : p, didWell(s, now) ? 0 : 1, l < 0 ? (langTag(s.lang) === UNKNOWN ? 50 : 99) : l]; };
    const sorted = list.map((s, i) => ({ s, r: rank(s), i })).sort((a, b) => { for (let k = 0; k < a.r.length; k++) if (a.r[k] !== b.r[k]) return a.r[k] - b.r[k]; return a.i - b.i; }).map((x) => slim(x.s));
    const was = new Map(this.all); this.all = new Map(sorted.map((s) => [s.id, s])); const stale = this.work.status === 'finished' || this.work.status === 'cancelled' ? DAY : HOUR;
    for (const s of sorted) {
      const ls = this.of(s.id), l = ls.length > 0; for (const x of ls) x.s = s; const at = Math.min(...ls.map((x) => x.at));
      // (Lists kept from before the parts were known have one of them.)
      const all = this.looked[s.id] !== -1 && (now - (this.looked[s.id] ?? 0) < stale || this.entries(s.id).every((x) => ls.some((y) => y.u === x.u)));
      if (off.has(s.id)) { this.state.set(s.id, l ? 'ok' : 'none'); this.asked.add(s.id); continue; }
      if (l ? now - at < stale && all : now - (this.none[s.id] ?? 0) < KEEP) { this.state.set(s.id, l ? 'ok' : 'none'); this.asked.add(s.id); continue; }
      const rest = l ? null : resting(s, now); if (rest) { this.state.set(s.id, wantsReader(rest.why) ? 'check' : 'resting'); this.extra.set(s.id, { why: rest.why }); this.asked.add(s.id); continue; }
      this.state.set(s.id, l ? 'ok' : 'waiting'); this.queue.push(s);
    }
    if (gone || was.size) this.later(); else this.tell(); this.pump();
  }
  /** Where each chapter's address stands in an extension's own list. */
  orderIn(id: string): ReadonlyMap<string, number> { return new Map(this.of(id).sort((a, b) => (b.p ?? 0) - (a.p ?? 0)).flatMap((l) => l.c).map((c, i) => [c.url, i])); }
  /** Better facts of the work: another name to look by, a catalogue's id that proves an entry. */
  learn(facts: readonly WorkFacts[], work: Work): void { if (isNever(work)) { this.work = work; this.leave(); return; } this.pool.add(...alsoCalled(facts)); const was = this.work, tied = !!work.ids.al && !was.ids.al, more = work.titles.length > was.titles.length || tied; this.work = work; /* (Asked again only with a name it was not asked with.) */ const news = (id: string): boolean => tied || this.state.get(id) === 'maybe' || namesFor(work, this.all.get(id)!.lang).join('\n') !== namesFor(was, this.all.get(id)!.lang).join('\n'); if (more) for (const [id, s] of this.state) if ((s === 'none' || s === 'maybe') && !this.queue.some((q) => q.id === id) && this.all.has(id) && !(this.none[id] && !this.asked.has(id)) && this.fresh.has(id) && news(id)) { this.asked.delete(id); this.tried.delete(id); this.queue.push(this.all.get(id)!); this.fresh.delete(id); this.done = false; } this.settle(); this.pump(); }
  /** (Asked in this visit, with the names known until then.) */
  private fresh = new Set<string>();
  setOutline(x: Outline): void { this.outline = x; if (this.lists.size) this.later(); }
  /** His choices for this work changed: the table made anew; one just switched on is asked. */
  use(): void { const off = new Set(setsOf(this.work).off ?? []); for (const s of this.all.values()) if (!off.has(s.id) && !this.has(s.id) && this.state.get(s.id) === 'none' && !this.none[s.id] && !this.fresh.has(s.id)) { this.asked.delete(s.id); this.queue.push(s); this.done = false; } this.later(); this.pump(); }
  /** One extension, or every one of them, asked once more. */
  again(id?: string): void { for (const s of this.all.values()) { if (id ? s.id !== id : this.queue.includes(s) || this.second.includes(s) || this.state.get(s.id) === 'asking') continue; delete this.none[s.id]; delete this.looked[s.id]; this.tried.delete(s.id); this.extra.delete(s.id); this.asked.delete(s.id); this.state.set(s.id, this.has(s.id) ? 'ok' : 'waiting'); if (id) this.queue.unshift(s); else this.queue.push(s); } this.done = false; this.tell(); this.pump(); }
  /** The site's page shown to the reader (`show`: views/manga/sitePage.ts); afterwards the extension is asked again, once. */
  async letIn(id: string, show: (url: string) => Promise<unknown>): Promise<void> { const s = this.all.get(id); if (!s) return; if ((await show(this.extra.get(id)?.page ?? s.home)) !== false && !this.stopper.signal.aborted && this.state.get(id) === 'check') { wake([id]); this.again(id); } }
  /** «Yes, it is this one» (or not): remembered, and its chapters come in. */
  joined(): void { this.pool.link(handLinks()); this.settle(); for (const [id, s] of [...this.state]) if (s === 'maybe' || this.extra.get(id)?.maybe) this.again(id); this.later(); }
  /** What he said of an entry is taken back: found out anew. */
  undone(id: string, url?: string): void { if (url) this.lists.delete(`${id}|${url}`); this.proved.delete(id); this.pool.link(handLinks()); this.again(id); this.later(); }
  /** An entry that could not be told is asked again once what others have said since proves it. */
  private settle(): void {
    for (const id of [...this.state.keys()]) if (this.state.get(id) !== 'asking') { const sure = this.extra.get(id)?.maybe?.filter((m) => this.verdict(`src:${id}|${m.url}`) === 'yes') ?? []; if (!sure.length) continue; this.proved.set(id, [...(this.proved.get(id) ?? []), ...sure.map((m) => ({ u: m.url, t: m.title, e: readTitle(m.title).edition ?? 'main' }))]); if (!this.queue.some((q) => q.id === id)) this.again(id); }
  }
  /** It turned out to be another work: its chapters go. */
  drop(id: string): void { for (const l of this.of(id)) this.lists.delete(listKey(l)); this.proved.delete(id); this.state.set(id, 'none'); this.none[id] = Date.now(); this.pool.link(handLinks()); this.later(); void this.save(); }
  stop(): void { this.stopper.abort(); this.offPassed(); this.building?.abort(); clearTimeout(this.timer); }

  private pump(): void {
    const most = this.o.wide ? 16 : 8;
    while (this.busy < most && this.queue.length) { const s = this.queue.shift()!; this.busy++; void this.ask(s).finally(() => { this.busy--; if (!this.stopper.signal.aborted) this.pump(); }); }
    if (!this.busy && this.second.length) { this.queue.push(...this.second.splice(0)); this.pump(); return; }
    if (!this.busy && !this.queue.length && this.all.size && !this.done) { this.done = true; this.at = Date.now(); void this.save(); this.later(0); }
  }
  /** Ten seconds for an answer; a page left stops everything. */
  private async within<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const c = new AbortController(), out = this.stopper.signal; const stop = (): void => c.abort(); out.addEventListener('abort', stop); let late = false; const timer = setTimeout(() => { late = true; c.abort(); }, ms);
    try { return await run(c.signal); } catch (e) { if (late) throw new EngineError('network', 'no answer in time'); throw e; } finally { clearTimeout(timer); out.removeEventListener('abort', stop); }
  }
  private reads(s: Slim): boolean { const l = langTag(s.lang); return l === UNKNOWN || langMatch(l, 'en') > 0 || readingLangs().some((x) => langMatch(l, x) > 0); }
  /** What an extension finds by a name. `mine`: entries of this work; those of which nothing says whose they are go to
   *  `maybe`, after their own page was asked: it often says who made it. */
  private async look(s: Slim, name: string, maybe: { url: string; title: string }[]): Promise<EngineManga[]> {
    const engine = this.o.engine, signal = this.stopper.signal, at = (m: EngineManga): string => `src:${s.id}|${m.url}`;
    const found = (await this.within(LOOK, (sg) => engine.search(s.id, name, 1, undefined, sg))).items.slice(0, 25), pages = new Map<string, EngineManga>(); if (signal.aborted) return [];
    this.pool.add(...found.map((m) => sourceFacts(m, s)));
    // (What it is called there is one more name of the work, and may tell that it is never shown.)
    const yes = (): EngineManga[] | null => {
      const mine = found.filter((m) => this.verdict(at(m)) === 'yes'); if (!mine.length) return null; const says = mine.map((m) => entrySays(this.work, pages.get(m.url) ?? m, s)); if (says.includes('work')) { this.leave(); return []; }
      return mine.filter((m, i) => !says[i] && mayShow(asAsked(pages.get(m.url) ?? m, s), 'library'));
    };
    const first = yes(); if (first) return first;
    for (const m of found.filter((x) => this.verdict(at(x)) === 'maybe' && mayShow(asAsked(x, s), 'library')).slice(0, 3)) {
      const page = await this.within(LOOK, (sg) => engine.details(s.id, m.url, sg)).catch((e: unknown) => { if (kindOf(e) === 'needs-page') throw e; return null; }); if (signal.aborted) return []; if (page) { pages.set(m.url, { ...m, ...page }); this.pool.add(sourceFacts({ ...m, ...page }, s, { full: true })); }
      const now = yes(); if (now) return now; const as = asAsked({ ...m, ...page }, s); if (!mayShow(as, 'library')) continue; this.rated.set(at(m), as);
      if (this.verdict(at(m)) === 'maybe' && !maybe.some((x) => x.url === m.url)) maybe.push({ url: m.url, title: m.title });
    }
    return [];
  }
  private entry(s: Slim, m: EngineManga): Entry { return { u: m.url, t: m.title, e: sourceFacts(m, s).edition ?? 'main', p: this.partAt(s.id, m.url) }; }
  /** The other parts it has: by the names of those that are missing there, and by the whole's name what came out since. */
  private async moreParts(s: Slim, had: readonly Entry[], searched: boolean, maybe: { url: string; title: string }[]): Promise<Entry[]> {
    const of = this.parts, out = new Map(had.map((x) => [x.u, x])), now = Date.now(); if (!of || !(this.apart || this.onlyFirst || had.some((x) => x.p)) || now - (this.looked[s.id] ?? 0) < DAY) return [...had];
    const names = [...(searched ? [] : namesFor(this.work, s.lang).slice(0, 1)), ...partQueries(of, new Set(had.flatMap((x) => x.p ?? [])), s.lang, LOOKS)];
    const got = await few(names, 2, (n) => this.look(s, n, maybe), (e) => kindOf(e) !== 'source-error'); if (this.stopper.signal.aborted) return [...had];
    for (const g of got) if (g && 'ok' in g) for (const m of g.ok) if (!out.has(m.url)) out.set(m.url, this.entry(s, m)); if (got.every((g) => g && 'ok' in g)) this.looked[s.id] = now;
    return [...out.values()].slice(0, ENTRIES);
  }
  /** The parts nobody has so far: only they are worth looking for at an extension that has nothing else of the work. */
  private lacking(s: Slim): string[] { if (!this.parts || !(this.apart || this.onlyFirst || this.work.doujinshi || this.work.format === 'oneshot')) return []; return partQueries(this.parts, new Set([...this.table.rows.flatMap((r) => (r.number === null || !uploadsIn(r).some((x) => x.places.some((p) => this.has(p.sourceId))) ? [] : [Math.floor(r.number)])), ...[...this.lists.values()].flatMap((l) => l.p ?? [])]), s.lang, FIRST); }
  private async ask(s: Slim): Promise<void> {
    const signal = this.stopper.signal, engine = this.o.engine; const had = this.has(s.id); if (!had) this.state.set(s.id, 'asking'); this.fresh.add(s.id); this.tell(); let again = false, later = false;
    try {
      let entries = this.entries(s.id), searched = false; const maybe: { url: string; title: string }[] = [];
      if (!entries.length) {
        searched = true; const own = namesFor(this.work, s.lang), all = [...own, ...(this.tried.has(s.id) ? this.lacking(s) : [])], from = this.tried.get(s.id) ?? 0, some = all.slice(from, from + FIRST); this.tried.set(s.id, from + some.length);
        // (That it came out in parts is often only known when the first have answered: whoever has none of it is asked again.)
        const left = (all.length > from + some.length || (!from && (this.parts?.parts.length ?? 0) > 1)) && this.reads(s); again = left;
        for (const name of some) {
          const mine = await this.look(s, name, maybe); if (signal.aborted) return; if (!mine.length) continue;
          // (The plain edition before a coloured one: the others stay reachable under «Editions».)
          const found = mine.map((m) => this.entry(s, m)).sort((a, b) => Number(a.e !== 'main') - Number(b.e !== 'main')); entries = found.some((x) => x.p) || this.apart ? found : [found[0], ...found.slice(1).filter((x, i, l) => x.e !== found[0].e && l.findIndex((y) => y.e === x.e) === i)]; break;
        }
      }
      if (!entries.length && again && !maybe.length) { later = true; this.second.push(s); return; }
      if (!entries.length) { went(s, 'ok'); if (maybe.length) { this.state.set(s.id, 'maybe'); this.extra.set(s.id, { maybe }); } else { this.state.set(s.id, 'none'); this.none[s.id] = Date.now(); this.extra.delete(s.id); } return; }
      entries = await this.moreParts(s, entries, searched, maybe); if (signal.aborted) return; let some = false, lost: { error: unknown } | undefined;
      const take = async (list: readonly Entry[]): Promise<void> => {
        // (What the first says of the site holds for the others: one that wants to see the reader is not asked for the rest.)
        const got = await few(list, SIDE, (x) => this.within(LIST, (sg) => engine.chapters(s.id, x.u, sg)), (e) => ['needs-page', 'own-solver', 'limited', 'no-engine', 'aborted'].includes(kindOf(e))); if (signal.aborted) return;
        lost ??= got.find((g): g is { error: unknown } => !!g && 'error' in g);
        list.forEach((x, i) => { const g = got[i]; if (!g || !('ok' in g) || !g.ok.length) return; some = true; const l: List = { s, u: x.u, ...(x.t ? { t: x.t } : {}), e: x.e, ...(x.p ? { p: x.p } : {}), at: Date.now(), c: g.ok.map(small) }; this.lists.set(listKey(l), l); });
      };
      await take(entries); if (signal.aborted) return;
      // (Its one chapter told that there may be more of it here.)
      if (some && !lost) { const had = new Set(entries.map((x) => x.u)), more = (await this.moreParts(s, this.entries(s.id), searched, maybe)).filter((x) => !had.has(x.u)); if (signal.aborted) return; if (more.length) await take(more); if (signal.aborted) return; }
      if (lost && !some) throw lost.error; went(s, 'ok'); this.extra.delete(s.id);
      if (!some && !had) { this.state.set(s.id, 'none'); this.none[s.id] = Date.now(); this.extra.set(s.id, { url: entries[0].u, title: entries[0].t }); return; }
      this.state.set(s.id, 'ok'); if (maybe.length) this.extra.set(s.id, { maybe });
      // (A part whose list did not come is asked for at the next visit, not a day later; one that is gone there is not.)
      const why = lost ? kindOf(lost.error) : null; if (why && why !== 'gone' && why !== 'locked') { this.looked[s.id] = -1; this.extra.set(s.id, { ...this.extra.get(s.id), why: why === 'aborted' ? 'network' : why }); } else if (this.looked[s.id] === -1) delete this.looked[s.id];
      this.later(); this.o.onFacts?.(this.pool.factsOf(this.work.key).filter((f) => f.from === s.id));
    } catch (e) {
      const kind = kindOf(e); if (signal.aborted || kind === 'aborted') return;
      went(s, kind, { retryAfter: (e as EngineError).detail?.retryAfter }); const keep = this.has(s.id); const page = (e as EngineError).detail?.url;
      if (kind === 'needs-page' || kind === 'own-solver') { this.state.set(s.id, keep ? 'ok' : 'check'); this.extra.set(s.id, { why: kind, ...(page ? { page } : {}) }); }
      else { this.state.set(s.id, keep ? 'ok' : 'failed'); this.extra.set(s.id, { why: kind }); }
    } finally { if (!signal.aborted) { if (!later) { this.asked.add(s.id); this.settle(); } this.tell(); } }
  }

  /** The lists used: not those switched off, the extension that carries the most first. */
  private used(): SourceList[] { const sets = setsOf(this.work), off = new Set([...(sets.off ?? []), ...mangaPrefs().off]); const may = this.allowed(); return [...this.lists.values()].filter((l) => may.has(l.s.id) && !off.has(l.s.id)).sort((a, b) => b.c.length - a.c.length).map((l) => { const part = this.partAt(l.s.id, l.u) ?? l.p; return { sourceId: l.s.id, lang: l.s.lang, edition: l.e, ...(part ? { part } : {}), ...(l.t ? { title: l.t } : {}), marks: [...sourceMarks(l.s), ...entryMarks(l.t)], chapters: l.c }; }); }
  private async build(): Promise<void> {
    this.building?.abort(); const c = (this.building = new AbortController()); const used = this.used(), lists = listsShown(this.work, used); if (used.length && !lists.length) { this.leave(); return; }
    const input: ChaptersIn = { lists, outline: this.outline, resets: this.work.resetsPerVolume, oneshot: oneshot(this.work), languages: readingLangs(), parts: this.parts };
    const t = input.lists.length ? await buildChaptersLater(input, c.signal) : buildChapters(input); if (!t || c.signal.aborted) return; this.table = t; this.tell();
  }
  /** Something told that this work is never shown, a chapter's name for one: nothing more is asked, and what was kept of its chapters goes. (Whoever
   *  listens asks policy.ts of the work, and is told that it is not there.) */
  private leave(): void { this.left = true; this.queue = []; this.second = []; this.lists.clear(); this.table = buildChapters({ lists: [] }); this.done = true; for (const k of keysOf(this.work)) void db.deleteMeta(KEY + k).catch(() => undefined); this.tell(); this.stop(); }
  private left = false;
  /** Made anew at most four times a second while the answers come in. */
  private later(ms = BUILD): void { if (ms === 0) { clearTimeout(this.timer); this.timer = 0; void this.build(); return; } if (this.timer) return; this.timer = setTimeout(() => { this.timer = 0; void this.build(); }, ms) as unknown as number; }
  private tell(): void { if (!this.stopper.signal.aborted) this.o.on(this.now()); }

  private async load(): Promise<Kept | null> {
    for (const k of keysOf(this.work)) { const v = await db.getMeta<Kept>(KEY + k).catch(() => undefined); if (v?.v === 1 && Array.isArray(v.lists)) { const now = Date.now(); return { ...v, none: Object.fromEntries(Object.entries(v.none ?? {}).filter(([, at]) => now - at < KEEP)), lists: v.lists.filter((l) => l?.s?.id && Array.isArray(l.c)) }; } } return null;
  }
  private async save(): Promise<void> { if (this.left) return; await db.setMeta(KEY + this.work.key, { v: 1, at: Date.now(), lists: [...this.lists.values()], none: this.none, looked: this.looked } satisfies Kept).catch(() => undefined); }
}
/** The extensions that are here; null without the engine. (Asked once by whoever looks at many works.) */
export const sourcesNow = async (): Promise<EngineSource[] | null> => (await engineNow()?.sources().catch(() => null)) ?? null;
/** What the extensions listed of a work when they were last asked: of those that are here and work, not longer ago than a
 *  week. Without the engine nothing is known. */
export async function listsNow(w: Pick<Work, 'key' | 'ids' | 'sourceRefs'>, sources = sourcesNow()): Promise<SourceList[]> {
  const here = await sources; if (!here) return []; const by = new Map(here.map((s) => [s.id, s])), now = Date.now();
  for (const k of keysOf(w)) { const v = await db.getMeta<Kept>(KEY + k).catch(() => undefined); if (v?.v !== 1 || !Array.isArray(v.lists)) continue;
    return v.lists.filter((l) => l?.s?.id && Array.isArray(l.c) && now - l.at < KEEP && by.has(l.s.id) && !resting(by.get(l.s.id)!, now)).map((l) => ({ sourceId: l.s.id, lang: l.s.lang, edition: l.e, ...(l.t ? { title: l.t } : {}), chapters: l.c })); } return [];
}
/** (What was kept from an extension that may not be used now — it is for adults and they are switched off — is not there.) */
function sourcesOf(w: Work, lists: List[]): List[] { const ok = new Set(sourcesFor(w, lists.map((l) => l.s as EngineSource)).map((s) => s.id)); return lists.filter((l) => ok.has(l.s.id)); }
const small = (c: EngineChapter): EngineChapter => ({ url: c.url, name: c.name, ...(c.number !== undefined ? { number: c.number } : {}), ...(c.volume ? { volume: c.volume } : {}), ...(c.scanlator ? { scanlator: c.scanlator } : {}), ...(c.at ? { at: c.at } : {}), ...(c.lang ? { lang: c.lang } : {}), ...(c.access && c.access !== 'open' ? { access: c.access } : {}), ...(c.pages ? { pages: c.pages } : {}) });
