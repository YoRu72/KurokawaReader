// The page of a chapter where he was, found again in another copy of it. Pure.
/** A page reached (from 0), of how many, and in which copy. */
export interface Reached { page: number; pages?: number; releaseId?: string; /** A strip: where the screen begins in that page, in parts of its height. */ off?: number }
/** The same page of a copy with `pages`: a page of credits more or less is no other chapter; one cut in halves or put
 *  together otherwise is begun from its first page. */
export function pageThere(r: Reached, pages: number, releaseId?: string): number {
  const alike = r.pages === undefined || (!!releaseId && r.releaseId === releaseId) || Math.abs(r.pages - pages) <= Math.max(2, Math.round(0.1 * Math.min(r.pages, pages))); return alike ? Math.max(0, Math.min(pages - 1, r.page)) : 0;
}
/** The place within that page, where it is a page of the same height: in the same copy, or in one with as many pages. */
export const offThere = (r: Reached, pages: number, releaseId?: string): number => (r.off && ((!!releaseId && r.releaseId === releaseId) || r.pages === pages) ? r.off : 0);
/** As it is kept: nothing at the top of a page. */
export const offKept = (off: number | undefined): { o?: number } => (off && Math.abs(off) > 0.001 ? { o: Math.round(Math.max(-1, Math.min(1, off)) * 1e4) / 1e4 } : {});
