// The other seasons of a show on its own page: its chain of prequels and sequels that are series (TV, short TV, web)
// — films, specials and side stories left to the relations card —, one row of chips in the episode card, each opening
// that season's page. The chain is walked once, behind the page (AniList asked at the lowest priority), and kept for
// every season in it so the next one opens with its row at once.
import { h } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { navigate } from '../router';
import * as al from '../anilist';
import type { Anime } from '../anilist';
import { titleOf } from './anime';

export interface Season { id: number; title: string; year?: number }
const KEY = 'kt.anime.franchise.v1'; const TTL = 7 * 864e5; const MAX = 8;
const SERIES = ['TV', 'TV_SHORT', 'ONA'];
type Kept = Record<string, { at: number; chain: Season[] }>;
const kept = (): Kept => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Kept; } catch { return {}; } };
function keep(chain: Season[]): void {
  const all = kept(); const now = Date.now();
  for (const [k, v] of Object.entries(all)) if (now - v.at > TTL) delete all[k];
  for (const s of chain) all[s.id] = { at: now, chain };
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* full */ }
}
const linkOf = (a: Anime, rel: 'PREQUEL' | 'SEQUEL') => a.relations?.find((r) => r.relation === rel && SERIES.includes(r.format ?? ''));
const seasonOf = (a: Anime): Season => ({ id: a.id, title: titleOf(a), ...(a.seasonYear ? { year: a.seasonYear } : {}) });

/** The show's seasons in order (itself among them), or [] when it is not a series or has no other season. */
export async function franchiseOf(a: Anime, signal: AbortSignal): Promise<Season[]> {
  const k = kept()[a.id]; if (k && Date.now() - k.at < TTL && k.chain.some((s) => s.id === a.id)) return k.chain;
  if (!SERIES.includes(a.format ?? '') || (!linkOf(a, 'PREQUEL') && !linkOf(a, 'SEQUEL'))) return [];
  const seen = new Set([a.id]); const before: Season[] = []; const after: Season[] = [];
  const walk = async (rel: 'PREQUEL' | 'SEQUEL', into: Season[], front: boolean) => {
    let cur = a;
    for (let i = 0; i < MAX && !signal.aborted; i++) {
      const l = linkOf(cur, rel); if (!l || seen.has(l.id)) break; seen.add(l.id);
      try { cur = await al.media(l.id, { signal, prio: 2 }); } catch { break; }
      if (front) into.unshift(seasonOf(cur)); else into.push(seasonOf(cur));
    }
  };
  await walk('PREQUEL', before, true); await walk('SEQUEL', after, false);
  if (signal.aborted) return [];
  const chain = [...before, seasonOf(a), ...after];
  if (chain.length > 1) keep(chain);
  return chain.length > 1 ? chain : [];
}

/** The seasons' row: «Season n» on each chip, its title beside; the one shown marked. */
export function franchiseRow(chain: Season[], current: number): HTMLElement {
  return h('div', { class: 'ep-franchise' }, h('span', { class: 'label' }, t('franchiseSeasons')),
    h('div', { class: 'chip-row ep-franchise-row', role: 'tablist', 'aria-label': t('franchiseSeasonsHint') }, ...chain.map((s, i) => {
      const on = s.id === current;
      return h('button', { type: 'button', role: 'tab', 'aria-selected': String(on), class: 'chip ep-season' + (on ? ' on' : ''), dataset: { id: String(s.id) }, title: s.title, onclick: () => { if (!on) navigate(`/anime/${s.id}`); } },
        h('b', null, t('tvSeasonN', { n: localDigits(i + 1) })), h('small', { dir: 'auto' }, s.year ? `${s.title} · ${localDigits(s.year)}` : s.title));
    })));
}
