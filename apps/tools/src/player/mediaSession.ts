// The system's media controls (desktop keys, a notification where the browser shows one): set when the player opens,
// taken off when it closes.
import { t } from '../i18n';
import type { PlayerSource } from './source';

export function mediaSessionOn(src: PlayerSource, video: HTMLVideoElement, c: { seekBy(dt: number): void; seekTo(s: number): void; neighbour(dir: number): void; step: number }): void {
  if (!('mediaSession' in navigator)) return;
  const ms = navigator.mediaSession; const m = src.task?.meta ?? src.meta;
  try { ms.metadata = new MediaMetadata({ title: src.name, artist: m?.title ?? '', album: m?.episode ? t('episodeN', { n: m.episode }) : '' }); } catch { /* old */ }
  const on = (a: MediaSessionAction, fn: MediaSessionActionHandler) => { try { ms.setActionHandler(a, fn); } catch { /* not supported */ } };
  on('play', () => void video.play()); on('pause', () => video.pause()); on('seekbackward', (d) => c.seekBy(-(d.seekOffset ?? c.step))); on('seekforward', (d) => c.seekBy(d.seekOffset ?? c.step)); on('seekto', (d) => { if (d.seekTime !== undefined) c.seekTo(d.seekTime); });
  if (src.playlist?.length) { on('previoustrack', () => c.neighbour(-1)); on('nexttrack', () => c.neighbour(1)); }
}
export function mediaSessionOff(): void {
  if ('mediaSession' in navigator) { try { navigator.mediaSession.metadata = null; for (const a of ['play', 'pause', 'seekbackward', 'seekforward', 'seekto', 'previoustrack', 'nexttrack'] as MediaSessionAction[]) navigator.mediaSession.setActionHandler(a, null); } catch { /* old */ } }
}
