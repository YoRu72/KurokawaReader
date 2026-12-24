// The entries and lists of one work, weighed and laid together in a worker (feedWorker.ts), so that the page keeps moving
// while sixty extensions answer; without one, here, as before. The worker is shared by all pages of works, and goes when
// the last of them has.
import { buildChaptersLater, type ChaptersIn, type ChapterTable, type SourceList } from './chapters';
import type { FromFeed, Sent, ToFeed } from './feedWorker';
import { barred } from './rated';
import type { ChapterRow, Work, WorkFacts } from './types';
import { WorkPool, type HandLinks, type Maybe } from './works';

const REST = 20_000, SHORT = 1500; let worker: Worker | null = null, broken = false, ids = 0, letGo: ReturnType<typeof setTimeout> | undefined; const users = new Map<number, (m: FromFeed | null) => void>();
function reach(): Worker | null {
  clearTimeout(letGo); if (worker || broken || typeof Worker === 'undefined' || typeof document === 'undefined') return worker;
  try {
    const w = (worker = new Worker(new URL('./mangafeed.js', import.meta.url))); w.onmessage = (e: MessageEvent<FromFeed>) => { const m = e.data; users.get(m.id)?.(m); };
    // (Not there, or it has died: everybody goes on without it.)
    w.onerror = () => { broken = true; worker = null; w.terminate(); for (const f of [...users.values()]) f(null); };
  } catch { broken = true; } return worker;
}
function leave(id: number): void { if (!users.delete(id)) return; worker?.postMessage({ id, do: 'end' } satisfies ToFeed); if (!users.size) letGo = setTimeout(() => { if (users.size) return; worker?.terminate(); worker = null; }, REST); }

/** The entries of one work, as WorkPool has them. What it says is what was weighed last; `when` tells when that is all it was
 *  given. */
export class FeedPool {
  private id = ++ids; private w: Worker | null; private facts: WorkFacts[] = []; private here: WorkPool | null = null;
  private news: WorkFacts[] = []; private handNew = true; private going = false; private n = 0; private told = 0; private wait: { n: number; ok: () => void }[] = []; private of = new Map<string, string>(); private maybe: Maybe[] = []; private work: Work | null = null;
  private lists = new Map<SourceList['chapters'], number>(); private listed = 0; /** The lists the worker has. */ private given = new Set<number>(); private asked: Asked | null = null; private was: { sig: string; table: ChapterTable } | null = null;
  /** `keys`: what the work is known by, as it is asked. */
  constructor(private hand: HandLinks, private keys: () => string[]) { this.w = reach(); if (this.w) users.set(this.id, (m) => this.hear(m)); else this.here = new WorkPool(hand); }

  add(...facts: WorkFacts[]): this { if (!facts.length) return this; this.facts.push(...facts); if (this.here) this.here.add(...facts); else { this.news.push(...facts); this.renew(); } return this; }
  link(hand: HandLinks): this { this.hand = hand; if (this.here) this.here.link(hand); else { this.handNew = true; this.renew(); } return this; }
  /** Weighed once more: something was given, or the work is known by other keys now. (What is given in one breath goes in one message.) */
  renew(): void {
    if (this.here || !this.w) return; this.n++; if (this.going) return; this.going = true;
    queueMicrotask(() => { this.going = false; if (!this.w) return; const facts = this.news, hand = this.handNew ? this.hand : undefined; this.news = []; this.handNew = false; this.post({ id: this.id, do: 'weigh', n: this.n, facts, ...(hand ? { hand } : {}), keys: this.keys() }); });
  }
  private post(m: ToFeed): void { try { this.w!.postMessage(m); } catch { this.alone(); } }
  out(): { of: ReadonlyMap<string, string>; maybe: readonly Maybe[] } { return this.here ? this.here.out() : { of: this.of, maybe: this.maybe }; }
  get(key: string): Work | undefined { if (this.here) return this.here.get(key); const w = this.work; return w && this.of.get(key) === w.key && !barred(w) ? w : undefined; }
  factsOf(key: string): WorkFacts[] { if (this.here) return this.here.factsOf(key); const k = this.of.get(key); return k ? this.facts.filter((f) => this.of.get(f.at) === k) : []; }
  /** What was said of one address, the fullest and newest first. */
  said(at: string): WorkFacts[] { return this.facts.filter((f) => f.at === at).reverse().sort((a, b) => Number(!!b.full) - Number(!!a.full)); }
  /** How often it was weighed: `factsOf` says something else after each time. */
  get weighed(): number { return this.told; }
  /** `f` once all of it is weighed: at once when it is. */
  when(f: () => void): void { if (!this.w || this.told >= this.n) f(); else this.wait.push({ n: this.n, ok: f }); }
  seen(): Promise<void> { return new Promise((ok) => { this.when(ok); }); }

  private hear(m: FromFeed | null): void {
    if (!m || m.do === 'fault') { this.alone(); return; }
    if (m.do === 'weigh') { const { of, maybe, work } = m.seen; this.of = new Map(of); this.maybe = maybe; if (work !== undefined) this.work = work; this.told = m.n; const l = this.wait; this.wait = l.filter((x) => x.n > m.n); for (const x of l) if (x.n <= m.n) x.ok(); return; }
    const t = this.asked; if (t?.n !== m.n) return; if (m.rows) t.rows.push(...m.rows); if (m.volumes) t.volumes.push(...m.volumes); if (m.head) { this.asked = null; t.ok({ ...m.head, rows: t.rows, volumes: t.volumes }); }
  }
  /** Without a worker from here on. */
  private alone(): void {
    if (this.here || !this.w) return; leave(this.id); this.here = new WorkPool(this.hand).add(...this.facts); this.w = null; const l = this.wait; this.wait = []; for (const x of l) x.ok();
    const t = this.asked; this.asked = null; if (t) void buildChaptersLater(t.input, t.signal).then(t.ok);
  }

  /** The lists as one table (chapters.ts); the very same one when nothing in them is new. Null when `signal` was aborted, or
   *  another was asked for since. `opens`: the first one, of what is kept,
   *  while the page opens: made here unless it is a long one, for a worker takes longer to begin than that takes. */
  async tableOf(input: ChaptersIn, signal: AbortSignal, opens = false): Promise<ChapterTable | null> {
    const { lists, ...rest } = input, had = this.lists, now = new Map<SourceList['chapters'], number>();
    const sent = lists.map(({ chapters: c, ...l }): Sent => { const at = had.get(c) ?? now.get(c); if (at !== undefined) { now.set(c, at); return { ...l, n: at, ...(this.given.has(at) ? {} : { c }) }; } const k = ++this.listed; now.set(c, k); return { ...l, n: k, c }; });
    const sig = JSON.stringify([sent.map(({ c: _, ...l }) => l), rest]); if (this.was?.sig === sig) return this.was.table; this.asked?.ok(null); this.asked = null; let table: ChapterTable | null;
    const soon = opens && lists.reduce((n, l) => n + l.chapters.length, 0) <= SHORT;
    if (this.w && !soon) { this.lists = now; this.given = new Set(now.values()); const n = ++this.listed; table = await new Promise<ChapterTable | null>((ok) => { this.asked = { n, ok, rows: [], volumes: [], input, signal }; signal.addEventListener('abort', () => { if (this.asked?.n === n) this.asked = null; ok(null); }, { once: true }); this.post({ id: this.id, do: 'table', n, lists: sent, rest }); }); }
    else { this.lists = now; table = await buildChaptersLater(input, signal); }
    if (signal.aborted) return null; if (table) this.was = { sig, table }; return table;
  }
  /** Nothing more is asked; what is known stays to be read. */
  end(): void { if (!this.w) return; leave(this.id); this.w = null; const l = this.wait; this.wait = []; for (const x of l) x.ok(); this.asked?.ok(null); this.asked = null; }
}
interface Asked { n: number; ok: (t: ChapterTable | null) => void; rows: ChapterRow[]; volumes: ChapterRow[]; input: ChaptersIn; signal: AbortSignal }
