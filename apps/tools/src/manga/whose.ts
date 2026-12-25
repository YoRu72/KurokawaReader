// Whose a cover is: looked up, never guessed. With every cover kept, and with every address of one, stands the entry that
// gave it — a catalogue's number, a source's page — or, where nobody can tell which it was, every key its work had then. And
// whose these entries are today is read off the library's cards and off what the reader said of two works himself, each time
// anew. So nothing is moved, marked or mended when cards are joined, taken apart, or an undo brings them back: a cover is a
// work's as long as the work has the entry that gave it. When it has not, the cover is not shown there, and its own is fetched.
import { keysOf, type HandLinks } from './works';
import type { Work } from './types';

/** Who gave a cover (or, where nobody had one, who was asked). Neither is there for one kept before this was written down. */
export interface Of {
  /** The entry. */ o?: string;
  /** It is not known, or is none of its work's (found by the name): all the keys the work had. */ on?: readonly string[];
}
type Keyed = Pick<Work, 'key' | 'ids' | 'sourceRefs'>;
/** The library's cards, those too that may not be shown now; which of them has a key; and which keys he said are two works, or one. What he said
 *  of one of a card's keys he said of the card: its own key may be another one since, or have been when he said it on a page. */
type Pairs = Map<string, Set<string>>;
export interface Shelf { cards: ReadonlyMap<string, Work>; at: ReadonlyMap<string, readonly string[]>; apart: Pairs; same: Pairs; /** A card with the entries that may be seen now (policy.ts). */ of(w: Work): Work; keys(w: Work): readonly string[]; its: Map<string, Its> }
/** The entries that are one work's now. */
export interface Its {
  /** The card it stands on, else its own key. */ key: string; card?: Work; /** The key first. */ keys: readonly string[]; /** All of them, to be compared. */ sig: string; has(k: string): boolean;
  /** Another card has it, he said it is another work's, or it may not be seen now. */ off(k: string): boolean; /** … or AniList says so. */ not(k: string): boolean; /** Something was taken off it by hand. */ split: boolean;
}
export function shelfOf(cards: Iterable<readonly [string, Work]>, hand: Partial<HandLinks> = {}, of: Shelf['of'] = (w) => w, keys: Shelf['keys'] = keysOf): Shelf {
  const m = new Map(cards), at = new Map<string, string[]>(); const put = <T>(l: Map<string, T>, k: string, empty: () => T): T => { let v = l.get(k); if (!v) l.set(k, (v = empty())); return v; };
  const S: Shelf = { cards: m, at, apart: new Map(), same: new Map(), of, keys, its: new Map() }, say = (to: Pairs, a: string, b: string): void => { for (const [x, y] of [[a, b], [b, a]]) put(to, x, () => new Set<string>()).add(y); };
  for (const [c, w] of m) for (const k of new Set([c, ...keys(w)])) put(at, k, (): string[] => []).push(c); for (const [a, b] of hand.same ?? []) say(S.same, a, b);
  // (A card that has both still: it is the second that he took off it. And that two are one, said of them themselves, counts for more than what was said of an entry.)
  for (const [a, b] of hand.apart ?? []) { say(S.apart, a, b); const on = at.get(a) ?? []; for (const x of [a, ...on]) for (const y of [b, ...(at.get(b) ?? [])]) if (x !== y && !on.includes(y) && !same(S, x, y)) say(S.apart, x, y); }
  return S;
}
/** He said that they are not the same. */
export const two = (S: Shelf, a: string, b: string): boolean => !!S.apart.get(a)?.has(b);
/** … and that they are: the one, or a third that is both. */
export const same = (S: Shelf, a: string, b: string): boolean => { const l = new Set([a]); for (const k of l) for (const x of S.same.get(k) ?? []) l.add(x); return l.has(b); };
const AL = (k: string): boolean => k.startsWith('al:');
function on(S: Shelf, key: string, all: readonly string[], card?: Work): Its {
  const keys = [...new Set([key, ...all])].filter((k) => k === key || !two(S, key, k)), set = new Set(keys), parted = new Set(keys.flatMap((k) => [...(S.apart.get(k) ?? [])]).filter((k) => !set.has(k))), al = keys.some(AL), off = (k: string): boolean => !set.has(k) && (parted.has(k) || S.at.has(k));
  return { key, ...(card ? { card } : {}), keys, sig: [key, ...keys.slice(1).sort()].join('\n'), has: (k) => set.has(k), off, not: (k) => off(k) || (al && AL(k) && !set.has(k)), split: parted.size > 0 };
}
/** A card's. `w`: as it is about to be written; then those count too that may not be seen now. */
export function cardIts(S: Shelf, key: string, w?: Work): Its { if (w) return on(S, key, S.keys(w), w); let x = S.its.get(key); if (!x) { const c = S.cards.get(key)!; S.its.set(key, (x = on(S, key, S.keys(S.of(c)), c))); } return x; }
/** Whether he parted a work as somebody holds it (`all`: its keys, its own first) from a card that has its key `k`: by its own key it is
 *  that card's unless he said so of the two; by another one not when he took anything that it still has off that card. */
export const parted = (S: Shelf, all: readonly string[], k: string, card: string): boolean => (k === all[0] ? [k] : all).some((x) => two(S, x, card));
/** Those of a work as somebody holds it — a page, a row of a list: of the card it stands on, by its key or by another it has (by that,
 *  two that AniList tells apart are one only if he said so). Outside the library its own. (Only its key, when a card has some of them that is not its card: then it was drawn before
 *  they were parted, and nobody can tell which of the others it has lost too.) */
export function itsOf(S: Shelf, w: Keyed, more: readonly string[] = []): Its {
  if (S.cards.has(w.key)) return cardIts(S, w.key); const all = [...new Set([...keysOf(w), ...more])], its = all.filter((k) => !two(S, w.key, k));
  for (const k of its) for (const c of S.at.get(k) ?? []) { const al = S.cards.get(c)!.ids.al; if (!parted(S, its, k, c) && !(k !== w.key && al && w.ids.al && al !== w.ids.al && !same(S, w.key, c) && !same(S, `al:${w.ids.al}`, c)) && !(k !== c && two(S, c, k))) return cardIts(S, c); }
  return on(S, w.key, all.some((k) => S.at.has(k)) ? [] : all);
}
/** A work without what is not its own now. */
export function only<W extends Keyed>(w: W, x: Its): W {
  const ids = { ...w.ids }; if (ids.al && !x.has(`al:${ids.al}`)) delete ids.al; if (ids.mb && !x.has(`mb:${ids.mb}`)) delete ids.mb; if (ids.md) ids.md = ids.md.filter((k) => x.has(`md:${k}`)); return { ...w, ids, sourceRefs: w.sourceRefs.filter((r) => x.has(`src:${r.sourceId}|${r.url}`)) };
}
/** The entry an address names itself: the pictures of these catalogues carry the number of the work, a page he cut out (covers.ts) the key of the one it is from. */
export function named(url: string | undefined): string | undefined {
  const page = /^page:(.+):\d+$/.exec(url ?? ''); if (page) return page[1]; const md = /^https?:\/\/(?:[\w-]+\.)*mangadex\.org\/covers\/([0-9a-f-]{36})\//i.exec(url ?? ''); if (md) return `md:${md[1].toLowerCase()}`; const al = /^https?:\/\/(?:[\w-]+\.)*anilist\.co\/.*\/media\/manga\/cover\/\w+\/(?:bx|nx|b|n)?(\d+)[-.]/i.exec(url ?? ''); return al ? `al:${al[1]}` : undefined;
}
/** Whether a cover is this work's. One of which nothing is written down (`u`: its address) is its own until something is taken
 *  off the work by hand; from then on only if its address tells. */
export function isIts(c: (Of & { u?: string }) | undefined, x: Its): boolean {
  if (c?.o || c?.on) return (!!c.o && x.has(c.o)) || (!!c.on?.length && !(c.o && x.not(c.o)) && c.on.every(x.has)); const o = named(c?.u); return o && (x.has(o) || x.not(o)) ? x.has(o) : !x.split;
}
/** What is written down of a cover that is asked for now. `o`: who gave it; `keys`: those of the work its address came with. */
export function ofNow(url: string | undefined, x: Pick<Its, 'keys' | 'has'>, o?: string, keys: readonly string[] = x.keys): Of { const by = o ?? named(url); return { ...(by ? { o: by } : {}), ...(by && x.has(by) ? {} : { on: keys }) }; }
/** The address of a cover, if it is one of this work's: `from`, the works it may have come with, the first before the next. (A work in
 *  no library is held by lists and pages as it was: once something was taken off it, only an address that tells itself.) */
export const itsCover = (x: Its, from: readonly ((Keyed & { cover?: string }) | undefined)[]): string | undefined => from.find((w) => w?.cover && (x.card || !x.split || named(w.cover)) && isIts(ofNow(w.cover, x, undefined, keysOf(w)), x))?.cover;
