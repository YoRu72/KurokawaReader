// The last good answer of each Anime list (a season, the schedule, a status of the user's list, Discover, a search):
// shown at once the next time that list is opened — marked as being refreshed — and replaced when the new answer
// arrives, so a slow or failing catalogue never leaves an empty screen where something older is known. Kept on the
// device (kt.cache.*: not in the settings backup), each list under its own key with a small index beside them, so a
// read or a write touches one list only (no big blob parsed and written again on every call); read once a session
// into memory. At most MAX_LISTS lists and about MAX_CHARS characters in all; one list over MAX_ONE is not kept.
const OLD_KEY = 'kt.cache.animeLists';
const IDX_KEY = 'kt.cache.animeIdx';
const PREFIX = 'kt.cache.animeList.';
export const MAX_LISTS = 16; const GROUPS: [string, number][] = [['search:', 4]]; export const MAX_CHARS = 600000; export const MAX_ONE = 250000;
type Entry = { at: number; v: unknown };
type Index = Record<string, { at: number; n: number }>;
const mem = new Map<string, Entry | null>();
let idx: Index | null = null;
const store = (): Storage | null => { try { return localStorage; } catch { return null; } };
function index(): Index {
  if (idx) return idx;
  const ls = store(); idx = {};
  try { const x = JSON.parse(ls?.getItem(IDX_KEY) ?? '{}') as Index; if (x && typeof x === 'object' && !Array.isArray(x)) idx = x; } catch { /* none */ }
  // (The lists kept by the build before, all in one blob: moved once into their own keys.)
  try {
    const old = ls?.getItem(OLD_KEY);
    if (old) {
      const all = JSON.parse(old) as Record<string, Entry>;
      if (all && typeof all === 'object') for (const [k, e] of Object.entries(all)) { if (!e || typeof e.at !== 'number' || e.v === undefined) continue; try { const text = JSON.stringify(e); ls!.setItem(PREFIX + k, text); idx[k] = { at: e.at, n: text.length }; } catch { /* full */ } }
      ls!.removeItem(OLD_KEY); saveIndex();
    }
  } catch { try { ls?.removeItem(OLD_KEY); } catch { /* none */ } }
  return idx;
}
function saveIndex(): void { try { store()?.setItem(IDX_KEY, JSON.stringify(idx ?? {})); } catch { /* full */ } }
/** The list kept under this name, and when (ms). */
export function cached<T>(key: string): { at: number; v: T } | null {
  if (mem.has(key)) return (mem.get(key) as { at: number; v: T } | null) ?? null;
  if (!(key in index())) { mem.set(key, null); return null; }
  let e: Entry | null = null;
  try { const x = JSON.parse(store()?.getItem(PREFIX + key) ?? 'null') as Entry | null; if (x && typeof x.at === 'number' && x.v !== undefined) e = x; } catch { /* unreadable: none */ }
  mem.set(key, e); return e as { at: number; v: T } | null;
}
/** Keeps a list (the oldest ones are let go to stay under the caps). */
export function keep(key: string, v: unknown): void {
  const e: Entry = { at: Date.now(), v }; let text: string; try { text = JSON.stringify(e); } catch { return; }
  if (!text || text.length > MAX_ONE) return;
  const ix = index(); const ls = store(); mem.set(key, e); ix[key] = { at: e.at, n: text.length };
  // (Searches by filters are kept too, but at most a few, so browsing never pushes out the season or Discover.)
  for (const [pre, max] of GROUPS) if (key.startsWith(pre)) { const ks = Object.keys(ix).filter((k) => k.startsWith(pre) && k !== key).sort((x, y) => ix[y].at - ix[x].at); for (const o of ks.slice(max - 1)) { delete ix[o]; mem.delete(o); try { ls?.removeItem(PREFIX + o); } catch { /* none */ } } }
  const total = (): number => Object.values(ix).reduce((n, x) => n + (x?.n ?? 0), 0);
  while (Object.keys(ix).length > MAX_LISTS || (total() > MAX_CHARS && Object.keys(ix).length > 1)) {
    const o = Object.keys(ix).filter((k) => k !== key).sort((a, b) => ix[a].at - ix[b].at)[0]; if (!o) break;
    delete ix[o]; mem.delete(o); try { ls?.removeItem(PREFIX + o); } catch { /* none */ }
  }
  try { ls?.setItem(PREFIX + key, text); } catch { delete ix[key]; /* full: the list is still kept for this session */ }
  saveIndex();
}
export function forget(): void {
  const ls = store(); const ix = index();
  for (const k of Object.keys(ix)) { try { ls?.removeItem(PREFIX + k); } catch { /* none */ } }
  idx = {}; mem.clear(); try { ls?.removeItem(IDX_KEY); ls?.removeItem(OLD_KEY); } catch { /* none */ }
}
