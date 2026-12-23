// How the search of the whole app orders what it finds (views/findAll.ts): plain data in, plain data out
// (tests/navplaces.cjs). Every word typed must be there; a name that is the words, or starts with them, comes first.
import { fold } from '../util/arNorm';

export interface Findable { label: string; /** Other words it is found by (its place, its hint). */ more?: string }
/** (A library's thousands are looked through on every letter: each name folded once.) */
const folded = new WeakMap<Findable, { name: string; all: string }>();
const foldOf = (x: Findable): { name: string; all: string } => { let f = folded.get(x); if (!f) { const name = fold(x.label); folded.set(x, f = { name, all: `${name} ${fold(x.more ?? '')}` }); } return f; };
/** 0 when it does not match; the higher, the closer. */
export function rank(q: string, x: Findable): number {
  const words = fold(q).split(/\s+/).filter(Boolean); if (!words.length) return 0;
  const { name, all } = foldOf(x); const whole = words.join(' ');
  if (!words.every((w) => all.includes(w))) return 0;
  if (name === whole) return 100;
  if (name.startsWith(whole)) return 80 - Math.min(20, name.length / 10);
  const starts = (w: string) => name.split(/[^\p{L}\p{N}]+/u).some((n) => n.startsWith(w));
  if (words.every(starts)) return 60 - Math.min(20, name.length / 10);
  return words.every((w) => name.includes(w)) ? 30 : 10;
}
/** The closest first, those equally close in the order given. */
export function pickBest<T extends Findable>(q: string, xs: T[], max: number): T[] {
  return xs.map((x, i) => ({ x, i, s: rank(q, x) })).filter((e) => e.s > 0).sort((a, b) => b.s - a.s || a.i - b.i).slice(0, max).map((e) => e.x);
}
