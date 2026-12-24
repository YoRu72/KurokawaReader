// The phone remote's rules on the page's side, without the DOM or the shell (tests/lanremote.cjs runs them in node):
// what plays now as the phone sees it, a command from the phone checked and applied to the player, a video sent from
// another device checked before it is opened, and the arrows of the phone's pad moving the focus on the computer's
// screen to the nearest control that way. The shell (remote.rs) checks the action's name; every value is checked here.
import { safeDecode } from '../safeDecode';

/** The player as the remote drives it (host.ts makes one from the player's root). */
export interface Handle {
  title: string; detail: string; paused: boolean; time: number; duration: number;
  volume: number; volMax: number; muted: boolean; speed: number; subsOn: boolean; hasList: boolean;
  toggle(): void; play(): void; pause(): void; seekTo(s: number): void; setVolume(v: number): void; setMuted(m: boolean): void;
  setSpeed(v: number): void; key(act: 'next' | 'prev' | 'toggleSubs'): void; close(): void;
  /** (The Jellyfin cast target's: an audio track by its place; a subtitle like the one asked, null off.) */
  audioTo?(i: number): boolean; subTo?(w: { lang?: string; titles?: string[] } | null): Promise<boolean>;
}

/** What the phone shows (the page polls it; remote.rs keeps the last one pushed). */
export interface Snap {
  proto: 1; idle: boolean; title: string; detail: string; pos: number; dur: number; playing: boolean; volume: number; volMax: number;
  muted: boolean; speed: number; subs: boolean; list: boolean; text: { value: string; placeholder: string } | null; at: number;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
const round = (v: number, d = 100): number => Math.round(v * d) / d;

export function snapshot(h: Handle | null, text: Snap['text'], now = Date.now()): Snap {
  if (!h) return { proto: 1, idle: true, title: '', detail: '', pos: 0, dur: 0, playing: false, volume: 1, volMax: 1, muted: false, speed: 1, subs: false, list: false, text, at: now };
  const dur = Number.isFinite(h.duration) && h.duration > 0 ? h.duration : 0;
  return { proto: 1, idle: false, title: h.title.slice(0, 200), detail: h.detail.slice(0, 200), pos: round(clamp(h.time || 0, 0, dur || Infinity), 10), dur: round(dur, 10), playing: !h.paused,
    volume: round(clamp(h.volume, 0, h.volMax)), volMax: h.volMax, muted: h.muted, speed: h.speed, subs: h.subsOn, list: h.hasList, text, at: now };
}

export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

/** A player command applied: 'done', 'bad' (a value out of reason), 'idle' (nothing plays), or 'host' (not the
 *  player's: nav, text, views, open — host.ts does those). */
export function applyCommand(h: Handle | null, c: Record<string, unknown>): 'done' | 'bad' | 'idle' | 'host' {
  const a = typeof c.action === 'string' ? c.action : '';
  if (['nav', 'setText', 'submitText', 'openSearch', 'openView', 'open', 'ping'].includes(a)) return 'host';
  if (!h) return 'idle';
  switch (a) {
    case 'togglePlayback': h.toggle(); return 'done';
    case 'play': h.play(); return 'done';
    case 'pause': h.pause(); return 'done';
    case 'stop': h.close(); return 'done';
    case 'seek': { const s = num(c.positionSec); if (s === null || s < 0) return 'bad'; h.seekTo(h.duration > 0 ? Math.min(s, h.duration) : s); return 'done'; }
    case 'seekBy': { const d = num(c.deltaSec); if (d === null || Math.abs(d) > 3600) return 'bad'; h.seekTo(Math.max(0, h.time + d)); return 'done'; }
    case 'setVolume': { const v = num(c.volume); if (v === null) return 'bad'; h.setVolume(clamp(v, 0, h.volMax)); if (h.muted && v > 0) h.setMuted(false); return 'done'; }
    case 'setMuted': if (typeof c.muted !== 'boolean') return 'bad'; h.setMuted(c.muted); return 'done';
    case 'setSpeed': { const v = num(c.speed); if (v === null || v < 0.25 || v > 4) return 'bad'; h.setSpeed(v); return 'done'; }
    case 'nextEpisode': h.key('next'); return 'done';
    case 'prevEpisode': h.key('prev'); return 'done';
    case 'toggleSubtitles': h.key('toggleSubs'); return 'done';
    default: return 'bad';
  }
}

/** A video another device sent («Play on another device»): only a web address (http/https) and plain values; a
 *  header that could carry another site's cookie or the shell's own is dropped. */
export interface Sent { url: string; name: string; at: number; headers: Record<string, string>; from: string; meta?: { title?: string; anilistId?: number; imdbId?: string; season?: number; episode?: number } }
export function cleanOpen(c: Record<string, unknown>): Sent | null {
  const url = typeof c.url === 'string' ? c.url.trim() : '';
  if (url.length > 8192 || !/^https?:\/\/[^\s/]+/i.test(url)) return null;
  try { new URL(url); } catch { return null; }
  const name = (typeof c.name === 'string' && c.name.trim() ? c.name.trim() : safeDecode(url.split(/[?#]/)[0].split('/').pop() || '') || 'video').slice(0, 300);
  const at = num(c.at); const headers: Record<string, string> = {};
  if (c.headers && typeof c.headers === 'object') {
    for (const [k, v] of Object.entries(c.headers as Record<string, unknown>).slice(0, 16)) {
      if (typeof v !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(k) || /[\r\n]/.test(v) || v.length > 4096) continue;
      if (/^(cookie|host|authorization|proxy-|x-kt-)/i.test(k)) continue;
      headers[k] = v;
    }
  }
  const m = c.meta && typeof c.meta === 'object' ? (c.meta as Record<string, unknown>) : null;
  const meta = m ? { ...(typeof m.title === 'string' ? { title: m.title.slice(0, 300) } : {}), ...(num(m.anilistId) ? { anilistId: m.anilistId as number } : {}), ...(typeof m.imdbId === 'string' && /^tt\d{1,12}$/.test(m.imdbId) ? { imdbId: m.imdbId } : {}), ...(num(m.season) !== null ? { season: m.season as number } : {}), ...(num(m.episode) !== null ? { episode: m.episode as number } : {}) } : undefined;
  return { url, name, at: at !== null && at > 0 ? Math.min(at, 1e7) : 0, headers, from: typeof c.from === 'string' ? c.from.slice(0, 48) : '', ...(meta && Object.keys(meta).length ? { meta } : {}) };
}

/** An address on this network the app may send to (a private, link-local or loopback IPv4). */
export function hostOk(host: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host); if (!m) return false;
  const q = m.slice(1).map(Number); if (q.some((n) => n > 255)) return false;
  return q[0] === 10 || q[0] === 127 || (q[0] === 172 && q[1] >= 16 && q[1] <= 31) || (q[0] === 192 && q[1] === 168) || (q[0] === 169 && q[1] === 254);
}

/** A video that only this device can open: a file on it, a stream the app serves to itself, a download's stream. */
export function localOnly(url: string, localPath?: string): boolean {
  if (localPath) return true;
  if (!/^https?:/i.test(url)) return true;
  try { const h = new URL(url).hostname; return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h.endsWith('.localhost'); } catch { return true; }
}

type Box = { x: number; y: number; w: number; h: number };
/** The pad's arrow: from the box in focus, the nearest box whose centre lies that way (within a 45° cone first, the
 *  closest by distance with the sideways part weighed three times); -1 when none. With nothing in focus, the first box. */
export function nearest(from: Box | null, boxes: Box[], dir: 'up' | 'down' | 'left' | 'right'): number {
  if (!boxes.length) return -1;
  if (!from) return 0;
  const cx = from.x + from.w / 2, cy = from.y + from.h / 2; let best = -1, bestD = Infinity;
  boxes.forEach((b, i) => {
    const bx = b.x + b.w / 2, by = b.y + b.h / 2; const dx = bx - cx, dy = by - cy;
    const along = dir === 'up' ? -dy : dir === 'down' ? dy : dir === 'left' ? -dx : dx; const side = dir === 'up' || dir === 'down' ? Math.abs(dx) : Math.abs(dy);
    if (along <= 1) return;
    const d = along + side * 3 + (side > along ? 10000 : 0);
    if (d < bestD) { bestD = d; best = i; }
  });
  return best;
}
