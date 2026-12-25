// The cover of any work, for every screen. The copy kept here is shown at once. Where there is none, all who may have one
// are asked side by side: the addresses known already, the catalogues that know the work by its number or its name
// (fill.ts), its own extensions, and every other extension of the repositories by its name (fill.ts hunt). The first good
// picture is shown the moment it is there; the asking goes on only while there is none, or none as large as a card needs,
// and then the better one takes its place without a jump. Nobody who is slow, gone or wants to see the reader holds the
// others up, and none of them is needed. Whether an answer is the same work is works.ts's word: a name that is only alike
// gives no cover.
// What worked is written down with the way it came and the entry that gave it: whose a cover is, is looked up there each time
// (whose.ts). What did not is left alone for a growing while. A site that wants to see its reader is not asked again by
// itself. No screen here: views/manga/coverView.ts draws.
import { copyWide, lowWide, sumOf, upright, worth, type Look, type Looked } from './coverLook';
import { MANGA_WAITING, type EngineErrorKind, type EngineManga, type EngineSource, type MangaEngine } from './engine';
import { moving, whenStill } from './hands';
import { isNever as never } from './policy';
import type { Copy } from './covers';
import { adultGenres, isAdult, unsure, type Rated } from './rated';
import { normTitle, readTitle } from './titles';
import type { SourceRef, Work } from './types';
import { keysOf } from './works';
import { isIts, itsCover, itsOf, ofNow, only, type Its, type Of } from './whose';

/** Who gave it: a catalogue, an extension, or a bare address (`at`). */
export type By = 'md' | 'al' | 'mb' | 'src' | 'at';
export type CoverWork = Pick<Work, 'key' | 'ids' | 'sourceRefs' | 'titles' | 'authors' | 'format'> & Partial<Work> & Pick<Rated, 'mixed'>;
export interface Subject { key: string; work: CoverWork; /** In the library: its copy is kept for good. */ lib?: boolean; /** Other keys its copy may lie under. */ keys?: readonly string[]; /** Those of the work its address came with. */ on?: readonly string[] }
export interface Got { blob: Blob; by: By | 'kept'; /** Whose it is: who gave it, and its address. */ of: Of & { u?: string }; /** The entries the work had when it was looked up whether it may be seen (`Its.sig`). */ sig?: string; /** From a source that has works for adults among others: while nobody has rated the work, it is as unsure as those are (policy.ts coverOf). */ mixed?: boolean; /** Somebody said that the work is for adults. */ adult?: boolean; /** The copy that was here already. */ old?: boolean; /** … and something is done about it: it is narrower than a card is now and made anew, or the cover it had is still to come. */ dull?: boolean }
/** What is remembered of a work's cover: who gave it, the address that worked and how large it is; or how often it failed. */
export interface Note extends Of { u?: string; by?: By; s?: string; w?: number; h?: number; /** How wide the copy kept of it is. */ c?: number; at: number; f?: number; /** Not looked for again before this. */ next?: number; /** Its extensions were asked for its page. */ asked?: number; /** An address that gave nothing. */ no?: string; /** See `Got.mixed`. */ mx?: 1; /** Learnt while looking, of the entry whose key this is: 1 it is for adults, 2 it is never shown. */ a?: 1 | 2; /** … of a work that had this key: which of its entries said so, nobody wrote down (before 0.28.1). */ x?: 1 | 2; /** How often in a row somebody could not be asked (busy, resting). */ r?: number; /** What was known of it then: more is known, it is tried again. */ sig?: string }
type Here = Copy & { note?: Note };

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
/** What a key alone tells of a work: enough to ask for its cover, by its name too (fill.ts joins it with what is found like any other). */
export function bareWork(key: string, title = '', more: Partial<CoverWork> = {}): CoverWork & Pick<Work, 'synopses' | 'editions'> {
  const [, k, rest] = /^(al|md|mb|src):(.+)$/.exec(key) ?? [], i = rest?.indexOf('|') ?? -1; const ids: Work['ids'] = k === 'al' ? { al: Number(rest) } : k === 'mb' ? { mb: Number(rest) } : k === 'md' ? { md: [rest] } : {};
  return { key, ids, titles: title ? [{ text: title, kind: 'main', from: '' }] : [], authors: [], synopses: [], editions: [], format: 'manga', sourceRefs: k === 'src' && i > 0 ? [{ sourceId: rest.slice(0, i), url: rest.slice(i + 1), edition: 'main', linkedBy: 'title' }] : [], ...more };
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
/** A cover somebody has; `s`: the extension it is of; `at`: the entry that gave it, else `on`: the keys the work had that was asked about. */
export interface Named { by: By; url: string; s?: string; at?: string; on?: readonly string[] }
export interface Known { work: CoverWork; covers: Named[]; /** Somebody was busy: worth another question after so long. */ later?: number }
interface Asked { signal: AbortSignal; prio: number; found?: (c: Named, work?: CoverWork) => void }
export interface CoverStore {
  /** The copies under these keys, and what was written down with each; of `notes` only that. */
  read(keys: readonly string[], notes?: readonly string[]): Promise<Here[]>;
  /** A copy (`null`: none) with what is written down of it, in one go; `loose`: its work is not in the library. Or only that, changed as it is then. */
  put(key: string, n: Note, b: Blob | null, loose?: boolean): Promise<unknown>; edit(key: string, f: (n: Note) => Note): Promise<unknown>;
}
export interface CoverDeps {
  /** The entries that are the work's now (whose.ts). */ its(s: Subject): Its; /** The library's cards that have this entry. */ cards?(k: string): readonly string[];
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
interface Found { blob: Blob; small: Blob; wide?: number; look: Look; by: By; url?: string; s?: string; mixed?: boolean; of: Of }
interface Run { s: Subject; /** The entries it had when it was begun. */ x: Its; signal: AbortSignal; /** Ends what is on its way too; `signal` only what was not begun. */ end: AbortSignal; /** The hosts pictures are coming from now. */ air: string[]; prio: number; note: Note; /** No answer, and no proof that there is a connection. */ cut: boolean; /** Somebody could not be asked now: it is no «nobody has it». */ later: number; /** It turned out that it may not be shown. */ no?: boolean; /** Somebody vouches that it is not for adults. */ sure?: boolean }
const rated = (w: CoverWork): boolean => !unsure({ ...w, sourceRefs: undefined, mixed: true });
/** Who it is and where it can be read: what its cover is found by. (How many names it has, and which of its sources answered
 *  first, says nothing of a cover.) */
const sigOf = (w: CoverWork): string => [w.ids.al, [...(w.ids.md ?? [])].sort().join(), w.ids.mb, w.sourceRefs.map((r) => `${r.sourceId}|${r.url}`).sort().join(), lasting(w.cover)].join('¦');
/** (As it was written before: with the number of names.) */
const toldOf = (sig: string): string[] => { const a = sig.split('¦'); if (a.length > 5) a.splice(3, 1); return a; };
const hadRef = (a: readonly string[], ref: string): boolean => `,${a[3] ?? ''},`.includes(`,${ref},`);
/** Who gave a cover that was kept before that was written down (0.28.0): its work had these entries when it came. (Not of a work with one entry
 *  that brought the address itself: a row of the downloads had the one its page wore, whoever had given it. Nobody can tell.) */
export function gaveOf(n: Note): Of {
  if (n.o || n.on || !n.u || !n.sig) return { ...(n.o ? { o: n.o } : {}), ...(n.on ? { on: n.on } : {}) }; const [al, md, mb, refs] = toldOf(n.sig), l = (kind: string, x = '', by: string | RegExp = ','): string[] => (x ? x.split(by).map((y) => `${kind}:${y}`) : []);
  const keys = [...l('al', al), ...l('md', md), ...l('mb', mb), ...l('src', refs, /,(?=[^,|]+\|)/)]; return keys.length > (n.by === 'at' ? 1 : 0) ? ofNow(n.u, { keys, has: (k) => keys.includes(k) }) : {};
}
/** The places that have it now and were not known then. */
const freshRefs = (then: string | undefined, w: CoverWork): SourceRef[] => { if (then === undefined) return []; const a = toldOf(then); return w.sourceRefs.filter((r) => !hadRef(a, `${r.sourceId}|${r.url}`)); };
/** What is known of it now that was not then: 2 its number in a catalogue, 1 another place that has it, or another address. */
function gained(then: string | undefined, w: CoverWork): 0 | 1 | 2 {
  if (then === undefined) return 0; const a = toldOf(then), b = sigOf(w).split('¦');
  const more = (i: number): boolean => { const had = new Set(a[i]?.split(',')); return !!b[i] && b[i].split(',').some((x) => !had.has(x)); }; return more(0) || more(1) || more(2) ? 2 : more(3) || more(4) ? 1 : 0;
}
const srcKey = (r: SourceRef): string => `src:${r.sourceId}|${r.url}`;
/** Who says that it is for adults: the entry whose page said so (`at`), else those its word came from (`adultFrom`); where nobody can tell, all. */
function whoSays(w: CoverWork, x: Its, at?: string): readonly string[] {
  if (at && x.has(at)) return [at]; const by = new Set(w.adultFrom ?? []), l = x.keys.filter((k) => { const [, kind, id] = /^(\w+):([^|]*)/.exec(k) ?? []; return by.has(kind === 'src' ? id : kind); }); return l.length ? l : x.keys;
}
const ageOf = (w: CoverWork): 1 | 2 | undefined => (never(w) ? 2 : isAdult(w) ? 1 : undefined);
const markOf = (l: readonly Here[]): number => Math.max(0, ...l.flatMap((c) => [c.note?.a ?? 0, c.note?.x ?? 0]));
const wait = (ms: number, signal: AbortSignal): Promise<void> => new Promise((res, rej) => { if (signal.aborted) { rej(gone()); return; } const off = (): void => { clearTimeout(t); rej(gone()); }; const t = setTimeout(() => { signal.removeEventListener('abort', off); res(); }, ms); signal.addEventListener('abort', off, { once: true }); });

/** Its names and numbers, by which two keys are known to be one work. */
const whoIs = (w: CoverWork): Set<string> => new Set([...w.titles.flatMap((t) => [normTitle(t.text), normTitle(readTitle(t.text).base)]).filter((x) => x.length > 1), ...(w.ids.al ? [`al:${w.ids.al}`] : []), ...(w.ids.mb ? [`mb:${w.ids.mb}`] : []), ...(w.ids.md ?? []).map((x) => `md:${x}`), ...w.sourceRefs.map((x) => `src:${x.sourceId}|${x.url}`)]);
interface Job { subs: Set<(g: Got) => void>; stop: AbortController; last?: Got; prio: number; done: Promise<void>; /** Begun anew, faster. */ next?: Job; /** Nobody wants it any more: nothing new is asked for it. False: nothing of it is on its way either, or enough is. */ leave?: () => boolean; left?: boolean; /** Whom it is for, and the entries that work had when it was begun. */ of: Subject; its: Its; /** The pictures it asked for, by address: a row that is back has those that are still on their way, and does not wait for them. */ pics: Map<string, Promise<Found | null>>; /** … it takes them over. False: this one is just being written down. */ join?: () => boolean }
/** Pictures of rows that have gone that are let come all the same: most of one is here already, and it would come whole once
 *  more when the row is back. So many in all, and of one host; they keep their turn, so that nobody is asked for more at once. */
const LET = 4, LET_PER = 2, LET_MS = 20_000; /** … and the large one of a page that is left, or drawn again, this long (a slow phone takes its time to ask again). */ const LET_WHOLE = 3000;
export class Covers {
  private jobs = new Map<string, Job>(); /** Nobody had one; asked again not before that. */ private lost = new Map<string, number>(); private soon = new Map<string, number>(); private same = new Map<string, { names: Set<string>; keys: Set<string> }[]>(); private forced = new Set<string>(); private let: string[] = []; private tried = new Set<string>(); /** The last few pictures that came, whole. */ private came = new Map<string, Blob>(); /** … and those on their way for a work's own page, by address, with how many wait for each. */ private whole = new Map<string, { n: number; off: AbortController; done: Promise<Blob | null> }>();
  constructor(private d: CoverDeps, readonly gate = new Gate()) {}
  private async read(keys: readonly string[], notes?: readonly string[]): Promise<Here[]> { return (await this.d.store.read(keys, notes)).map((c) => (c.note ? { ...c, note: { ...c.note, ...gaveOf(c.note) } } : c)); }
  /** The work as it stands now, whoever asks: a page or a row of a list may know less of it than its card, or still have what he took
   *  off it. The address it brings only if it is its own. */
  private now(s: Subject): { s: Subject; x: Its } {
    const x = this.d.its(s), c = x.card, w = s.work, of = c ?? w;
    const from = c && lasting(w.cover) === c.cover ? c : w, his = itsCover(x, [from]), most = <T>(a: T[], b: T[] | undefined): T[] => (b && b.length > a.length ? b : a);
    return { x, s: { key: x.key, work: { ...only({ ...c, ...w, ids: of.ids, sourceRefs: of.sourceRefs }, x), key: x.key, titles: most(w.titles, c?.titles), authors: most(w.authors, c?.authors), cover: his ? w.cover : itsCover(x, [c]) }, lib: s.lib || !!c, keys: x.keys, on: keysOf(his ? from : of) } };
  }
  /** Wanted by a row on the screen (or, `prio` 2, by the background). What is found is told, twice when a better one comes
   *  later. Answers how to let go: with nobody left who wants it, nothing more is asked. */
  want(s0: Subject, on: (g: Got) => void, prio = 1): { stop: () => void; done: Promise<void> } {
    const { s, x } = this.now(s0); let j = x.keys.map((k) => this.jobs.get(k)).find(Boolean); const left = j?.left ? j : undefined; if (left) j = undefined;
    // (The background was at it, one question after the other, and now it stands on the screen; or its work has lost an entry since. Begun again, for all who wait for it.)
    const old = j && ((j.prio > 1 && prio < 2) || !j.its.keys.every(this.d.its(j.of).has)) ? j : undefined; if (old) j = undefined;
    // (It was begun when less was known of the work, or for a page that knows more: that goes on, and only when nothing for this one comes of it is it tried with what is known here.)
    if (j && j.its.sig !== x.sig) { let off = false, told = false, h = this.hold(j, (g) => { if (!isIts(g.of, this.d.its(s0))) return; told = true; on(g); }); return { done: h.done.then(() => { if (off || told) return undefined; h = this.want(s0, on, prio); return h.done; }), stop: () => { off = true; h.stop(); } }; }
    return this.hold(j ?? this.begin(s, x, prio, old, left), on);
  }
  private begin(s: Subject, x: Its, prio: number, old?: Job, left?: Job): Job {
    const stop = new AbortController(), job: Job = { subs: old?.subs ?? new Set(), stop, prio: Math.min(prio, old?.prio ?? prio), done: Promise.resolve(), of: s, its: x, pics: new Map() };
    for (const j of [old, left]) if (j && this.jobs.get(j.its.key) === j) this.jobs.delete(j.its.key); this.jobs.set(x.key, job); if (old) { old.next = job; old.stop.abort(); }
    // (A picture that came for an entry the work has no more is told to nobody; nor one of a work of which it was learnt meanwhile that it is for adults.)
    const tell = (g: Got): void => { const y = this.d.its(s); if (!isIts(g.of, y) || this.closed(s, y, this.known(y))) return; g.sig = x.sig; job.last = g; for (const f of [...job.subs]) f(g); }, find = (air?: Job['pics']): Promise<void> => this.find(s, x, tell, stop.signal, job.prio, job, air); let took = false;
    // (What was on its way when the row went is waited for a moment only: then everybody else who may have one is asked beside it.)
    const back = async (l: Job): Promise<void> => { await Promise.race([l.done, wait(this.d.ahead ?? 400, stop.signal)]); if ((took = !!l.join?.())) return find(l.pics); await l.done; return find(); };
    job.done = (left ? back(left) : find()).catch((e) => { if (!aborted(e)) this.none(x.key); }).finally(() => { if (this.jobs.get(x.key) === job) this.jobs.delete(x.key); if (took) left!.stop.abort(); else if (left?.join && !this.jobs.has(left.its.key)) this.jobs.set(left.its.key, left); }); return job;
  }
  /** (What it has found already is told at once.) */
  private hold(mine: Job, on: (g: Got) => void): { stop: () => void; done: Promise<void> } {
    const g = mine.last; if (g) queueMicrotask(() => { if (mine.subs.has(on) && isIts(g.of, this.d.its(mine.of))) on(g); }); mine.subs.add(on);
    const last = (): Job => { let x = mine; while (x.next) x = x.next; return x; }, done = async (): Promise<void> => { for (let x: Job | undefined = mine; x; x = x.next) await x.done; };
    return { done: done(), stop: () => { const x = last(); if (!x.subs.delete(on) || x.subs.size || x.leave?.()) return; x.stop.abort(); if (this.jobs.get(x.its.key) === x) this.jobs.delete(x.its.key); } };
  }
  /** The picture its small copy was made of, as large as whoever gave it has it: for its own page. Null: the copy is as good,
   *  it cannot be had now, or it may not be. `here`: kept for a while, with all the other pictures. */
  async full(s0: Subject, signal: AbortSignal, here?: { get(url: string): Promise<Blob | undefined>; put(url: string, b: Blob): Promise<unknown> }): Promise<Got | null> {
    // (It has only just come, and is not written down yet: once it is, what is known of it decides here too.)
    const d = this.d, { s, x } = this.now(s0), look = () => { const at = this.now(s0); return this.here(at.s, at.x); }, on = x.keys.map((k) => this.jobs.get(k)).find(Boolean); let at = await look(); if ((!at?.note.u || !at.had) && on && !signal.aborted) { await on.done; at = await look(); }
    const note = at?.note; if (!at?.had || !note?.u || signal.aborted || !d.may(s.work)) return null; if ((note.w ?? 0) <= copyWide(note) * 1.1) return null; const whole = (blob: Blob): Got => ({ blob, by: note.by ?? 'kept', of: at!.lent ? gave(note) : at!.had!.of });
    const had = await here?.get(note.u); if (had || signal.aborted) return had ? whole(had) : null; const came = this.came.get(note.u); if (came) { await here?.put(note.u, came); return whole(came); } const p = placeOf(note.u); if (!p || !d.online()) return null;
    // (The page draws its box again when more is known of the work, veiled or not: both have the one picture, and it is given up only a moment after nobody waits for it.)
    const u = note.u; let w = this.whole.get(u); if (!w) {
      const off = new AbortController(), r: Run = { s, x, signal: off.signal, end: off.signal, air: [], prio: 1, note: { ...note }, cut: false, later: 0, sure: true }, bring = async (): Promise<Blob | null> => { const f = await this.at(r, { by: note.by ?? p.by, url: u, ...(note.s ? { s: note.s } : {}) }, p); if (f) await here?.put(u, f.blob); return f?.blob ?? null; };
      w = { n: 0, off, done: bring() }; this.whole.set(u, w);
    }
    const mine = w, over = (): void => { if (this.whole.get(u) === mine) this.whole.delete(u); }; mine.n++; signal.addEventListener('abort', () => { mine.n--; setTimeout(() => { if (!mine.n) { over(); mine.off.abort(); } }, LET_WHOLE); }, { once: true }); try { const b = await mine.done; return signal.aborted || !b ? null : whole(b); } finally { over(); }
  }
  /** Nobody had one when it was last looked for: only its letter is shown. */
  missing = (key: string): boolean => this.lost.has(key);
  /** … and when it is worth asking again: soon, where somebody was only busy. (A screen that is still there does so by itself then.) */
  when = (key: string): number | undefined => this.soon.get(key) ?? this.lost.get(key);
  private none(key: string, next = this.d.now() + HOUR): void { this.lost.set(key, next); }
  /** To be looked for again now, whatever was written down. */
  async again(key: string): Promise<void> { this.lost.delete(key); this.soon.delete(key); this.forced.add(key); await this.d.forget?.(key); await this.d.store.edit(key, (n) => ({ ...n, f: undefined, next: undefined, asked: undefined, no: undefined })); }

  /** By hand («Refresh», «Renew all works»): the picture the work's card names now, when the copy here was made of another
   *  one. The copy stays until the new one is there, and when that is not to be had. */
  async renew(s0: Subject, signal: AbortSignal, prio = 2): Promise<boolean> {
    const d = this.d, { s, x } = this.now(s0), at = await this.here(s, x), url = s.work.cover, p = placeOf(url), was = placeOf(at?.note.u); if (!at?.had || !url || !p || was?.url === p.url || !d.online() || !d.may(s.work)) return false; const { note } = at, c: Named = { by: p.by, url };
    const r: Run = { s, x, signal, end: signal, air: [], prio, note: { ...note, no: undefined }, cut: false, later: 0, sure: rated(s.work) }, got = await this.at(r, c, p), f = await this.marked(r, got && { ...got, of: ofNow(url, x, undefined, s.on) }, c, s.work.sourceRefs); if (!f || signal.aborted) return false;
    // (Of somebody else than the one here is from: only one that is about as good.)
    if (note.w && note.h && !(was && site(was.host) === site(p.host)) && worth(f.look) + 100 < worth({ w: note.w, h: note.h })) return false; return this.settle(r, f);
  }
  /** Whoever has this address is asked for the picture, and nobody else. */
  private at(r: Run, c: Named, p: Place, refs?: readonly SourceRef[]): Promise<Found | null> { return c.by === 'src' || p.by === 'at' || p.by === 'src' ? this.atHand(r, { ...p, ...(c.s ? { source: c.s } : {}) }, refs) : this.open(r, p); }
  /** The copy is much narrower than a card of the library is now (he set fewer beside each other), and the picture it was made
   *  of is wider than that. */
  private dull(key: string, n: Note): boolean { const c = copyWide(n) * 1.15; return !!n.u && c > 0 && lowWide() > c && (n.w ?? 0) > c && !this.tried.has(key) && this.d.online(); }
  /** … then it is made anew out of that picture; tried once as long as the app is open. */
  private async sharper(s: Subject, x: Its, n: Note, signal: AbortSignal, prio: number): Promise<Blob | null> {
    const p = placeOf(n.u); if (!p) return null; const r: Run = { s, x, signal, end: signal, air: [], prio, note: { ...n }, cut: false, later: 0, sure: true }, f = await this.at(r, { by: n.by ?? p.by, url: p.url, ...(n.s ? { s: n.s } : {}) }, p); if (signal.aborted) throw gone(); this.tried.add(x.key); if (!f?.wide || f.wide <= copyWide(n) || !isIts(n, this.d.its(s))) return null;
    n.c = f.wide; n.w = f.look.w; n.h = f.look.h; await this.d.store.put(x.key, n, f.small, !s.lib).catch(() => undefined); return f.small;
  }
  /** What is here of it already, as it may be seen now; nobody is asked. */
  async kept(s0: Subject): Promise<Got | null> { const { s, x } = this.now(s0); return (await this.here(s, x))?.had ?? null; }
  /** Whether it is known that it may not be seen now: then the cover he chose himself is not drawn either, and what is drawn goes. */
  async barred(s0: Subject): Promise<boolean> { const { s, x } = this.now(s0); return this.shut(s, x, await this.read([], x.keys)); }
  private shut(s: Subject, x: Its, l: readonly Here[]): boolean { const no = this.closed(s, x, Math.max(markOf(l), this.known(x))); if (no) { this.none(x.key); this.d.barred?.(x.key); } return no; }
  private closed(s: Subject, x: Its, mark: number): boolean { return mark === 2 || (mark > 0 && !this.d.may({ ...s.work, adult: true })) || (!!x.card && !this.d.may(x.card)); }
  /** Learnt since the app was opened: that is known before it is written down. */
  private said = new Map<string, number>(); private known(x: Its): number { return this.said.size ? Math.max(0, ...x.keys.map((k) => this.said.get(k) ?? 0)) : 0; }
  /** What was kept counts only as long as it is this work's: its own copy, else one under another of its keys (a list had it before
   *  the work came into the library, or it had that key then): that is its own from now on. But when its own is written down and
   *  only its picture is not here — a backup brings none —, such a one is `lent` till that is fetched. `mine`: its own copy is there. */
  private async here(s: Subject, x: Its): Promise<{ note: Note; had?: Got; lent?: boolean; mine?: boolean } | null> {
    const d = this.d, l = await this.read([x.key], x.keys.slice(1)), [own] = l; if (this.shut(s, x, l)) return null;
    // (One of which nobody wrote down who gave it is the work's whose key it lies under; and shown for this card, or taken over, it is of the entries this one has now, no others. Outside the library it stays unknown.)
    const is = (c: Here): boolean => isIts(c.note, x), by = (c: Here): Note => { const n = plain(c.note); return n.o || n.on || !x.card ? n : { ...n, ...ofNow(n.u, x, undefined, c === own ? x.keys : [c.key]) }; }, told = (n?: Note): Note | undefined => (n && (n.u || n.f || n.r || n.next) ? n : undefined), mine = !!own.b && is(own); let at: Here | undefined = mine ? own : undefined, note = is(own) ? told(own.note) : undefined, lent = false;
    if (!at && x.keys.length > 1) {
      const all = (await this.read(x.keys.slice(1))).filter(is), had = all.filter((c) => c.b), u = note?.u; at = had.find((c) => u && c.note?.u === u) ?? had[0]; lent = !!at && !!s.lib && !!u && at.note?.u !== u; note = (at && !lent ? at.note : note) ?? told(all.find((c) => told(c.note))?.note);
      if (at && s.lib && !lent) void d.store.put(x.key, by(at), at.b!).catch(() => undefined);
    } else if (mine && s.lib && (own.loose || !(own.note?.o || own.note?.on))) void (own.loose ? d.store.put(x.key, by(own), own.b!) : d.store.edit(x.key, (n) => ({ ...n, ...ofNow(n.u, x) }))).catch(() => undefined);
    // (One that is no more this work's goes where it belongs: there it is its own, without being asked for.)
    const o = own.b && !mine ? own.note?.o : undefined; if (o) void d.store.read([o]).then(([c]) => (c.b ? undefined : d.store.put(o, plain(own.note), own.b!, true))).catch(() => undefined);
    note = plain(note); if (!at?.b) return { note }; const of = by(at), mx = !!of.mx && !(await this.kinds(s.work.sourceRefs.map((r) => r.sourceId))).includes('safe'); this.lost.delete(x.key);
    return { note, mine, lent, had: { blob: at.b, by: of.by ?? 'kept', of: gave(of), sig: x.sig, old: true, ...(mx ? { mixed: true } : {}), ...(markOf(l) ? { adult: true } : {}), ...(lent || (s.lib && this.dull(x.key, note)) ? { dull: true } : {}) } };
  }
  private async find(s: Subject, x: Its, tell: (g: Got) => void, stop: AbortSignal, prio: number, job: Job, air?: Job['pics']): Promise<void> {
    const d = this.d, was = await this.here(s, x); if (!was || stop.aborted) return; /* (One that is only lent stands there till its own is here, and counts for nothing else.) */ if (was.lent) tell(was.had!); const { note } = was, had = was.lent ? undefined : was.had, forced = this.forced.delete(s.key), free = d.may({ ...s.work, adult: true });
    const more = gained(note.sig, s.work), due = (note.next ?? 0) <= d.now(), waits = !forced && !more && !due, /* (Too small for a card, or no cover's shape: a banner, a site's own picture.) */ poor = (note.w ?? GOOD) < GOOD || (!!note.w && !!note.h && !upright(note.w, note.h));
    // (A copy that is here is the cover. Another one is looked for when he asks, and, now and then or when a catalogue knows the work since, when this one is poor or has to be veiled because nobody vouches for it.)
    if (had) { tell(had); if (had.dull && !forced) { if (prio < 2) await wait(d.still ?? 150, stop); const b = await this.sharper(s, x, note, stop, prio); if (b) tell({ blob: b, by: had.by, of: had.of, ...(had.mixed ? { mixed: true } : {}) }); } if (!forced && !(((had.mixed && !free) || poor) && (note.by === 'at' || had.mixed) && (due || more === 2))) return; } /* (It was there, and only its copy was let go: `next` is then when a better one is looked for, not this one.) */ else if (waits && (note.f || note.r || !note.by)) { this.none(s.key, note.next); if (note.r) this.soon.set(s.key, note.next!); return; }
    // (Everybody was asked and nobody had it, and only another place that has the work is new: that one is asked.)
    const narrow = !had && !forced && !due && more === 1 && !!note.f && !note.r, fresh = narrow ? freshRefs(note.sig, s.work) : [], heard = new Set<SourceRef>(), then = toldOf(note.sig ?? ''), other = narrow && !!lasting(s.work.cover) && lasting(s.work.cover) !== then[4];
    if (narrow && (this.soon.get(s.key) ?? 0) > d.now()) { this.none(s.key); return; }
    const asks = new AbortController(), signal = asks.signal; stop.addEventListener('abort', () => asks.abort(), { once: true });
    this.soon.delete(s.key); if (!d.may(s.work)) return; if (prio < 2) await wait(d.still ?? 150, signal); if (!d.online()) return;
    const r: Run = { s, x, signal, end: stop, air: [], prio, note, cut: false, later: 0, sure: rated(s.work) }, going = new Set<Promise<void>>(), side = new AbortController(), /* (What stands on the screen comes first here; at a catalogue it is asked for like any screen's, and waits when that one asks for a pause.) */ ask = Math.max(1, prio), off = (): void => side.abort(); signal.addEventListener('abort', off, { once: true }); const tried = new Set<string>();
    let best: Found | null = null, over = false, end!: () => void; const enough = new Promise<void>((res) => { end = res; }); const good = (): boolean => !!best && upright(best.look.w, best.look.h) && best.look.w >= GOOD && (!best.mixed || free);
    /** The best of all found so far, whoever has it. (A bare address of old is the last among equals.) */
    const take = (f: Found | null): void => { if (!f || over || (best && worth(f.look) <= worth(best.look) && !(best.by === 'at' && f.by !== 'at' && worth(f.look) >= worth(best.look) * 0.9))) return; best = f; if (!had) { this.lost.delete(s.key); tell(got(f)); } if (good()) end(); };
    /** (Only a site that has works for adults too had it, and now a catalogue has rated it, or a site without such works has it as well.) */
    const vouch = (): void => { if (r.sure) return; r.sure = true; if (!best?.mixed || over) return; best = { ...best, mixed: undefined }; if (!had) tell(got(best)); if (good()) end(); };
    const look = async (c: Named, refs?: readonly SourceRef[]): Promise<void> => { if (c.s && !r.sure && (await this.kinds([c.s]))[0] === 'safe') vouch(); const p = over || good() ? null : placeOf(c.url), of = ofNow(c.url, x, c.at, c.on); if (!p || !isIts(of, x) || (p.host && (tried.has(p.url) || !tried.add(p.url)))) return;
      const ask = (): Promise<Found | null> => this.at(r, c, p, refs), on = air?.get(p.url); if (on) r.air.push(p.host);
      const pic = on ? on.catch((e) => { if (signal.aborted) throw e; return over || good() ? null : ask(); }).finally(() => r.air.splice(r.air.indexOf(p.host), 1)) : ask(); job.pics.set(p.url, pic); const f = await pic; take(await this.marked(r, f && { ...f, of }, c, refs ?? s.work.sourceRefs)); };
    const one = (c: Named, refs?: readonly SourceRef[]): Promise<void> => { const p = look(c, refs); going.add(p); const off = (): void => { going.delete(p); }; p.then(off, off); return p; };
    let stay: ReturnType<typeof setTimeout> | undefined, mine: string[] = [], given = false; const unlet = (): void => { clearTimeout(stay); for (const h of mine) this.let.splice(this.let.indexOf(h), 1); mine = []; }; job.leave = () => { if (over || !r.air.length || this.let.length + r.air.length > LET || r.air.some((h) => this.let.filter((x) => x === h).length >= LET_PER)) return false; job.left = true; mine = [...r.air]; this.let.push(...mine); stay = setTimeout(() => job.stop.abort(), LET_MS); job.join = () => { if (over || given) return false; unlet(); return (given = true); }; asks.abort(); return true; };
    /** What is learnt of who it is for is written down where it was said (known the next time too, when they may not be shown); and when it may not be shown here, nothing
     *  of it stays: it goes from this work, from every card that has the entry of which it was said, and from the rows that are one of its entries. (Not from a card that only has one of them too.) */
    const learnt = async (w: CoverWork, at?: string): Promise<void> => {
      const a = ageOf(w), /* (What the work said itself is not learnt here: which of its entries it has that from, it does not tell.) */ by = a && (at || a > (ageOf(s.work) ?? 0)) ? whoSays(w, x, at) : [], no = !r.no && !d.may(w); for (const k of by) this.said.set(k, Math.max(a!, this.said.get(k) ?? 0)); const on = (k: string): readonly string[] => d.cards?.(k) ?? [], away = (): void => { for (const k of new Set([d.its(s).key, ...by.flatMap(on), ...x.keys.filter((k) => !on(k).length)])) d.barred?.(k); }; if (no) { over = r.no = true; best = null; end(); this.none(x.key); away(); }
      for (const k of by) await d.store.edit(k, (n) => ({ ...n, a: n.a === 2 ? 2 : a })); if (no) { for (const k of x.keys) if (k === x.key || !on(k).includes(k)) await d.store.put(k, { at: d.now(), on: x.keys, sig: sigOf(s.work), ...(a ? {} : { next: d.now() + 7 * DAY }) }, null); away(); }
    };
    const opening: Promise<unknown>[] = [], found = (c: Named, known?: CoverWork, said?: string): void => { if (known) { opening.push(learnt(known, said)); if (r.no) return; if (rated(known)) vouch(); } opening.push(one(c).catch(() => undefined)); }, drain = async (): Promise<void> => { for (let i = 0; i < opening.length; i++) await opening[i]; };
    const later = (e: unknown): null => { if (signal.aborted) throw gone(); if (!aborted(e)) r.later ||= HOUR; return null; };
    try {
      // (Which one it was is known, and only its copy is not here — a backup brings the address, never the picture —: that one, and nobody else is asked. A list brings its own.)
      if ((s.lib || !s.work.cover) && !had && !forced && note.u && note.by) { await one({ by: note.by, url: note.u, ...(note.s ? { s: note.s } : {}), at: note.o, on: note.on }, s.work.sourceRefs); const b = best as Found | null; if (given) throw gone(); if (b && !r.no) { over = true; await this.settle(r, b); return; } }
      const before = s.lib ? (await d.recall(s.key)).filter((c) => isIts({ o: c.at, on: c.on, u: c.url }, x)) : [], hand = s.work.cover, /* (Who gave it is known, when it is the one kept here.) */ of = hand && lasting(hand) === note.u ? { at: note.o, on: note.on } : { on: s.on }; const handy = async (): Promise<void> => { for (const c of [...before, ...(hand ? [{ by: 'at', url: hand, ...of } as Named] : [])]) { await one(c, s.work.sourceRefs); if (good()) return; } };
      const learn = async (): Promise<void> => { const k = await d.know(s.work, { signal, get prio() { return over || good() ? 2 : ask; }, found }).catch(later); if (!k) return; if (k.later) r.later ||= k.later; else d.hosts.hear(d.now()); await learnt(k.work); if (r.no) return; if (rated(k.work)) vouch(); k.covers.forEach((c) => found(c)); };
      const wide = async (): Promise<void> => { if (good() || over) return; const [, all] = await Promise.all([this.others(r, s.work, found), d.hunt(s.work, { signal: side.signal, prio: ask, found }).catch(later)]); if (all === false) r.later ||= 6 * HOUR; };
      const all = async (): Promise<void> => {
        // (In the background one after the other: a question to a catalogue is good for many works, one to a site is not.)
        if (narrow) { if (other) await handy(); if (!good()) await this.others(r, s.work, found, fresh, heard); await drain(); return; } if (prio > 1) { if (before.length) await handy(); if (!good()) { await learn(); await drain(); } if (!good() && !over) await handy(); if (!good() && !over) { await wide(); await drain(); } return; }
        const first = handy(); if (!s.lib) { await first; if (best) return; }
        // (The extensions only when what is known already, and the catalogues, gave none: each of them may have to be fetched first.)
        const known = Promise.all([first, learn().then(drain)]); await Promise.all([known, Promise.race([known, wait(d.ahead ?? 4000, side.signal).catch(() => undefined)]).then(wide)]); await drain();
      };
      const whole = all(), gave = new Promise<void>((res) => { signal.addEventListener('abort', () => res(), { once: true }); }); whole.catch(() => undefined); await Promise.race([enough, whole, gave]);
      // (Its row has gone: what was on its way is kept for when it is back, if it is what would have been taken then.)
      if (signal.aborted) { if (!stop.aborted) await Promise.race([Promise.allSettled([...going]), new Promise((res) => { stop.addEventListener('abort', res, { once: true }); })]); if (stop.aborted || given || r.no || !best || (s.lib && !good())) throw gone(); }
    } finally { signal.removeEventListener('abort', off); side.abort(); unlet(); job.leave = job.join = undefined; }
    if (over) return; const win = best as Found | null; over = true; if (win) { await this.settle(r, win, had ? tell : undefined); return; }
    // (Nothing answers at all: that says nothing of the cover, and is tried again in a moment.)
    if (!d.online() || (r.cut && !d.hosts.proven(d.now()))) { if (!had) { this.none(s.key); if (d.online()) this.soon.set(s.key, d.now() + BUSY); } return; }
    // (Only what was really asked is written down as known: a place that cannot be asked now is asked when it can.)
    if (narrow) {
      this.none(s.key, note.next); if (r.later) this.soon.set(s.key, d.now() + Math.min(HOUR, r.later)); const sig = sigOf({ ...s.work, sourceRefs: s.work.sourceRefs.filter((x) => heard.has(x) || !fresh.includes(x)), cover: r.later ? then[4] || undefined : s.work.cover });
      if (sig !== note.sig) await this.write(s, x, { ...note, sig }, was.mine); return;
    }
    // (Nothing: left alone for a growing while; with a kept one that is only so-so, for a month.)
    // (Somebody was busy: soon again, and each time a little later.)
    const f = had ? note.f : (note.f ?? 0) + (r.later ? 0 : 1), n = r.later ? (note.r ?? 0) + 1 : 0, next = d.now() + (r.later ? Math.min(DAY, r.later * 3 ** (n - 1)) : had ? 30 * DAY : pause(f ?? 1));
    if (!had) this.none(s.key, next); if (r.later && !had) this.soon.set(s.key, next); await this.write(s, x, { ...note, ...(f ? { f } : {}), r: n || undefined, at: d.now(), sig: sigOf(s.work), next }, was.mine);
  }
  /** How the looking went, as long as the work has all that was asked. (`mine`: its copy stays. One that lies there and is another's
   *  goes: what is written there from now on is of this work.) */
  private async write(s: Subject, x: Its, note: Note, mine?: boolean): Promise<void> {
    const now = this.d.its(s); if (!x.keys.every(now.has)) return; const n: Note = note.u ? note : { ...note, o: undefined, on: x.keys }; await (mine ? this.d.store.edit(x.key, () => n) : this.d.store.put(x.key, n, null)).catch(() => undefined);
  }

  /** One picture looked at; null when it is none, or a sheet that only says so. */
  private async seen(r: Run, blob: Blob, by: By, url?: string, s?: string): Promise<Found | null> {
    const l = await this.d.look(blob).catch(() => null); if (!l || l.look.fault) return null;
    // (The very same picture for a third work is no cover of any of them.)
    // (One work may stand on several sites' pages, each time under another key: it is told by its names and numbers.)
    const id = l.sum ?? sumOf(new Uint8Array(await blob.arrayBuffer())), names = whoIs(r.s.work); if (BAD.has(id)) return null; const of = this.same.get(id) ?? this.same.set(id, []).get(id)!, mine = of.filter((x) => x.keys.has(r.s.key) || [...names].some((n) => x.names.has(n)));
    if (names.size || mine.length) { const one = { names: new Set([...names, ...mine.flatMap((x) => [...x.names])]), keys: new Set([r.s.key, ...mine.flatMap((x) => [...x.keys])]) }; of.splice(0, of.length, ...of.filter((x) => !mine.includes(x)), one); if (this.same.size > 3000) this.same.delete(this.same.keys().next().value!); }
    if (of.length > 2) { BAD.add(id); this.same.delete(id); for (const k of of.flatMap((x) => [...x.keys])) if (k !== r.s.key) { await this.d.store.put(k, { at: this.d.now() }, null); this.d.barred?.(k); } return null; }
    return { blob, small: l.small, ...(l.wide ? { wide: l.wide } : {}), look: l.look, by, of: {}, ...(url ? { url } : {}), ...(s ? { s } : {}) };
  }
  /** A picture, in its turn at its host. */
  private bring(r: Run, host: string, get: (signal: AbortSignal) => Promise<Blob>): Promise<Blob> { return this.gate.run(host, r.prio, r.signal, async () => { r.air.push(host); try { return await get(r.end); } finally { r.air.splice(r.air.indexOf(host), 1); } }); }
  /** At an open address. */
  private async open(r: Run, p: Place): Promise<Found | null> {
    const d = this.d; if (p.by === 'at' && r.note.no === p.url) return null;
    for (const url of p.plain ? [p.url, p.plain] : [p.url]) {
      if (d.hosts.skip(p.host, d.now())) return null;
      try { const b = await this.bring(r, p.host, (signal) => d.load(url, { signal, prio: Math.max(1, r.prio), self: p.by !== 'at' })); d.hosts.ok(p.host, d.now()); const f = await this.seen(r, b, p.by, p.url); if (!f && p.by === 'at') r.note.no = p.url; return f; }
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
  private async through(r: Run, src: EngineSource, signed: string, url?: string, other = false, anew?: () => Promise<string | null>): Promise<Found | null> {
    const d = this.d; try { let b: Blob; try { b = await this.bring(r, `src:${src.id}`, (signal) => d.local(signed, signal)); } catch (e) {
      // (Signed by an engine that has ended since: the one of now signs it, and it is nobody's fault.)
      const again = (e as { kind?: EngineErrorKind }).kind === 'no-engine' && !r.signal.aborted ? await anew?.() : null; if (!again || again === signed) throw e; b = await this.bring(r, `src:${src.id}`, (signal) => d.local(again, signal)); } d.hosts.hear(d.now()); return await this.seen(r, b, 'src', url, src.id); } catch (e) { return this.fell(r, src, e, other); }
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
      if (s) { const sign = async (): Promise<string | null> => (e.cover && p.host ? e.cover(s.id, p.url, r.signal).catch((x) => { if (r.signal.aborted) throw gone(); void x; return null; }) : null), signed = p.signed ?? (await sign()); if (signed) { const f = await this.through(r, s, signed, p.host ? p.url : undefined, other, p.signed ? sign : undefined); if (f || !other) return f; } }
    }
    return p.host ? this.open(r, { ...p, by: 'at' }) : null;
  }
  /** What its own extensions say of it now — the address may have changed —: three at most, once a week for a work; one that
   *  is new since then at once. `only`: just these; `heard`: those that answered. */
  private async others(r: Run, w: CoverWork, found: (c: Named, known?: CoverWork, said?: string) => void, only?: readonly SourceRef[], heard?: Set<SourceRef>): Promise<void> {
    const d = this.d, e = d.engine(), refs = only ?? (r.note.asked && d.now() - r.note.asked < 7 * DAY ? freshRefs(r.note.sig, w) : w.sourceRefs); if (!e || !refs.length) return; const own: [EngineSource, SourceRef][] = [];
    const W = await import('./whom'); for (const x of refs) { const s = await d.source(x.sourceId); if (s && (r.prio < 2 || W.mayTake(s))) own.push([s, x]); } /* (Those on the device first: the others have to be fetched.) */ own.sort(([a], [b]) => Number(W.here(b)) - Number(W.here(a))).splice(3); if (r.prio > 1) for (const [s] of own) W.taken(s); if (own.length && !only) r.note.asked = d.now();
    await Promise.all(own.map(async ([s, ref]) => { const { url } = ref; try { const ask = (): Promise<EngineManga> => e.details(s.id, url, r.signal, ref.title ? { title: ref.title } : undefined), m = await (d.turn ? d.turn(s, r, ask) : ask()); d.hosts.hear(d.now()); d.went(s, 'ok'); heard?.add(ref); const adult = adultGenres(m.genres); if (m.cover || adult) found({ by: 'src', url: m.cover ?? '', s: s.id, at: srcKey(ref) }, adult ? { ...w, adult: true } : undefined, srcKey(ref)); } catch (x) { this.fell(r, s, x); const k = (x as { kind?: EngineErrorKind }).kind; if (!k || k === 'gone' || k === 'source-error') heard?.add(ref); } }));
  }
  /** Written down with its copy, under the key it was asked for: whatever card has that by now finds it there. (`tell`: a better one
   *  than the kept copy; without that each was told as it came.) Not written: the work has lost the entry that gave it. */
  private async settle(r: Run, f: Found, tell?: (g: Got) => void): Promise<boolean> {
    const d = this.d, { s, note } = r, { key } = r.x, x = d.its(s); if (r.no || !isIts(f.of, x)) return false; this.lost.delete(key); tell?.(got(f));
    const n: Note = { ...f.of, ...(f.url ? { u: f.url } : {}), by: f.by, ...(f.s ? { s: f.s } : {}), ...(f.mixed ? { mx: 1 as const } : {}), w: f.look.w, h: f.look.h, ...(f.wide ? { c: f.wide } : {}), at: d.now(), sig: sigOf(s.work), ...(note.asked ? { asked: note.asked } : {}), ...(f.by === 'at' || f.mixed ? { next: d.now() + (r.later || 30 * DAY) } : {}) };
    // (No room for the picture: at least who has it.)
    await d.store.put(key, n, f.small, !x.card && !s.lib).catch(() => d.store.put(key, n, null)).catch(() => undefined); if (r.no) { await d.store.put(key, { at: d.now(), on: r.x.keys }, null).catch(() => undefined); return false; }
    if (f.url && f.blob !== f.small) { this.came.delete(f.url); this.came.set(f.url, f.blob); if (this.came.size > 3) this.came.delete(this.came.keys().next().value!); }
    // (One found by the name alone, at an entry the work has not, is no address for its card.)
    if (f.url && (!f.of.o || x.has(f.of.o)) && f.url !== lasting(s.work.cover)) d.told?.({ ...s, key: x.key, lib: s.lib || !!x.card }, f.url, f.by); return true;
  }
}
const BAD = new Set<string>(); const gave = (n: Note): Got['of'] => ({ ...(n.o ? { o: n.o } : {}), ...(n.on ? { on: n.on } : {}), ...(n.u ? { u: n.u } : {}) }), got = (f: Found): Got => ({ blob: f.small, by: f.by, of: { ...f.of, ...(f.url ? { u: f.url } : {}) }, ...(f.mixed ? { mixed: true } : {}) });
/** (Whom the work is for is said of a key, and does not go with a cover.) */
const plain = (n: Note = { at: 0 }): Note => { const { a: _a, x: _x, ...rest } = n; return rest; };

/* ---------- as the app uses it ---------- */
let one: Covers | null = null; let bySource: { at: number; m: Promise<Map<string, EngineSource>> } | null = null;
const HOSTS = 'kt.tmp.manga.coverHosts'; const json = (k: string): unknown => { try { return JSON.parse(localStorage.getItem(k) ?? '{}'); } catch { return {}; } };
/** An answer of the engine that is no picture says why. */
async function fromEngine(url: string, signal: AbortSignal): Promise<Blob> {
  const r = await fetch(url, { signal }); if (r.ok) return r.blob();
  const e = ((await r.json().catch(() => ({}))) as { error?: { kind?: EngineErrorKind; message?: string } }).error; throw Object.assign(new Error(e?.message ?? `HTTP ${r.status}`), { kind: e?.kind ?? 'source-error' });
}
export async function coverDeps(): Promise<CoverDeps> {
  const [C, L, P, H, E, N, B] = await Promise.all([import('./covers'), import('./coverLook'), import('./policy'), import('./sourceHealth'), import('./engine'), import('./prefs'), import('./library')]);
  // (Not coverOf: that puts a work at the front of those asked about, and this looks through the whole library, not the screen.)
  const may = (w: CoverWork): boolean => P.mayShow({ ...w, mine: true }, 'library');
  const every = async (): Promise<Map<string, EngineSource> | undefined> => { const e = E.mangaEngine(); if (!e) return undefined; if (!bySource || Date.now() - bySource.at > 60_000) bySource = { at: Date.now(), m: e.sources().then((l) => new Map(l.map((s) => [s.id, s])), () => new Map()) }; return bySource.m; };
  return {
    now: Date.now, online: () => navigator.onLine !== false, look: L.lowOf, engine: E.mangaEngine, local: fromEngine, may, hosts: new Hosts(json(HOSTS), (x) => { try { localStorage.setItem(HOSTS, JSON.stringify(x)); } catch { /* known until the app closes */ } }),
    its: (s) => itsOf(B.shelf(), { ...s.work, key: s.key }, s.keys), cards: (k) => B.shelf().at.get(k) ?? [],
    store: { read: (keys, notes) => C.copiesOf(keys, notes) as Promise<Here[]>, put: C.keepNote, edit: (k, f) => C.editNote(k, (n) => f(n as Note)) },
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
/** What was learnt of who these works are for (covers.ts `carryMarks`) is said of those too; what was drawn of one before that and may
 *  not be seen now goes. */
export async function carryWho(from: readonly string[], to: readonly string[], open = false): Promise<void> { if (!(await (await import('./covers')).carryMarks(from, to, open))) return; const C = await covers(); for (const key of to) await C.barred({ key, work: bareWork(key) }); }
/** What was found, for a place outside the app's own pages (a notice, a widget): only the copy kept here, and only where
 *  the policy lets it be seen (`coverOf` says «show»). */
export async function coverBlob(s: Subject, place: 'notify' | 'widget'): Promise<Blob | undefined> { const [P, C] = await Promise.all([import('./policy'), covers()]), g = await C.kept(s); return g && P.coverOf({ ...s.work, ...(g.mixed ? { mixed: true } : {}), ...(g.adult ? { adult: true } : {}), mine: true }, place) === 'show' ? g.blob : undefined; }
