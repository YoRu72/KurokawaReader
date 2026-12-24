// A trailer played in the app (views/trailer.ts), the pure part: which size to fetch from what the connection says,
// yt-dlp's arguments for it, and which kept trailers to let go. A trailer is fetched whole into the app's cache first
// and then played by the app's own player (mpv), so it never stutters on a slow line and a second look is instant.
import { buildVideoArgs, normaliseOptions, DEFAULT_OPTIONS } from '../downloads/videoArgs';

export type TrailerQuality = '360p' | '720p' | '1080p' | 'best';
/** Settings › Video › Trailer size: by the connection, or one size always. */
export type TrailerPref = 'auto' | TrailerQuality;
type Conn = { saveData?: boolean; effectiveType?: string; downlink?: number };

/** The size the connection can take quickly: 360p on data saver, a 2G/3G line or under 5 Mbit/s; 720p otherwise. */
export function qualityHint(conn?: Conn | null): TrailerQuality {
  if (!conn) return '720p';
  if (conn.saveData) return '360p';
  if (conn.effectiveType && /^(slow-2g|2g|3g)$/i.test(conn.effectiveType)) return '360p';
  if (typeof conn.downlink === 'number' && conn.downlink < 5) return '360p';
  return '720p';
}

/** The size to fetch: the one chosen in Settings, or by the connection (auto, or anything unknown). */
export function resolveQuality(pref: unknown, conn?: Conn | null): TrailerQuality {
  return pref === '360p' || pref === '720p' || pref === '1080p' || pref === 'best' ? pref : qualityHint(conn);
}

/** A YouTube id as the sites give it, or null (nothing else is ever put into an address or a file name). */
export const trailerId = (id: unknown): string | null => (typeof id === 'string' && /^[A-Za-z0-9_-]{6,20}$/.test(id) ? id : null);
export const trailerUrl = (id: string): string => `https://www.youtube.com/watch?v=${id}`;

// (One file with sound in it, no joining needed: YouTube's format 18 is 360p; 22, when a video still has it, 720p.)
export const PROGRESSIVE: Record<TrailerQuality, string> = {
  '360p': '18/best[height<=360][ext=mp4][vcodec!=none][acodec!=none]/worst[ext=mp4][vcodec!=none][acodec!=none]',
  '720p': '22/18/best[height<=720][ext=mp4][vcodec!=none][acodec!=none]',
  // (Larger sizes come only joined; without ffmpeg, or when joining failed, the best single MP4 there is.)
  '1080p': '22/best[height<=1080][ext=mp4][vcodec!=none][acodec!=none]/18',
  best: '22/best[ext=mp4][vcodec!=none][acodec!=none]/18',
};
const HEIGHT: Record<TrailerQuality, number> = { '360p': 360, '720p': 720, '1080p': 1080, best: 1080 };   // («Best» of a trailer stays 1080p: a 4K one is hundreds of megabytes before it starts)

/** yt-dlp's arguments: with ffmpeg the best picture up to that height joined with its sound (H.264 + AAC, MP4 — plays
 *  everywhere); without ffmpeg, or when joining failed once, one progressive MP4. Never a cover, tags or chapters. */
export function trailerArgs(q: TrailerQuality, o: { merged: boolean; outName: string; fragments?: number }): string[] {
  const opts = normaliseOptions({ ...DEFAULT_OPTIONS, mode: 'video', height: HEIGHT[q], container: 'mp4', fps60: false, codec: 'compat', embedThumb: false, embedMeta: false, chapters: 'off', sponsor: 'off', subs: { ...DEFAULT_OPTIONS.subs, on: false }, playlist: 'one' });
  const args = buildVideoArgs(opts, { ffmpeg: o.merged, fragments: o.fragments, extras: { outName: o.outName } }).args;
  if (o.merged) return args;
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-S' || a === '--merge-output-format' || a === '--remux-video') { i++; continue; }
    if (a === '-f') { out.push('-f', PROGRESSIVE[q]); i++; continue; }
    out.push(a);
  }
  return out;
}

/** The trailers kept: «id:quality» → the download that holds it, and when it was last played. */
export type Kept = Record<string, { task: string; at: number }>;
export const KEEP_MAX = 8;
export const KEEP_DAYS = 14;
/** What stays and what goes: a download gone from the list is forgotten; one older than two weeks, and beyond the eight
 *  played last, goes (its file deleted with it). */
export function sweepKept(kept: Kept, now: number, live: ReadonlySet<string>): { keep: Kept; drop: string[] } {
  const rows = Object.entries(kept).filter(([, v]) => v && typeof v.task === 'string' && live.has(v.task)).sort((a, b) => b[1].at - a[1].at);
  const keep: Kept = {}; const drop: string[] = [];
  rows.forEach(([k, v], i) => { if (i >= KEEP_MAX || now - v.at > KEEP_DAYS * 864e5) drop.push(v.task); else keep[k] = v; });
  return { keep, drop };
}
