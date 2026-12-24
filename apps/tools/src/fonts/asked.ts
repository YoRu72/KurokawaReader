// The names a subtitle asked for and did not get, and which show asked: written down by the player as it finds out
// (one line there), read by the Fonts page's «Needed». Small, kept on this device only (outside backups), nothing in
// incognito. Pure but for the storage; tests/fontspagelogic.cjs.
import { normName, type FontReport } from '../player/fontResolve';
import { isBlocked } from '../../../../shared/font-ts/normalise';

export interface AskedBy { /** The show's name, or the file's when it has none. */ title: string; /** The video, where it is a file here (its season can be looked through). */ path?: string; episode?: number; at: number }
export interface Asked { name: string; by: AskedBy[]; at: number }
const KEY = 'kt.cache.fontAsked'; const MAX = 200; const BY = 8;
type Store = Record<string, Asked>;
export function readAsked(): Store { try { const j: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return j && typeof j === 'object' && !Array.isArray(j) ? (j as Store) : {}; } catch { return {}; } }
const write = (v: Store): void => { try { const l = Object.entries(v).sort((a, b) => b[1].at - a[1].at).slice(0, MAX); if (l.length) localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(l))); else localStorage.removeItem(KEY); } catch { /* full */ } };
/** What a subtitle's fonts report says: its missing names (those drawn in a look-alike too) written down for this show,
 *  and those it did find taken off. */
export function noteAsked(r: FontReport, by: Omit<AskedBy, 'at'>, now = Date.now()): void {
  const v = { ...readAsked() }; const was = JSON.stringify(v); const lost = new Set<string>();
  for (const name of [...r.missing, ...(r.asked ?? []).filter((n) => r.found[normName(n)]?.like)]) {
    const k = normName(name); if (!k || isBlocked(name) || lost.has(k)) continue; lost.add(k); const had = v[k];
    const rest = (had?.by ?? []).filter((x) => x.title !== by.title); v[k] = { name: had?.name ?? name.trim().replace(/^@/, ''), by: [{ ...by, at: now }, ...rest].slice(0, BY), at: now };
  }
  for (const n of r.asked ?? []) { const k = normName(n); if (!lost.has(k)) delete v[k]; }
  if (JSON.stringify(v) !== was) write(v);
}
export function forgetAsked(names: string[]): Asked[] { const v = { ...readAsked() }; const gone: Asked[] = []; for (const n of names) { const k = normName(n); if (v[k]) { gone.push(v[k]); delete v[k]; } } write(v); return gone; }
export function putAskedBack(l: Asked[]): void { const v = { ...readAsked() }; for (const a of l) v[normName(a.name)] ??= a; write(v); }
/** The names still wanted, newest first: `here` tells one that is on the device by now (then it is forgotten). */
export function stillAsked(here: (name: string) => boolean): Asked[] {
  const all = Object.values(readAsked()).filter((a) => a?.name && Array.isArray(a.by)); const got = all.filter((a) => here(a.name)); if (got.length) forgetAsked(got.map((a) => a.name));
  return all.filter((a) => !got.includes(a)).sort((a, b) => b.at - a.at);
}
