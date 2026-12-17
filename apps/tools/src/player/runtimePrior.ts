// (S22) The episode's runtime as a prior for «Sync to speech»'s rate: a video about 4 % shorter than the show's runtime
// is a PAL speed-up (25 fps from a 23.976 film), so a subtitle timed for the film needs the 23.976/25 rate — that rate
// is then favoured in the search (subsync.ts ratioWins); a video as long as the runtime favours no rate at all. The
// runtime comes from AniList (keyless; the show's episode length, in minutes) — TMDB/TVDB need keys this app does not
// carry. Minutes are rounded, so a runtime under ten minutes is too coarse to tell a 4 % change and gives no prior.
// The ratio is pure (tests/structsync.cjs); the lookup is one query, kept for the run.
const PRIORS = [1, 23.976 / 25, 24 / 25, 25 / 24, 25 / 23.976];
/** The rate the video's length against the expected runtime points to (media = subtitle × rate), or null. */
export function ratioPrior(videoSec: number, expectedSec: number): number | null {
  if (!(videoSec > 0) || !(expectedSec >= 600)) return null;
  const q = videoSec / expectedSec; const tol = Math.max(0.012, 30 / expectedSec);
  let best: number | null = null; let d = tol; for (const r of PRIORS) { const e = Math.abs(q - r); if (e <= d) { best = r; d = e; } }
  return best;
}
const cache = new Map<number, number | null>();
/** The show's episode runtime (s) from AniList, or null (no id, offline, not known). */
export async function anilistRuntime(id: number | undefined): Promise<number | null> {
  if (!id) return null; if (cache.has(id)) return cache.get(id)!;
  try {
    const { gql } = await import('../anilist');
    const d = await gql<{ Media: { duration?: number | null } | null }>('query ($id: Int) { Media(id: $id, type: ANIME) { duration } }', { id }, false);
    const sec = d.Media?.duration && d.Media.duration > 0 ? d.Media.duration * 60 : null; cache.set(id, sec); return sec;
  } catch { return null; }
}
/** (Harbor's metadata bounds) How far the sound search may look (s) when the video is as long as the runtime says:
 *  within 2 % at most 20 s, within 8 % at most 30 s; otherwise the search's own reach (null). */
export function offsetCap(videoSec: number, expectedSec: number): number | null {
  if (!(videoSec > 0) || !(expectedSec > 0)) return null; const diff = Math.abs(videoSec - expectedSec);
  return diff < expectedSec * 0.02 ? 20 : diff < expectedSec * 0.08 ? 30 : null;
}
/** The prior for this video: its length and its show's runtime, within `waitMs` (the sync never waits longer). */
export async function priorFor(videoSec: number, anilistId: number | undefined, waitMs = 2500): Promise<{ ratio: number | null; cap: number | null }> {
  const sec = await Promise.race([anilistRuntime(anilistId), new Promise<null>((ok) => setTimeout(() => ok(null), waitMs))]);
  return sec ? { ratio: ratioPrior(videoSec, sec), cap: offsetCap(videoSec, sec) } : { ratio: null, cap: null };
}
