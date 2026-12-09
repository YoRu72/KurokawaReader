// The seek bar's marks: every known part of the file drawn on it — whatever told it (the file's own chapters, the
// shared skip-times source, our sound prints, a silence found) — as a span in one plain style per kind, from the
// theme's own colours (no legend: the skip button and the time pill name them); the chapters as thin ticks; and the
// chapter under the pointer or the finger, named in the time pill while chapters exist. A file without chapters or
// parts gets no mark at all, and the pill tells the time alone.
import type { Segment } from './segments';

export interface ChapterLike { start: number; end: number; title: string }

/** The style family of a part: the opening side (intro, recap, a mixed intro), the closing side (outro, preview,
 *  post-credits, a mixed outro), a sponsor stretch, a silence. */
export function markKind(s: Pick<Segment, 'kind' | 'of'>): 'open' | 'close' | 'sponsor' | 'silence' {
  if (s.kind === 'sponsor') return 'sponsor';
  if (s.kind === 'silence') return 'silence';
  if (s.kind === 'intro' || s.kind === 'recap' || (s.kind === 'mixed' && s.of === 'intro')) return 'open';
  return 'close';
}

/** The parts drawn on `bar` (the old ones taken away first): placed by start and length within `dur`. */
export function drawSegMarks(bar: HTMLElement, segs: readonly Segment[], dur: number, title: (s: Segment) => string): void {
  bar.querySelectorAll('.kt-segmark').forEach((x) => x.remove());
  if (!(dur > 0) || !Number.isFinite(dur)) return;
  for (const s of segs) {
    const a = Math.max(0, Math.min(dur, s.start)); const b = Math.max(a, Math.min(dur, s.end)); if (b - a <= 0) continue;
    const i = document.createElement('i');
    // (`kt-sb-found`: the parts found by sound, as before.)
    i.className = 'kt-segmark' + (s.source === 'fingerprint' ? ' kt-sb-found' : '');
    i.dataset.k = markKind(s); i.dataset.kind = s.kind; i.dataset.src = s.source; i.title = title(s);
    i.style.insetInlineStart = `${(a / dur) * 100}%`; i.style.width = `${((b - a) / dur) * 100}%`;
    bar.append(i);
  }
}

/** The chapters as ticks on `bar` at each chapter's start but the first's. */
export function drawChapterTicks(bar: HTMLElement, chapters: readonly ChapterLike[], dur: number): void {
  bar.querySelectorAll('.kt-chapter').forEach((x) => x.remove());
  if (!(dur > 0) || !Number.isFinite(dur)) return;
  for (const c of chapters.slice(1)) {
    if (!(c.start > 0) || c.start >= dur) continue;
    const i = document.createElement('i'); i.className = 'kt-chapter'; i.setAttribute('aria-hidden', 'true'); i.style.insetInlineStart = `${(c.start / dur) * 100}%`; bar.append(i);
  }
}

/** The chapter at `t` — its title, else «Chapter N» through `nth` —, or '' with no chapters. */
export function chapterAt(chapters: readonly ChapterLike[], t: number, nth: (n: number) => string): string {
  return rangesAt(chapters, t, nth)?.name ?? '';
}
/** Where `t` is among the chapters: the chapter's name, its place (1-based) and how many there are; null with none. */
export function rangesAt(chapters: readonly ChapterLike[], t: number, nth: (n: number) => string): { name: string; n: number; of: number } | null {
  if (!chapters.length) return null;
  let i = chapters.findIndex((c) => t >= c.start && t < c.end);
  if (i < 0) { if (t < chapters[0].start) return null; i = chapters.length - 1; }
  return { name: chapters[i].title.trim() || nth(i + 1), n: i + 1, of: chapters.length };
}
