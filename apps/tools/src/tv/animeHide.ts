// «Keep anime out of TV & Movies» (the anime tab has its own): which catalogue titles look like anime — the anime genre,
// or animation from Japan —, and for an animated title whose catalogue entry does not say where it is from, its page
// asked once (six at a time, after the rows are drawn) and the answer kept: anime for good, not anime for 14 days (a
// day when the title had no page). Off by default; the profile's switch (library/homeLayout.ts hideAnime).
import { layout } from '../library/homeLayout';

const YES = 'kt.tv.animeIds'; const NO = 'kt.tv.notAnime';
const NO_DAYS = 14 * 864e5; const NO_PAGE = 864e5; const NO_MAX = 1500; const YES_MAX = 4000; const AT_ONCE = 6; const BUDGET = 24;
type Look = { id?: string; type?: string; genres?: string[]; country?: string };

export const hideAnimeOn = (): boolean => !!layout().hideAnime;
const read = <T>(k: string, d: T): T => { try { return (JSON.parse(localStorage.getItem(k) ?? 'null') as T) ?? d; } catch { return d; } };
let yes: Set<string> | null = null; let no: Map<string, number> | null = null;
const yesSet = (): Set<string> => (yes ??= new Set(read<string[]>(YES, []).filter((x) => typeof x === 'string')));
const noMap = (): Map<string, number> => { if (!no) { const now = Date.now(); no = new Map(Object.entries(read<Record<string, number>>(NO, {})).filter(([, until]) => typeof until === 'number' && until > now)); } return no; };
const save = () => { try { localStorage.setItem(YES, JSON.stringify([...yesSet()].slice(-YES_MAX))); localStorage.setItem(NO, JSON.stringify(Object.fromEntries([...noMap()].sort((a, b) => a[1] - b[1]).slice(-NO_MAX)))); } catch { /* full */ } };

const animated = (m: Look): boolean => (m.genres ?? []).some((g) => /^(animation|anime)$/i.test(g));
const fromJapan = (m: Look): boolean => { const c = (m.country ?? '').split(',')[0].trim().toLowerCase(); return c.includes('japan') || c === 'jp' || c === 'jpn'; };
/** What the title's own data says: the anime genre, animation from Japan, an anime catalogue's id, or found so before. */
export function looksAnime(m: Look): boolean {
  if (/^(kitsu|mal|anilist|anidb):/.test(m.id ?? '')) return true;
  if ((m.genres ?? []).some((g) => g.toLowerCase() === 'anime')) return true;
  if (animated(m) && fromJapan(m)) return true;
  return !!m.id && yesSet().has(m.id);
}
/** The rows' titles with those that look like anime taken out (the switch off: as they are). */
export const withoutAnime = <T extends Look>(ms: T[]): T[] => (hideAnimeOn() ? ms.filter((m) => !looksAnime(m)) : ms);

const asking = new Set<string>();
/** Animated titles whose entry has no country: each one's page asked (`meta`), what it says kept; `found` is told when
 *  any turned out to be anime (the rows are then drawn again). Nothing when the switch is off. */
export async function detect(ms: Look[], meta: (type: 'movie' | 'series', id: string) => Promise<Look>, found: () => void): Promise<void> {
  if (!hideAnimeOn()) return;
  const now = Date.now();
  const todo = ms.filter((m) => m.id && /^tt\d+$/.test(m.id) && animated(m) && !looksAnime(m) && !(m.country ?? '').trim() && !yesSet().has(m.id) && (noMap().get(m.id) ?? 0) <= now && !asking.has(m.id)).slice(0, BUDGET);
  if (!todo.length) return;
  for (const m of todo) asking.add(m.id!);
  let any = false; let next = 0;
  const one = async () => {
    for (;;) {
      const m = todo[next++]; if (!m) return; const id = m.id!;
      try { const x = await meta(m.type === 'movie' ? 'movie' : 'series', id); if (looksAnime({ ...x, id: undefined })) { yesSet().add(id); any = true; } else noMap().set(id, Date.now() + NO_DAYS); }
      catch { noMap().set(id, Date.now() + NO_PAGE); }
      finally { asking.delete(id); }
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, todo.length) }, one));
  save(); if (any) found();
}
/** For the tests: what is kept forgotten. */
export function forgetDetected(): void { yes = null; no = null; }
