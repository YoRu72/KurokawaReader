// The other seasons of a show on its own page: its chain of prequels and sequels that are series (TV, short TV, web)
// — films, specials and side stories left to the relations card —, picked from the episode list's heading, each opening
// that season's page. The chain comes with the page's own request for the seasons next to it and those beside them, the
// rest two steps a request (anime/seasonWalk.ts), behind everything else; once whole it is kept for every season in it,
// so the next one opens with its row at once. A chain a failed request has cut is shown as far as it goes and not kept.
import { h } from '../ui/dom';
import * as al from '../anilist';
import type { Anime } from '../anilist';
import { askShows, readShows } from '../anime/franchise';
import { chainOf, isSeries, learn, readOn, type Known, type WalkEdge } from '../anime/seasonWalk';
import { titleOf } from './anime';

export interface Season { id: number; title: string; year?: number }
// (v2: the chains kept before could be cut ones.)
const KEY = 'kt.anime.franchise.v2'; const TTL = 7 * 864e5;
type Kept = Record<string, { at: number; chain: Season[] }>;
const kept = (): Kept => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Kept; } catch { return {}; } };
function keep(chain: Season[]): void {
  const all = kept(); const now = Date.now();
  for (const [k, v] of Object.entries(all)) if (now - v.at > TTL) delete all[k];
  for (const s of chain) all[s.id] = { at: now, chain };
  try { localStorage.removeItem('kt.anime.franchise.v1'); localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* full */ }
}
const nodeSeason = (n: NonNullable<WalkEdge['node']>): Season => {
  const x = n.title ?? {}; const year = n.seasonYear ?? n.startDate?.year ?? undefined;
  return { id: n.id, title: titleOf({ title: x.userPreferred || x.romaji || x.english || '', titleRomaji: x.romaji ?? undefined, titleEnglish: x.english ?? undefined, titleNative: x.native ?? undefined } as Anime), ...(year ? { year } : {}) };
};

/** The show's seasons in order (itself among them), or [] when it is not a series or has no other season. */
export async function franchiseOf(a: Anime, signal: AbortSignal): Promise<Season[]> {
  const k = kept()[a.id]; if (k && Date.now() - k.at < TTL && k.chain.some((s) => s.id === a.id)) return k.chain;
  if (a.id < 0 || !isSeries(a.format) || !a.relations?.some((r) => (r.relation === 'PREQUEL' || r.relation === 'SEQUEL') && isSeries(r.format))) return [];
  const known: Known = new Map(readShows);
  // (The page's further facts, already here or on their way with it: they hold two steps of the chain.)
  if (!known.has(a.id)) learn(known, a.id, await al.moreOf(a.id, { signal, prio: 2 }).then((m) => m.relations?.edges as WalkEdge[] | undefined, () => undefined));
  const whole = await readOn(known, (x) => chainOf(x, a.id).open, askShows(signal), 6);
  if (signal.aborted) return [];
  const c = chainOf(known, a.id); const self: Season = { id: a.id, title: titleOf(a), ...(a.seasonYear ? { year: a.seasonYear } : {}) };
  const chain = [...c.before.map(nodeSeason), self, ...c.after.map(nodeSeason)];
  if (chain.length < 2) return []; if (whole) keep(chain);
  return chain;
}
