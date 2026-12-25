// Kitsu, asked only when nobody else named the magazine: it knows a few that MangaUpdates does not, and its mark for adults
// counts like everybody's.
import type { Net } from '../anilist';
import { kept, makeCatalogue, queueOf } from './catalogue';
import { dayOf, marked } from './facts';
import { byNumber, tieOf, type Known } from './moreTie';
import type { WorkFacts } from './types';

export const ktApi = makeCatalogue('Kitsu', 'https://kitsu.io/api/edge', queueOf('Kitsu', 40, 2, 1), 'application/vnd.api+json');
export interface KtManga { id: string; names: string[]; age?: string; magazine?: string; from?: string; to?: string; kind?: string }
interface Raw { id?: string; attributes?: { titles?: Record<string, string | null> | null; canonicalTitle?: string | null; ageRating?: string | null; serialization?: string | null; startDate?: string | null; endDate?: string | null; subtype?: string | null; mangaType?: string | null } | null }
const small = (r: Raw | null | undefined): KtManga | null => { const a = r?.attributes; return !r?.id || !a ? null : { id: r.id, names: [...new Set([...Object.values(a.titles ?? {}), a.canonicalTitle].filter((x): x is string => !!x?.trim()))], ...(a.ageRating ? { age: a.ageRating } : {}), ...(a.serialization?.trim() ? { magazine: a.serialization.trim() } : {}), ...(a.startDate ? { from: a.startDate } : {}), ...(a.endDate ? { to: a.endDate } : {}), ...(a.subtype ?? a.mangaType ? { kind: a.subtype ?? a.mangaType! } : {}) }; };
/** (The link other catalogues give is its number, or the name in its address.) */
export const ktById = (id: string, net?: Net): Promise<KtManga | null> => kept(`kt:m:${id}`, 30, async () => (/^\d+$/.test(id) ? small((await ktApi.get<{ data?: Raw }>(`/manga/${id}`, [], net))?.data) : small((await ktApi.get<{ data?: Raw[] }>('/manga', [['filter[slug]', id]], net))?.data?.[0])), { quiet: net?.quiet });
/** (It names nobody who made it: only its number and a name tie it. A day it has is mostly the first of a month it guessed.) */
export function ktFacts(m: KtManga, k: Known): WorkFacts | null {
  if (!byNumber(k, { names: m.names, makers: [], novel: m.kind === 'novel', fan: m.kind === 'doujin' })) return null; const adult = m.age === 'R18'; const day = (d: string | undefined): string | undefined => (d && !/-01$/.test(d) ? dayOf(d) : undefined);
  return marked({ from: 'kt', at: `kt:${m.id}`, tie: tieOf(k.w), full: true, ids: { kt: m.id }, titles: [], authors: [], synopses: [], ...(m.magazine ? { magazines: [m.magazine] } : {}), ...(adult ? { adult: true, rating: 'explicit' as const } : {}), began: day(m.from), ended: day(m.to) }, []);
}
