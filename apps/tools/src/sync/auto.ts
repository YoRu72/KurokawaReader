// Trakt and Simkl kept up without «Sync now»: a quiet sync shortly after the app opens, when it comes back online or to
// the front after a while, and a few seconds after something was marked or put in the library here — so an episode
// played in another app, on a television or marked by hand reaches the service as one played here does.
import { syncNow, syncing } from './run';
import { creds, signedIn, state } from './store';
import { SERVICES, type SvcId } from './types';

const DELAY_MS = 8000; const OLD_MS = 30 * 60_000;
const scale = (): number => (globalThis as unknown as { __ktRetryScale?: number }).__ktRetryScale ?? 1;
const ready = (s: SvcId): boolean => signedIn(s) && !!creds(s).id;
async function one(s: SvcId): Promise<void> {
  // (One running already may have read the marks before this one was made: another after it.)
  if (syncing(s)) await syncNow(s).catch(() => undefined);
  await syncNow(s).catch(() => undefined);   // (kept as the card's one line; what is unsent goes with the next)
}
let soon: ReturnType<typeof setTimeout> | null = null;
/** Something changed here: sent once no more has changed for a few seconds (at once when the app is left). */
export function syncSoon(): void { if (soon) clearTimeout(soon); soon = setTimeout(now, DELAY_MS * scale()); }
function now(): void { if (soon) clearTimeout(soon); soon = null; if (navigator.onLine === false) return; for (const s of SERVICES) if (ready(s)) void one(s); }
const ifOld = (): void => { if (navigator.onLine === false) return; for (const s of SERVICES) if (ready(s) && !syncing(s) && Date.now() - (state(s).last?.at ?? 0) > OLD_MS) void one(s); };
let started = false;
export function startAutoSync(): void {
  if (started) return; started = true;
  setTimeout(ifOld, 6000 * scale());
  window.addEventListener('online', () => syncSoon());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') ifOld(); else if (soon) now(); });
}
