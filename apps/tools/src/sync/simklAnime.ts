// An anime episode watched in the anime section, told to Simkl too (the profile signed in there with «Send what I
// watch» on): by the show's MAL and AniList ids — the anime section has no IMDb ids, and Simkl knows anime by these.
// Each episode once (a second watch sends nothing); out of reach: kept and sent with the next one. Loaded only after
// an episode is watched (anime/progress.ts), never at start.
import { state } from './store';
import { simklIn, simklAnimeWatched } from './extra';

const SENT = 'kt.tmp.simklAnimeSent'; const WAIT = 'kt.tmp.simklAnimeWait';
type Wait = { id: number; ep: number; at: number };
const read = <T>(k: string, d: T): T => { try { return (JSON.parse(localStorage.getItem(k) ?? 'null') as T) ?? d; } catch { return d; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full */ } };
/** (Tests: the MAL id looked up another way.) */
let malOf = async (anilistId: number): Promise<number | undefined> => { try { return (await (await import('../anilist')).media(anilistId)).idMal ?? undefined; } catch { return undefined; } };
export function setMalOf(f: (id: number) => Promise<number | undefined>): void { malOf = f; }

export async function sendAnimeWatched(anilistId: number, episode: number, at = Date.now()): Promise<'sent' | 'kept' | 'off' | 'once'> {
  if (!simklIn() || !state('simkl').prefs.history) return 'off';
  const k = `${anilistId}:${episode}`; const sent = read<string[]>(SENT, []);
  const wait = read<Wait[]>(WAIT, []).filter((x) => `${x.id}:${x.ep}` !== k);
  if (sent.includes(k)) return 'once';
  const todo = [...wait, { id: anilistId, ep: episode, at }];
  for (let i = 0; i < todo.length; i++) {
    const x = todo[i];
    try { await simklAnimeWatched({ anilist: x.id, mal: await malOf(x.id) }, x.ep, x.at); sent.push(`${x.id}:${x.ep}`); }
    catch { write(WAIT, todo.slice(i).slice(-50)); write(SENT, sent.slice(-500)); return 'kept'; }
  }
  write(WAIT, []); write(SENT, sent.slice(-500)); return 'sent';
}
