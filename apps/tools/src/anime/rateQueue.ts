// One queue per catalogue the app reads (AniList, the mirror): every request of the whole app goes through it. At most
// `concurrency` run at once; the same request asked twice while the first is still waiting or running is that one request;
// a «slow down» answer (429 + Retry-After) pauses the whole queue for that long — in the background: what is waiting
// stays queued and goes on by itself, and a caller that has something else to show (a kept list, the mirror) is told at
// once instead of being made to wait (`quick`). The user's own actions (prio 0) are not held by a pause: their first try
// goes at once (see waitOf).
// The pace. Until the service has said its limit, a token bucket keeps it. Once it has, the bucket is out of the way (it
// made a search wait eighteen seconds with half the minute free) and the service's own number is followed: a request is
// paid for at what the service counts it (`cost`: AniList counts every aliased field of one query as a request of its
// own), and no more than the limit is started in any minute, so the refusal, and the pause of every screen that follows
// it, is never met by the app's own doing. How the service counts its minute is not known (a rolling one, a fixed one,
// neither quite), so what it says is left after each answer is believed both ways: fewer left than counted here, and
// the difference is counted too; more left, and the oldest counted here are forgotten.
// Which one goes. The most wanted first — but one that does not fit the minute yet never holds up a cheaper one behind it
// (for PASS_MS at most: then nothing passes it any more). A place is always free of background work, so requests that
// hang behind the page never hold up the page itself; the user's own action has a place of its own besides; and a request
// nobody waits for any more (its page was left) gives its place back even while it still runs.
export interface QueueState { pausedFor: number; waiting: number; running: number }
/** One request as it was started: handed to it, and back to limit() with its answer. */
export interface Sent { at: number; n: number; /** When it ended (0: still running). */ end: number; /** Set by the request: it never got there (no connection), so it counts for nothing, in the bucket or in the minute. */ lost?: boolean }
export interface RunOpts { signal?: AbortSignal; /** Do not wait (a pause, a minute that is used up): fail at once with a «limited» error. */ quick?: boolean; /** 0 the user's own actions, 1 a screen, 2 background. */ prio?: number; /** Tries at most (the queue's own number otherwise). */ maxTries?: number; /** What the service counts it as (1). */ cost?: number;
  /** Told how long this request still waits, whatever holds it (ms; 0 once it goes). */ onWait?: (ms: number) => void }
export interface Queue {
  run<T>(key: string | null, fn: (me: Sent) => Promise<T>, o?: RunOpts): Promise<T>;
  /** Holds every request for `ms` (a 429's Retry-After). */
  pause(ms: number): void;
  /** Ms the queue is still held for by a pause (0: free). */
  paused(): number;
  /** Ms a request asked for now would wait, for whatever reason (a pause, the minute, the bucket); 0: it goes at once. */
  heldFor(prio?: number, cost?: number): number;
  /** The share of the minute not used up yet (1: all of it). */
  free(): number;
  /** Called whenever the queue is held or let go, and when a request starts or ends. */
  on(fn: (s: QueueState) => void): () => void;
  /** A new pace (requests a minute), e.g. the limit the service says it has now. */
  setRate(perMin: number): void;
  /** What the service says of its own count: so many a minute, so many of them left now (used by anything on this
   *  network). `me`: the request whose answer said it. */
  limit(perMin: number, left?: number, me?: Sent): void;
  /** Requests started since the queue was made (each retry counts). */
  readonly started: number;
  /** Requests waiting or running now. */
  readonly load: number;
}
/** Thrown by a job to be put back at the head of the queue (after a pause it set, or for one more try). */
export const requeue = (e: Error): Error => Object.assign(e, { requeue: true });
/** (`waitMs`: how long it would have waited.) */
export const limitedError = (name: string, waitMs = 0): Error => Object.assign(new Error(`${name}: limited`), { kind: 'busy', later: true, limited: true, waitMs });
export const isLimited = (e: unknown): boolean => !!(e as { limited?: boolean })?.limited;
const cancelled = (): Error => Object.assign(new Error('cancelled'), { kind: 'cancelled' });

interface Job { max: number; cost: number; key: string | null; fn: (me: Sent) => Promise<unknown>; prio: number; tries: number; refs: number; quick: boolean; ok: (v: unknown) => void; no: (e: unknown) => void; started: boolean; at: number; /** Since when it has not fitted. */ over: number; told: boolean; waits: Set<(ms: number) => void> }

/** The span a request is counted for when the service does not say what is left (a little more than its minute: its clock
 *  is not ours). */
const WINDOW = 61000;
/** A `quick` request that would wait longer than this fails at once. */
const QUICK_MS = 1500;
/** A request that did not fit is passed by cheaper ones for this long at most. */
const PASS_MS = 20000;
export function makeQueue(o: { name: string; perMin: number; burst: number; concurrency: number; maxTries?: number }): Queue {
  let rate = o.perMin / 60000; let tokens = o.burst; let last = Date.now(); let until = 0; let started = 0;
  const jobs: Job[] = []; const active = new Set<Job>(); const live = new Map<string, { job: Job; p: Promise<unknown> }>(); const subs = new Set<(s: QueueState) => void>();
  let cap = 0; let spent: Sent[] = [];   // (the service's own limit a minute, 0 until it says; what was started in the last one)
  let probe: '' | 'due' | 'out' = '';    // (after a pause one request goes alone: its answer says how much there is again)
  let timer = 0; const maxTries = o.maxTries ?? 3;
  // (A clock that was set back, by a day or by a minute, is not waited for: what was noted by it goes back as far.)
  let seen = last; const now = (): number => { const n = Date.now(), d = seen - n; seen = n; if (d > 0) { until -= d; last -= d; for (const x of spent) { x.at -= d; if (x.end) x.end -= d; } for (const j of jobs) { j.at -= d; if (j.over) j.over -= d; } } return n; };
  const pauseLeft = (): number => { const n = now(); return Math.max(0, until - n); };
  const refill = () => { const n = now(); tokens = Math.min(o.burst, tokens + (n - last) * rate); last = n; };
  const used = (): number => { const t = now() - WINDOW; spent = spent.filter((x) => x.at > t || !x.end); return spent.reduce((a, x) => a + x.n, 0); };
  /** Kept free in the service's minute: for the screens by the background, for the user's own action by the screens. */
  const spare = (prio: number): number => (prio >= 2 ? Math.min(6, Math.floor(cap / 4)) : prio === 1 ? Math.min(2, Math.floor(cap / 10)) : 0);
  /** How long until this one may go (0: now) — the slots aside. */
  const waitOf = (j: { prio: number; cost: number; tries: number }): number => {
    const held = pauseLeft(); const own = j.prio === 0 && j.tries === 0;
    // (The pause is scoped: it holds the screens' and the background's requests; the user's own action — a save, a
    // sign-in — is not made to wait behind it: its first try goes at once, so he is told its outcome now — sent, or
    // kept to be sent — instead of a silent minute.)
    if (held > 0) return own ? 0 : held;
    if (!cap) { refill(); const need = Math.min(j.cost, o.burst); return tokens < need ? Math.max(1, Math.ceil((need - tokens) / rate)) : 0; }
    if (probe) return 0;   // (whether it goes: slot)
    const free = Math.max(1, cap - spare(j.prio)); let over = used() + Math.min(j.cost, free) - free; if (over <= 0) return 0;
    for (const x of spent) { over -= x.n; if (over <= 0) return Math.max(5, x.at + WINDOW - Date.now()); }
    return WINDOW;
  };
  /** Whether a place is free for it. */
  const slot = (j: Job): boolean => {
    if (probe === 'out' && !(j.prio === 0 && j.tries === 0)) return false;
    // (A request nobody waits for any more does not hold its place — two at most, so a slow service is not piled upon.)
    let busy = 0, left = 0, back = 0; for (const x of active) { if (x.refs <= 0) { left++; continue; } busy++; if (x.prio >= 2) back++; }
    busy += Math.max(0, left - 2);
    return busy < o.concurrency + (j.prio === 0 ? 1 : 0) && (j.prio < 2 || o.concurrency < 2 || back < o.concurrency - 1);
  };
  const tell = () => {
    const s = { pausedFor: pauseLeft(), waiting: jobs.length, running: active.size }; for (const f of subs) { try { f(s); } catch { /* a listener's fault */ } }
    // (Each waiting request's own callers: held by the pause, by the minute, or by places that have been taken for long.)
    for (const j of [...jobs]) if (j.waits.size && !j.told) { const ms = waitOf(j) || (Date.now() - j.at >= QUICK_MS ? QUICK_MS : 0); if (ms > 0) { j.told = true; for (const f of j.waits) f(ms); } }
  };
  const wake = (ms: number) => { clearTimeout(timer); timer = setTimeout(pump, Math.max(5, ms)) as unknown as number; };
  const drop = (j: Job, e: unknown) => { const i = jobs.indexOf(j); if (i >= 0) jobs.splice(i, 1); if (j.key) live.delete(j.key); j.no(e); };
  // (Starts one job: the slot and the token taken, its answer handed on, a retry put back at the head.)
  const start = (j: Job): void => {
    const i = jobs.indexOf(j); if (i >= 0) jobs.splice(i, 1); j.started = true; j.over = 0; active.add(j); started++;
    if (j.told) { j.told = false; for (const f of j.waits) f(0); }
    const me: Sent = { at: Date.now(), n: j.cost, end: 0 }; used(); spent.push(me); if (!cap) { refill(); tokens = Math.max(0, tokens - Math.min(j.cost, o.burst)); }
    const probing = cap > 0 && probe === 'due' && pauseLeft() === 0; if (probing) probe = 'out';
    // (An answer that says nothing of what is left: the service said by the pause when it is free again, so what was
    // started before it is not held against it a second time.)
    const ended = () => { me.end = Date.now(); active.delete(j); if (me.lost) { spent = spent.filter((x) => x !== me); if (!cap) { refill(); tokens = Math.min(o.burst, tokens + j.cost); } } if (probing && probe === 'out') { probe = ''; spent = spent.filter((x) => x.at >= me.at); } };
    j.fn(me).then((v) => { ended(); if (j.key) live.delete(j.key); j.ok(v); }, (e) => {
      ended();
      if ((e as { requeue?: boolean })?.requeue && ++j.tries < j.max && j.refs > 0) {
        if (j.quick && pauseLeft() > 0) { if (j.key) live.delete(j.key); j.no(limitedError(o.name)); }
        else { j.started = false; j.at = Date.now(); jobs.unshift(j); }
      } else { if (j.key) live.delete(j.key); j.no(e); }
    }).finally(pump);
  };
  function pump(): void {
    jobs.sort((a, b) => a.prio - b.prio); let next = Infinity; let full = false; let shut = false;
    for (const j of [...jobs]) {
      if (!jobs.includes(j)) continue;
      if (shut) { if (j.quick) drop(j, limitedError(o.name)); continue; }
      const w = waitOf(j);
      if (w > 0) {
        // (Told at once, not made to wait: a caller with something else to show; and the user's own change that is
        // tried once — kept and sent later — when the minute is used up: refused by us, not by the service.)
        if ((j.quick && (pauseLeft() > 0 || w > QUICK_MS)) || (j.prio === 0 && j.max === 1 && w > QUICK_MS)) { drop(j, limitedError(o.name, w)); continue; }
        next = Math.min(next, w); if (!pauseLeft()) { j.over ||= Date.now(); shut = Date.now() - j.over > PASS_MS; }
        continue;
      }
      if (j.quick && pauseLeft() > 0) { drop(j, limitedError(o.name)); continue; }
      if (slot(j)) start(j); else full = true;
    }
    // (A place taken for long is a wait too: looked at again so that who waits for it is told.)
    if (full && next > QUICK_MS && jobs.some((j) => j.waits.size && !j.told)) next = QUICK_MS;
    if (next < Infinity) wake(next); tell();
  }
  return {
    get started() { return started; },
    get load() { return jobs.length + active.size; },
    run<T>(key: string | null, fn: (me: Sent) => Promise<T>, r: RunOpts = {}): Promise<T> {
      if (r.signal?.aborted) return Promise.reject(cancelled());
      const prio = r.prio ?? 1; const cost = Math.max(1, r.cost ?? 1);
      let e = key ? live.get(key) : undefined;
      if (r.quick && !e?.job.started) { const w = Math.max(pauseLeft(), waitOf({ prio, cost, tries: 0 })); if (pauseLeft() > 0 || w > QUICK_MS) return Promise.reject(limitedError(o.name, w)); }
      if (e) { const j = e.job; j.refs++; if (!r.quick) j.quick = false; if (r.onWait) { j.waits.add(r.onWait); if (j.told) r.onWait(Math.max(1, waitOf(j))); } if (prio < j.prio) { j.prio = prio; if (!j.started) pump(); } }
      else {
        let ok!: (v: unknown) => void, no!: (e: unknown) => void; const p = new Promise<unknown>((a, b) => { ok = a; no = b; }); p.catch(() => undefined);
        const job: Job = { max: r.maxTries ?? maxTries, cost, key, fn, prio, tries: 0, refs: 1, quick: !!r.quick, ok, no, started: false, at: Date.now(), over: 0, told: false, waits: new Set(r.onWait ? [r.onWait] : []) };
        e = { job, p }; if (key) live.set(key, e); jobs.push(job); pump();
      }
      const { job, p } = e; const sig = r.signal;
      if (!sig) return p as Promise<T>;
      return new Promise<T>((ok, no) => {
        const ab = () => { no(cancelled()); if (r.onWait) job.waits.delete(r.onWait); if (--job.refs > 0) return; if (!job.started) drop(job, cancelled()); pump(); };
        sig.addEventListener('abort', ab, { once: true });
        (p as Promise<T>).then(ok, no).finally(() => sig.removeEventListener('abort', ab));
      });
    },
    setRate(perMin: number) { if (perMin > 0 && Math.abs(perMin / 60000 - rate) > 1e-9) { refill(); rate = perMin / 60000; pump(); } },
    limit(perMin: number, left?: number, me?: Sent) {
      if (!(perMin > 0)) return; cap = perMin; if (probe === 'out') probe = '';
      if (left === undefined || !(left >= 0)) return;
      const says = Math.max(0, cap - left); const have = used();
      // (Fewer left than what was started here: something else on this network asked too, or the service still counts
      // what was forgotten here — counted as asked now.)
      if (says > have) { spent.push({ at: Date.now(), n: says - have, end: Date.now() }); return; }
      // (More left than counted: the service has forgotten the oldest. Those that ran beside this answer may not be in
      // its count yet: they stay.)
      const from = me?.at ?? Date.now(); const beside = (x: Sent): boolean => x !== me && (!x.end || x.end > from);
      let over = have - says - spent.reduce((a, x) => a + (beside(x) ? x.n : 0), 0);
      for (const x of [...spent]) { if (over <= 0) break; if (x === me || beside(x)) continue; const n = Math.min(over, x.n); x.n -= n; over -= n; }
      spent = spent.filter((x) => x.n > 0);
    },
    pause(ms: number) { const n = now(); until = Math.max(until, n + ms); if (cap) probe = 'due'; pump(); },
    paused: pauseLeft,
    heldFor: (prio = 1, cost = 1) => waitOf({ prio, cost, tries: 0 }),
    free: () => { if (pauseLeft()) return 0; if (!cap) { refill(); return Math.max(0, tokens / o.burst); } return Math.max(0, 1 - used() / cap); },
    on(fn) { subs.add(fn); return () => subs.delete(fn); },
  };
}
