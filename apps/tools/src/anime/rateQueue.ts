// One queue per catalogue the app reads (AniList, the mirror): every request of the whole app goes through it. A token
// bucket keeps the pace under the service's limit; at most `concurrency` run at once; the same request asked twice while
// the first is still waiting or running is that one request; a «slow down» answer (429 + Retry-After) pauses the whole
// queue for that long — in the background: what is waiting stays queued and goes on by itself, and a caller that has
// something else to show (a kept list, the mirror) is told at once instead of being made to wait (`quick`). The user's
// own actions (prio 0) are not held by a pause: their first try goes at once (see pump).
export interface QueueState { pausedFor: number; waiting: number; running: number }
export interface RunOpts { signal?: AbortSignal; /** Do not wait out a pause: fail at once with a «limited» error. */ quick?: boolean; /** 0 the user's own actions, 1 a screen, 2 background. */ prio?: number; /** Tries at most (the queue's own number otherwise). */ maxTries?: number }
export interface Queue {
  run<T>(key: string | null, fn: () => Promise<T>, o?: RunOpts): Promise<T>;
  /** Holds every request for `ms` (a 429's Retry-After). */
  pause(ms: number): void;
  /** Ms the queue is still held for (0: free). */
  paused(): number;
  /** Called whenever the queue is held or let go, and when a request starts or ends. */
  on(fn: (s: QueueState) => void): () => void;
  /** A new pace (requests a minute), e.g. the limit the service says it has now. */
  setRate(perMin: number): void;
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

interface Job { max: number; key: string | null; fn: () => Promise<unknown>; prio: number; tries: number; refs: number; quick: boolean; ok: (v: unknown) => void; no: (e: unknown) => void; started: boolean }

export function makeQueue(o: { name: string; perMin: number; burst: number; concurrency: number; maxTries?: number }): Queue {
  let rate = o.perMin / 60000; let tokens = o.burst; let last = Date.now(); let until = 0; let running = 0; let started = 0;
  const jobs: Job[] = []; const live = new Map<string, { job: Job; p: Promise<unknown> }>(); const subs = new Set<(s: QueueState) => void>();
  let timer = 0; const maxTries = o.maxTries ?? 3;
  const tell = () => { const s = { pausedFor: Math.max(0, until - Date.now()), waiting: jobs.length, running }; for (const f of subs) { try { f(s); } catch { /* a listener's fault */ } } };
  const refill = () => { const n = Date.now(); tokens = Math.min(o.burst, tokens + (n - last) * rate); last = n; };
  const wake = (ms: number) => { clearTimeout(timer); timer = setTimeout(pump, Math.max(5, ms)) as unknown as number; };
  const drop = (j: Job, e: unknown) => { const i = jobs.indexOf(j); if (i >= 0) jobs.splice(i, 1); if (j.key) live.delete(j.key); j.no(e); };
  // (Starts one job: the slot and the token taken, its answer handed on, a retry put back at the head.)
  const start = (j: Job): void => {
    const i = jobs.indexOf(j); if (i >= 0) jobs.splice(i, 1); j.started = true; running++; started++; tell();
    j.fn().then((v) => { running--; if (j.key) live.delete(j.key); j.ok(v); }, (e) => {
      running--;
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
      if (own && running < o.concurrency) { tokens = Math.max(0, tokens - 1); start(own); }
      if (jobs.length) wake(held); tell(); return;
    }
    while (running < o.concurrency && jobs.length) {
      refill(); if (tokens < 1) { wake((1 - tokens) / rate); return; }
      tokens -= 1; jobs.sort((a, b) => a.prio - b.prio); start(jobs[0]);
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
        const job: Job = { max: r.maxTries ?? maxTries, key, fn, prio: r.prio ?? 1, tries: 0, refs: 1, quick: !!r.quick, ok, no, started: false };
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
    pause(ms: number) { until = Math.max(until, Date.now() + ms); pump(); },
    paused: () => Math.max(0, until - Date.now()),
    on(fn) { subs.add(fn); return () => subs.delete(fn); },
  };
}
