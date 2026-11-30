// How each manifest add-on last answered (streams, subtitles, catalogues, title data): the time of its last good
// answer, or the short reason of its last failure. Kept in memory and in a small stored record.
export interface AddonHealth { ok?: number; err?: string; errAt?: number }
const KEY = 'kt.addonHealth';
let all: Record<string, AddonHealth> | null = null;
const read = (): Record<string, AddonHealth> => {
  if (all) return all;
  try { all = (JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, AddonHealth>) ?? {}; } catch { all = {}; }
  return all;
};
export const healthOf = (id: string): AddonHealth | undefined => read()[id];
/** A call's outcome noted: no error = a good answer now. */
export function noteHealth(id: string, err?: unknown): void {
  const h = read(); const cur = h[id] ?? {};
  if (err === undefined) h[id] = { ok: Date.now() };
  else { const msg = String((err as Error)?.message ?? err).split('\n')[0].slice(0, 80); h[id] = { ...cur, err: msg, errAt: Date.now() }; }
  try { localStorage.setItem(KEY, JSON.stringify(h)); } catch { /* full or none */ }
}
export function forgetHealth(id: string): void { const h = read(); delete h[id]; try { localStorage.setItem(KEY, JSON.stringify(h)); } catch { /* none */ } }
