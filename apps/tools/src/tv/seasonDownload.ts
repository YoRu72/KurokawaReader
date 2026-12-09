// A series' season downloaded episode by episode: the episodes still to fetch (none of their own download, or only a
// failed one; seen ones left out when asked), each handed to the page's own «best release» download, two at a time.
// Pure: the download itself is given.
import type { Task } from '../engine/types';
import { epDl, taskFor } from '../downloads/epDlState';

export interface TvEp { season: number; episode: number }
export interface SeasonResult { total: number; queued: number; failed: number }
export const MAX_AT_ONCE = 2;

/** The episodes with nothing downloading or here (a failed download counts as nothing); `skip` leaves out more (seen). */
export function pendingTv<E extends TvEp>(imdbId: string, eps: readonly E[], tasks: readonly Task[], skip?: (e: E) => boolean): E[] {
  return eps.filter((e) => { if (skip?.(e)) return false; const k = epDl(taskFor(tasks, imdbId, e.season, e.episode)).kind; return k === 'none' || k === 'failed'; });
}

/** `fn` run on each item, never more than `max` at once, in their order. */
export function limiter(max: number): <T>(fn: () => Promise<T>) => Promise<T> {
  let active = 0; const wait: (() => void)[] = [];
  return async (fn) => {
    if (active >= max) await new Promise<void>((r) => wait.push(r));
    active++;
    try { return await fn(); } finally { active--; wait.shift()?.(); }
  };
}

/** Each episode handed to `add` (true when it was queued), two at a time; `onProgress` after each; stopped when `stop` says. */
export async function perEpisode<E extends TvEp>(eps: readonly E[], add: (e: E) => Promise<boolean>, o: { onProgress?: (done: number, total: number) => void; stop?: () => boolean } = {}): Promise<SeasonResult> {
  const r: SeasonResult = { total: eps.length, queued: 0, failed: 0 }; let settled = 0;
  const limit = limiter(MAX_AT_ONCE);
  await Promise.all(eps.map((e) => limit(async () => {
    if (o.stop?.()) return;
    const ok = await add(e).catch(() => false);
    if (ok) r.queued++; else r.failed++;
    o.onProgress?.(++settled, eps.length);
  })));
  return r;
}
