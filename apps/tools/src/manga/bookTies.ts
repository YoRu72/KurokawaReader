// A story that came out on its own and in a book of several, each a work of its own in the catalogues: read in the one it
// counts in the other. Told by the book's list of its stories and the same maker; a fan's work never counts for what it is
// made from. Pure; library.ts asks it when a work's chapters are at hand.
import type { ChapterTable } from './chapters';
import { partNamed } from './parts';
import { partsKnown } from './partPlace';
import type { ReadMarks } from './readMarks';
import { sameAuthors } from './titles';
import type { ChapterRow, Work } from './types';

export interface ReadWork { work: Work; marks: ReadMarks }
const names = (w: Work): string[] => w.titles.map((t) => t.text);
/** Which story of the book it is, by its names; two that say different ones: none. */
function storyIn(book: Work, story: Work): number | null {
  if (!!book.doujinshi !== !!story.doujinshi || sameAuthors(book.authors, story.authors) !== 'same') return null; const of = partsKnown(book); if (!of || of.parts.length < 2) return null;
  const hit = new Set(names(story).flatMap((n) => { const p = partNamed(of.parts, n, of.names); return p ? [p.n] : []; })); return hit.size === 1 ? [...hit][0] : null;
}
const main = (t: Pick<ChapterTable, 'rows'>): ChapterRow[] => t.rows.filter((r) => !r.extra && !r.apart);
/** All of it read: a one-shot by any mark, else as many chapters as it has. */
const whole = (x: ReadWork): boolean => (x.work.format === 'oneshot' ? x.marks.size > 0 : !!x.work.chapters && x.work.chapters <= x.marks.top);
/** The chapters of `w`, as listed, that he read in another work. */
export function readElsewhere(w: Work, t: Pick<ChapterTable, 'rows'>, others: readonly ReadWork[]): ChapterRow[] {
  const rows = main(t), out = new Set<ChapterRow>();
  for (const x of others) {
    const story = whole(x) ? storyIn(w, x.work) : null; if (story) { const r = rows.find((q) => q.key === `n:${story}`); if (r) out.add(r); }
    // (A book's story that he opens on its own.)
    const at = (x.work.parts?.length || x.work.synopses.length) && (w.format === 'oneshot' || rows.length === 1) ? storyIn(x.work, w) : null; if (at && x.marks.isRead({ key: `n:${at}`, number: at, releases: [], order: at })) for (const r of rows) out.add(r);
  }
  return [...out];
}
