// The one clock of everything the app looks for by itself: new chapters, new episodes, add-ons, the app's own version,
// lists still to be sent. A check registers here with how often it runs and what it needs, and the clock does the rest:
// one timer for all of them, one saved state, one check after another, a rest that doubles after a failure, one round after a
// night asleep and not the eight that were missed. It knows none of the checks, asks no site itself and loads nothing.
import { conn as connNow, onConn, type Conn } from '../manga/conn';
import { activeId } from '../library/profiles';

export type CheckId = 'manga' | 'episodes' | 'lists' | 'hooks' | 'live' | 'app' | 'video' | 'repos';
/** What a check waits for besides a network: one that is not counted (`free`), Wi-Fi or a cable, the charger, a battery that is not nearly empty. */
export interface Needs { free?: boolean; wifi?: boolean; charging?: boolean; battery?: boolean }
/** `away`: it is time, but the phone does it by itself once the app is left. */
export type Waits = 'offline' | 'free' | 'wifi' | 'charging' | 'battery' | 'away';
/** `cut`: interrupted, and to be gone on with; `stopped`: by the person, so not gone on with by itself. */
export type Ended = 'ok' | 'cut' | 'failed' | 'stopped';
export type By = 'clock' | 'tap' | 'wake';
export interface Ran { ended: Ended; why?: string; found?: number }
export interface Check {
  id: CheckId;
  /** Milliseconds between two rounds; 0 = only by hand. */ every(): number;
  needs?(): Needs;
  /** The first thing known to come after `since` (the last round), when it comes before the next one: an air time. It may have passed. */ soonest?(since: number): number | null;
  /** Also when the app opens or comes back to the front, if the last round is at least this old. */ onOpen?: number;
  /** When it was last asked by another door (its own «Check now»). */ last?(): number;
  /** So long it is left to somebody else, who does the same while the app is closed: only when he has not is it done here. */ grace?(): number;
  /** Each profile has its own. */ own?: boolean;
  run(c: { by: By; signal: AbortSignal; conn: Conn }): Promise<Ran>;
}
interface Kept { begun?: number; ended?: number; how?: Ended; why?: string; found?: number; /** in a row */ fails?: number; /** the last one that went well */ good?: number }
export interface CheckState extends Kept { id: CheckId; running: boolean; every: number; next?: number; waits?: Waits; /** When it was last asked, by whatever door. */ last?: number }

const KEY = 'kt.tmp.checks', ORDER: readonly CheckId[] = ['manga', 'episodes', 'lists', 'hooks', 'live', 'app', 'video', 'repos'];
const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN;
/** Nothing in the first seconds after a start; the first rest after a failure; between two rounds started by a known moment; the longest one round may take; the longest sleep of the timer. */
export const CLOCK = { calm: 20 * SEC, rest: 10 * MIN, gap: 5 * MIN, longest: 45 * MIN, nap: 6 * HOUR } as const;

/* ---- the saved state: one small record for all, each profile's own checks under its name */
type Book = Record<string, Kept>;
const book = (): Book => { try { const j = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Book; return j && typeof j === 'object' && !Array.isArray(j) ? j : {}; } catch { return {}; } };
const nameOf = (c: Check): string => (c.own ? `${activeId()}/${c.id}` : c.id);
function put(name: string, k: Kept): void { const b = book(); b[name] = k; try { localStorage.setItem(KEY, JSON.stringify(b)); } catch { /* full: the round goes on, only its time is not kept */ } }

const list = new Map<CheckId, Check>(), running = new Map<CheckId, { ac: AbortController; done: Promise<void>; name: string }>();
const heard = new Set<() => void>(); const say = (): void => { for (const f of [...heard]) try { f(); } catch (e) { console.warn('checks', e); } };

let T = { now: (): number => Date.now(), timer: (f: () => void, ms: number): unknown => setTimeout(f, ms), untimer: (t: unknown): void => clearTimeout(t as number), conn: connNow, on: onConn, away: (): boolean => false };
let going = false, calm = 0, timer: unknown, line: Promise<void> | null = null, again = false, opened = 0;

/** What a check waits for now, or nothing. */
export function waitsFor(n: Needs, c: Conn): Waits | undefined {
  if (!c.online) return 'offline'; if (n.wifi && !c.wifi) return 'wifi'; if (n.free && (c.counted || c.saver)) return 'free'; if (n.charging && !c.charging) return 'charging'; return n.battery && c.low ? 'battery' : undefined;
}
/** The state a check stands in: a round begun and never ended (the app was closed, or fell over) counts as one that failed, so it cannot come round and round. */
export function mend(k: Kept | undefined, live: boolean, now: number): Kept {
  if (!k) return {}; const x = { ...k }; if (x.begun !== undefined && x.begun > now) x.begun = undefined; if (x.ended !== undefined && x.ended > now) x.ended = undefined;   // (the computer's clock was set back)
  if (!live && x.begun !== undefined && (x.ended === undefined || x.begun > x.ended)) return { ...x, ended: x.begun, how: 'failed', why: 'closed', fails: (x.fails ?? 0) + 1 }; return x;
}
/** When a check is due (a moment that has passed: now), or null: never by itself. */
export function dueAt(c: Pick<Check, 'every' | 'soonest' | 'onOpen' | 'last'>, k: Kept, now: number, open = 0): number | null {
  const every = c.every(); if (!(every > 0)) return null; const last = Math.max(k.ended ?? 0, Math.min(now, c.last?.() ?? 0));
  const bad = (k.how === 'failed' || k.how === 'cut') && last === (k.ended ?? 0); if (bad) return last + Math.min(every, CLOCK.rest * 2 ** Math.min(20, Math.max(0, (k.fails ?? 1) - 1)));
  if (!last) return 0; let at = last + every; if (c.onOpen !== undefined && open - last >= c.onOpen) at = Math.min(at, open);
  const known = c.soonest?.(last); return known != null ? Math.max(Math.min(at, known), last + CLOCK.gap) : at;
}

const stateOf = (c: Check, now: number): Kept => mend(book()[nameOf(c)], running.has(c.id), now);
const needsOf = (c: Check): Needs => c.needs?.() ?? {};
/** When it is this page's to do. (One that never was is not waited for.) */
const oursAt = (c: Check, k: Kept, now: number): number | null => { const d = dueAt(c, k, now, opened); return d && d + (c.grace?.() ?? 0); };
function arm(): void {
  T.untimer(timer); timer = undefined; if (!going || line || T.away()) return; const now = T.now(), net = T.conn(); let at = Infinity;
  for (const c of list.values()) { if (running.has(c.id)) continue; const d = oursAt(c, stateOf(c, now), now); if (d !== null && !waitsFor(needsOf(c), net)) at = Math.min(at, d); }
  if (at < Infinity) timer = T.timer(() => { timer = undefined; look(); }, Math.max(0, Math.min(CLOCK.nap, Math.max(at, calm) - now)));
}
/** The checks that are due, one after another. */
function look(by: By = 'clock'): void {
  if (!going || (by !== 'wake' && T.away())) return; if (line) { again = true; return; } if (T.now() < calm) { arm(); return; }
  line = (async () => {
    const had = new Set<CheckId>();
    for (;;) {
      const now = T.now(), net = T.conn(); const c = ORDER.map((id) => list.get(id)).find((x) => { if (!x || had.has(x.id) || running.has(x.id) || waitsFor(needsOf(x), net)) return false; const d = oursAt(x, stateOf(x, now), now); return d !== null && d <= now; });
      if (!c || !going || (by !== 'wake' && T.away())) break; had.add(c.id); await start(c, by);
    }
  })().finally(() => { line = null; if (again) { again = false; look(by); } else arm(); });
}
function start(c: Check, by: By): Promise<void> {
  const on = running.get(c.id); if (on) return on.done; const name = nameOf(c), ac = new AbortController(), at = T.now(), had = stateOf(c, at);
  const done = (async () => {
    await Promise.resolve(); let r: Ran; let late: unknown;
    try {
      const slow = new Promise<Ran>((res) => { late = T.timer(() => { ac.abort(new DOMException('too long', 'AbortError')); res({ ended: 'cut', why: 'slow' }); }, CLOCK.longest); });
      r = !T.conn().online ? { ended: 'failed', why: 'offline' } : await Promise.race([c.run({ by, signal: ac.signal, conn: T.conn() }), slow]);
    } catch (e) { r = { ended: 'failed', why: String((e as { kind?: string })?.kind ?? (e as Error)?.message ?? e).slice(0, 80) }; }
    T.untimer(late); if (ac.signal.aborted && ac.signal.reason === 'stopped') r = { ended: 'stopped', ...(r.found !== undefined ? { found: r.found } : {}) };
    const end = T.now(), bad = r.ended === 'failed' || r.ended === 'cut';
    put(name, { begun: at, ended: end, how: r.ended, ...(r.why ? { why: r.why } : {}), ...(r.found !== undefined ? { found: r.found } : {}), ...(bad ? { fails: (had.fails ?? 0) + 1 } : {}), ...(r.ended === 'ok' ? { good: end } : had.good !== undefined ? { good: had.good } : {}) });
    running.delete(c.id); say(); arm();
  })();
  running.set(c.id, { ac, done, name }); put(name, { ...had, begun: at }); say(); return done;
}

/** A check of its own. Answers what takes it away again. The same name twice: the later one. */
export function register(c: Check): () => void { list.set(c.id, c); say(); arm(); return () => { if (list.get(c.id) === c) { list.delete(c.id); say(); arm(); } }; }
/** By hand: at once, beside whatever the clock is at, whether it is time or not and whatever it waits for by itself. The same check already running: its end. */
export async function checkNow(id?: CheckId): Promise<void> { if (id) { const c = list.get(id); if (c) await start(c, 'tap'); return; } for (const x of ORDER) { const c = list.get(x); if (c && c.every() > 0) await start(c, 'tap'); } }
/** Stopped by the person: no failure, and not gone on with by itself. */
export function stop(id: CheckId): void { running.get(id)?.ac.abort('stopped'); }
/** Something a check depends on has changed (its switches, what it looks after): the timer is set anew. */
export function poke(): void { if (line) again = true; else arm(); say(); }
/** Look now: back from sleep, a shell that woke the page. */
export function wake(): void { look('wake'); }
export function states(): CheckState[] {
  const now = T.now(), net = T.conn();
  return ORDER.flatMap((id) => { const c = list.get(id); if (!c) return []; const k = stateOf(c, now), on = running.has(id), d = on ? null : dueAt(c, k, now, opened), w = d === null ? undefined : waitsFor(needsOf(c), net) ?? (d && d <= now && d + (c.grace?.() ?? 0) > now ? 'away' : undefined), last = Math.min(now, c.last?.() ?? 0); return [{ ...k, id, running: on, every: c.every(), ...(last ? { last } : {}), ...(d !== null ? { next: Math.max(d, now) } : {}), ...(w ? { waits: w } : {}) }]; });
}
export function onChecks(f: () => void): () => void { heard.add(f); return () => { heard.delete(f); }; }

/** The clock goes. `away`: the page is out of sight and is to rest — no timer; what came due is caught up with when it is back. With two windows of the app only one has it; the other takes over when that one closes. Answers what stops it. */
export function startClock(o: { now?: () => number; timer?: (f: () => void, ms: number) => unknown; untimer?: (t: unknown) => void; conn?: () => Conn; onConn?: (f: (c: Conn) => void) => () => void; away?: () => boolean } = {}): () => void {
  if (going) return () => undefined; T = { now: o.now ?? T.now, timer: o.timer ?? T.timer, untimer: o.untimer ?? T.untimer, conn: o.conn ?? connNow, on: o.onConn ?? onConn, away: o.away ?? T.away };
  let over = false, letGo: (() => void) | undefined, offs: (() => void)[] = [];
  const go = (): void => {
    if (over) return; going = true; opened = T.now(); calm = opened + CLOCK.calm;
    offs.push(T.on(() => { if (T.conn().online) mendCut(); look(); say(); }));
    if (typeof document !== 'undefined') { const seen = (): void => { if (document.visibilityState !== 'visible') { if (T.away()) { T.untimer(timer); timer = undefined; } return; } opened = T.now(); look('wake'); }; document.addEventListener('visibilitychange', seen); offs.push(() => document.removeEventListener('visibilitychange', seen)); }
    arm(); say();
  };
  const locks = typeof navigator === 'undefined' ? undefined : (navigator as { locks?: { request(n: string, f: () => Promise<void>): Promise<unknown> } }).locks;
  if (locks?.request) void locks.request('kt-checks', () => { if (over) return Promise.resolve(); go(); return new Promise<void>((r) => { letGo = r; }); }).catch(() => go()); else go();
  return () => { over = true; going = false; T.untimer(timer); timer = undefined; for (const f of offs) f(); offs = []; letGo?.(); };
}
/** The network is back: a round it cut goes on now, not after its rest. */
function mendCut(): void { const b = book(); let any = false; for (const [n, k] of Object.entries(b)) if (k.why === 'offline' && (k.how === 'cut' || k.how === 'failed')) { b[n] = k.good === undefined ? {} : { ended: k.good, good: k.good, how: 'ok' }; any = true; } if (any) try { localStorage.setItem(KEY, JSON.stringify(b)); } catch { /* full */ } }
