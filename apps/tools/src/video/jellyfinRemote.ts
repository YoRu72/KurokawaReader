// This device as a Jellyfin cast target («Play on» in Jellyfin's website or app): with the switch on (Videos →
// Servers), each signed-in media server is told what this device can do (Sessions/Capabilities/Full) and a socket is
// kept open to it (/socket, a keep-alive every 30 s, opened again after a drop: 5 s, then longer, up to a minute). What
// the server sends: Play (a film or episodes, from a place) opens them in the app's player — the server told what plays,
// as browsing does —; Playstate (pause, play, seek, stop, next, previous) and GeneralCommand (volume, mute, a message)
// drive the player that is open, the same way the phone remote does (remote/commands.ts). The rules are pure and run
// in node (tests/rexlibrary.cjs); the socket and the player are below them.
import type { Server, JfItem } from './mediaServer';

export const JF_REMOTE_KEY = 'kt.jf.remote';
/** What this device says it does (only commands it carries out). */
export const CAPABILITIES = { PlayableMediaTypes: ['Video', 'Audio'], SupportedCommands: ['Play', 'PlayState', 'PlayNext', 'SetVolume', 'Mute', 'Unmute', 'ToggleMute', 'SetAudioStreamIndex', 'SetSubtitleStreamIndex', 'DisplayMessage'], SupportsMediaControl: true, SupportsPersistentIdentifier: true };

export type JfAction =
  | { kind: 'play'; ids: string[]; startSec?: number; mode: string; at: number }
  | { kind: 'command'; command: Record<string, unknown> }
  | { kind: 'audio'; index: number }
  | { kind: 'sub'; index: number }
  | { kind: 'message'; text: string }
  | { kind: 'keepAlive' }
  | null;

const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const field = (o: Record<string, unknown> | undefined, k: string): unknown => o?.[k] ?? o?.[k[0].toLowerCase() + k.slice(1)];

/** A message from the server's socket → what to do with it (null: nothing). `muted`: the player's state now, for
 *  ToggleMute. */
export function jfAction(raw: string, muted = false): JfAction {
  let msg: Record<string, unknown>; try { msg = JSON.parse(raw) as Record<string, unknown>; } catch { return null; }
  const type = str(msg.MessageType); const data = (msg.Data && typeof msg.Data === 'object' ? msg.Data : undefined) as Record<string, unknown> | undefined;
  switch (type) {
    case 'ForceKeepAlive': return { kind: 'keepAlive' };
    case 'Play': {
      const raw = field(data, 'ItemIds'); const ids = (Array.isArray(raw) ? raw.map(str) : raw ? [str(raw)] : []).filter((x) => /^[\w-]{1,64}$/.test(x));
      if (!ids.length) return null;
      const ticks = Number(field(data, 'StartPositionTicks')); const at = Math.max(0, Math.min(ids.length - 1, Number(field(data, 'StartIndex')) || 0));
      return { kind: 'play', ids, startSec: Number.isFinite(ticks) && ticks > 0 ? ticks / 1e7 : undefined, mode: str(field(data, 'PlayCommand')) || 'PlayNow', at };
    }
    case 'Playstate': {
      const c = str(field(data, 'Command')); const ticks = Number(field(data, 'SeekPositionTicks'));
      const map: Record<string, Record<string, unknown>> = { Stop: { action: 'stop' }, Pause: { action: 'pause' }, Unpause: { action: 'play' }, Play: { action: 'play' }, Resume: { action: 'play' }, PlayPause: { action: 'togglePlayback' },
        NextTrack: { action: 'nextEpisode' }, Next: { action: 'nextEpisode' }, PreviousTrack: { action: 'prevEpisode' }, Previous: { action: 'prevEpisode' } };
      if (c === 'Seek' || c === 'SeekTo') return Number.isFinite(ticks) && ticks >= 0 ? { kind: 'command', command: { action: 'seek', positionSec: ticks / 1e7 } } : null;
      return map[c] ? { kind: 'command', command: map[c] } : null;
    }
    case 'GeneralCommand': {
      const name = str(field(data, 'Name')); const args = (field(data, 'Arguments') ?? {}) as Record<string, unknown>;
      if (name === 'SetVolume') { const v = Number(field(args, 'Volume')); return Number.isFinite(v) ? { kind: 'command', command: { action: 'setVolume', volume: Math.max(0, Math.min(100, v)) / 100 } } : null; }
      if (name === 'Mute' || name === 'Unmute') return { kind: 'command', command: { action: 'setMuted', muted: name === 'Mute' } };
      if (name === 'ToggleMute') return { kind: 'command', command: { action: 'setMuted', muted: !muted } };
      if (name === 'SetAudioStreamIndex' || name === 'SetSubtitleStreamIndex') { const i = Number(field(args, 'Index')); return Number.isInteger(i) && i >= -1 ? { kind: name === 'SetAudioStreamIndex' ? 'audio' : 'sub', index: i } : null; }
      if (name === 'DisplayMessage') { const text = [str(field(args, 'Header')), str(field(args, 'Text'))].filter(Boolean).join(' — ').slice(0, 300); return text ? { kind: 'message', text } : null; }
      return null;
    }
    default: return null;
  }
}

type JfStream = { Type?: string; Index?: number; Language?: string; DisplayTitle?: string; Title?: string };
/** The server's stream index → this player's track: an audio stream's place among the item's audio streams (the
 *  player's audio tracks are in the file's order); a subtitle's language and titles (the track like it is chosen —
 *  inside the file or delivered beside it); -1 a subtitle: off. undefined: no such stream. */
export function trackFor(streams: JfStream[], kind: 'audio' | 'sub', index: number): number | { lang?: string; titles: string[] } | null | undefined {
  if (kind === 'sub' && index === -1) return null;
  const m = streams.find((x) => x.Index === index); if (!m || m.Type !== (kind === 'audio' ? 'Audio' : 'Subtitle')) return undefined;
  if (kind === 'audio') return streams.filter((x) => x.Type === 'Audio').indexOf(m);
  return { ...(m.Language ? { lang: m.Language } : {}), titles: [m.DisplayTitle, m.Title].filter((x): x is string => !!x) };
}

/** The socket's address for a server (its token and this device's id in the query: a page cannot set the headers). */
export function socketUrl(server: string, token: string, deviceId: string): string {
  const u = server.trim().replace(/\/+$/, '');
  return `${u.replace(/^http/i, 'ws')}/socket?api_key=${encodeURIComponent(token)}&deviceId=${encodeURIComponent(deviceId)}`;
}
/** The wait before the socket is opened again after its n-th drop in a row. */
export const retryMs = (n: number): number => Math.min(60_000, 5_000 * 2 ** Math.max(0, n - 1));

/* ---------- the live part ---------- */
export const jfRemoteOn = (): boolean => { try { return localStorage.getItem(JF_REMOTE_KEY) === '1'; } catch { return false; } };
type Link = { ws: WebSocket | null; timer: number; ping: number; drops: number; stopped: boolean };
const links = new Map<string, Link>();
/** The streams of the items sent last, by name (the player knows its item by its title). */
const streamsOf = new Map<string, JfStream[]>();
const deviceId = (): string => { try { return localStorage.getItem('kt.deviceId') ?? 'kt'; } catch { return 'kt'; } };
let statusCb: ((id: string, on: boolean) => void) | null = null;
export const onJfStatus = (f: ((id: string, on: boolean) => void) | null): void => { statusCb = f; };
export const jfConnected = (id: string): boolean => links.get(id)?.ws?.readyState === 1;

async function servers(): Promise<Server[]> { const { getSettings } = await import('../settings'); return (getSettings().mediaServers ?? []).filter((s) => s.type === 'jellyfin' && s.token && s.userId); }

/** The switch turned on (or the app started with it on): every signed-in media server listened to. */
export async function startJfRemote(): Promise<void> {
  if (!jfRemoteOn() || typeof WebSocket !== 'function') return;
  for (const s of await servers()) if (!links.has(s.id)) connect(s);
}
export function stopJfRemote(): void {
  for (const [id, l] of links) { l.stopped = true; clearTimeout(l.timer); clearInterval(l.ping); try { l.ws?.close(1000); } catch { /* gone */ } statusCb?.(id, false); }
  links.clear();
}
export function setJfRemote(on: boolean): void { try { localStorage.setItem(JF_REMOTE_KEY, on ? '1' : '0'); } catch { /* full */ } if (on) void startJfRemote(); else stopJfRemote(); }

function connect(s: Server): void {
  const l: Link = links.get(s.id) ?? { ws: null, timer: 0, ping: 0, drops: 0, stopped: false }; links.set(s.id, l);
  void (async () => {
    const [{ request }, { jfAuth }, { nativePlatform }] = await Promise.all([import('../http'), import('./mediaServer'), import('../native')]);
    const auth = jfAuth(nativePlatform(), s.token);
    await request(`${s.url}/Sessions/Capabilities/Full`, { method: 'POST', headers: { 'x-emby-authorization': auth, authorization: auth, 'content-type': 'application/json' }, body: JSON.stringify(CAPABILITIES), timeoutMs: 15000 }).catch(() => undefined);
    if (l.stopped) return;
    let ws: WebSocket; try { ws = new WebSocket(socketUrl(s.url, s.token!, deviceId())); } catch { retry(s, l); return; }
    l.ws = ws;
    ws.onopen = () => { l.drops = 0; statusCb?.(s.id, true); clearInterval(l.ping); l.ping = window.setInterval(() => { try { ws.send('{"MessageType":"KeepAlive"}'); } catch { /* closing */ } }, 30_000); };
    ws.onmessage = (e) => void onMessage(s, ws, String(e.data));
    ws.onclose = () => { clearInterval(l.ping); if (l.ws === ws) l.ws = null; statusCb?.(s.id, false); if (!l.stopped) retry(s, l); };
  })();
}
function retry(s: Server, l: Link): void { l.drops++; clearTimeout(l.timer); l.timer = window.setTimeout(() => { if (!l.stopped && jfRemoteOn()) connect(s); }, retryMs(l.drops)); }

async function onMessage(s: Server, ws: WebSocket, raw: string): Promise<void> {
  const host = await import('../remote/host'); const h = host.playerHandle();
  const a = jfAction(raw, h?.muted ?? false); if (!a) return;
  if (a.kind === 'keepAlive') { try { ws.send('{"MessageType":"KeepAlive"}'); } catch { /* closing */ } return; }
  if (a.kind === 'message') { const { toast } = await import('../ui/dom'); toast(a.text, 'info', 6000); return; }
  if (a.kind === 'audio' || a.kind === 'sub') {
    // (The streams of the item playing now — the player's title is its name.)
    const tr = trackFor(h ? streamsOf.get(h.title) ?? [] : [], a.kind, a.index); if (!h || tr === undefined) return;
    if (typeof tr === 'number') h.audioTo?.(tr); else void h.subTo?.(tr);
    return;
  }
  if (a.kind === 'command') { const { applyCommand } = await import('../remote/commands'); applyCommand(h, a.command); return; }
  await playItems(s, a.ids, a.at, a.startSec);
}

/** The items the server sent, played from the one asked for (the others as the playlist), each the way browsing plays it. */
async function playItems(s: Server, ids: string[], at: number, startSec?: number): Promise<void> {
  const [{ request }, m, { nativePlatform }, { t }, { toast }] = await Promise.all([import('../http'), import('./mediaServer'), import('../native'), import('../i18n'), import('../ui/dom')]);
  const auth = m.jfAuth(nativePlatform(), s.token);
  const r = await request(`${s.url}/Users/${s.userId}/Items?Ids=${ids.map(encodeURIComponent).join(',')}&Fields=${m.ITEM_FIELDS}`, { headers: { 'x-emby-authorization': auth, authorization: auth, accept: 'application/json' }, timeoutMs: 20000 }).catch(() => null);
  if (!r || r.status !== 200) { toast(t('jfCastFailed'), 'error'); return; }
  const got = (JSON.parse(r.body) as { Items: JfItem[] }).Items ?? [];
  const items = ids.map((id) => got.find((x) => x.Id === id)).filter(Boolean) as JfItem[]; if (!items.length) return;
  const plat = nativePlatform(); const canHls = plat === 'android' || plat === 'desktop' || document.createElement('video').canPlayType('application/vnd.apple.mpegurl') !== '';
  const one = (j: JfItem, i: number) => { const pb = m.playbackOf(s, j, s.quality, canHls); return { url: pb.url, name: j.Name, meta: m.metaOf(j), subtitles: pb.subtitles.length ? pb.subtitles : undefined, startAt: i === at && startSec !== undefined ? startSec : m.resumeAt(j), server: pb.report, hls: pb.hls }; };
  streamsOf.clear(); for (const j of items) streamsOf.set(j.Name, j.MediaSources?.[0]?.MediaStreams ?? j.MediaStreams ?? []);
  const list = items.map(one); const me = list[Math.min(at, list.length - 1)];
  toast(t('jfCastArrived', { name: me.name }), 'info', 4000);
  // (The one playing stops first, as a video sent by a paired device does.)
  document.querySelectorAll('.player-view.kt-player:not(.kt-start)').forEach((el) => el.dispatchEvent(new CustomEvent('kt-close', { detail: 'replaced' })));
  const { openPlayer } = await import('../views/player'); const { hls, ...rest } = me;
  await openPlayer(me.url, me.name, { ...rest, playlist: list.length > 1 ? list.map(({ hls: _x, ...p }) => p) : undefined, origin: hls ? { url: me.url, headers: {}, hls: true } : undefined });
}
