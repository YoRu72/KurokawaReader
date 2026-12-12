// What a show remembers about its subtitles (S1): the language last chosen and whether they were turned off in the
// subtitles menu — carried to the next episode. Keyed by subPacks.showKey; the 200 most recent shows kept.
// (T is a moment's toggle: it never writes here — see subToggle.ts.)
export interface ShowSubMem { subLang?: string; subsOff?: boolean; at: number }
const KEY = 'kt.player.shows.v1'; const MAX = 200;
let cache: Record<string, ShowSubMem> | null = null;
function store(): Record<string, ShowSubMem> {
  if (cache) return cache;
  try { cache = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, ShowSubMem>; } catch { cache = {}; }
  return cache;
}
export function readShow(key: string | undefined | null): ShowSubMem | null { return key ? store()[key] ?? null : null; }
export function writeShow(key: string | undefined | null, patch: Partial<Omit<ShowSubMem, 'at'>>): void {
  if (!key) return; const s = store(); s[key] = { ...(s[key] ?? { at: 0 }), ...patch, at: Date.now() };
  const all = Object.entries(s); if (all.length > MAX) cache = Object.fromEntries(all.sort((a, b) => b[1].at - a[1].at).slice(0, MAX));
  try { localStorage.setItem(KEY, JSON.stringify(cache ?? s)); } catch { /* full */ }
}
/** (Tests, and «forget this show».) */
export function clearShow(key: string): void { const s = store(); delete s[key]; try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* */ } }
