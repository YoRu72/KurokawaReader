// localStorage running full: a write that hits the quota frees the caches that can be fetched again (largest first)
// and is tried again, so a setting is never silently lost; a critical key that still does not fit is kept in memory
// and tried once more when the app is hidden or closed. The idle pass at start (proactiveStorageCleanup) drops caches
// grown too large before the quota is met. Loaded only when needed: never at start.

/** Caches kept whole under one key: fetched again when missing. */
const PRUNABLE_EXACT = new Set<string>(['kt.anime.art', 'kt.anime.epart', 'kt.anime.fillers', 'kt.tv.art', 'kt.fontNet.cache']);
/** kt.cache.* is never in the settings backup: answers kept to show something at once. */
const PRUNABLE_PREFIXES = ['kt.cache.'];
/** Under a cache prefix but not caches: the ids of backgrounds whose files still wait to be removed, and the index of
 *  the covers the user chose for shows. */
const NEVER = new Set<string>(['kt.cache.bgTrash', 'kt.cache.animeCovers']);

export function isPrunable(key: string): boolean {
  if (NEVER.has(key)) return false;
  return PRUNABLE_EXACT.has(key) || PRUNABLE_PREFIXES.some((p) => key.startsWith(p));
}

const ls = (): Storage | null => { try { return localStorage; } catch { return null; } };

/** Every localStorage key with its size in characters (key and value), largest first. */
export function localSizes(only?: (key: string) => boolean): { key: string; size: number }[] {
  const s = ls(); const out: { key: string; size: number }[] = []; if (!s) return out;
  for (let i = 0; i < s.length; i++) {
    const key = s.key(i); if (!key || (only && !only(key))) continue;
    const v = s.getItem(key); if (v != null) out.push({ key, size: v.length + key.length });
  }
  return out.sort((a, b) => b.size - a.size);
}

export function isQuotaError(e: unknown): boolean {
  const x = e as { name?: string; code?: number } | null;
  return !!x && (x.name === 'QuotaExceededError' || x.name === 'NS_ERROR_DOM_QUOTA_REACHED' || x.code === 22 || x.code === 1014);
}

function pruneOne(key: string): number {
  try { const cur = localStorage.getItem(key); if (cur == null) return 0; localStorage.removeItem(key); return cur.length + key.length; } catch { return 0; }
}

/** localStorage.setItem that, on a full store, frees caches one by one and tries again; false when it still does not
 *  fit (or storage is not there at all: private mode). Errors other than the quota's are not thrown either. */
export function setItemWithRecovery(key: string, value: string): boolean {
  const s = ls(); if (!s) return false;
  const tryOnce = (): boolean | null => { try { s.setItem(key, value); return true; } catch (e) { return isQuotaError(e) ? null : false; } };
  const first = tryOnce(); if (first !== null) return first;
  for (const { key: k } of localSizes(isPrunable)) {
    if (k === key) continue;
    pruneOne(k);
    const r = tryOnce(); if (r !== null) return r;
  }
  // (Replacing a value can still fail at the edge: the WebView reserves the new value before letting the old one go.
  // The old one taken off first, put back when the new one does not fit.)
  let prev: string | null = null;
  try { prev = s.getItem(key); } catch { prev = null; }
  if (prev != null) {
    try { s.removeItem(key); s.setItem(key, value); return true; } catch { try { s.setItem(key, prev); } catch { console.error(`[storage] could not restore "${key}"`); } }
  }
  console.warn(`[storage] giving up on "${key}" after freeing every cache`);
  return false;
}

/** Every refetchable cache in localStorage removed: what was freed (characters) and which keys. */
export function freeStorageSpace(): { freed: number; pruned: string[] } {
  let freed = 0; const pruned: string[] = [];
  for (const { key } of localSizes(isPrunable)) { const n = pruneOne(key); if (n > 0) { freed += n; pruned.push(key); } }
  return { freed, pruned };
}

const pending = new Map<string, string>();
let bound = false;
/** A key that must not be lost (the settings, a sign-in): written with recovery, else kept and tried again when the
 *  app is hidden or closed. */
export function persistCritical(key: string, value: string): boolean {
  if (!bound && typeof window !== 'undefined') {
    bound = true;
    const flush = () => { for (const [k, v] of pending) if (setItemWithRecovery(k, v)) pending.delete(k); };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
    window.addEventListener('pagehide', flush);
  }
  const ok = setItemWithRecovery(key, value);
  if (ok) pending.delete(key); else pending.set(key, value);
  return ok;
}
/** How many critical writes still wait (the tests). */
export const pendingCritical = (): number => pending.size;

/** One cache over this is dropped at the idle pass (it is rebuilt smaller as it is used). */
export const PER_KEY_MAX = 256 * 1024;
/** All the caches over this: every one dropped. */
export const TOTAL_MAX = 3.5 * 1024 * 1024;
/** The site's storage this full (of its quota): the caches dropped and the IndexedDB caches trimmed hard. */
export const NEAR_QUOTA = 0.85;

/** The idle pass after start: caches grown too large dropped; near the quota, all of them, and the kept metadata
 *  trimmed to half its cap. What it did, for the tests. */
export async function proactiveStorageCleanup(): Promise<{ pruned: number; near: boolean }> {
  let pruned = 0; let total = 0;
  for (const { key, size } of localSizes(isPrunable)) { total += size; if (size > PER_KEY_MAX && pruneOne(key)) pruned++; }
  if (total > TOTAL_MAX) pruned += freeStorageSpace().pruned.length;
  let near = false;
  try { const e = await navigator.storage?.estimate?.(); near = !!e && !!e.quota && (e.usage ?? 0) / e.quota > NEAR_QUOTA; } catch { /* not told */ }
  if (near) pruned += freeStorageSpace().pruned.length;
  const { trimMeta, META_MAX } = await import('./metaTrim');
  await trimMeta(near ? Math.floor(META_MAX / 2) : undefined).catch(() => undefined);
  return { pruned, near };
}
