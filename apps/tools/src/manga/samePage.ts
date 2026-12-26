export interface Reached { page: number; pages?: number; releaseId?: string; off?: number }
export function pageThere(r: Reached, pages: number, releaseId?: string): number {
  const alike = r.pages === undefined || (!!releaseId && r.releaseId === releaseId) || Math.abs(r.pages - pages) <= Math.max(2, Math.round(0.1 * Math.min(r.pages, pages))); return alike ? Math.max(0, Math.min(pages - 1, r.page)) : 0;
}
export const offThere = (r: Reached, pages: number, releaseId?: string): number => (r.off && ((!!releaseId && r.releaseId === releaseId) || r.pages === pages) ? r.off : 0);
export const offKept = (off: number | undefined): { o?: number } => (off && Math.abs(off) > 0.001 ? { o: Math.round(Math.max(-1, Math.min(1, off)) * 1e4) / 1e4 } : {});
