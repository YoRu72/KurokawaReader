// What the player is given (one source, its playlist, its online details) and the small helpers every player part
// shares: the time as shown, a typed time read back, and the key a source's place is remembered under.
import { localDigits } from '../i18n';
import type { Task } from '../engine/types';
import { memoryOf, type VideoMemory } from './prefs';

export interface PlayerSource { url: string; name: string; task?: Task; fileIndex?: number; localPath?: string; headers?: Record<string, string>; playlist?: PlayerSource[];
  /** Which engine plays it: mpv (the Player add-on's, on Android with its pack) or the web view's own. */
  engine?: 'mpv' | 'web';
  /** The show and episode when it is not a download's (an online source): for tracking, the skip-times service, subtitles. */
  meta?: Task['meta'];
  /** Subtitles that come with an online source. */
  subtitles?: { url: string; name: string; lang?: string; isDefault?: boolean }[];
  /** Chosen before the start (views/subsBefore.ts): turned on as if by hand, or subtitles left off. */
  picked?: import('../subs/before').PickedSubs;
  /** Opened by another app (Android's «Kurokawa Player»): where it asked to start, and whether it wants the position back when the player closes. */
  startAt?: number; forCaller?: boolean;
  /** A stream's fresh address when the one it has expired (an online episode's server asked again). A download's
   *  stream asks the engine again by itself. */
  renew?: () => Promise<string>;
  /** A queue's item whose address is asked for only when it plays (a server folder's video through the relay): its
   *  `url` a `kt-lazy:` stub until then (player.ts openItem). */
  resolve?: () => Promise<string>;
  /** The file's own lasting id, when its address is not one (a WebDAV file through the relay — an address signed anew
   *  each time —: the file's own address): its place and its watched mark are kept under it (keysOf). */
  memKey?: string;
  /** Called when the player is left for good (not for the next episode): the chooser the stream was picked in is put back. */
  after?: () => void;
  /** Another stream to choose when this one fails (the chooser again). */
  another?: () => void;
  /** A stream picked by itself (src/streams/autoplay.ts): told when it does not start — an error before its first data,
   *  or no first data within `ms` —; true when the next stream is taken (this player then closes quietly). */
  startup?: { ms: number; fail: (why: string) => boolean;
    /** Told the length once it plays: true when so short a stream is a stub (src/streams/dead.ts), the next taken. */
    stub?: (durationSec: number) => boolean };
  /** Recovery (recovery.ts) carried into a player it reopened: the retries used, the engine switched once for this
   *  source already, the outside player tried already. */
  retries?: number; switched?: boolean;
  /** This open decodes in software (a decode failure's one retry, mpvOptions.ts); the retry used for this source. */
  softwareDecode?: boolean; swTried?: boolean;
  /** A media server's item: its playback reported to the server (src/video/mediaServer.ts attachServerReport). */
  server?: import('../video/mediaServer').ServerPlay }

/** (PLY2) A download's file is whole on disk — its task done, or this file's every byte here (a torrent stopped or
 *  paused after it finished is not «done» but its file is): played by its path, never through the torrent stream. */
export function fileComplete(x: Task, index: number): boolean {
  const f = x.files.find((g) => g.index === index); if (f && f.size > 0 && f.done >= f.size) return true;
  // (A finished torrent is whole for the files it was asked for: one left out of it — a pack's next episode — is not there.)
  return x.state === 'done' && !(x.files.length > 1 && f?.priority === 0);
}

export const VIDEO_EXT = /\.(mkv|mp4|m4v|webm|avi|mov|wmv|flv|ts|m2ts|mts|mpg|mpeg|ogv|3gp)$/i;

export const fmtTime = (s: number): string => { if (!isFinite(s)) return '–:––'; s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60; return localDigits((h ? `${h}:${String(m).padStart(2, '0')}:` : `${m}:`) + String(sec).padStart(2, '0')); };
/** «1:02:03», «62:03», «3723», «1h2m3s» → seconds. */
export function parseTime(s: string): number | null {
  const x = s.trim().replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))); if (!x) return null;
  const hms = /^(?:(\d+)h)?\s*(?:(\d+)m)?\s*(?:(\d+(?:\.\d+)?)s)?$/i.exec(x); if (hms && (hms[1] || hms[2] || hms[3])) return Number(hms[1] ?? 0) * 3600 + Number(hms[2] ?? 0) * 60 + Number(hms[3] ?? 0);
  const parts = x.split(':').map(Number); if (parts.some((n) => !isFinite(n))) return null;
  return parts.reduce((a, n) => a * 60 + n, 0);
}

/** The key a source's place is kept under, and its address's own (the older key, still read).
 *  (A stream's place is kept by what it is, not by its address — the computer's stream server puts a new session in
 *  the address each open, an online source's proxy address is signed with an expiry: a download watched while it
 *  comes is «stream:/<task>/<file>» (the phone's address had that form already), an online episode its show and
 *  episode; the address's memory still read when there is none under the new name.) */
export function keysOf(src: PlayerSource): { key: string; urlKey: string; altKey?: string } {
  const urlKey = src.url.replace(/^http:\/\/127\.0\.0\.1:\d+/, 'stream:');
  const sm = src.task?.meta ?? src.meta;
  const streamKey = src.task ? `stream:/${src.task.id}/${src.fileIndex ?? 0}` : undefined;
  const key = src.localPath ?? streamKey ?? (sm && (sm.anilistId || sm.imdbId) ? `online:${sm.anilistId ?? sm.imdbId}:${sm.season ?? ''}:${sm.episode ?? ''}` : src.memKey ?? urlKey);
  // (A download's file whole on disk now: what was kept while it was streamed — the place, the bookmarks — is under its stream's key.)
  return { key, urlKey, ...(src.localPath && streamKey ? { altKey: streamKey } : {}) };
}
/** What is remembered of a source, as the player reads it (its key, then the older ones): a queue's rows — a stub not
 *  yet resolved included — show the same watched mark and progress the player keeps. */
export function memoryOfSource(src: PlayerSource): VideoMemory | undefined {
  const { key, urlKey, altKey } = keysOf(src);
  return memoryOf(key) ?? (altKey ? memoryOf(altKey) : undefined) ?? (key !== urlKey ? memoryOf(urlKey) : undefined);
}
/** The title a remembered engine choice belongs to (the show, not the episode); the file's key otherwise. */
export function titleKeyOf(src: PlayerSource): string {
  const m = src.task?.meta ?? src.meta;
  if (m?.anilistId) return `al:${m.anilistId}`; if (m?.imdbId) return `im:${m.imdbId}`;
  return keysOf(src).key;
}
