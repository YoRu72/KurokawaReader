// The player's link to the tracking services (scrobble.ts): the video's play and pause heard here, the watched mark
// and the close told by the player. Loaded only for a film or an episode that has an IMDb id.
import { scrobbler } from './scrobble';
import { isSeen } from '../tv/library';

export function attachScrobble(video: HTMLVideoElement, meta: { imdbId?: string; season?: number; episode?: number }): { watched(): void; close(): void } {
  const key = meta.season !== undefined && meta.episode !== undefined ? `${meta.imdbId}:${meta.season}:${meta.episode}` : meta.imdbId ?? '';
  const s = scrobbler(meta, { seenBefore: !!key && isSeen(key), progress: () => (video.duration > 0 ? (video.currentTime / video.duration) * 100 : 0) });
  const play = () => s.play(); const pause = () => s.pause();
  video.addEventListener('playing', play); video.addEventListener('pause', pause);
  if (!video.paused && video.readyState > 2) s.play();
  return {
    watched: () => s.watched(),
    close: () => { video.removeEventListener('playing', play); video.removeEventListener('pause', pause); s.close(); },
  };
}
