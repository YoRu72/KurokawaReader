// The cover of any work, for every screen. The copy kept here is shown at once. Where there is none, all who may have one
// are asked side by side: the addresses known already, the catalogues that know the work by its number or its name
// (fill.ts), its own extensions, and every other extension of the repositories by its name (fill.ts hunt). The first good
// picture is shown the moment it is there; the asking goes on only while there is none, or none as large as a card needs,
// and then the better one takes its place without a jump. Nobody who is slow, gone or wants to see the reader holds the
// others up, and none of them is needed. Whether an answer is the same work is works.ts's word: a name that is only alike
// gives no cover.
// What worked is written down with the way it came; what did not is left alone for a growing while. A site that wants to
// see its reader is not asked again by itself. No screen here: views/manga/coverView.ts draws.
import { copyWide, lowWide, upright, worth, type Look, type Looked } from './coverLook';
import { MANGA_WAITING, type EngineErrorKind, type EngineManga, type EngineSource, type MangaEngine } from './engine';
import { moving, whenStill } from './hands';
import { isNever as never } from './policy';
import { adultGenres, isAdult, unsure, type Rated } from './rated';
import { normTitle, readTitle } from './titles';
import type { SourceRef, Work } from './types';

/** Who gave it: a catalogue, an extension, or a bare address (`at`). */
export type By = 'md' | 'al' | 'mb' | 'src' | 'at';
export type CoverWork = Pick<Work, 'key' | 'ids' | 'sourceRefs' | 'titles' | 'authors' | 'format'> & Partial<Work> & Pick<Rated, 'mixed'>;
export interface Subject { key: string; work: CoverWork; /** In the library: its copy is kept for good. */ lib?: boolean; /** Other keys its copy may lie under. */ keys?: readonly string[] }
export interface Got { blob: Blob; by: By | 'kept'; /** From a source that has works for adults among others: while nobody has rated the work, it is as unsure as those are (policy.ts coverOf). */ mixed?: boolean }
/** What is remembered of a work's cover: the address that worked, from whom and how large; or how often it failed. */
export interface Note { u?: string; by?: By; s?: string; w?: number; h?: number; /** How wide the copy kept of it is. */ c?: number; at: number; f?: number; /** Not looked for again before this. */ next?: number; /** Its extensions were asked for its page. */ asked?: number; /** An address that gave nothing. */ no?: string; /** See `Got.mixed`. */ mx?: 1; /** Learnt of the work while looking: 1 it is for adults, 2 it is never shown. */ x?: 1 | 2; /** How often in a row somebody could not be asked (busy, resting). */ r?: number; /** What was known of it then: more is known, it is tried again. */ sig?: string }

/* ---------- addresses ---------- */
const HOUR = 36e5, DAY = 864e5, BUSY = 2 * 60_000; const PAUSES = [HOUR, 6 * HOUR, DAY, 7 * DAY, 30 * DAY]; const pause = (n: number): number => PAUSES[Math.min(PAUSES.length, Math.max(1, n)) - 1];
export interface Place { url: string; by: By; host: string; /** Only over http, as it was told: https is tried first. */ plain?: string; /** From the engine, good for a while: the source it is of and the address behind it. */ signed?: string; source?: string }
const OUTSIDE = /^(?=.*[a-z])[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z][a-z0-9-]*[a-z0-9]$/, INSIDE = /(?:^|\.)(?:localhost|local|internal|lan|home|arpa|test|onion)$/;
/** What the engine signed, taken apart again (Pictures.kt): the address itself is good on another day too. */
export function unsign(url: string): { source: string; url: string; until: number } | null {
  const m = /^http:\/\/(?:127\.0\.0\.1|localhost):\d+\/i\/c\/(-?\d+)\/(\d+)\/([\w-]+)\/[\w-]+$/.exec(url); if (!m) return null;
  try { const s = atob(m[3].replace(/-/g, '+').replace(/_/g, '/')); const j = JSON.parse(new TextDecoder().decode(Uint8Array.from(s, (c) => c.charCodeAt(0)))) as { url?: unknown }; return typeof j.url === 'string' ? { source: m[1], url: j.url, until: Number(m[2]) * 1000 } : null; } catch { return null; }
}
/** An address a picture may be asked at, tidied; null for one on the reader's own machine or network, and for none. */
export function placeOf(raw: string | undefined): Place | null {
  if (!raw) return null; const s = unsign(raw); if (s) { const p = placeOf(s.url); return p ? { ...p, signed: s.until > Date.now() ? raw : undefined, source: s.source } : { url: raw, by: 'src', host: '', signed: s.until > Date.now() ? raw : undefined, source: s.source }; }
  let u: URL; try { u = new URL(raw); } catch { return null; } const host = u.hostname.toLowerCase(); if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password || !OUTSIDE.test(host) || INSIDE.test(host)) return null;
  const plain = u.protocol === 'http:' ? u.href : undefined; if (plain) { u.protocol = 'https:'; if (u.port) return { url: plain, by: 'at', host }; }
  const md = /(?:^|\.)mangadex\.org$/.test(host) && /^\/covers\/([0-9a-f-]{36})\/([^/]+?\.(?:jpe?g|png|gif|webp))(?:\.(?:256|512)\.jpg)?$/i.exec(u.pathname); if (md) return { url: `https://uploads.mangadex.org/covers/${md[1].toLowerCase()}/${md[2]}.512.jpg`, by: 'md', host: 'uploads.mangadex.org' };
  return { url: u.href, by: /(?:^|\.)anilist\.co$/.test(host) ? 'al' : /(?:^|\.)mangabaka\.(?:org|dev)$/.test(host) ? 'mb' : 'at', host, ...(plain ? { plain } : {}) };
}
/** What a key alone tells of a work: enough to ask for its cover. */
export function bareWork(key: string, title = '', more: Partial<CoverWork> = {}): CoverWork {
  const [, k, rest] = /^(al|md|mb|src):(.+)$/.exec(key) ?? [], i = rest?.indexOf('|') ?? -1; const ids: Work['ids'] = k === 'al' ? { al: Number(rest) } : k === 'mb' ? { mb: Number(rest) } : k === 'md' ? { md: [rest] } : {};
  return { key, ids, titles: title ? [{ text: title, kind: 'main', from: '' }] : [], authors: [], format: 'manga', sourceRefs: k === 'src' && i > 0 ? [{ sourceId: rest.slice(0, i), url: rest.slice(i + 1), edition: 'main', linkedBy: 'title' }] : [], ...more };
}
/** The address worth keeping with a work: never one of this session's. */
export const lasting = (url: string | undefined): string | undefined => { if (!url) return undefined; const s = unsign(url); if (s) return placeOf(s.url)?.url; return /^(?:https?:\/\/(?:127\.0\.0\.1|localhost)[:/]|blob:|data:)/.test(url) ? undefined : url; };
const site = (host: string): string => host.replace(/^www\./, '').split('.').slice(-2).join('.');

/* ---------- which hosts answer ---------- */
/** A host nobody hears from any more, or that gives its pictures to nobody, is not asked for a while, a longer one each
 *  time. What fails while nothing at all answers is the connection's fault, and is held against nobody. */
export class Hosts {
  private m: Record<string, { cut?: number; no?: number; u?: number; n?: number }>; private heard = 0;
  constructor(kept: unknown = {}, private save: (x: object) => void = () => undefined) { this.m = kept && typeof kept === 'object' && !Array.isArray(kept) ? { ...(kept as object) } : {}; }
  /** Something answered: there is a connection. */
  hear(now: number): void { this.heard = now; }
  proven = (now: number): boolean => now - this.heard < 120_000;
  skip = (host: string, now: number): boolean => (this.m[host]?.u ?? 0) > now;
  ok(host: string, now: number): void { this.hear(now); if (this.m[host]) { delete this.m[host]; this.keep(); } }
  /** No answer. */
  cut(host: string, now: number): void { const h = (this.m[host] ??= {}); h.cut = (h.cut ?? 0) + 1; if (h.cut >= 2 && this.proven(now)) this.close(host, now); }
  /** An answer, and no picture. */
  refused(host: string, now: number): void { this.hear(now); const h = (this.m[host] ??= {}); h.no = (h.no ?? 0) + 1; if (h.no >= 5) this.close(host, now); }
  private close(host: string, now: number): void { const n = (this.m[host].n ?? 0) + 1; this.m[host] = { n, u: now + pause(n) }; this.keep(); }
  private keep(): void { this.save(Object.fromEntries(Object.entries(this.m).filter(([, x]) => x.u).sort((a, b) => b[1].u! - a[1].u!).slice(0, 200))); }
}

/* ---------- whose turn it is ---------- */
const gone = (): Error => new DOMException('not wanted any more', 'AbortError'); export const aborted = (e: unknown): boolean => (e as { name?: string })?.name === 'AbortError';
/** Eight at once, four of one host; what is on the screen before all else, the latest first (`prio` 0 and 1); in the
 *  background (2) three, two of one host, and only while nobody waits for a screen. */
export class Gate {
  private line: { host: string; prio: number; go: () => void }[] = []; private by = new Map<string, number>(); private busy = 0; private back = 0; most = 0;
  constructor(private all = 8, private per = 4) {}
  get waiting(): number { return this.line.length; }
  async run<T>(host: string, prio: number, signal: AbortSignal, f: () => Promise<T>): Promise<T> {
    if (signal.aborted) throw gone();
    await new Promise<void>((res, rej) => { const x = { host, prio, go: () => { signal.removeEventListener('abort', off); res(); } }; const off = (): void => { this.line = this.line.filter((y) => y !== x); rej(gone()); }; signal.addEventListener('abort', off, { once: true }); this.line.push(x); this.pump(); });
    try { return await f(); } finally { this.busy--; if (prio > 1) this.back--; const n = this.by.get(host)! - 1; if (n) this.by.set(host, n); else this.by.delete(host); this.pump(); }
  }
  /** (The background's begin nothing under the reader's hand: hands.ts.) */
  private calm = (): void => this.pump();
  private pump(): void {
    while (this.busy < this.all && this.line.length) {
      const free = (x: { host: string; prio: number }): boolean => (this.by.get(x.host) ?? 0) < (x.prio > 1 ? 2 : this.per); let at = -1;
      this.line.forEach((x, i) => { if (x.prio < 2 && free(x) && (at < 0 || x.prio <= this.line[at].prio)) at = i; });
      if (at < 0) { if (this.back >= 3 || this.line.some((x) => x.prio < 2)) return; if (moving()) { whenStill(this.calm); return; } at = this.line.findIndex(free); if (at < 0) return; }
      const [x] = this.line.splice(at, 1); this.busy++; this.most = Math.max(this.most, this.busy); if (x.prio > 1) this.back++; this.by.set(x.host, (this.by.get(x.host) ?? 0) + 1); x.go();
    }
  }
}

/* ---------- finding one ---------- */
/** A cover somebody has; `s`: the extension it is of. */
export interface Named { by: By; url: string; s?: string }
export interface Known { work: CoverWork; covers: Named[]; /** Somebody was busy: worth another question after so long. */ later?: number }
interface Asked { signal: AbortSignal; prio: number; found?: (c: Named, work?: CoverWork) => void }
export interface CoverStore {
  kept(s: Subject): Promise<Blob | undefined>; keep(s: Subject, b: Blob): Promise<unknown>; drop(key: string): Promise<unknown>;
  note(key: string): Promise<Note | undefined>; setNote(key: string, n: Note): Promise<unknown>;
}
export interface CoverDeps {
  now(): number; online(): boolean; store: CoverStore; hosts: Hosts;
  /** A picture at an open address; `self`: a catalogue, which wants the app's own name, not the web view's. Fails with `status` when it was answered. */
  load(url: string, o: { signal: AbortSignal; prio: number; self: boolean }): Promise<Blob>;
  look(b: Blob): Promise<Looked>;
  engine(): MangaEngine | null;
  /** A picture at the engine's own address. Fails with the engine's `kind`. */
  local(url: string, signal: AbortSignal): Promise<Blob>;
  /** The source as it may be asked now; undefined: gone, switched off, for adults while that is hidden, or resting. */
  source(id: string): Promise<EngineSource | undefined>; /** What its site has, also while it may not be asked. */ warns?(id: string): Promise<EngineSource['warning'] | undefined>; went(s: EngineSource, how: 'ok' | EngineErrorKind): void;
  /** One page of a source, in its turn beside the searches. */ turn?<T>(s: EngineSource, o: { signal: AbortSignal; prio: number }, f: () => Promise<T>): Promise<T>;
  /** The covers found for it before. */
  recall(key: string): Promise<Named[]>;
  /** What the catalogues know of it, looked up and joined if need be; every extension asked by its names (false: not all
   *  could be asked now). `found` is told of each cover as it comes. */
  know(w: CoverWork, o: Asked): Promise<Known | null>; hunt(w: CoverWork, o: Asked): Promise<boolean>;
  may(w: CoverWork): boolean;
  /** To be asked about anew, though everybody was. */
  forget?(key: string): Promise<void>;
  /** An address that works, for the work's card. */
  told?(s: Subject, url: string, by: By): void;
  /** It turned out that it may not be seen here: whoever shows a picture of it takes it away. */
  barred?(key: string): void;
  /** How long a row stands still before anything is asked for it; how long whoever is known to have it is waited for
   *  before all the others are asked too. */
  still?: number; ahead?: number;
}
/** Wide enough for a card on any screen. */
const GOOD = 320;
interface Found { blob: Blob; small: Blob; wide?: number; look: Look; by: By; url?: string; s?: string; mixed?: boolean }
interface Run { s: Subject; signal: AbortSignal; prio: number; note: Note; /** No answer, and no proof that there is a connection. */ cut: boolean; /** Somebody could not be asked now: it is no «nobody has it». */ later: number; /** It turned out that it may not be shown. */ no?: boolean; /** … that it is for adults. */ x?: boolean; /** Its note is written. */ put?: boolean; /** Somebody vouches that it is not for adults. */ sure?: boolean }
const rated = (w: CoverWork): boolean => !unsure({ ...w, sourceRefs: undefined, mixed: true });
const sum = async (b: Blob): Promise<string> => { const u = new Uint8Array(await b.arrayBuffer()); let x = 0x811c9dc5; for (let i = 0; i < u.length; i++) x = Math.imul(x ^ u[i], 0x01000193); return `${u.length}:${(x >>> 0).toString(36)}`; };
const sigOf = (w: CoverWork): string => [w.ids.al, w.ids.md?.join(), w.ids.mb, w.titles.length, w.sourceRefs.map((r) => `${r.sourceId}|${r.url}`).join(), lasting(w.cover)].join('¦');
const wait = (ms: number, signal: AbortSignal): Promise<void> => new Promise((res, rej) => { if (signal.aborted) { rej(gone()); return; } const off = (): void => { clearTimeout(t); rej(gone()); }; const t = setTimeout(() => { signal.removeEventListener('abort', off); res(); }, ms); signal.addEventListener('abort', off, { once: true }); });

/** Its names and numbers, by which two keys are known to be one work. */
const whoIs = (w: CoverWork): Set<string> => new Set([...w.titles.flatMap((t) => [normTitle(t.text), normTitle(readTitle(t.text).base)]).filter((x) => x.length > 1), ...(w.ids.al ? [`al:${w.ids.al}`] : []), ...(w.ids.mb ? [`mb:${w.ids.mb}`] : []), ...(w.ids.md ?? []).map((x) => `md:${x}`), ...w.sourceRefs.map((x) => `src:${x.sourceId}|${x.url}`)]);
interface Job { subs: Set<(g: Got) => void>; stop: AbortController; last?: Got; prio: number; done: Promise<void>; /** Begun anew, faster. */ next?: Job }
export class Covers {
  private jobs = new Map<string, Job>(); private lost = new Set<string>(); private soon = new Map<string, number>(); private same = new Map<string, { names: Set<string>; keys: Set<string> }[]>(); private forced = new Set<string>(); private tried = new Set<string>();
  constructor(private d: CoverDeps, readonly gate = new Gate()) {}

  /** Wanted by a row on the screen (or, `prio` 2, by the background). What is found is told, twice when a better one comes
   *  later. Answers how to let go: with nobody left who wants it, nothing more is asked. */
  want(s: Subject, on: (g: Got) => void, prio = 1): { stop: () => void; done: Promise<void> } {
    let j = this.jobs.get(s.key);
    // (The background was at it, one question after the other, and now it stands on the screen: begun again, side by side.)
    const slow = j && j.prio > 1 && prio < 2 ? j : undefined; if (slow) j = undefined;
    if (!j) {
      const stop = new AbortController(), job: Job = { subs: slow?.subs ?? new Set(), stop, prio, done: Promise.resolve() }; j = job; this.jobs.set(s.key, job); if (slow) { slow.next = job; slow.stop.abort(); }
      job.done = this.find(s, (g) => { job.last = g; for (const f of [...job.subs]) f(g); }, stop.signal, prio).catch((e) => { if (!aborted(e)) this.lost.add(s.key); }).finally(() => { if (this.jobs.get(s.key) === job) this.jobs.delete(s.key); });
    } else if (j.last) { const g = j.last; queueMicrotask(() => { if (mine.subs.has(on)) on(g); }); }
    const mine = j; mine.subs.add(on);
    const last = (): Job => { let x = mine; while (x.next) x = x.next; return x; }, done = async (): Promise<void> => { for (let x: Job | undefined = mine; x; x = x.next) await x.done; };
    return { done: done(), stop: () => { const x = last(); if (!x.subs.delete(on) || x.subs.size) return; x.stop.abort(); if (this.jobs.get(s.key) === x) this.jobs.delete(s.key); } };
  }
  /** The picture its small copy was made of, as large as whoever gave it has it: for its own page. Null: the copy is as good,
   *  it cannot be had now, or it may not be. `here`: kept for a while, with all the other pictures. */
  async full(s: Subject, signal: AbortSignal, here?: { get(url: string): Promise<Blob | undefined>; put(url: string, b: Blob): Promise<unknown> }): Promise<Blob | null> {
    const d = this.d, note = await d.store.note(s.key), kept = await d.store.kept(s); if (!note?.u || !kept || signal.aborted || note.x === 2 || !d.may({ ...s.work, ...(note.x ? { adult: true } : {}) })) return null; if ((note.w ?? 0) <= copyWide(note) * 1.1) return null;
    const had = await here?.get(note.u); if (had || signal.aborted) return had ?? null; const p = placeOf(note.u); if (!p || !d.online()) return null;
    const r: Run = { s, signal, prio: 1, note: { ...note }, cut: false, later: 0, sure: true }; const f = note.by === 'src' || p.by === 'at' || p.by === 'src' ? await this.atHand(r, { ...p, ...(note.s ? { source: note.s } : {}) }) : await this.open(r, p); if (!f || signal.aborted) return null; await here?.put(note.u, f.blob); return f.blob;
  }
  /** Nobody had one when it was last looked for: only its letter is shown. */
  missing = (key: string): boolean => this.lost.has(key);
  /** … only because somebody was busy: when it is worth asking again. (A screen that is still there does so by itself.) */
  when = (key: string): number | undefined => this.soon.get(key);
  /** To be looked for again now, whatever was written down. */
  async again(key: string): Promise<void> { this.lost.delete(key); this.soon.delete(key); this.forced.add(key); await this.d.forget?.(key); const n = await this.d.store.note(key); if (n) await this.d.store.setNote(key, { ...n, f: undefined, next: undefined, asked: undefined, no: undefined }); }

  /** By hand («Refresh», «Renew all works»): the picture the work's card names now, when the copy here was made of another
   *  one. The copy stays until the new one is there, and when that is not to be had. */
  async renew(s: Subject, signal: AbortSignal, prio = 2): Promise<boolean> {
    const d = this.d, note: Note = (await d.store.note(s.key)) ?? { at: 0 }, had = await d.store.kept(s), p = placeOf(s.work.cover), was = placeOf(note.u); if (!p || !had || was?.url === p.url || note.x === 2 || !d.online() || !d.may({ ...s.work, ...(note.x ? { adult: true } : {}) })) return false;
    const r: Run = { s, signal, prio, note: { ...note, no: undefined }, cut: false, later: 0, sure: rated(s.work) }, f = await this.marked(r, await this.at(r, { by: p.by, url: s.work.cover! }, p), { by: p.by, url: p.url }, s.work.sourceRefs); if (!f || signal.aborted) return false;
    // (Of somebody else than the one here is from: only one that is about as good.)
    if (note.w && note.h && !(was && site(was.host) === site(p.host)) && worth(f.look) + 100 < worth({ w: note.w, h: note.h })) return false; await this.settle(r, f); return true;
  }
  /** Whoever has this address is asked for the picture, and nobody else. */
  private at(r: Run, c: Named, p: Place): Promise<Found | null> { return c.by === 'src' || p.by === 'at' || p.by === 'src' ? this.atHand(r, { ...p, ...(c.s ? { source: c.s } : {}) }) : this.open(r, p); }
  /** The copy is much narrower than a card of the library is now (he set fewer beside each other), and the picture it was made
   *  of is wider than that. */
  private dull(key: string, n: Note): boolean { const c = copyWide(n) * 1.15; return !!n.u && c > 0 && lowWide() > c && (n.w ?? 0) > c && !this.tried.has(key) && this.d.online(); }
  /** … then it is made anew out of that picture; tried once as long as the app is open. */
  private async sharper(s: Subject, n: Note, signal: AbortSignal, prio: number): Promise<Blob | null> {
    const p = placeOf(n.u); if (!p) return null; const r: Run = { s, signal, prio, note: { ...n }, cut: false, later: 0, sure: true }, f = await this.at(r, { by: n.by ?? p.by, url: p.url, ...(n.s ? { s: n.s } : {}) }, p); if (signal.aborted) throw gone(); this.tried.add(s.key); if (!f?.wide || f.wide <= copyWide(n)) return null;
    n.c = f.wide; n.w = f.look.w; n.h = f.look.h; await this.d.store.keep(s, f.small).catch(() => undefined); await this.d.store.setNote(s.key, n); return f.small;
  }
  private async find(s: Subject, tell: (g: Got) => void, signal: AbortSignal, prio: number): Promise<void> {
    const d = this.d, note: Note = (await d.store.note(s.key)) ?? { at: 0 }, had = await d.store.kept(s); if (signal.aborted) return; const forced = this.forced.delete(s.key);
    const more = note.sig !== undefined && note.sig !== sigOf(s.work); const waits = !forced && !more && (note.next ?? 0) > d.now();
    // (What it is was learnt before, and it may not be seen now: its copy is not shown either.)
    if (note.x === 2 || (note.x && !d.may({ ...s.work, adult: true }))) { this.lost.add(s.key); d.barred?.(s.key); return; }
    const mx = !!note.mx && !(await this.kinds(s.work.sourceRefs.map((x) => x.sourceId))).includes('safe');
    if (had) { this.lost.delete(s.key); tell({ blob: had, by: note.by ?? 'kept', ...(mx ? { mixed: true } : {}) }); if (!forced && s.lib && this.dull(s.key, note)) { if (prio < 2) await wait(d.still ?? 150, signal); const b = await this.sharper(s, note, signal, prio); if (b) tell({ blob: b, by: note.by ?? 'kept', ...(mx ? { mixed: true } : {}) }); } if (!forced && ((note.by !== 'at' && !mx) || waits)) return; } /* (It was there, and only its copy was let go: `next` is then when a better one is looked for, not this one.) */ else if (waits && (note.f || note.r || !note.by)) { this.lost.add(s.key); if (note.r) this.soon.set(s.key, note.next!); return; }
    this.soon.delete(s.key); if (!d.may(s.work)) return; if (prio < 2) await wait(d.still ?? 150, signal); if (!d.online()) return;
    const r: Run = { s, signal, prio, note, cut: false, later: 0, sure: rated(s.work) }, side = new AbortController(), /* (What stands on the screen comes first here; at a catalogue it is asked for like any screen's, and waits when that one asks for a pause.) */ ask = Math.max(1, prio), off = (): void => side.abort(); signal.addEventListener('abort', off, { once: true }); const tried = new Set<string>();
    let best: Found | null = null, over = false, end!: () => void; const enough = new Promise<void>((res) => { end = res; }); const free = d.may({ ...s.work, adult: true }), good = (): boolean => !!best && upright(best.look.w, best.look.h) && best.look.w >= GOOD && (!best.mixed || free);
    /** The best of all found so far, whoever has it. (A bare address of old is the last among equals.) */
    const take = (f: Found | null): void => { if (!f || over || (best && worth(f.look) <= worth(best.look) && !(best.by === 'at' && f.by !== 'at' && worth(f.look) >= worth(best.look) * 0.9))) return; best = f; if (!had) { this.lost.delete(s.key); tell(got(f)); } if (good()) end(); };
    /** (Only a site that has works for adults too had it, and now a catalogue has rated it, or a site without such works has it as well.) */
    const vouch = (): void => { if (r.sure) return; r.sure = true; if (!best?.mixed || over) return; best = { ...best, mixed: undefined }; if (!had) tell(got(best)); if (good()) end(); };
    const one = async (c: Named, refs?: readonly SourceRef[]): Promise<void> => { if (c.s && !r.sure && (await this.kinds([c.s]))[0] === 'safe') vouch(); const p = over || good() ? null : placeOf(c.url); if (!p || (p.host && (tried.has(p.url) || !tried.add(p.url)))) return; take(await this.marked(r, c.by === 'src' || p.by === 'at' || p.by === 'src' ? await this.atHand(r, { ...p, ...(c.s ? { source: c.s } : {}) }, refs) : await this.open(r, p), c, refs ?? s.work.sourceRefs)); };
    /** (What was learnt of it says that it may not be shown here: nothing of it stays.) */
    const forbid = async (w: CoverWork): Promise<void> => { if (r.no) return; over = r.no = true; best = null; end(); this.lost.add(s.key); d.barred?.(s.key); await d.store.drop(s.key); await d.store.setNote(s.key, { at: d.now(), sig: sigOf(s.work), ...(never(w) ? { x: 2 as const } : isAdult(w) ? { x: 1 as const } : { next: d.now() + 7 * DAY }) }); };
    /** (For adults, and they are shown now: known the next time too, when they may not be.) */
    const grown = async (w: CoverWork): Promise<void> => { if (r.x || !isAdult(w)) return; r.x = true; if (r.put) await this.known(s.key); };
    const opening: Promise<unknown>[] = [], found = (c: Named, known?: CoverWork): void => { if (known && !d.may(known)) { opening.push(forbid(known)); return; } if (known && rated(known)) vouch(); opening.push(one(c).catch(() => undefined)); }, drain = async (): Promise<void> => { for (let i = 0; i < opening.length; i++) await opening[i]; };
    const later = (e: unknown): null => { if (signal.aborted) throw gone(); if (!aborted(e)) r.later ||= HOUR; return null; };
    try {
      // (Which one it was is known, and only its copy is not here — a backup brings the address, never the picture —: that one, and nobody else is asked.)
      if (s.lib && !had && !forced && note.u && note.by) { await one({ by: note.by, url: note.u, ...(note.s ? { s: note.s } : {}) }, s.work.sourceRefs); const b = best as Found | null; if (b && !r.no) { over = true; await this.settle(r, b); return; } }
      const before = s.lib ? await d.recall(s.key) : [], hand = s.work.cover; const mine = async (): Promise<void> => { for (const c of [...before, ...(hand ? [{ by: 'at', url: hand } as Named] : [])]) { await one(c, s.work.sourceRefs); if (good()) return; } };
      const learn = async (): Promise<void> => { const k = await d.know(s.work, { signal, get prio() { return over || good() ? 2 : ask; }, found }).catch(later); if (!k) return; if (k.later) r.later ||= k.later; else d.hosts.hear(d.now()); if (d.may(k.work)) { await grown(k.work); if (rated(k.work)) vouch(); k.covers.forEach((c) => found(c)); return; } await forbid(k.work); };
      const wide = async (): Promise<void> => { if (good() || over) return; const [, all] = await Promise.all([this.others(r, s.work, found), d.hunt(s.work, { signal: side.signal, prio: ask, found }).catch(later)]); if (all === false) r.later ||= 6 * HOUR; };
      const all = async (): Promise<void> => {
        // (In the background one after the other: a question to a catalogue is good for many works, one to a site is not.)
        if (prio > 1) { if (before.length) await mine(); if (!good()) { await learn(); await drain(); } if (!good() && !over) await mine(); if (!good() && !over) { await wide(); await drain(); } return; }
        const first = mine(); if (!s.lib) { await first; if (best) return; }
        // (The extensions only when what is known already, and the catalogues, gave none: each of them may have to be fetched first.)
        const known = Promise.all([first, learn().then(drain)]); await Promise.all([known, Promise.race([known, wait(d.ahead ?? 4000, side.signal).catch(() => undefined)]).then(wide)]); await drain();
      };
      const whole = all(); whole.catch(() => undefined); await Promise.race([enough, whole]); if (signal.aborted) throw gone();
    } finally { signal.removeEventListener('abort', off); side.abort(); }
    if (over) return; const win = best as Found | null; over = true; if (win) return this.settle(r, win, had ? tell : undefined);
    if (!d.online() || (r.cut && !d.hosts.proven(d.now()))) { if (!had) this.lost.add(s.key); return; }
    // (Nothing: left alone for a growing while; with a kept one that is only so-so, for a month.)
    // (Somebody was busy: soon again, and each time a little later.)
    if (!had) this.lost.add(s.key); const f = had ? note.f : (note.f ?? 0) + (r.later ? 0 : 1), n = r.later ? (note.r ?? 0) + 1 : 0, next = d.now() + (r.later ? Math.min(DAY, r.later * 3 ** (n - 1)) : had ? 30 * DAY : pause(f ?? 1));
    if (r.later && !had) this.soon.set(s.key, next); await d.store.setNote(s.key, { ...note, ...(f ? { f } : {}), r: n || undefined, at: d.now(), sig: sigOf(s.work), next });
  }

  /** One picture looked at; null when it is none, or a sheet that only says so. */
  private async seen(r: Run, blob: Blob, by: By, url?: string, s?: string): Promise<Found | null> {
    const l = await this.d.look(blob).catch(() => null); if (!l || l.look.fault) return null;
    // (The very same picture for a third work is no cover of any of them.)
    // (One work may stand on several sites' pages, each time under another key: it is told by its names and numbers.)
    const id = await sum(blob), names = whoIs(r.s.work); if (BAD.has(id)) return null; const of = this.same.get(id) ?? this.same.set(id, []).get(id)!, mine = of.filter((x) => x.keys.has(r.s.key) || [...names].some((n) => x.names.has(n)));
    if (names.size || mine.length) { const one = { names: new Set([...names, ...mine.flatMap((x) => [...x.names])]), keys: new Set([r.s.key, ...mine.flatMap((x) => [...x.keys])]) }; of.splice(0, of.length, ...of.filter((x) => !mine.includes(x)), one); if (this.same.size > 3000) this.same.delete(this.same.keys().next().value!); }
    if (of.length > 2) { BAD.add(id); this.same.delete(id); for (const k of of.flatMap((x) => [...x.keys])) if (k !== r.s.key) { const was = await this.d.store.note(k); await this.d.store.drop(k); await this.d.store.setNote(k, { at: 0, ...(was?.x ? { x: was.x } : {}) }); this.d.barred?.(k); } return null; }
    return { blob, small: l.small, ...(l.wide ? { wide: l.wide } : {}), look: l.look, by, ...(url ? { url } : {}), ...(s ? { s } : {}) };
  }
  /** At an open address. */
  private async open(r: Run, p: Place): Promise<Found | null> {
    const d = this.d; if (p.by === 'at' && r.note.no === p.url) return null;
    for (const url of p.plain ? [p.url, p.plain] : [p.url]) {
      if (d.hosts.skip(p.host, d.now())) return null;
      try { const b = await this.gate.run(p.host, r.prio, r.signal, () => d.load(url, { signal: r.signal, prio: Math.max(1, r.prio), self: p.by !== 'at' })); d.hosts.ok(p.host, d.now()); const f = await this.seen(r, b, p.by, p.url); if (!f && p.by === 'at') r.note.no = p.url; return f; }
      catch (e) {
        if (aborted(e) || r.signal.aborted) throw gone(); const st = (e as { status?: number }).status;
        if (st === undefined) { r.cut = true; d.hosts.cut(p.host, d.now()); continue; } if (st === 429 || st >= 500) { d.hosts.hear(d.now()); r.later ||= st === 429 ? BUSY : HOUR; return null; }
        // (A catalogue that has no such picture any more is not a host that gives none.)
        if (p.by === 'at') { d.hosts.refused(p.host, d.now()); r.note.no = p.url; } else d.hosts.hear(d.now()); return null;
      }
    }
    return null;
  }
  /** Through an extension's client. */
  private async through(r: Run, src: EngineSource, signed: string, url?: string, other = false): Promise<Found | null> {
    const d = this.d; try { const b = await this.gate.run(`src:${src.id}`, r.prio, r.signal, () => d.local(signed, r.signal)); d.hosts.hear(d.now()); return await this.seen(r, b, 'src', url, src.id); } catch (e) { return this.fell(r, src, e, other); }
  }
  /** (`other`: at a host that need not be this source's: what it says is not held against the source.) */
  private fell(r: Run, src: EngineSource, e: unknown, other = false): null {
    if (aborted(e) || r.signal.aborted) throw gone(); const kind = (e as { kind?: EngineErrorKind }).kind; if (kind === 'network' && !this.d.hosts.proven(this.d.now())) { r.cut = true; return null; }
    // (One picture that is not there says nothing of the source; a check does, and is the reader's to pass.)
    if (kind && kind !== 'gone' && kind !== 'source-error') { if (!other) this.d.went(src, kind); r.later ||= kind === 'needs-page' || kind === 'limited' ? 10 * 60_000 : DAY; } return null;
  }
  /** The address at hand: as the engine signed it, through the extension of that site, else as it is. */
  private async atHand(r: Run, p: Place, refs: readonly SourceRef[] = r.s.work.sourceRefs): Promise<Found | null> { const f = await this.near(r, p, refs), s = f?.s ?? p.source; return f && s ? { ...f, by: 'src', s } : f; }
  /** An extension told it, or it came with a work read there, whichever way it was fetched: from a site that has works for
   *  adults too it is unsure. That site's own harmless tags say nothing of the picture (such sites call them «Drama»).
   *  An address from a site nobody here knows (its extension is in no repository any more) is as unsure. */
  private async marked(r: Run, f: Found | null, c: Named, refs: readonly SourceRef[]): Promise<Found | null> {
    if (!f || r.sure || (c.by !== 'src' && c.by !== 'at')) return f;
    const k = await this.kinds(c.s ? [c.s] : refs.map((x) => x.sourceId)); return !k.includes('safe') && (k.includes('mixed') || (f.by === 'at' && k.length > 0 && k.every((x) => !x))) && !r.sure ? { ...f, mixed: true } : f;
  }
  private kinds(ids: readonly string[]): Promise<(string | undefined)[]> { const d = this.d; return Promise.all(ids.map(async (id) => (d.warns ? d.warns(id) : (await d.source(id))?.warning))); }
  private async near(r: Run, p: Place, refs: readonly SourceRef[]): Promise<Found | null> {
    const d = this.d, e = d.engine();
    if (e && (refs.length || p.source)) {
      const list: EngineSource[] = []; for (const id of new Set([...(p.source ? [p.source] : []), ...refs.map((x) => x.sourceId)])) { const s = await d.source(id); if (s) list.push(s); }
      const near = (s: EngineSource): boolean => { try { return site(new URL(s.home).hostname) === site(p.host); } catch { return false; } }; const its = list.find((x) => x.id === p.source) ?? list.find(near), s = its ?? list[0], other = !its && refs.length > 1;
      // (An engine of an earlier version cannot sign an address: then it is asked for as it is.)
      if (s) { const signed = p.signed ?? (e.cover && p.host ? await e.cover(s.id, p.url, r.signal).catch((x) => { if (r.signal.aborted) throw gone(); void x; return null; }) : null); if (signed) { const f = await this.through(r, s, signed, p.host ? p.url : undefined, other); if (f || !other) return f; } }
    }
    return p.host ? this.open(r, { ...p, by: 'at' }) : null;
  }
  /** What its own extensions say of it now — the address may have changed —: three at most, once a week for a work. */
  private async others(r: Run, w: CoverWork, found: (c: Named, known?: CoverWork) => void): Promise<void> {
    const d = this.d, e = d.engine(); if (!e || !w.sourceRefs.length || (r.note.asked && d.now() - r.note.asked < 7 * DAY)) return; const own: [EngineSource, SourceRef][] = [];
    const W = await import('./whom'); for (const x of w.sourceRefs) { const s = await d.source(x.sourceId); if (s && (r.prio < 2 || W.mayTake(s))) own.push([s, x]); } /* (Those on the device first: the others have to be fetched.) */ own.sort(([a], [b]) => Number(W.here(b)) - Number(W.here(a))).splice(3); if (r.prio > 1) for (const [s] of own) W.taken(s); if (own.length) r.note.asked = d.now();
    await Promise.all(own.map(async ([s, x]) => { try { const ask = (): Promise<EngineManga> => e.details(s.id, x.url, r.signal, x.title ? { title: x.title } : undefined), m = await (d.turn ? d.turn(s, r, ask) : ask()); d.hosts.hear(d.now()); d.went(s, 'ok'); if (m.cover) found({ by: 'src', url: m.cover, s: s.id }, adultGenres(m.genres) ? { ...w, adult: true } : undefined); } catch (e) { this.fell(r, s, e); } }));
  }
  /** (`tell`: a better one than the kept copy; without that each was told as it came.) */
  private async known(key: string): Promise<void> { const n = await this.d.store.note(key); if (n && !n.x) await this.d.store.setNote(key, { ...n, x: 1 }); }
  private async settle(r: Run, f: Found, tell?: (g: Got) => void): Promise<void> {
    const d = this.d, { s, note } = r; this.lost.delete(s.key); tell?.(got(f));
    await d.store.keep(s, f.small).catch(() => undefined); if (r.no) { await d.store.drop(s.key); return; } const x = r.x || !!note.x;
    await d.store.setNote(s.key, { ...(f.url ? { u: f.url } : {}), by: f.by, ...(f.s ? { s: f.s } : {}), ...(f.mixed ? { mx: 1 as const } : {}), ...(x ? { x: 1 as const } : {}), w: f.look.w, h: f.look.h, ...(f.wide ? { c: f.wide } : {}), at: d.now(), sig: sigOf(s.work), ...(note.asked ? { asked: note.asked } : {}), ...(f.by === 'at' || f.mixed ? { next: d.now() + (r.later || 30 * DAY) } : {}) }); r.put = true; if (r.x && !x) await this.known(s.key);
    if (f.url && f.url !== lasting(s.work.cover)) d.told?.(s, f.url, f.by);
  }
}
const BAD = new Set<string>(); const got = (f: Found): Got => ({ blob: f.small, by: f.by, ...(f.mixed ? { mixed: true } : {}) });

/* ---------- as the app uses it ---------- */
let one: Covers | null = null; let bySource: { at: number; m: Promise<Map<string, EngineSource>> } | null = null;
const HOSTS = 'kt.tmp.manga.coverHosts'; const json = (k: string): unknown => { try { return JSON.parse(localStorage.getItem(k) ?? '{}'); } catch { return {}; } };
/** An answer of the engine that is no picture says why. */
async function fromEngine(url: string, signal: AbortSignal): Promise<Blob> {
  const r = await fetch(url, { signal }); if (r.ok) return r.blob();
  const e = ((await r.json().catch(() => ({}))) as { error?: { kind?: EngineErrorKind; message?: string } }).error; throw Object.assign(new Error(e?.message ?? `HTTP ${r.status}`), { kind: e?.kind ?? 'source-error' });
}
export async function coverDeps(): Promise<CoverDeps> {
  const [C, L, P, H, E, N] = await Promise.all([import('./covers'), import('./coverLook'), import('./policy'), import('./sourceHealth'), import('./engine'), import('./prefs')]); const { db } = await import('../db'); const note = (k: string): string => `mgl:note:${k}`;
  // (Not coverOf: that puts a work at the front of those asked about, and this looks through the whole library, not the screen.)
  const may = (w: CoverWork): boolean => P.mayShow({ ...w, mine: true }, 'library');
  const every = async (): Promise<Map<string, EngineSource> | undefined> => { const e = E.mangaEngine(); if (!e) return undefined; if (!bySource || Date.now() - bySource.at > 60_000) bySource = { at: Date.now(), m: e.sources().then((l) => new Map(l.map((s) => [s.id, s])), () => new Map()) }; return bySource.m; };
  return {
    now: Date.now, online: () => navigator.onLine !== false, look: L.lowOf, engine: E.mangaEngine, local: fromEngine, may, hosts: new Hosts(json(HOSTS), (x) => { try { localStorage.setItem(HOSTS, JSON.stringify(x)); } catch { /* known until the app closes */ } }),
    store: {
      async kept(s) { for (const k of s.keys?.length ? new Set([s.key, ...s.keys]) : [s.key]) { const b = await C.keptCover(k); if (b?.size) return b; }
        // (Seen in a list before it came into the library: from now on it is kept for good.)
        const b = await C.looseCover(s.key); if (b && s.lib) void db.setMeta(`mgl:${s.key}`, b).then(() => C.dropLoose(s.key)).catch(() => undefined); return b;
      },
      keep: (s, b) => (s.lib ? db.setMeta(`mgl:${s.key}`, b) : C.keepLoose(s.key, b)), drop: async (k) => { await C.dropCover(k); await C.dropLoose(k); },
      note: (k) => db.getMeta<Note>(note(k)).catch(() => undefined), setNote: (k, n) => db.setMeta(note(k), n).catch(() => undefined),
    },
    load: (url, o) => C.fetchPicture(url, { signal: o.signal, prio: o.prio, quick: true }, o.self ? undefined : navigator.userAgent).catch((e) => { throw (e as { limited?: boolean }).limited ? Object.assign(e as Error, { status: 429 }) : e; }),
    warns: async (id) => (await every())?.get(id)?.warning,
    async source(id) {
      const s = (await every())?.get(id); return s?.supported && P.sourcesAllowed([s]).length && !N.mangaPrefs().off.includes(id) && !H.resting(s) ? s : undefined;
    },
    went(s, how) { H.went(s, how); if (how === 'needs-page') try { window.dispatchEvent(new Event(MANGA_WAITING)); } catch { /* no page */ } },
    turn: async (s, o, f) => (await import('./fill')).filler().turn(s, o, f),
    recall: async (key) => (await import('./fill')).filler().coversOf(key), know: async (w, o) => (await import('./fill')).filler().know(w, o), hunt: async (w, o) => (await import('./fill')).filler().hunt(w, o),
    forget: async (key) => (await import('./fill')).filler().again(key),
    barred: (key) => { try { window.dispatchEvent(new CustomEvent('kt-manga-cover-gone', { detail: key })); } catch { /* no page */ } },
    told: (s, url) => { if (s.lib) void import('./fill').then((m) => m.filler().address(s.key, url)); },
  };
}
export async function covers(): Promise<Covers> { return one ?? (await coverDeps().then((d) => (one ??= new Covers(d)))); }
/** (Tests bring their own.) */
export function useCovers(d: CoverDeps | null): void { one = d ? new Covers(d) : null; }
/** The covers these works have now, by hand, where those kept are of other pictures (`Covers.renew`); whoever shows one draws the
 *  new one. How many came. */
export async function renewCovers(list: readonly Subject[], signal: AbortSignal, prio = 2): Promise<number> {
  const C = await covers(); let n = 0; await Promise.all(list.map(async (s) => { if (await C.renew(s, signal, prio).catch(() => false)) { n++; try { window.dispatchEvent(new CustomEvent('kt-manga-cover', { detail: s.key })); } catch { /* no page */ } } })); return n;
}
/** What was found, for a place outside the app's own pages (a notice, a widget): only the copy kept here, and only where
 *  the policy lets it be seen (`coverOf` says «show»). */
export async function coverBlob(s: Subject, place: 'notify' | 'widget'): Promise<Blob | undefined> { const [P, d] = await Promise.all([import('./policy'), coverDeps()]), n = await d.store.note(s.key); return n?.x !== 2 && P.coverOf({ ...s.work, ...(n?.mx ? { mixed: true } : {}), ...(n?.x ? { adult: true } : {}), mine: true }, place) === 'show' ? d.store.kept(s) : undefined; }
