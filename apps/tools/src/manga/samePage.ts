// The page of a chapter where he was, found again in another copy of it. Pure.
/** A page reached (from 0), of how many, and in which copy. */
export interface Reached { page: number; pages?: number; releaseId?: string }
/** The same page of a copy with `pages`: a page of credits more or less is no other chapter; one cut in halves or put
 *  together otherwise is begun from its first page. */
export function pageThere(r: Reached, pages: number, releaseId?: string): number {
  const alike = r.pages === undefined || (!!releaseId && r.releaseId === releaseId) || Math.abs(r.pages - pages) <= Math.max(2, Math.round(0.1 * Math.min(r.pages, pages))); return alike ? Math.max(0, Math.min(pages - 1, r.page)) : 0;
}
