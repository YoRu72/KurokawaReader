// The answers of the film and series catalogues (tv/cinemeta.ts, the week's schedule, the month's calendar): kept in
// memory for the session and, those that open a page, on the device — so that what was seen before is there at once the
// next time, after a restart and with no connection too. The same address asked twice at once is one request. An answer
// past its time is still shown while the new one is asked for: painted first where the caller can paint twice (`part`),
// else given when the new one does not come within a moment, or not at all.
import { request } from '../http';
import { db } from '../db';

/** The catalogue's answer is waited for this long; an older copy is given in its place after this long. */
const WAIT_MS = 15000; const GRACE_MS = 2500;
const MEM_MAX = 160; const STORE_MAX = 160;
/** (A test hook, the Anime screens' own: every wait scaled down.) */
export const scaled = (ms: number): number => Math.max(30, Math.round(ms * ((typeof window !== 'undefined' ? (window as unknown as { __ktAlScale?: number }).__ktAlScale : 0) || 1)));

/** The same thing asked for twice at once is one request — unless the first has hung for six seconds: a «Try again»
 *  pressed under «this is taking long» is a new one, not a place beside the one that hangs. */
export function once<T>(key: string, start: () => Promise<T>): Promise<T> {
  const had = flying.get(key); if (had && Date.now() - had.at < scaled(6000)) return had.p as Promise<T>;
  const e = { at: Date.now(), p: null as unknown as Promise<unknown> }; const p = start().finally(() => { if (flying.get(key) === e) flying.delete(key); }); e.p = p; flying.set(key, e); return p;
}

type Entry = { at: number; v: unknown };
const mem = new Map<string, Entry>(); const flying = new Map<string, { at: number; p: Promise<unknown> }>(); const stored = new Set<string>(); let busted = 0;
// (F5 on a computer — ui/pcKeys.ts —: what was kept is old from then on, so the page made anew asks again.)
if (typeof window !== 'undefined') window.addEventListener('kt:fresh', () => { busted = Date.now(); });

const PRE = 'tvm:'; const INDEX = 'tvm:index';
let index: Promise<Record<string, number>> | null = null; let saving = 0;
const indexOf = (): Promise<Record<string, number>> => (index ??= db.getMeta<Record<string, number>>(INDEX).then((x) => x ?? {}, () => ({})));
/** (A store that never answers — held by another window — holds nothing up.) */
const soon = <T>(p: Promise<T>, ms = 400): Promise<T | undefined> => Promise.race([p.catch(() => undefined), new Promise<undefined>((r) => setTimeout(r, ms))]);
async function store(url: string, e: Entry): Promise<void> {
  stored.add(url);
  try {
    await db.setMeta(PRE + url, e); const ix = await indexOf(); ix[url] = e.at;
    const over = Object.keys(ix).length - STORE_MAX; if (over > 0) for (const k of Object.keys(ix).sort((a, b) => ix[a] - ix[b]).slice(0, over)) { delete ix[k]; stored.delete(k); void db.deleteMeta(PRE + k).catch(() => undefined); }
    if (!saving) saving = window.setTimeout(() => { saving = 0; void db.setMeta(INDEX, ix).catch(() => undefined); }, 300);
  } catch { /* no store: memory only */ }
}
function put(url: string, e: Entry): void { mem.delete(url); mem.set(url, e); if (mem.size > MEM_MAX) mem.delete(mem.keys().next().value!); }
/** The kept copy, read from the store (and in memory from then on). */
async function read(url: string): Promise<Entry | undefined> {
  const e = await db.getMeta<Entry>(PRE + url).catch(() => undefined); if (!e || typeof e.at !== 'number' || e.v === undefined) return undefined;
  if (!mem.has(url)) put(url, e); stored.add(url); return mem.get(url);
}
const inMem = (url: string, keep: boolean): Entry | undefined => { const m = mem.get(url); if (m && keep && !stored.has(url)) void store(url, m); return m; };
/** What was last answered at an address, however old (its kept copy read), or undefined. */
export async function peek<T>(url: string): Promise<T | undefined> { return (inMem(url, true) ?? await soon(read(url)))?.v as T | undefined; }
export interface AskOpts<T> {
  /** New enough to be given without asking (ms). */
  ttl: number;
  /** What the app uses of the answer (the rest is not kept). */
  read: (json: unknown) => T;
  /** Kept on the device too. */
  keep?: boolean;
  /** Painted at once with an older copy; what the network then says is the answer, and its failure is thrown. */
  part?: (v: T) => void;
}
/** A catalogue's answer at an address (see the top). An HTTP failure, a timeout or an answer that cannot be read is thrown. */
export async function ask<T>(url: string, o: AskOpts<T>): Promise<T> {
  const m = inMem(url, !!o.keep); const reading = m || !o.keep ? undefined : read(url); const old = m ?? (reading && await soon(reading));
  if (old && Date.now() - old.at < o.ttl && old.at > busted) return old.v as T;
  // (A server that takes the request and never answers would leave its row, its page or the hero on placeholders for good.)
  const net = once(url, () => request(url, { timeoutMs: scaled(WAIT_MS) }).then((r) => { if (r.status !== 200) throw new Error(`HTTP ${r.status}`); const v = o.read(JSON.parse(r.body)); put(url, { at: Date.now(), v }); return v; }));
  const run = net.then((v) => { const e = mem.get(url); if (o.keep && e) void store(url, e); return v; });
  if (!old && !reading) return run;
  // (A store slow to open — the app has just started — still gives its copy to a network that is slower, or fails.)
  const late = old ? Promise.resolve(old) : soon(reading!, 5000); let came = false; run.then(() => { came = true; }, () => undefined);
  if (o.part) { const { part } = o; if (old) part(old.v as T); else void late.then((e) => { if (e && !came) part(e.v as T); }); return run.catch(async (err) => { await late; throw err; }); }
  return Promise.race([run, late.then((e) => (e ? new Promise<T>((r) => setTimeout(() => r(e.v as T), scaled(GRACE_MS))) : run))]).catch(async (err) => { const e = await late; if (e) return e.v as T; throw err; });
}
