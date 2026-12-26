import { keysOf, type HandLinks } from './works';
import type { Work } from './types';

export interface Of {
  o?: string;
  on?: readonly string[];
}
type Keyed = Pick<Work, 'key' | 'ids' | 'sourceRefs'>;
type Pairs = Map<string, Set<string>>;
export interface Shelf { cards: ReadonlyMap<string, Work>; at: ReadonlyMap<string, readonly string[]>; apart: Pairs; same: Pairs; of(w: Work): Work; keys(w: Work): readonly string[]; its: Map<string, Its> }
export interface Its {
  key: string; card?: Work; keys: readonly string[]; sig: string; has(k: string): boolean;
  off(k: string): boolean; not(k: string): boolean; split: boolean;
}
export function shelfOf(cards: Iterable<readonly [string, Work]>, hand: Partial<HandLinks> = {}, of: Shelf['of'] = (w) => w, keys: Shelf['keys'] = keysOf): Shelf {
  const m = new Map(cards), at = new Map<string, string[]>(); const put = <T>(l: Map<string, T>, k: string, empty: () => T): T => { let v = l.get(k); if (!v) l.set(k, (v = empty())); return v; };
  const S: Shelf = { cards: m, at, apart: new Map(), same: new Map(), of, keys, its: new Map() }, say = (to: Pairs, a: string, b: string): void => { for (const [x, y] of [[a, b], [b, a]]) put(to, x, () => new Set<string>()).add(y); };
  for (const [c, w] of m) for (const k of new Set([c, ...keys(w)])) put(at, k, (): string[] => []).push(c); for (const [a, b] of hand.same ?? []) say(S.same, a, b);
  for (const [a, b] of hand.apart ?? []) { say(S.apart, a, b); const on = at.get(a) ?? []; for (const x of [a, ...on]) for (const y of [b, ...(at.get(b) ?? [])]) if (x !== y && !on.includes(y) && !same(S, x, y)) say(S.apart, x, y); }
  return S;
}
export const two = (S: Shelf, a: string, b: string): boolean => !!S.apart.get(a)?.has(b);
export const same = (S: Shelf, a: string, b: string): boolean => { const l = new Set([a]); for (const k of l) for (const x of S.same.get(k) ?? []) l.add(x); return l.has(b); };
const AL = (k: string): boolean => k.startsWith('al:');
function on(S: Shelf, key: string, all: readonly string[], card?: Work): Its {
  const keys = [...new Set([key, ...all])].filter((k) => k === key || !two(S, key, k)), set = new Set(keys), parted = new Set(keys.flatMap((k) => [...(S.apart.get(k) ?? [])]).filter((k) => !set.has(k))), al = keys.some(AL), off = (k: string): boolean => !set.has(k) && (parted.has(k) || S.at.has(k));
  return { key, ...(card ? { card } : {}), keys, sig: [key, ...keys.slice(1).sort()].join('\n'), has: (k) => set.has(k), off, not: (k) => off(k) || (al && AL(k) && !set.has(k)), split: parted.size > 0 };
}
export function cardIts(S: Shelf, key: string, w?: Work): Its { if (w) return on(S, key, S.keys(w), w); let x = S.its.get(key); if (!x) { const c = S.cards.get(key)!; S.its.set(key, (x = on(S, key, S.keys(S.of(c)), c))); } return x; }
export const parted = (S: Shelf, all: readonly string[], k: string, card: string): boolean => (k === all[0] ? [k] : all).some((x) => two(S, x, card));
export function itsOf(S: Shelf, w: Keyed, more: readonly string[] = []): Its {
  if (S.cards.has(w.key)) return cardIts(S, w.key); const all = [...new Set([...keysOf(w), ...more])], its = all.filter((k) => !two(S, w.key, k));
  for (const k of its) for (const c of S.at.get(k) ?? []) { const al = S.cards.get(c)!.ids.al; if (!parted(S, its, k, c) && !(k !== w.key && al && w.ids.al && al !== w.ids.al && !same(S, w.key, c) && !same(S, `al:${w.ids.al}`, c)) && !(k !== c && two(S, c, k))) return cardIts(S, c); }
  return on(S, w.key, all.some((k) => S.at.has(k)) ? [] : all);
}
export function only<W extends Keyed>(w: W, x: Its): W {
  const ids = { ...w.ids }; if (ids.al && !x.has(`al:${ids.al}`)) delete ids.al; if (ids.mb && !x.has(`mb:${ids.mb}`)) delete ids.mb; if (ids.md) ids.md = ids.md.filter((k) => x.has(`md:${k}`)); return { ...w, ids, sourceRefs: w.sourceRefs.filter((r) => x.has(`src:${r.sourceId}|${r.url}`)) };
}
export function named(url: string | undefined): string | undefined {
  const page = /^page:(.+):\d+$/.exec(url ?? ''); if (page) return page[1]; const md = /^https?:\/\/(?:[\w-]+\.)*mangadex\.org\/covers\/([0-9a-f-]{36})\//i.exec(url ?? ''); if (md) return `md:${md[1].toLowerCase()}`; const al = /^https?:\/\/(?:[\w-]+\.)*anilist\.co\/.*\/media\/manga\/cover\/\w+\/(?:bx|nx|b|n)?(\d+)[-.]/i.exec(url ?? ''); return al ? `al:${al[1]}` : undefined;
}
export function isIts(c: (Of & { u?: string }) | undefined, x: Its): boolean {
  if (c?.o || c?.on) return (!!c.o && x.has(c.o)) || (!!c.on?.length && !(c.o && x.not(c.o)) && c.on.every(x.has)); const o = named(c?.u); return o && (x.has(o) || x.not(o)) ? x.has(o) : !x.split;
}
export function ofNow(url: string | undefined, x: Pick<Its, 'keys' | 'has'>, o?: string, keys: readonly string[] = x.keys): Of { const by = o ?? named(url); return { ...(by ? { o: by } : {}), ...(by && x.has(by) ? {} : { on: keys }) }; }
export const itsCover = (x: Its, from: readonly ((Keyed & { cover?: string }) | undefined)[]): string | undefined => from.find((w) => w?.cover && (x.card || !x.split || named(w.cover)) && isIts(ofNow(w.cover, x, undefined, keysOf(w)), x))?.cover;
