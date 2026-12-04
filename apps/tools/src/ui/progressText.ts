// A download's or a copy's progress in words (Tools 0.25.1): «42 % · 12.4 MB of 29.6 MB»; the total unknown: only what
// has come («12.4 MB», the bar then indeterminate — never a made-up share); a batch: «3 of 8 · …» with the whole
// batch's share. Pure (the words and the size formatter are handed in), so the node tests run it; progress.ts draws it.
export interface ProgWords {
  bytes(n: number): string;
  digits(n: number | string): string;
  /** «{pct} · {done} of {total}» ({pct} already «42 %»). */
  line(pct: string, done: string, total: string): string;
  /** «{i} of {n}». */
  batch(i: string, n: string): string;
  /** A share in words («42 %»; kept in its own left-to-right order inside a right-to-left line). */
  pct?(p: string): string;
}
/** The share done in whole percent, never 100 before the end (floored), null when the total is unknown. */
export function pctOf(done: number, total: number): number | null {
  if (!(total > 0) || !Number.isFinite(total)) return null;
  const d = Math.max(0, Number.isFinite(done) ? done : 0); if (d >= total) return 100;
  return Math.max(0, Math.min(99, Math.floor((d * 100) / total)));
}
export interface ProgState { done: number; total?: number; /** A batch: which item (1-based) of how many; `share` the whole batch's share 0–1 when known. */ item?: { i: number; n: number; share?: number } }
/** The words and the bar's share (null: indeterminate). */
export function progressText(s: ProgState, w: ProgWords): { text: string; share: number | null } {
  const total = s.total && s.total > 0 ? s.total : 0; const pct = pctOf(s.done, total);
  const P = (p: number) => (w.pct ? w.pct(w.digits(p)) : `${w.digits(p)} %`);
  const bytes = pct === null ? w.bytes(Math.max(0, s.done || 0)) : w.line(P(pct), w.bytes(Math.min(Math.max(0, s.done), total)), w.bytes(total));
  if (!s.item || s.item.n <= 1) return { text: bytes, share: pct === null ? null : pct / 100 };
  // (A batch: the item counted, then the batch's own share when it is known — the item's bytes after it.)
  const bp = s.item.share !== undefined ? pctOf(s.item.share * 1000, 1000) : pct;
  const head = w.batch(w.digits(Math.min(s.item.i, s.item.n)), w.digits(s.item.n));
  return { text: bp === null ? `${head} · ${bytes}` : pct === null ? `${head} · ${P(bp)} · ${bytes}` : `${head} · ${bytes}`, share: bp === null ? null : bp / 100 };
}
/** Calls `fn` at most every `ms` (4 a second by default), the last call never lost. `now` and `later` handed in for the tests. */
export function throttled<A extends unknown[]>(fn: (...a: A) => void, ms = 250, now: () => number = () => Date.now(), later: (f: () => void, ms: number) => unknown = (f, m) => setTimeout(f, m)): ((...a: A) => void) & { flush(): void } {
  let last = -Infinity; let pend: A | null = null; let armed = false;
  const run = () => { armed = false; if (!pend) return; const a = pend; pend = null; last = now(); fn(...a); };
  const call = ((...a: A) => { pend = a; const wait = last + ms - now(); if (wait <= 0) run(); else if (!armed) { armed = true; later(run, wait); } }) as ((...a: A) => void) & { flush(): void };
  call.flush = () => run();
  return call;
}
