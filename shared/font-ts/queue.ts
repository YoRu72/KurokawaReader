// The order of the online font fetch: at most one request a second to any one host (every request, whatever family it
// is for, waits its turn at that host's gate, a second after the one before it started and ended), one job per family (a second ask for a family already being fetched
// joins that job), what was found and what was not (a miss is not asked again for a day; being offline is never a
// miss), and the hosts that answered with a check page — left alone until the user has passed it himself (or a day
// has gone by). Clock, timers and storage are handed in, so tests run it without waiting.
import type { Net } from './fetcher';

export interface Clock { now(): number; sleep(ms: number): Promise<void> }
export const realClock: Clock = { now: () => Date.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };
/** Where the cache is kept (localStorage in the app). */
export interface Keep { get(k: string): string | null; set(k: string, v: string): void }
export const localKeep: Keep = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* full */ } } };

export const GAP_MS = 1000;
/** Requests on their way at once, all hosts together (a phone's own video keeps its share of the link). */
export const AT_ONCE = 12;
export const MISS_MS = 24 * 3600_000;
export const PAUSE_MS = 24 * 3600_000;
const CACHE = 'kt.fontNet.cache';

/** A miss as kept: when, and the state it ended in (shown again while it holds). */
export interface Miss { at: number; state: string }
/** `at`: per paused host, the source's page that showed the check (opened for the user); `file`: the font file's
 *  address when the check was met at the file. */
interface Kept { miss: Record<string, Miss>; paused: Record<string, number>; at?: Record<string, string>; file?: Record<string, string> }

export interface Queue {
  /** The network with each request held at its host's gate. */
  gate(net: Net): Net;
  /** The job for this key: the one running, or `fn` started now. */
  job<T>(key: string, fn: () => Promise<T>): Promise<T>;
  /** A miss for this key still within its day. */
  missOf(key: string): Miss | null;
  setMiss(key: string, state: string): void;
  clearMiss(key: string): void;
  /** A host left alone after a check page. */
  paused(host: string): boolean;
  pause(host: string, url?: string, file?: string): void;
  resume(host: string): void;
  /** The page that showed this host's check, while the host is paused. */
  checkUrl(host: string): string | null;
  /** The font file's address, when this host's check was met at the file (while it is paused). */
  checkFile(host: string): string | null;
  /** Requests made per host, with their times (tests read it). */
  log: { host: string; at: number; url: string }[];
}

export function makeQueue(clock: Clock = realClock, keep: Keep = localKeep): Queue {
  const read = (): Kept => { try { const k = JSON.parse(keep.get(CACHE) ?? 'null') as Kept | null; return { miss: k?.miss ?? {}, paused: k?.paused ?? {}, at: k?.at ?? {}, file: k?.file ?? {} }; } catch { return { miss: {}, paused: {}, at: {}, file: {} }; } };
  const write = (k: Kept): void => keep.set(CACHE, JSON.stringify(k));
  const gates = new Map<string, Promise<void>>(); const last = new Map<string, number>();
  const jobs = new Map<string, Promise<unknown>>();
  const log: Queue['log'] = [];
  const hostOf = (u: string): string => { try { return new URL(u).host.toLowerCase(); } catch { return ''; } };
  /** This host's turn: after the one before it, and at least GAP_MS after its last request. */
  const turn = (host: string): Promise<void> => {
    const prev = gates.get(host) ?? Promise.resolve();
    const mine = prev.then(async () => { const t = last.get(host); if (t !== undefined) { const wait = t + GAP_MS - clock.now(); if (wait > 0) await clock.sleep(wait); } last.set(host, clock.now()); });
    gates.set(host, mine.catch(() => undefined)); return mine;
  };
  /** (The next request's second counted from when this one ended too: a slow answer never brings two closer.) */
  const done = (host: string): void => { last.set(host, Math.max(last.get(host) ?? 0, clock.now())); };
  let flying = 0; const waiting: (() => void)[] = [];
  const fly = async <T,>(fn: () => Promise<T>): Promise<T> => { while (flying >= AT_ONCE) await new Promise<void>((r) => { waiting.push(r); }); flying++; try { return await fn(); } finally { flying--; waiting.shift()?.(); } };
  const q: Queue = {
    log,
    gate: (net) => ({
      text: async (url) => { const h = hostOf(url); await turn(h); log.push({ host: h, at: clock.now(), url }); try { return await fly(() => net.text(url)); } finally { done(h); } },
      bytes: async (url, max, part) => { const h = hostOf(url); await turn(h); log.push({ host: h, at: clock.now(), url }); try { return await fly(() => net.bytes(url, max, part)); } finally { done(h); } },
    }),
    job: <T,>(key: string, fn: () => Promise<T>): Promise<T> => {
      const had = jobs.get(key); if (had) return had as Promise<T>;
      const p = fn().finally(() => { if (jobs.get(key) === p) jobs.delete(key); }); jobs.set(key, p); return p;
    },
    missOf: (key) => { const m = read().miss[key]; return m && clock.now() - m.at < MISS_MS ? m : null; },
    setMiss: (key, state) => { const k = read(); k.miss[key] = { at: clock.now(), state }; write(k); },
    clearMiss: (key) => { const k = read(); if (k.miss[key]) { delete k.miss[key]; write(k); } },
    paused: (host) => { const at = read().paused[host]; return !!at && clock.now() - at < PAUSE_MS; },
    pause: (host, url, file) => { const k = read(); k.paused[host] = clock.now(); const at = k.at ?? {}; if (url) at[host] = url; else delete at[host]; k.at = at; const fl = k.file ?? {}; if (file) fl[host] = file; else delete fl[host]; k.file = fl; write(k); },
    resume: (host) => { const k = read(); if (k.paused[host] || k.at?.[host] || k.file?.[host]) { delete k.paused[host]; if (k.at) delete k.at[host]; if (k.file) delete k.file[host]; write(k); } },
    checkUrl: (host) => (q.paused(host) ? read().at?.[host] ?? null : null),
    checkFile: (host) => (q.paused(host) ? read().file?.[host] ?? null : null),
  };
  return q;
}
