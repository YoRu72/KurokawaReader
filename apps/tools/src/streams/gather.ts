// Gathering a title's streams, the one way for anime and for films and series: which sources are asked (the
// «Ask for streams from» setting; a manifest add-on only for the types and id prefixes its stream resource names;
// a plugin only for the types it declares), all at once; each source's answer becomes its own group as it arrives
// (copies inside a group merged, the stream-list choices applied), a failure a group with its reason. Groups go in
// the user's order of sources — the built-in torrents first, plugins last in the order they answered. A search is
// kept as a session: the same title asked again joins the running one, or reuses a finished one with results for
// fifteen minutes (twelve at most; a forced refresh starts over). While someone looks at the list, each debrid service
// with a key is asked which hashes it holds (Harbor's pipeline.ts): beside the sources, at most once per 1.5 s per
// service, each hash once; the answers marked on the streams as they come, a failure silent. Each service's own
// library is read first: what it holds counts as cached and is marked so; the title's matches are a source of their own.
import { request } from '../http';
import { t as tr } from '../i18n';
import { getSettings } from '../settings';
import { providers, syncBuiltins, runProvider, servesStreams, type AnimeQuery, type ProviderEntry } from '../anime/providers';
import { noteHealth } from '../anime/addonHealth';
import { siteFault, type SiteFault } from '../siteFault';
import { applyChoice, normalizeChoice, addonTimeoutMs, type ChoicePrefs } from './filters';
import { parseStreamEntry, fromRelease, supportsStream, streamUrl, videoIdFor, type StreamItem, type SourceKind } from './parse';
import { streamHooks } from './hooks';
import type { Debrid, DebridId } from '../debrid';

export interface TitleTarget { kind: 'title'; type: 'movie' | 'series'; metaId: string; season?: number; episode?: number; videoId?: string; tmdbId?: number;
  /** The title's name and year (the torrent sites that search by name, streams/sites.ts). */
  name?: string; year?: number;
  /** Its release date (ISO) and length as the catalogue writes it («2h 15min», «135 min»), for the best pick's
   *  sanity checks (./score.ts). */
  released?: string; runtime?: string }
export interface AnimeTarget { kind: 'anime'; query: AnimeQuery }
export type Target = TitleTarget | AnimeTarget;
export interface Group { id: string; name: string; kind: SourceKind; order: number; state: 'loading' | 'done' | 'failed'; error?: string; /** Its site shows a check: the address to open once. */ site?: string; items: StreamItem[] }
export interface Source { id: string; name: string; kind: SourceKind; order: number; run: () => Promise<StreamItem[]>; skip?: string; timeoutMs?: number }
export interface Session {
  readonly key: string; readonly target: Target; readonly groups: Group[];
  /** Nothing to ask: no source at all, or none that serves this title. */
  readonly empty: 'none' | 'incompatible' | null;
  readonly loading: boolean; readonly cancelled: boolean; readonly done: Promise<void>;
  /** Counts the groups' changes (not the cache answers, which only mark streams already there). */
  readonly version: number;
  /** Told after each group's change and each cache answer (and once at the start). While anyone listens, the
   *  debrid services are asked which hashes they hold. */
  subscribe(fn: (s: Session) => void): () => void;
  /** Every stream, group by group in order. */
  items(): StreamItem[];
  cancel(): void;
}

export const SOURCE_TIMEOUT = 35_000;
export const SESSION_TTL = 15 * 60_000; export const MAX_SESSIONS = 12;
export const BUILTIN_ID = 'builtin:torrents';
/** The least time between two cache checks of one service (ms). */
export const CACHE_CHECK_GAP = 1500;
/** The services asked for cached hashes (those with a key; a test puts its own). */
export const cacheHooks: { services: () => Promise<Debrid[]> } = { services: async () => (await import('../debrid')).debridServices() };
const withTimeout = <T>(p: Promise<T>, ms: number, what: string): Promise<T> => { let tm: ReturnType<typeof setTimeout>; return Promise.race([p, new Promise<T>((_, rej) => { tm = setTimeout(() => rej(new Error(`${what}: timed out`)), ms); })]).finally(() => clearTimeout(tm)); };
export const choicePrefs = (): ChoicePrefs => normalizeChoice(getSettings().streamChoice);
const kindOf = (p: ProviderEntry): SourceKind => (p.format === 'plugin' ? 'plugin' : p.format === 'stremio' ? 'addon' : 'provider');
const PLUGIN_ORDER = 1e6;

/** The id a title target is asked by. */
export const targetId = (t: TitleTarget): string => videoIdFor(t.metaId, t.season, t.episode, t.videoId);
/** The search's title part of its key (the same episode, whatever the sources). */
export function targetKey(t: Target): string {
  if (t.kind === 'title') return ['title', t.type, targetId(t), t.season ?? '', t.episode ?? ''].join('|');
  const q = t.query; return ['anime', q.anilistId, q.episode, q.query ?? '', q.resolution ?? '', (q.exclusions ?? []).join()].join('|');
}

/** The sources asked for a target, in order, and why there are none. */
export async function sourcesFor(t: Target, opt: { builtin?: boolean } = {}): Promise<{ sources: Source[]; empty: Session['empty'] }> {
  await syncBuiltins().catch(() => undefined);
  const P = await import('../anime/plugins'); const scope = P.pluginScope(); void P.refreshDuePluginRepos().catch(() => undefined);
  const all = await providers(); const out: Source[] = [];
  const pluginOk = (p: ProviderEntry) => p.format === 'plugin' && P.pluginUsable(p);
  if (t.kind === 'anime') {
    all.forEach((p, i) => {
      if (!p.enabled || p.role === 'stream' || !servesStreams(p) || !P.inScope(p, scope) || (p.format === 'plugin' && !pluginOk(p))) return;
      const kind = kindOf(p); const src = { id: p.id, name: p.name, kind };
      out.push({ ...src, order: kind === 'plugin' ? PLUGIN_ORDER + i : i, run: async () => (await runProvider(p, t.query)).map((r) => fromRelease(r, src)) });
    });
    const any = all.some((p) => p.enabled && p.role !== 'stream' && servesStreams(p));
    return { sources: out, empty: out.length ? null : any ? 'incompatible' : 'none' };
  }
  const id = targetId(t); const has = { builtin: opt.builtin !== false && /^tt\d+/.test(t.metaId), any: false };
  // (What the user's debrid accounts hold already, first: ready at once — ./library.ts.)
  if (scope !== 'plugins' && t.name && getSettings().addons.includes('debrid')) {
    const services = await cacheHooks.services().catch(() => []);
    if (services.length) {
      const src = { id: 'debrid:library', name: tr('streamLibrary'), kind: 'provider' as const };
      const q = { type: t.type, title: t.name, year: t.year, season: t.season, episode: t.episode };
      out.push({ ...src, order: -2, run: async () => (await import('./library')).libraryStreams(services, q, src) });
    }
  }
  if (has.builtin && scope !== 'plugins') {
    const src = { id: BUILTIN_ID, name: 'builtin', kind: 'builtin' as const };
    out.push({ ...src, order: -1, run: async () => {
      const T = await import('../tv/torrentio');
      return (await withTimeout(T.streamEntries(t.type, id), SOURCE_TIMEOUT, 'torrents')).flatMap(({ raw, rel }) => { const it = parseStreamEntry(raw, src); if (!it) return []; it.release = { ...rel, hints: it.release.hints }; it.seeders = rel.seeders; it.size ||= rel.size; return [it]; });
    } });
  }
  // (The torrent sites of the Torrent search add-on that serve a title's page — streams/sites.ts —: after the built-in
  // torrents, before the user's own add-ons.)
  if (scope !== 'plugins') {
    const W = await import('./sites');
    if (W.titleCtx(t)) (await W.titleSites(t.type)).forEach((a, k) => {
      const src = { id: `site:${a.id}`, name: a.name, kind: 'provider' as const }; has.any = true;
      out.push({ ...src, order: -1 + (k + 1) / 1000, run: () => W.askSite(a, t, src) });
    });
  }
  all.forEach((p, i) => {
    if (p.format === 'stremio' && p.enabled && servesStreams(p)) has.any = true;
    if (pluginOk(p)) has.any = true;
    if (p.format === 'stremio' && p.enabled && servesStreams(p) && scope !== 'plugins' && supportsStream(p, t.type, id)) {
      const src = { id: p.id, name: p.name, kind: 'addon' as const }; const tm = addonTimeoutMs(p, choicePrefs().timeoutSec);
      out.push({ ...src, order: i, timeoutMs: tm, run: async () => {
        const url = streamUrl(p, t.type, id); let r: Awaited<ReturnType<typeof request>>;
        try { r = await request(url, { timeoutMs: tm }); if (r.status !== 200) throw await siteFault(r, url, `HTTP ${r.status}`); }
        catch (e) { noteHealth(p.id, e); throw e; }
        let raw: unknown; try { raw = (JSON.parse(r.body) as { streams?: unknown }).streams; } catch { const e = await siteFault(r, url, 'not JSON'); noteHealth(p.id, e); throw e; }
        noteHealth(p.id);
        return (Array.isArray(raw) ? raw : []).map((x) => parseStreamEntry(x, src)).filter((x): x is StreamItem => !!x);
      } });
    } else if (pluginOk(p) && scope !== 'addons') {
      const title = { tmdbId: t.tmdbId, kind: t.type === 'movie' ? 'movie' as const : 'tv' as const, season: t.season, episode: t.episode };
      const a = P.pluginArgs(p, title); if ('skip' in a && a.quiet) return;
      const src = { id: p.id, name: p.name, kind: 'plugin' as const };
      out.push({ ...src, order: PLUGIN_ORDER + i, ...('skip' in a ? { skip: a.skip } : {}), run: async () => { const r = await P.runPlugin(p, title); if (r.error) throw new Error(r.error); if (r.skip) throw new Error(r.skip); return r.results.map((x) => fromRelease(x, src)); } });
    }
  });
  return { sources: out, empty: out.length ? null : has.builtin || has.any ? 'incompatible' : 'none' };
}

/** One group's answer as the list keeps it: copies merged (a later one takes the earlier one's place), the choices applied. */
export function settleGroup(items: StreamItem[], prefs: ChoicePrefs): StreamItem[] {
  const at = new Map<string, number>(); const out: StreamItem[] = [];
  for (const s of items) { const i = at.get(s.key); if (i === undefined) { at.set(s.key, out.length); out.push(s); } else out[i] = s; }
  return applyChoice(out, prefs);
}

const sessions = new Map<string, Session & { at: number; finished: number; episode: string }>();
/** Drops what is stale: finished searches past their time (or with nothing), the oldest past the limit. */
function trim(now = Date.now()): void {
  for (const [k, s] of sessions) if (!s.loading && s.finished !== Infinity && (now - s.finished > SESSION_TTL || !s.items().length)) sessions.delete(k);
  while (sessions.size > MAX_SESSIONS) { let old = ''; let at = Infinity; for (const [k, s] of sessions) if (!old || s.at < at) { at = s.at; old = k; } sessions.delete(old); }
}
/** Forgets every kept search (a test, or the sources changed). */
export const clearSessions = (): void => { for (const s of sessions.values()) s.cancel(); sessions.clear(); };

/** The streams of a target: a running or recent search for it reused, else a new one started. */
export async function gather(t: Target, opt: { fresh?: boolean; builtin?: boolean } = {}): Promise<Session> {
  const { sources, empty } = await sourcesFor(t, opt); const prefs = choicePrefs();
  const episode = targetKey(t); const key = `${episode}#${sources.map((s) => s.id).join(',')}#${JSON.stringify(prefs)}`;
  trim(); const had = sessions.get(key);
  if (had && !opt.fresh && !had.cancelled) return had;
  // (The same episode asked with other sources or choices, or refreshed: the old search goes.)
  for (const [k, s] of sessions) if (s.episode === episode) { s.cancel(); sessions.delete(k); }
  const s = start(t, key, sources, empty, prefs) as Session & { at: number; finished: number; episode: string };
  s.episode = episode; s.at = Date.now(); s.finished = Infinity; sessions.set(key, s); trim();
  // (A search cancelled since — refreshed, asked again — leaves the map and «Where to watch» to the one after it.)
  void s.done.then(() => { if (s.cancelled) return; s.finished = Date.now(); if (!s.items().length && sessions.get(key) === s) sessions.delete(key);
    // (The user's own add-ons that gave streams for this title, kept for its page's «Where to watch».)
    if (t.kind === 'title') streamHooks.recordWhere?.(t.metaId, s.groups.filter((g) => g.state === 'done' && g.items.length && (g.kind === 'addon' || g.kind === 'plugin')).map((g) => g.name)); });
  return s;
}
/** A search's cache checks: per service the hashes asked and answered, the last ask, one at a time. */
function cacheChecks(groups: Group[], tell: () => void) {
  interface Svc { checked: Set<string>; answer: Map<string, boolean>; at: number; timer?: ReturnType<typeof setTimeout>; busy: boolean; again: boolean; /** The hashes its account holds (Harbor's library cross-check). */ lib?: Set<string> }
  const st = new Map<DebridId, Svc>(); let services: Promise<Debrid[]> | null = null; let ac: AbortController | null = null; let dead = false;
  const hashes = () => [...new Set(groups.flatMap((g) => g.items.flatMap((i) => (i.infoHash ? [i.infoHash.toLowerCase()] : []))))];
  /** The answers put on the streams; whether any changed. */
  const mark = (items: StreamItem[]): boolean => {
    let changed = false;
    for (const it of items) {
      const h = it.infoHash?.toLowerCase(); if (!h) continue;
      for (const [id, x] of st) { const v = x.answer.get(h); if (v !== undefined && (it.cached ??= {})[id] !== v) { it.cached[id] = v; changed = true; } }
      for (const [id, x] of st) if (x.lib?.has(h) && !it.inLibrary?.[id]) { (it.inLibrary ??= {})[id] = true; changed = true; }
    }
    return changed;
  };
  const run = async (d: Debrid, x: Svc): Promise<void> => {
    const fresh = hashes().filter((h) => !x.checked.has(h)); if (!fresh.length || !ac) return;
    const signal = ac.signal; for (const h of fresh) x.checked.add(h); x.at = Date.now();
    // (Its account's own torrents first — one listing, kept a while —: what it holds is cached there, and the only
    // way to know it on Real-Debrid, which answers no cache check.)
    if (!x.lib) {
      const l = await Promise.resolve().then(() => d.listLibrary(signal)).catch(() => null);
      if (signal.aborted) { for (const h of fresh) x.checked.delete(h); return; }
      x.lib = new Set(l?.ok ? l.data.flatMap((e) => (e.hash ? [e.hash.toLowerCase()] : [])) : []);
    }
    const lib = x.lib; for (const h of fresh) if (lib.has(h)) x.answer.set(h, true);
    const ask = fresh.filter((h) => !lib.has(h));
    let r: Awaited<ReturnType<Debrid['cacheCheck']>> | null = null;
    if (ask.length) try { r = await d.cacheCheck(ask, signal); } catch { /* silent */ }
    // (Stopped half way: those hashes are asked again when the list is open again.)
    if (signal.aborted) { for (const h of ask) x.checked.delete(h); return; }
    // (Only «cached» is put on a stream: a service that cannot tell — Real-Debrid — answers nothing, not «no».)
    if (r?.ok) for (const h of ask) if (r.data[h] === true) x.answer.set(h, true);
    if (mark(groups.flatMap((g) => g.items))) tell();
  };
  const schedule = (): void => {
    if (dead || !ac) return;
    void (services ??= cacheHooks.services().catch(() => [])).then((list) => {
      if (!ac) return;
      for (const d of list) {
        let x = st.get(d.id); if (!x) st.set(d.id, (x = { checked: new Set(), answer: new Map(), at: 0, busy: false, again: false }));
        const y = x; if (y.busy || y.timer) { y.again = true; continue; }
        y.timer = setTimeout(() => { y.timer = undefined; y.again = false; y.busy = true; void run(d, y).finally(() => { y.busy = false; if (y.again) schedule(); }); }, y.at ? Math.max(0, CACHE_CHECK_GAP - (Date.now() - y.at)) : 0);
      }
    });
  };
  const stop = (): void => { ac?.abort(); ac = null; for (const x of st.values()) { clearTimeout(x.timer); x.timer = undefined; x.again = false; } };
  return {
    mark, schedule, stop,
    start(): void { if (dead || ac) return; ac = new AbortController(); schedule(); },
    kill(): void { dead = true; stop(); },
  };
}
function start(t: Target, key: string, sources: Source[], empty: Session['empty'], prefs: ChoicePrefs): Session {
  const groups: Group[] = sources.map((x) => ({ id: x.id, name: x.name, kind: x.kind, order: x.order, state: 'loading', items: [] }));
  const fns = new Set<(s: Session) => void>(); let cancelled = false; let pending = sources.length; let arrived = 0; let version = 0;
  const sort = () => groups.sort((a, b) => a.order - b.order);
  const tell = () => { for (const f of [...fns]) { try { f(self); } catch { /* a listener's own trouble */ } } };
  const checks = cacheChecks(groups, tell);
  const finish = (g: Group, items: StreamItem[] | null, err?: unknown) => {
    if (cancelled) return;
    if (g.kind === 'plugin') g.order = PLUGIN_ORDER + arrived++;
    if (items) { g.items = settleGroup(items, prefs); g.state = 'done'; checks.mark(g.items); } else { g.state = 'failed'; g.error = String((err as Error)?.message ?? err ?? '').replace(/^Error:\s*/, '').slice(0, 160) || 'failed'; const f = err as SiteFault | undefined; if (f?.code === 'check' && f.site) g.site = f.site; }
    pending--; version++; sort(); tell(); if (items?.length) checks.schedule();
  };
  const done = Promise.all(sources.map(async (x, i) => {
    const g = groups.find((y) => y.id === x.id) ?? groups[i];
    if (x.skip) { finish(g, null, x.skip); return; }
    try { finish(g, await withTimeout(x.run(), (x.timeoutMs ?? SOURCE_TIMEOUT) + 5000, x.name)); } catch (e) { finish(g, null, e); }
  })).then(() => undefined);
  sort();
  const self: Session = {
    key, target: t, groups, empty,
    get loading() { return !cancelled && pending > 0; }, get cancelled() { return cancelled; }, get version() { return version; }, done,
    // (The cache checks run while anyone listens: the list closed, they stop.)
    subscribe(fn) { fns.add(fn); try { fn(self); } catch { /* none */ } checks.start(); return () => { fns.delete(fn); if (!fns.size) checks.stop(); }; },
    items: () => groups.flatMap((g) => g.items),
    cancel() { cancelled = true; fns.clear(); checks.kill(); },
  };
  return self;
}
