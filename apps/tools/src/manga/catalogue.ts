// What the open catalogues (MangaDex, MangaBaka) are asked through: one queue each, under the limit they publish; a «slow
// down» holds the queue as long as they ask; a refusal, or several failures in a row, closes the catalogue for a while —
// it is an extra, and the section works without it. Answers are kept on the device, so a work opened before opens again
// at once, and offline.
import type { Net } from '../anilist';
import { makeQueue, requeue, type Queue } from '../anime/rateQueue';
import { db } from '../db';
import { header, request } from '../http';

export type Params = readonly (readonly [name: string, value: string | number])[];
export interface Catalogue {
  /** Null: there is no such thing there (404). Throws when it could not be asked. */
  get<T>(path: string, params?: Params, net?: Net, queue?: Queue, /** Asked with these words sent along (a POST that only reads). */ body?: unknown): Promise<T | null>;
  /** Milliseconds it stays closed for (0: open). */
  closed(): number;
}
const fault = (kind: string, m: string, later = true): Error => Object.assign(new Error(m), { kind, later });
const UA = 'KurokawaTools/1.0'; const MIN = 60_000;
const FAILS = 4, REST = 5 * MIN, REFUSED = 20 * MIN;

/** `accept`: for one that answers only when it is asked in its own words (Kitsu). */
export function makeCatalogue(name: string, base: string, queue: Queue, accept = 'application/json'): Catalogue {
  let until = 0, fails = 0; const closed = (): number => Math.max(0, until - Date.now());
  // (Whoever is still in line when it closes is told so at once: waiting for a turn only to hear «closed» held all up.)
  const line = new Set<() => void>(); const close = (ms: number): void => { fails = 0; until = Date.now() + ms; const l = [...line]; setTimeout(() => l.forEach((f) => f()), 0); };
  const failed = (): void => { if (++fails >= FAILS) close(REST); };
  return {
    closed,
    async get<T>(path: string, params: Params = [], net: Net = {}, q: Queue = queue, body?: unknown): Promise<T | null> {
      const url = `${base}${path}${params.length ? `?${params.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')}` : ''}`; let tries = 0; const sent = body === undefined ? undefined : JSON.stringify(body);
      const shut = (): Error => fault('busy', `${name}: closed for now`); if (closed()) throw shut(); const stop = new AbortController(); let out = false; const leave = (): void => { out = true; stop.abort(); }, off = (): void => stop.abort();
      if (net.signal?.aborted) stop.abort(); else net.signal?.addEventListener('abort', off, { once: true }); line.add(leave);
      try { return await q.run<T | null>(sent ? `${url} ${sent}` : url, async () => {
        if (closed()) throw shut();
        let r: Awaited<ReturnType<typeof request>>;
        try { r = await request(url, { ...(sent ? { method: 'POST', body: sent } : {}), headers: { Accept: accept, 'User-Agent': UA, ...(sent ? { 'Content-Type': 'application/json' } : {}) }, timeoutMs: 15_000 }); }
        catch (e) { if (tries++ < 1 && !/time/i.test(String(e))) throw requeue(fault('cut', `${name}: ${String((e as Error)?.message ?? e)}`)); failed(); throw fault('cut', `${name}: ${String((e as Error)?.message ?? e)}`); }
        if (r.status === 429) {
          // (Seconds to wait, or the moment to come back at — MangaDex says the latter.)
          const at = Number(header(r, 'x-ratelimit-retry-after')), s = Number(header(r, 'retry-after')); const ms = at > 1e9 ? at * 1000 - Date.now() : s > 0 ? s * 1000 : 30_000;
          // (A long wait is not sat out in line: it is closed until then, and everything goes on without it.)
          if (ms > 10 * MIN) { close(Math.min(24 * 60 * MIN, ms)); throw fault('busy', `${name}: busy`); }
          q.pause(Math.max(1000, ms)); throw requeue(fault('busy', `${name}: busy`));
        }
        if (r.status === 404) { fails = 0; return null; }
        // (Refused: asked too much, or not wanted from here. It is left alone, never asked in another way.)
        if (r.status === 401 || r.status === 403) { close(REFUSED); throw fault('busy', `${name}: refused`); }
        if (r.status >= 500 || r.status === 0) { if (tries++ < 1) throw requeue(fault('server', `${name}: HTTP ${r.status}`)); failed(); throw fault('server', `${name}: HTTP ${r.status}`); }
        if (r.status >= 400) throw fault('bad', `${name}: HTTP ${r.status}`, false);
        try { const j = JSON.parse(r.body) as T; if (!j || typeof j !== 'object') throw new Error('no object'); fails = 0; return j; } catch { failed(); throw fault('bad', `${name}: not an answer`); }
      }, { signal: stop.signal, quick: net.quick, prio: net.prio ?? 1 }); }
      catch (e) { throw out && !net.signal?.aborted && (e as { kind?: string }).kind === 'cancelled' ? shut() : e; } finally { line.delete(leave); net.signal?.removeEventListener('abort', off); }
    },
  };
}
export const queueOf = (name: string, perMin: number, burst: number, concurrency: number): Queue => makeQueue({ name, perMin, burst, concurrency, maxTries: 3 });

const DAY = 86_400_000;
interface Kept<T> { at: number; v: T }
/** An answer kept under `mg:<key>`: given as it is for `days`, then asked for again; the kept one still serves when it
 *  cannot be. «Nothing there» is kept for a day only. */
export async function kept<T>(key: string, days: number, ask: () => Promise<T>, o: { fresh?: boolean } = {}): Promise<T> {
  const k = `mg:${key}`; const had = await db.getMeta<Kept<T>>(k).catch(() => undefined); const ok = !!had && typeof had === 'object' && typeof had.at === 'number' && 'v' in had;
  if (ok && !o.fresh && Date.now() - had.at < (had.v === null ? Math.min(1, days) : days) * DAY) return had.v;
  try { const v = await ask(); void db.setMeta(k, { at: Date.now(), v } satisfies Kept<T>).catch(() => undefined); return v; }
  catch (e) { if (ok && had.v !== null) return had.v; throw e; }
}
