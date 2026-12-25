// The covers the extensions have of one work, for its covers page (coverSet.ts puts them together with the catalogues').
// First the entries already known to be this work: those on its card, those its chapters are read from (chapterFeed.ts
// asks every extension for them and keeps what it found), those found here before. Then, a few at a time, the extensions
// nobody has asked for it yet, in the languages the reader reads; the others when he says so. While the work's own page is
// still asking them all, it is listened to and nobody is asked a second time.
// Kept for a week: which entry has which picture (the picture's own address; the engine signs it anew each time) and who
// had nothing. Whether an entry is this work is works.ts's word; who may be asked at all is policy.ts's.
import { mayAskNow, notWaiting, quietly, takes } from './asks';
import { firstLists } from './listStore';
import { factsOfWork, namesFor, type Feed } from './chapterFeed';
import { unsigned, type CoverRating, type RawCover } from './coverSet';
import { EngineError, type EngineErrorKind, type EngineManga, type EngineSource, type MangaEngine } from './engine';
import { sourceFacts } from './facts';
import { langTag, UNKNOWN } from './lang';
import { handLinks } from './library';
import { workOfRef } from './partPlace';
import { oneChapter } from './parts';
import { adultOn, asAsked, isAdult, mayShow, sourcesAllowed } from './policy';
import { forAdults } from './rated';
import { mangaPrefs } from './prefs';
import { emptyQuery } from './query';
import { mayAsk, siteOfSource, wantsReader, went } from './sourceHealth';
import { readTitle } from './titles';
import type { SourceRef, Work } from './types';
import { Round } from './whom';
import { keysOf, WorkPool } from './works';
import { setsOf } from './workStore';

const WEEK = 7 * 86400e3, PAGE = 20_000, SEARCH = 12_000, NAMES = 2;

/** One entry's cover as it is kept. `u`: the picture's own address; '' when the entry shows none; unset when its address
 *  was only good for that session. */
export interface KeptCover { at: number; ref: SourceRef; by: string; u?: string; lang: string; part?: number; rating?: CoverRating; hash?: string; w?: number; h?: number }
/** What is remembered of the extensions for a work: the covers by «source|address», and when who was asked in vain. */
export interface SourceMemory { had: Record<string, KeptCover>; none: Record<string, number> }
export const newMemory = (): SourceMemory => ({ had: {}, none: {} });
export interface Progress { /** Extensions asked by name, of how many that are by themselves. */ asked: number; of: number; /** Those asked when he says so; `foreign`: all of them in languages he does not read. */ rest: number; foreign?: boolean }
export interface SourceAsk {
  work: Work; engine: MangaEngine; memory: SourceMemory; signal: AbortSignal; now: number;
  /** The reader pressed «Try again»: also those that rest after a fault are asked for the work's own entries. */ tap?: boolean;
  /** Everything anew. */ again?: boolean;
  /** At once; two of one site at the most. */ atOnce?: number;
  /** Those that may be asked, of all. */ only?: (all: EngineSource[]) => EngineSource[];
  /** What the work's own page knows by now of who has it. */ feed?: () => Feed | null;
  /** A cover came. `late`: found by its name, after the page stood. */ got(key: string, raw: RawCover, late: boolean): void;
  failed(): void; /** Something worth keeping was learnt. */ kept(): void; on(p: Progress): void;
  /** The entries known from the start have answered. */ settled(): void;
}

/* ---------- addresses ---------- */
const lasting = (u: string): string | undefined => unsigned(u)?.url ?? (/^(?:https?:\/\/(?:127\.0\.0\.1|localhost)[:/]|blob:|data:)/.test(u) ? undefined : u);
/** An address kept from another day as one that can be shown now; undefined: it cannot. */
export async function showable(engine: MangaEngine, source: string, u: string, signal?: AbortSignal): Promise<string | undefined> {
  if (!engine.cover) return u; try { return await engine.cover(source, u, signal); } catch { return undefined; }
}

/* ---------- what an entry says of its cover ---------- */
const keyOf = (r: Pick<SourceRef, 'sourceId' | 'url'>): string => `${r.sourceId}|${r.url}`;
/** The language the entry is in, not the picture: by its title («… [Korean]»), else the extension's own. */
const langOf = (title: string | undefined, s: Pick<EngineSource, 'lang'>): string => langTag((title ? readTitle(title).lang : undefined) ?? s.lang);
function describe(r: SourceRef, m: EngineManga | null, s: EngineSource): Omit<KeptCover, 'at' | 'u'> {
  const title = r.title || m?.title || undefined, part = r.part ?? (title ? oneChapter(title)?.n : undefined); const said = m ? asAsked({ ...m, title: m.title ?? title ?? '' }, s) : null;
  const rating: CoverRating | undefined = s.warning === 'adult' || r.adult || (said && isAdult(said)) ? 'explicit' : said?.rating;
  return { ref: title && !r.title ? { ...r, title } : r, by: s.name || r.title || s.id, lang: langOf(title, s), ...(part !== undefined ? { part } : {}), ...(rating ? { rating } : {}) };
}
const rawOf = (k: Omit<KeptCover, 'at'>, u: string): RawCover => ({ from: k.ref.sourceId, by: k.by, ref: k.ref.url, kind: 'other', lang: k.lang, small: u, big: u, full: u, ...(k.part !== undefined ? { part: k.part } : {}), ...(k.ref.edition !== 'main' ? { edition: k.ref.edition } : {}), ...(k.rating ? { rating: k.rating } : {}), ...(k.hash ? { hash: k.hash } : {}), ...(k.w && k.h ? { w: k.w, h: k.h } : {}) });
/** (For an engine that signs nothing: its addresses are good until the app closes.) */
const session = new Map<string, string>();
export const forgetSession = (): void => session.clear();

/* ---------- asking ---------- */
const kindOf = (e: unknown): EngineErrorKind => (e as Partial<EngineError>)?.kind ?? 'source-error';
/** (A cover is never lost over the book of who is well.) */
const tell = (s: EngineSource, how: 'ok' | EngineErrorKind, e?: unknown): void => { try { went(s, how, { retryAfter: (e as EngineError | undefined)?.detail?.retryAfter }); } catch { /* not written down */ } };
/** What asking again does not change: the site wants its reader, the extension cannot run here, the entry is gone. */
const QUIET = new Set<EngineErrorKind>(['needs-page', 'locked', 'own-solver', 'unsupported', 'untrusted', 'gone', 'no-engine']);
async function within<T>(ms: number, stop: AbortSignal, f: (s: AbortSignal) => Promise<T>): Promise<T> {
  const c = new AbortController(); let late = false; const off = (): void => c.abort(); stop.addEventListener('abort', off, { once: true }); let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([f(c.signal), new Promise<never>((_, no) => { timer = setTimeout(() => { late = true; c.abort(); no(new EngineError('network', 'no answer in time')); }, ms); c.signal.addEventListener('abort', () => { if (!late) no(new DOMException('stopped', 'AbortError')); }); })]); }
  finally { clearTimeout(timer); stop.removeEventListener('abort', off); }
}
/** `line` worked off a few at a time and in its order, but for a site that has `each` of them running already. */
async function inTurn<T>(line: T[], most: number, each: number, site: (x: T) => string, signal: AbortSignal, f: (x: T) => Promise<void>): Promise<void> {
  const busy = new Map<string, number>(); let running = 0; if (!line.length || signal.aborted) return;
  await new Promise<void>((done) => {
    const step = (): void => {
      while (!signal.aborted && running < most) { const i = line.findIndex((x) => (busy.get(site(x)) ?? 0) < each); if (i < 0) break; const [x] = line.splice(i, 1), at = site(x); busy.set(at, (busy.get(at) ?? 0) + 1); running++; void f(x).catch(() => undefined).finally(() => { busy.set(at, busy.get(at)! - 1); running--; step(); }); }
      if (signal.aborted || (!running && !line.length)) done();
    };
    signal.addEventListener('abort', () => done(), { once: true }); step();
  });
}
/** What the work's own page kept of the extensions that have it, and of those that do not. */
async function fromChapters(w: Work): Promise<{ refs: SourceRef[]; none: Record<string, number> }> {
  const v = await firstLists(keysOf(w)); return { refs: (v?.lists ?? []).flatMap((l) => (l.u ? [{ sourceId: l.s.id, url: l.u, ...(l.t ? { title: l.t } : {}), edition: l.e ?? 'main', linkedBy: 'title' as const }] : [])), none: v?.none ?? {} };
}

/** Asks for the covers of the work's entries, then for more entries. Settled when nobody is left to be asked, or `signal`
 *  is aborted. `rest`: the other extensions too, and when none is left those in the other languages. */
export function askSources(o: SourceAsk): { done: Promise<void>; rest(): Promise<void> } {
  const { work: w, engine, memory: mem, signal } = o; const most = o.atOnce ?? 4; const seen = new Set<string>(); let list: EngineSource[] = [], may = new Map<string, EngineSource>(), others: EngineSource[] = []; const p: Progress = { asked: 0, of: 0, rest: 0 };
  // (A site that wants its reader is not tried against, whoever asks.)
  const free = (s: EngineSource, ask: 'work' | 'list'): boolean => { const a = mayAsk(s, ask, 'work'); return typeof a === 'string' || (!!o.tap && ask === 'work' && !wantsReader(a.why)); };
  /** «Not this work», by the reader's own hand: neither asked nor shown, also when it was kept from before. (Of two that
   *  were told apart, the one on the work's card is the work.) */
  const names = new Set(keysOf({ ...w, sourceRefs: [] })), refs = new Set(w.sourceRefs.map((r) => `src:${keyOf(r)}`)); const split = (key: string): boolean => { const me = `src:${key}`, from = (x: string): boolean => names.has(x) || (!refs.has(me) && refs.has(x)); return me !== w.key && handLinks().apart.some(([a, b]) => (a === me && from(b)) || (b === me && from(a))); };
  const shut = (r: SourceRef, k?: KeptCover): boolean => !adultOn() && (!!r.adult || forAdults(k?.rating));
  const fresh = (at: number | undefined): boolean => !o.again && at !== undefined && o.now - at < WEEK;
  const say = (): void => { if (!signal.aborted) o.on({ ...p }); };

  /** A cover as it came, kept and given on. */
  const take = (r: SourceRef, m: EngineManga, s: EngineSource, late: boolean): void => {
    const key = keyOf(r), was = mem.had[key], u = m.cover ? lasting(m.cover) : '', same = !!was?.u && was.u === u; const k: KeptCover = { at: o.now, ...describe(r, m, s), ...(u !== undefined ? { u } : {}), ...(same && was.hash ? { hash: was.hash, w: was.w, h: was.h } : {}) };
    mem.had[key] = k; o.kept(); if (!m.cover) return; session.set(key, m.cover); o.got(key, rawOf(k, m.cover), late);
  };
  const entry = async (r: SourceRef, late: boolean): Promise<void> => {
    const s = may.get(r.sourceId)!;
    try { const m = await within(PAGE, signal, (sg) => engine.details(r.sourceId, r.url, sg, workOfRef(r))); if (signal.aborted) return; tell(s, 'ok'); take(r, m, s, late); }
    catch (e) { if (signal.aborted) return; const kind = kindOf(e); tell(s, kind === 'gone' ? 'ok' : kind, e); if (kind === 'gone') { mem.had[keyOf(r)] = { at: o.now, ...describe(r, null, s), u: '' }; o.kept(); } else if (!QUIET.has(kind)) o.failed(); }
  };
  /** Entries known to be this work: the kept covers at once, the others asked for. */
  const entries = async (refs: readonly SourceRef[], late: boolean): Promise<void> => {
    const ask: SourceRef[] = [];
    await Promise.all(refs.map(async (r) => {
      const key = keyOf(r), s = may.get(r.sourceId); const k = mem.had[key]; if (!s || !r.url || seen.has(key) || shut(r, k)) return; if (split(key)) { if (k) { delete mem.had[key]; o.kept(); } return; } seen.add(key);
      const u = k && !o.again ? (k.u ? await showable(engine, r.sourceId, k.u, signal) : session.get(key)) : undefined; if (signal.aborted) return;
      if (k && u) o.got(key, rawOf({ ...k, ...describe({ ...k.ref, ...r, title: r.title || k.ref.title }, null, s), ...(k.rating ? { rating: k.rating } : {}) }, u), false);
      if (k && fresh(k.at) && (u || k.u === '')) return; if (free(s, 'work')) ask.push(r);
    }));
    await inTurn(ask, most, 2, (r) => siteOfSource(may.get(r.sourceId)!), signal, (r) => entry(r, late));
  };

  /** One extension asked by the work's names: what it has of it. */
  const search = async (s: EngineSource): Promise<void> => {
    const signal = halt.signal; try {
      const mine: EngineManga[] = [];
      for (const name of namesFor(w, s.lang ?? '').slice(0, NAMES)) {
        const found = (await within(SEARCH, signal, (sg) => engine.search(s.id, name, 1, undefined, sg))).items.slice(0, 25); if (signal.aborted) return;
        const pool = new WorkPool(handLinks()).add(factsOfWork(w), ...found.map((m) => sourceFacts(m, s))); const at = (m: EngineManga): string => `src:${s.id}|${m.url}`;
        const verdict = (m: EngineManga): 'yes' | 'maybe' | 'no' => { const out = pool.out(), its = out.of.get(at(m)), me = new Set(keysOf(w).map((k) => out.of.get(k)).filter(Boolean)); return its && me.has(its) ? 'yes' : out.maybe.some((x) => (me.has(x.a) && x.b === its) || (me.has(x.b) && x.a === its)) ? 'maybe' : 'no'; };
        mine.push(...found.filter((m) => verdict(m) === 'yes'));
        // (The same name and nothing to prove it: its own page often says who made it.)
        if (!mine.length) { const m = found.find((x) => verdict(x) === 'maybe' && mayShow(asAsked(x, s), 'library')); if (m) { const whole = await within(PAGE, signal, (sg) => engine.details(s.id, m.url, sg)); if (signal.aborted) return; const all = { ...m, ...whole, cover: whole.cover ?? m.cover }; pool.add(sourceFacts(all, s, { full: true })); if (verdict(m) === 'yes') mine.push(all); } }
        if (mine.length) break;
      }
      tell(s, 'ok'); if (!mine.length) { mem.none[s.id] = o.now; o.kept(); return; }
      hits++; for (const m of mine) { const f = sourceFacts(m, s).ref!; const key = keyOf(f); if (seen.has(key) || split(key) || !mayShow(asAsked(m, s), 'library')) continue; seen.add(key); if (m.cover) take(f, m, s, true); else await entry(f, true); }
    } catch (e) { if (!signal.aborted) tell(s, kindOf(e), e); }
    finally { if (!signal.aborted) { p.asked++; asked++; } else if (!o.signal.aborted) line.unshift(s); }
  };
  /** (Whom, and how many: whom.ts, the rule for everybody. What is left of `line` waits for his tap.) */
  let line: EngineSource[] = [], halt = new AbortController(), step: () => void = () => undefined, asked = 0, hits = 0; const round = new Round({ go: () => step(), hold: () => { halt.abort(); halt = new AbortController(); } });
  signal.addEventListener('abort', () => { halt.abort(); round.end(); notWaiting(step); }, { once: true });
  const byName = async (): Promise<void> => {
    if (!line.length || typeof engine.search !== 'function' || signal.aborted) return; const had = p.of, sites = new Set<string>(); const from = asked; let out = 0; const got = (): 0 | 1 | 2 => (hits > 2 ? 2 : hits ? 1 : 0);
    const told = (): void => { const all = asked - from + out + line.length; p.of = had + Math.min(all, Math.max(asked - from + out, round.limit(got()) - from)); say(); };
    await new Promise<void>((done) => {
      signal.addEventListener('abort', () => done(), { once: true });
      step = () => {
        while (!signal.aborted) {
          const x = round.next(line.filter((s) => !sites.has(siteOfSource(s))), { out, most, asked: asked + out, got: got(), need: 1 }); if (x === 'over' && !out) { p.of = p.asked; done(); return; } if (typeof x === 'string' || !mayAskNow(x.need, step)) break;
          const { s } = x, at = siteOfSource(s), give = takes(x.need); line.splice(line.indexOf(s), 1); round.begins(s, x.need); sites.add(at); out++; void quietly(x.need > 1, () => search(s)).finally(() => { sites.delete(at); out--; give(); step(); });
        }
        told();
      };
      step();
    });
  };
  const left = (): void => { p.rest = line.length || others.length; p.foreign = !line.length; say(); };

  /** The work's own page is asking them all: what it finds is taken from there. */
  const listen = async (): Promise<void> => {
    for (;;) {
      const f = o.feed?.(); if (!f || signal.aborted) return; p.asked = f.asked; p.of = f.of; say();
      await entries(f.sources.flatMap((x): SourceRef[] => (x.url && !x.off ? [{ sourceId: x.source.id, url: x.url, ...(x.title ? { title: x.title } : {}), edition: (x.title && readTitle(x.title).edition) || 'main', linkedBy: 'title' }] : [])), true);
      if (f.done || signal.aborted) return; await new Promise<void>((r) => { const t = setTimeout(end, 700); function end(): void { clearTimeout(t); signal.removeEventListener('abort', end); r(); } signal.addEventListener('abort', end); });
    }
  };

  const done = (async () => {
    // (Without the list nobody can tell which are for adults: then none is asked.)
    try { list = await engine.sources(); } catch (e) { if (!signal.aborted && !QUIET.has(kindOf(e))) o.failed(); o.settled(); return; }
    if (signal.aborted) return; const off = new Set([...(setsOf(w).off ?? []), ...mangaPrefs().off]);
    may = new Map((o.only?.(list) ?? sourcesAllowed(list, 'library')).filter((s) => s.supported !== false && !off.has(s.id)).map((s) => [s.id, s]));
    const chapters = await fromChapters(w); if (signal.aborted) return;
    await entries([...w.sourceRefs, ...chapters.refs, ...Object.values(mem.had).map((k) => k.ref)], false); if (signal.aborted) return; o.settled();
    const feed = o.feed?.(); if (feed) { await listen(); if (signal.aborted) return; }
    if (typeof engine.search !== 'function' || !namesFor(w, '').length) return; const has = new Set([...[...seen].map((k) => k.slice(0, k.indexOf('|'))), ...(o.feed?.()?.sources ?? []).map((x) => x.source.id)]);
    const open = (l: readonly EngineSource[]): EngineSource[] => l.filter((s) => may.has(s.id) && !has.has(s.id) && !fresh(mem.none[s.id]) && !fresh(chapters.none[s.id]) && free(s, 'list'));
    const { whomToAsk } = await import('./askAll'); if (signal.aborted) return; const who = whomToAsk(list, emptyQuery()); others = open(who.rest); line = open(who.now); if (!feed) await byName(); left();
  })();
  return { done, rest: async () => { await done; if (!line.length) { line = others; others = []; } p.rest = 0; round.all = true; await byName(); left(); } };
}
