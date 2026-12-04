// The system's media controls (a computer's media keys, a notification where the browser shows one): the title, the
// episode and the cover when there is one; play, pause, seek back and forward, a place on the bar, stop, and the
// next or previous item only when there is one; the position kept up to date. Set when the player opens (unless
// turned off in Settings → Player), all of it taken off when it closes.
import { t, localDigits } from '../i18n';
import type { PlayerSource } from './source';

export interface SessionControls {
  seekBy(dt: number): void; seekTo(s: number): void; stop(): void; step: number;
  /** The next / previous item: given only when one exists. */
  next?: () => void; previous?: () => void;
}
const ACTIONS: MediaSessionAction[] = ['play', 'pause', 'stop', 'seekbackward', 'seekforward', 'seekto', 'previoustrack', 'nexttrack'];

/** What the system shows: the episode's name, the show, the episode's number; the cover when known. */
export function sessionMeta(src: PlayerSource): { title: string; artist: string; album: string; artwork: { src: string; sizes?: string }[] } {
  const m = src.task?.meta ?? src.meta;
  const show = m?.title ?? ''; const ep = m?.episode ? t('episodeN', { n: localDigits(m.episode) }) : '';
  const title = show && ep ? `${show} · ${ep}` : src.name;
  return { title, artist: show && ep ? '' : show, album: ep || (show && show !== title ? show : ''), artwork: m?.cover ? [{ src: m.cover, sizes: '512x512' }] : [] };
}

export function mediaSessionOn(src: PlayerSource, video: HTMLVideoElement, c: SessionControls): () => void {
  if (!('mediaSession' in navigator)) return () => undefined;
  const ms = navigator.mediaSession;
  try { ms.metadata = new MediaMetadata(sessionMeta(src)); } catch { /* old */ }
  const on = (a: MediaSessionAction, fn: MediaSessionActionHandler | null) => { try { ms.setActionHandler(a, fn); } catch { /* not supported */ } };
  on('play', () => void video.play()); on('pause', () => video.pause()); on('stop', () => c.stop());
  on('seekbackward', (d) => c.seekBy(-(d.seekOffset ?? c.step))); on('seekforward', (d) => c.seekBy(d.seekOffset ?? c.step));
  on('seekto', (d) => { if (d.seekTime !== undefined) c.seekTo(d.seekTime); });
  on('previoustrack', c.previous ? () => c.previous!() : null); on('nexttrack', c.next ? () => c.next!() : null);
  // (The position: at once when it changes by a jump, the speed, the length, a stall or a start — the system runs it on
  // from there by the rate itself, so nothing is sent while it simply plays (PERF1: no work at every timeupdate).)
  let last = 0;
  const pos = (force: boolean) => { const d = video.duration; if (!isFinite(d) || d <= 0) return; const now = performance.now(); if (!force && now - last < 4000) return; last = now; try { ms.setPositionState({ duration: d, position: Math.max(0, Math.min(video.currentTime, d)), playbackRate: video.playbackRate || 1 }); } catch { /* not supported */ } };
  const forced = () => pos(true);
  const state = () => { try { ms.playbackState = video.paused ? 'paused' : 'playing'; } catch { /* old */ } forced(); };
  const evs: [string, () => void][] = [['durationchange', forced], ['seeking', forced], ['seeked', forced], ['ratechange', forced], ['loadedmetadata', forced], ['waiting', forced], ['playing', forced], ['play', state], ['pause', state]];
  for (const [e, f] of evs) video.addEventListener(e, f);
  return () => { for (const [e, f] of evs) video.removeEventListener(e, f); };
}
export function mediaSessionOff(): void {
  if (!('mediaSession' in navigator)) return;
  const ms = navigator.mediaSession;
  try { ms.metadata = null; } catch { /* old */ }
  for (const a of ACTIONS) { try { ms.setActionHandler(a, null); } catch { /* not supported */ } }
  try { ms.setPositionState(); } catch { /* not supported */ }
  try { ms.playbackState = 'none'; } catch { /* old */ }
}
