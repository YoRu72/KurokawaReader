// A media server (Jellyfin or Emby) beyond browsing: the addresses tried when one is typed, whether it answers now,
// the quality it is asked to send, an item's subtitles, its IMDb identity for tracking, where it was left, the
// played mark, and the player telling the server what plays (its «Continue watching» and history follow ours).
// Loaded by the Videos page and by the player only for a server's video.
import { request } from '../http';
import { getSettings, updateSettings } from '../settings';

export type Server = NonNullable<ReturnType<typeof getSettings>['mediaServers']>[number];
/** What the player needs to report a server item's playback (carried in the player's source and its playlist). */
export type ServerPlay = { url: string; token: string; userId: string; itemId: string; sourceId?: string; session: string; method: 'DirectPlay' | 'Transcode' };

/* ---------- addresses ---------- */
/** One origin from what was typed: a scheme added when missing, no credentials, query or trailing slash; '' when it is not http(s). */
export function normalizeOrigin(value: string): string {
  const v = value.trim(); if (!v) return '';
  try {
    const u = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(v) ? v : `http://${v}`);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    u.username = ''; u.password = ''; u.search = ''; u.hash = ''; u.pathname = u.pathname.replace(/\/+$/, '');
    return u.toString().replace(/\/$/, '');
  } catch { return ''; }
}
/** The addresses to try for what was typed, best first: its own scheme then the other, each also on the server's
 *  usual port (8096) when none was given — «nas.local» finds http://nas.local:8096. */
export function candidateOrigins(value: string): string[] {
  const v = value.trim().replace(/\/+$/, ''); if (!v) return [];
  const explicit = /^[a-z][a-z\d+.-]*:\/\//i.test(v);
  let u: URL; try { u = new URL(explicit ? v : `http://${v}`); } catch { return []; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return [];
  const schemes = explicit ? [u.protocol, u.protocol === 'http:' ? 'https:' : 'http:'] : ['http:', 'https:'];
  const out: string[] = [];
  for (const proto of schemes) {
    const d = new URL(u.toString()); d.protocol = proto; out.push(normalizeOrigin(d.toString()));
    if (u.port === '') { const p = new URL(d.toString()); p.port = '8096'; out.push(normalizeOrigin(p.toString())); }
  }
  return [...new Set(out.filter(Boolean))];
}

/* ---------- requests ---------- */
const DEVICE = (() => { try { let d = localStorage.getItem('kt.deviceId'); if (!d) { d = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('kt.deviceId', d); } return d; } catch { return 'kt'; } })();
export const jfAuth = (device: string, token?: string): string => `MediaBrowser Client="Kurokawa Tools", Device="${device}", DeviceId="${DEVICE}", Version="1"${token ? `, Token="${token}"` : ''}`;
const deviceName = (): string => { try { return (window as unknown as { Capacitor?: { getPlatform?(): string } }).Capacitor?.getPlatform?.() ?? (window.kurokawaTools ? 'desktop' : 'web'); } catch { return 'web'; } };
const headersOf = (token?: string): Record<string, string> => ({ 'x-emby-authorization': jfAuth(deviceName(), token), authorization: jfAuth(deviceName(), token), accept: 'application/json', 'content-type': 'application/json' });
const basic = (s: Server): string => `Basic ${btoa(unescape(encodeURIComponent(`${s.user}:${s.pass ?? ''}`)))}`;

/** Signing in at the first address that answers as a media server; throws the last address's reason when none does. */
export async function connectFirst(typed: string, user: string, pass: string, wrongLogin: string): Promise<{ url: string; token: string; userId: string }> {
  let last: Error = new Error('HTTP 0');
  for (const url of candidateOrigins(typed)) {
    try {
      const r = await request(`${url}/Users/AuthenticateByName`, { method: 'POST', headers: headersOf(), body: JSON.stringify({ Username: user, Pw: pass }), timeoutMs: 8000 });
      // (A wrong password is the answer, not a reason to try the next address.)
      if (r.status === 401) throw Object.assign(new Error(wrongLogin), { final: true });
      if (r.status !== 200) { last = new Error(`HTTP ${r.status}`); continue; }
      const j = JSON.parse(r.body) as { AccessToken?: string; User?: { Id?: string } };
      if (!j.AccessToken || !j.User?.Id) { last = new Error(`HTTP ${r.status}`); continue; }
      return { url, token: j.AccessToken, userId: j.User.Id };
    } catch (e) { if ((e as { final?: boolean }).final) throw e; last = e as Error; }
  }
  throw last;
}

/* ---------- whether it answers ---------- */
export type Health = 'checking' | 'online' | 'offline';
const health = new Map<string, Health>(); const pending = new Map<string, Promise<Health>>();
export const healthOf = (id: string): Health | undefined => health.get(id);
async function answers(s: Server, url: string): Promise<boolean> {
  try {
    // (Plex: its /identity answers without a token.)
    if (s.type === 'plex') return (await request(`${url}/identity`, { headers: { accept: 'application/json' }, timeoutMs: 6000 })).status === 200;
    const r = s.type === 'jellyfin'
      ? await request(`${url}/System/Info/Public`, { headers: { accept: 'application/json' }, timeoutMs: 6000 })
      : await request(`${url}/`, { method: 'PROPFIND', headers: { depth: '0', authorization: basic(s) }, timeoutMs: 6000 });
    return s.type === 'jellyfin' ? r.status === 200 : r.status === 207 || r.status === 200 || r.status === 401;
  } catch { return false; }
}
/** Asked once at a time per server: its saved address, else (a media server) the other addresses of the same host —
 *  one that answers is kept as the server's address from then on (a server moved from http to https, or a port given). */
export function probe(s: Server, then?: (h: Health) => void): Promise<Health> {
  const was = pending.get(s.id); if (was) return was.then((h) => { then?.(h); return h; });
  if (!health.has(s.id)) health.set(s.id, 'checking');
  const p = (async (): Promise<Health> => {
    if (await answers(s, s.url)) return 'online';
    if (s.type !== 'jellyfin') return 'offline';
    for (const alt of candidateOrigins(s.url.replace(/^https?:\/\//, '').replace(/:\d+(?=\/|$)/, ''))) {
      if (alt === s.url) continue;
      if (await answers(s, alt)) { updateSettings({ mediaServers: (getSettings().mediaServers ?? []).map((x) => (x.id === s.id ? { ...x, url: alt } : x)) }); s.url = alt; return 'online'; }
    }
    return 'offline';
  })().then((h) => { health.set(s.id, h); pending.delete(s.id); then?.(h); return h; });
  pending.set(s.id, p); return p;
}

/* ---------- quality ---------- */
export type Quality = 'original' | '4k-40' | '1080p-20' | '1080p-12' | '720p-4' | '480p-2' | '360p-0.7';
export const QUALITIES: ReadonlyArray<{ id: Quality; label: string; maxWidth?: number; maxHeight?: number; kbps?: number }> = [
  { id: 'original', label: '' },
  { id: '4k-40', label: '4K · 40 Mbps', maxWidth: 3840, maxHeight: 2160, kbps: 40_000 },
  { id: '1080p-20', label: '1080p · 20 Mbps', maxWidth: 1920, maxHeight: 1080, kbps: 20_000 },
  { id: '1080p-12', label: '1080p · 12 Mbps', maxWidth: 1920, maxHeight: 1080, kbps: 12_000 },
  { id: '720p-4', label: '720p · 4 Mbps', maxWidth: 1280, maxHeight: 720, kbps: 4_000 },
  { id: '480p-2', label: '480p · 2 Mbps', maxWidth: 854, maxHeight: 480, kbps: 2_000 },
  { id: '360p-0.7', label: '360p · 0.7 Mbps', maxWidth: 640, maxHeight: 360, kbps: 700 },
];
export const qualityPreset = (q?: string) => QUALITIES.find((x) => x.id === q) ?? QUALITIES[0];
/** Whether the file as it is fits the chosen quality (then it is sent untouched, which is always best). */
export function fitsQuality(v: { height?: number; kbps?: number }, q?: string): boolean {
  const p = qualityPreset(q); if (p.id === 'original') return true;
  return (v.height == null || v.height <= (p.maxHeight ?? Infinity)) && (v.kbps == null || v.kbps <= (p.kbps ?? Infinity));
}

/* ---------- an item ---------- */
type Stream = { Type?: string; Index?: number; Codec?: string; Language?: string; DisplayTitle?: string; Title?: string; IsExternal?: boolean; IsTextSubtitleStream?: boolean; DeliveryUrl?: string; IsDefault?: boolean; Height?: number };
type Source = { Id?: string; Bitrate?: number; SupportsDirectPlay?: boolean; MediaStreams?: Stream[] };
export type JfItem = { Id: string; Name: string; Type: string; IsFolder?: boolean; SeriesId?: string; SeriesName?: string; IndexNumber?: number; ParentIndexNumber?: number; ProductionYear?: number; RunTimeTicks?: number;
  ProviderIds?: Record<string, string | undefined>; MediaSources?: Source[]; MediaStreams?: Stream[]; UserData?: { Played?: boolean; PlayedPercentage?: number; PlaybackPositionTicks?: number } };
/** The fields asked with every list (what the rows, the start point, the subtitles and the identity need). */
export const ITEM_FIELDS = 'MediaSources,UserData,ProviderIds,SeriesId';

/** Where it was left, in seconds (none when not started or already played through). */
export function resumeAt(x: Pick<JfItem, 'UserData'>): number | undefined {
  const t = x.UserData?.PlaybackPositionTicks; if (!t || x.UserData?.Played) return undefined;
  const s = t / 10_000_000; return s > 1 ? s : undefined;
}
/** The player's meta for an item: a film's own IMDb id; an episode's show's id (asked of the server by the caller,
 *  as the episode's own id is not what the tracking services key episodes by) with its season and episode. */
export function metaOf(x: JfItem, seriesImdb?: string): { title?: string; imdbId?: string; season?: number; episode?: number } | undefined {
  if (x.Type === 'Episode') {
    if (!seriesImdb || x.IndexNumber == null) return undefined;
    return { title: x.SeriesName, imdbId: seriesImdb, season: x.ParentIndexNumber ?? 1, episode: x.IndexNumber };
  }
  const id = x.ProviderIds?.Imdb ?? x.ProviderIds?.IMDB; if (!id || !/^tt\d+$/.test(id)) return undefined;
  return { title: x.Name, imdbId: id };
}
const seriesCache = new Map<string, Promise<string | undefined>>();
/** A show's IMDb id, asked once per show (a server that did not answer is asked again). */
export function seriesImdb(s: Server, seriesId: string): Promise<string | undefined> {
  const k = `${s.id}|${seriesId}`; let p = seriesCache.get(k);
  if (!p) {
    p = request(`${s.url}/Users/${s.userId}/Items/${encodeURIComponent(seriesId)}?Fields=ProviderIds`, { headers: headersOf(s.token), timeoutMs: 8000 })
      .then((r) => { if (r.status !== 200) { if (r.status !== 404) seriesCache.delete(k); return undefined; } const j = JSON.parse(r.body) as JfItem; const id = j.ProviderIds?.Imdb ?? j.ProviderIds?.IMDB; return id && /^tt\d+$/.test(id) ? id : undefined; })
      .catch(() => { seriesCache.delete(k); return undefined; });
    seriesCache.set(k, p);
  }
  return p;
}

/** How a server item is played: the file untouched when it fits the quality (and the server allows it), else the
 *  server's HLS transcode capped to the quality; its subtitles (the outside files always; the text ones inside the
 *  file too when it is transcoded, as they are lost then); the report the player sends. */
export function playbackOf(s: Server, x: JfItem, quality?: string, canHls = true): { url: string; hls: boolean; subtitles: { url: string; name: string; lang?: string; isDefault?: boolean }[]; report: ServerPlay } {
  const src = x.MediaSources?.[0]; const streams = src?.MediaStreams ?? x.MediaStreams ?? [];
  const video = streams.find((m) => m.Type === 'Video');
  const kbps = src?.Bitrate ? Math.round(src.Bitrate / 1000) : undefined;
  // (Where nothing here plays HLS — a browser's own video element without it —, the file itself is the only way.)
  const direct = !canHls || (src?.SupportsDirectPlay !== false && fitsQuality({ height: video?.Height, kbps }, quality));
  const sourceId = src?.Id ?? x.Id; const tok = s.token ?? ''; const session = `${DEVICE}-${x.Id}-${Date.now().toString(36)}`;
  const subtitles = streams.filter((m) => m.Type === 'Subtitle' && (m.IsExternal || (!direct && m.IsTextSubtitleStream))).map((m) => {
    const ext = /^(ass|ssa)$/i.test(m.Codec ?? '') ? 'ass' : 'vtt';
    const rel = m.DeliveryUrl ?? `/Videos/${encodeURIComponent(x.Id)}/${encodeURIComponent(sourceId)}/Subtitles/${m.Index ?? 0}/Stream.${ext}`;
    const u = new URL(rel.replace(/^\//, ''), `${s.url}/`); if (!u.searchParams.has('api_key') && tok) u.searchParams.set('api_key', tok);
    return { url: u.toString(), name: m.DisplayTitle ?? m.Title ?? m.Language ?? `#${m.Index ?? 0}`, lang: m.Language, isDefault: !!m.IsDefault };
  });
  const report: ServerPlay = { url: s.url, token: tok, userId: s.userId ?? '', itemId: x.Id, sourceId, session, method: direct ? 'DirectPlay' : 'Transcode' };
  if (direct) return { url: `${s.url}/Videos/${x.Id}/stream?static=true&MediaSourceId=${encodeURIComponent(sourceId)}&api_key=${tok}`, hls: false, subtitles, report };
  const p = qualityPreset(quality); const max = (p.kbps ?? kbps ?? 100_000) * 1000;
  const q = new URLSearchParams({ MediaSourceId: sourceId, VideoCodec: 'h264', AudioCodec: 'aac', MaxStreamingBitrate: String(max), VideoBitrate: String(Math.max(1, max - 192_000)), AudioBitrate: '192000',
    MaxWidth: String(p.maxWidth ?? 3840), MaxHeight: String(p.maxHeight ?? 2160), SegmentContainer: 'ts', MinSegments: '1', BreakOnNonKeyFrames: 'true', PlaySessionId: session, api_key: tok });
  // (No StartTimeTicks: the player seeks to where it was left in the HLS itself, so the whole length stays seekable.)
  return { url: `${s.url}/Videos/${x.Id}/master.m3u8?${q}`, hls: true, subtitles, report };
}

/** The played mark set or taken away (the server's own list and «Next up» follow). */
export async function setPlayed(s: Server, itemId: string, played: boolean): Promise<boolean> {
  try { const r = await request(`${s.url}/Users/${s.userId}/PlayedItems/${encodeURIComponent(itemId)}`, { method: played ? 'POST' : 'DELETE', headers: headersOf(s.token), timeoutMs: 8000 }); return r.status >= 200 && r.status < 300; } catch { return false; }
}

/* ---------- the player telling the server ---------- */
/** Short clips are not reported (as the server's own apps do not). */
export const REPORT_MIN_S = 150;
/** The player's hook: «playing» at the first frame, where it is every 15 s and at each pause, «stopped» with the
 *  last position when the player closes — and the played mark when it closes past 90 % (or at the end). Never in
 *  playback's way: every failure is quiet. */
export function attachServerReport(video: HTMLVideoElement, p: ServerPlay, every = 15_000): { close(): void } {
  const H = headersOf(p.token); let started = false; let timer = 0; let closed = false; let ended = false;
  const pos = () => Math.max(0, video.currentTime || 0); const len = () => (isFinite(video.duration) && video.duration > 0 ? video.duration : 0);
  const due = () => len() >= REPORT_MIN_S;
  const body = (extra: Record<string, unknown> = {}) => JSON.stringify({ ItemId: p.itemId, MediaSourceId: p.sourceId, PlaySessionId: p.session, PositionTicks: Math.round(pos() * 10_000_000), CanSeek: true, PlayMethod: p.method, ...extra });
  const post = (path: string, b: string) => request(`${p.url}${path}`, { method: 'POST', headers: H, body: b, timeoutMs: 8000 }).catch(() => undefined);
  const tick = () => { if (!closed && started && due()) void post('/Sessions/Playing/Progress', body({ IsPaused: video.paused })); };
  const onPlaying = () => {
    if (closed || !due()) return;
    if (!started) { started = true; void post('/Sessions/Playing', body()); } else tick();
    if (!timer) timer = window.setInterval(tick, every);
  };
  const onPause = () => { if (started) tick(); };
  const onEnded = () => { ended = true; };
  video.addEventListener('playing', onPlaying); video.addEventListener('pause', onPause); video.addEventListener('ended', onEnded); video.addEventListener('durationchange', onPlaying);
  if (!video.paused && video.readyState > 2) onPlaying();
  return {
    close: () => {
      if (closed) return; closed = true; window.clearInterval(timer);
      video.removeEventListener('playing', onPlaying); video.removeEventListener('pause', onPause); video.removeEventListener('ended', onEnded); video.removeEventListener('durationchange', onPlaying);
      if (!started) return;
      const at = pos(); const d = len(); const done = ended || (d > 0 && at / d >= 0.9);
      void post('/Sessions/Playing/Stopped', body({ PositionTicks: Math.round((done && d ? d : at) * 10_000_000) })).then(() => {
        if (done) void request(`${p.url}/Users/${p.userId}/PlayedItems/${encodeURIComponent(p.itemId)}`, { method: 'POST', headers: H, timeoutMs: 8000 }).catch(() => undefined);
      });
    },
  };
}
