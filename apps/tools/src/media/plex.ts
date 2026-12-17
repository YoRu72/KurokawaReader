// Plex: signed in with plex.tv's PIN (the browser opens Plex's own page; the app asks plex.tv every second and a half
// until the PIN is linked to the account, then lists the account's servers), and a server's libraries browsed,
// played straight from it, told how far a video got (its timeline) and marked watched (scrobble). No key of the
// app's own: the token is the user's, given by their sign-in. Loaded only from the Videos tab, the title page's
// «On my server» card and the player of a server's video.
import { request } from '../http';
import { nativePlatform } from '../native';

export const PLEX_TV = 'https://plex.tv';
export type PlexServer = { url: string; token?: string };
/** A server the account can reach: its address chosen (a direct one before a relay, a local one first). */
export type PlexCandidate = { id: string; name: string; owned: boolean; available: boolean; url: string; token: string };
type Node = Record<string, any>;

/** This install's Plex client id, kept: plex.tv lists the app once under it (sign-ins are the app's, not a profile's). */
export function clientId(): string {
  const k = 'kt.plex.client';
  try { let v = localStorage.getItem(k); if (!v) { v = (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)); localStorage.setItem(k, v); } return v; } catch { return 'kurokawa-tools'; }
}
export const plexHeaders = (token?: string): Record<string, string> => ({
  accept: 'application/json', 'X-Plex-Product': 'Kurokawa Tools', 'X-Plex-Version': '1', 'X-Plex-Platform': nativePlatform(), 'X-Plex-Device-Name': 'Kurokawa Tools',
  'X-Plex-Client-Identifier': clientId(), ...(token ? { 'X-Plex-Token': token } : {}),
});
async function getJson(url: string, init: { method?: string; headers?: Record<string, string> } = {}): Promise<Node> {
  const r = await request(url, { method: init.method ?? 'GET', headers: init.headers, timeoutMs: 20000 });
  if (r.status === 401) throw Object.assign(new Error('401'), { status: 401 });
  if (r.status < 200 || r.status >= 300) throw new Error(`HTTP ${r.status}`);
  try { return JSON.parse(r.body || '{}') as Node; } catch { return {}; }
}
const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((res, rej) => { if (signal?.aborted) { rej(new DOMException('cancelled', 'AbortError')); return; } const tm = setTimeout(res, ms); signal?.addEventListener('abort', () => { clearTimeout(tm); rej(new DOMException('cancelled', 'AbortError')); }, { once: true }); });

/** The PIN made and its page to open (the user links it there, signed in to Plex). */
export async function plexPin(): Promise<{ id: number; code: string; authUrl: string; expires: number }> {
  const pin = await getJson(`${PLEX_TV}/api/v2/pins?strong=true`, { method: 'POST', headers: plexHeaders() });
  const q = new URLSearchParams({ clientID: clientId(), code: String(pin.code), 'context[device][product]': 'Kurokawa Tools' });
  return { id: Number(pin.id), code: String(pin.code), authUrl: `https://app.plex.tv/auth#?${q}`, expires: pin.expiresAt ? Date.parse(String(pin.expiresAt)) : Date.now() + 5 * 60e3 };
}
/** Asked again and again until the PIN is linked (its token) or it runs out. */
export async function plexWaitToken(pin: { id: number; expires: number }, signal?: AbortSignal, every = 1500): Promise<string> {
  while (Date.now() < pin.expires) {
    await sleep(every, signal);
    const r = await getJson(`${PLEX_TV}/api/v2/pins/${pin.id}`, { headers: plexHeaders() });
    // (Cancelled while that request was out: stop here, its token unused.)
    signal?.throwIfAborted();
    if (r.authToken) return String(r.authToken);
  }
  throw new Error('expired');
}
/** The account's servers, each with the address the app will use. */
export async function plexServers(token: string): Promise<PlexCandidate[]> {
  const list = await getJson(`${PLEX_TV}/api/v2/resources?includeHttps=1&includeRelay=1`, { headers: plexHeaders(token) });
  return (Array.isArray(list) ? list : []).filter((r: Node) => String(r.provides ?? '').split(',').includes('server') && r.accessToken).flatMap((r: Node) => {
    const cs = [...(r.connections ?? [])].sort((a: Node, b: Node) => Number(!!a.relay) - Number(!!b.relay) || Number(!a.local) - Number(!b.local));
    const c = cs.find((x: Node) => x.uri) ?? cs.find((x: Node) => x.address && x.port);
    const url = c?.uri ? String(c.uri) : c?.address ? `${c.protocol ?? 'http'}://${c.address}:${c.port}` : '';
    return url ? [{ id: String(r.clientIdentifier ?? `${r.name}:${url}`), name: String(r.name ?? 'Plex'), owned: r.owned !== false, available: r.presence !== false, url: url.replace(/\/+$/, ''), token: String(r.accessToken) }] : [];
  });
}

/* ---------- a server ---------- */
const api = (s: PlexServer, path: string, extra: Record<string, string> = {}) => getJson(`${s.url}${path}`, { headers: { ...plexHeaders(s.token), ...extra } });
/** An address on the server with the token in it (pictures, the video itself: what a player cannot add a header to). */
export const plexUrl = (s: PlexServer, path: string): string => `${s.url}${path}${path.includes('?') ? '&' : '?'}X-Plex-Token=${encodeURIComponent(s.token ?? '')}`;
/** The video's file as the server serves it (its first version's first part). */
export const partOf = (raw: Node): string | undefined => { const p = raw.Media?.[0]?.Part?.[0]?.key; return p ? String(p) : undefined; };

/** The subtitle files the server keeps beside a video (its external streams; the file's own tracks the player reads
 *  itself), loaded in the player. Asked at play time: the library's pages do not carry them. Never in the way: none. */
export async function plexSubtitles(s: PlexServer, ratingKey: string): Promise<{ url: string; name: string; lang?: string }[]> {
  try {
    const r = await api(s, `/library/metadata/${encodeURIComponent(ratingKey)}?includeExternalMedia=1`);
    const streams: Node[] = r.MediaContainer?.Metadata?.[0]?.Media?.[0]?.Part?.[0]?.Stream ?? [];
    return streams.filter((x) => (Number(x.streamType) === 3 || x.type === 'subtitle') && x.key)
      .map((x) => ({ url: plexUrl(s, String(x.key)), name: String(x.title ?? x.displayTitle ?? x.language ?? x.languageCode ?? 'Plex'), lang: x.languageCode ? String(x.languageCode) : undefined }));
  } catch { return []; }
}

/** Checked on adding: the server answers with this token. */
export async function plexCheck(s: PlexServer): Promise<string> { const r = await api(s, '/'); return String(r.MediaContainer?.friendlyName ?? ''); }

export type PlexEntry = { id: string; name: string; folder: boolean; video: boolean; size?: number; image?: string; url?: string; sub?: string; seen?: boolean; progress?: number; startAt?: number; meta?: { title: string; season?: number; episode?: number } };
const dur = (ms: number) => { const s = Math.round(ms / 1000); const hh = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return hh ? `${hh}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`; };
/** One level of the server, as Videos → Servers lists it: its film and show libraries; a library's titles; a show's
 *  seasons; a season's episodes. `at`: «s:<section>» or «m:<ratingKey>». */
export async function plexBrowse(s: PlexServer, at?: string): Promise<PlexEntry[]> {
  if (!at) {
    const r = await api(s, '/library/sections');
    return (r.MediaContainer?.Directory ?? []).filter((d: Node) => d.type === 'movie' || d.type === 'show').map((d: Node) => ({ id: `s:${d.key}`, name: String(d.title ?? ''), folder: true, video: false }));
  }
  const path = at.startsWith('s:') ? `/library/sections/${encodeURIComponent(at.slice(2))}/all` : `/library/metadata/${encodeURIComponent(at.slice(2))}/children`;
  const r = await api(s, path);
  return (r.MediaContainer?.Metadata ?? []).map((x: Node): PlexEntry => {
    const video = x.type === 'movie' || x.type === 'episode' || x.type === 'clip'; const part = video ? partOf(x) : undefined;
    const sub = [x.type === 'episode' && x.index != null ? `${x.parentIndex != null ? `S${x.parentIndex}` : ''}E${x.index}` : '', x.year ? String(x.year) : '', x.duration ? dur(Number(x.duration)) : '', x.type === 'show' && x.leafCount ? `${x.leafCount}` : ''].filter(Boolean).join(' · ');
    const thumb = x.thumb ?? x.parentThumb ?? x.grandparentThumb;
    return { id: video ? String(x.ratingKey) : `m:${x.ratingKey}`, name: String(x.title ?? ''), folder: !video, video: !!part, sub, seen: Number(x.viewCount ?? 0) > 0,
      progress: x.viewOffset && x.duration ? Number(x.viewOffset) / Number(x.duration) : undefined, startAt: x.viewOffset ? Number(x.viewOffset) / 1000 : undefined,
      image: thumb ? plexUrl(s, `/photo/:/transcode?width=240&height=360&minSize=1&upscale=1&url=${encodeURIComponent(String(thumb))}`) : undefined,
      url: part ? plexUrl(s, part) : undefined, size: Number(x.Media?.[0]?.Part?.[0]?.size) || undefined,
      meta: { title: x.type === 'episode' ? `${x.grandparentTitle ?? ''} · ${x.title ?? ''}` : String(x.title ?? ''), season: x.type === 'episode' ? x.parentIndex : undefined, episode: x.type === 'episode' ? x.index : undefined } };
  });
}

/* ---------- the library read whole, for matching it to the catalogue's titles (src/media/index.ts) ---------- */
export type Ids = { imdb?: string; tmdb?: number; tvdb?: number };
/** A title's ids from its Plex guids («imdb://tt…», «tmdb://…», «tvdb://…»). */
export function guidIds(raw: Node): Ids {
  const ids = (raw.Guid ?? []).map((g: Node) => String(g.id ?? ''));
  const pick = (s: string) => ids.find((x: string) => x.startsWith(`${s}://`))?.slice(s.length + 3);
  const tmdb = Number(pick('tmdb')); const tvdb = Number(pick('tvdb')); const imdb = pick('imdb');
  return { imdb: imdb && /^tt\d+$/.test(imdb) ? imdb : undefined, tmdb: tmdb > 0 ? tmdb : undefined, tvdb: tvdb > 0 ? tvdb : undefined };
}
/** Every page of a section's titles of one Plex type (1 films, 2 shows, 4 episodes), 200 at a time. */
export async function plexAll(s: PlexServer, section: string, type: 1 | 2 | 4, onPage?: (done: number, total: number) => void): Promise<Node[]> {
  const out: Node[] = []; let start = 0;
  for (;;) {
    const r = await api(s, `/library/sections/${encodeURIComponent(section)}/all?includeGuids=1&type=${type}`, { 'X-Plex-Container-Start': String(start), 'X-Plex-Container-Size': '200' });
    const c = r.MediaContainer ?? {}; const got: Node[] = c.Metadata ?? []; out.push(...got);
    const total = Number(c.totalSize ?? c.size ?? got.length); start += got.length; onPage?.(start, total);
    if (!got.length || start >= total) return out;
  }
}
export async function plexSections(s: PlexServer): Promise<{ key: string; type: 'movie' | 'show'; title: string }[]> {
  const r = await api(s, '/library/sections');
  return (r.MediaContainer?.Directory ?? []).filter((d: Node) => d.type === 'movie' || d.type === 'show').map((d: Node) => ({ key: String(d.key), type: d.type, title: String(d.title ?? '') }));
}

/* ---------- told while it plays ---------- */
/** Where the video is (ms) and whether it plays, pauses or has stopped: Plex's «On deck» and its resume follow. */
export async function plexTimeline(s: PlexServer, ratingKey: string, state: 'playing' | 'paused' | 'stopped', timeMs: number, durationMs?: number): Promise<void> {
  const q = new URLSearchParams({ ratingKey, key: `/library/metadata/${ratingKey}`, state, time: String(Math.max(0, Math.round(timeMs))), ...(durationMs ? { duration: String(Math.round(durationMs)) } : {}) });
  await api(s, `/:/timeline?${q}`);
}
/** Marked watched (or not) on the server. */
export async function plexScrobble(s: PlexServer, ratingKey: string, watched = true): Promise<void> {
  await api(s, `/:/${watched ? 'scrobble' : 'unscrobble'}?key=${encodeURIComponent(ratingKey)}&identifier=com.plexapp.plugins.library`);
}
