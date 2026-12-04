// Signing in by the device code (PIN): the service gives a short code and an address; the user opens the address on
// any device, signs in there and types the code; the app asks, at the interval the service gave, whether it was
// typed — waiting longer when asked to slow down, stopping when the code runs out, is refused, or the user cancels.
// The user's password never passes through the app.
import { raw, SyncError } from './net';
import { nextInterval } from './core';
import { creds, keepTok, tok } from './store';
import type { ServiceDef, DeviceStart } from './types';

export type SignInEnd = 'ok' | 'expired' | 'denied' | 'cancelled' | 'failed';
export interface SignIn { start: DeviceStart; done: Promise<{ end: SignInEnd; name?: string; why?: string }>; cancel(): void }
let wait = (ms: number, signal: AbortSignal): Promise<void> => new Promise((r) => { const tm = setTimeout(r, ms); signal.addEventListener('abort', () => { clearTimeout(tm); r(); }, { once: true }); });
/** (Tests: the waits shortened.) */
export function setWait(f: typeof wait): void { wait = f; }

/** The code asked for; then polled until it ends. Throws (SyncError) when the code cannot be had. */
export async function signIn(def: ServiceDef, now: () => number = Date.now): Promise<SignIn> {
  const c = creds(def.id); if (!c.id || (def.needsSecret && !c.secret)) throw new SyncError('creds');
  const a = await raw(def, def.deviceStart(c.id));
  if (a.status === 429) throw new SyncError('busy', 429);
  let start: DeviceStart; try { start = def.readStart(a); } catch { throw new SyncError(a.status >= 500 ? 'server' : 'bad', a.status); }
  const ab = new AbortController(); const until = now() + start.expiresIn * 1000;
  const done = (async (): Promise<{ end: SignInEnd; name?: string; why?: string }> => {
    let interval = Math.max(1, start.interval);
    for (;;) {
      await wait(interval * 1000, ab.signal);
      if (ab.signal.aborted) return { end: 'cancelled' };
      if (now() > until) return { end: 'expired' };
      let p; try { p = def.readPoll(await raw(def, def.devicePoll(c.id, c.secret, start))); } catch { continue; } // (offline a moment: asked again)
      if (ab.signal.aborted) return { end: 'cancelled' };
      if (p.kind === 'pending' || p.kind === 'slow') { interval = nextInterval(interval, p.kind); continue; }
      if (p.kind === 'expired' || p.kind === 'denied') return { end: p.kind };
      if (p.kind === 'bad') return { end: 'failed', why: p.why };
      keepTok(def.id, { access: p.access, refresh: p.refresh, exp: p.expiresIn ? now() + p.expiresIn * 1000 : undefined, name: '', at: now() });
      // (The account's name, for the card; the sign-in stands even when it cannot be read now.)
      try { const me = await raw(def, def.me, p.access); if (me.status === 200) { const name = def.readMe(me); const t = tok(def.id); if (t) keepTok(def.id, { ...t, name }); return { end: 'ok', name }; } } catch { /* below */ }
      return { end: 'ok', name: '' };
    }
  })();
  return { start, done, cancel: () => ab.abort() };
}

/** Signed out: the token revoked where the service offers it (a failure there changes nothing), always forgotten here. */
export async function signOut(def: ServiceDef, forget: () => void): Promise<void> {
  const t = tok(def.id); const c = creds(def.id);
  if (t && def.canRevoke && def.revoke) { try { await raw(def, def.revoke(c.id, c.secret, t.access)); } catch { /* forgotten anyway */ } }
  forget();
}
