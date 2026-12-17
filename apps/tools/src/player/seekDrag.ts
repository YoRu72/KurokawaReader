// The seek bar's rules, pure (the tests read them): a drag counted from where playback was rather than from under the
// finger, «Release to cancel» near where the drag began, a tap near a bookmark landing on it, the time left at the
// playback speed (and up to the A/B loop's B), and the chapters and bookmarks in one list by time (another player's).

/** A finger moved this far (px) along the bar is a drag, not a tap. */
export const DRAG_SLOP_PX = 8;
/** A tap within this many px of a bookmark lands on it. */
export const BOOKMARK_SNAP_PX = 8;
/** At the very start (s): never «Release to cancel», so a drag to 0:00 always starts from the beginning. */
export const CANCEL_EDGE_S = 2;

/** How near the start of a drag counts as «back where it began»: 8 % of the length, 15 s to 400 s. */
export const cancelZone = (duration: number): number => Math.max(15, Math.min(400, duration * 0.08));

/** Whether letting go at `to` puts the video back at `from` (the second move on, never at 0:00). */
export function inCancelZone(o: { on: boolean; to: number; from: number; duration: number; moves: number }): boolean {
  return o.on && o.moves > 1 && o.to > CANCEL_EDGE_S && Math.abs(o.to - o.from) < cancelZone(o.duration);
}

/** The place for a drag of `dx` px along a bar `width` px wide, counted from `from` (a right-to-left bar runs the
 *  other way). */
export function relativeTo(from: number, dx: number, width: number, duration: number, rtl = false): number {
  if (!(width > 0) || !(duration > 0)) return from;
  return Math.max(0, Math.min(duration, from + ((rtl ? -dx : dx) / width) * duration));
}

/** A tap's time moved onto the nearest bookmark when it is within `tolPx` of it on a bar `widthPx` wide. */
export function snapToBookmark(tap: number, marks: readonly number[], widthPx: number, duration: number, tolPx = BOOKMARK_SNAP_PX): number {
  if (!marks.length || !(widthPx > 0) || !(duration > 0)) return tap;
  const tol = (tolPx / widthPx) * duration; let best = tap, gap = Infinity;
  for (const m of marks) { const g = Math.abs(m - tap); if (g < gap) { gap = g; best = m; } }
  return gap <= tol ? best : tap;
}

/** The time left: at the playback speed when `adjust` (2× halves it), up to the A/B loop's B when one loops. */
export function remaining(o: { pos: number; duration: number; speed: number; adjust: boolean; loopEnd?: number | null }): number {
  if (!o.adjust) return Math.max(0, o.duration - o.pos);
  const end = o.loopEnd != null && o.loopEnd > 0 ? o.loopEnd : o.duration;
  return Math.max(0, (end - o.pos) / Math.max(0.05, Math.min(100, o.speed || 1)));
}

export interface ChapterStop { kind: 'chapter'; at: number; index: number; title: string }
export interface BookmarkStop { kind: 'bookmark'; at: number; index: number; title: string }
export type Stop = ChapterStop | BookmarkStop;
/** The file's chapters and the reader's bookmarks in one list by time; a bookmark first at the same time. */
export function mergeStops(chapters: readonly { start: number; title: string }[], marks: readonly { t: number; label: string }[]): Stop[] {
  const all: Stop[] = [...marks.map((m, i) => ({ kind: 'bookmark' as const, at: m.t, index: i, title: m.label })), ...chapters.map((c, i) => ({ kind: 'chapter' as const, at: c.start, index: i, title: c.title }))];
  return all.sort((a, b) => a.at - b.at || (a.kind === b.kind ? a.index - b.index : a.kind === 'bookmark' ? -1 : 1));
}
/** The stop playing now: the last at or before `now` (half a second's slack), else the first. */
export function activeStop(stops: readonly Stop[], now: number, slack = 0.5): number {
  if (!stops.length) return -1;
  let i = -1; stops.forEach((s, k) => { if (s.at <= now + slack) i = k; });
  return i < 0 ? 0 : i;
}
