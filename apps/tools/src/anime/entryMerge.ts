// A list entry changed on a page that did not show AniList's own answer yet (its kept copy, painted at once): what the
// user changed is put on the entry as AniList has it now, never the page's older copy of the rest. Pure.
import type { AlDate, AlEntry } from '../anilist';

export const sameDate = (a?: AlDate, b?: AlDate): boolean => (a?.year ?? null) === (b?.year ?? null) && (a?.month ?? null) === (b?.month ?? null) && (a?.day ?? null) === (b?.day ?? null);
const EXTRA = ['repeat', 'notes', 'private', 'hiddenFromStatusLists'] as const;

/** `now`: AniList's entry; `want`: the whole entry the page made; `shown`: the entry it was made from (none: the page
 *  showed no entry). Only what differs between the last two is the user's change. Progress raised is at least what
 *  AniList has; lowered only when AniList still has what he lowered from; a status or a score he chose is taken; a date
 *  the page did not show is filled in, never written over. */
export function mergeShown(now: AlEntry | undefined, want: AlEntry, shown: AlEntry | null | undefined): AlEntry {
  if (!now) return want;
  // (No entry on the page: its buttons start one as «Watching» with nothing seen — only what goes past that was asked for.)
  const from: AlEntry = shown ?? { status: 'CURRENT', progress: 0, score: 0 }; const out: AlEntry = { ...now };
  if (want.progress > from.progress) out.progress = Math.max(now.progress, want.progress); else if (want.progress < from.progress && now.progress === from.progress) out.progress = want.progress;
  // (Put on «Plan to watch» where no entry was shown: one that is there all the same stays as it is.)
  if (want.status !== from.status && (shown || want.status !== 'PLANNING')) out.status = want.status;
  if (want.score !== from.score) out.score = want.score;
  for (const k of ['startedAt', 'completedAt'] as const) if (!sameDate(want[k], from[k]) && (from[k]?.year || !now[k]?.year)) out[k] = want[k];
  for (const k of EXTRA) if (want[k] !== undefined && want[k] !== from[k]) (out as unknown as Record<string, unknown>)[k] = want[k];
  return out;
}
