// A series' other parts, read in few requests: AniList gives, for one request, the shows related to each show asked for
// and the ones related to those, so a chain is read two steps at a time, from both its ends at once. What was read is
// told apart from «nothing more»: a chain cut by a failed request says so, and is never kept. No page, no network here
// (views/animeFranchise.ts and anime/franchise.ts do the asking).
import type { RawEdge } from './franchise';

type Node = NonNullable<RawEdge['node']> & { type?: string | null; relations?: { edges?: RawEdge[] | null } | null };
export type WalkEdge = Omit<RawEdge, 'node'> & { node?: Node | null };
/** What each show read so far is related to. */
export type Known = Map<number, WalkEdge[]>;
/** Asks for some shows at once: each one's relations, and theirs. */
export type AskShows = (ids: number[]) => Promise<{ id: number; edges: WalkEdge[] }[]>;

const clean = (l: WalkEdge[]): WalkEdge[] => l.filter((e) => e?.node && e.node.type !== 'MANGA');
/** A show's relations noted, and those of its relations where they came along. */
export function learn(known: Known, id: number, edges: WalkEdge[] | null | undefined): void {
  if (!edges) return; const l = clean(edges); known.set(id, l);
  for (const e of l) { const n = e.node!; if (n.relations?.edges && !known.has(n.id)) known.set(n.id, clean(n.relations.edges)); }
}
/** Reads on until `next` names nothing more to read. False: a request failed, or there were too many. */
export async function readOn(known: Known, next: (known: Known) => number[], ask: AskShows, maxAsks: number): Promise<boolean> {
  for (let n = 0; ; n++) {
    const want = next(known).slice(0, 25); if (!want.length) return true;
    if (n >= maxAsks) return false;
    try { for (const g of await ask(want)) learn(known, g.id, g.edges); } catch { return false; }
    for (const id of want) if (!known.has(id)) known.set(id, []);   // (a show AniList no longer has: nothing beyond it)
  }
}

const SERIES = ['TV', 'TV_SHORT', 'ONA'];
export const isSeries = (format?: string | null): boolean => SERIES.includes(format ?? '');
/** (A web extra of one episode — a film cut short, an advertisement — is no season, whatever AniList ties it to.) */
const isSeason = (n: Node | null | undefined): boolean => isSeries(n?.format) && !(n!.format === 'ONA' && n!.episodes === 1);
/** The seasons before and after a show, nearest link first (films, specials and side stories left out), and the ends whose
 *  own relations are not read yet. */
export function chainOf(known: Known, root: number, max = 12): { before: Node[]; after: Node[]; open: number[] } {
  const seen = new Set([root]); const open: number[] = [];
  const side = (rel: 'PREQUEL' | 'SEQUEL'): Node[] => {
    const out: Node[] = []; let at = root;
    while (out.length < max) {
      const l = known.get(at); if (!l) { if (!open.includes(at)) open.push(at); break; }
      const n = l.find((e) => e.relationType === rel && isSeason(e.node) && !seen.has(e.node!.id))?.node; if (!n) break;
      seen.add(n.id); out.push(n); at = n.id;
    }
    return out;
  };
  return { before: side('PREQUEL').reverse(), after: side('SEQUEL'), open };
}
/** Every show reached by prequels and sequels (films left out) whose own relations are not read yet, nearest first. */
export function openEnds(known: Known, root: number, most = 20): number[] {
  const seen = new Set([root]); const open: number[] = []; let level = [root];
  while (level.length && seen.size <= most) {
    const next: number[] = [];
    for (const id of level) {
      const l = known.get(id); if (!l) { open.push(id); continue; }
      for (const e of l) { const n = e.node!; if ((e.relationType === 'PREQUEL' || e.relationType === 'SEQUEL') && n.format !== 'MOVIE' && !seen.has(n.id)) { seen.add(n.id); next.push(n.id); } }
    }
    level = next;
  }
  return open;
}
