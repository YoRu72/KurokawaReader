// A franchise as one: the anime home rows show one entry for a franchise whose seasons and films would otherwise sit side
// by side (the first TV series of it, else the earliest), and a search result's sequels and prequels, walked through
// AniList's relations (series only, nearest first, 20 at most).
import type { Anime } from '../anilist';
import { learn, openEnds, readOn, type AskShows, type Known, type WalkEdge } from './seasonWalk';

const FORMAT_RANK: Record<string, number> = { TV: 0, TV_SHORT: 1, ONA: 2, OVA: 3, MOVIE: 4 };
const SKIP_FORMATS = new Set(['MUSIC', 'SPECIAL']);

/** A title brought to its franchise's name: «Season 2», «Part 2», «2nd Season», «Final Season», «The Movie», a subtitle
 *  after a colon and a trailing roman numeral taken off. */
export function baseTitle(raw: string): string {
  return raw.toLowerCase()
    .replace(/:\s+.*$/, ' ')
    .replace(/\b(season|cour|part)\b.*$/i, ' ')
    .replace(/\b\d+(st|nd|rd|th)\b.*$/i, ' ')
    .replace(/\b(the\s+)?final(\s+season)?\b.*$/i, ' ')
    .replace(/\b(the\s+)?movie\b.*$/i, ' ')
    .replace(/\s+(ii|iii|iv|v|vi|vii)\s*$/i, ' ')
    .replace(/[°'.]+/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
export function franchiseKey(a: Pick<Anime, 'title' | 'titleRomaji' | 'titleEnglish'>): string {
  const raw = (a.titleRomaji || a.titleEnglish || a.title || '').trim();
  return baseTitle(raw) || raw.toLowerCase();
}
const yearOf = (a: Anime): number => a.seasonYear ?? a.startDate?.year ?? 9999;
/** One show a franchise, in the order the list first met each franchise; music videos and specials left out. The show
 *  kept is the franchise's first TV series (else the earliest); `first`: the one the list met first (a ranked row, or
 *  what is airing, where the entry itself is the point). */
export function dedupeFranchises<A extends Anime>(list: A[], first = false): A[] {
  const groups = new Map<string, { items: { a: A; i: number }[]; order: number }>();
  list.forEach((a, i) => {
    if (a.format && SKIP_FORMATS.has(a.format)) return;
    const k = franchiseKey(a); if (!k) return;
    const g = groups.get(k); if (g) g.items.push({ a, i }); else groups.set(k, { items: [{ a, i }], order: i });
  });
  return [...groups.values()].sort((x, y) => x.order - y.order).map((g) => (first ? g.items : g.items.sort((x, y) => (FORMAT_RANK[x.a.format ?? ''] ?? 5) - (FORMAT_RANK[y.a.format ?? ''] ?? 5) || yearOf(x.a) - yearOf(y.a) || x.i - y.i))[0].a);
}

/* ---------- sequels and prequels ---------- */
export interface Relation { id: number; name: string; year?: number; format?: string; cover?: string; kind: 'prequel' | 'sequel'; upcoming: boolean }
export interface RawEdge { relationType?: string | null; node?: { id: number; format?: string | null; episodes?: number | null; status?: string | null; seasonYear?: number | null; startDate?: { year?: number | null } | null; title?: { english?: string | null; romaji?: string | null; userPreferred?: string | null; native?: string | null } | null; coverImage?: { large?: string | null } | null } | null }
export const MAX_RELATIONS = 20;
/** The walk itself, over any way of reading a show's relation edges: away from the show by SEQUEL and PREQUEL edges
 *  (films left out), each step's direction kept, so a prequel's prequel is a prequel. Prequels newest first, then
 *  sequels oldest first. */
export async function walkRelations(rootId: number, edgesOf: (id: number) => Promise<RawEdge[]>, maxAsks = 12): Promise<Relation[]> {
  const out: Relation[] = []; const seen = new Map<number, number>([[rootId, 0]]);
  let frontier: { id: number; dir: number }[] = [{ id: rootId, dir: 0 }]; let asked = 0;
  while (frontier.length && out.length < MAX_RELATIONS && asked < maxAsks) {
    const now = frontier.slice(0, maxAsks - asked); asked += now.length;
    const batches = await Promise.all(now.map((f) => edgesOf(f.id).catch(() => [] as RawEdge[])));
    const next: { id: number; dir: number }[] = [];
    now.forEach((f, i) => {
      for (const e of batches[i]) {
        if (e.relationType !== 'PREQUEL' && e.relationType !== 'SEQUEL') continue;
        const n = e.node; if (!n || n.id == null || n.format === 'MOVIE' || seen.has(n.id)) continue;
        const dir = f.dir + (e.relationType === 'SEQUEL' ? 1 : -1); seen.set(n.id, dir);
        const name = (n.title?.english || n.title?.romaji || n.title?.userPreferred || '').trim(); if (!name) continue;
        out.push({ id: n.id, name, year: n.seasonYear ?? n.startDate?.year ?? undefined, format: n.format ?? undefined, cover: n.coverImage?.large ?? undefined, kind: dir < 0 ? 'prequel' : 'sequel', upcoming: n.status === 'NOT_YET_RELEASED' });
        next.push({ id: n.id, dir });
      }
    });
    frontier = next;
  }
  return out.slice(0, MAX_RELATIONS).sort((a, b) => (a.kind !== b.kind ? (a.kind === 'prequel' ? -1 : 1) : a.kind === 'prequel' ? (b.year ?? 0) - (a.year ?? 0) : (a.year ?? 0) - (b.year ?? 0)));
}
/* ---------- asked of AniList ---------- */
const NODE = 'id type format episodes status seasonYear startDate { year } title { english romaji userPreferred native } coverImage { large }';
const EDGES = `query ($ids: [Int]) { Page(perPage: 25) { media(id_in: $ids, type: ANIME) { id relations { edges { relationType(version: 2) node { ${NODE} relations { edges { relationType(version: 2) node { ${NODE} } } } } } } } } }`;
/** (What was read in this session, by the seasons of a page and by the search's best match alike.) */
export const readShows: Known = new Map();
/** Some shows' relations and theirs, in one request, behind what the screen asks. */
export const askShows = (signal?: AbortSignal): AskShows => async (ids) => {
  const al = await import('../anilist');
  const d = await al.gql<{ Page?: { media?: ({ id: number; relations?: { edges?: WalkEdge[] } } | null)[] } }>(EDGES, { ids }, false, false, { signal, prio: 2 });
  const got = (d.Page?.media ?? []).filter((m) => !!m).map((m) => ({ id: m!.id, edges: m!.relations?.edges ?? [] }));
  if (readShows.size > 400) readShows.clear(); for (const g of got) learn(readShows, g.id, g.edges);
  return got;
};
/** A show's sequels and prequels from AniList: two steps a request, three requests at most, and those only once the show
 *  has stood as the best match for a moment (`still`). */
export async function animeRelations(id: number, signal?: AbortSignal, still?: () => boolean): Promise<Relation[]> {
  if (still && !readShows.has(id)) { const al = await import('../anilist'); await new Promise((r) => setTimeout(r, al.scaled(1200))); if (signal?.aborted || !still()) return []; }
  const whole = await readOn(readShows, (k) => openEnds(k, id, MAX_RELATIONS), askShows(signal), 3);
  if (!whole && !readShows.has(id)) return [];
  return walkRelations(id, async (x) => (readShows.get(x) ?? []) as RawEdge[], Infinity);
}
