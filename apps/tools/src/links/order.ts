// The order every list of a post's media follows: the main post's first (a thread by its author included, in order),
// the quoted posts' next, the replies' last — each group in the order the post gave it (a gallery keeps its order).
// Pure: the node tests run it.
import type { LinkMedia, MediaRole } from './types';

export const ROLES: MediaRole[] = ['main', 'quoted', 'reply'];
export interface Grouped<T> { main: T[]; quoted: T[]; reply: T[] }

/** The media split by role, each group stable; duplicates (the same file twice) kept once, at its first place. */
export function groupByRole<T extends { href: string; role?: MediaRole; name?: string }>(xs: T[]): Grouped<T> {
  const seen = new Set<string>(); const g: Grouped<T> = { main: [], quoted: [], reply: [] };
  for (const r of ROLES) for (const x of xs) { const k = `${x.href}|${x.name ?? ''}`; if ((x.role ?? 'main') !== r || seen.has(k)) continue; seen.add(k); g[r].push(x); }
  return g;
}
/** One flat list in that order. */
export const orderByRole = <T extends { href: string; role?: MediaRole; name?: string }>(xs: T[]): T[] => { const g = groupByRole(xs); return [...g.main, ...g.quoted, ...g.reply]; };
/** Which are ticked at first: everything but the replies. */
export const preselected = (m: Pick<LinkMedia, 'role'>): boolean => m.role !== 'reply';
