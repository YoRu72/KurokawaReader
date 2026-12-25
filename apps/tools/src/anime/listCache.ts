// The last good answer of each Anime list (a season, the schedule, a status of the user's list, Discover, a search):
// shown at once the next time that list is opened — marked as being refreshed — and replaced when the new answer
// arrives, so a slow or failing catalogue never leaves an empty screen where something older is known. The lists are
// kept in IndexedDB (anime/idbCache.ts: no few-MB cap as localStorage has), read into memory once a session (`ready`,
// before the first list is drawn, so that paint is still from memory, in the first frame); a small index — each list's
// time and size — stays in localStorage (kt.cache.*: not in the settings backup), read at once. At most MAX_LISTS lists
// and about MAX_CHARS characters in all; one list over MAX_ONE is not kept. Signed in with another account, the lists
// of the one before are let go (Discover's public rows stay: its marks are taken off where it is shown).
import { idbCacheAll, idbCacheSet, idbCacheDelete, idbCacheClear, evictLocalPrefix } from './idbCache';
const OLD_KEY = 'kt.cache.animeLists';
const IDX_KEY = 'kt.cache.animeIdx';
const PREFIX = 'kt.cache.animeList.';
const UID_KEY = 'kt.cache.animeUid';
export const MAX_LISTS = 40; const GROUPS: [string, number][] = [['search:', 4]]; export const MAX_CHARS = 8000000; export const MAX_ONE = 2000000;
type Entry = { at: number; v: unknown };
type Index = Record<string, { at: number; n: number }>;
const mem = new Map<string, unknown>();
let idx: Index | null = null;
const store = (): Storage | null => { try { return localStorage; } catch { return null; } };
function index(): Index {
  if (idx) return idx;
  const ls = store(); const ix: Index = idx = {};
  try { const x = JSON.parse(ls?.getItem(IDX_KEY) ?? '{}') as Index; if (x && typeof x === 'object' && !Array.isArray(x)) Object.assign(ix, x); } catch { /* none */ }
  // (The lists kept in localStorage by the builds before — one blob, then a key each —: moved once into memory and the
  // IndexedDB store, and taken off localStorage.)
  const move = (k: string, e: Entry | null | undefined): void => {
    if (!e || typeof e.at !== 'number' || e.v === undefined) { delete ix[k]; return; }
    let n = 0; try { n = JSON.stringify(e.v).length; } catch { delete ix[k]; return; }
    mem.set(k, e.v); ix[k] = { at: e.at, n }; void idbCacheSet(k, { at: e.at, data: e.v });
  };
  try { const old = ls?.getItem(OLD_KEY); if (old) { const all = JSON.parse(old) as Record<string, Entry>; if (all && typeof all === 'object') for (const [k, e] of Object.entries(all)) move(k, e); } } catch { /* unreadable: none */ }
  for (const k of Object.keys(ix)) {
    let s: string | null = null; try { s = ls?.getItem(PREFIX + k) ?? null; } catch { /* none */ } if (s === null) continue;
    try { move(k, JSON.parse(s) as Entry); } catch { delete ix[k]; } try { ls?.removeItem(PREFIX + k); } catch { /* none */ }
  }
  try { ls?.removeItem(OLD_KEY); } catch { /* none */ } evictLocalPrefix(PREFIX);
  saveIndex();
  return ix;
}
function saveIndex(): void { try { store()?.setItem(IDX_KEY, JSON.stringify(idx ?? {})); } catch { /* full */ } }
const drop = (k: string): void => { delete index()[k]; mem.delete(k); void idbCacheDelete(k); };
const account = (): string => { try { return String((JSON.parse(store()?.getItem('kt.anilist.user') ?? 'null') as { id?: number } | null)?.id ?? 0); } catch { return '0'; } };
/** The kept lists are waited for this long (ms): well past a slow phone's cold start, whose kept lists would else be
 *  passed over — offline, for an error. */
const READY_MS = 4000;
let warming: Promise<void> | null = null; let warm = false;
/** Another account than the lists were kept for: its lists let go, Discover's public rows kept. */
function ownOnly(): void {
  const u = account(); let was: string | null = null; try { was = store()?.getItem(UID_KEY) ?? null; } catch { /* none */ }
  if (was !== null && was !== u) { for (const k of Object.keys(index())) if (!k.startsWith('discover:')) drop(k); saveIndex(); }
  try { store()?.setItem(UID_KEY, u); } catch { /* none */ }
}
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('kt-al-account', ownOnly);
/** What the store kept, into memory; false when it could not be read — the index then stays as it is: the lists are
 *  there, only not to be had now. */
async function readAll(): Promise<boolean> {
  const all = await idbCacheAll().catch(() => null); if (!all) return false; const ix = index();
  for (const [k, e] of all) { if (!(k in ix)) { void idbCacheDelete(k); continue; } if (!mem.has(k) && e && e.data !== undefined) mem.set(k, e.data); }
  for (const k of Object.keys(ix)) if (!mem.has(k)) delete ix[k];
  saveIndex(); return true;
}
/** The store asked again a little later, three times. */
const again = (n = 0): void => { if (n < 3) setTimeout(() => { void readAll().then((ok) => { if (!ok) again(n + 1); }); }, 6000 * (n + 1)); };
/** The kept lists read into memory (once a session); resolves at once after. A list is drawn from memory only. */
export function ready(): Promise<void> {
  warming ??= (async () => {
    index(); ownOnly();
    const read = readAll().then((ok) => { if (!ok) again(); });
    // (A store that never answers — held by another window, a full disk — must not hold every list of the section on its
    // placeholders: the lists are then asked for, and what it kept is taken in if it comes later.)
    let tm: ReturnType<typeof setTimeout> | undefined; await Promise.race([read, new Promise<void>((r) => { tm = setTimeout(r, READY_MS); })]); clearTimeout(tm);
  })().catch(() => undefined).finally(() => { warm = true; });
  return warming;
}
/** Whether the kept lists are in memory (`ready` done). */
export const warmed = (): boolean => warm;
/** The list kept under this name, and when (ms). */
export function cached<T>(key: string): { at: number; v: T } | null {
  const i = index()[key]; if (!i || !mem.has(key)) return null;
  return { at: i.at, v: mem.get(key) as T };
}
/** Keeps a list (the oldest ones are let go to stay under the caps). */
export function keep(key: string, v: unknown): void {
  const at = Date.now(); let n: number; try { n = JSON.stringify(v)?.length ?? 0; } catch { return; }
  if (!n || n > MAX_ONE) return;
  const ix = index(); mem.set(key, v); ix[key] = { at, n };
  // (Searches by filters are kept too, but at most a few, so browsing never pushes out the season or Discover.)
  for (const [pre, max] of GROUPS) if (key.startsWith(pre)) { const ks = Object.keys(ix).filter((k) => k.startsWith(pre) && k !== key).sort((x, y) => ix[y].at - ix[x].at); for (const o of ks.slice(max - 1)) drop(o); }
  const total = (): number => Object.values(ix).reduce((s, x) => s + (x?.n ?? 0), 0);
  while (Object.keys(ix).length > MAX_LISTS || (total() > MAX_CHARS && Object.keys(ix).length > 1)) {
    const o = Object.keys(ix).filter((k) => k !== key).sort((a, b) => ix[a].at - ix[b].at)[0]; if (!o) break; drop(o);
  }
  void idbCacheSet(key, { at, data: v });
  saveIndex();
}
/** What is kept under this name put right, as old as it is: that is no new answer. */
export function amend(key: string, v: unknown): void {
  const i = index()[key]; if (!i) return; let n = 0; try { n = JSON.stringify(v)?.length ?? 0; } catch { return; } mem.set(key, v); index()[key] = { at: i.at, n }; void idbCacheSet(key, { at: i.at, data: v }); saveIndex();
}
/** The names of the lists that begin so. */
export const names = (prefix: string): string[] => Object.keys(index()).filter((k) => k.startsWith(prefix));
export function forget(): void {
  const ls = store(); idx = {}; mem.clear(); void idbCacheClear();
  try { ls?.removeItem(IDX_KEY); ls?.removeItem(OLD_KEY); } catch { /* none */ } evictLocalPrefix(PREFIX);
}

/* ---- how long a kept list is new enough to be shown again without asking (Tools 0.26.7) ---- */
// (Coming back to a tab a little later shows what it had, with no request and no mark; past the window it is shown at
// once and refreshed in the background. The user's own list is short-lived, and is made old by every change he saves.)
const WINDOW: [string, number][] = [['season:', 30 * 60000], ['discover:', 30 * 60000], ['studio:', 30 * 60000], ['search:', 30 * 60000], ['schedule:', 10 * 60000], ['list:', 5 * 60000], ['foryou:', 24 * 3600e3]];
const staleAt = new Map<string, number>();
/** The window a list of this name stays new in (ms). */
export const freshFor = (key: string): number => (WINDOW.find(([p]) => key.startsWith(p))?.[1] ?? 15 * 60000);
/** Whether the list kept under this name is new enough to show without asking again. */
export function fresh(key: string, now = Date.now()): boolean {
  const e = cached(key); if (!e) return false;
  for (const [p, at] of staleAt) if (key.startsWith(p) && e.at <= at) return false;
  return now - e.at >= 0 && now - e.at < freshFor(key);
}
/** Every list whose name starts so is asked again the next time it is opened (a change the user saved). */
export function stale(prefix: string): void { staleAt.set(prefix, Date.now()); }
