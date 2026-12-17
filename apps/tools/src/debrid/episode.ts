// Which file of a season pack is the episode asked for (from Harbor's streams/episode-file.ts and episode-span.ts,
// MIT): SxxEyy, 0102, 1x02, a same-season double episode (S01E01E02, S01E01-02), «Season 1 Episode 2».
import { parseFilename, seasonFits } from '../anime/anitomy';
export interface EpisodeHint { season: number | null; episode: number | null;
  /** The file's own name, when known (a stream from the account's library: ../streams/library.ts). */ file?: string }
export const VIDEO_EXT_RE = /\.(mkv|mp4|avi|mov|m4v|webm|ts|flv|wmv|m2ts|mpg|mpeg|ogv|3gp)(\?|#|$)/i;

interface Span { season: number; episode: number; episodeEnd: number }
// (Only explicit, same-season notation: bare numbers and ranges across seasons are not reliable enough.)
const SPANS = [
  /(?:^|[^a-z0-9])s(\d{1,3})[ ._-]*e(\d{1,4})[ ._-]*e(\d{1,4})(?!\d)/i,
  /(?:^|[^a-z0-9])s(\d{1,3})[ ._-]*e(\d{1,4})\s*-\s*e(\d{1,4})(?!\d)/i,
  /(?:^|[^a-z0-9])s(\d{1,3})[ ._-]*e(\d{1,4})\s*-\s*(\d{1,4})(?!\d)/i,
  /(?:^|[^a-z0-9])(\d{1,3})x(\d{1,4})\s*-\s*(\d{1,4})(?!\d)/i,
];
const SINGLES = [
  /(?:^|[^a-z0-9])s(\d{1,3})[ ._-]*e(\d{1,4})(?!\d)/i,
  /(?:^|[^a-z0-9])(\d{1,3})x(\d{1,4})(?!\d)/i,
  /(?:^|[^a-z0-9])season[ ._-]*(\d{1,3})[ ._-]*(?:episode|ep)[ ._-]*(\d{1,4})(?!\d)/i,
];
function parseSpan(text: string): Span | null {
  if (/(?:^|[^a-z0-9])s\d{1,3}[ ._-]*e\d{1,4}\s*-\s*s\d{1,3}[ ._-]*e\d{1,4}(?!\d)/i.test(text)) return null;
  for (const re of SPANS) {
    const m = re.exec(text); if (!m) continue;
    const season = Number(m[1]); const episode = Number(m[2]); const episodeEnd = Number(m[3]);
    return season > 0 && episode > 0 && episodeEnd === episode + 1 ? { season, episode, episodeEnd } : null;
  }
  for (const re of SINGLES) {
    const m = re.exec(text); if (!m) continue;
    const season = Number(m[1]); const episode = Number(m[2]);
    if (season > 0 && episode > 0) return { season, episode, episodeEnd: episode };
  }
  return null;
}
const inSpan = (s: Span, season: number, episode: number): boolean => s.season === season && episode >= s.episode && episode <= s.episodeEnd;
function episodeFileRegex(season: number, episode: number): RegExp {
  const s = String(season).padStart(2, '0'); const e = String(episode).padStart(2, '0');
  return new RegExp(`s0*${season}[^0-9]?e0*${episode}(?![0-9])|(?<![A-Za-z0-9])${s}${e}(?![0-9])|\\b${season}x0*${episode}(?![0-9])`, 'i');
}
/** The index of the name that is the episode (a video first), or -1. */
export function matchEpisodeFileIndex(names: string[], hint: EpisodeHint | undefined): number {
  if (!hint || hint.season == null || hint.episode == null) return -1;
  const re = episodeFileRegex(hint.season, hint.episode); let any = -1;
  for (let i = 0; i < names.length; i++) {
    const name = names[i] ?? ''; const span = parseSpan(name);
    if (!(span ? inSpan(span, hint.season, hint.episode) : re.test(name))) continue;
    if (VIDEO_EXT_RE.test(name)) return i;
    if (any < 0) any = i;
  }
  return any;
}
/** The file to play: the index asked for, else the episode among the videos, else the largest video (Harbor's pick*File)
 *  — but with an episode asked for, never another numbered episode: null when the videos are several, or the one
 *  there names another episode. */
export function pickFile<F>(files: F[], nameOf: (f: F) => string, sizeOf: (f: F) => number, fileIdx: number | undefined, hint?: EpisodeHint): F | null {
  if (!files.length) return null;
  if (fileIdx != null && files[fileIdx]) return files[fileIdx];
  // (Found by its name: a film among others in a collection, an episode known only by its place in the folder.)
  if (hint?.file) { const want = hint.file.toLowerCase(); const hit = files.find((f) => (nameOf(f).split(/[\\/]/).pop() ?? '').toLowerCase() === want); if (hit) return hit; }
  const videos = files.filter((f) => VIDEO_EXT_RE.test(nameOf(f))); const pool = videos.length ? videos : files;
  const mi = matchEpisodeFileIndex(pool.map(nameOf), hint);
  if (mi >= 0) return pool[mi];
  // (An anime pack's own numbering — «[Group] Show - 02 [1080p].mkv» —, read by the release-name parser.)
  if (hint?.episode != null && videos.length > 1) { const hit = videos.filter((f) => { const p = parseFilename(nameOf(f).split('/').pop() ?? ''); return p.episode === hint.episode && p.episodeEnd === undefined && !p.extra && seasonFits(p, hint.season ?? undefined); }); if (hit.length === 1) return hit[0]; }
  if (hint?.episode != null && (videos.length > 1 || videos.some((f) => parseSpan(nameOf(f).split('/').pop() ?? '')))) return null;
  return pool.slice().sort((a, b) => sizeOf(b) - sizeOf(a))[0] ?? null;
}
