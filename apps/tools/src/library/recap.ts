// «Where was I»: the last lines and pictures of the episode a series was left at, kept as the player closes
// (player/recapHost.ts) and shown when the series is opened again after two weeks or more (views/recap.ts). One a series,
// 60 at most, on the device only. The rules are pure (tests/newideas.cjs).
import { trackOf } from '../scenes/text';
import { keyFor, activeProfile } from './profiles';

export const RECAP_AFTER = 14 * 864e5; const MAX = 60;
export interface RecapCue { start: number; end: number; text: string }
export interface Recap { /** «anime:1» or «tv:tt1». */ show: string; season?: number; episode: number; /** When it was watched (ms). */ at: number; /** Where in the episode the lines end (s). */ t: number; lines: string[]; pics: string[]; path?: string; /** Put away by its X. */ off?: boolean }

export const recapShow = (m: { anilistId?: number; imdbId?: string }): string | null => (m.anilistId ? `anime:${m.anilistId}` : m.imdbId ? `tv:${m.imdbId}` : null);
/** Up to where the story was seen: not the end credits (their start when it is known). */
export const recapEnd = (pos: number, dur: number, outro?: number): number => Math.min(pos, dur > 0 ? (outro && outro > dur * 0.5 ? outro : dur * 0.92) : pos);
/** The last few lines spoken before `t`, close together; songs and repeats left out, a long one cut. */
export function lastLines(cues: RecapCue[], t: number, n = 4): string[] {
  const tr = trackOf(cues.filter((c) => c.start < t && !/[♪♫♬]/.test(c.text)).slice(-60), ''); const out: string[] = []; let from = t;
  for (let i = tr.text.length - 1; i >= 0 && out.length < n; i--) { if (out.length && from - tr.at[i * 2 + 1] > 45) break; from = tr.at[i * 2]; const s = tr.text[i]; if (s !== out[0]) out.unshift(s.length > 140 ? `${s.slice(0, 137).trimEnd()}…` : s); }
  return out;
}
/** Three pictures of the last part, apart from each other. */
export function lastPics(frames: { url: string; t: number }[], t: number, n = 3): string[] {
  const out: { url: string; t: number }[] = []; for (const f of [...frames].sort((a, b) => b.t - a.t)) { if (f.t > t + 5 || (out.length && out[0].t - f.t < 45)) continue; out.unshift(f); if (out.length === n) break; }
  return out.map((f) => f.url);
}
/** Whether the series was left long enough ago: nothing of it played for two weeks. */
export const recapDue = (played: { anilistId?: number; imdbId?: string; at: number }[], show: string, now = Date.now()): boolean => { const last = played.reduce((m, x) => (recapShow(x) === show || (x.imdbId && show === `tv:${x.imdbId}`) ? Math.max(m, x.at) : m), 0); return last > 0 && now - last >= RECAP_AFTER; };

interface Row extends Recap { id: string }
let dbp: Promise<IDBDatabase> | null = null;
const db = (): Promise<IDBDatabase> => (dbp ??= new Promise((res, rej) => { const r = indexedDB.open('kt-recap', 1); r.onupgradeneeded = () => { r.result.createObjectStore('r', { keyPath: 'id' }); }; r.onsuccess = () => res(r.result); r.onerror = () => { dbp = null; rej(r.error); }; }));
async function tx<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> { const d = await db(); return new Promise((res, rej) => { const x = d.transaction('r', mode); const q = f(x.objectStore('r')); x.oncomplete = () => res(q ? q.result : undefined); x.onerror = () => rej(x.error); x.onabort = () => rej(x.error); }); }
// (Another profile's memory is its own.)
const idOf = (show: string): string => keyFor(`kt.rcp.${show}`, activeProfile().id);
export async function keepRecap(r: Recap): Promise<void> {
  try { await tx('readwrite', (s) => { s.put({ ...r, id: idOf(r.show) }); }); const all = (await tx<Row[]>('readonly', (s) => s.getAll() as IDBRequest<Row[]>)) ?? []; if (all.length > MAX) await tx('readwrite', (s) => { for (const x of all.sort((a, b) => b.at - a.at).slice(MAX)) s.delete(x.id); }); } catch { /* not kept */ }
}
export const recapOf = async (show: string): Promise<Recap | null> => (await tx<Row>('readonly', (s) => s.get(idOf(show)) as IDBRequest<Row>).catch(() => undefined)) ?? null;
