// The book of names: the people, circles, groups, magazines, publishers, parodies and characters that the reader's own
// sources name, one entry for each, whatever way each source writes it. It fills itself from the answers that pass
// (nameFeed.ts); nothing here asks anyone. It is this profile's, stays on the device, is learned and written in short
// slices while nothing else is going on, and holds 200,000 names. What is one name is decided in nameAlias.ts from the
// evidence kept here, so that any join can be explained and taken back. What a reader did not ask to see is not there:
// with works for adults switched off, a name (or a spelling, a source, a number of works) known only from them is not said.
import { db } from '../db';
import { getLang } from '../i18n';
import { activeId, pk, registry } from '../library/profiles';
import { setItemWithRecovery } from '../storage/recovery';
import { fold } from '../util/arNorm';
import type { EngineField, EngineManga } from './engine';
import { mangaLibrary, noNotes } from './library';
import { HOUSES_FROM, MAGAZINES } from './magazines';
import { bareKey, exactly, gluedKeys, nobody, scriptOf, soundsAlike, spelled, together, twoPeople, type Spelled, type Tie as Proven } from './nameAlias';
import { listsIn, readCredits, readWork, SORTS, workOf, type NameSort, type WorkSaid } from './nameLearn';
import { adultOn, onPolicyChange } from './policy';
import { mangaPrefs } from './prefs';
import { saysChild } from './tags';

export type { NameSort } from './nameLearn';
export interface BookName {
  /** «al:119917», or its sort and spelling. A key given once goes on finding the name, whatever it is joined with. */ key: string; sort: NameSort; name: string;
  /** Every way it is written, the usual ones first. */ spellings: string[]; ids: { al?: number; md?: string; mu?: string };
  /** How many different works name it, among those seen. */ works: number; sources: string[]; adultOnly: boolean; /** Circle ↔ its artists: their keys (`nameByKey`). */ tied?: string[]; /** In the reader's own library. */ mine?: boolean;
}
export interface CataloguePerson { from: 'al' | 'md' | 'mu'; id: string | number; sort: NameSort; /** Its own name first. */ names: string[] }
export interface Lesson {
  sourceId: string; adult: boolean; works?: EngineManga[]; fields?: EngineField[]; groups?: string[];
  /** A source with both: who its lists name is not said to be fit for all until a work says so. */ mixed?: boolean;
  /** The title whose chapters `groups` or `people` made. */ of?: string; /** From a catalogue: its people, with their ids and other names. */ people?: CataloguePerson[];
  /** Spellings known to be one name (a list that comes with the app). */ same?: { sort: NameSort; names: string[] }[];
}
export type Why = { by: 'spelling' | 'catalogue' | 'together' | 'works' | 'you'; detail?: string };

/* ---------- what is kept ---------- */
// One way of writing by one source. `w`: the works (times two, one more when for adults); `l`: 1 in its list, 2 in a list
// that may be for adults, 4 in the app's own list (MAGAZINES), 8 its first name there; `at`: the minute it was last met on a work.
interface Said { s: number; t: string; w: number[]; l: number; at: number }
const BY = ['you', 'catalogue', 'glued', 'together', 'works', 'apart', 'beside', 'tied'] as const; type By = typeof BY[number];
// (`ev`: sources; for works, threes: the work and the two sources; for a catalogue, 1 for its own name, 0 for another.)
interface Tie { a: Node; b: Node; by: By; ev: number[]; weak?: boolean }
interface Node { id: string; c: number; said: Said[]; ties?: Tie[]; in?: Name; dead?: boolean }
// One name: its nodes, and where it stands on the shelf. `all`, `safe`: 0 no work, 1 one, 2 more; -1 not to be shown.
interface Name { nodes: Node[]; sort: number; line: string; box: Box | null; all: number; safe: number; epoch: number }
interface Box { k: string; list: Set<Name>; order: Name[] | null; n: number[]; epoch: number }
interface Shelf { boxes: Map<string, Box>; keys: string[] | null; worked: Set<Name>; /** By works and by time: with what is for adults, and without. */ byWorks: Name[][]; byTime: Name[][]; lines: { nodes: Node[]; lines: string[]; text: string | null; at: number[] }[] }
interface Source { id: string; name: string; lang?: string; /** What nameFeed remembers of it. */ note?: SourceNote }
export interface SourceNote { /** The version its lists were read of, early and late. */ v?: number; late?: number; /** … and what they held. */ h?: number; /** Not here since (ms). */ gone?: number; /** The repository it came from. */ repo?: string }

// (Most names come from lists: they share one empty list of works.)
const NONE: number[] = []; const CHUNKS = 256, MOST = 400_000, MOST_WORKS = 250, SLICE = 8;
const LIB = 0; const CATS = ['al', 'md', 'mu'] as const; const CAT_NAME = { al: 'AniList', md: 'MangaDex', mu: 'MangaUpdates' }; const FIRST = 4;
const fresh = (): Shelf => ({ boxes: new Map(), keys: null, worked: new Set(), byWorks: [], byTime: [], lines: [] });
let nodes = new Map<string, Node>(), shelves = SORTS.map(fresh), sources: Source[] = [], sourceAt = new Map<string, number>(), rest = new Set<number>(), epoch = 0;
let stale = new Set<Node>(), dirty = new Set<number>(), headDirty = false, mineNodes = new Set<Node>(), profile = '', native: string[] = [];
/** The book could not be read: what is learned now stays in memory, so that nothing on the device is written over. */
let unread = false, shut = false, loading = false;
const seenWorks = new Map<number, { s: number; story?: string; art?: string }[]>();
const sortNo = (s: NameSort): number => SORTS.indexOf(s); const minute = (): number => Math.floor(Date.now() / 60000);
const catOf = (id: string): typeof CATS[number] | undefined => (id.charCodeAt(3) === 58 ? CATS.find((c) => id.startsWith(c, 1)) : undefined);

/* ---------- reading and keeping, a slice at a time ---------- */
type Job = Generator<void, void, void>; const jobs: Job[] = []; let ticking = false, waiting = 0; let idlers: (() => void)[] = [];
const idle = (f: (ms: number) => void): void => { const w = globalThis as { requestIdleCallback?: (f: (d: { timeRemaining(): number; didTimeout: boolean }) => void, o: { timeout: number }) => void }; if (w.requestIdleCallback && !hidden()) w.requestIdleCallback((d) => f(d.didTimeout ? SLICE / 2 : Math.max(2, Math.min(SLICE, d.timeRemaining()))), { timeout: 800 }); else setTimeout(() => f(hidden() ? 40 : SLICE), hidden() ? 0 : 12); };
const hidden = (): boolean => typeof document !== 'undefined' && document.visibilityState === 'hidden';
function tick(ms: number): void {
  ticking = false; const end = performance.now() + ms; try { while (jobs.length && performance.now() < end) if (jobs[0].next().done) jobs.shift(); } catch (e) { jobs.shift(); console.warn('names', e); }
  settle(); if (jobs.length) go(); else if (idlers.length) { const l = idlers; idlers = []; for (const f of l) f(); }
}
function go(): void { if (!ticking && !shut) { ticking = true; idle(tick); } }
const add = (j: Job): void => { jobs.push(j); go(); };
/** (Tests, and whoever must wait:) all that was told is learned. */
export const settled = async (): Promise<void> => { await openBook(); if (jobs.length || ticking) await new Promise<void>((res) => { idlers.push(res); go(); }); };

const heard = new Set<(byHand: boolean) => void>(); let ping: ReturnType<typeof setTimeout> | undefined, handed = false;
/** Told, at most a few times a second, when the book has changed; `byHand`: by the reader's own word. */
export function onBook(f: (byHand: boolean) => void): () => void { heard.add(f); return () => { heard.delete(f); }; }
const tell = (): void => { if (heard.size) ping ??= setTimeout(() => { ping = undefined; const by = handed; handed = false; for (const f of [...heard]) try { f(by); } catch (e) { console.warn('names', e); } }, 300); };

/* ---------- one name out of its spellings ---------- */
const words = new Map<string, Spelled | null>();
function read(text: string): Spelled | null { let s = words.get(text); if (s === undefined) { s = spelled(text); if (words.size > 3000) words.clear(); words.set(text, s); } return s; }
/** «X Scans», «فريق X» and «X» are one group. */
const TEAM = /^(?:فريق|تيم|team)\s+(?=\S{3})|\s+(?:scanlations?|scanlators?|scans?|translations?|team|fansubs?|汉化组|漢化組|汉化|翻訳)\.?$|(?<=\S)(?:汉化组|漢化組)$/giu;
let split = new Map<string, Map<string, string>>();
function idOf(sort: number, text: string, s = read(text)): string | null {
  if (!s) return null; let key = s.key; if (SORTS[sort] === 'group') { const bare = text.replace(TEAM, '').trim(); if (bare && bare !== text) key = read(bare)?.key ?? key; }
  // («Jump+» is not «Jump».)
  if (text.includes('+') && (SORTS[sort] === 'magazine' || SORTS[sort] === 'publisher')) key = read(text.replace(/\+/g, ' plus '))?.key ?? key;
  const id = `${sort}${key}`; return split.size ? split.get(id)?.get(exactly(text)) ?? id : id;
}
const place = (id: string): number => { let h = 0; for (let i = 0; i < id.length; i++) h = (Math.imul(h, 31) + id.charCodeAt(i)) | 0; return (h >>> 0) % CHUNKS; };
const joined = (l: string): string => (/^[\x00-\x7f]*$/.test(l) || !/[\u2e80-\u9fff\uac00-\ud7a3\uf900-\ufaff]/.test(l) ? l : l.replace(/ /g, ''));
function index(n: Node, line: string): void { const L = shelves[n.id.charCodeAt(0) - 48].lines; let b = L[L.length - 1]; if (!b || b.nodes.length >= 512) L.push((b = { nodes: [], lines: [], text: null, at: [] })); b.nodes.push(n); b.lines.push(joined(line)); b.text = null; }
/** The place of a spelling, made when it is new; its line is indexed and the same letters spaced otherwise are looked for. */
function node(id: string, s: Spelled | null, known = false): Node {
  let n = nodes.get(id); if (n) return n; n = { id, c: place(id), said: [] }; nodes.set(id, n); if (s) index(n, s.line); else if (!catOf(id)) index(n, read(textsOf(n)[0])?.line ?? '');
  if (s && !known && !id.includes('~')) for (const k of gluedKeys(s)) { const o = nodes.get(id[0] + k); if (o && o !== n) bind(o, n, 'glued', []); }
  stale.add(n); return n;
}
const tieOf = (a: Node, b: Node, by: By): Tie | undefined => { const [x, y] = (a.ties?.length ?? 0) < (b.ties?.length ?? 0) ? [a, b] : [b, a]; return x.ties?.find((t) => t.by === by && (t.a === y || t.b === y)); };
const JOINS = new Set<By>(['you', 'catalogue', 'glued', 'together', 'works']);
function bind(a: Node, b: Node, by: By, ev: number[], weak = false): Tie | null {
  if (a === b) return null; let t = tieOf(a, b, by), changed = false; if (!t) { t = { a, b, by, ev: [] }; if (weak) t.weak = true; (a.ties ??= []).push(t); (b.ties ??= []).push(t); changed = true; } else if (t.weak && !weak) { delete t.weak; changed = true; }
  if (by === 'works') { let had = t.ev.length > 90; for (let i = 0; i < t.ev.length && !had; i += 3) had = t.ev[i] === ev[0] && t.ev[i + 1] === ev[1] && t.ev[i + 2] === ev[2]; if (!had) { t.ev.push(...ev); changed = true; } }
  else if (by === 'catalogue') { if (ev[0] > (t.ev[0] ?? -1)) { t.ev = ev; changed = true; } }
  else for (const e of ev) if (!t.ev.includes(e) && t.ev.length < (by === 'beside' ? 4 : 60)) { t.ev.push(e); changed = true; }
  if (changed) { dirty.add(t.a.c); if (by !== 'tied') { loose(a); loose(b); } else tell(); } return t;
}
function unbind(t: Tie): void { for (const n of [t.a, t.b]) { n.ties = n.ties!.filter((x) => x !== t); if (!n.ties.length) delete n.ties; } dirty.add(t.a.c); loose(t.a); loose(t.b); }
/** Takes the names that a spelling is tied to off the shelf: they are put together anew. */
function loose(n: Node): void { if (!n.in) { stale.add(n); return; } for (const m of n.in.nodes) { stale.add(m); m.in === n.in && m !== n && (m.in = undefined); } off(n.in); n.in = undefined; }
/** Everything tied to a spelling, by whatever joins (`strong`: only by what is sure). */
function around(n: Node, strong = false): Node[] {
  const all = new Set([n]); for (const m of all) { for (const t of m.ties ?? []) if (JOINS.has(t.by) && !t.weak && !(strong && (t.by === 'works' || t.by === 'together'))) all.add(t.a === m ? t.b : t.a); if (!strong && all.size > 400) return around(n, true); if (all.size > 4000) break; } return [...all];
}
const workCount = (t: Tie): number => { const s = new Set<number>(); for (let i = 0; i < t.ev.length; i += 3) s.add(t.ev[i]); return s.size; };
function assemble(n: Node): void {
  const sort = n.id.charCodeAt(0) - 48; const group = n.ties ? around(n) : [n]; let sets = [group];
  if (group.length > 1) {
    const ties = new Set<Tie>(); const inside = new Set(group); for (const m of group) for (const t of m.ties ?? []) if (JOINS.has(t.by) && inside.has(t.a) && inside.has(t.b)) ties.add(t);
    // One spelling that a catalogue gives to two of its people says neither: it stays by itself, unless it is the own name of just one.
    const unsure = new Set<Tie>(); for (const m of group) if (!catOf(m.id)) for (const c of CATS) { const l = (m.ties ?? []).filter((t) => t.by === 'catalogue' && catOf((t.a === m ? t.b : t.a).id) === c); if (l.length < 2) continue; const own = l.filter((t) => t.ev[0] === 1); for (const t of l) if (own.length !== 1 || t !== own[0]) unsure.add(t); }
    for (const m of group) if (!catOf(m.id)) { const l = (m.ties ?? []).filter((t) => t.by === 'together' && !t.weak).map((t) => ({ t, x: textsOf(t.a === m ? t.b : t.a) })); for (let i = 0; i < l.length && l.length < 40; i++) for (let j = i + 1; j < l.length; j++) if (twoPeople(textsOf(m)[0], l[i].x, l[j].x)) { unsure.add(l[i].t); unsure.add(l[j].t); } }
    const list: Proven<Node>[] = []; for (const t of ties) if (!unsure.has(t)) list.push({ a: t.a, b: t.b, by: t.by as Proven<Node>['by'], n: t.by === 'works' ? workCount(t) : t.by === 'catalogue' ? t.ev[0] + 1 : t.ev.length, ...(t.weak ? { weak: true } : {}) });
    sets = together(group, list, { texts: textsOf, key: (m) => m.id.slice(1), id: (m) => (catOf(m.id) ? m.id.slice(1) : undefined), beside: (a, b) => !!tieOf(a, b, 'beside'), apart: (a, b) => !!tieOf(a, b, 'apart') });
  }
  const made: Name[] = []; for (const s of sets) { for (const m of s) if (m.in) { const old = m.in; off(old); for (const x of old.nodes) if (x.in === old) { x.in = undefined; stale.add(x); } } const c: Name = { nodes: s, sort, line: '', box: null, all: -1, safe: -1, epoch }; made.push(c); for (const m of s) m.in = c; }
  for (const c of made) look(c);
}
const textsOf = (n: Node): string[] => (n.said.length ? [...new Set(n.said.map((s) => s.t))] : [n.id.slice(1).replace(/^=|[#~].*$/g, '')]);
/** Puts every name that changed back in its place. */
function settle(): void { if (!stale.size || loading) return; for (const n of stale) if (!n.dead) { if (!n.in) assemble(n); else look(n.in); } stale = new Set(); tell(); }

/* ---------- what is shown of a name ---------- */
const safeSaid = (s: Said): boolean => !!(s.l & 1) || s.w.some((x) => !(x & 1));
const shows = (s: Said, adult: boolean): boolean => !rest.has(s.s) && (adult || safeSaid(s));
/** Second names of a catalogue's person that turned out to be somebody else's, or anybody's. */
function others(n: Node, c: Name): Set<string> | null { let l: Set<string> | null = null; for (const t of n.ties ?? []) if (t.by === 'catalogue' && t.ev[0] === 0) { const o = t.a === n ? t.b : t.a; if (o.in !== c) (l ??= new Set()).add(o.id); } return l; }
const CAPS = /\p{Lu}{3}/u;
function ranked(c: Name, adult: boolean): { t: string; n: number; s: Said[] }[] {
  const by = new Map<string, { t: string; n: number; s: Said[] }>(); for (const n of c.nodes) { const no = c.nodes.length > 1 && catOf(n.id) ? others(n, c) : null; for (const s of n.said) if (shows(s, adult) && !no?.has(idOf(c.sort, s.t) ?? '')) { const x = by.get(s.t); if (x) x.s.push(s); else by.set(s.t, { t: s.t, n: 0, s: [s] }); } }
  for (const x of by.values()) { let w = 0, k = 0; for (const s of x.s) { w += s.w.length; k += s.s >= FIRST ? 4 : 2; if (s.w.some((v) => !(v & 1))) k += 2; if (s.l & 8) k += 60; } const script = scriptOf(x.t); x.n = k + Math.min(40, w) + (native.includes(script) ? 2000 : script === 'latin' ? 1000 : 0) - (CAPS.test(x.t) ? 5 : 0); }
  return [...by.values()].sort((a, b) => b.n - a.n || (a.t < b.t ? -1 : 1));
}
const count = (c: Name, adult: boolean): number => { let first: Said | null = null, set: Set<number> | null = null; for (const n of c.nodes) for (const s of n.said) if (s.w.length && !rest.has(s.s)) { if (!first && !set) { first = s; continue; } set ??= new Set(first!.w); for (const w of s.w) set.add(w); } if (!set) return first ? (adult ? first.w.length : first.w.filter((w) => !(w & 1)).length) : 0; const seen = new Set<number>(); for (const w of set) if (adult || !(w & 1)) seen.add(w >> 1); return seen.size; };
const klass = (n: number): number => (n > 1 ? 2 : n);
function look(c: Name): void {
  c.epoch = epoch; let any = false, safe = false; for (const n of c.nodes) for (const s of n.said) if (!rest.has(s.s)) { any = true; if (!safe && safeSaid(s)) safe = true; } if (!any) { off(c); return; }
  const only = c.nodes.length === 1 && c.nodes[0].said.length === 1 ? c.nodes[0].said[0] : null, name = only ? only.t : ranked(c, !safe)[0].t; const line = `${joined(read(name)?.line ?? fold(name))}\u0001${name}`;
  const all = klass(count(c, true)), ok = safe ? klass(count(c, false)) : -1; const S = shelves[c.sort], k = line.slice(0, 2); S.byWorks = []; S.byTime = [];
  if (c.box && (c.box.k !== k || c.line !== line)) off(c); let b = c.box; if (b) { b.n[c.all]--; if (c.safe >= 0) b.n[3 + c.safe]--; } else { b = S.boxes.get(k) ?? null; if (!b) { S.boxes.set(k, (b = { k, list: new Set(), order: null, n: [0, 0, 0, 0, 0, 0], epoch })); S.keys = null; } b.list.add(c); b.order = null; c.box = b; c.line = line; }
  c.all = all; c.safe = ok; b.n[all]++; if (ok >= 0) b.n[3 + ok]++; if (all > 0) S.worked.add(c); else S.worked.delete(c);
}
function off(c: Name): void { const b = c.box; if (!b) return; const S = shelves[c.sort]; b.n[c.all]--; if (c.safe >= 0) b.n[3 + c.safe]--; b.list.delete(c); b.order = null; c.box = null; S.worked.delete(c); S.byWorks = []; S.byTime = []; if (!b.list.size) { S.boxes.delete(b.k); S.keys = null; } }
const keyOf = (c: Name): string => { for (const k of CATS) { const n = c.nodes.filter((x) => catOf(x.id) === k).sort((a, b) => (a.id < b.id ? -1 : 1))[0]; if (n) return n.id.slice(1); } const m = c.nodes.length === 1 ? c.nodes[0] : c.nodes.find((n) => n.said.some((s) => s.t === c.line.slice(c.line.indexOf('\u0001') + 1))) ?? c.nodes[0]; return `${SORTS[c.sort]}:${m.id.slice(1)}`; };
const same = (a: string, b: string): boolean => exactly(a) === exactly(b);
function entry(c: Name | undefined, adult: boolean): BookName | null {
  if (!c) return null; if (c.epoch !== epoch) look(c); if (!c.box || (!adult && c.safe < 0)) return null; const l = ranked(c, adult); if (!l.length) return null; const spellings: string[] = []; for (const x of l) if (!spellings.some((t) => same(t, x.t))) spellings.push(x.t);
  const ids: BookName['ids'] = {}; for (const k of CATS) { const v = c.nodes.filter((n) => catOf(n.id) === k).map((n) => n.id.slice(4)).sort()[0]; if (v !== undefined) { if (k === 'al') ids.al = Number(v); else ids[k] = v; } }
  const from = new Set<number>(); for (const x of l) for (const s of x.s) if (s.s >= FIRST) from.add(s.s); const kin = new Set<Name>(); for (const n of c.nodes) for (const t of n.ties ?? []) if (t.by === 'tied') { const o = (t.a === n ? t.b : t.a).in; if (o && o !== c && o.box && (adult || o.safe >= 0)) kin.add(o); }
  return { key: keyOf(c), sort: SORTS[c.sort], name: l[0].t, spellings, ids, works: count(c, adult), sources: [...from].map((s) => sources[s].id), adultOnly: c.safe < 0, ...(kin.size ? { tied: [...kin].map(keyOf) } : {}), ...(c.nodes.some((n) => mineNodes.has(n)) ? { mine: true } : {}) };
}
const grown = adultOn;

/* ---------- learning ---------- */
function sourceNo(id: string): number { let n = sourceAt.get(id); if (n === undefined) { n = sources.length; sources.push({ id, name: id }); sourceAt.set(id, n); headDirty = true; } return n; }
// (Shota is a name many a man has: people and characters are called what they are called.)
const CHILD = /lol[iy]|shota|ロリ|ショタ|로리|쇼타|萝莉|蘿莉|лоли|шота|لولي|شوتا/i;
/** One spelling by one source, on a work (`w`: its number, times two, one more for adults) or in a list. */
function say(sort: NameSort, text: string, src: number, w: number, listed = 0): Node | null {
  const no = sortNo(sort), s = read(text), id = idOf(no, text, s); if (!s || !id || (sort !== 'person' && sort !== 'character' && CHILD.test(text) && saysChild(text))) return null; if (nodes.size >= MOST && !nodes.has(id)) return null;
  const n = node(id, s); return put(n, s.text, src, w, listed);
}
function put(n: Node, text: string, src: number, w: number, listed: number): Node {
  let x = n.said.find((y) => y.s === src && y.t === text), changed = false; if (!x) { x = { s: src, t: text, w: NONE, l: 0, at: 0 }; n.said.push(x); changed = true; }
  if (w >= 0) { if (x.w.length < MOST_WORKS && !x.w.includes(w)) { if (x.w === NONE) x.w = [w]; else x.w.push(w); changed = true; } const now = minute(); if (changed || now - x.at > 720) { x.at = now; changed = true; } } if (listed && !(x.l & listed)) { x.l |= listed; changed = true; }
  if (changed) { if (src !== LIB) dirty.add(n.c); stale.add(n); } return n;
}
function prove(w: number, src: number, story: string | undefined, art: string | undefined): void {
  const had = seenWorks.get(w); if (!story && !art) return; const mine = { s: src, story, art };
  // (Only what is said the same way is compared: one maker with one maker, a writer and an artist with both.)
  for (const o of had ?? []) if (o.s !== src && (o.story === o.art) === (story === art) && !!o.story === !!story && !!o.art === !!art) for (const [x, y] of [[o.story, story], ...(story === art ? [] : [[o.art, art]])]) {
    if (!x || !y || x === y) continue; const a = nodes.get(x), b = nodes.get(y); if (a && b && !(o.story === y || o.art === y || story === x || art === x)) bind(a, b, 'works', [w, Math.min(o.s, src), Math.max(o.s, src)]);
  }
  if (had) { const i = had.findIndex((o) => o.s === src); if (i >= 0) had[i] = mine; else if (had.length < 24) had.push(mine); seenWorks.delete(w); seenWorks.set(w, had); } else { seenWorks.set(w, [mine]); if (seenWorks.size > 6000) seenWorks.delete(seenWorks.keys().next().value!); }
}
function* teach(l: Lesson): Job {
  const src = sourceNo(l.sourceId); const known = (x: string): boolean => { const id = idOf(0, x); return !!id && !!nodes.get(id)?.said.some((s) => !rest.has(s.s)); }; const listed = l.adult ? 2 : 1;
  for (const m of l.works ?? []) {
    // (One work that is not written as it should be costs only itself.)
    let r: ReturnType<typeof readWork> = null; try { r = readWork(m, { adult: l.adult, known, ...(l.mixed ? { mixed: true } : {}) }); } catch (e) { console.warn('names', (e as Error).message); } yield; if (!r) continue; const w = r.work * 2 + (r.adult ? 1 : 0);
    for (const x of r.names) say(x.sort, x.name, src, w);
    const at = (sort: NameSort, text: string): Node | undefined => { const id = idOf(sortNo(sort), text); return id ? nodes.get(id) : undefined; }; const link = (sorts: [NameSort, NameSort], a: string, b: string, by: By, weak = false): void => { const x = at(sorts[0], a), y = at(sorts[1], b); if (x && y) bind(x, y, by, [src], weak); };
    for (const [s, a, b] of r.same) link([s, s], a, b, 'together'); for (const [s, a, b] of r.maybe) link([s, s], a, b, 'together', true); for (const [c, p] of r.tied) link(['circle', 'person'], c, p, 'tied');
    for (let i = 0; i < r.people.length; i++) for (let j = i + 1; j < r.people.length; j++) if (scriptOf(r.people[i]) === scriptOf(r.people[j]) || !soundsAlike(r.people[i], r.people[j])) link(['person', 'person'], r.people[i], r.people[j], 'beside');
    if (r.story || r.art) { const s = r.story ? idOf(0, r.story) ?? undefined : undefined, a = r.art ? idOf(0, r.art) ?? undefined : undefined; for (const x of r.telling ? [r.work, ...r.also] : r.also) prove(x, src, s, a); } yield;
  }
  if (l.fields) for (const f of listsIn(l.fields, { grown: l.adult })) {
    const flag = l.mixed && f.sort !== 'group' && f.sort !== 'magazine' && f.sort !== 'publisher' ? 2 : listed; let i = 0;
    for (const raw of f.lines) {
      if (++i % 20 === 0) yield; const name = f.clean(raw); if (!name) continue;
      if (/[|(（[［【]/.test(name)) for (const c of readCredits(name.replace(/,/g, ' '), { grown: l.adult || l.mixed })) { const sort = f.sort === 'person' ? c.sort : f.sort; const a = say(sort, c.name, src, -1, flag); for (const x of c.also ?? []) { const b = say(sort, x, src, -1, flag); if (a && b) bind(a, b, 'together', [src]); } if (c.of && f.sort === 'person') { const o = say('circle', c.of, src, -1, flag); if (a && o) bind(o, a, 'tied', [src]); } }
      else say(f.sort, name, src, -1, flag);
    }
  }
  const of = l.of ? workOf(l.of) * 2 + (l.adult ? 1 : 0) : -1; for (const g of l.groups ?? []) if (!nobody(g)) say('group', g, src, of, of < 0 ? listed : 0); yield;
  for (const p of l.people ?? []) { person(p, of, listed); yield; }
  for (const { sort, names } of l.same ?? []) { const l2 = names.map((x) => { const s = read(x), id = idOf(sortNo(sort), x, s); return s && id ? node(id, s) : null; }).filter((x): x is Node => !!x); for (const x of l2.slice(1)) bind(l2[0], x, 'catalogue', [0]); yield; }
}
/** A catalogue's person: an entry of its own, to which its names lead. («Satomi Yuuki (里見勇気)» is two of them.) */
function person(p: CataloguePerson, w: number, listed: number): void {
  const names = [...new Set(p.names.flatMap((x) => (p.sort === 'person' && /[(（]/.test(x) ? readCredits(x).flatMap((c) => [c.name, ...(c.also ?? [])]) : [x.trim()])))].filter((x) => x && !nobody(x)); if (!names.length || (p.from === 'al' && !(Number(p.id) > 0))) return; const src = CATS.indexOf(p.from) + 1, no = sortNo(p.sort), me = node(`${no}${p.from}:${p.id}`, null);
  names.forEach((x, i) => {
    const s = read(x), id = idOf(no, x, s); if (!s || !id) return; if (!me.said.some((y) => y.t === s.text)) index(me, s.line); put(me, s.text, src, w, w < 0 ? listed : 0);
    // (A short second name — «Kei» — is many people's: it is only asked about.)
    bind(me, node(id, s), 'catalogue', [i ? 0 : 1], i > 0 && s.key[0] === '=' && s.key.length < 7 && soundsAlike(names[0], x) !== true);
  });
}
/** What an answer says of names; learned later, when there is time. Reading in private teaches nothing. */
export function learn(l: Lesson): void { if (noNotes()) return; void openBook(); waiting += l.works?.length ?? 0; if (waiting > 5000) { waiting -= l.works?.length ?? 0; return; } add((function* () { try { yield* teach(l); } finally { waiting -= l.works?.length ?? 0; later(); } })()); }

/* ---------- the reader's own library ---------- */
/** What each work of it told the last time, and by which of its lists (library.ts puts a work in whole: the same list says
 *  the same). It is written at every page that is turned, and is thousands long. */
let told: Map<string, { of: readonly unknown[]; r: WorkSaid | null }> | null = null;
/** (Tests:) how many of its works were read for their names. */
export const tally = { own: 0 };
/** Nothing that was told is missing now: what is new can be put beside it. */
const only = (r: WorkSaid | null, had: WorkSaid): boolean => !!r && r.work === had.work && r.adult === had.adult && had.names.every((x) => r.names.some((y) => y.sort === x.sort && y.name === x.name));
function* own(): Job {
  const was = told, now: NonNullable<typeof told> = new Map(), fresh: WorkSaid[] = []; let anew = !was, i = 0;
  for (const { workKey: k, work: w } of mangaLibrary()) {
    const of = [w.titles, w.authors, w.genres, !!w.adult], had = was?.get(k); if (had?.of.every((x, n) => x === of[n])) { now.set(k, had); if (++i % 100 === 0) yield; continue; }
    const m = { title: w.titles[0]?.text ?? '', author: w.authors.join(', '), genres: w.genres, altTitles: w.titles.slice(1).map((t) => t.text) }, r = readWork(m, { adult: !!w.adult }); tally.own++; now.set(k, { of, r }); yield;
    if (had && JSON.stringify(had.r) === JSON.stringify(r)) continue; if (had?.r && !only(r, had.r)) anew = true; if (r) fresh.push(r);
  }
  // (One is gone, or tells something else: what they all say is put together once more.)
  if (was && !anew) for (const [k, x] of was) if (x.r && !now.has(k)) { anew = true; break; } told = now;
  if (anew) { for (const n of mineNodes) { n.said = n.said.filter((s) => s.s !== LIB || s.l & 4); stale.add(n); } mineNodes = new Set(); yield; }
  for (const r of anew ? [...now.values()].map((x) => x.r) : fresh) if (r) { for (const x of r.names) { const n = say(x.sort, x.name, LIB, r.work * 2 + (r.adult ? 1 : 0)); if (n) mineNodes.add(n); } yield; }
  // (Every one of them each time: others may have spoken of the same work since.)
  for (const { r } of now.values()) if (r?.makers === 1) { const id = idOf(0, r.story ?? r.art ?? ''); if (id) for (const x of r.telling ? [r.work, ...r.also] : r.also) prove(x, LIB, id, id); if (++i % 20 === 0) yield; }
}
/** The magazines and houses that come with the app, there from the start and never written down. */
function* ownList(): Job {
  for (const [i, names] of MAGAZINES.entries()) { const l = names.map((x, k) => say(i < HOUSES_FROM ? 'magazine' : 'publisher', x, LIB, -1, k ? 5 : 13)); for (const n of l.slice(1)) if (l[0] && n) bind(l[0], n, 'catalogue', [0]); yield; }
}
let ownTimer: ReturnType<typeof setTimeout> | undefined; const ownSoon = (): void => { ownTimer ??= setTimeout(() => { ownTimer = undefined; add(own()); }, 1500); };

/* ---------- told by hand ---------- */
type Hand = [NameSort, string, string, string, string]; interface Hands { v: 1; same: Hand[]; apart: Hand[] }
const isHand = (x: unknown): x is Hand => Array.isArray(x) && x.length === 5 && x.every((y) => typeof y === 'string' && y.length < 300) && SORTS.includes(x[0] as NameSort);
function hands(): Hands { try { const h = JSON.parse(localStorage.getItem(pk('kt.manga.names')) ?? '{}') as Partial<Hands>; return { v: 1, same: (Array.isArray(h.same) ? h.same : []).filter(isHand), apart: (Array.isArray(h.apart) ? h.apart : []).filter(isHand) }; } catch { return { v: 1, same: [], apart: [] }; } }
const saveHands = (h: Hands): void => { setItemWithRecovery(pk('kt.manga.names'), JSON.stringify({ v: 1, same: h.same.slice(-3000), apart: h.apart.slice(-3000) })); };
const base = (id: string): string => id.replace(/~.*$/, '');
/** Two spellings with one key («Satou», «Sato») that the reader says are two people: the second gets a key of its own. */
function cut(id: string, text: string): string { const x = exactly(text), own = `${id}~${x}`; (split.get(id) ?? split.set(id, new Map()).get(id)!).set(x, own); return own; }
let said = new Set<Tie>(), made = new Set<Node>();
/** Makes the reader's word hold: once when the book opens, and whenever he says something. */
function obey(): void {
  for (const t of said) unbind(t); said = new Set(); const h = hands(), before = split, mine = made; split = new Map(); made = new Set();
  for (const [sort, ka, , kb, tb] of h.apart) if (ka === kb) cut(sortNo(sort) + ka, tb);
  for (const [id, m] of new Set([...before, ...split])) for (const [x, own] of m) {
    const cutNow = split.get(id)?.get(x) === own, whole = nodes.get(id), part = nodes.get(own); if (cutNow && !part) { const p = node(own, read(whole?.said.find((s) => exactly(s.t) === x)?.t ?? x), true); if (whole) { p.said = whole.said.filter((s) => exactly(s.t) === x); whole.said = whole.said.filter((s) => exactly(s.t) !== x); if (mineNodes.has(whole) && p.said.some((s) => s.s === LIB)) mineNodes.add(p); dirty.add(whole.c); dirty.add(p.c); loose(whole); } }
    else if (!cutNow && part) { const w = node(id, read(part.said[0]?.t ?? x), true); for (const s of part.said) if (!w.said.some((y) => y.s === s.s && y.t === s.t)) w.said.push(s); if (mineNodes.has(part)) mineNodes.add(w); dirty.add(w.c); kill(part); loose(w); }
  }
  const at = (sort: NameSort, key: string, text: string): Node => { const id = sortNo(sort) + key, s = read(text), own = split.get(id)?.get(exactly(text)); const n = node(own ?? id, s, true); if (!n.said.length && catOf(id) && s) index(n, s.line); return n; };
  for (const by of ['same', 'apart'] as const) for (const [s, ka, ta, kb, tb] of h[by]) { const a = at(s, ka, ta), b = at(s, kb, tb), t = bind(a, b, by === 'same' ? 'you' : 'apart', []); if (t) said.add(t); if (by === 'same') { alone(a, b, ta); alone(b, a, tb); } }
  for (const n of mine) if (!made.has(n) && !n.dead && onlyHis(n)) { if (n.ties?.length) { n.said = []; loose(n); } else kill(n); }
}
const onlyHis = (n: Node): boolean => !catOf(n.id) && !n.said.some((s) => s.s !== LIB || s.w.length || s.l & 4);
/** A spelling that only the reader's word knows stands on its own: fit for all when what he tied it to is. */
function alone(n: Node, o: Node, text: string): void { if (onlyHis(n)) { made.add(n); put(n, read(text)?.text ?? text, LIB, -1, around(o).some((m) => m !== n && m.said.some(safeSaid)) ? 1 : 2); } }
function kill(n: Node): void { for (const t of [...(n.ties ?? [])]) unbind(t); if (n.in) loose(n); stale.delete(n); n.dead = true; nodes.delete(n.id); dirty.add(n.c); }
/** A name's place, from its key or from a spelling. */
function find(x: string, sort?: number): { n: Node; t?: string } | null {
  const c = /^(al|md|mu):/.test(x); if (c) { for (let i = 0; i < SORTS.length; i++) { const n = nodes.get(i + x); if (n) return { n }; } return null; }
  const m = /^([a-z]+):(.*)$/s.exec(x), s = m ? SORTS.indexOf(m[1] as NameSort) : -1; if (m && s >= 0) { const n = nodes.get(s + m[2]); if (n) return { n }; const id = idOf(s, m[2]), o = id && nodes.get(id); return o ? { n: o, t: m[2] } : null; }
  for (const i of sort === undefined ? SORTS.keys() : [sort]) { const id = idOf(i, x), n = id && nodes.get(id); if (n) return { n, t: x }; } return null;
}
const both = (a: string, b: string, s?: number): [{ n: Node; t?: string }, { n: Node; t?: string }] | null => { const x = find(a, s), y = find(b, x ? x.n.id.charCodeAt(0) - 48 : undefined), z = x && y && x.n.id[0] !== y.n.id[0] ? find(a, y.n.id.charCodeAt(0) - 48) : x; return z && y && z.n.id[0] === y.n.id[0] ? [z, y] : null; };
/** (A key stands for the whole name: of its nodes the one shown is written down, or the catalogue's where the name alone would not say who.) */
function word({ n, t }: { n: Node; t?: string }): [string, string] {
  if (t !== undefined) return [base(n.id).slice(1), read(t)?.text ?? t]; const shown = n.in ? ranked(n.in, true)[0]?.t : undefined, m = n.in?.nodes.find((x) => !catOf(x.id) && x.said.some((s) => s.t === shown)) ?? n; return [base(m.id).slice(1), m.said.find((s) => s.t === shown)?.t ?? textsOf(m)[0]];
}
function byHand(a: string, b: string, how: 'same' | 'apart' | null, sort0?: NameSort): void {
  if (sort0 && how) for (const x of [a, b]) if (!find(x, sortNo(sort0))) { say(sort0, x, LIB, -1, 2); const n = find(x, sortNo(sort0))?.n; if (n) made.add(n); } settle(); const p = both(a, b, sort0 && sortNo(sort0)); if (!p) return; const A = p[0].n, B = p[1].n, sort = SORTS[A.id.charCodeAt(0) - 48]; if (A !== B && A.in === B.in) { p[0].t ??= textsOf(A)[0]; p[1].t ??= textsOf(B)[0]; } const x = word(p[0]), y = word(p[1]); if (x[0] === y[0] && same(x[1], y[1])) return; const h = hands();
  const on = (l: Hand, s: readonly Node[], i: 1 | 3): boolean => l[0] === sort && s.some((n) => base(n.id).slice(1) === l[i] && (l[1] !== l[3] || n.id.includes('~') === (i === 3)));
  // The new word takes the place of what was said of the same two before.
  const one = p[0].t === undefined && A.in ? A.in.nodes : [A], two = p[1].t === undefined && B.in ? B.in.nodes : [B]; const about = (l: Hand): boolean => (on(l, one, 1) && on(l, two, 3)) || (on(l, one, 3) && on(l, two, 1)) || (l[0] === sort && x[0] === y[0] && l[1] === l[3] && l[1] === x[0] && [x[1], y[1]].some((t) => same(t, l[4])));
  if (how !== 'same' && A.in === B.in && !h.same.some(about)) for (const t of way(A, B, true) ?? []) if (t.by === 'you') h.same = h.same.filter((l) => !(l[0] === sort && ((l[1] === base(t.a.id).slice(1) && l[3] === base(t.b.id).slice(1)) || (l[1] === base(t.b.id).slice(1) && l[3] === base(t.a.id).slice(1)))));
  h.same = h.same.filter((l) => !about(l)); h.apart = h.apart.filter((l) => !about(l)); if (how && !(how === 'same' && x[0] === y[0])) h[how].push([sort, x[0], x[1], y[0], y[1]]); saveHands(h); handed = heard.size > 0; obey(); settle(); later(); tell();
}
/** «Same person» and «Not the same»: the reader's word is above every other proof, and in the backup. Keys or spellings;
 *  with `sort`, a spelling that no source has said yet is taken too. */
export const sameByHand = (a: string, b: string, sort?: NameSort): void => byHand(a, b, 'same', sort);
export const apartByHand = (a: string, b: string, sort?: NameSort): void => byHand(a, b, 'apart', sort);
/** Takes back what was said by hand of the two. */
export const undoByHand = (a: string, b: string, sort?: NameSort): void => byHand(a, b, null, sort);
/** The spellings the reader said are not this name (its key), to take that back. */
export function apartFrom(key: string): string[] {
  void openBook(); settle(); const c = find(key)?.n.in; if (!c) return []; const mine = new Set(c.nodes.map((n) => n.id)), adult = grown(), out: string[] = [];
  for (const [s, ka, ta, kb, tb] of hands().apart) {
    if (sortNo(s) !== c.sort) continue; const a = c.sort + ka, b = split.get(c.sort + kb)?.get(exactly(tb)) ?? c.sort + kb; const [other, text] = mine.has(a) ? [b, tb] : mine.has(b) ? [a, ta] : ['', '']; const n = nodes.get(other);
    // (One that only a catalogue's entry of this very name says is known from there.)
    if (n && !mine.has(other) && !out.includes(text) && (n.said.length ? n.said : c.nodes.flatMap((m) => m.said).filter((x) => same(x.t, text))).some((x) => shows(x, adult))) out.push(text);
  } return out;
}

/* ---------- asking the book ---------- */
/** Who a spelling is; null when the book does not know, or may not say it. */
export function nameOf(sort: NameSort, text: string): BookName | null {
  void openBook(); settle(); const no = sortNo(sort), s = read(text); if (!s) return null; const n = nodes.get(idOf(no, text, s)!) ?? gluedKeys(s).map((k) => nodes.get(no + k)).find((x) => x?.in?.box); return entry(n?.in, grown());
}
/** Whether it is known only from works and sources for adults — told also while those are not shown, so that nobody else's
 *  answer brings it up. (That a catalogue did not vouch for it is not enough.) */
export function onlyForAdults(sort: NameSort, names: readonly string[], key?: string): boolean {
  void openBook(); settle(); const no = sortNo(sort); return [key, ...names].some((x) => { const c = x ? (x === key ? find(x) : find(x, no))?.n.in : undefined, l = c?.nodes.flatMap((n) => n.said) ?? []; return !l.some(safeSaid) && l.some((s) => s.w.length > 0 || s.s >= FIRST); });
}
export function nameByKey(key: string): BookName | null { void openBook(); settle(); return entry(find(key)?.n.in, grown()); }
/** Names for what is being typed: whole names, then beginnings, then words inside; the reader's own and the best known first. */
export function findNames(typed: string, o: { sort?: NameSort; adult: boolean; limit?: number }): BookName[] {
  void openBook(); settle(); const s = read(typed), most = o.limit ?? 20; if (!s || !typed.trim()) return []; const q = joined(s.line), free = q !== s.line || !/^[\x20-\x7e\u00c0-\u06ff]*$/.test(q), ws = free ? [q] : q.split(' '), main = ws.reduce((a, b) => (b.length > a.length ? b : a)); const got = new Map<Name, number>();
  const hit = (n: Node, line: string): void => {
    const c = n.in; if (!c || n.dead) return; if (c.epoch !== epoch) look(c); if (!c.box || (!o.adult && (c.safe < 0 || (n.said.length && !n.said.some((x) => shows(x, false)))))) return; const L = ` ${line}`; if (!ws.every((w) => (free || w.length > 2 ? L.includes(w) : L.includes(` ${w}`)))) return;
    const fit = line === q ? 0 : line.startsWith(q) ? 1 : ws.every((w) => L.includes(` ${w}`)) ? 2 : 4; const v = fit * 10 - (c.nodes.some((x) => mineNodes.has(x)) ? 8 : 0) - 3 * (o.adult ? c.all : c.safe); if (v < (got.get(c) ?? 1e9)) got.set(c, v);
  };
  for (const i of o.sort ? [sortNo(o.sort)] : SORTS.keys()) {
    const id = idOf(i, typed, s); for (const k of [id, ...gluedKeys(s).map((x) => i + x)]) { const n = k && nodes.get(k); if (n && n.in) { hit(n, q); if (n.in.box && (o.adult || n.in.safe >= 0) && (!n.said.length || n.said.some((x) => shows(x, o.adult)))) got.set(n.in, -20); } }
    const pass = (needle: string, cap: number): void => { let left = cap; for (const b of shelves[i].lines) {
      if (b.text === null) { b.at = []; let at = 1; for (const x of b.lines) { b.at.push(at); at += x.length + 1; } b.text = `\n${b.lines.join('\n')}\n`; }
      for (let p = b.text.indexOf(needle); p >= 0;) { let lo = 0, hi = b.at.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (b.at[m] <= p + 1) lo = m; else hi = m - 1; } hit(b.nodes[lo], b.lines[lo]); if (--left <= 0) return; p = b.text.indexOf(needle, b.at[lo] + b.lines[lo].length); }
    } };
    if (free) { pass(`\n${q}`, 2000); pass(q, 2000); } else { pass(`\n${main}`, 3000); if (main.length > 1) pass(` ${main}`, 3000); if (main.length > 2 && got.size < most) pass(main, 1500); }
  }
  // (Those that fit alike: by how many works and sources know them.)
  const l = [...got].sort((a, b) => a[1] - b[1] || (a[0].line < b[0].line ? -1 : 1)).slice(0, most * 3).map(([c, v]) => ({ v, e: entry(c, o.adult) })).filter((x): x is { v: number; e: BookName } => !!x.e); return l.map((x) => ({ e: x.e, v: x.v - Math.min(6, Math.log2(1 + x.e.works + x.e.sources.length)) })).sort((a, b) => a.v - b.v).slice(0, most).map((x) => x.e);
}
/** The reader's own library's, those with the most works in it first: what is offered before anything is typed. */
export function ownNames(sort: NameSort, o: { adult: boolean; limit: number }): BookName[] {
  void openBook(); settle(); const no = sortNo(sort), m = new Map<Name, number>(); for (const n of mineNodes) if (n.in && n.id.charCodeAt(0) - 48 === no) for (const s of n.said) if (s.s === LIB) { const k = s.w.filter((w) => o.adult || !(w & 1)).length; if (k) m.set(n.in, (m.get(n.in) ?? 0) + k); }
  return [...m].sort((a, b) => b[1] - a[1] || byLine(a[0], b[0])).slice(0, o.limit).map(([c]) => entry(c, o.adult)).filter((x): x is BookName => !!x);
}
const letterOf = (k: string): string => { const c = k[0] ?? ''; return /[a-z\u0600-\u06ff\u0400-\u04ff]/.test(c) ? c : /[\u3040-\u30ff]/.test(c) ? 'ア' : /[\uac00-\ud7a3]/.test(c) ? '가' : /[\u2e80-\u9fff\uf900-\ufaff]/.test(c) ? '漢' : /\p{L}/u.test(c) ? c : '#'; };
const boxTotal = (b: Box, adult: boolean): number => (adult ? b.n[0] + b.n[1] + b.n[2] : b.n[3] + b.n[4] + b.n[5]);
/** A box whose names were last looked at before a source was switched off or on. */
function refresh(b: Box): void { if (b.epoch === epoch) return; b.epoch = epoch; for (const c of [...b.list]) if (c.epoch !== epoch) look(c); }
function boxes(S: Shelf): Box[] { const old = [...S.boxes.values()].filter((b) => b.epoch !== epoch); let n = 0; for (const b of old) { if (n > 4000) break; n += b.list.size; refresh(b); } S.keys ??= [...S.boxes.keys()].sort(); return S.keys.map((k) => S.boxes.get(k)!); }
const byLine = (a: Name, b: Name): number => (a.line < b.line ? -1 : a.line > b.line ? 1 : 0); const inOrder = (b: Box): Name[] => (b.order ??= [...b.list].sort(byLine));
/** A part of all the names of a sort. `letter`: «a», an Arabic letter, «#» signs and digits, «ア», «漢», «가» (`letters`). */
export function listNames(sort: NameSort, o: { adult: boolean; letter?: string; order?: 'works' | 'name' | 'recent'; from: number; count: number }): { names: BookName[]; total: number } {
  void openBook(); settle(); const S = shelves[sortNo(sort)], all = boxes(S).filter((b) => !o.letter || letterOf(b.k) === o.letter); const ok = (c: Name): boolean => { if (c.epoch !== epoch) look(c); return !!c.box && (o.adult || c.safe >= 0) && (!o.letter || letterOf(c.line) === o.letter); }; const total = all.reduce((n, b) => n + boxTotal(b, o.adult), 0);
  const out: Name[] = []; let skip = Math.max(0, o.from); const full = (): boolean => out.length >= o.count; const take = (c: Name): void => { if (skip > 0) skip--; else if (!full()) out.push(c); };
  const names = (l: Name[]): BookName[] => l.map((c) => entry(c, o.adult)).filter((x): x is BookName => !!x);
  if (o.order === 'recent') {
    const at = (c: Name): number => { let m = 0; for (const n of c.nodes) for (const s of n.said) if (s.at > m && shows(s, o.adult)) m = s.at; return m; }; const l = (S.byTime[+o.adult] ??= [...S.worked].filter((c) => (o.adult ? c.all : c.safe) > 0).map((c) => ({ c, t: at(c) })).sort((a, b) => b.t - a.t || byLine(a.c, b.c)).slice(0, 2000).map((x) => x.c)).filter((c) => ok(c) && (o.adult ? c.all : c.safe) > 0); for (const c of l) { take(c); if (full()) break; } return { names: names(out), total: l.length };
  }
  if (o.order === 'works') {
    const many = (S.byWorks[+o.adult] ??= [...S.worked].filter((c) => (o.adult ? c.all : c.safe) > 1).map((c) => ({ c, n: count(c, o.adult) })).sort((a, b) => b.n - a.n || byLine(a.c, b.c)).map((x) => x.c)); for (const c of many) if (ok(c)) { take(c); if (full()) break; }
    for (const k of [1, 0]) for (const b of all) { if (full()) break; const here = b.n[(o.adult ? 0 : 3) + k]; if (skip >= here) { skip -= here; continue; } for (const c of [...inOrder(b)]) if (ok(c) && (o.adult ? c.all : c.safe) === k) take(c); }
    return { names: names(out), total };
  }
  for (const b of all) { if (full()) break; const here = boxTotal(b, o.adult); if (skip >= here) { skip -= here; continue; } for (const c of [...inOrder(b)]) if (ok(c)) take(c); }
  return { names: names(out), total };
}
/** The letters that have names, with how many. */
export function letters(sort: NameSort, o: { adult: boolean }): { letter: string; count: number }[] { void openBook(); settle(); const m = new Map<string, number>(); for (const b of boxes(shelves[sortNo(sort)])) { const n = boxTotal(b, o.adult); if (n) { const k = letterOf(b.k); m.set(k, (m.get(k) ?? 0) + n); } } return [...m].map(([letter, n]) => ({ letter, count: n })); }
/** What to ask a source for to find this name: as it writes it itself, then in the letters of its language, then the
 *  usual ones. */
export function spellingsAt(key: string, sourceId: string): string[] {
  void openBook(); settle(); const c = find(key)?.n.in; if (!c) return []; const no = sourceAt.get(sourceId) ?? -1, lang = sources[no]?.lang ?? ''; const own = /^ja/.test(lang) ? ['kana', 'han'] : /^zh/.test(lang) ? ['han'] : /^ko/.test(lang) ? ['hangul'] : /^ar/.test(lang) ? ['arabic'] : /^(?:ru|uk|bg)/.test(lang) ? ['cyrillic'] : /^th/.test(lang) ? ['thai'] : ['latin'];
  const l = ranked(c, grown()).map((x) => { const here = x.s.find((s) => s.s === no), script = scriptOf(x.t); return { t: x.t, n: (here ? 1e6 + here.w.length * 100 : 0) + (own.includes(script) ? 5000 : 0) + (script === 'latin' ? 1000 : 0) + (x.n % 1000) }; }).sort((a, b) => b.n - a.n); const out: string[] = []; for (const x of l) if (!out.some((t) => same(t, x.t))) out.push(x.t); return out;
}
/** Why two spellings (or keys) are one name — or, when they are not joined, what says they might be. */
export function why(a: string, b: string, sort?: NameSort): Why | null {
  void openBook(); settle(); const p = both(a, b, sort && sortNo(sort)); if (!p) return null; const [{ n: A }, { n: B }] = p; if (A === B) return { by: 'spelling' }; const say2 = (l: Tie[]): Why => {
    // (Over a catalogue's person and then a spelling, it is the catalogue that is the reason: the letters alone would not show it.)
    const at = (t: Tie): number => (t.by === 'glued' ? 0.5 : BY.indexOf(t.by)), weakest = l.reduce((x, y) => (at(y) > at(x) ? y : x)); if (weakest.by === 'you') return { by: 'you' }; if (weakest.by === 'glued') return { by: 'spelling' }; if (weakest.by === 'works') return { by: 'works', detail: String(workCount(weakest)) };
    if (weakest.by === 'catalogue') { const k = catOf(weakest.a.id) ?? catOf(weakest.b.id); return { by: 'catalogue', ...(k ? { detail: CAT_NAME[k] } : {}) }; } const adult = grown();
    // (A source is named only when it has said one of the two of a work that may be seen.)
    const s = weakest.ev.filter((e) => e !== LIB && [weakest.a, weakest.b].some((n) => n.said.some((x) => x.s === e && shows(x, adult)))).map((e) => sources[e]).find((x) => x?.name); return { by: 'together', ...(s ? { detail: s.name } : {}) };
  };
  const l = way(A, B); if (l) return way(A, B, true)?.some((t) => t.by === 'you') ? { by: 'you' } : say2(l);
  // (Two names of one catalogue's person, one of them somebody else's too.)
  for (const t of A.ties ?? []) if (t.by === 'catalogue') { const o = t.a === A ? t.b : t.a, u = tieOf(o, B, 'catalogue'); if (u) return say2([t, u]); } return null;
}
/** The surest way from one spelling to another over the proofs between them (`unhanded`: the reader's own word last). */
function way(A: Node, B: Node, unhanded = false): Tie[] | null {
  const one = A.in === B.in, from = one ? [A] : A.in?.nodes ?? [A], to = new Set(one ? [B] : B.in?.nodes ?? [B]); const seen = new Map<Node, Tie[]>(from.map((n) => [n, []])); const rank = (t: Tie): number => (unhanded && t.by === 'you' ? 5 : BY.indexOf(t.by));
  for (let most = 0; most < 6; most++) for (const [n, path] of seen) { if (to.has(n) && path.length) return path; if (path.length > 12) continue; for (const t of n.ties ?? []) if (JOINS.has(t.by) && rank(t) <= most && !(one && t.weak)) { const o = t.a === n ? t.b : t.a; if (!seen.has(o) && (one ? o.in === A.in : to.has(o))) seen.set(o, [...path, t]); } }
  return null;
}
/** Names that may be the same as this one: said together somewhere, or credited for the same work. Asked, never decided. */
export function maybeSame(key: string): BookName[] {
  void openBook(); settle(); const c = find(key)?.n.in; if (!c) return []; const m = new Map<Name, number>(); for (const n of c.nodes) for (const t of n.ties ?? []) if (t.by === 'works' || t.by === 'together' || (t.by === 'catalogue' && t.weak)) { const o = (t.a === n ? t.b : t.a).in; if (o && o !== c) m.set(o, (m.get(o) ?? 0) + (t.by === 'works' ? workCount(t) : 2)); }
  const no = (o: Name): boolean => c.nodes.some((x) => o.nodes.some((y) => !!tieOf(x, y, 'apart') || !!tieOf(x, y, 'beside') || (!!catOf(x.id) && catOf(x.id) === catOf(y.id)) || (!catOf(x.id) && bareKey(x.id) === bareKey(y.id)))); return [...m].filter(([o]) => !no(o)).sort((a, b) => b[1] - a[1] || byLine(a[0], b[0])).slice(0, 6).map(([o]) => entry(o, grown())).filter((x): x is BookName => !!x);
}

/* ---------- sources that come and go ---------- */
/** Who the sources are, for what is said of them («Written together at …») and the letters each is asked in. */
export function tellSources(l: readonly { id: string; name: string; lang?: string }[]): void { for (const x of l) { const s = sources[sourceNo(x.id)]; if (s.name !== x.name || s.lang !== x.lang) { s.name = x.name; s.lang = x.lang; headDirty = true; } } if (headDirty) later(); }
export const knownSources = (): { id: string; note?: SourceNote }[] => sources.slice(FIRST).filter((s) => s.id);
/** What nameFeed remembers of this one. (Asked of each of thousands: found by its number, not looked for in the list.) */
export const noteOfSource = (id: string): SourceNote | undefined => { const i = sourceAt.get(id); return i !== undefined && i >= FIRST ? sources[i].note : undefined; };
export function noteSource(id: string, note: SourceNote): void { sources[sourceNo(id)].note = note; headDirty = true; later(); }
/** Switched off, or with a repository that is: what only they say is hidden at once and kept for when they come back. */
export function restSources(ids: readonly string[]): void { const next = new Set(ids.map((i) => sourceAt.get(i)).filter((x): x is number => x !== undefined && x >= FIRST)); if (next.size === rest.size && [...next].every((x) => rest.has(x))) return; rest = next; epoch++; tell(); add(sweep()); }
function* sweep(): Job { for (const S of shelves) for (const b of [...S.boxes.values()]) { refresh(b); yield; } let i = 0; for (const n of nodes.values()) { if (n.in && n.in.epoch !== epoch) look(n.in); if (++i % 200 === 0) yield; } tell(); }
/** Gone for good: what only they said is forgotten, and joins that only they proved come apart. */
export function forgetSources(ids: string[]): void {
  void openBook().then(() => {
    const gone = new Set(ids.map((i) => sourceAt.get(i)).filter((x): x is number => x !== undefined && x >= FIRST)); if (!gone.size) return; rest = new Set([...rest, ...gone]); epoch++; tell();
    add((function* () {
      let i = 0; for (const n of [...nodes.values()]) {
        if (++i % 100 === 0) yield; if (n.dead) continue; if (n.said.some((s) => gone.has(s.s))) { n.said = n.said.filter((s) => !gone.has(s.s)); dirty.add(n.c); stale.add(n); }
        for (const t of [...(n.ties ?? [])]) { if (t.a !== n || t.by === 'you' || t.by === 'apart' || t.by === 'catalogue' || t.by === 'glued') continue; const ev = t.by === 'works' ? t.ev.filter((_, k) => { const at = k - (k % 3); return !gone.has(t.ev[at + 1]) && !gone.has(t.ev[at + 2]); }) : t.ev.filter((e) => !gone.has(e)); if (ev.length === t.ev.length) continue; if (!ev.length) unbind(t); else { t.ev = ev; dirty.add(n.c); if (t.by !== 'tied') loose(n); } }
      }
      for (const n of [...nodes.values()]) { if (++i % 200 === 0) yield; if (!n.said.length && !(n.ties ?? []).some((t) => t.by !== 'glued')) kill(n); } for (const [w, l] of seenWorks) { const k = l.filter((o) => !gone.has(o.s)); if (k.length) seenWorks.set(w, k); else seenWorks.delete(w); }
      for (const g of gone) { sources[g] = { id: '', name: '' }; } for (const x of ids) sourceAt.delete(x); rest = new Set([...rest].filter((x) => !gone.has(x))); headDirty = true; later(); tell();
    })());
  });
}

/* ---------- on the device ---------- */
const at = (p: string, k: string | number): string => `mgn:${p}:${k}`;
type Kept = [string, [number, string, number, number, ...number[]][], ([number, string, number, ...number[]] | 0)[]?];
let timer: ReturnType<typeof setTimeout> | undefined; const later = (): void => { if (!unread && (dirty.size || headDirty)) timer ??= setTimeout(() => { timer = undefined; add(write()); }, hidden() ? 0 : 4000); };
/** What is being written; what could not be is written again later. */
const writing = new Set<Promise<unknown>>(); const keep = (p: Promise<unknown>, again: () => void): void => { const w: Promise<unknown> = p.catch((e) => { console.warn('names', e); again(); setTimeout(later, 60_000); }).finally(() => { writing.delete(w); }); writing.add(w); };
function* write(): Job {
  if (unread) return; if (headDirty) { headDirty = false; keep(db.setMeta(at(profile, 'h'), JSON.stringify({ v: 1, s: sources.slice(FIRST) })), () => { headDirty = true; }); yield; } if (!dirty.size) return; const now = dirty; dirty = new Set(); const by = new Map<number, Node[]>(); let i = 0; for (const c of now) by.set(c, []); for (const n of nodes.values()) { by.get(n.c)?.push(n); if (++i % 2000 === 0) yield; }
  for (const [c, l] of by) {
    const out: Kept[] = []; for (const n of l) { const said = n.said.filter((s) => s.s !== LIB).map((s): Kept[1][number] => [s.s, s.t, s.l, s.at, ...s.w]), ties = (n.ties ?? []).filter((t) => t.a === n && t.by !== 'you' && t.by !== 'apart' && (t.by !== 'works' || !t.ev.some((e, k) => k % 3 && e === LIB))).map((t): [number, string, number, ...number[]] => [BY.indexOf(t.by), t.b.id, t.weak ? 1 : 0, ...t.ev]); if (said.length || ties.length) out.push(ties.length ? [n.id, said, ties] : [n.id, said]); }
    keep(out.length ? db.setMeta(at(profile, c), JSON.stringify(out)) : db.deleteMeta(at(profile, c)), () => { dirty.add(c); }); yield;
  }
}
/** Writes what is not written yet, and waits for it. */
export async function flushBook(): Promise<void> { await settled(); if (timer) { clearTimeout(timer); timer = undefined; } add(write()); await settled(); await Promise.allSettled([...writing]); }

let opening: Promise<void> | null = null;
/** Reads the book of this profile; every question before that is answered with what is there so far. */
export function openBook(): Promise<void> { return (opening ??= open()); }
async function open(): Promise<void> {
  profile = activeId(); const lang = getLang(); native = lang === 'ja' ? ['kana', 'han'] : lang === 'ko' ? ['hangul'] : lang === 'zh' ? ['han'] : [];
  sources = [{ id: 'lib', name: '' }, ...CATS.map((c) => ({ id: c, name: CAT_NAME[c] }))]; sourceAt = new Map(sources.map((s, i) => [s.id, i])); const parts: string[] = [];
  // (What is told meanwhile waits: the book is read first.)
  shut = loading = true; try { const h = await db.getMeta<string>(at(profile, 'h')); if (h) { for (const x of (JSON.parse(h) as { s: Source[] }).s) { if (x.id) sourceAt.set(x.id, sources.length); sources.push(x); } for (let c = 0; c < CHUNKS; c += 16) for (const x of await Promise.all(Array.from({ length: 16 }, (_, i) => db.getMeta<string>(at(profile, c + i))))) if (typeof x === 'string') parts.push(x); } } catch { unread = true; }
  const no = mangaPrefs().off; sources.forEach((s, i) => { if (s.note?.gone || no.includes(s.id)) rest.add(i); }); let done!: () => void; const ready = new Promise<void>((r) => { done = r; });
  jobs.unshift((function* () {
    const ties: [Node, [number, string, number, ...number[]]][] = [];
    for (const p of parts) { let l: Kept[] = []; try { l = (JSON.parse(p) as Kept[]).filter((x) => typeof x?.[0] === 'string' && Array.isArray(x[1])); } catch { /* a page that was not wholly written */ } let i = 0; for (const [id, said, t] of l) { const first = said[0]?.[1], n = node(id, catOf(id) || !first ? null : read(first), true); if (catOf(id)) for (const s of said) { const x = read(s[1]); if (x) index(n, x.line); } for (const [s, tx, f, a, ...w] of said) if (sources[s]?.id) n.said.push({ s, t: tx, w: w.length ? w : NONE, l: f, at: a }); for (const x of t ?? []) if (x) ties.push([n, x]); if (++i % 60 === 0) yield; } yield; }
    let i = 0; for (const [n, [by, id, weak, ...ev]] of ties) { const o = nodes.get(id) ?? node(id, null, true), t: Tie = { a: n, b: o, by: BY[by], ev, ...(weak ? { weak: true } : {}) }; (n.ties ??= []).push(t); (o.ties ??= []).push(t); if (++i % 200 === 0) yield; }
    yield* ownList(); dirty = new Set(); obey(); i = 0; for (const n of [...stale]) { if (!n.dead) { if (!n.in) assemble(n); stale.delete(n); } if (++i % 20 === 0) yield; } loading = false; yield* own(); done(); tell(); sweepGone();
  })()); shut = false; go();
  try { window.addEventListener('kt-manga-lib', ownSoon); onPolicyChange(tell); document.addEventListener('visibilitychange', () => { if (hidden() && timer) { clearTimeout(timer); timer = undefined; add(write()); } }); } catch { /* no page */ }
  return ready;
}
/** Books of profiles that are no more. */
function sweepGone(): void { void (async () => { const had = (await db.getMeta<string[]>('mgn:who').catch(() => undefined)) ?? [], here = registry().list.map((p) => p.id); for (const p of had) if (!here.includes(p)) { await db.deleteMeta(at(p, 'h')); for (let c = 0; c < CHUNKS; c++) await db.deleteMeta(at(p, c)); } if (!had.includes(profile) || had.some((p) => !here.includes(p))) await db.setMeta('mgn:who', [...new Set([...had.filter((p) => here.includes(p)), profile])]); })().catch(() => undefined); }
