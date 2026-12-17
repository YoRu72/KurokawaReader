// «Surprise me»: one title picked at random from a pool, leaving out what the profile already has (its watchlist or list,
// what it has seen) and what was picked these last 14 days (80 remembered, per profile), so pressing again brings
// something new. When everything was picked lately, the memory is set aside rather than giving nothing.
import { keyFor, activeId } from '../library/profiles';

export const RECENT_DAYS = 14; export const RECENT_CAP = 80;
const KEY = (): string => keyFor('kt.surprise.recent', activeId());
type Entry = { id: string; at: number };
function recent(now = Date.now()): Entry[] {
  try { const a = JSON.parse(localStorage.getItem(KEY()) ?? '[]') as unknown; return Array.isArray(a) ? (a as Entry[]).filter((e) => e && typeof e.id === 'string' && typeof e.at === 'number' && now - e.at < RECENT_DAYS * 864e5) : []; } catch { return []; }
}
export function remember(id: string): void {
  const next = [{ id, at: Date.now() }, ...recent().filter((e) => e.id !== id)].slice(0, RECENT_CAP);
  try { localStorage.setItem(KEY(), JSON.stringify(next)); } catch { /* full */ }
}
export const recentIds = (): Set<string> => new Set(recent().map((e) => e.id));
export function shuffle<T>(xs: T[], rnd: () => number = Math.random): T[] { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
/** The pick: one of `pool` (ids repeated once) not `owned` and not picked lately; null when the pool is empty. */
export function pick<T>(pool: T[], id: (x: T) => string, owned: Set<string>, rnd: () => number = Math.random): T | null {
  const seen = new Set<string>(); const fresh: T[] = []; const any: T[] = []; const lately = recentIds();
  for (const x of pool) { const k = id(x); if (!k || seen.has(k) || owned.has(k)) continue; seen.add(k); any.push(x); if (!lately.has(k)) fresh.push(x); }
  const from = fresh.length ? fresh : any; if (!from.length) return null;
  const x = from[Math.floor(rnd() * from.length)]; remember(id(x)); return x;
}
