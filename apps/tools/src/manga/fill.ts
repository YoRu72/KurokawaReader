// What is not known of a work yet, found out: a backup brings names and what the reader did, and everything else — covers,
// other names, synopses, tags, year, age rating, more extensions that have it — comes from all who may know it. No one of
// them is needed: the catalogues are asked first only because one question of theirs is good for many works; with every one
// of them away the extensions of the repositories tell the same. Whether an answer is the same work is works.ts's word,
// and where it is not sure the work stays as it was.
// The extensions are asked all at once, in waves (askAll.ts), by every name; when no name is found, by who made it, and the
// names are looked for in that list. What a source said of other works meanwhile is kept with the names: the next work
// may need no question at all.
// Asked once, and that is remembered, «nobody knows it» too. What stands on the screen goes first, then what was read last;
// it stops where it is and goes on another day. The reader sees nothing of it but cards that fill up.
// It begins when the section is opened or a backup has come in, never by itself with the app, and it begins nothing new
// while the app is away, while a chapter is open or being opened, and while a phone is hot or saves its battery: what it
// was at stays as it is and goes on from there. On a phone it does one work at a time.
import type { Net } from '../anilist';
import { appAway, onStrain, room } from './asks';
import { factsOfWork, namesFor } from './chapterFeed';
import { lasting, type Known, type CoverWork, type Named } from './coverOf';
import { load as asked } from './conductor';
import type { EngineErrorKind, EngineSource, MangaEngine } from './engine';
import { sourceFacts } from './facts';
import { inBites, moving, whenStill } from './hands';
import { keep, type Keep } from './keep';
import { carried, isNever as never } from './policy';
import { quietFor } from './private';
import { forAdults, isAdult, olderOf, ratingOf } from './rated';
import type { SourceRef, Work, WorkFacts } from './types';
import { normTitle, readTitle } from './titles';
import { isIts, itsOf, named as tells, only, shelfOf, type Its } from './whose';
import { buildWorks, type HandLinks } from './works';
import { isPhone } from '../player/prefs';

/** Kept for a work: when it was asked about, when it may be again, and when all the extensions may (`h`); the covers
 *  found; `p`: its picture is kept here; `on`: the entries it had then. Once one of them is another work's, it counts as never
 *  asked about: what was found may have come through that one. */
interface Rec { on?: readonly string[]; at?: number; next?: number; /** How often in a row a catalogue was busy or away. */ x?: number; h?: number; y?: 1; c?: Named[]; p?: 1; /** How often in a row the hunt ended with some who were not asked (whom.ts: enough for one day). */ s?: number; /** … and when that was, on the screen: then it holds a day for the screen as well. */ hs?: number; /** Which entries of a catalogue its name led to, while nobody has told their tags yet (`x`: it is said to be for adults): the name is not asked for again. */ n?: Led[]; /** Its tags are not read yet: whoever was to tell them was away. It is asked about again, though nothing is missing on its card. */ t?: 1 }
/** An entry of MangaBaka's, and the number it has at AniList. */ interface Led { mb: number; al?: number; x?: 1 }
/** Covers found before it was written down who has each: the address of most tells it, and nobody is asked again for those; the others are to be found again. */
const afresh = (r: Rec): Rec => { if (!r.c?.some((c) => !c.at && !c.on)) return r; const c = r.c.map((x) => { const at = x.at || x.on ? undefined : tells(x.url); return at ? { ...x, at, on: [at] } : x; }); return c.every((x) => x.at || x.on) ? { ...r, c } : r.p ? { p: r.p } : {}; };
const DAY = 864e5, MIN = 60_000; /* (Every write is the whole library, and every list is drawn anew after it: a few at once, not one by one.) */ const SOON = 5000, LATE = 20_000; const gone = (): Error => new DOMException('not wanted any more', 'AbortError'); const aborted = (e: unknown): boolean => (e as { name?: string; kind?: string })?.name === 'AbortError' || (e as { kind?: string })?.kind === 'cancelled';
interface Want { signal: AbortSignal; prio: number; /** Asked by the filler of its own accord: it can wait (`rests`). */ quiet?: boolean; /** Told of every cover as soon as somebody has one, with what is known of the work by then. */ found?: (c: Named, work: Work) => void }

const MOMENT = 60, /** So long what nobody waits for lies till a question is full. */ PATIENT = 8000;
/** One question for many: what comes within a moment goes together, what is on the screen first. `lie`: what nobody waits for
 *  may lie a few seconds, as long as `more` are on their way to it, and goes nowhere while it `rests`. */
class Batch<V> {
  private line: { id: string; o: Want; at: number; res: (v: V | undefined) => void; rej: (e: unknown) => void }[] = []; private out = 0; private timer: { at: number; t: ReturnType<typeof setTimeout> } | undefined;
  constructor(private most: number, private ask: (ids: string[], net: Net) => Promise<Map<string, V>>, private lie?: { more(): boolean; rests(): boolean }) {}
  get(id: string, o: Want): Promise<V | undefined> {
    return new Promise((res, rej) => { if (o.signal.aborted) { rej(gone()); return; } const x = { id, o, at: Date.now(), res, rej }; o.signal.addEventListener('abort', () => { if (this.line.includes(x)) { this.line = this.line.filter((y) => y !== x); rej(gone()); } }, { once: true }); this.line.push(x); this.look(); });
  }
  /** When the next question goes, looked at anew: one more has come, somebody has begun to look at one of them, or no more will come. */
  look(): void {
    if (!this.line.length) return; const now = Date.now(), l = this.lie && this.line.every((x) => x.o.prio > 1) ? this.lie : undefined; if (l?.rests() && this.line.every((x) => x.o.quiet)) { this.stop(); return; }
    const at = l?.more() && new Set(this.line.map((x) => x.id)).size < this.most ? Math.max(now + MOMENT, Math.min(...this.line.map((x) => x.at)) + PATIENT) : now + MOMENT; if (this.timer && this.timer.at <= at) return;
    this.stop(); this.timer = { at, t: setTimeout(() => { this.timer = undefined; this.go(); }, at - now) };
  }
  get waiting(): boolean { return this.line.length > 0; }
  private stop(): void { if (this.timer) clearTimeout(this.timer.t); this.timer = undefined; }
  /** (Each of those nobody waits for has a turn of its own: fifty works put together at one blow would be felt.) */
  private async hand(mine: Batch<V>['line'], m: Map<string, V>): Promise<void> { for (const x of mine) { x.res(m.get(x.id)); if (x.o.prio > 1) await new Promise<void>((ok) => { if (moving()) whenStill(ok); else setTimeout(ok, 0); }); } }
  private go(): void {
    if (!this.line.length || this.out >= 2 || (this.out && this.line.every((x) => x.o.prio > 1))) return;
    this.line.sort((a, b) => a.o.prio - b.o.prio); const ids = [...new Set(this.line.map((x) => x.id))].slice(0, this.most), set = new Set(ids), mine = this.line.filter((x) => set.has(x.id)); this.line = this.line.filter((x) => !set.has(x.id)); this.out++;
    this.ask(ids, { prio: Math.min(...mine.map((x) => x.o.prio)) }).then((m) => { void this.hand(mine, m); }, (e) => mine.forEach((x) => x.rej(e))).finally(() => { this.out--; if (this.lie) this.look(); else this.go(); });
    if (this.line.length) if (this.lie) this.look(); else this.go();
  }
}

type Entries = Pick<Work, 'key' | 'ids' | 'sourceRefs'>;
export interface FillDeps {
  now(): number; /** There is a connection, and it may be used for this. */ free(): boolean; keep(): Keep; hand(): HandLinks; /** The entries that are a work's now (whose.ts); without it, by its card in `library`. */ its?(w: Entries): Its;
  /** Nothing new now, for a while: `turned` says when it is over. */ rests?(): boolean; /** Works at once. */ hands?(): number; /** What was found is written so long after it at the latest (ms). */ late?(): number;
  /** By their numbers, many at once. */
  md(ids: string[], net: Net): Promise<WorkFacts[]>; al(ids: number[], by: 'al' | 'mal', net: Net): Promise<WorkFacts[]>; mb(w: Pick<Work, 'ids'>, net: Net): Promise<WorkFacts | null>;
  /** By names: ten in a question; then one work at a time. */
  alNames(names: string[], net: Net): Promise<WorkFacts[][]>; mdNames(w: Work, net: Net): Promise<WorkFacts[]>; mbNames(name: string, net: Net): Promise<WorkFacts[]>;
  /** … and the quick question which work is meant by a name: names and numbers without tags (mangabaka.ts); `k`: all its names, folded. Null: it cannot be asked now. */
  match?(name: string, net: Net, k: ReadonlySet<string>): Promise<WorkFacts[] | null>; /** The highest chapter of it that was read (0: none). */ reached?(key: string): number;
  engine(): MangaEngine | null; /** The extensions that may be asked now, the likeliest first; all that are there, resting ones too (null: nobody can tell). */ sources(): Promise<EngineSource[]>; living(): Promise<ReadonlySet<string> | null>; went(s: EngineSource, how: 'ok' | EngineErrorKind): void;
  /** One page of a source, in its turn beside the searches. */ turn<T>(s: EngineSource, o: { signal: AbortSignal; prio: number }, f: () => Promise<T>): Promise<T>;
  /** One question put to many extensions side by side: words, or a person's name. Settled when everybody has answered, or it is
   *  stopped, or nobody more is asked by itself. False: some were not asked. */
  everybody(q: { text?: string; person?: string }, o: { signal: AbortSignal; prio: number; atOnce: number; only(s: EngineSource): boolean; catalogues: boolean; heard(l: readonly WorkFacts[], src?: EngineSource): void }): Promise<boolean | void>;
  /** The library's works, those read last first; everything kept of one; and what was found put on the cards (false: no room). */
  library(): { key: string; work: Work }[]; get(key: string): Work | undefined; full(key: string): Promise<Work | null>; /** `ids`: the numbers it had when it was asked about. */ write(list: { key: string; work: Work; ids: Work['ids'] }[]): boolean;
  /** Its cover fetched and kept. False: there is none. */ cover(key: string, w: Work): Promise<boolean>;
  /** Works left to be asked about, for the next start. */ left(on: boolean): void;
  /** The rule for what nobody waits for (whom.ts): in which order, whether one may be asked now, and that it is. */
  rule?: Pick<typeof import('./whom'), 'inOrder' | 'mayTake' | 'taken'>;
}
const same = (a: SourceRef, b: SourceRef): boolean => a.sourceId === b.sourceId && a.url === b.url;
const known = (w: Pick<Work, 'ids'>): boolean => !!w.ids.al || !!w.ids.md?.length || !!w.ids.mb;
/** Something a catalogue would tell is missing on its card. */
export const lacks = (w: Work): boolean => !known(w) || !w.cover || !ratingOf(w);

export class Filler {
  private recs = new Map<string, Rec>(); private jobs = new Map<string, { p: Promise<Known | null>; wants: Set<Want>; stop: AbortController; on: readonly string[] }>(); private made = new Map<string, Heap>();
  private out = new Map<string, { work: Work; on: readonly string[]; ids: Work['ids'] }>(); private ops = new Map<string, Rec>(); private timer: { at: number; t: ReturnType<typeof setTimeout> } | null = null; private rest = new Map<string, { n: number; until: number }>(); private said = 0; private names = new Map<string, WorkFacts[]>(); private on: Promise<void> | null = null; private all = false; private full = 0;
  private mdAll: Batch<WorkFacts>; private alAll: Batch<WorkFacts>; private malAll: Batch<WorkFacts>; private named: Batch<WorkFacts[]>;
  constructor(private d: FillDeps, private pace = 1200) {
    this.mdAll = new Batch(100, async (ids, net) => { const l = await d.md(ids, net); return new Map(l.map((f) => [f.at.slice(3), f])); });
    this.alAll = new Batch(50, async (ids, net) => { const l = await d.al(ids.map(Number), 'al', net); return new Map(l.map((f) => [String(f.ids.al), f])); }, { more: () => this.coming > 0, rests: () => !!d.rests?.() });
    this.malAll = new Batch(50, async (ids, net) => { const l = await d.al(ids.map(Number), 'mal', net); return new Map(l.map((f) => [String(f.ids.mal), f])); });
    this.named = new Batch(10, async (names, net) => { const l = await d.alNames(names, net); return new Map(names.map((n, i) => [n, l[i] ?? []])); });
  }
  private its(w: Entries): Its { return this.d.its?.(w) ?? itsOf(shelfOf(this.d.library().map((x) => [x.key, x.work] as const), this.d.hand()), w); }
  private async read(key: string): Promise<Rec> { let r = this.recs.get(key); if (!r) { r = afresh((await this.d.keep().get<Rec>(`fill:${key}`).catch(() => undefined)) ?? {}); this.recs.set(key, r); } return r; }
  private now(w: Entries, r: Rec = {}): Rec { return isIts(r, this.its(w)) ? r : { c: r.c, ...(r.t ? { t: r.t } : {}) }; }
  private async rec(w: Entries): Promise<Rec> { return this.now(w, await this.read(w.key)); }
  /** What was found for its card and is not written there yet. */
  private waits(key: string): Work | undefined { const x = this.out.get(key); if (x && !isIts(x, this.its(x.work))) this.out.delete(key); return this.out.get(key)?.work; }
  /** Every cover found for it so far, the one of a catalogue first. (Whose each is, is looked up when it is asked for: coverOf.ts.) */
  async coversOf(key: string): Promise<Named[]> { return (await this.read(key)).c ?? []; }

  /** It may be asked about at once, whatever was written down. */
  async again(key: string): Promise<void> { const r = { ...(await this.read(key)), next: undefined, h: undefined, x: undefined, s: undefined, n: undefined, t: undefined }; this.recs.set(key, r); this.made.delete(key); if (this.d.get(key)) { this.ops.set(key, r); this.later(8000); } }

  /** What is known of a work, asked about if it never was. With nobody left who wants to know, nothing more is asked. */
  async know(w: CoverWork, o: Want): Promise<Known | null> {
    if (never(w)) return null; const r = await this.rec(w); if (o.signal.aborted) throw gone();
    // (A card that lacks nothing is not asked about again; but if they were busy or away then, nobody has said yet which cover it has.)
    if ((r.next ?? 0) > this.d.now() || (!lacks(w as Work) && r.at && !r.x)) return { work: this.waits(w.key) ?? w, covers: r.c ?? [], ...(r.x && !r.y ? { later: Math.max(MIN, (r.next ?? 0) - this.d.now()) } : {}) };
    // (One begun when it had an entry more is of no use to it.)
    const x = this.its(w); let j = this.jobs.get(w.key); if (j && !j.on.every(x.has)) j = undefined;
    if (!j) { const stop = new AbortController(), wants = new Set<Want>(); const p = this.find(w as Work, { signal: stop.signal, get prio() { return Math.min(2, ...[...wants].map((x) => x.prio)); }, get quiet() { return [...wants].every((x) => x.quiet); }, found: (c, work) => { for (const x of wants) x.found?.(c, work); } }, r).finally(() => { if (this.jobs.get(w.key) === j) this.jobs.delete(w.key); }); j = { p, wants, stop, on: x.keys }; this.jobs.set(w.key, j); }
    const mine = j; mine.wants.add(o); if (!o.quiet) this.turned();
    return new Promise((res, rej) => { const off = (): void => { mine.wants.delete(o); if (!mine.wants.size) { mine.stop.abort(); if (this.jobs.get(w.key) === mine) this.jobs.delete(w.key); } rej(gone()); }; o.signal.addEventListener('abort', off, { once: true }); mine.p.then(res, rej).finally(() => { o.signal.removeEventListener('abort', off); mine.wants.delete(o); }); });
  }

  private held = new Set<() => void>();
  /** What waits looks again: the rest is over, or somebody has come to want what nobody waited for. */
  turned(): void { for (const f of [...this.held, ...this.eyes]) f(); this.alAll.look(); }
  /** For whom it is can change without a word (the row of a cover comes into sight): looked at twice a second while something waits. */
  private eyes = new Set<() => void>(); private eye: ReturnType<typeof setInterval> | undefined;
  private watch(): void { if (this.eye) return; this.eye = setInterval(() => { for (const f of [...this.eyes]) f(); this.alAll.look(); if (!this.eyes.size && !this.alAll.waiting) { clearInterval(this.eye); this.eye = undefined; } }, 500); (this.eye as unknown as { unref?: () => void }).unref?.(); }
  /** Works on their way to a question by number, nobody waiting for them: a question that is not full lies till they are there. */
  private coming = 0;
  /** Before anything new: at once, or when it may go on. */
  private async mayGo(o: Want): Promise<void> {
    const rests = (): boolean => !!o.quiet && !!this.d.rests?.(); if (rests() && !o.signal.aborted) await new Promise<void>((ok) => { const go = (): void => { if (!o.signal.aborted && rests()) return; this.held.delete(go); o.signal.removeEventListener('abort', go); ok(); }; this.held.add(go); o.signal.addEventListener('abort', go); });
    if (o.signal.aborted) throw gone();
  }

  /** Everything kept of it, not only its card. */
  private async whole(card: Work): Promise<Work> { const base = (await this.d.full(card.key)) ?? card; return base.key === card.key ? only({ ...base, ids: { ...base.ids, ...card.ids }, sourceRefs: [...card.sourceRefs, ...base.sourceRefs.filter((r) => !card.sourceRefs.some((x) => same(x, r)))] }, this.its(card)) : card; }
  private heap(w: Work): Heap { const { keys, has } = this.its(w), had = this.made.get(w.key), m = had?.on.every(has) ? had : { facts: [], did: new Set<string>(), on: keys }; m.on = keys; this.made.delete(w.key); this.made.set(w.key, m); if (this.made.size > 400) this.made.delete(this.made.keys().next().value!); return m; }
  /** One of those asked, about one work: once each; and one that keeps failing is left alone for a while. */
  private asker(m: Heap, o: Want): { ask: Ask; failed: number; tried: Set<string> } {
    const d = this.d, x = { failed: 0, tried: new Set<string>(), ask: (async (who, id, f) => {
      if (m.did.has(id)) return; await this.mayGo(o); const h = this.rest.get(who); if (h && h.until > d.now()) { if (who !== 'match') x.failed++; return; }
      x.tried.add(id);
      try { const l = await f(); if (!l) return; /* (It cannot be asked now: nobody has said anything.) */ m.did.add(id); this.said++; this.rest.delete(who); add(m.facts, l); }
      catch (e) { if (aborted(e) || o.signal.aborted) throw gone(); if (who !== 'match') x.failed++; const n = (h?.n ?? 0) + 1; this.rest.set(who, { n, until: n >= 3 ? d.now() + 10 * MIN : 0 }); }
    }) as Ask }; return x;
  }
  /** By its numbers; then by its name: MangaBaka is asked which work it is, one name at a time but four times as often as
   *  AniList bears a question, and AniList for the number that gives, fifty at once. Whoever fails, or does not know it,
   *  leaves it to those who were asked before there was that question. */
  private async find(card: Work, o0: Want, was: Rec): Promise<Known> {
    const d = this.d, w = await this.whole(card), m = this.heap(w), stop = new AbortController(), o: Want = { signal: stop.signal, get prio() { return o0.prio; }, get quiet() { return o0.quiet; }, found: o0.found }, A = this.asker(m, o), ask = A.ask, k = keysIn(w.titles), told = new Set<string>(); const off = (): void => stop.abort(); if (o0.signal.aborted) throw gone(); o0.signal.addEventListener('abort', off, { once: true });
    let got = this.join(w, m), sure: (() => void) | undefined; const again = (): boolean => { got = this.join(w, m); if (!stop.signal.aborted) tell(got, told, o, m.on); if (got.sure) sure?.(); return got.mine.some(isCatalogue); };
    let comes = o.prio > 1; if (comes) { this.coming++; this.watch(); } const came = (): void => { if (comes) { comes = false; if (!--this.coming) this.alAll.look(); } };
    const names = namesFor(w, 'en'), net = (): Net => ({ prio: o.prio, signal: o.signal }); const proofs = async (): Promise<boolean> => { for (const id of got.ask.slice(0, 3)) await this.proof(id, w, m, ask, o); return again(); };
    // (By name: the question that is good for ten works first, then the others one by one. Where AniList's own entry stands there
    // already and only the proof is missing, its name would bring the same one.)
    const others = async (): Promise<void> => {
      if (!got.sure && got.open) await proofs(); else for (const n of names.slice(0, 2)) { if (got.sure) break; await ask('al', `n:al:${n}`, async () => near(w, k, await this.named.get(n, o) ?? [])); if (again() || await proofs()) break; }
      if (!got.sure && names.length) { await ask('md', 'n:md', async () => near(w, k, await d.mdNames(w, net()))); if (!again()) await proofs(); }
      if (!got.sure && names.length && !m.facts.some((f) => f.from === 'mb' && f.titles.length)) { /* (Of one that is never shown its number may be all there is.) */ await ask('mb', 'n:mb', async () => near(w, k, await d.mbNames(names[0], net()))); if (!again()) await proofs(); }
    };
    const match = async (): Promise<void> => {
      const had = (await this.rec(w)).n, by = new Set<string>(); if (had?.length) { const p = had.map((x) => this.tags(x, w, m, ask, o)); came(); await Promise.all(p); again(); return; }
      // (On the screen the picture its own site has is mostly there within a moment, and then nobody need be asked.)
      if (o.prio < 2) await rested(MOMENT, o.signal);
      for (const n of names) { const q = normTitle(readTitle(n).base); if (by.has(q) || by.size > 1) continue; by.add(q); await ask('match', `n:match:${q}`, async () => { const l = await d.match!(n, net(), k); return l && near(w, k, l); }); again(); if (got.sure || got.ask.length) break; }
      const l = got.ask.flatMap((id) => m.facts.filter((f) => f.brief && f.at === id && f.ids.mb).map((f) => ({ mb: f.ids.mb!, ...(f.ids.al ? { al: f.ids.al } : {}), ...(forAdults(f.rating) ? { x: 1 as const } : {}) }))).slice(0, 3); if (got.sure || !l.length) return;
      await this.note(w, l); const p = l.map((x) => this.tags(x, w, m, ask, o)); came(); await Promise.all(p); again();
    };
    /** The others, asked beside it; and whether they were through before it had said anything. */ let beside: Promise<void> | undefined, left = false;
    try {
      const own = Promise.all([...(w.ids.md ?? []).map((id) => ask('md', `md:${id}`, async () => [await this.mdAll.get(id, o)])), w.ids.al ? ask('al', `al:${w.ids.al}`, async () => { const p = this.alAll.get(String(w.ids.al), o); came(); return [await p]; }) : w.ids.mal ? ask('al', `mal:${w.ids.mal}`, async () => [await this.malAll.get(String(w.ids.mal), o)]) : null].map((p) => p?.then(again))); await own;
      const toRead = !!was.t && !m.facts.some((f) => f.from === 'mb' && !f.brief); if ((!again() || toRead) && (w.ids.mb || w.ids.al || w.ids.mu || w.ids.kt)) { await ask('mb', 'mb', async () => [await d.mb(w, net())]); again(); }
      if (!got.sure && names.length && d.match) {
        // (Who looks at it does not wait for that: from then on the others are asked beside it, and whoever is first has said it.)
        const first = match(); await new Promise<void>((ok, no) => {
          sure = ok; let done = false; const looks = (): void => { if (o.prio < 2 && !beside) { beside = others(); beside.then(() => { left = !done; ok(); }, no); } }; this.eyes.add(looks); o.signal.addEventListener('abort', () => { this.eyes.delete(looks); no(gone()); }, { once: true });
          first.then(() => { done = true; if (!beside) ok(); }, no); looks();
        });
      }
      came(); if (!got.sure) await (beside ??= others());
      // (Known by now, but perhaps not all that its tags say. On the screen nobody waits for that: it is asked about again soon.)
      const l = this.unread(w, got, m).filter((x) => !A.tried.has(`mb:${x.mb}`) && !(x === got.doubt && A.tried.has(`al:${x.al}`))); if (l.length && (o.prio > 1 || got.doubt)) { await Promise.all(l.map((x) => this.tags(x, w, m, ask, o))); again(); }
    } finally { came(); sure = undefined; o0.signal.removeEventListener('abort', off); stop.abort(); }
    if (o0.signal.aborted) throw gone(); const found = got.mine.length > 0;
    // (One of them was busy: again in a few minutes, then later and later; whoever was away for long rests by itself.)
    const t = this.unread(w, got, m).length > 0 || (!!was.t && !m.did.has('mb') && !m.facts.some((f) => f.from === 'mb' && !f.brief)), busy = t || ((A.failed > 0 || left) && !got.sure), x = busy ? Math.min(6, (this.recs.get(w.key)?.x ?? 0) + 1) : undefined, next = busy ? Math.min(DAY, 3 * MIN * 4 ** (x! - 1)) : found ? 90 * DAY : 30 * DAY;
    await this.put(w, m, got, { at: d.now(), next: d.now() + next, x, t: t ? 1 : undefined, ...(busy ? {} : { n: undefined }) }, o0.prio); return { work: got.work, covers: named(got.mine, m.on), ...(busy && !found ? { later: next } : {}) };
  }
  /** Which entries its name led to, written down before their tags are known: closed here, it goes on with those. */
  private async note(w: Work, n: NonNullable<Rec['n']>): Promise<void> { const old = await this.rec(w); if (!this.d.get(w.key)) return; const rec: Rec = { ...old, on: this.its(w).keys, n }; this.recs.set(w.key, rec); this.ops.set(w.key, rec); this.later(this.d.late?.() ?? LATE); }
  /** An entry of MangaBaka's with its tags: as AniList has it, under the number it gives; where that is not known, or not to be
   *  had, its own whole answer. One for adults needs both: MangaBaka has words for whom it shows that AniList leaves out. */
  private async tags({ mb, al, x }: Led, w: Work, m: Heap, ask: Ask, o: Want): Promise<void> {
    if (al) { await ask('al', `al:${al}`, async () => [await this.alAll.get(String(al), o)]); const has = m.facts.some((f) => f.at === `al:${al}`); if (has && !x && !isAdult(w) && !m.facts.some((f) => (f.at === `al:${al}` || f.at === `mb:${mb}`) && forAdults(f.rating))) return; }
    if (m.facts.some((f) => f.at === `mb:${mb}` && !f.brief)) return;
    await ask('mb', `mb:${mb}`, async () => { const f = await this.d.mb({ ids: { mb } }, { prio: o.prio, signal: o.signal, quiet: quietFor(w) }), had = m.facts.find((x) => x.at === f?.at && x.brief); /* (Of one that is never shown only that is kept: by its names it is known that this work is the one.) */ return [f && had && !f.titles.length ? { ...f, titles: had.titles, authors: had.authors } : f]; });
  }
  /** Entries the work is taken for whose tags could still make it one that is never shown. Till they are read it is not
   *  settled, whatever else is known of it. */
  private unread(w: Work, got: Joined, m: Heap): Led[] {
    if (never(got.work)) return []; if (got.doubt) return [got.doubt]; if (!isAdult(got.work)) return [];
    return got.mine.flatMap((f) => (f.brief && f.ids.mb && !m.did.has(`mb:${f.ids.mb}`) && !(f.ids.mb === w.ids.mb && m.did.has('mb')) ? [{ mb: f.ids.mb, al: f.ids.al }] : []));
  }
  /** (Two may be at it at once, the catalogues and the extensions: whoever writes last writes what both have heard by then,
   *  and what the one before knew of whom it is for stays. Nothing is written when it has lost an entry meanwhile.) */
  private async put(w: Work, m: Heap, had: { work: Work; mine: WorkFacts[] }, more: Partial<Rec>, prio: number): Promise<void> {
    const old = await this.rec(w), x = this.its(w); if (!m.on.every(x.has)) return; const now = this.join(w, m), got = now.mine.length >= had.mine.length ? now : had, c = named(got.mine, m.on).map((y) => ({ ...y, url: lasting(y.url) ?? '' })).filter((y) => y.url); const rec: Rec = { ...old, ...more, on: x.keys, ...(got.mine.length ? { y: 1 as const } : {}), c: [...c, ...(old.c ?? []).filter((y) => !c.some((z) => z.url === y.url))].slice(0, 12) };
    this.recs.set(w.key, rec); if (!this.d.get(w.key)) return; /* (Not the library's: known until the app closes.) */ this.ops.set(w.key, rec); if (got.mine.length) { const work = carried(got.work, this.waits(w.key)); this.out.set(w.key, { ids: w.ids, ...this.out.get(w.key), work, on: x.keys }); } this.later(prio < 2 ? SOON : this.d.late?.() ?? LATE);
  }

  /** The extensions, all of them side by side, till `signal` stops it: a good cover is found, or (`one`) somebody who has
   *  the work. By its name in the language of each, then by its other name, then by who made it. True: everybody was
   *  asked, or enough of them. */
  async hunt(card: CoverWork, o: Want & { one?: boolean }): Promise<boolean> {
    const d = this.d; if (never(card)) return true; const r = await this.rec(card); /* (Some were left out, behind his back or a day ago: his screen goes on with the next of them.) */ if ((r.h ?? 0) > d.now() && !(r.s && o.prio < 2 && d.now() - (r.hs ?? 0) >= DAY)) return !r.s; if (o.signal.aborted) throw gone();
    const w = await this.whole(card as Work), k = keysIn(w.titles), m = this.heap(w), stop = new AbortController(), on = { signal: stop.signal, prio: o.prio, quiet: o.quiet }, A = this.asker(m, on), told = new Set<string>(); const off = (): void => stop.abort(); o.signal.addEventListener('abort', off, { once: true });
    let got = this.join(w, m), since = 0, proofs = 0, answers = 0, some = false, every = true; const before = got.mine.length, late: Promise<unknown>[] = []; const hit = (): boolean => got.mine.some((f) => f.ref);
    const look = (): void => { got = this.join(w, m); tell(got, told, o, m.on); if (o.one && hit()) stop.abort(); };
    const prove = (id: string): void => { if (proofs++ < 12) late.push(this.proof(id, w, m, A.ask, on).then(look, () => undefined)); };
    // (Of a hundred entries only those with one of its names are weighed. An equal name alone is no proof; its page may be.)
    const heard = (l: readonly WorkFacts[], src?: EngineSource): void => {
      if (stop.signal.aborted) return; this.said++; answers++; if (src) this.learn(l); if (hit() && ++since > 16) { stop.abort(); return; } const mine = near(w, k, l); if (!mine.length) return; add(m.facts, mine); look();
      for (const id of got.ask.filter((x) => mine.some((f) => f.at === x)).slice(0, 2)) prove(id);
    };
    const drain = async (): Promise<void> => { for (let i = 0; i < late.length; i++) await late[i]; }, all = o.prio > 1 ? 4 : 8, over = (): boolean => stop.signal.aborted;
    const everybody = async (...q: Parameters<FillDeps['everybody']>): Promise<void> => { if ((await d.everybody(...q)) === false) every = false; };
    try {
      const had = near(w, k, [...k].flatMap((x) => this.names.get(x) ?? [])); if (had.length) { add(m.facts, had); look(); for (const id of got.ask.slice(0, 3)) prove(id); }
      // (What a source said before is looked at first: often nobody else need be asked.)
      if (had.length) await Promise.race([drain().then(() => (hit() ? rested(1500, stop.signal) : undefined)), rested(2500, stop.signal)]);
      const may = (d.engine() ? await d.sources() : []).filter((s) => s.warning !== 'adult' || isAdult(w)), ids = new Set(may.map((s) => s.id)); some = may.length > 0;
      const byName = async (nth: number): Promise<void> => { const of = new Map<string, Set<string>>(); for (const s of may) { const n = namesFor(w, s.lang)[nth]; if (n) (of.get(n) ?? of.set(n, new Set()).get(n)!).add(s.id); } await Promise.all([...of].map(([text, set]) => everybody({ text }, { ...on, atOnce: Math.max(2, Math.round((all * set.size) / may.length)), only: (s) => set.has(s.id), catalogues: false, heard }))); await drain(); };
      if (!over()) await byName(0); const name = namesFor(w, 'en')[0], who = w.authors.find((a) => a.length > 2);
      // (A catalogue shows the likeliest few in a question for ten: now it is asked for a whole page of them.)
      if (!over() && !got.sure && name) { await everybody({ text: name }, { ...on, atOnce: 1, only: () => false, catalogues: true, heard }); await drain(); }
      if (!over() && !hit()) await byName(1);
      if (!over() && !hit() && who) { await everybody({ person: who }, { ...on, atOnce: all, only: (s) => ids.has(s.id), catalogues: !got.sure, heard }); await drain(); }
      if (o.signal.aborted) throw gone(); return hit() || (some && every && answers > 0);
    } finally {
      o.signal.removeEventListener('abort', off); const whole = answers > 0 && (hit() || !o.signal.aborted), s = hit() || every ? undefined : (r.s ?? 0) + 1; stop.abort();
      if (whole || got.mine.length > before) await this.put(w, m, got, whole ? { h: d.now() + (hit() ? 7 : s ? Math.min(30, 2 ** (s - 1)) : some ? 30 : 1) * DAY, s, hs: s && o.prio < 2 ? d.now() : r.hs } : {}, o.prio);
    }
  }
  /** Found by its name in the list of an extension, which says no more than a name and a cover: its page there is read once,
   *  for the story, who made it and its tags. */
  private async page(card: Work, o: Want): Promise<void> {
    if (known(card) || (!this.made.get(card.key)?.facts.length && !(await this.rec(card)).h)) return; const w = await this.whole(card), m = this.heap(w), { work } = this.join(w, m); if (known(work) || work.synopses.length) return;
    const mine = new Set(work.sourceRefs.map((r) => r.sourceId)), all = (this.d.engine() ? await this.d.sources() : []).filter((x) => mine.has(x.id)), R = this.d.rule, s = (R ? R.inOrder(all.filter((x) => o.prio < 2 || R.mayTake(x))) : all)[0], at = s && work.sourceRefs.find((r) => r.sourceId === s.id); if (!at) return;
    const n = m.facts.length, had = m.did.size; await this.proof(`src:${at.sourceId}|${at.url}`, w, m, this.asker(m, o).ask, o); if (m.did.size > had || m.facts.length > n) await this.put(w, m, this.join(w, m), {}, o.prio);
  }
  /** What a source said of works nobody asked about, by their names. */
  private learn(l: readonly WorkFacts[]): void { for (const f of l) for (const k of keysIn(f.titles.slice(0, 1))) { const a = this.names.get(k); if (a) { if (a.length < 6 && !a.some((x) => x.at === f.at)) a.push(f); } else { this.names.set(k, [f]); if (this.names.size > 4000) this.names.delete(this.names.keys().next().value!); } } }

  /** What of it is the same work, by works.ts, brought onto the work as it is kept: its key, its places, its first name.
   *  Whoever told no tags (`brief`) shows which entry it is, and nothing of that is told, shown or kept before another has told them: it
   *  may be one that is never to be seen. What MangaBaka leaves to AniList's word (`perhaps`) counts once AniList has answered
   *  that it does not have the work; while AniList is away it is in `doubt`, and no catalogue's cover of it is told or kept. */
  private join(w: Work, m: Pick<Heap, 'facts' | 'did'>): Joined {
    const facts = m.facts.map((f) => (f.perhaps && m.did.has(`al:${f.ids.al}`) && !m.facts.some((x) => x.at === `al:${f.ids.al}`) ? { ...f, young: olderOf(f.young, f.perhaps), perhaps: undefined } : f)); if (!facts.length) return { work: w, mine: [], ask: [], sure: false }; const n = this.d.reached?.(w.key), r = buildWorks([{ ...own(w, facts.find((f) => f.at === w.key)), ...(n ? { reached: n } : {}) }, ...facts.filter((f) => f.at !== w.key)], this.d.hand()), key = r.of.get(w.key), x = r.works.find((y) => y.key === key); if (!x) return { work: w, mine: [], ask: [], sure: false };
    const mine = facts.filter((f) => r.of.get(f.at) === key || f.at === w.key || (f.ref && w.sourceRefs.some((x) => same(x, f.ref!)))), asked = [...new Set([...r.maybe.filter((p) => p.a === key || p.b === key).flatMap((p) => p.ask), ...r.ask.filter((a) => a.for.includes(key!)).map((a) => a.id)])].filter((id) => id !== w.key && !facts.some((f) => f.at === id && (f.full || (f.brief && f.ids.al && facts.some((y) => y.at === `al:${f.ids.al}`))))); const brief = mine.filter((f) => f.brief); if (brief.length && !mine.some((f) => isCatalogue(f) && !f.brief)) { const g = this.join(w, { did: m.did, facts: facts.filter((f) => !f.brief) }); return { ...g, ask: [...new Set([...brief.map((f) => f.at), ...asked])], sure: false }; } const other = new Set(r.maybe.flatMap((p) => (p.a === key ? [p.b] : p.b === key ? [p.a] : []))), open = facts.some((f) => f.from === 'al' && other.has(r.of.get(f.at)!)); if (!mine.length) return { work: w, mine, ask: asked, sure: false, open };
    const refs = [...w.sourceRefs, ...x.sourceRefs.filter((a) => !w.sourceRefs.some((b) => same(a, b)))], editions = [...x.editions, ...w.editions.filter((e) => !x.editions.some((y) => y.id === e.id))];
    const work = carried({ ...x, key: w.key, sourceRefs: refs, editions, synopses: [...x.synopses, ...w.synopses.filter((s) => !x.synopses.some((y) => y.lang === s.lang))], cover: mine.find((f) => f.cover && lasting(f.cover))?.cover ?? w.cover }, w);
    const p = mine.find((f) => f.perhaps && !facts.some((x) => x.at === `al:${f.ids.al}`)), doubt = p && isAdult(work) && !never(work) ? { mb: p.ids.mb!, al: p.ids.al } : undefined;
    if (doubt && mine.some((f) => isCatalogue(f) && f.cover)) return this.join(w, { did: m.did, facts: facts.map((f) => (isCatalogue(f) && f.cover ? { ...f, cover: undefined } : f)) });
    return { work, mine, doubt, ask: asked, sure: known(work), open };
  }
  /** One more page that may tell whether two are one. */
  private async proof(id: string, w: Work, m: Heap, ask: Ask, o: Want): Promise<void> {
    const [, kind, rest] = /^(al|md|mb|src):(.+)$/.exec(id) ?? []; if (kind === 'mb') return this.tags({ mb: Number(rest), al: m.facts.find((f) => f.at === id)?.ids.al }, w, m, ask, o); if (kind === 'md') return ask('md', id, async () => [await this.mdAll.get(rest, o)]); if (kind === 'al') return ask('al', id, async () => [await this.alAll.get(rest, o)]); if (kind !== 'src') return;
    const i = rest.indexOf('|'), s = (await this.d.sources()).find((x) => x.id === rest.slice(0, i)), e = this.d.engine(); const R = o.prio > 1 ? this.d.rule : undefined; if (s && e && (!R || R.mayTake(s))) await ask(`src:${s.id}`, `d:${id}`, async () => { R?.taken(s); return [sourceFacts(await this.at(s, o, () => e.details(s.id, rest.slice(i + 1), o.signal)), s, { full: true })]; });
  }
  turn<T>(s: EngineSource, o: { signal: AbortSignal; prio: number }, f: () => Promise<T>): Promise<T> { return this.d.turn(s, o, f); }
  /** A page of a source, in its turn; how it went is noted. */
  async at<T>(s: EngineSource, o: { signal: AbortSignal; prio: number }, f: () => Promise<T>): Promise<T> { try { const v = await this.d.turn(s, o, f); this.d.went(s, 'ok'); return v; } catch (e) { const k = (e as { kind?: EngineErrorKind }).kind; if (k && !aborted(e)) this.d.went(s, k); throw e; } }

  /** A cover's address that worked, for the card. */
  address(key: string, url: string): void { const w = this.waits(key) ?? this.d.get(key); if (!w || w.cover === url) return; this.out.set(key, { ids: w.ids, ...this.out.get(key), work: { ...w, cover: url }, on: this.its(w).keys }); this.later(this.d.late?.() ?? LATE); }
  private later(ms: number): void { const at = this.d.now() + ms; if (this.timer && this.timer.at <= at) return; if (this.timer) clearTimeout(this.timer.t); const t = setTimeout(() => { this.timer = null; void this.flush(); }, ms); (t as unknown as { unref?: () => void }).unref?.(); this.timer = { at, t }; }
  /** Written down: the cards in one go, then that they were asked about. */
  async flush(): Promise<void> {
    if (this.timer) { clearTimeout(this.timer.t); this.timer = null; } const list = [...this.out.keys()].flatMap((key) => { const work = this.waits(key), x = this.out.get(key); return work && x ? [{ key, work, ids: x.ids }] : []; }), ops = [...this.ops]; this.out.clear(); this.ops.clear();
    // (No room: they are asked about again another day, not only when their time is over.)
    if (list.length && (this.full > this.d.now() || !this.d.write(list))) { if (this.full <= this.d.now()) this.full = this.d.now() + 10 * MIN; const left = new Set(list.map((x) => x.key)); for (const o of ops) if (left.has(o[0])) { const day = this.d.now() + DAY; o[1] = { ...o[1], next: Math.min(o[1].next ?? day, day), ...(o[1].h ? { h: Math.min(o[1].h, day) } : {}) }; this.recs.set(o[0], o[1]); } }
    if (ops.length) await this.d.keep().write(ops.map(([k, r]) => [`fill:${k}`, r])).catch(() => undefined);
  }

  /** Goes through the library, if it is not at it already: what nobody was asked about yet, and covers not kept yet. */
  wake(): Promise<void> { return (this.on ??= this.run().catch(() => undefined).finally(() => { this.on = null; })); }
  private async run(): Promise<void> {
    const d = this.d; if (!d.free()) { d.left(true); return; } if (!this.all) { for (const [k, r] of await d.keep().many<Rec>('fill:')) if (!this.recs.has(k)) this.recs.set(k, afresh(r)); this.all = true; } const living = await d.living();
    /** (Whether it may be asked for again already is the covers' own affair: it does not hang on what a catalogue said.) */
    const rec = (w: Work): Rec => this.now(w, this.recs.get(w.key)), cardless = (w: Work): boolean => !rec(w).p, asks = (w: Work): boolean => (lacks(w) || !!this.recs.get(w.key)?.t) && (rec(w).next ?? 0) <= d.now();
    /** (Every extension it was read from is gone: another one may have it.) */
    const homeless = (w: Work): boolean => !!living?.size && w.sourceRefs.length > 0 && !w.sourceRefs.some((r) => living.has(r.sourceId)) && (rec(w).h ?? 0) <= d.now();
    const all = d.library(), open = await inBites(all, ({ work }) => !never(work) && (asks(work) || cardless(work) || homeless(work))), todo = all.filter((_, i) => open[i]).map((x) => x.key), stop = new AbortController(), o: Want = { signal: stop.signal, prio: 2, quiet: true }; if (todo.length) d.left(true);
    for (let i = 0; i < todo.length; i += 60) {
      await this.mayGo(o); if (!d.free()) { await this.flush(); return; } const part = todo.slice(i, i + 60), said = this.said; let asked = 0;
      // (The covers do not wait till everybody has been asked about everything: each goes on once it has what it needs.)
      const told = new Map(part.map((key) => { const w = d.get(key); if (!w || !asks(w)) return [key, null] as const; asked++; return [key, this.know(w, o).catch(() => null)] as const; }));
      const each = async (f: (key: string) => Promise<void>): Promise<void> => { const line = [...part]; await Promise.all(Array.from({ length: d.hands?.() ?? 3 }, async () => { for (let key = line.shift(); key && d.free(); key = line.shift()) { await this.mayGo(o); await f(key); } })); };
      await each(async (key) => { const w = d.get(key); if (w && cardless(w) && await d.cover(key, w).catch(() => false)) { const r: Rec = { ...(await this.rec(w)), on: this.its(w).keys, p: 1 }; this.recs.set(key, r); this.ops.set(key, r); } });
      await each(async (key) => { await told.get(key); const x = this.waits(key) ?? d.get(key); if (x && homeless(x)) { asked++; await this.hunt(x, { ...o, one: true }).catch(() => false); } });
      await each(async (key) => { const x = this.waits(key) ?? d.get(key); if (x) await this.page(x, o).catch(() => undefined); });
      await Promise.all(told.values());
      // (Nobody at all has said anything: it is the connection, or a day on which nothing answers.)
      await this.flush(); if (asked > 4 && this.said === said) return; await new Promise((r) => setTimeout(r, this.pace));
    }
    d.left(!d.free()); /* (Stopped among the last of them: some may be left.) */
  }
}
interface Joined { work: Work; mine: WorkFacts[]; ask: string[]; sure: boolean; /** An entry of AniList's may be it. */ open?: boolean; /** Whether it may ever be shown hangs on what AniList says of it. */ doubt?: Led }
interface Heap { facts: WorkFacts[]; did: Set<string>; /** The entries it had when they were asked. */ on: readonly string[] }
type Ask = (who: string, id: string, f: () => Promise<readonly (WorkFacts | null | undefined)[] | null | undefined>) => Promise<void>;
const rested = (ms: number, signal: AbortSignal): Promise<void> => new Promise((res) => { if (signal.aborted) { res(); return; } const off = (): void => { clearTimeout(t); signal.removeEventListener('abort', off); res(); }, t = setTimeout(off, ms); signal.addEventListener('abort', off); });
const isCatalogue = (f: WorkFacts): boolean => f.from === 'al' || f.from === 'md' || f.from === 'mb';
/** Their covers, a catalogue's before an extension's, each with the entry it is of. */
const named = (l: readonly WorkFacts[], on: readonly string[]): Named[] => l.filter((f) => f.cover).map((f): Named => ({ by: isCatalogue(f) ? (f.from as 'al' | 'md' | 'mb') : 'src', url: f.cover!, ...(f.ref ? { s: f.ref.sourceId } : {}), at: f.at, on })).sort((a, b) => Number(a.by === 'src') - Number(b.by === 'src'));
function tell(got: { work: Work; mine: readonly WorkFacts[] }, told: Set<string>, o: Want, on: readonly string[]): void { if (o.found) for (const c of named(got.mine, on)) { const id = `${c.s ?? c.by} ${c.url}`; if (!told.has(id)) { told.add(id); o.found(c, got.work); } } }
/** The work as it is kept, and what its own page says of it now, as one. */
function own(w: Work, page?: WorkFacts): WorkFacts { const f = factsOfWork(w); if (!page) return f; const has = new Set(page.titles.map((t) => normTitle(t.text))); return { ...page, full: true, ids: { ...f.ids, ...page.ids }, titles: [...page.titles, ...f.titles.filter((t) => !has.has(normTitle(t.text))).map((t) => (page.titles.length ? { ...t, kind: 'alt' as const } : t))], authors: page.authors.length ? page.authors : f.authors }; }
/** Put with what is known; an entry's own page takes the place of what a list said of it. */
function add(facts: WorkFacts[], l: readonly (WorkFacts | null | undefined)[]): void { for (const x of l) { if (!x) continue; const i = facts.findIndex((y) => y.at === x.at); if (i < 0) facts.push(x); else if (x.full || !facts[i].full) facts[i] = x; } }
const keysIn = (l: Work['titles']): Set<string> => new Set(l.flatMap((t) => [normTitle(t.text), normTitle(readTitle(t.text).base)]).filter((k) => k.length > 1));
/** Those with one of its names (`k`): a similar one is another work. */
const near = (w: Work, k: ReadonlySet<string>, l: readonly WorkFacts[]): WorkFacts[] => l.filter((f) => f.ids.md?.some((x) => w.ids.md?.includes(x)) || (!!f.ids.al && f.ids.al === w.ids.al) || (f.ref && w.sourceRefs.some((x) => same(x, f.ref!))) || [...keysIn(f.titles)].some((x) => k.has(x)));

/* ---------- as the app uses it ---------- */
const FLAG = 'kt.tmp.mangaFill', ANY = 'kt.tmp.mangaFillAny'; let one: Filler | null = null; let again: ReturnType<typeof setTimeout> | undefined;
/** Also over mobile data: the reader's choice, for what comes by itself. What stands on the screen is not asked about it. */
export const overMobile = (): boolean => { try { return localStorage.getItem(ANY) === '1'; } catch { return false; } };
export function setOverMobile(on: boolean): void { try { if (on) localStorage.setItem(ANY, '1'); else localStorage.removeItem(ANY); } catch { /* full */ } if (on) wakeFill(); }
export const waitsFill = (): boolean => { try { return !!localStorage.getItem(FLAG); } catch { return false; } };
const phone = (): boolean => { try { return isPhone(); } catch { return false; } }; // (no page at all: a test)
/** (As liveUpdates.ts says it, which brings the player with it.) */
const metered = (): boolean => { const c = (navigator as { connection?: { saveData?: boolean; metered?: boolean; type?: string } }).connection; return !!c && (!!c.saveData || !!c.metered || c.type === 'cellular'); };
let deps: FillDeps | null = null;
export function filler(): Filler { return (one ??= new Filler(deps ?? lazy())); }
/** (Tests bring their own.) */
export function useFiller(d: FillDeps | null, pace?: number): void { deps = d; one = d ? new Filler(d, pace) : null; }
type Mods = [typeof import('./library'), typeof import('./alManga'), typeof import('./mangadex'), typeof import('./mangabaka'), typeof import('./policy'), typeof import('./sourceHealth'), typeof import('./engine'), typeof import('./prefs'), typeof import('./coverOf'), typeof import('./lang'), typeof import('./whom')];
let mods: Mods | null = null; const load = async (): Promise<Mods> => (mods ??= await Promise.all([import('./library'), import('./alManga'), import('./mangadex'), import('./mangabaka'), import('./policy'), import('./sourceHealth'), import('./engine'), import('./prefs'), import('./coverOf'), import('./lang'), import('./whom')]));
/** A chapter is being read, or something was tapped and is on its way. */
const reading = (): boolean => { if (typeof document === 'undefined') return false; const l = asked(); return location.hash.startsWith('#/manga/read') || !!document.querySelector('.mr-root') || l.running.open + l.waiting.open > 0; };
/** (A phone that bears less than usual is hot, or saves its battery: pace.ts. A computer bears the same always.) */
/** He is somewhere else: the app is not what is seen, or Manga was left. */
const elsewhere = (): boolean => (mods ? !mods[10].mayWork() : appAway());
const busy = (): boolean => elsewhere() || reading() || room().later < 2;
let resting = false, looks: ReturnType<typeof setTimeout> | undefined, behind: import('./askAll').Turns | undefined; const AFTER = (globalThis as { __ktFillRest?: number }).__ktFillRest ?? 2500;
/** Whether it rests now. It goes on a moment after there is nothing any more to rest for, not in the middle of coming back. */
function rests(): boolean { if (!resting && busy()) { resting = true; look(); } return resting; }
function look(): void {
  clearTimeout(looks); if (!resting) return; const b = busy(); if (b && elsewhere()) return; /* (Told when he is back.) */
  looks = setTimeout(() => { if (b || busy()) { look(); return; } resting = false; behind?.give('', true); /* (Nobody's place: only so that its line looks again.) */ one?.turned(); }, AFTER);
}
function lazy(): FillDeps {
  let screen: import('./askAll').Turns | undefined; const turns = async (prio: number): Promise<import('./askAll').Turns> => {
    const A = await import('./askAll'); if (prio < 2) return (screen ??= new A.Turns(20)); if (!behind) { behind = new A.Turns(6, 1); const may = behind.free; behind.free = (host) => !rests() && may(host); } return behind;
  };
  // (Asked for with every work, and thousands long: gone through again when it is another list, or something else is switched on.)
  let last: { of: EngineSource[]; by: string; at: number; near: EngineSource[]; here: ReadonlySet<string> } | null = null;
  const here = async (): Promise<NonNullable<typeof last> | null> => {
    const [, , , , P, H, N, R, , L] = await load(); const e = N.mangaEngine(); if (!e) return null; const l = await e.sources().catch((): EngineSource[] => []), p = R.mangaPrefs(), langs = R.readingLangs(p), by = JSON.stringify([P.adultOn(), p.off, p.sources, langs]); if (last && last.by === by && Date.now() - last.at < MIN && N.sameSources(l, last.of)) return last;
    const pin = new Map(p.sources.map((id, i) => [id, i])), off = new Set(p.off), all = P.sourcesAllowed(l).filter((s) => s.supported && !off.has(s.id)), rank = new Map<string, number[]>();
    for (const s of all) { const i = langs.findIndex((x) => L.langMatch(L.langTag(s.lang), x) > 0); if (i >= 0 || s.lang === 'all') rank.set(s.id, [pin.get(s.id) ?? 1e3, H.didWell(s) ? 0 : 1, i < 0 ? 99 : i]); }
    return (last = { of: l, by, at: Date.now(), here: new Set(all.map((s) => s.id)), near: all.filter((s) => rank.has(s.id)).sort((a, b) => { const x = rank.get(a.id)!, y = rank.get(b.id)!; return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; }) });
  };
  return {
    now: Date.now, keep, hand: () => mods?.[0].handLinks() ?? { same: [], apart: [] }, its: (w) => itsOf(mods?.[0].shelf() ?? shelfOf([]), w),
    free: () => navigator.onLine !== false && (overMobile() || !metered()), rests, hands: () => (phone() ? 1 : 3), late: () => (phone() ? MIN : LATE),
    md: async (ids, net) => (await load())[2].mdByIds(ids, net), al: async (ids, by, net) => (await (await load())[1].mangaByIds(ids, net, by)).map((x) => x.facts), mb: async (w, net) => (await load())[3].mbOf(w, net),
    alNames: async (n, net) => (await load())[1].mangaByNames(n, net), mdNames: async (w, net) => (await load())[2].mdOf(w, net), mbNames: async (n, net) => (await load())[3].mbSearch(n, net, 25), match: async (n, net, k) => (await load())[3].mbMatch(n, net, k),
    reached: (key) => { const e = mods?.[0].libraryPort.get(key); let top = 0; for (const k of e ? [...e.readKeys, ...(e.last ? [e.last.key] : [])] : []) { const n = /^n:(\d+)/.exec(k); if (n) top = Math.max(top, Number(n[1])); } return top; },
    get rule() { return mods?.[10]; },
    engine: () => mods?.[6].mangaEngine() ?? null, went: (s, how) => mods?.[5].went(s, how), turn: async (s, x, f) => { const T = await turns(x.prio), { hostOf } = await import('./askAll'); return T.run(hostOf(s), x.signal, f); },
    async sources() { const l = await here(), H = mods![5]; return l ? l.near.filter((s) => !H.resting(s)) : []; },
    async living() { return (await here())?.here ?? null; },
    async everybody(q, x) {
      const [A, Q, T] = await Promise.all([import('./askAll'), import('./query'), turns(x.prio)]); if (x.signal.aborted) return false; const query = { ...Q.emptyQuery(), text: q.text ?? '', people: q.person ? [{ name: q.person, role: 'any' as const, want: 1 as const }] : [] };
      return new Promise<boolean>((res) => { const h = A.askAll(query, (a) => { if (a.done) { h.stop(); res(a.asked + a.waiting.length + a.resting >= a.of); } }, { signal: x.signal, engine: () => mods?.[6].mangaEngine() ?? null, atOnce: x.atOnce, fill: 1e9, heard: x.heard, mine: true, only: x.only, catalogues: x.catalogues, turns: T, lendMs: 1000, need: () => (x.prio > 1 ? 2 : 1) }); x.signal.addEventListener('abort', () => res(false), { once: true }); });
    },
    library: () => mods?.[0].mangaLibrary({ sort: 'read' }).map((e) => ({ key: e.workKey, work: e.work })) ?? [], get: (key) => mods?.[0].libraryPort.get(key)?.work, full: async (key) => (await load())[0].fullWork(key, { all: true }), write: (l) => mods?.[0].fillWorks(l) ?? false,
    async cover(key, w) { const C = await (await load())[8].covers(); let got = false; await C.want({ key, work: w, lib: true }, () => { got = true; }, 2).done; return got; },
    left: (on) => { try { if (on) localStorage.setItem(FLAG, '1'); else localStorage.removeItem(FLAG); } catch { /* full */ } },
  };
}
let begun = false;
/** Goes on with it: when the section is opened, and when a backup has come in. */
export function wakeFill(): void {
  begun = true; void load().then(() => filler().wake()).then(() => { clearTimeout(again); if (waitsFill()) again = setTimeout(() => wakeFill(), 10 * MIN); }).catch(() => undefined);
}
if (typeof window !== 'undefined') { window.addEventListener('online', () => { if (begun && waitsFill()) wakeFill(); }); onStrain(look); window.addEventListener('hashchange', () => look()); const put = (): void => { if (one) void one.flush(); }; window.addEventListener('pagehide', put); if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') put(); else look(); }); }
