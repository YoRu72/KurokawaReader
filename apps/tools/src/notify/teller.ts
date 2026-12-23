// Who tells: takes what the finders bring (new chapters and episodes, downloads, lists, the app itself), joins it with what
// is still unseen, writes it down, and puts it where the table of rules.ts says. The page's end of it — what is in front,
// the message in the app, the system — comes in through `Ends`, so the tests need neither.
import type { Book, Rec } from './book';
import { DAILY, idOf, isQuiet, kindOf, LATER_MS, minuteOf, MOST, nextAt, sumId, whereTo, type Act, type ActId, type Here, type Kind, type Note, type NotePrefs } from './rules';
import { countOf, shownOf, sumOf, type Shown, type Sum } from './words';

/** What the system shows of one kind, all of it: up to five notices and the one that holds them together. */
export interface Batch { kind: Kind; notes: Shown[]; sum: Sum | null; /** Something new is in it: said once. */ ring: boolean; /** Without a sound or a pop-up. */ silent: boolean; lock: boolean }
/** `day`: for the day's one time, where the phone may have more of its own. `ids`: the notices in it. */
export interface Coming { at: number; batch: Batch; ids: string[]; day: boolean }
export interface Ends {
  now(): number; profile(): string; prefs(): NotePrefs;
  here(): Promise<Omit<Here, 'looking' | 'daily'> & { /** A player sounds behind other apps. */ sound?: boolean }>;
  looking(n: Note): boolean;
  /** A message in the app; the act is what its button does. */ page(recs: Rec[], act: (a: ActId) => void): void;
  system(b: Batch): Promise<void>; away(ids: string[]): Promise<void>;
  /** What is to be shown at a time to come, also with the app closed (Android); all of it each time. */ later?(l: Coming[]): Promise<void>;
  act(a: Act, n: Note): Promise<void> | void; open(path: string): void;
  timer(f: () => void, ms: number): number; untimer(id: number): void;
}
const WHERE: Partial<Record<Kind, string>> = { chapters: '/manga/updates', episodes: '#recent', videos: '/videos?tab=followed', done: '/', failed: '/', site: '/manga/downloads', lists: '/settings/sync' };

export class Teller {
  private timer = 0; private at = 0; private line: Promise<unknown> = Promise.resolve();
  constructor(readonly book: Book, private e: Ends) {}
  /** One thing after another: two finders at once would each show half. */
  private turn<T>(f: () => Promise<T>): Promise<T> { const p = this.line.then(f, f); this.line = p.catch(() => undefined); return p; }
  private mine(): Rec[] { return this.book.of(this.e.profile()); }

  tell(news: Note | readonly Note[]): Promise<void> {
    const list = Array.isArray(news) ? (news as readonly Note[]) : [news as Note]; return this.turn(async () => {
      const p = this.e.profile(), now = this.e.now(), recs: Rec[] = [];
      for (const n of list) {
        const id = idOf(n.kind, p, n.key), old = recs.find((r) => r.id === id) ?? this.book.get(id); let note = n;
        // (What was told of it once is not told again, also when it was seen and is found by another way. What the phone
        // found by itself it knows by its number only.)
        const had = new Set([...(old?.n.items ?? []).map((i) => i.k), ...(old?.was ?? [])]), no = new Set(old?.look ? (old.n.items ?? []).map((i) => i.n) : []), more = (n.items ?? []).filter((i) => !had.has(i.k) && !(i.n !== undefined && no.has(i.n)));
        if (old && n.items && !more.length && old.st !== 'due') continue; if (old?.st === 'seen' && n.items && more.length < n.items.length) note = { ...n, items: more, text: undefined };
        if (old && old.st !== 'seen') {
          if (n.items) {
            const items = [...(old.n.items ?? []), ...more].sort((x, y) => (x.s ?? 0) - (y.s ?? 0) || (x.n ?? Infinity) - (y.n ?? Infinity)), partly = old.n.count !== undefined || n.count !== undefined;
            note = { ...n, items, text: old.n.items?.length ? undefined : n.text, count: partly ? countOf(old.n) + countOf(n) - (n.items.length - more.length) : undefined };
          }
        }
        const was = old?.st === 'seen' ? [...had].slice(-80) : old?.was; const rec: Rec = { id, p, n: note, st: 'due', at: now, ...(n.when !== undefined && n.when > now ? { until: n.when, later: 1 as const } : {}), ...(was?.length ? { was } : {}), ...(old?.sys ? { sys: 1 as const } : {}) }; const i = recs.findIndex((r) => r.id === id); if (i >= 0) recs[i] = rec; else recs.push(rec);
      }
      if (recs.length) { this.book.put(...recs); await this.show(recs.map((r) => r.id)); }
    });
  }
  /** Shows what waits, where it may be shown now. */
  flush(): Promise<void> { return this.turn(() => this.show()); }

  private async show(first: readonly string[] = []): Promise<void> {
    const now = this.e.now(), p = this.e.prefs(), at = await this.e.here(), silent = isQuiet(p.quiet, minuteOf(new Date(now))) || !!at.sound; const page: Rec[] = [], ring = new Set<Kind>(), change: Rec[] = []; let held = false;
    const rank = new Map(first.map((id, i) => [id, i])); const due = this.mine().filter((r) => r.st === 'due').sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9));
    for (const r of due) {
      const back = r.until !== undefined && r.until <= now; if (r.until !== undefined && !back) continue;
      switch (whereTo(r.n.kind, { ...at, looking: this.e.looking(r.n), daily: back }, p)) {
        case 'seen': change.push({ ...r, st: 'seen', sys: undefined, until: undefined }); break;
        case 'bell': change.push({ ...r, st: p.off.includes(r.n.kind) ? 'seen' : 'shown', until: undefined, later: undefined }); break;
        case 'wait': change.push({ ...r, until: nextAt(p.digest.at, now) }); break;
        case 'hold': held = true; break;
        case 'page': page.push(r); change.push({ ...r, st: 'shown', until: undefined, later: undefined }); break;
        case 'system': ring.add(r.n.kind); change.push({ ...r, st: 'shown', sys: 1, until: undefined, later: undefined }); break;
      }
    }
    const gone = change.filter((r) => r.st === 'seen' && this.book.get(r.id)?.sys).map((r) => r.id); if (change.length) this.book.put(...change); if (gone.length) await this.e.away(gone);
    for (const k of new Set(page.map((r) => r.n.kind))) { const l = page.filter((r) => r.n.kind === k); this.e.page(l, (a) => void (l.length === 1 ? this.press(l[0].id, a) : this.press(sumId(k), a))); }
    for (const k of ring) await this.e.system(this.batch(k, true, silent)); this.plan(held);
  }
  /** All that stands in the system of a kind, as it is now. */
  private batch(kind: Kind, ring: boolean, silent: boolean, of = this.mine().filter((r) => r.sys && r.st === 'shown' && r.n.kind === kind)): Batch {
    const p = this.e.prefs(), now = this.e.now(); const daily = p.digest.on && DAILY.includes(kind);
    // (Names hidden, or once a day: one notice for all of them.)
    const one = (p.hide || daily) && of.length > 1; const recs = [...of].sort((a, b) => b.at - a.at);
    return { kind, ring, silent, lock: p.lock, notes: one ? [] : recs.slice(0, MOST).map((r) => shownOf(r, p, ring)), sum: recs.length > 1 ? sumOf(kind, sumId(kind), recs, p, now) : null };
  }
  /** The next moment something is to be shown; and while something is held back, a look every few seconds whether the player is closed. */
  private plan(held = false): void {
    const now = this.e.now(), wait = this.mine().filter((r) => r.st === 'due' && r.until !== undefined); const next = Math.min(...wait.map((r) => r.until!), held ? now + 3000 : Infinity);
    if (this.e.later) { const times = [...new Set(wait.map((r) => r.until!))].sort((a, b) => a - b); void this.e.later(times.flatMap((at) => [...new Set(wait.filter((r) => r.until === at).map((r) => r.n.kind))]
      .flatMap((k): Coming[] => [false, true].flatMap((day) => { const l = wait.filter((r) => r.until === at && r.n.kind === k && !r.later === day); return l.length ? [{ at, day, ids: l.map((r) => r.id), batch: this.batch(k, true, false, l) }] : []; })))).catch(() => undefined); }
    if (this.timer) { this.e.untimer(this.timer); this.timer = 0; } if (next === Infinity) return; this.at = next;
    // (An hour at most: a page's timer does not run while a computer sleeps, and is late after it.)
    this.timer = this.e.timer(() => { this.timer = 0; void this.flush(); }, Math.max(500, Math.min(36e5, this.at - now)));
  }
  /** What the phone showed by itself at its time, the app closed: not shown again. */
  shownAway(ids: readonly string[]): void { const l = this.mine().filter((r) => ids.includes(r.id) && r.st === 'due').map((r): Rec => ({ ...r, st: 'shown', sys: 1, until: undefined, later: undefined })); if (l.length) this.book.put(...l); }

  /** Swiped away in the system: it stays behind the bell, and does not come back with the next news. */
  swiped(ids: readonly string[]): Promise<void> {
    return this.turn(async () => { const l = this.mine().filter((r) => r.sys && r.st === 'shown' && (ids.includes(r.id) || ids.includes(sumId(r.n.kind)))); if (!l.length) return; this.book.put(...l.map((r) => ({ ...r, sys: undefined }))); await this.redraw([], new Set(l.map((r) => r.n.kind))); });
  }
  /** Found by the phone while no page ran, and told there (`sys`), kept for the bell alone, or waiting for the day's one time (`until`). */
  learned(list: readonly { n: Note; at: number; sys: boolean; until?: number }[]): Promise<void> {
    return this.turn(async () => {
      for (const { n, at, sys, until } of list) {
        const p = this.e.profile(), id = idOf(n.kind, p, n.key), old = this.book.get(id), had = new Set([...(old?.n.items ?? []).map((i) => i.k), ...(old?.was ?? [])]), more = (n.items ?? []).filter((i) => !had.has(i.k)); if (!more.length) continue;
        const seen = old?.st === 'seen', items = seen || !old ? more : [...(old.n.items ?? []), ...more], was = seen ? [...had].slice(-80) : old?.was;
        this.book.put({ id, p, at, look: 1, n: { ...n, items }, st: until ? 'due' : 'shown', ...(until ? { until } : {}), ...(was?.length ? { was } : {}), ...(sys ? { sys: 1 as const } : {}) });
      }
      this.plan();
    });
  }

  /** Read, seen, played, passed, sent, installed: away with it. `items`: only these of it. */
  gone(kind: Kind, key?: string, items?: ReadonlySet<string>): Promise<void> { const id = key === undefined ? null : idOf(kind, this.e.profile(), key); return this.away((r) => r.n.kind === kind && (id === null || r.id === id), items); }
  /** The page it leads to is open. */
  visited(path: string): Promise<void> { const all = path === WHERE.chapters; return this.away((r) => r.n.open === path || (all && r.n.kind === 'chapters')); }
  /** The list of all of them was looked at. (What was put off, or waits for its time, still comes.) */
  looked(): Promise<void> { return this.away((r) => r.st === 'shown'); }
  private away(f: (r: Rec) => boolean, items?: ReadonlySet<string>): Promise<void> {
    return this.turn(async () => {
      const ids: string[] = [], again = new Set<Kind>(), change: Rec[] = [];
      for (const r of this.mine()) {
        if (r.st === 'seen' || !f(r)) continue; const left = items ? (r.n.items ?? []).filter((i) => !items.has(i.k)) : [];
        if (left.length) { if (left.length === r.n.items!.length) continue; change.push({ ...r, n: { ...r.n, items: left, text: undefined, count: r.n.count ? Math.max(left.length, r.n.count - (r.n.items!.length - left.length)) : undefined } }); if (r.sys) again.add(r.n.kind); continue; }
        change.push({ ...r, st: 'seen', sys: undefined, until: undefined }); if (r.sys) { ids.push(r.id); again.add(r.n.kind); }
      }
      if (!change.length) return; this.book.put(...change); await this.redraw(ids, again); this.plan();
    });
  }
  /** Off the list, and out of the system: what was told is still known, and is not told again. Gives back how they were. */
  clear(ids: readonly string[]): Promise<Rec[]> {
    return this.turn(async () => {
      const was = this.mine().filter((r) => ids.includes(r.id) && !r.x); if (!was.length) return []; this.book.put(...was.map((r): Rec => ({ ...r, st: 'seen', x: 1, sys: undefined, until: undefined, later: undefined })));
      const sys = was.filter((r) => r.sys); if (sys.length) await this.redraw(sys.map((r) => r.id), new Set(sys.map((r) => r.n.kind))); this.plan(); return was;
    });
  }
  /** … and back on it (not into the system). One told anew meanwhile stays as it is. */
  restore(was: readonly Rec[]): Promise<void> { return this.turn(async () => { const l = was.filter((r) => this.book.get(r.id)?.x || !this.book.get(r.id)); if (l.length) this.book.put(...l.map((r): Rec => ({ ...r, sys: undefined }))); this.plan(); }); }
  /** Told of no more, and not even kept: made private, for adults only while those are hidden, another person's. */
  forget(f: (r: Rec) => boolean): Promise<void> {
    return this.turn(async () => { const out = this.book.drop(f); const was = out.filter((r) => r.sys); if (was.length) await this.redraw(was.map((r) => r.id), new Set(was.map((r) => r.n.kind))); if (out.length) this.plan(); });
  }
  /** How notices look was changed: those standing there now follow, without a sound. */
  restyle(): Promise<void> {
    return this.turn(async () => { const l = this.mine().filter((r) => r.sys && r.st === 'shown'); if (l.length) { const kinds = new Set(l.map((r) => r.n.kind)); await this.e.away([...l.map((r) => r.id), ...[...kinds].map(sumId)]); await this.redraw([], kinds); }
      // (No longer once a day: what waited for that comes now.)
      if (!this.e.prefs().digest.on) { const w = this.mine().filter((r) => r.st === 'due' && r.until !== undefined && !r.later && DAILY.includes(r.n.kind)); if (w.length) this.book.put(...w.map((r) => ({ ...r, until: undefined }))); }
      await this.show(); });
  }
  private async redraw(ids: string[], kinds: ReadonlySet<Kind>): Promise<void> {
    for (const k of kinds) { const left = this.mine().filter((r) => r.sys && r.st === 'shown' && r.n.kind === k); if (left.length < 2) ids.push(sumId(k)); }
    if (ids.length) await this.e.away(ids); for (const k of kinds) { const b = this.batch(k, false, true); if (b.notes.length || b.sum) await this.e.system(b); }
  }

  /** A button or the notice itself was pressed, here or in the system. An id nobody here wrote does nothing. */
  async press(id: string, a: ActId, at?: number): Promise<void> {
    const kind = kindOf(id); if (!kind) return;
    if (id === sumId(kind)) {
      const l = this.mine().filter((r) => r.n.kind === kind && r.st === 'shown'); if (a === 'later') { for (const r of l) await this.press(r.id, 'later', at); return; }
      await this.gone(kind); this.e.open(l.length === 1 ? l[0].n.open : WHERE[kind] ?? '/'); return;
    }
    const r = this.book.get(id); if (!r) { if (a === 'open') this.e.open(WHERE[kind] ?? '/'); return; } if (r.p !== this.e.profile()) return; const act: Act | undefined = a === 'open' ? { id: 'open' } : a === 'later' ? { id: 'later' } : r.n.acts?.find((x) => x.id === a); if (!act) return;
    if (a === 'later') { await this.turn(async () => { this.book.put({ ...r, st: 'due', sys: undefined, later: 1, until: (at ?? this.e.now()) + LATER_MS }); await this.redraw([id], new Set([kind])); if ((at ?? Infinity) + LATER_MS <= this.e.now()) await this.show(); else this.plan(); }); return; }
    await this.gone(kind, r.n.key); if (a !== 'open') await this.turn(async () => { const x = this.book.get(id); if (x) this.book.put({ ...x, did: 1 }); }); await this.e.act(act, r.n);
  }
}
