// MangaUpdates, asked about one work by its number there: the magazine and the house it was published in, which no other
// catalogue has in full, and what it says of its age. Its own words ask for sensible use: one question for a work, and the
// answer is kept a month.
import type { Net } from '../anilist';
import { kept, makeCatalogue, queueOf } from './catalogue';
import { houses, marked } from './facts';
import { byNumber, tieOf, type Known } from './moreTie';
import { ratingOfWords, forAdults } from './rated';
import type { WorkFacts } from './types';

/** (Its people — personAbout.ts — are asked for in the same line.) */
export const muApi = makeCatalogue('MangaUpdates', 'https://api.mangaupdates.com/v1', queueOf('MangaUpdates', 40, 3, 1));
/** «xfuhued» in its addresses is 72792030757 for its API. (Its oldest numbers, four or five digits, are gone.) */
export function muNumber(mu: string | undefined): number | null { const s = mu?.trim().toLowerCase() ?? ''; const n = /^\d{10,14}$/.test(s) ? Number(s) : /^(?=.*[a-z])[0-9a-z]{5,9}$/.test(s) ? parseInt(s, 36) : 0; return n > 0 ? n : null; }

/** What is kept of an answer. */
export interface MuSeries { id: number; title?: string; type?: string; year?: number; genres: string[]; names: string[]; text?: string; makers: { id?: number; name: string }[]; houses: string[]; magazines: string[] }
interface Raw { series_id?: number; title?: string | null; type?: string | null; year?: string | number | null; genres?: { genre?: string | null }[] | null; associated?: { title?: string | null }[] | null; description?: string | null; authors?: { name?: string | null; author_id?: number | null; type?: string | null }[] | null; publishers?: { publisher_name?: string | null; type?: string | null }[] | null; publications?: { publication_name?: string | null }[] | null }
const words = (l: (string | null | undefined)[]): string[] => [...new Set(l.map((x) => x?.trim()).filter((x): x is string => !!x))];
export const muSmall = (r: Raw): MuSeries => ({
  id: Number(r.series_id), ...(r.title ? { title: r.title } : {}), ...(r.type ? { type: r.type } : {}), ...(Number.parseInt(String(r.year), 10) > 0 ? { year: Number.parseInt(String(r.year), 10) } : {}), genres: words((r.genres ?? []).map((g) => g.genre)), names: words((r.associated ?? []).map((a) => a.title)).slice(0, 40), ...(r.description ? { text: r.description } : {}),
  makers: [...new Map((r.authors ?? []).filter((a) => a.name?.trim()).map((a) => [a.author_id ?? a.name!, { ...(a.author_id ? { id: a.author_id } : {}), name: a.name!.trim() }])).values()], houses: houses((r.publishers ?? []).map((p) => ({ name: p.publisher_name, type: p.type }))), magazines: words((r.publications ?? []).map((p) => p.publication_name)),
});
export const muById = (n: number, net?: Net): Promise<MuSeries | null> => kept(`mu:s:${n}`, 30, async () => { const r = await muApi.get<Raw>(`/series/${n}`, [], net); return r?.series_id ? muSmall(r) : null; }, { quiet: net?.quiet });

/** What it says of the work; null when its entry is another's. (Its names only prove that: MangaBaka has them too. That it
 *  says nothing of its age is not «for everybody».) */
export function muFacts(s: MuSeries, k: Known): WorkFacts | null {
  if (!byNumber(k, { names: [s.title, ...s.names], makers: s.makers.map((m) => m.name), novel: s.type === 'Novel', fan: s.type === 'Doujinshi' })) return null; const adult = forAdults(ratingOfWords(s.genres));
  return marked({
    from: 'mu', at: `mu:${s.id.toString(36)}`, tie: tieOf(k.w), full: true, ids: { mu: s.id.toString(36) }, titles: [],
    authors: s.makers.map((m) => m.name), synopses: [], magazines: s.magazines, publishers: s.houses, ...(adult ? { adult: true, rating: ratingOfWords(s.genres) } : {}), year: s.year,
  }, s.genres);
}
