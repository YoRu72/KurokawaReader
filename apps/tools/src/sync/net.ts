// A tracking service's request: built from the module's data, sent through the app's own HTTP (past CORS), its
// answer read. Too many requests (429): Retry-After waited (up to a cap), else it fails «later»; a server error or a
// cut connection: tried again after a doubling wait (capped); 401 with a renewable token: renewed once, then the call
// again. Nothing of a request or an answer is ever written to a log.
import { request } from '../http';
import { backoff, retryAfterMs, BACKOFF } from './core';
import { creds, tok, keepTok } from './store';
import type { ServiceDef, Req, Answer } from './types';

export class SyncError extends Error {
  constructor(public why: 'offline' | 'busy' | 'auth' | 'server' | 'bad' | 'creds', public status = 0, public retryMs?: number) { super(why); }
}
/** The longest Retry-After waited inside one call (longer: the call fails «busy» and the card says when to try again). */
export const MAX_WAIT_MS = 30_000;
let sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
/** (Tests: the waits made instant, each one told.) */
export function setSleep(f: (ms: number) => Promise<void>): void { sleep = f; }

const lower = (h: Record<string, string> | undefined): Record<string, string> => Object.fromEntries(Object.entries(h ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
function urlOf(def: ServiceDef, r: Req): string {
  const q = r.query ? `?${new URLSearchParams(r.query)}` : '';
  return `${def.api}${r.path}${q}`;
}
/** One request as it is (no account, no retry): the sign-in's own calls. */
export async function raw(def: ServiceDef, r: Req, access?: string): Promise<Answer> {
  const c = creds(def.id);
  const headers: Record<string, string> = { Accept: 'application/json', ...def.headers(c.id), ...(r.body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(access ? { Authorization: `Bearer ${access}` } : {}) };
  try {
    const a = await request(urlOf(def, r), { method: r.method, headers, body: r.body !== undefined ? JSON.stringify(r.body) : undefined, timeoutMs: 30000 });
    return { status: a.status, body: a.body, headers: lower(a.headers) };
  } catch { throw new SyncError('offline'); }
}

// (A refresh token is good once: calls that find the token run out together share one renewal.)
let renewing: Promise<string> | null = null;
async function renew(def: ServiceDef): Promise<string> {
  const t = tok(def.id); const c = creds(def.id);
  if (!t?.refresh || !def.refresh || !def.readTokens) throw new SyncError('auth', 401);
  renewing ??= (async () => {
    const a = await raw(def, def.refresh!(c.id, c.secret, t.refresh!));
    if (a.status !== 200) throw new SyncError('auth', a.status);
    const n = def.readTokens!(a);
    keepTok(def.id, { ...t, access: n.access, refresh: n.refresh ?? t.refresh, exp: n.expiresIn ? Date.now() + n.expiresIn * 1000 : undefined });
    return n.access;
  })().finally(() => { setTimeout(() => { renewing = null; }, 0); });
  return renewing;
}

/** A call with the account: retried, waited, renewed as said above. Throws SyncError. */
export async function call(def: ServiceDef, r: Req, o: { tries?: number; maxWaitMs?: number } = {}): Promise<Answer> {
  const c = creds(def.id); if (!c.id) throw new SyncError('creds');
  let t = r.auth ? tok(def.id) : null; if (r.auth && !t) throw new SyncError('auth');
  // (A token about to run out renewed first, where the service renews.)
  if (t?.exp && t.exp - Date.now() < 60_000 && t.refresh && def.canRefresh) { try { await renew(def); t = tok(def.id); } catch { /* the call says */ } }
  const tries = o.tries ?? BACKOFF.tries; let renewed = false;
  for (let n = 0; ; n++) {
    let a: Answer;
    try { a = await raw(def, r, t?.access); }
    catch (e) { if (n + 1 >= tries) throw e; await sleep(backoff(n)); continue; }
    if (a.status === 401 && r.auth && !renewed && t?.refresh && def.canRefresh) {
      renewed = true; try { await renew(def); t = tok(def.id); n--; continue; } catch { throw new SyncError('auth', 401); }
    }
    if (a.status === 401 || a.status === 403) throw new SyncError('auth', a.status);
    if (a.status === 429) {
      const wait = retryAfterMs(a.headers['retry-after']) ?? backoff(n);
      if (wait > (o.maxWaitMs ?? MAX_WAIT_MS) || n + 1 >= tries) throw new SyncError('busy', 429, wait);
      await sleep(wait); continue;
    }
    if (a.status >= 500) { if (n + 1 >= tries) throw new SyncError('server', a.status); await sleep(backoff(n)); continue; }
    if (a.status >= 400) throw new SyncError('bad', a.status);
    return a;
  }
}
