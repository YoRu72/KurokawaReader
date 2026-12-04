// Gathering a title's streams, the one way for anime and for films and series: which sources are asked (the
// «Ask for streams from» setting; a manifest add-on only for the types and id prefixes its stream resource names;
// a plugin only for the types it declares), all at once; each source's answer becomes its own group as it arrives
// (copies inside a group merged, the stream-list choices applied), a failure a group with its reason. Groups go in
// the user's order of sources — the built-in torrents first, plugins last in the order they answered. A search is
// kept as a session: the same title asked again joins the running one, or reuses a finished one with results for
// fifteen minutes (twelve at most; a forced refresh starts over).
import { request } from '../http';
import { getSettings } from '../settings';
import { providers, syncBuiltins, runProvider, servesStreams, type AnimeQuery, type ProviderEntry } from '../anime/providers';
import { noteHealth } from '../anime/addonHealth';
import { applyChoice, normalizeChoice, type ChoicePrefs } from './filters';
import { parseStreamEntry, fromRelease, supportsStream, streamUrl, videoIdFor, type StreamItem, type SourceKind } from './parse';
import { streamHooks } from './hooks';

export interface TitleTarget { kind: 'title'; type: 'movie' | 'series'; metaId: string; season?: number; episode?: number; videoId?: string; tmdbId?: number }
export interface AnimeTarget { kind: 'anime'; query: AnimeQuery }
export type Target = TitleTarget | AnimeTarget;
export interface Group { id: string; name: string; kind: SourceKind; order: number; state: 'loading' | 'done' | 'failed'; error?: string; items: StreamItem[] }
export interface Source { id: string; name: string; kind: SourceKind; order: number; run: () => Promise<StreamItem[]>; skip?: string }
export interface Session {
  readonly key: string; readonly target: Target; readonly groups: Group[];
  /** Nothing to ask: no source at all, or none that serves this title. */
  readonly empty: 'none' | 'incompatible' | null;
  readonly loading: boolean; readonly cancelled: boolean; readonly done: Promise<void>;
  /** Told after each group's change (and once at the start). */
  subscribe(fn: (s: Session) => void): () => void;
  /** Every stream, group by group in order. */
  items(): StreamItem[];
  cancel(): void;
}

export const SOURCE_TIMEOUT = 35_000;
export const SESSION_TTL = 15 * 60_000; export const MAX_SESSIONS = 12;
export const BUILTIN_ID = 'builtin:torrents';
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
  if (has.builtin && scope !== 'plugins') {
    const src = { id: BUILTIN_ID, name: 'builtin', kind: 'builtin' as const };
    out.push({ ...src, order: -1, run: async () => {
      const T = await import('../tv/torrentio');
      return (await withTimeout(T.streamEntries(t.type, id), SOURCE_TIMEOUT, 'torrents')).flatMap(({ raw, rel }) => { const it = parseStreamEntry(raw, src); if (!it) return []; it.release = { ...rel, hints: it.release.hints }; it.seeders = rel.seeders; it.size ||= rel.size; return [it]; });
    } });
  }
  all.forEach((p, i) => {
    if (p.format === 'stremio' && p.enabled && servesStreams(p)) has.any = true;
    if (pluginOk(p)) has.any = true;
    if (p.format === 'stremio' && p.enabled && servesStreams(p) && scope !== 'plugins' && supportsStream(p, t.type, id)) {
      const src = { id: p.id, name: p.name, kind: 'addon' as const };
      out.push({ ...src, order: i, run: async () => {
        let body: string;
        try { const r = await request(streamUrl(p, t.type, id), { timeoutMs: SOURCE_TIMEOUT }); if (r.status !== 200) throw new Error(`HTTP ${r.status}`); body = r.body; }
        catch (e) { noteHealth(p.id, e); throw e; }
        let raw: unknown; try { raw = (JSON.parse(body) as { streams?: unknown }).streams; } catch { noteHealth(p.id, 'not JSON'); throw new Error('not JSON'); }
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
  void s.done.then(() => { s.finished = Date.now(); if (!s.items().length) sessions.delete(key);
    // (The user's own add-ons that gave streams for this title, kept for its page's «Where to watch».)
    if (t.kind === 'title') streamHooks.recordWhere?.(t.metaId, s.groups.filter((g) => g.state === 'done' && g.items.length && (g.kind === 'addon' || g.kind === 'plugin')).map((g) => g.name)); });
  return s;
}
function start(t: Target, key: string, sources: Source[], empty: Session['empty'], prefs: ChoicePrefs): Session {
  const groups: Group[] = sources.map((x) => ({ id: x.id, name: x.name, kind: x.kind, order: x.order, state: 'loading', items: [] }));
  const fns = new Set<(s: Session) => void>(); let cancelled = false; let pending = sources.length; let arrived = 0;
  const sort = () => groups.sort((a, b) => a.order - b.order);
  const tell = () => { for (const f of [...fns]) { try { f(self); } catch { /* a listener's own trouble */ } } };
  const finish = (g: Group, items: StreamItem[] | null, err?: unknown) => {
    if (cancelled) return;
    if (g.kind === 'plugin') g.order = PLUGIN_ORDER + arrived++;
    if (items) { g.items = settleGroup(items, prefs); g.state = 'done'; } else { g.state = 'failed'; g.error = String((err as Error)?.message ?? err ?? '').replace(/^Error:\s*/, '').slice(0, 160) || 'failed'; }
    pending--; sort(); tell();
  };
  const done = Promise.all(sources.map(async (x, i) => {
    const g = groups.find((y) => y.id === x.id) ?? groups[i];
    if (x.skip) { finish(g, null, x.skip); return; }
    try { finish(g, await withTimeout(x.run(), SOURCE_TIMEOUT + 5000, x.name)); } catch (e) { finish(g, null, e); }
  })).then(() => undefined);
  sort();
  const self: Session = {
    key, target: t, groups, empty,
    get loading() { return !cancelled && pending > 0; }, get cancelled() { return cancelled; }, done,
    subscribe(fn) { fns.add(fn); try { fn(self); } catch { /* none */ } return () => fns.delete(fn); },
    items: () => groups.flatMap((g) => g.items),
    cancel() { cancelled = true; fns.clear(); },
  };
  return self;
}
