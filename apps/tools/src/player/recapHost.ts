// The player's part of «Where was I» (library/recap.ts): the lines as they are spoken (a stream's own subtitles are known
// to mpv only one at a time) and the frames the player already keeps for «Continue watching»; written down once, as the
// player closes. Nothing is grabbed or asked for the sake of it.
import { getSettings } from '../settings';
import { keepRecap, lastLines, lastPics, recapEnd, recapShow, type RecapCue } from '../library/recap';

/** Less than this played (s): the episode kept before stays. */
const LEAST = 120;
export interface RecapHost { frame(url: string): void; keep(): void }
export function recapHost(o: { video: HTMLVideoElement; meta: { anilistId?: number; imdbId?: string; season?: number; episode?: number }; path?: string; /** The page's own subtitles, and how far they are moved. */ cues: () => { list: RecapCue[]; shift: number } | null; /** mpv's line now. */ said: () => string; outro: () => number | undefined }): RecapHost | null {
  const show = recapShow(o.meta); const v = o.video; if (!show || !o.meta.episode) return null;
  const heard: RecapCue[] = []; const frames: { url: string; t: number }[] = []; let last = ''; let at = -1; let played = 0;
  v.addEventListener('timeupdate', () => {
    const c = v.currentTime; if (at >= 0 && c > at && c - at < 3) played += c - at; at = c;
    const s = o.said(); if (s === last) return; if (last && heard.length) heard[heard.length - 1].end = c; last = s;
    if (s) { if (heard.length && heard[heard.length - 1].start > c) heard.splice(0, heard.length, ...heard.filter((x) => x.start < c)); heard.push({ start: c, end: c + 3, text: s }); if (heard.length > 200) heard.splice(0, 100); }
  });
  return {
    frame(url) { frames.push({ url, t: v.currentTime }); if (frames.length > 12) frames.shift(); },
    keep() {
      if (played < LEAST || getSettings().incognito) return;
      const t = recapEnd(v.currentTime, v.duration || 0, o.outro()); const own = o.cues(); const lines = own?.list.length ? lastLines(own.list, t - own.shift) : lastLines(heard, t); const pics = lastPics(frames, t); if (!lines.length && pics.length < 2) return;
      void keepRecap({ show, season: o.meta.season, episode: o.meta.episode!, at: Date.now(), t: Math.round(t), lines, pics, ...(o.path ? { path: o.path } : {}) });
    },
  };
}
