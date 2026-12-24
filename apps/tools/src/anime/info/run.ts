// Asks a service, politely and without ever being in the way: each host has a queue of its own (two at once, thirty a
// minute); the same question asked twice is asked once; «slow down» holds that host alone for as long as it says; a host
// that failed three times in a row is left alone for ten minutes. A failure is thrown and never kept, so the next page
// that needs the answer asks again.
import { request, header } from '../../http';
import { makeQueue, requeue, type Queue } from '../rateQueue';
import type { Get, Hint, Part, Source } from './types';

const COOL = 10 * 60000; const WAIT = 15000;
interface Host { q: Queue; fails: number; until: number }
const hosts = new Map<string, Host>();
const hostOf = (name: string): Host => { let h = hosts.get(name); if (!h) hosts.set(name, h = { q: makeQueue({ name, perMin: 30, burst: 6, concurrency: 2, maxTries: 2 }), fails: 0, until: 0 }); return h; };
export const hostState = (name: string): { asked: number; heldFor: number; coolFor: number } => { const h = hostOf(name); return { asked: h.q.started, heldFor: h.q.paused(), coolFor: Math.max(0, h.until - Date.now()) }; };
const fail = (why: string): Error => Object.assign(new Error(why), { kind: 'info' });

type Opts = { signal?: AbortSignal; prio?: number; /** Stay in line through a «slow down» instead of giving up at once (the background's second try). */ wait?: boolean };
async function one<T>(src: Source, key: string, url: string, read: (body: string) => T, init: Parameters<Get>[2], o: Opts): Promise<T | null> {
  const h = hostOf(src.host); if (h.until > Date.now()) throw fail(`${src.host}: resting`);
  return h.q.run(key, async () => {
    const bad = (why: string): Error => { if (++h.fails >= 3) { h.fails = 0; h.until = Date.now() + COOL; } return fail(`${src.host}: ${why}`); };
    let r; try { r = await request(url, { ...init, timeoutMs: src.wait ?? WAIT }); } catch (e) { if (typeof navigator !== 'undefined' && navigator.onLine === false) throw e; throw bad((e as Error).message); }
    if (r.status === 429) { const s = Number(header(r, 'retry-after')); h.q.pause(Math.min(10 * 60000, (s > 0 ? s : 60) * 1000)); throw requeue(fail(`${src.host}: slow down`)); }
    if (r.status === 404) { h.fails = 0; return null; }
    if (r.status !== 200) throw bad(`HTTP ${r.status}`);
    let v; try { v = read(r.body); } catch (e) { throw bad((e as Error).message); }
    h.fails = 0; return v;
  }, { signal: o.signal, prio: o.prio ?? 1, quick: !o.wait });
}
export async function ask(src: Source, id: number, o: Opts & { hint?: Hint } = {}): Promise<Part | null> {
  const url = src.url(id); if (!url) return null;
  const p = src.load ? await src.load(id, (u, read, init) => one(src, `${src.id}:${u}:${init?.body ?? ''}`, u, read, init, o), o.hint) : await one(src, `${src.id}:${id}`, url, src.read, undefined, o) ?? { none: true };
  return { at: Date.now(), ...p };
}
