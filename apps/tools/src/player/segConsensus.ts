// Agreement between the skip-time sources, before the merge (segments.ts) picks one per kind: a source whose intro and
// recap overlap has its timing wrong, so both go; a part no other source backs goes when a clashing part of its kind is
// backed by two sources. Sponsor stretches, silences and post-credits scenes are never voted on.
import type { Segment } from './segments';

/** Two sources' parts this close at both ends are the same part. */
export const AGREE_TOL = 5;
/** An intro and a recap of one source may touch by this much. */
export const SELF_OVERLAP_TOL = 2;

/** Who told it: the source, and for a timestamp service which one. */
export const voter = (s: Pick<Segment, 'source' | 'service'>): string => (s.service ? `${s.source}/${s.service}` : s.source);
const side = (s: Segment): string => (s.kind === 'mixed' ? s.of ?? 'mixed' : s.kind);
const voted = (s: Segment): boolean => s.kind !== 'sponsor' && s.kind !== 'silence' && s.kind !== 'post';
const agrees = (a: Segment, b: Segment): boolean => side(a) === side(b) && voter(a) !== voter(b) && Math.abs(a.start - b.start) <= AGREE_TOL && Math.abs(a.end - b.end) <= AGREE_TOL;
const overlaps = (a: Segment, b: Segment): boolean => a.start < b.end && a.end > b.start;

/** A source's intro and recap overlapping by more than 2 s: both dropped (the source's own parts only). */
export function dropSelfContradicting(list: Segment[]): Segment[] {
  const ir = (s: Segment) => side(s) === 'intro' || side(s) === 'recap';
  const clash = (a: Segment, b: Segment) => voter(a) === voter(b) && side(a) !== side(b) && ir(a) && ir(b) && Math.min(a.end, b.end) - Math.max(a.start, b.start) > SELF_OVERLAP_TOL;
  return list.filter((s) => !list.some((o) => clash(s, o)));
}

/** Each list kept in its order, less the parts no other source backs that clash with a part of their kind two sources back. */
export function dropOutvoted(lists: Segment[][]): Segment[][] {
  const all = lists.flat().filter(voted);
  const backed = (s: Segment) => all.some((o) => agrees(s, o));
  return lists.map((l) => l.filter((s) => !voted(s) || backed(s) || !all.some((o) => side(o) === side(s) && voter(o) !== voter(s) && overlaps(s, o) && backed(o))));
}
