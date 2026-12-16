// Stremio's library, read and written, pure (no storage, no network): the shape of a library item, its watched
// episodes (the bitfield Stremio keeps against the catalogue's episode list), what of it the app takes (watched films
// and episodes, a resume position, a title saved in the library) and the item written back when a mark changes here.
import type { TvEpisode } from '../tv/cinemeta';
import type { Watch } from './types';

export interface ItemState {
  lastWatched?: string | null; timeWatched?: number; timeOffset?: number; overallTimeWatched?: number; timesWatched?: number; flaggedWatched?: number;
  duration?: number; video_id?: string | null; watched?: string | null; lastVidReleased?: string | null; noNotif?: boolean; season?: number; episode?: number;
}
export interface LibraryItem {
  _id: string; type: string; name: string; poster?: string | null; posterShape?: string; background?: string; state?: ItemState;
  behaviorHints?: Record<string, unknown>; removed: boolean; temp: boolean; _ctime?: string; _mtime: string | number;
}
type Video = Pick<TvEpisode, 'id' | 'season' | 'episode' | 'released'>;

export const IMDB_ID = /^tt\d{5,10}$/;
/** An item kept in the library proper (not one only watched, not one taken out). */
export const inLibrary = (i: LibraryItem): boolean => !i.removed && !i.temp;
/** An item Stremio still knows (taken out of the library on purpose: not read). */
export const alive = (i: LibraryItem): boolean => !(i.removed && !i.temp);
export const isSeriesType = (t: string): boolean => t === 'series' || t === 'tv' || t === 'channel';
export function mtimeMs(i: Pick<LibraryItem, '_mtime'> | null | undefined): number {
  const m = i?._mtime as unknown; if (typeof m === 'number' && Number.isFinite(m)) return m;
  const p = Date.parse(String(m ?? '')); return Number.isFinite(p) ? p : 0;
}
const ms = (s: unknown): number => { const n = typeof s === 'string' ? Date.parse(s) : NaN; return Number.isFinite(n) ? n : 0; };
/** When the item was last watched (else last changed). */
export const watchedAt = (i: LibraryItem): number => ms(i.state?.lastWatched) || mtimeMs(i);

/** A film marked watched there. */
export const movieWatched = (i: LibraryItem | null | undefined): boolean => !!i && ((i.state?.flaggedWatched ?? 0) > 0 || (i.state?.timesWatched ?? 0) > 0);

/** «tt…:season:episode» read (the last two parts); null when it is not an episode. */
export function episodeOf(videoId: string | null | undefined): { season: number; episode: number } | null {
  if (!videoId) return null; const p = videoId.split(':'); if (p.length < 3) return null;
  const season = Number(p[p.length - 2]); const episode = Number(p[p.length - 1]);
  return Number.isInteger(season) && Number.isInteger(episode) && season >= 0 && episode >= 0 ? { season, episode } : null;
}

/* ---------- the watched bitfield ---------- */
const ord = (v: number | null | undefined): number => (typeof v === 'number' && Number.isFinite(v) ? v : -Infinity);
const rel = (v: Video): number => { const t = v.released ? Date.parse(v.released) : NaN; return Number.isNaN(t) ? -Infinity : t; };
const cmp = (a: number, b: number): number => (a === b ? 0 : a < b ? -1 : 1);
// (Stremio numbers the bits by the episodes sorted by season, episode, then release date: the same order here, or a
// mark lands on the wrong episode in the other app.)
const order = (vs: Video[]): Video[] => [...vs].sort((a, b) => cmp(ord(a.season), ord(b.season)) || cmp(ord(a.episode), ord(b.episode)) || cmp(rel(a), rel(b)));
async function pipe(bytes: Uint8Array, s: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(s)).arrayBuffer());
}
/** The episodes («season:episode») a watched field marks, read against the catalogue's episode list. The field is
 *  «<anchor video id>:<anchor length>:<base64 of the zlib-packed bits>»; episodes added since it was written are
 *  placed by the anchor. */
export async function decodeWatched(field: string | null | undefined, videos: Video[] | undefined): Promise<Set<string>> {
  const keys = new Set<string>(); if (!field || !videos?.length) return keys;
  const parts = field.split(':'); if (parts.length < 3) return keys;
  const len = Number.parseInt(parts[parts.length - 2], 10); const anchor = parts.slice(0, -2).join(':');
  if (!Number.isFinite(len) || len <= 0) return keys;
  let bytes: Uint8Array;
  try { const bin = atob(parts[parts.length - 1]); const raw = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) raw[i] = bin.charCodeAt(i); bytes = await pipe(raw, new DecompressionStream('deflate')); }
  catch { return keys; }
  const bit = (i: number): boolean => i >= 0 && i < bytes.length * 8 && (bytes[i >> 3] & (1 << (i & 7))) !== 0;
  const sorted = order(videos); const offset = len - sorted.findIndex((v) => v.id === anchor) - 1;
  sorted.forEach((v, i) => { if (v.season != null && v.episode != null && bit(i + offset)) keys.add(`${v.season}:${v.episode}`); });
  return keys;
}
/** The watched field for these episodes («season:episode»); null without an episode list. */
export async function encodeWatched(keys: Set<string>, videos: Video[] | undefined): Promise<string | null> {
  if (!videos?.length) return null;
  const sorted = order(videos); const bytes = new Uint8Array(Math.ceil(sorted.length / 8)); let last = -1;
  sorted.forEach((v, i) => { if (v.season != null && v.episode != null && keys.has(`${v.season}:${v.episode}`)) { bytes[i >> 3] |= 1 << (i & 7); last = i; } });
  let b64: string;
  try { const out = await pipe(bytes, new CompressionStream('deflate')); let bin = ''; for (let i = 0; i < out.length; i++) bin += String.fromCharCode(out[i]); b64 = btoa(bin); }
  catch { return null; }
  const at = Math.max(0, last); const id = sorted[at]?.id; return id ? `${id}:${at + 1}:${b64}` : null;
}

/* ---------- what the app takes ---------- */
/** A film's watched mark (the app's key «tt…»), or null. */
export const movieWatch = (i: LibraryItem): Watch | null => (IMDB_ID.test(i._id) && !isSeriesType(i.type) && alive(i) && movieWatched(i) ? { key: i._id, at: watchedAt(i) } : null);
/** A series' watched episodes as the app's keys («tt…:s:e»), read against its episode list. */
export async function episodeWatches(i: LibraryItem, videos: Video[] | undefined): Promise<Watch[]> {
  if (!IMDB_ID.test(i._id) || !isSeriesType(i.type) || !alive(i) || !i.state?.watched) return [];
  const at = watchedAt(i); return [...(await decodeWatched(i.state.watched, videos))].map((k) => ({ key: `${i._id}:${k}`, at }));
}
/** Where a film or an episode was left (seconds), when it is part watched (under 90 %). */
export interface Resume { imdbId: string; season?: number; episode?: number; pos: number; duration: number; at: number; name: string; poster?: string }
export const FINISHED = 0.9;
export function resumeOf(i: LibraryItem): Resume | null {
  const s = i.state; if (!IMDB_ID.test(i._id) || !alive(i) || !s) return null;
  const off = s.timeOffset ?? 0; const dur = s.duration ?? 0; if (!(off > 0) || !(dur > 0) || off / dur >= FINISHED) return null;
  const series = isSeriesType(i.type); const ep = series ? (s.season !== undefined && s.episode !== undefined ? { season: s.season, episode: s.episode } : episodeOf(s.video_id)) : null;
  if (series && !ep) return null;
  return { imdbId: i._id, ...(ep ? { season: ep.season, episode: ep.episode } : {}), pos: off / 1000, duration: dur / 1000, at: watchedAt(i), name: i.name, ...(i.poster ? { poster: i.poster } : {}) };
}

/* ---------- written back ---------- */
const num = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
/** The item as it goes back after a mark changed here: the one Stremio has, its state patched; a title it does not
 *  have yet goes in as watched only (not added to the library). */
export function writeItem(base: LibraryItem | null, o: { id: string; type: 'movie' | 'series'; name: string; poster?: string }, patch: Partial<ItemState>, now = Date.now()): LibraryItem {
  const s = (base?.state ?? {}) as ItemState; const at = new Date(now).toISOString();
  const state: ItemState = {
    lastWatched: at, timeWatched: num(s.timeWatched), timeOffset: num(s.timeOffset), overallTimeWatched: num(s.overallTimeWatched), timesWatched: num(s.timesWatched),
    flaggedWatched: num(s.flaggedWatched), duration: num(s.duration), video_id: typeof s.video_id === 'string' ? s.video_id : null,
    watched: typeof s.watched === 'string' && s.watched ? s.watched : null, lastVidReleased: typeof s.lastVidReleased === 'string' ? s.lastVidReleased : null, noNotif: s.noNotif === true, ...patch,
  };
  const hints = base?.behaviorHints ?? {};
  return {
    _id: o.id, type: base?.type ?? o.type, name: (base?.name?.trim() || o.name).trim(), poster: base?.poster ?? o.poster ?? null,
    posterShape: base?.posterShape === 'square' || base?.posterShape === 'landscape' ? base.posterShape : 'poster', ...(base?.background ? { background: base.background } : {}),
    state, behaviorHints: { defaultVideoId: hints.defaultVideoId ?? null, featuredVideoId: hints.featuredVideoId ?? null, hasScheduledVideos: hints.hasScheduledVideos ?? false },
    removed: base ? base.removed === true : true, temp: base ? base.temp === true : true, _ctime: base?._ctime ?? at, _mtime: at,
  };
}
/** A film's mark patched. */
export const moviePatch = (watched: boolean, prev?: ItemState): Partial<ItemState> => ({ flaggedWatched: watched ? 1 : 0, timesWatched: watched ? Math.max(1, num(prev?.timesWatched)) : 0 });

/* ---------- writes that could not go ---------- */
/** A write waiting: the item, and the change time of the item it was made from (0: Stremio had none). */
export interface Waiting { item: LibraryItem; base: number }
/** One more write waiting (by title): kept unless an even newer one waits already. */
export function enqueueWrite(q: Record<string, Waiting>, item: LibraryItem, base: number): Record<string, Waiting> {
  const had = q[item._id]; return had && mtimeMs(had.item) > mtimeMs(item) ? q : { ...q, [item._id]: { item, base } };
}
/** A waiting write is dropped when Stremio changed the title after it was made, to something as new or newer (to the
 *  second: it keeps seconds) — never for the change it was made from. */
export const staleWrite = (w: Waiting, remote: LibraryItem | null): boolean => !!remote && mtimeMs(remote) > w.base && Math.floor(mtimeMs(remote) / 1000) >= Math.floor(mtimeMs(w.item) / 1000);

/* ---------- add-ons ---------- */
export interface AccountAddon { url: string; name: string; host: string; logo?: string; official: boolean }
/** The account's add-ons the app can install: https manifests only (the built-in ones and local ones left out). */
export function accountAddons(result: unknown): AccountAddon[] {
  const list = (result as { addons?: unknown })?.addons; if (!Array.isArray(list)) return [];
  const out: AccountAddon[] = []; const seen = new Set<string>();
  for (const a of list as { transportUrl?: unknown; manifest?: { name?: unknown; logo?: unknown }; flags?: { official?: unknown; protected?: unknown } }[]) {
    const url = typeof a?.transportUrl === 'string' ? a.transportUrl.trim() : ''; let u: URL; try { u = new URL(url); } catch { continue; }
    if (u.protocol !== 'https:' || seen.has(url)) continue; seen.add(url);
    const name = typeof a.manifest?.name === 'string' && a.manifest.name.trim() ? a.manifest.name.trim().slice(0, 80) : u.host;
    out.push({ url, name, host: u.host, ...(typeof a.manifest?.logo === 'string' && /^https:/.test(a.manifest.logo) ? { logo: a.manifest.logo } : {}), official: a.flags?.official === true || a.flags?.protected === true });
  }
  return out;
}
