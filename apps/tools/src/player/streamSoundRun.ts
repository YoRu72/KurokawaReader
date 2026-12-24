// «Sync to speech» on a stream (streamSound.ts): what the player tells it — whether the link can be read now, how much
// of the video is loaded ahead —, a server's refusal kept, and the automatic run's turn. Loaded when it is asked for.
import { audioRoute } from './subsyncRun';
import { readLocal } from './files';
import { windowsFor, type Span, type SpeechWindow } from './subsync';
import { LINK, autoMay, nap, readLink, whyNotLink, type LinkEnd, type Room, type WhyNot } from './streamSound';
import type { PlayerSource } from './source';

export interface LinkHost { src: PlayerSource; key: string; video: HTMLVideoElement; mpv: { get(name: string): Promise<string | null> } | null; /** Its length kept growing since it began (live). */ grew(): boolean }
/** Whether the sound can be read by the link now (`own`: the subtitle on is the video's own). */
export async function whyNotNow(h: LinkHost, own: boolean): Promise<WhyNot | null> {
  if (!audioRoute()) return 'link'; let seekable = true;
  if (h.mpv) { const [a, b] = await Promise.all(['seekable', 'partially-seekable'].map((n) => h.mpv!.get(n).catch(() => null))); seekable = a !== 'no' && b !== 'yes'; }
  else if (h.video.readyState >= 1) { const s = h.video.seekable; seekable = s.length > 0 && s.end(s.length - 1) > 1; }
  return whyNotLink({ url: h.src.url, task: h.src.task, duration: h.video.duration, grew: h.grew(), seekable, own });
}
export async function roomNow(h: Pick<LinkHost, 'video' | 'mpv'>): Promise<Room> {
  const v = h.video; let s = 0; try { for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= v.currentTime + 0.25) s = Math.max(s, v.buffered.end(i) - v.currentTime); } catch { /* none */ }
  let full = false; if (h.mpv) { const [d, idle] = await Promise.all(['demuxer-cache-duration', 'demuxer-cache-idle'].map((n) => h.mpv!.get(n).catch(() => null))); const n = Number(d); if (d && Number.isFinite(n) && n > 0) s = n; full = idle === 'yes'; }
  return { s, full, toEnd: v.duration > 0 && v.duration - v.currentTime - s < 1 };
}
// (Kept outside the player: one opened again on the same stream — it reconnected — must not start the same reading
// over, least of all one that shut the player's own line. By itself never again while the app is open; the button may
// ask a server that refused after a quarter of an hour.)
const notes = new Map<string, number>(); const noted = (k: string): boolean => Date.now() - (notes.get(k) ?? -Infinity) < LINK.noteMs;
const at = (h: Pick<LinkHost, 'src' | 'key'>): string => { try { return `${h.key}|${new URL(h.src.url).host}`; } catch { return h.key; } };
/** The server refused a second reader for this playing. */
export const linkRefused = (h: Pick<LinkHost, 'src' | 'key'>): boolean => noted(`no|${at(h)}`);
/** The automatic run's checks (it never asks for ffmpeg's pack), and its turn taken: once for a subtitle of a stream. */
export async function autoTurn(h: LinkHost, track: string, kept: boolean): Promise<boolean> {
  const k = `auto|${at(h)}|${track}`; const [{ networkAllows }, st] = await Promise.all([import('../subs/auto'), import('../packs').then((p) => p.status()).catch(() => null) as Promise<{ ffmpeg?: { version: string | null } } | null>]);
  if (!autoMay({ network: await networkAllows(), ffmpeg: !st || !!st.ffmpeg?.version, refused: notes.has(`no|${at(h)}`), done: notes.has(k), kept })) return false;
  notes.set(k, Date.now()); return true;
}
/** Its length known (the first data in), for two minutes at most. */
export async function whenLong(h: LinkHost, gone: () => boolean): Promise<boolean> { for (let i = 0; i < 240 && !gone(); i++) { if (h.video.duration > 0 && h.video.readyState >= 2) return true; await nap(500); } return false; }
/** The speech of the stream's stretches where the subtitle has the most lines. `audio`: the sound track that is on. */
export async function readStreamSpeech(h: LinkHost, sp: Span[], audio: number, o: { auto: boolean; gone(): boolean; step(done: number, of: number, wait: boolean): void }): Promise<{ ws: SpeechWindow[]; end: LinkEnd }> {
  const route = audioRoute(); if (!route) return { ws: [], end: 'none' }; if (linkRefused(h)) return { ws: [], end: 'refused' };
  const ua = h.mpv ? (await h.mpv.get('user-agent').catch(() => null)) || 'libmpv' : navigator.userAgent;
  const r = await readLink({ route, ask: { url: h.src.url, headers: h.src.headers, ua }, audio, windows: windowsFor(h.video.duration, sp), room: () => roomNow(h), gone: o.gone, step: o.step, read: readLocal, waitMs: o.auto ? LINK.waitAutoMs : LINK.waitMs });
  if (r.end === 'refused') notes.set(`no|${at(h)}`, Date.now()); return r;
}
