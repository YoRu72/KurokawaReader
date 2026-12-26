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

export interface KeptCover { at: number; ref: SourceRef; by: string; u?: string; lang: string; part?: number; rating?: CoverRating; hash?: string; w?: number; h?: number }
export interface SourceMemory { had: Record<string, KeptCover>; none: Record<string, number> }
export const newMemory = (): SourceMemory => ({ had: {}, none: {} });
export interface Progress { asked: number; of: number; rest: number; foreign?: boolean }
export interface SourceAsk {
  work: Work; engine: MangaEngine; memory: SourceMemory; signal: AbortSignal; now: number;
  tap?: boolean;
  again?: boolean;
  atOnce?: number;
  only?: (all: EngineSource[]) => EngineSource[];
  feed?: () => Feed | null;
  got(key: string, raw: RawCover, late: boolean): void;
  failed(): void; kept(): void; on(p: Progress): void;
  settled(): void;
}

const lasting = (u: string): string | undefined => unsigned(u)?.url ?? (/^(?:https?:\/\/(?:127\.0\.0\.1|localhost)[:/]|blob:|data:)/.test(u) ? undefined : u);
export async function showable(engine: MangaEngine, source: string, u: string, signal?: AbortSignal): Promise<string | undefined> {
  if (!engine.cover) return u; try { return await engine.cover(source, u, signal); } catch { return undefined; }
}

const keyOf = (r: Pick<SourceRef, 'sourceId' | 'url'>): string => `${r.sourceId}|${r.url}`;
const langOf = (title: string | undefined, s: Pick<EngineSource, 'lang'>): string => langTag((title ? readTitle(title).lang : undefined) ?? s.lang);
function describe(r: SourceRef, m: EngineManga | null, s: EngineSource): Omit<KeptCover, 'at' | 'u'> {
  const title = r.title || m?.title || undefined, part = r.part ?? (title ? oneChapter(title)?.n : undefined); const said = m ? asAsked({ ...m, title: m.title ?? title ?? '' }, s) : null;
  const rating: CoverRating | undefined = s.warning === 'adult' || r.adult || (said && isAdult(said)) ? 'explicit' : said?.rating;
  return { ref: title && !r.title ? { ...r, title } : r, by: s.name || r.title || s.id, lang: langOf(title, s), ...(part !== undefined ? { part } : {}), ...(rating ? { rating } : {}) };
}
const rawOf = (k: Omit<KeptCover, 'at'>, u: string): RawCover => ({ from: k.ref.sourceId, by: k.by, ref: k.ref.url, kind: 'other', lang: k.lang, small: u, big: u, full: u, ...(k.part !== undefined ? { part: k.part } : {}), ...(k.ref.edition !== 'main' ? { edition: k.ref.edition } : {}), ...(k.rating ? { rating: k.rating } : {}), ...(k.hash ? { hash: k.hash } : {}), ...(k.w && k.h ? { w: k.w, h: k.h } : {}) });
const session = new Map<string, string>();
export const forgetSession = (): void => session.clear();

const kindOf = (e: unknown): EngineErrorKind => (e as Partial<EngineError>)?.kind ?? 'source-error';
const tell = (s: EngineSource, how: 'ok' | EngineErrorKind, e?: unknown): void => { try { went(s, how, { retryAfter: (e as EngineError | undefined)?.detail?.retryAfter }); } catch { } };
const QUIET = new Set<EngineErrorKind>(['needs-page', 'locked', 'own-solver', 'unsupported', 'untrusted', 'gone', 'no-engine']);
async function within<T>(ms: number, stop: AbortSignal, f: (s: AbortSignal) => Promise<T>): Promise<T> {
  const c = new AbortController(); let late = false; const off = (): void => c.abort(); stop.addEventListener('abort', off, { once: true }); let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([f(c.signal), new Promise<never>((_, no) => { timer = setTimeout(() => { late = true; c.abort(); no(new EngineError('network', 'no answer in time')); }, ms); c.signal.addEventListener('abort', () => { if (!late) no(new DOMException('stopped', 'AbortError')); }); })]); }
  finally { clearTimeout(timer); stop.removeEventListener('abort', off); }
}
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
async function fromChapters(w: Work): Promise<{ refs: SourceRef[]; none: Record<string, number> }> {
  const v = await firstLists(keysOf(w)); return { refs: (v?.lists ?? []).flatMap((l) => (l.u ? [{ sourceId: l.s.id, url: l.u, ...(l.t ? { title: l.t } : {}), edition: l.e ?? 'main', linkedBy: 'title' as const }] : [])), none: v?.none ?? {} };
}

export function askSources(o: SourceAsk): { done: Promise<void>; rest(): Promise<void> } {
  const { work: w, engine, memory: mem, signal } = o; const most = o.atOnce ?? 4; const seen = new Set<string>(); let list: EngineSource[] = [], may = new Map<string, EngineSource>(), others: EngineSource[] = []; const p: Progress = { asked: 0, of: 0, rest: 0 };
  const free = (s: EngineSource, ask: 'work' | 'list'): boolean => { const a = mayAsk(s, ask, 'work'); return typeof a === 'string' || (!!o.tap && ask === 'work' && !wantsReader(a.why)); };
  const names = new Set(keysOf({ ...w, sourceRefs: [] })), refs = new Set(w.sourceRefs.map((r) => `src:${keyOf(r)}`)); const split = (key: string): boolean => { const me = `src:${key}`, from = (x: string): boolean => names.has(x) || (!refs.has(me) && refs.has(x)); return me !== w.key && handLinks().apart.some(([a, b]) => (a === me && from(b)) || (b === me && from(a))); };
  const shut = (r: SourceRef, k?: KeptCover): boolean => !adultOn() && (!!r.adult || forAdults(k?.rating));
  const fresh = (at: number | undefined): boolean => !o.again && at !== undefined && o.now - at < WEEK;
  const say = (): void => { if (!signal.aborted) o.on({ ...p }); };

  const take = (r: SourceRef, m: EngineManga, s: EngineSource, late: boolean): void => {
    const key = keyOf(r), was = mem.had[key], u = m.cover ? lasting(m.cover) : '', same = !!was?.u && was.u === u; const k: KeptCover = { at: o.now, ...describe(r, m, s), ...(u !== undefined ? { u } : {}), ...(same && was.hash ? { hash: was.hash, w: was.w, h: was.h } : {}) };
    mem.had[key] = k; o.kept(); if (!m.cover) return; session.set(key, m.cover); o.got(key, rawOf(k, m.cover), late);
  };
  const entry = async (r: SourceRef, late: boolean): Promise<void> => {
    const s = may.get(r.sourceId)!;
    try { const m = await within(PAGE, signal, (sg) => engine.details(r.sourceId, r.url, sg, workOfRef(r))); if (signal.aborted) return; tell(s, 'ok'); take(r, m, s, late); }
    catch (e) { if (signal.aborted) return; const kind = kindOf(e); tell(s, kind === 'gone' ? 'ok' : kind, e); if (kind === 'gone') { mem.had[keyOf(r)] = { at: o.now, ...describe(r, null, s), u: '' }; o.kept(); } else if (!QUIET.has(kind)) o.failed(); }
  };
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

  const search = async (s: EngineSource): Promise<void> => {
    const signal = halt.signal; try {
      const mine: EngineManga[] = [];
      for (const name of namesFor(w, s.lang ?? '').slice(0, NAMES)) {
        const found = (await within(SEARCH, signal, (sg) => engine.search(s.id, name, 1, undefined, sg))).items.slice(0, 25); if (signal.aborted) return;
        const pool = new WorkPool(handLinks()).add(factsOfWork(w), ...found.map((m) => sourceFacts(m, s))); const at = (m: EngineManga): string => `src:${s.id}|${m.url}`;
        const verdict = (m: EngineManga): 'yes' | 'maybe' | 'no' => { const out = pool.out(), its = out.of.get(at(m)), me = new Set(keysOf(w).map((k) => out.of.get(k)).filter(Boolean)); return its && me.has(its) ? 'yes' : out.maybe.some((x) => (me.has(x.a) && x.b === its) || (me.has(x.b) && x.a === its)) ? 'maybe' : 'no'; };
        mine.push(...found.filter((m) => verdict(m) === 'yes'));
        if (!mine.length) { const m = found.find((x) => verdict(x) === 'maybe' && mayShow(asAsked(x, s), 'library')); if (m) { const whole = await within(PAGE, signal, (sg) => engine.details(s.id, m.url, sg)); if (signal.aborted) return; const all = { ...m, ...whole, cover: whole.cover ?? m.cover }; pool.add(sourceFacts(all, s, { full: true })); if (verdict(m) === 'yes') mine.push(all); } }
        if (mine.length) break;
      }
      tell(s, 'ok'); if (!mine.length) { mem.none[s.id] = o.now; o.kept(); return; }
      hits++; for (const m of mine) { const f = sourceFacts(m, s).ref!; const key = keyOf(f); if (seen.has(key) || split(key) || !mayShow(asAsked(m, s), 'library')) continue; seen.add(key); if (m.cover) take(f, m, s, true); else await entry(f, true); }
    } catch (e) { if (!signal.aborted) tell(s, kindOf(e), e); }
    finally { if (!signal.aborted) { p.asked++; asked++; } else if (!o.signal.aborted) line.unshift(s); }
  };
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

  const listen = async (): Promise<void> => {
    for (;;) {
      const f = o.feed?.(); if (!f || signal.aborted) return; p.asked = f.asked; p.of = f.of; say();
      await entries(f.sources.flatMap((x): SourceRef[] => (x.url && !x.off ? [{ sourceId: x.source.id, url: x.url, ...(x.title ? { title: x.title } : {}), edition: (x.title && readTitle(x.title).edition) || 'main', linkedBy: 'title' }] : [])), true);
      if (f.done || signal.aborted) return; await new Promise<void>((r) => { const t = setTimeout(end, 700); function end(): void { clearTimeout(t); signal.removeEventListener('abort', end); r(); } signal.addEventListener('abort', end); });
    }
  };

  const done = (async () => {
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
