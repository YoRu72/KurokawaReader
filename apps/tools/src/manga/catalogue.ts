import type { Net } from '../anilist';
import { makeQueue, requeue, type Queue } from '../anime/rateQueue';
import { db } from '../db';
import { header, request } from '../http';
import { isPrivate } from './private';

export type Params = readonly (readonly [name: string, value: string | number])[];
export interface Catalogue {
  get<T>(path: string, params?: Params, net?: Net, queue?: Queue, body?: unknown): Promise<T | null>;
  closed(): number;
}
const fault = (kind: string, m: string, later = true): Error => Object.assign(new Error(m), { kind, later });
const UA = 'KurokawaTools/1.0'; const MIN = 60_000;
const FAILS = 4, REST = 5 * MIN, REFUSED = 20 * MIN;

export function makeCatalogue(name: string, base: string, queue: Queue, accept = 'application/json'): Catalogue {
  let until = 0, fails = 0; const closed = (): number => Math.max(0, until - Date.now());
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
          const at = Number(header(r, 'x-ratelimit-retry-after')), s = Number(header(r, 'retry-after')); const ms = at > 1e9 ? at * 1000 - Date.now() : s > 0 ? s * 1000 : 30_000;
          if (ms > 10 * MIN) { close(Math.min(24 * 60 * MIN, ms)); throw fault('busy', `${name}: busy`); }
          q.pause(Math.max(1000, ms)); throw requeue(fault('busy', `${name}: busy`));
        }
        if (r.status === 404) { fails = 0; return null; }
        if (r.status === 401 || r.status === 403) { close(REFUSED); throw fault('busy', `${name}: refused`); }
        if (r.status >= 500 || r.status === 0) { if (tries++ < 1) throw requeue(fault('server', `${name}: HTTP ${r.status}`)); failed(); throw fault('server', `${name}: HTTP ${r.status}`); }
        if (r.status >= 400) throw fault('bad', `${name}: HTTP ${r.status}`, false);
        try { const j = JSON.parse(r.body) as T; if (!j || typeof j !== 'object') throw new Error('no object'); fails = 0; return j; } catch { failed(); throw fault('bad', `${name}: not an answer`); }
      }, { signal: stop.signal, quick: net.quick, prio: net.prio ?? 1 }); }
      catch (e) { throw out && !net.signal?.aborted && (e as { kind?: string }).kind === 'cancelled' ? shut() : e; } finally { line.delete(leave); net.signal?.removeEventListener('abort', off); }
    },
  };
}
const asking = new Map<string, { p: Promise<unknown>; stop: AbortController; n: number }>();
export function askedOnce<T>(key: string, signal: AbortSignal | undefined, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  let a = asking.get(key); if (!a) { const stop = new AbortController(), mine = { stop, n: 0, p: run(stop.signal).finally(() => { if (asking.get(key) === mine) asking.delete(key); }) }; asking.set(key, (a = mine)); }
  const at = a; at.n++; signal?.addEventListener('abort', () => { if (!--at.n) { at.stop.abort(); if (asking.get(key) === at) asking.delete(key); } }, { once: true }); return at.p as Promise<T>;
}
export const queueOf = (name: string, perMin: number, burst: number, concurrency: number): Queue => makeQueue({ name, perMin, burst, concurrency, maxTries: 3 });

const DAY = 86_400_000;
interface Kept<T> { at: number; v: T; no?: number }
export interface KeptOpts<T> {
  fresh?: boolean;
  later?: (v: T) => void;
  keep?: (v: T) => T | undefined;
  empty?: (v: T) => boolean;
  fill?: (v: T, was: T) => T;
  holds?: (v: T) => boolean;
  quiet?: () => boolean;
}
const nothing = (v: unknown): boolean => v === null || v === undefined || (Array.isArray(v) && !v.length);
export async function kept<T>(key: string, days: number, ask: (was?: T) => Promise<T>, o: KeptOpts<T> = {}): Promise<T> {
  const poor = (v: T): boolean => !nothing(v) && !!o.empty?.(v), k = `mg:${key}`; const had = await db.getMeta<Kept<T>>(k).catch(() => undefined); const ok = !!had && typeof had === 'object' && typeof had.at === 'number' && 'v' in had, good = ok && !nothing(had.v) && !poor(had.v);
  if (ok && !o.fresh && !poor(had.v)) { const now = Date.now(); if ((had.no && now - had.no < Math.min(1, days) * DAY) || ((nothing(had.v) || (o.holds?.(had.v) ?? true)) && now - had.at < (had.v === null ? Math.min(1, days) : days) * DAY)) return had.v; }
  const get = async (): Promise<{ v: T; mine?: T }> => {
    const said = await ask(good ? had.v : undefined), none = nothing(said) || poor(said), hush = isPrivate(), quiet = !!o.quiet?.(); if (good && none) { if (!hush) void (quiet ? db.deleteMeta(k) : db.setMeta(k, { at: had.at, v: had.v, no: Date.now() } satisfies Kept<T>)).catch(() => undefined); return { v: had.v, mine: had.v }; }
    const v = good && o.fill ? o.fill(said, had.v) : said, mine = o.keep ? o.keep(v) : v; if (hush || (none && !nothing(said))) return { v, mine };
    if (mine !== undefined && !quiet) void db.setMeta(k, { at: Date.now(), v: mine } satisfies Kept<T>).catch(() => undefined); else if (ok) void db.deleteMeta(k).catch(() => undefined); return { v, mine };
  };
  if (good && !o.fresh && o.later) { const tell = o.later, was = had.v; void get().then(({ v, mine }) => { if (mine !== was && (JSON.stringify(mine) !== JSON.stringify(was) || (v !== mine && o.holds?.(was) === false))) tell(v); }).catch(() => undefined); return was; }
  try { return (await get()).v; } catch (e) { if (ok && had.v !== null) return had.v; throw e; }
}
