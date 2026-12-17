// The genres a profile picked at the first start (ui/onboard.ts), its taste before it has watched anything: they seed
// «Picked for you» in TV & Movies (tv/extras.ts pickedForYou) and the Anime season guide's «For you» order
// (anime/guide.ts taste) for someone not signed in to AniList. Kept per profile, five at most.
import { pk } from '../library/profiles';

export const TASTE_MAX = 5;
export function tastePicks(): string[] {
  try { const v: unknown = JSON.parse(localStorage.getItem(pk('kt.taste.genres')) ?? '[]'); return Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 40))].slice(0, TASTE_MAX) : []; } catch { return []; }
}
export function setTastePicks(g: string[]): void { try { localStorage.setItem(pk('kt.taste.genres'), JSON.stringify([...new Set(g)].slice(0, TASTE_MAX))); } catch { /* full or private */ } }
/** AniList's name for a Cinemeta genre (its «Sport» is AniList's «Sports»; the others that both have are spelt alike). */
export const anilistGenre = (g: string): string => (g === 'Sport' ? 'Sports' : g);
