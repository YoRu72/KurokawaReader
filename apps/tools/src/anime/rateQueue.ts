// One queue per catalogue the app reads (AniList, the mirror): every request of the whole app goes through it. A token
// bucket keeps the pace under the service's limit; at most `concurrency` run at once; the same request asked twice while
// the first is still waiting or running is that one request; a «slow down» answer (429 + Retry-After) pauses the whole
// queue for that long — in the background: what is waiting stays queued and goes on by itself, and a caller that has
// something else to show (a kept list, the mirror) is told at once instead of being made to wait (`quick`). The user's
// own actions (prio 0) are not held by a pause: their first try goes at once (see pump). A request is paid for at what the
// service counts it (`cost`: AniList counts every aliased field of one query as a request of its own), and once the
// service has said its limit a minute, no more than that is started in any sixty seconds: the refusal, and the minute's
// pause of every screen that follows it, is never met by the app's own doing.
export interface QueueState { pausedFor: number; waiting: number; running: number }
export interface RunOpts { signal?: AbortSignal; /** Do not wait out a pause: fail at once with a «limited» error. */ quick?: boolean; /** 0 the user's own actions, 1 a screen, 2 background. */ prio?: number; /** Tries at most (the queue's own number otherwise). */ maxTries?: number; /** What the service counts it as (1). */ cost?: number }
export interface Queue {
  run<T>(key: string | null, fn: () => Promise<T>, o?: RunOpts): Promise<T>;
  /** Holds every request for `ms` (a 429's Retry-After). */
  pause(ms: number): void;
  /** Ms the queue is still held for (0: free). */
  paused(): number;
  /** The same, or the ms until the service's minute has room for the next request, whichever is longer (0: free). */
  holding(): number;
  /** Called whenever the queue is held or let go, and when a request starts or ends. */
  on(fn: (s: QueueState) => void): () => void;
  /** A new pace (requests a minute), e.g. the limit the service says it has now. */
  setRate(perMin: number): void;
  /** What the service says of its own count: so many a minute, so many of them left now (used by anything on this network). */
  limit(perMin: number, left?: number): void;
  /** Requests started since the queue was made (each retry counts). */
  readonly started: number;
  /** Requests waiting or running now. */
  readonly load: number;
}
/** Thrown by a job to be put back at the head of the queue (after a pause it set, or for one more try). */
export const requeue = (e: Error): Error => Object.assign(e, { requeue: true });
export const limitedError = (name: string): Error => Object.assign(new Error(`${name}: limited`), { kind: 'busy', later: true, limited: true });
export const isLimited = (e: unknown): boolean => !!(e as { limited?: boolean })?.limited;
const cancelled = (): Error => Object.assign(new Error('cancelled'), { kind: 'cancelled' });

interface Job { max: number; cost: number; key: string | null; fn: () => Promise<unknown>; prio: number; tries: number; refs: number; quick: boolean; ok: (v: unknown) => void; no: (e: unknown) => void; started: boolean }

/** The span the service counts its limit over (a little more than its minute: its clock is not ours). */
const WINDOW = 61000;
export function makeQueue(o: { name: string; perMin: number; burst: number; concurrency: number; maxTries?: number }): Queue {
  let rate = o.perMin / 60000; let tokens = o.burst; let last = Date.now(); let until = 0; let running = 0; let started = 0; let flying = 0;
  const jobs: Job[] = []; const live = new Map<string, { job: Job; p: Promise<unknown> }>(); const subs = new Set<(s: QueueState) => void>();
  let cap = 0; const spent: { at: number; n: number }[] = [];   // (the service's own limit a minute, 0 until it says; what was started in the last one)
  let timer = 0; const maxTries = o.maxTries ?? 3;
  const tell = () => { const s = { pausedFor: Math.max(0, until - Date.now()), waiting: jobs.length, running }; for (const f of subs) { try { f(s); } catch { /* a listener's fault */ } } };
  const refill = () => { const n = Date.now(); tokens = Math.min(o.burst, tokens + (n - last) * rate); last = n; };
  const used = (): number => { const t = Date.now() - WINDOW; while (spent.length && spent[0].at <= t) spent.shift(); return spent.reduce((a, x) => a + x.n, 0); };
  /** How long until the service's minute has room for a job (0: now). The background leaves some of it to the screens. */
  const room = (j: Job): number => {
    if (!cap) return 0; const free = cap - (j.prio >= 2 ? Math.min(6, cap / 4) : 0); let over = used() + Math.min(j.cost, free) - free; if (over <= 0) return 0;
    for (const x of spent) { over -= x.n; if (over <= 0) return Math.max(5, x.at + WINDOW - Date.now()); }
    return WINDOW;
  };
  const wake = (ms: number) => { clearTimeout(timer); timer = setTimeout(pump, Math.max(5, ms)) as unknown as number; };
  const drop = (j: Job, e: unknown) => { const i = jobs.indexOf(j); if (i >= 0) jobs.splice(i, 1); if (j.key) live.delete(j.key); j.no(e); };
  // (Starts one job: the slot and the token taken, its answer handed on, a retry put back at the head.)
  const start = (j: Job): void => {
    const i = jobs.indexOf(j); if (i >= 0) jobs.splice(i, 1); j.started = true; running++; started++; flying += j.cost; if (cap) used(); spent.push({ at: Date.now(), n: j.cost }); if (!cap && spent.length > 200) spent.shift(); tell();
    j.fn().then((v) => { running--; flying -= j.cost; if (j.key) live.delete(j.key); j.ok(v); }, (e) => {
      running--; flying -= j.cost;
      if ((e as { requeue?: boolean })?.requeue && ++j.tries < j.max) {
        if (j.quick && until > Date.now()) { if (j.key) live.delete(j.key); j.no(limitedError(o.name)); }
        else { j.started = false; jobs.unshift(j); }
      } else { if (j.key) live.delete(j.key); j.no(e); }
      pump();
    }).finally(() => { tell(); pump(); });
  };
  function pump(): void {
    const held = until - Date.now();
    if (held > 0) {
      for (const j of [...jobs]) if (j.quick) drop(j, limitedError(o.name));
      // (The pause is scoped: it holds the screens' and the background's requests; the user's own action — a save, a
      // sign-in — is not made to wait behind it: its first try goes at once, one at a time, so he is told its outcome
      // now — sent, or kept to be sent — instead of a silent minute.)
      const own = jobs.find((j) => j.prio === 0 && j.tries === 0);
      if (own && running < o.concurrency) { tokens = Math.max(0, tokens - own.cost); start(own); }
      if (jobs.length) wake(held); tell(); return;
    }
    while (running < o.concurrency && jobs.length) {
      jobs.sort((a, b) => a.prio - b.prio); const j = jobs[0]; const need = Math.min(j.cost, o.burst);
      refill(); if (tokens < need) { wake((need - tokens) / rate); return; }
      const wait = j.prio === 0 && j.tries === 0 ? 0 : room(j); if (wait > 0) { wake(wait); tell(); return; }
      tokens -= need; start(j);
    }
    tell();
  }
  return {
    get started() { return started; },
    get load() { return jobs.length + running; },
    run<T>(key: string | null, fn: () => Promise<T>, r: RunOpts = {}): Promise<T> {
      if (r.signal?.aborted) return Promise.reject(cancelled());
      if (r.quick && until > Date.now()) return Promise.reject(limitedError(o.name));
      let e = key ? live.get(key) : undefined;
      if (e) { e.job.refs++; e.job.prio = Math.min(e.job.prio, r.prio ?? 1); if (!r.quick) e.job.quick = false; }
      else {
        let ok!: (v: unknown) => void, no!: (e: unknown) => void; const p = new Promise<unknown>((a, b) => { ok = a; no = b; }); p.catch(() => undefined);
        const job: Job = { max: r.maxTries ?? maxTries, cost: Math.max(1, r.cost ?? 1), key, fn, prio: r.prio ?? 1, tries: 0, refs: 1, quick: !!r.quick, ok, no, started: false };
        e = { job, p }; if (key) live.set(key, e); jobs.push(job); pump();
      }
      const { job, p } = e; const sig = r.signal;
      if (!sig) return p as Promise<T>;
      return new Promise<T>((ok, no) => {
        const ab = () => { no(cancelled()); if (--job.refs <= 0 && !job.started) drop(job, cancelled()); };
        sig.addEventListener('abort', ab, { once: true });
        (p as Promise<T>).then(ok, no).finally(() => sig.removeEventListener('abort', ab));
      });
    },
    setRate(perMin: number) { if (perMin > 0 && Math.abs(perMin / 60000 - rate) > 1e-9) { refill(); rate = perMin / 60000; pump(); } },
    limit(perMin: number, left?: number) {
      if (!(perMin > 0)) return; cap = perMin;
      // (Fewer left than what was started here: something else on this network asked too — counted as asked now.)
      if (left !== undefined && left >= 0) { const extra = cap - left - used(); if (extra > 0) spent.push({ at: Date.now(), n: extra });
        // (More left than that: its minute began anew — it counts by the clock, not back from each request —, so the oldest
        // no longer count; what is on its way may not be in its number yet.)
        for (let over = -extra - flying; over > 0 && spent.length;) { const x = spent[0]; const k = Math.min(over, x.n); x.n -= k; over -= k; if (!x.n) spent.shift(); } }
    },
    // (The service has said itself when it is free again: what was counted before is not held against it a second time.)
    pause(ms: number) { until = Math.max(until, Date.now() + ms); spent.length = 0; pump(); },
    paused: () => Math.max(0, until - Date.now()),
    holding: () => { const j = jobs[0]; return Math.max(0, until - Date.now(), j && cap ? room(j) : 0); },
    on(fn) { subs.add(fn); return () => subs.delete(fn); },
  };
}
