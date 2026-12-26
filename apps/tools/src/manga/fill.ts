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
import { isAdult, ratingOf } from './rated';
import type { SourceRef, Work, WorkFacts } from './types';
import { normTitle, readTitle } from './titles';
import { isIts, itsOf, named as tells, only, shelfOf, type Its } from './whose';
import { buildWorks, type HandLinks } from './works';
import { isPhone } from '../player/prefs';

interface Rec { on?: readonly string[]; at?: number; next?: number; x?: number; h?: number; y?: 1; c?: Named[]; p?: 1; s?: number; hs?: number }
const afresh = (r: Rec): Rec => { if (!r.c?.some((c) => !c.at && !c.on)) return r; const c = r.c.map((x) => { const at = x.at || x.on ? undefined : tells(x.url); return at ? { ...x, at, on: [at] } : x; }); return c.every((x) => x.at || x.on) ? { ...r, c } : r.p ? { p: r.p } : {}; };
const DAY = 864e5, MIN = 60_000; const SOON = 5000, LATE = 20_000; const gone = (): Error => new DOMException('not wanted any more', 'AbortError'); const aborted = (e: unknown): boolean => (e as { name?: string; kind?: string })?.name === 'AbortError' || (e as { kind?: string })?.kind === 'cancelled';
interface Want { signal: AbortSignal; prio: number; quiet?: boolean; found?: (c: Named, work: Work) => void }

class Batch<V> {
  private line: { id: string; o: Want; res: (v: V | undefined) => void; rej: (e: unknown) => void }[] = []; private out = 0; private timer: ReturnType<typeof setTimeout> | undefined;
  constructor(private most: number, private ask: (ids: string[], net: Net) => Promise<Map<string, V>>, private wait = 60) {}
  get(id: string, o: Want): Promise<V | undefined> {
    return new Promise((res, rej) => { if (o.signal.aborted) { rej(gone()); return; } const x = { id, o, res, rej }; o.signal.addEventListener('abort', () => { if (this.line.includes(x)) { this.line = this.line.filter((y) => y !== x); rej(gone()); } }, { once: true }); this.line.push(x); this.timer ??= setTimeout(() => this.go(), this.wait); });
  }
  private go(): void {
    this.timer = undefined; if (!this.line.length || this.out >= 2 || (this.out && this.line.every((x) => x.o.prio > 1))) return;
    this.line.sort((a, b) => a.o.prio - b.o.prio); const ids = [...new Set(this.line.map((x) => x.id))].slice(0, this.most), set = new Set(ids), mine = this.line.filter((x) => set.has(x.id)); this.line = this.line.filter((x) => !set.has(x.id)); this.out++;
    this.ask(ids, { prio: Math.min(...mine.map((x) => x.o.prio)) }).then((m) => mine.forEach((x) => x.res(m.get(x.id))), (e) => mine.forEach((x) => x.rej(e))).finally(() => { this.out--; this.go(); });
    if (this.line.length) this.go();
  }
}

type Entries = Pick<Work, 'key' | 'ids' | 'sourceRefs'>;
export interface FillDeps {
  now(): number; free(): boolean; keep(): Keep; hand(): HandLinks; its?(w: Entries): Its;
  rests?(): boolean; hands?(): number; late?(): number;
  md(ids: string[], net: Net): Promise<WorkFacts[]>; al(ids: number[], by: 'al' | 'mal', net: Net): Promise<WorkFacts[]>; mb(w: Work, net: Net): Promise<WorkFacts | null>;
  alNames(names: string[], net: Net): Promise<WorkFacts[][]>; mdNames(w: Work, net: Net): Promise<WorkFacts[]>; mbNames(name: string, net: Net): Promise<WorkFacts[]>;
  engine(): MangaEngine | null; sources(): Promise<EngineSource[]>; living(): Promise<ReadonlySet<string> | null>; went(s: EngineSource, how: 'ok' | EngineErrorKind): void;
  turn<T>(s: EngineSource, o: { signal: AbortSignal; prio: number }, f: () => Promise<T>): Promise<T>;
  everybody(q: { text?: string; person?: string }, o: { signal: AbortSignal; prio: number; atOnce: number; only(s: EngineSource): boolean; catalogues: boolean; heard(l: readonly WorkFacts[], src?: EngineSource): void }): Promise<boolean | void>;
  library(): { key: string; work: Work }[]; get(key: string): Work | undefined; full(key: string): Promise<Work | null>; write(list: { key: string; work: Work; ids: Work['ids'] }[]): boolean;
  cover(key: string, w: Work): Promise<boolean>;
  left(on: boolean): void;
  rule?: Pick<typeof import('./whom'), 'inOrder' | 'mayTake' | 'taken'>;
}
const same = (a: SourceRef, b: SourceRef): boolean => a.sourceId === b.sourceId && a.url === b.url;
const known = (w: Pick<Work, 'ids'>): boolean => !!w.ids.al || !!w.ids.md?.length || !!w.ids.mb;
export const lacks = (w: Work): boolean => !known(w) || !w.cover || !ratingOf(w);

export class Filler {
  private recs = new Map<string, Rec>(); private jobs = new Map<string, { p: Promise<Known | null>; wants: Set<Want>; stop: AbortController; on: readonly string[] }>(); private made = new Map<string, Heap>();
  private out = new Map<string, { work: Work; on: readonly string[]; ids: Work['ids'] }>(); private ops = new Map<string, Rec>(); private timer: { at: number; t: ReturnType<typeof setTimeout> } | null = null; private rest = new Map<string, { n: number; until: number }>(); private said = 0; private names = new Map<string, WorkFacts[]>(); private on: Promise<void> | null = null; private all = false; private full = 0;
  private mdAll: Batch<WorkFacts>; private alAll: Batch<WorkFacts>; private malAll: Batch<WorkFacts>; private named: Batch<WorkFacts[]>;
  constructor(private d: FillDeps, private pace = 1200) {
    this.mdAll = new Batch(100, async (ids, net) => { const l = await d.md(ids, net); return new Map(l.map((f) => [f.at.slice(3), f])); });
    this.alAll = new Batch(50, async (ids, net) => { const l = await d.al(ids.map(Number), 'al', net); return new Map(l.map((f) => [String(f.ids.al), f])); });
    this.malAll = new Batch(50, async (ids, net) => { const l = await d.al(ids.map(Number), 'mal', net); return new Map(l.map((f) => [String(f.ids.mal), f])); });
    this.named = new Batch(10, async (names, net) => { const l = await d.alNames(names, net); return new Map(names.map((n, i) => [n, l[i] ?? []])); });
  }
  private its(w: Entries): Its { return this.d.its?.(w) ?? itsOf(shelfOf(this.d.library().map((x) => [x.key, x.work] as const), this.d.hand()), w); }
  private async read(key: string): Promise<Rec> { let r = this.recs.get(key); if (!r) { r = afresh((await this.d.keep().get<Rec>(`fill:${key}`).catch(() => undefined)) ?? {}); this.recs.set(key, r); } return r; }
  private now(w: Entries, r: Rec = {}): Rec { return isIts(r, this.its(w)) ? r : { c: r.c }; }
  private async rec(w: Entries): Promise<Rec> { return this.now(w, await this.read(w.key)); }
  private waits(key: string): Work | undefined { const x = this.out.get(key); if (x && !isIts(x, this.its(x.work))) this.out.delete(key); return this.out.get(key)?.work; }
  async coversOf(key: string): Promise<Named[]> { return (await this.read(key)).c ?? []; }

  async again(key: string): Promise<void> { const r = { ...(await this.read(key)), next: undefined, h: undefined, x: undefined, s: undefined }; this.recs.set(key, r); this.made.delete(key); if (this.d.get(key)) { this.ops.set(key, r); this.later(8000); } }

  async know(w: CoverWork, o: Want): Promise<Known | null> {
    if (never(w)) return null; const r = await this.rec(w); if (o.signal.aborted) throw gone();
    if ((r.next ?? 0) > this.d.now() || (!lacks(w as Work) && r.at && !r.x)) return { work: this.waits(w.key) ?? w, covers: r.c ?? [], ...(r.x && !r.y ? { later: Math.max(MIN, (r.next ?? 0) - this.d.now()) } : {}) };
    const x = this.its(w); let j = this.jobs.get(w.key); if (j && !j.on.every(x.has)) j = undefined;
    if (!j) { const stop = new AbortController(), wants = new Set<Want>(); const p = this.find(w as Work, { signal: stop.signal, get prio() { return Math.min(2, ...[...wants].map((x) => x.prio)); }, get quiet() { return [...wants].every((x) => x.quiet); }, found: (c, work) => { for (const x of wants) x.found?.(c, work); } }).finally(() => { if (this.jobs.get(w.key) === j) this.jobs.delete(w.key); }); j = { p, wants, stop, on: x.keys }; this.jobs.set(w.key, j); }
    const mine = j; mine.wants.add(o); if (!o.quiet) this.turned();
    return new Promise((res, rej) => { const off = (): void => { mine.wants.delete(o); if (!mine.wants.size) { mine.stop.abort(); if (this.jobs.get(w.key) === mine) this.jobs.delete(w.key); } rej(gone()); }; o.signal.addEventListener('abort', off, { once: true }); mine.p.then(res, rej).finally(() => { o.signal.removeEventListener('abort', off); mine.wants.delete(o); }); });
  }

  private held = new Set<() => void>();
  turned(): void { for (const f of [...this.held]) f(); }
  private async mayGo(o: Want): Promise<void> {
    const rests = (): boolean => !!o.quiet && !!this.d.rests?.(); if (rests() && !o.signal.aborted) await new Promise<void>((ok) => { const go = (): void => { if (!o.signal.aborted && rests()) return; this.held.delete(go); o.signal.removeEventListener('abort', go); ok(); }; this.held.add(go); o.signal.addEventListener('abort', go); });
    if (o.signal.aborted) throw gone();
  }

  private async whole(card: Work): Promise<Work> { const base = (await this.d.full(card.key)) ?? card; return base.key === card.key ? only({ ...base, ids: { ...base.ids, ...card.ids }, sourceRefs: [...card.sourceRefs, ...base.sourceRefs.filter((r) => !card.sourceRefs.some((x) => same(x, r)))] }, this.its(card)) : card; }
  private heap(w: Work): Heap { const { keys, has } = this.its(w), had = this.made.get(w.key), m = had?.on.every(has) ? had : { facts: [], did: new Set<string>(), on: keys }; m.on = keys; this.made.delete(w.key); this.made.set(w.key, m); if (this.made.size > 400) this.made.delete(this.made.keys().next().value!); return m; }
  private asker(m: Heap, o: Want): { ask: Ask; failed: number } {
    const d = this.d, x = { failed: 0, ask: (async (who, id, f) => {
      if (m.did.has(id)) return; await this.mayGo(o); const h = this.rest.get(who); if (h && h.until > d.now()) { x.failed++; return; }
      try { const l = await f(); m.did.add(id); this.said++; this.rest.delete(who); add(m.facts, l ?? []); }
      catch (e) { if (aborted(e) || o.signal.aborted) throw gone(); x.failed++; const n = (h?.n ?? 0) + 1; this.rest.set(who, { n, until: n >= 3 ? d.now() + 10 * MIN : 0 }); }
    }) as Ask }; return x;
  }
  private async find(card: Work, o: Want): Promise<Known> {
    const d = this.d, w = await this.whole(card), m = this.heap(w), A = this.asker(m, o), ask = A.ask, k = keysIn(w.titles), told = new Set<string>();
    let got = this.join(w, m.facts); const again = (): boolean => { got = this.join(w, m.facts); tell(got, told, o, m.on); return got.mine.some(isCatalogue); };
    await Promise.all([...(w.ids.md ?? []).map((id) => ask('md', `md:${id}`, async () => [await this.mdAll.get(id, o)])), w.ids.al ? ask('al', `al:${w.ids.al}`, async () => [await this.alAll.get(String(w.ids.al), o)]) : w.ids.mal ? ask('al', `mal:${w.ids.mal}`, async () => [await this.malAll.get(String(w.ids.mal), o)]) : null].map((p) => p?.then(again)));
    if (!again() && (w.ids.mb || w.ids.al || w.ids.mu || w.ids.kt)) { await ask('mb', 'mb', async () => [await d.mb(w, { prio: o.prio, signal: o.signal })]); again(); }
    const names = namesFor(w, 'en'); const proofs = async (): Promise<boolean> => { for (const id of got.ask.slice(0, 3)) await this.proof(id, ask, o); return again(); };
    for (const n of names.slice(0, 2)) { if (got.sure) break; await ask('al', `n:al:${n}`, async () => near(w, k, await this.named.get(n, o) ?? [])); if (again() || await proofs()) break; }
    if (!got.sure && names.length) { await ask('md', 'n:md', async () => near(w, k, await d.mdNames(w, { prio: o.prio, signal: o.signal }))); if (!again()) await proofs(); }
    if (!got.sure && names.length) { await ask('mb', 'n:mb', async () => near(w, k, await d.mbNames(names[0], { prio: o.prio, signal: o.signal }))); if (!again()) await proofs(); }
    if (o.signal.aborted) throw gone(); const found = got.mine.length > 0;
    const busy = A.failed && !got.sure, x = busy ? Math.min(6, (this.recs.get(w.key)?.x ?? 0) + 1) : undefined, next = busy ? Math.min(DAY, 3 * MIN * 4 ** (x! - 1)) : found ? 90 * DAY : 30 * DAY;
    await this.put(w, m, got, { at: d.now(), next: d.now() + next, x }, o.prio); return { work: got.work, covers: named(got.mine, m.on), ...(busy && !found ? { later: next } : {}) };
  }
  private async put(w: Work, m: Heap, had: { work: Work; mine: WorkFacts[] }, more: Partial<Rec>, prio: number): Promise<void> {
    const old = await this.rec(w), x = this.its(w); if (!m.on.every(x.has)) return; const now = this.join(w, m.facts), got = now.mine.length >= had.mine.length ? now : had, c = named(got.mine, m.on).map((y) => ({ ...y, url: lasting(y.url) ?? '' })).filter((y) => y.url); const rec: Rec = { ...old, ...more, on: x.keys, ...(got.mine.length ? { y: 1 as const } : {}), c: [...c, ...(old.c ?? []).filter((y) => !c.some((z) => z.url === y.url))].slice(0, 12) };
    this.recs.set(w.key, rec); if (!this.d.get(w.key)) return; this.ops.set(w.key, rec); if (got.mine.length) { const work = carried(got.work, this.waits(w.key)); this.out.set(w.key, { ids: w.ids, ...this.out.get(w.key), work, on: x.keys }); } this.later(prio < 2 ? SOON : this.d.late?.() ?? LATE);
  }

  async hunt(card: CoverWork, o: Want & { one?: boolean }): Promise<boolean> {
    const d = this.d; if (never(card)) return true; const r = await this.rec(card); if ((r.h ?? 0) > d.now() && !(r.s && o.prio < 2 && d.now() - (r.hs ?? 0) >= DAY)) return !r.s; if (o.signal.aborted) throw gone();
    const w = await this.whole(card as Work), k = keysIn(w.titles), m = this.heap(w), stop = new AbortController(), on = { signal: stop.signal, prio: o.prio, quiet: o.quiet }, A = this.asker(m, on), told = new Set<string>(); const off = (): void => stop.abort(); o.signal.addEventListener('abort', off, { once: true });
    let got = this.join(w, m.facts), since = 0, proofs = 0, answers = 0, some = false, every = true; const before = got.mine.length, late: Promise<unknown>[] = []; const hit = (): boolean => got.mine.some((f) => f.ref);
    const look = (): void => { got = this.join(w, m.facts); tell(got, told, o, m.on); if (o.one && hit()) stop.abort(); };
    const prove = (id: string): void => { if (proofs++ < 12) late.push(this.proof(id, A.ask, on).then(look, () => undefined)); };
    const heard = (l: readonly WorkFacts[], src?: EngineSource): void => {
      if (stop.signal.aborted) return; this.said++; answers++; if (src) this.learn(l); if (hit() && ++since > 16) { stop.abort(); return; } const mine = near(w, k, l); if (!mine.length) return; add(m.facts, mine); look();
      for (const id of got.ask.filter((x) => mine.some((f) => f.at === x)).slice(0, 2)) prove(id);
    };
    const drain = async (): Promise<void> => { for (let i = 0; i < late.length; i++) await late[i]; }, all = o.prio > 1 ? 4 : 8, over = (): boolean => stop.signal.aborted;
    const everybody = async (...q: Parameters<FillDeps['everybody']>): Promise<void> => { if ((await d.everybody(...q)) === false) every = false; };
    try {
      const had = near(w, k, [...k].flatMap((x) => this.names.get(x) ?? [])); if (had.length) { add(m.facts, had); look(); for (const id of got.ask.slice(0, 3)) prove(id); }
      if (had.length) await Promise.race([drain().then(() => (hit() ? rested(1500, stop.signal) : undefined)), rested(2500, stop.signal)]);
      const may = (d.engine() ? await d.sources() : []).filter((s) => s.warning !== 'adult' || isAdult(w)), ids = new Set(may.map((s) => s.id)); some = may.length > 0;
      const byName = async (nth: number): Promise<void> => { const of = new Map<string, Set<string>>(); for (const s of may) { const n = namesFor(w, s.lang)[nth]; if (n) (of.get(n) ?? of.set(n, new Set()).get(n)!).add(s.id); } await Promise.all([...of].map(([text, set]) => everybody({ text }, { ...on, atOnce: Math.max(2, Math.round((all * set.size) / may.length)), only: (s) => set.has(s.id), catalogues: false, heard }))); await drain(); };
      if (!over()) await byName(0); const name = namesFor(w, 'en')[0], who = w.authors.find((a) => a.length > 2);
      if (!over() && !got.sure && name) { await everybody({ text: name }, { ...on, atOnce: 1, only: () => false, catalogues: true, heard }); await drain(); }
      if (!over() && !hit()) await byName(1);
      if (!over() && !hit() && who) { await everybody({ person: who }, { ...on, atOnce: all, only: (s) => ids.has(s.id), catalogues: !got.sure, heard }); await drain(); }
      if (o.signal.aborted) throw gone(); return hit() || (some && every && answers > 0);
    } finally {
      o.signal.removeEventListener('abort', off); const whole = answers > 0 && (hit() || !o.signal.aborted), s = hit() || every ? undefined : (r.s ?? 0) + 1; stop.abort();
      if (whole || got.mine.length > before) await this.put(w, m, got, whole ? { h: d.now() + (hit() ? 7 : s ? Math.min(30, 2 ** (s - 1)) : some ? 30 : 1) * DAY, s, hs: s && o.prio < 2 ? d.now() : r.hs } : {}, o.prio);
    }
  }
  private async page(card: Work, o: Want): Promise<void> {
    if (known(card) || (!this.made.get(card.key)?.facts.length && !(await this.rec(card)).h)) return; const w = await this.whole(card), m = this.heap(w), { work } = this.join(w, m.facts); if (known(work) || work.synopses.length) return;
    const mine = new Set(work.sourceRefs.map((r) => r.sourceId)), all = (this.d.engine() ? await this.d.sources() : []).filter((x) => mine.has(x.id)), R = this.d.rule, s = (R ? R.inOrder(all.filter((x) => o.prio < 2 || R.mayTake(x))) : all)[0], at = s && work.sourceRefs.find((r) => r.sourceId === s.id); if (!at) return;
    const n = m.facts.length, had = m.did.size; await this.proof(`src:${at.sourceId}|${at.url}`, this.asker(m, o).ask, o); if (m.did.size > had || m.facts.length > n) await this.put(w, m, this.join(w, m.facts), {}, o.prio);
  }
  private learn(l: readonly WorkFacts[]): void { for (const f of l) for (const k of keysIn(f.titles.slice(0, 1))) { const a = this.names.get(k); if (a) { if (a.length < 6 && !a.some((x) => x.at === f.at)) a.push(f); } else { this.names.set(k, [f]); if (this.names.size > 4000) this.names.delete(this.names.keys().next().value!); } } }

  private join(w: Work, facts: readonly WorkFacts[]): { work: Work; mine: WorkFacts[]; ask: string[]; sure: boolean } {
    if (!facts.length) return { work: w, mine: [], ask: [], sure: false }; const r = buildWorks([own(w, facts.find((f) => f.at === w.key)), ...facts.filter((f) => f.at !== w.key)], this.d.hand()), key = r.of.get(w.key), x = r.works.find((y) => y.key === key); if (!x) return { work: w, mine: [], ask: [], sure: false };
    const mine = facts.filter((f) => r.of.get(f.at) === key || f.at === w.key || (f.ref && w.sourceRefs.some((x) => same(x, f.ref!)))), asked = [...new Set([...r.maybe.filter((p) => p.a === key || p.b === key).flatMap((p) => p.ask), ...r.ask.filter((a) => a.for.includes(key!)).map((a) => a.id)])].filter((id) => id !== w.key && !facts.some((f) => f.at === id && f.full)); if (!mine.length) return { work: w, mine, ask: asked, sure: false };
    const refs = [...w.sourceRefs, ...x.sourceRefs.filter((a) => !w.sourceRefs.some((b) => same(a, b)))], editions = [...x.editions, ...w.editions.filter((e) => !x.editions.some((y) => y.id === e.id))];
    const work = carried({ ...x, key: w.key, sourceRefs: refs, editions, synopses: [...x.synopses, ...w.synopses.filter((s) => !x.synopses.some((y) => y.lang === s.lang))], cover: mine.find((f) => f.cover && lasting(f.cover))?.cover ?? w.cover }, w); return { work, mine, ask: asked, sure: known(work) };
  }
  private async proof(id: string, ask: Ask, o: Want): Promise<void> {
    const [, kind, rest] = /^(al|md|mb|src):(.+)$/.exec(id) ?? []; if (kind === 'md') return ask('md', id, async () => [await this.mdAll.get(rest, o)]); if (kind === 'al') return ask('al', id, async () => [await this.alAll.get(rest, o)]); if (kind !== 'src') return;
    const i = rest.indexOf('|'), s = (await this.d.sources()).find((x) => x.id === rest.slice(0, i)), e = this.d.engine(); const R = o.prio > 1 ? this.d.rule : undefined; if (s && e && (!R || R.mayTake(s))) await ask(`src:${s.id}`, `d:${id}`, async () => { R?.taken(s); return [sourceFacts(await this.at(s, o, () => e.details(s.id, rest.slice(i + 1), o.signal)), s, { full: true })]; });
  }
  turn<T>(s: EngineSource, o: { signal: AbortSignal; prio: number }, f: () => Promise<T>): Promise<T> { return this.d.turn(s, o, f); }
  async at<T>(s: EngineSource, o: { signal: AbortSignal; prio: number }, f: () => Promise<T>): Promise<T> { try { const v = await this.d.turn(s, o, f); this.d.went(s, 'ok'); return v; } catch (e) { const k = (e as { kind?: EngineErrorKind }).kind; if (k && !aborted(e)) this.d.went(s, k); throw e; } }

  address(key: string, url: string): void { const w = this.waits(key) ?? this.d.get(key); if (!w || w.cover === url) return; this.out.set(key, { ids: w.ids, ...this.out.get(key), work: { ...w, cover: url }, on: this.its(w).keys }); this.later(this.d.late?.() ?? LATE); }
  private later(ms: number): void { const at = this.d.now() + ms; if (this.timer && this.timer.at <= at) return; if (this.timer) clearTimeout(this.timer.t); const t = setTimeout(() => { this.timer = null; void this.flush(); }, ms); (t as unknown as { unref?: () => void }).unref?.(); this.timer = { at, t }; }
  async flush(): Promise<void> {
    if (this.timer) { clearTimeout(this.timer.t); this.timer = null; } const list = [...this.out.keys()].flatMap((key) => { const work = this.waits(key), x = this.out.get(key); return work && x ? [{ key, work, ids: x.ids }] : []; }), ops = [...this.ops]; this.out.clear(); this.ops.clear();
    if (list.length && (this.full > this.d.now() || !this.d.write(list))) { if (this.full <= this.d.now()) this.full = this.d.now() + 10 * MIN; const left = new Set(list.map((x) => x.key)); for (const o of ops) if (left.has(o[0])) { const day = this.d.now() + DAY; o[1] = { ...o[1], next: Math.min(o[1].next ?? day, day), ...(o[1].h ? { h: Math.min(o[1].h, day) } : {}) }; this.recs.set(o[0], o[1]); } }
    if (ops.length) await this.d.keep().write(ops.map(([k, r]) => [`fill:${k}`, r])).catch(() => undefined);
  }

  wake(): Promise<void> { return (this.on ??= this.run().catch(() => undefined).finally(() => { this.on = null; })); }
  private async run(): Promise<void> {
    const d = this.d; if (!d.free()) { d.left(true); return; } if (!this.all) { for (const [k, r] of await d.keep().many<Rec>('fill:')) if (!this.recs.has(k)) this.recs.set(k, afresh(r)); this.all = true; } const living = await d.living();
    const rec = (w: Work): Rec => this.now(w, this.recs.get(w.key)), cardless = (w: Work): boolean => !rec(w).p, asks = (w: Work): boolean => lacks(w) && (rec(w).next ?? 0) <= d.now();
    const homeless = (w: Work): boolean => !!living?.size && w.sourceRefs.length > 0 && !w.sourceRefs.some((r) => living.has(r.sourceId)) && (rec(w).h ?? 0) <= d.now();
    const all = d.library(), open = await inBites(all, ({ work }) => !never(work) && (asks(work) || cardless(work) || homeless(work))), todo = all.filter((_, i) => open[i]).map((x) => x.key), stop = new AbortController(), o: Want = { signal: stop.signal, prio: 2, quiet: true }; if (todo.length) d.left(true);
    for (let i = 0; i < todo.length; i += 60) {
      await this.mayGo(o); if (!d.free()) { await this.flush(); return; } const part = todo.slice(i, i + 60), said = this.said; let asked = 0;
      const told = new Map(part.map((key) => { const w = d.get(key); if (!w || !asks(w)) return [key, null] as const; asked++; return [key, this.know(w, o).catch(() => null)] as const; }));
      const each = async (f: (key: string) => Promise<void>): Promise<void> => { const line = [...part]; await Promise.all(Array.from({ length: d.hands?.() ?? 3 }, async () => { for (let key = line.shift(); key && d.free(); key = line.shift()) { await this.mayGo(o); await f(key); } })); };
      await each(async (key) => { const w = d.get(key); if (w && cardless(w) && await d.cover(key, w).catch(() => false)) { const r: Rec = { ...(await this.rec(w)), on: this.its(w).keys, p: 1 }; this.recs.set(key, r); this.ops.set(key, r); } });
      await each(async (key) => { await told.get(key); const x = this.waits(key) ?? d.get(key); if (x && homeless(x)) { asked++; await this.hunt(x, { ...o, one: true }).catch(() => false); } });
      await each(async (key) => { const x = this.waits(key) ?? d.get(key); if (x) await this.page(x, o).catch(() => undefined); });
      await Promise.all(told.values());
      await this.flush(); if (asked > 4 && this.said === said) return; await new Promise((r) => setTimeout(r, this.pace));
    }
    d.left(!d.free());
  }
}
interface Heap { facts: WorkFacts[]; did: Set<string>; on: readonly string[] }
type Ask = (who: string, id: string, f: () => Promise<readonly (WorkFacts | null | undefined)[] | null | undefined>) => Promise<void>;
const rested = (ms: number, signal: AbortSignal): Promise<void> => new Promise((res) => { if (signal.aborted) { res(); return; } const off = (): void => { clearTimeout(t); signal.removeEventListener('abort', off); res(); }, t = setTimeout(off, ms); signal.addEventListener('abort', off); });
const isCatalogue = (f: WorkFacts): boolean => f.from === 'al' || f.from === 'md' || f.from === 'mb';
const named = (l: readonly WorkFacts[], on: readonly string[]): Named[] => l.filter((f) => f.cover).map((f): Named => ({ by: isCatalogue(f) ? (f.from as 'al' | 'md' | 'mb') : 'src', url: f.cover!, ...(f.ref ? { s: f.ref.sourceId } : {}), at: f.at, on })).sort((a, b) => Number(a.by === 'src') - Number(b.by === 'src'));
function tell(got: { work: Work; mine: readonly WorkFacts[] }, told: Set<string>, o: Want, on: readonly string[]): void { if (o.found) for (const c of named(got.mine, on)) { const id = `${c.s ?? c.by} ${c.url}`; if (!told.has(id)) { told.add(id); o.found(c, got.work); } } }
function own(w: Work, page?: WorkFacts): WorkFacts { const f = factsOfWork(w); if (!page) return f; const has = new Set(page.titles.map((t) => normTitle(t.text))); return { ...page, full: true, ids: { ...f.ids, ...page.ids }, titles: [...page.titles, ...f.titles.filter((t) => !has.has(normTitle(t.text))).map((t) => (page.titles.length ? { ...t, kind: 'alt' as const } : t))], authors: page.authors.length ? page.authors : f.authors }; }
function add(facts: WorkFacts[], l: readonly (WorkFacts | null | undefined)[]): void { for (const x of l) { if (!x) continue; const i = facts.findIndex((y) => y.at === x.at); if (i < 0) facts.push(x); else if (x.full || !facts[i].full) facts[i] = x; } }
const keysIn = (l: Work['titles']): Set<string> => new Set(l.flatMap((t) => [normTitle(t.text), normTitle(readTitle(t.text).base)]).filter((k) => k.length > 1));
const near = (w: Work, k: ReadonlySet<string>, l: readonly WorkFacts[]): WorkFacts[] => l.filter((f) => f.ids.md?.some((x) => w.ids.md?.includes(x)) || (!!f.ids.al && f.ids.al === w.ids.al) || (f.ref && w.sourceRefs.some((x) => same(x, f.ref!))) || [...keysIn(f.titles)].some((x) => k.has(x)));

const FLAG = 'kt.tmp.mangaFill', ANY = 'kt.tmp.mangaFillAny'; let one: Filler | null = null; let again: ReturnType<typeof setTimeout> | undefined;
export const overMobile = (): boolean => { try { return localStorage.getItem(ANY) === '1'; } catch { return false; } };
export function setOverMobile(on: boolean): void { try { if (on) localStorage.setItem(ANY, '1'); else localStorage.removeItem(ANY); } catch { } if (on) wakeFill(); }
export const waitsFill = (): boolean => { try { return !!localStorage.getItem(FLAG); } catch { return false; } };
const phone = (): boolean => { try { return isPhone(); } catch { return false; } };
const metered = (): boolean => { const c = (navigator as { connection?: { saveData?: boolean; metered?: boolean; type?: string } }).connection; return !!c && (!!c.saveData || !!c.metered || c.type === 'cellular'); };
let deps: FillDeps | null = null;
export function filler(): Filler { return (one ??= new Filler(deps ?? lazy())); }
export function useFiller(d: FillDeps | null, pace?: number): void { deps = d; one = d ? new Filler(d, pace) : null; }
type Mods = [typeof import('./library'), typeof import('./alManga'), typeof import('./mangadex'), typeof import('./mangabaka'), typeof import('./policy'), typeof import('./sourceHealth'), typeof import('./engine'), typeof import('./prefs'), typeof import('./coverOf'), typeof import('./lang'), typeof import('./whom')];
let mods: Mods | null = null; const load = async (): Promise<Mods> => (mods ??= await Promise.all([import('./library'), import('./alManga'), import('./mangadex'), import('./mangabaka'), import('./policy'), import('./sourceHealth'), import('./engine'), import('./prefs'), import('./coverOf'), import('./lang'), import('./whom')]));
const reading = (): boolean => { if (typeof document === 'undefined') return false; const l = asked(); return location.hash.startsWith('#/manga/read') || !!document.querySelector('.mr-root') || l.running.open + l.waiting.open > 0; };
const elsewhere = (): boolean => (mods ? !mods[10].mayWork() : appAway());
const busy = (): boolean => elsewhere() || reading() || room().later < 2;
let resting = false, looks: ReturnType<typeof setTimeout> | undefined, behind: import('./askAll').Turns | undefined; const AFTER = (globalThis as { __ktFillRest?: number }).__ktFillRest ?? 2500;
function rests(): boolean { if (!resting && busy()) { resting = true; look(); } return resting; }
function look(): void {
  clearTimeout(looks); if (!resting) return; const b = busy(); if (b && elsewhere()) return;
  looks = setTimeout(() => { if (b || busy()) { look(); return; } resting = false; behind?.give('', true); one?.turned(); }, AFTER);
}
function lazy(): FillDeps {
  let screen: import('./askAll').Turns | undefined; const turns = async (prio: number): Promise<import('./askAll').Turns> => {
    const A = await import('./askAll'); if (prio < 2) return (screen ??= new A.Turns(20)); if (!behind) { behind = new A.Turns(6, 1); const may = behind.free; behind.free = (host) => !rests() && may(host); } return behind;
  };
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
    alNames: async (n, net) => (await load())[1].mangaByNames(n, net), mdNames: async (w, net) => (await load())[2].mdOf(w, net), mbNames: async (n, net) => (await load())[3].mbSearch(n, net, 25),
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
    left: (on) => { try { if (on) localStorage.setItem(FLAG, '1'); else localStorage.removeItem(FLAG); } catch { } },
  };
}
let begun = false;
export function wakeFill(): void {
  begun = true; void load().then(() => filler().wake()).then(() => { clearTimeout(again); if (waitsFill()) again = setTimeout(() => wakeFill(), 10 * MIN); }).catch(() => undefined);
}
if (typeof window !== 'undefined') { window.addEventListener('online', () => { if (begun && waitsFill()) wakeFill(); }); onStrain(look); window.addEventListener('hashchange', () => look()); const put = (): void => { if (one) void one.flush(); }; window.addEventListener('pagehide', put); if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') put(); else look(); }); }
