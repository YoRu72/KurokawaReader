// The media servers' libraries read whole and kept (the app's database, one record per server): every film, show and
// episode with the ids the server matched it to (IMDb, TMDB, TVDB), how far it was watched there and how to play it.
// From it a catalogue title's page offers the copy on the user's own server (a film; a show's episodes, the one to
// go on with first) and «Continue watching» shows what was left half-way on a server. Read again on adding a server,
// by hand (Videos → Servers) and, at most twice a day, when a title's page is opened. WebDAV has no ids: never here.
import { db } from '../db';
import { request } from '../http';
import { nativePlatform } from '../native';
import { getSettings } from '../settings';
import * as P from './plex';

type Server = NonNullable<ReturnType<typeof getSettings>['mediaServers']>[number];
export type SrvItem = { id: string; kind: 'movie' | 'series' | 'episode'; title: string; year?: number; imdb?: string; tmdb?: number; tvdb?: number;
  season?: number; episode?: number; /** An episode's show (its id on the server). */ parent?: string; /** Plex: the file's path on the server. */ part?: string;
  /** Where it was left, its length (ms); watched there; when last played (ms). */ pos?: number; dur?: number; played?: boolean; seenAt?: number; thumb?: string };
export type SrvIndex = { srv: string; at: number; items: SrvItem[] };
export type SyncSummary = { movies: number; shows: number; episodes: number; unmatched: number };
/** How often a title's page may start a fresh read by itself. */
export const STALE_MS = 12 * 3600e3;

const key = (id: string) => `srvIndex:${id}`;
const servers = (): Server[] => (getSettings().mediaServers ?? []).filter((s) => s.type === 'jellyfin' || s.type === 'plex');
const mem = new Map<string, SrvIndex>();
export async function indexOf(srv: string): Promise<SrvIndex | null> {
  const m = mem.get(srv); if (m) return m;
  const got = await db.getMeta<SrvIndex>(key(srv)).catch(() => undefined); if (got) mem.set(srv, got); return got ?? null;
}
async function save(x: SrvIndex): Promise<void> { mem.set(x.srv, x); await db.setMeta(key(x.srv), x); }
export async function forgetIndex(srv: string): Promise<void> { mem.delete(srv); await db.deleteMeta(key(srv)).catch(() => undefined); }

export function summarize(items: SrvItem[]): SyncSummary {
  const top = items.filter((x) => x.kind !== 'episode');
  return { movies: top.filter((x) => x.kind === 'movie').length, shows: top.filter((x) => x.kind === 'series').length, episodes: items.filter((x) => x.kind === 'episode').length, unmatched: top.filter((x) => !x.imdb && !x.tmdb && !x.tvdb).length };
}
/** Episodes carry their show's ids (the servers give an episode its own, which match nothing in the catalogue). */
export function withShowIds(items: SrvItem[]): SrvItem[] {
  const shows = new Map(items.filter((x) => x.kind === 'series').map((x) => [x.id, x]));
  return items.map((x) => { const s = x.kind === 'episode' && x.parent ? shows.get(x.parent) : undefined; return s ? { ...x, imdb: s.imdb, tmdb: s.tmdb, tvdb: s.tvdb } : x; });
}

/* ---------- reading a server whole ---------- */
const ms = (v: unknown) => (typeof v === 'number' && v > 0 ? v * 1000 : undefined);
export function plexItem(x: Record<string, any>): SrvItem | null {
  const kind = x.type === 'movie' ? 'movie' : x.type === 'show' ? 'series' : x.type === 'episode' ? 'episode' : null; if (!kind || x.ratingKey == null) return null;
  const ids = P.guidIds(x);
  return { id: String(x.ratingKey), kind, title: String(x.title ?? ''), year: x.year, ...ids, season: kind === 'episode' ? x.parentIndex : undefined, episode: kind === 'episode' ? x.index : undefined,
    parent: kind === 'episode' && x.grandparentRatingKey != null ? String(x.grandparentRatingKey) : undefined, part: kind === 'series' ? undefined : P.partOf(x),
    pos: x.viewOffset ? Number(x.viewOffset) : undefined, dur: x.duration ? Number(x.duration) : undefined, played: Number(x.viewCount ?? 0) > 0, seenAt: ms(x.lastViewedAt), thumb: x.thumb ?? x.grandparentThumb };
}
export function jellyfinItem(x: Record<string, any>): SrvItem | null {
  const kind = x.Type === 'Movie' ? 'movie' : x.Type === 'Series' ? 'series' : x.Type === 'Episode' ? 'episode' : null; if (!kind || !x.Id) return null;
  const pid = (Object.entries(x.ProviderIds ?? {}) as [string, string][]).reduce<Record<string, string>>((o, [k, v]) => ((o[k.toLowerCase()] = v), o), {});
  const tmdb = Number(pid.tmdb); const tvdb = Number(pid.tvdb); const ud = x.UserData ?? {};
  return { id: String(x.Id), kind, title: String(x.Name ?? ''), year: x.ProductionYear, imdb: /^tt\d+$/.test(pid.imdb ?? '') ? pid.imdb : undefined, tmdb: tmdb > 0 ? tmdb : undefined, tvdb: tvdb > 0 ? tvdb : undefined,
    season: kind === 'episode' ? x.ParentIndexNumber : undefined, episode: kind === 'episode' ? x.IndexNumber : undefined, parent: kind === 'episode' && x.SeriesId ? String(x.SeriesId) : undefined,
    pos: ud.PlaybackPositionTicks ? ud.PlaybackPositionTicks / 1e4 : undefined, dur: x.RunTimeTicks ? x.RunTimeTicks / 1e4 : undefined, played: !!ud.Played, seenAt: ud.LastPlayedDate ? Date.parse(ud.LastPlayedDate) || undefined : undefined };
}
const device = () => { try { return localStorage.getItem('kt.deviceId') ?? 'kt'; } catch { return 'kt'; } };
export const jfAuth = (token?: string) => `MediaBrowser Client="Kurokawa Tools", Device="${nativePlatform()}", DeviceId="${device()}", Version="1"${token ? `, Token="${token}"` : ''}`;
const jfHeaders = (s: Server) => ({ 'x-emby-authorization': jfAuth(s.token), authorization: jfAuth(s.token), accept: 'application/json' });

async function readPlex(s: Server, step: (done: number, total: number) => void): Promise<SrvItem[]> {
  const out: SrvItem[] = []; let done = 0;
  for (const sec of await P.plexSections(s)) {
    for (const type of sec.type === 'movie' ? [1] as const : [2, 4] as const) {
      const base = done; const raw = await P.plexAll(s, sec.key, type, (d, tot) => step(base + d, base + tot)); done += raw.length;
      for (const r of raw) { const it = plexItem(r); if (it) out.push(it); }
    }
  }
  return out;
}
async function readJellyfin(s: Server, step: (done: number, total: number) => void): Promise<SrvItem[]> {
  const out: SrvItem[] = []; let start = 0;
  for (;;) {
    const q = new URLSearchParams({ Recursive: 'true', IncludeItemTypes: 'Movie,Series,Episode', Fields: 'ProviderIds,UserData,SeriesId,ParentIndexNumber,IndexNumber,RunTimeTicks,ProductionYear', StartIndex: String(start), Limit: '500', SortBy: 'SortName' });
    const r = await request(`${s.url}/Users/${encodeURIComponent(s.userId ?? '')}/Items?${q}`, { headers: jfHeaders(s), timeoutMs: 30000 });
    if (r.status !== 200) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
    const j = JSON.parse(r.body) as { Items?: Record<string, any>[]; TotalRecordCount?: number }; const got = j.Items ?? [];
    for (const x of got) { const it = jellyfinItem(x); if (it) out.push(it); }
    start += got.length; const total = j.TotalRecordCount ?? start; step(start, total);
    if (!got.length || start >= total) return out;
  }
}
const running = new Map<string, Promise<SyncSummary>>();
/** The server's library read again and kept. One read per server at a time (a second ask joins the first). */
export function syncServer(s: Server, step: (done: number, total: number) => void = () => undefined): Promise<SyncSummary> {
  const was = running.get(s.id); if (was) return was;
  const go = (async () => {
    const items = withShowIds(s.type === 'plex' ? await readPlex(s, step) : await readJellyfin(s, step));
    await save({ srv: s.id, at: Date.now(), items }); return summarize(items);
  })().finally(() => running.delete(s.id));
  running.set(s.id, go); return go;
}
const askedThisRun = new Set<string>();
/** The servers whose copy is older than half a day (or never read), read again in the background — once a run each. */
export async function refreshStale(): Promise<boolean> {
  let any = false;
  for (const s of servers()) {
    if (askedThisRun.has(s.id)) continue; const x = await indexOf(s.id); if (x && Date.now() - x.at < STALE_MS) continue;
    askedThisRun.add(s.id); try { await syncServer(s); any = true; } catch { /* offline: the copy kept */ }
  }
  return any;
}

/* ---------- a catalogue title's copies ---------- */
export type Copy = { srv: Server; item: SrvItem };
/** Same title: the IMDb id, else TMDB's (a film or a show alike). */
export const sameTitle = (x: { imdb?: string; tmdb?: number }, want: { imdb?: string; tmdb?: number }): boolean => (!!want.imdb && x.imdb === want.imdb) || (!!want.tmdb && x.tmdb === want.tmdb);
/** The copies of a film (or a show's episodes) on the user's servers, each server's own read kept. */
export async function copiesOf(want: { imdb?: string; tmdb?: number; kind: 'movie' | 'series' }): Promise<Copy[]> {
  const out: Copy[] = []; const kind = want.kind === 'movie' ? 'movie' : 'episode';
  // (Plex plays a file's own path; an item without one has nothing to play.)
  for (const s of servers()) { const x = await indexOf(s.id); if (x) for (const it of x.items) if (it.kind === kind && (s.type !== 'plex' || it.part) && sameTitle(it, want)) out.push({ srv: s, item: it }); }
  return out;
}
/** A show's episodes on the servers by «season:episode» (the first server's copy of each). */
export function episodesMap(copies: Copy[]): Map<string, Copy> {
  const m = new Map<string, Copy>();
  for (const c of copies) if (c.item.kind === 'episode' && c.item.season != null && c.item.episode != null) { const k = `${c.item.season}:${c.item.episode}`; if (!m.has(k)) m.set(k, c); }
  return m;
}
/** Which episode to go on with: one left half-way (the latest), else the one after the last watched there, else the first. */
export function nextOnServer(copies: Copy[]): Copy | null {
  const eps = copies.filter((c) => c.item.kind === 'episode' && c.item.season != null && c.item.episode != null).sort((a, b) => (a.item.season! - b.item.season!) || (a.item.episode! - b.item.episode!));
  if (!eps.length) return null;
  const half = eps.filter((c) => inProgress(c.item)).sort((a, b) => (b.item.seenAt ?? 0) - (a.item.seenAt ?? 0))[0]; if (half) return half;
  let last = -1; eps.forEach((c, i) => { if (c.item.played) last = i; });
  return eps[last + 1] ?? eps[0];
}
/** Left half-way: past the first minute and before the last twentieth. */
export const inProgress = (x: SrvItem): boolean => !!x.pos && x.pos > 60e3 && !x.played && (!x.dur || x.pos < x.dur * 0.95);

/** What was left half-way on the servers, the latest first (films and episodes with the catalogue's id). */
export async function halfWatched(limit = 12): Promise<Copy[]> {
  const out: Copy[] = [];
  for (const s of servers()) { const x = await indexOf(s.id); if (x) for (const it of x.items) if (it.kind !== 'series' && inProgress(it)) out.push({ srv: s, item: it }); }
  return out.sort((a, b) => (b.item.seenAt ?? 0) - (a.item.seenAt ?? 0)).slice(0, limit);
}
/** The show an episode belongs to (its title and picture). */
export async function showOf(c: Copy): Promise<SrvItem | undefined> { if (!c.item.parent) return undefined; const x = await indexOf(c.srv.id); return x?.items.find((i) => i.id === c.item.parent); }

/* ---------- playing a copy ---------- */
export function streamUrl(c: Copy): string | null {
  if (c.srv.type === 'plex') return c.item.part ? P.plexUrl(c.srv, c.item.part) : null;
  return `${c.srv.url}/Videos/${c.item.id}/stream?static=true&api_key=${c.srv.token}`;
}
export function imageUrl(c: Copy, of: SrvItem = c.item): string | undefined {
  if (c.srv.type === 'plex') return of.thumb ? P.plexUrl(c.srv, `/photo/:/transcode?width=240&height=360&minSize=1&upscale=1&url=${encodeURIComponent(of.thumb)}`) : undefined;
  return `${c.srv.url}/Items/${of.id}/Images/Primary?maxHeight=360&quality=80&api_key=${c.srv.token}`;
}
/** Played in the app's player (or the one chosen), from where it was left on the server; the catalogue's id kept with
 *  it (the watched marks, the tracking services) and the server's (told how far it got: src/media/report.ts). */
export async function playCopy(c: Copy, o: { title: string; imdbId?: string; cover?: string }): Promise<boolean> {
  const url = streamUrl(c); if (!url) return false;
  const it = c.item; const name = it.kind === 'episode' ? `${o.title} · S${String(it.season).padStart(2, '0')}E${String(it.episode).padStart(2, '0')}${it.title ? ` · ${it.title}` : ''}` : o.title;
  const { openPlayer } = await import('../views/player');
  const subtitles = c.srv.type === 'plex' ? await P.plexSubtitles(c.srv, it.id) : [];
  await openPlayer(url, name, { ...(subtitles.length ? { subtitles } : {}), startAt: inProgress(it) ? it.pos! / 1000 : undefined, meta: { title: o.title, imdbId: o.imdbId, season: it.season, episode: it.episode, cover: o.cover, srv: c.srv.id, srvItem: it.id } });
  return true;
}
/** What the player got to, kept in the copy at once (the title's card and «Continue watching» right before the next read). */
export async function noteProgress(srv: string, id: string, o: { pos?: number; dur?: number; played?: boolean }): Promise<void> {
  const x = await indexOf(srv); const it = x?.items.find((i) => i.id === id); if (!x || !it) return;
  Object.assign(it, o.played ? { played: true, pos: undefined } : { pos: o.pos }, o.dur ? { dur: o.dur } : {}, { seenAt: Date.now() }); await save(x).catch(() => undefined);
}
