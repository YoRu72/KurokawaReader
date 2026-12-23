// The chapters of one work, asked from every extension that may be used: first those known to have it, then the others by
// its names, eight at once on a phone and sixteen on a computer. What came is shown as it comes. Which extensions have it
// is remembered for a week, their lists too, so the second opening is immediate and only the lists are looked at again.
// An extension that failed three times in a row rests for a day; one whose site wants to see the reader waits for him and
// stops nobody (sourceHealth.ts, the one record the search uses too); none is ever asked twice for the same thing by itself.
import { db } from '../db';
import { buildChapters, buildChaptersLater, oneshot, type ChapterTable, type Outline, type SourceList } from './chapters';
import { EngineError, mangaEngine, type EngineChapter, type EngineErrorKind, type EngineManga, type EngineSource, type MangaEngine } from './engine';
import { sourceFacts } from './facts';
import { handLinks } from './library';
import { langMatch, langTag, UNKNOWN } from './lang';
import { onPassed } from './passes';
import { asAsked, mayShow, sourcesFor, type Asked } from './policy';
import { sourceMarks } from './releaseMarks';
import { entryMarks } from './verTags';
import { mangaPrefs, readingLangs } from './prefs';
import { didWell, resting, wake, wantsReader, went } from './sourceHealth';
import { normTitle } from './titles';
import type { EditionId, Lang, Work, WorkFacts } from './types';
import { keysOf, WorkPool } from './works';
import { setsOf } from './workStore';

/** `none`: it does not have the work. `check`: the site wants to see the reader. `maybe`: it has something of that name,
 *  and nothing says whether it is this work. */
export type AskState = 'waiting' | 'asking' | 'ok' | 'none' | 'maybe' | 'check' | 'failed' | 'resting';
export interface FeedSource {
  source: Slim; state: AskState; /** Switched off for this work. */ off: boolean; first: boolean;
  /** Its address of the work, and how many chapters it has in which languages. */
  url?: string; title?: string; count: number; langs: Lang[];
  /** The page to show the reader, when the site asks for him. */ page?: string; why?: EngineErrorKind;
  maybe?: { url: string; title: string }[];
}
export interface Feed { table: ChapterTable; sources: FeedSource[]; asked: number; of: number; done: boolean; /** When the lists shown were asked for. */ at?: number }

type Slim = Pick<EngineSource, 'id' | 'name' | 'lang' | 'home' | 'repo' | 'pkg' | 'version' | 'warning' | 'ownServer' | 'supported' | 'filters' | 'prefs' | 'latest'> & { icon?: string };
interface List { s: Slim; u: string; t?: string; e: EditionId; at: number; c: EngineChapter[] }
interface Kept { v: 1; at: number; lists: List[]; /** Asked and without it, when. */ none: Record<string, number> }

const DAY = 864e5, HOUR = 36e5; export const KEEP = 7 * DAY; const LOOK = 10_000, LIST = 20_000, BUILD = 250;
const KEY = 'mgc:';
/** Where the engine that runs the extensions is reached (its two shells put it there; the tests a made-up one). */
export const engineNow = (): MangaEngine | null => mangaEngine();

const slim = (s: EngineSource & { icon?: string }): Slim => ({ id: s.id, name: s.name, lang: s.lang, home: s.home, repo: s.repo, pkg: s.pkg, version: s.version, warning: s.warning, ownServer: s.ownServer, supported: s.supported, filters: s.filters, prefs: s.prefs, latest: s.latest, ...(s.icon ? { icon: s.icon } : {}) });
const kindOf = (e: unknown): EngineErrorKind | 'aborted' => { const x = e as Partial<EngineError> & { name?: string }; return x?.kind ?? (x?.name === 'AbortError' ? 'aborted' : 'source-error'); };
const FIRST = 3;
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
  return { from, at: w.key, ids: w.ids, titles: w.titles, authors: w.authors, year: w.year, format: w.format, origin: w.origin, status: w.status, genres: w.genres, synopses: w.synopses, cover: w.cover, banner: w.banner, adult: w.adult || undefined, full: true, ...(w.doujinshi ? { doujinshi: true } : {}), ...(w.longStrip ? { longStrip: true } : {}), relations: w.relations, score: w.score, chapters: w.chapters, volumes: w.volumes, ...(w.resetsPerVolume ? { resetsPerVolume: true } : {}) };
}

export interface FeedOpts { engine: MangaEngine; work: Work; facts?: readonly WorkFacts[]; /** A computer: more at once. */ wide?: boolean; on: (f: Feed) => void; /** A list came that brought facts of its own (another name, a synopsis). */ onFacts?: (f: WorkFacts[]) => void }
export class ChapterFeed {
  private pool: WorkPool; private work: Work; private all = new Map<string, Slim>(); private state = new Map<string, AskState>(); private extra = new Map<string, Partial<FeedSource>>();
  private lists = new Map<string, List>(); private none: Record<string, number> = {}; private outline: Outline | undefined; private table: ChapterTable = { rows: [], volumes: [], resets: false };
  private stopper = new AbortController(); private building: AbortController | null = null; private timer = 0; private done = false; private asked = new Set<string>(); private queue: Slim[] = []; private second: Slim[] = []; private tried = new Map<string, number>(); private busy = 0; private at?: number;
  constructor(private o: FeedOpts) { this.work = o.work; this.pool = new WorkPool(handLinks()).add(...(o.facts?.length ? o.facts : [factsOfWork(o.work)]));
    // (Every extension of a site goes on after one pass, from wherever its page was opened.)
    this.offPassed = onPassed((stands) => { for (const s of [...this.all.values()]) { const x = this.extra.get(s.id); if (x?.why === 'needs-page' && (stands(s.home) || stands(x.page ?? ''))) this.again(s.id); } });
  }
  private offPassed: () => void;

  now(): Feed {
    const sets = setsOf(this.work), off = new Set([...(sets.off ?? []), ...mangaPrefs().off]);
    // (18+ switched off while the page is open: what it hides goes at once.)
    const may = this.allowed(), sources = [...this.all.values()].filter((s) => may.has(s.id)).map((source): FeedSource => { const l = this.lists.get(source.id); return { source, state: this.state.get(source.id) ?? 'waiting', off: off.has(source.id), first: !!sets.first?.includes(source.id), count: l?.c.length ?? 0, langs: l ? this.langsOf(l) : [], ...(l ? { url: l.u, title: l.t } : {}), ...this.extra.get(source.id) }; }).map((f) => { if (!f.maybe) return f; const maybe = f.maybe.filter((m) => { const as = this.rated.get(`src:${f.source.id}|${m.url}`); return !!as && mayShow(as, 'library'); }); return maybe.length ? { ...f, maybe } : { ...f, maybe: undefined, state: 'none' as const }; });
    return { table: this.table, sources, asked: [...this.asked].filter((x) => may.has(x)).length, of: may.size, done: this.done, ...(this.at ? { at: this.at } : {}) };
  }
  private rated = new Map<string, Asked>();
  private allowed(): Set<string> { return new Set(sourcesFor(this.work, [...this.all.values()] as EngineSource[]).map((s) => s.id)); }
  private langsOf(l: List): Lang[] { return [...new Set(l.c.map((c) => langTag(c.lang ?? l.s.lang)))].filter((x) => x !== UNKNOWN).slice(0, 12); }
  /** Which work an extension's entry is; the same one, another, or it cannot be told. */
  private verdict(at: string): 'yes' | 'maybe' | 'no' {
    const out = this.pool.out(), mine = new Set(keysOf(this.work).map((k) => out.of.get(k)).filter(Boolean)), its = out.of.get(at); if (its && mine.has(its)) return 'yes';
    return out.maybe.some((m) => (mine.has(m.a) && m.b === its) || (mine.has(m.b) && m.a === its)) ? 'maybe' : 'no';
  }

  async start(o: { fresh?: boolean } = {}): Promise<void> {
    const signal = this.stopper.signal; const kept = o.fresh ? null : await this.load(); if (signal.aborted) return;
    if (kept) {
      // (Its own list of extensions stands in until the engine has started, so a work opened before is there at once.)
      for (const l of sourcesOf(this.work, kept.lists)) { this.lists.set(l.s.id, l); this.all.set(l.s.id, l.s); this.state.set(l.s.id, 'ok'); } this.none = kept.none; this.at = kept.at;
      if (this.lists.size) { await this.build(); if (signal.aborted) return; }
    }
    let list: EngineSource[];
    try { await this.o.engine.start(); list = sourcesFor(this.work, (await this.o.engine.sources()).filter((s) => s.supported)); } catch (e) { if (signal.aborted) return; this.done = true; this.tell(); if (!this.lists.size) throw e; return; }
    if (signal.aborted) return; const off = new Set([...(setsOf(this.work).off ?? []), ...mangaPrefs().off]); const known = new Map(this.work.sourceRefs.map((r) => [r.sourceId, r]));
    // (An extension taken away since: its list goes with it.)
    const here = new Set(list.map((s) => s.id)); let gone = false; for (const id of [...this.all.keys()]) if (!here.has(id)) { this.all.delete(id); gone = this.lists.delete(id) || gone; }
    const sets = setsOf(this.work), langs = readingLangs(), order = mangaPrefs().sources; const now = Date.now();
    const rank = (s: EngineSource): number[] => { const f = (sets.first ?? []).indexOf(s.id), p = order.indexOf(s.id), l = langs.findIndex((x) => langMatch(s.lang, x) > 0); return [f < 0 ? 999 : f, Number(!this.lists.has(s.id) && !known.has(s.id)), p < 0 ? 999 : p, didWell(s, now) ? 0 : 1, l < 0 ? (langTag(s.lang) === UNKNOWN ? 50 : 99) : l]; };
    const sorted = list.map((s, i) => ({ s, r: rank(s), i })).sort((a, b) => { for (let k = 0; k < a.r.length; k++) if (a.r[k] !== b.r[k]) return a.r[k] - b.r[k]; return a.i - b.i; }).map((x) => slim(x.s));
    const was = new Map(this.all); this.all = new Map(sorted.map((s) => [s.id, s])); const stale = this.work.status === 'finished' || this.work.status === 'cancelled' ? DAY : HOUR;
    for (const s of sorted) {
      const l = this.lists.get(s.id); if (l) l.s = s;
      if (off.has(s.id)) { this.state.set(s.id, l ? 'ok' : 'none'); this.asked.add(s.id); continue; }
      if (l ? now - l.at < stale : now - (this.none[s.id] ?? 0) < KEEP) { this.state.set(s.id, l ? 'ok' : 'none'); this.asked.add(s.id); continue; }
      const rest = l ? null : resting(s, now); if (rest) { this.state.set(s.id, wantsReader(rest.why) ? 'check' : 'resting'); this.extra.set(s.id, { why: rest.why }); this.asked.add(s.id); continue; }
      this.state.set(s.id, l ? 'ok' : 'waiting'); this.queue.push(s);
    }
    if (gone || was.size) this.later(); else this.tell(); this.pump();
  }
  /** Where each chapter's address stands in an extension's own list. */
  orderIn(id: string): ReadonlyMap<string, number> { return new Map((this.lists.get(id)?.c ?? []).map((c, i) => [c.url, i])); }
  /** Better facts of the work: another name to look by, a catalogue's id that proves an entry. */
  learn(facts: readonly WorkFacts[], work: Work): void { this.pool.add(...facts); const more = work.titles.length > this.work.titles.length || (!!work.ids.al && !this.work.ids.al); this.work = work; if (more) for (const [id, s] of this.state) if ((s === 'none' || s === 'maybe') && !this.queue.some((q) => q.id === id) && this.all.has(id) && !(this.none[id] && !this.asked.has(id)) && this.fresh.has(id)) { this.asked.delete(id); this.tried.delete(id); this.queue.push(this.all.get(id)!); this.fresh.delete(id); this.done = false; } this.pump(); }
  /** (Asked in this visit, with the names known until then.) */
  private fresh = new Set<string>();
  setOutline(x: Outline): void { this.outline = x; if (this.lists.size) this.later(); }
  /** His choices for this work changed: the table made anew; one just switched on is asked. */
  use(): void { const off = new Set(setsOf(this.work).off ?? []); for (const s of this.all.values()) if (!off.has(s.id) && !this.lists.has(s.id) && this.state.get(s.id) === 'none' && !this.none[s.id] && !this.fresh.has(s.id)) { this.asked.delete(s.id); this.queue.push(s); this.done = false; } this.later(); this.pump(); }
  /** One extension, or every one of them, asked once more. */
  again(id?: string): void { for (const s of this.all.values()) { if (id ? s.id !== id : this.queue.includes(s) || this.second.includes(s) || this.state.get(s.id) === 'asking') continue; delete this.none[s.id]; this.tried.delete(s.id); this.extra.delete(s.id); this.asked.delete(s.id); this.state.set(s.id, this.lists.has(s.id) ? 'ok' : 'waiting'); if (id) this.queue.unshift(s); else this.queue.push(s); } this.done = false; this.tell(); this.pump(); }
  /** The site's page shown to the reader (`show`: views/manga/sitePage.ts); afterwards the extension is asked again, once. */
  async letIn(id: string, show: (url: string) => Promise<unknown>): Promise<void> { const s = this.all.get(id); if (!s) return; if ((await show(this.extra.get(id)?.page ?? s.home)) !== false && !this.stopper.signal.aborted && this.state.get(id) === 'check') { wake([id]); this.again(id); } }
  /** «Yes, it is this one» (or not): remembered, and its chapters come in. */
  joined(): void { this.pool.link(handLinks()); for (const [id, s] of this.state) if (s === 'maybe') this.again(id); this.later(); }
  /** It turned out to be another work: its chapters go. */
  drop(id: string): void { this.lists.delete(id); this.sure.delete(id); this.state.set(id, 'none'); this.none[id] = Date.now(); this.pool.link(handLinks()); this.later(); void this.save(); }
  stop(): void { this.stopper.abort(); this.offPassed(); this.building?.abort(); clearTimeout(this.timer); }

  private pump(): void {
    const most = this.o.wide ? 16 : 8;
    while (this.busy < most && this.queue.length) { const s = this.queue.shift()!; this.busy++; void this.ask(s).finally(() => { this.busy--; if (!this.stopper.signal.aborted) this.pump(); }); }
    if (!this.busy && this.second.length) { this.queue.push(...this.second.splice(0)); this.pump(); return; }
    if (!this.busy && !this.queue.length && this.proved()) { this.pump(); return; }
    if (!this.busy && !this.queue.length && this.all.size && !this.done) { this.done = true; this.at = Date.now(); void this.save(); this.later(0); }
  }
  private sure = new Map<string, { url: string; title: string }>();
  /** What could not be told while the others were still being asked often can be by now. */
  private proved(): boolean {
    for (const [id, st] of this.state) { const s = this.all.get(id); if (st !== 'maybe' || !s || this.sure.has(id)) continue; const m = this.extra.get(id)?.maybe?.find((x) => this.verdict(`src:${id}|${x.url}`) === 'yes'); if (m) { this.sure.set(id, m); this.asked.delete(id); this.queue.push(s); } } return this.queue.length > 0;
  }
  /** Ten seconds for an answer; a page left stops everything. */
  private async within<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const c = new AbortController(), out = this.stopper.signal; const stop = (): void => c.abort(); out.addEventListener('abort', stop); let late = false; const timer = setTimeout(() => { late = true; c.abort(); }, ms);
    try { return await run(c.signal); } catch (e) { if (late) throw new EngineError('network', 'no answer in time'); throw e; } finally { clearTimeout(timer); out.removeEventListener('abort', stop); }
  }
  private reads(s: Slim): boolean { const l = langTag(s.lang); return l === UNKNOWN || langMatch(l, 'en') > 0 || readingLangs().some((x) => langMatch(l, x) > 0); }
  private async ask(s: Slim): Promise<void> {
    const signal = this.stopper.signal, engine = this.o.engine; if (!this.lists.has(s.id)) this.state.set(s.id, 'asking'); this.fresh.add(s.id); this.tell(); let again = false, later = false;
    try {
      const sure = this.sure.get(s.id); let url = this.lists.get(s.id)?.u ?? this.work.sourceRefs.find((r) => r.sourceId === s.id)?.url ?? sure?.url, title = this.lists.get(s.id)?.t ?? sure?.title, edition: EditionId = this.lists.get(s.id)?.e ?? this.work.sourceRefs.find((r) => r.sourceId === s.id)?.edition ?? 'main'; const maybe: { url: string; title: string }[] = [];
      if (!url) {
        const all = namesFor(this.work, s.lang), from = this.tried.get(s.id) ?? 0, some = all.slice(from, from + FIRST); this.tried.set(s.id, from + some.length);
        const left = all.length > from + some.length && this.reads(s); again = left;
        for (const name of some) {
          const found = (await this.within(LOOK, (sg) => engine.search(s.id, name, 1, undefined, sg))).items.filter((m) => mayShow(asAsked(m, s), 'library')).slice(0, 25); if (signal.aborted) return; const at = (m: EngineManga): string => `src:${s.id}|${m.url}`;
          this.pool.add(...found.map((m) => sourceFacts(m, s))); let mine = found.filter((m) => this.verdict(at(m)) === 'yes');
          // (Same name, nothing to prove it: its own page often says who made it.)
          if (!mine.length) for (const m of found.filter((x) => this.verdict(at(x)) === 'maybe').slice(0, 3)) {
            const whole = await this.within(LOOK, (sg) => engine.details(s.id, m.url, sg)).catch((e: unknown) => { if (kindOf(e) === 'needs-page') throw e; return null; }); if (signal.aborted) return; if (whole) this.pool.add(sourceFacts({ ...m, ...whole }, s, { full: true })); const as = asAsked({ ...m, ...whole }, s); if (!mayShow(as, 'library')) continue; this.rated.set(at(m), as);
            const v = this.verdict(at(m)); if (v === 'yes') { mine = [m]; break; } if (v === 'maybe' && !maybe.some((x) => x.url === m.url)) maybe.push({ url: m.url, title: m.title });
          }
          // (The plain edition before a coloured one: the others stay reachable under «Editions».)
          const facts = mine.map((m) => ({ m, f: sourceFacts(m, s) })).sort((a, b) => Number(!!a.f.edition) - Number(!!b.f.edition)); if (facts.length) { url = facts[0].m.url; title = facts[0].m.title; edition = facts[0].f.edition ?? 'main'; for (const x of facts.slice(1)) if (x.f.edition && x.f.edition !== edition) this.more.push({ s, u: x.m.url, t: x.m.title, e: x.f.edition }); break; }
        }
      }
      if (!url && again && !maybe.length) { later = true; this.second.push(s); return; }
      if (!url) { went(s, 'ok'); if (maybe.length) { this.state.set(s.id, 'maybe'); this.extra.set(s.id, { maybe }); } else { this.state.set(s.id, 'none'); this.none[s.id] = Date.now(); this.extra.delete(s.id); } return; }
      const c = await this.within(LIST, (sg) => engine.chapters(s.id, url!, sg)); if (signal.aborted) return; went(s, 'ok'); this.extra.delete(s.id);
      if (!c.length && !this.lists.has(s.id)) { this.state.set(s.id, 'none'); this.none[s.id] = Date.now(); this.extra.set(s.id, { url, title }); return; }
      if (c.length) this.lists.set(s.id, { s, u: url, ...(title ? { t: title } : {}), e: edition, at: Date.now(), c: c.map(small) }); this.state.set(s.id, 'ok');
      for (const x of this.more.filter((y) => y.s.id === s.id)) { const cc = await this.within(LIST, (sg) => engine.chapters(s.id, x.u, sg)).catch(() => []); if (signal.aborted) return; if (cc.length) this.lists.set(`${s.id}#${x.e}`, { ...x, at: Date.now(), c: cc.map(small) }); } this.more = this.more.filter((y) => y.s.id !== s.id);
      this.later(); this.o.onFacts?.(this.pool.factsOf(this.work.key).filter((f) => f.from === s.id));
    } catch (e) {
      const kind = kindOf(e); if (signal.aborted || kind === 'aborted') return;
      went(s, kind, { retryAfter: (e as EngineError).detail?.retryAfter }); const keep = this.lists.has(s.id); const page = (e as EngineError).detail?.url;
      if (kind === 'needs-page' || kind === 'own-solver') { this.state.set(s.id, keep ? 'ok' : 'check'); this.extra.set(s.id, { why: kind, ...(page ? { page } : {}) }); }
      else { this.state.set(s.id, keep ? 'ok' : 'failed'); this.extra.set(s.id, { why: kind }); }
    } finally { if (!signal.aborted) { if (!later) this.asked.add(s.id); this.tell(); } }
  }
  private more: { s: Slim; u: string; t: string; e: EditionId }[] = [];

  /** The lists used: not those switched off, the extension that carries the most first. */
  private used(): SourceList[] { const sets = setsOf(this.work), off = new Set([...(sets.off ?? []), ...mangaPrefs().off]); const may = this.allowed(); return [...this.lists.values()].filter((l) => may.has(l.s.id) && !off.has(l.s.id)).sort((a, b) => b.c.length - a.c.length).map((l) => ({ sourceId: l.s.id, lang: l.s.lang, edition: l.e, ...(l.t ? { title: l.t } : {}), marks: [...sourceMarks(l.s), ...entryMarks(l.t)], chapters: l.c })); }
  private async build(): Promise<void> {
    this.building?.abort(); const c = (this.building = new AbortController()); const input = { lists: this.used(), outline: this.outline, resets: this.work.resetsPerVolume, oneshot: oneshot(this.work), languages: readingLangs() };
    const t = input.lists.length ? await buildChaptersLater(input, c.signal) : buildChapters(input); if (!t || c.signal.aborted) return; this.table = t; this.tell();
  }
  /** Made anew at most four times a second while the answers come in. */
  private later(ms = BUILD): void { if (ms === 0) { clearTimeout(this.timer); this.timer = 0; void this.build(); return; } if (this.timer) return; this.timer = setTimeout(() => { this.timer = 0; void this.build(); }, ms) as unknown as number; }
  private tell(): void { if (!this.stopper.signal.aborted) this.o.on(this.now()); }

  private async load(): Promise<Kept | null> {
    for (const k of keysOf(this.work)) { const v = await db.getMeta<Kept>(KEY + k).catch(() => undefined); if (v?.v === 1 && Array.isArray(v.lists)) { const now = Date.now(); return { ...v, none: Object.fromEntries(Object.entries(v.none ?? {}).filter(([, at]) => now - at < KEEP)), lists: v.lists.filter((l) => l?.s?.id && Array.isArray(l.c)) }; } } return null;
  }
  private async save(): Promise<void> { await db.setMeta(KEY + this.work.key, { v: 1, at: Date.now(), lists: [...this.lists.values()], none: this.none } satisfies Kept).catch(() => undefined); }
}
/** (What was kept from an extension that may not be used now — it is for adults and they are switched off — is not there.) */
function sourcesOf(w: Work, lists: List[]): List[] { const ok = new Set(sourcesFor(w, lists.map((l) => l.s as EngineSource)).map((s) => s.id)); return lists.filter((l) => ok.has(l.s.id)); }
const small = (c: EngineChapter): EngineChapter => ({ url: c.url, name: c.name, ...(c.number !== undefined ? { number: c.number } : {}), ...(c.volume ? { volume: c.volume } : {}), ...(c.scanlator ? { scanlator: c.scanlator } : {}), ...(c.at ? { at: c.at } : {}), ...(c.lang ? { lang: c.lang } : {}), ...(c.access && c.access !== 'open' ? { access: c.access } : {}), ...(c.pages ? { pages: c.pages } : {}) });
