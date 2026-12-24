// The history as its page lists it. What history.ts keeps by a work's key is brought together here where two records are
// one work: the same number in a catalogue, the same place in an extension, joined by hand, or a name both have beside an
// author (works.ts asks for the proof, so a one-shot and its series stay two). Nothing kept is changed by that: a row
// knows every record it stands for, and what is taken away is taken from each of them, and given back to each.
import { fold } from '../util/arNorm';
import { mayKeep } from './gate';
import { chaptersShown } from './policy';
import { forgetChapter, forgetWorks, joinHist, type HistChapter, type HistWork } from './history';
import { keep, type Keep } from './keep';
import { normTitle, readTitle, shownTitle } from './titles';
import { joined } from './twins';
import type { LibraryEntry, Work, WorkFacts } from './types';
import { dayOf, dayStart } from './upcoming';
import { buildWorks, keysOf, type HandLinks } from './works';

export interface HistRecord extends HistWork { /** The records it stands for; the first is the work's own key. */ keys: string[] }
/** One line of the page. */
export interface HistLine { key: string; keys: string[]; work: Work; title: string; /** The name the words were found in, when it is not the one shown. */ by?: string; at: number; last: HistChapter; /** Chapters of it in the history. */ n: number }
export interface HistDay { day: number; at: number; rows: HistLine[] }

const rank = (k: string): number => (k.startsWith('al:') ? 0 : k.startsWith('md:') ? 1 : k.startsWith('mb:') ? 2 : 3);
const facts = (w: Work, at: string): WorkFacts => ({ from: w.ids.al ? 'al' : w.ids.md?.length ? 'md' : w.ids.mb ? 'mb' : at.replace(/^src:/, '').split('|')[0], at, ids: w.ids, titles: w.titles, authors: w.authors, year: w.year, format: w.format, origin: w.origin, synopses: [], adult: w.adult || undefined, full: true, ...(w.doujinshi ? { doujinshi: true } : {}) });
const names = new WeakMap<Work, string[]>();
function namesOf(w: Work): string[] { let l = names.get(w); if (!l) names.set(w, (l = [...new Set(w.titles.map((t) => normTitle(readTitle(t.text).base || t.text)).filter((x) => x.length > 1))])); return l; }

/** Every record once, those of one work together. `entries`: the library, whose works know the most keys. */
export function joinRecords(all: ReadonlyMap<string, HistWork>, o: { entries?: readonly Pick<LibraryEntry, 'workKey' | 'work'>[]; hand?: HandLinks } = {}): Map<string, HistRecord> {
  const recs = [...all].filter(([, h]) => h?.c?.length); const up = recs.map((_, i) => i); const top = (i: number): number => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const ids = recs.map(([k, h]) => new Set([k, ...keysOf(h.w)])); const apart = o.hand?.apart ?? []; const group = new Map<number, number[]>(recs.map((_, i) => [i, [i]]));
  const one = (l: number[], f: (w: Work) => string | number | undefined): Set<string | number> => new Set(l.map((i) => f(recs[i][1].w)).filter((x): x is string | number => x !== undefined));
  const unite = (a: number, b: number, hand = false): void => {
    const x = top(a), y = top(b); if (x === y) return; const l = [...group.get(x)!, ...group.get(y)!];
    // (Two numbers in one catalogue are two works, and what the reader split stays split.)
    if (!hand && (one(l, (w) => w.ids.al).size > 1 || one(l, (w) => w.ids.mb).size > 1)) return;
    if (apart.some(([p, q]) => l.some((i) => ids[i].has(p)) && l.some((i) => ids[i].has(q)))) return;
    up[y] = x; group.set(x, l); group.delete(y);
  };
  const owner = new Map<string, number>(); ids.forEach((s, i) => { for (const k of s) { const had = owner.get(k); if (had === undefined) owner.set(k, i); else unite(had, i); } });
  for (const e of o.entries ?? []) { const at = [...new Set([e.workKey, ...keysOf(e.work)].map((k) => owner.get(k)).filter((x): x is number => x !== undefined))]; for (let i = 1; i < at.length; i++) unite(at[0], at[i]); }
  for (const [a, b] of o.hand?.same ?? []) { const x = owner.get(a), y = owner.get(b); if (x !== undefined && y !== undefined) unite(x, y, true); }
  // The same name: works.ts weighs only those that share one.
  const byName = new Map<string, number[]>(); recs.forEach(([, h], i) => { for (const n of namesOf(h.w)) { const l = byName.get(n); if (l) l.push(i); else byName.set(n, [i]); } });
  const near = new Set<number>(); for (const l of byName.values()) if (new Set(l.map(top)).size > 1) for (const i of l) near.add(i);
  if (near.size) { const { of } = buildWorks([...near].map((i) => facts(recs[i][1].w, recs[i][0])), o.hand); const first = new Map<string, number>(); for (const i of near) { const k = of.get(recs[i][0]); if (!k) continue; const had = first.get(k); if (had === undefined) first.set(k, i); else unite(had, i); } }

  const kept = new Map((o.entries ?? []).map((e) => [e.workKey, e.work])); const out = new Map<string, HistRecord>();
  for (const l of group.values()) {
    if (l.length === 1) { const [k, h] = recs[l[0]]; out.set(k, { ...h, keys: [k] }); continue; }
    // (The work that is known best gives the row its key, its name and its cover.)
    const order = l.map((i) => recs[i]).sort((a, b) => Number(kept.has(b[0])) - Number(kept.has(a[0])) || rank(a[0]) - rank(b[0]) || b[1].c[0].at - a[1].c[0].at); let h = order[0][1];
    for (const [, x] of order.slice(1)) h = { ...joinHist(h, x), w: joined(h.w, x.w) }; out.set(order[0][0], { ...h, keys: order.map(([k]) => k) });
  }
  return out;
}

/** The number a chapter goes by: a part of one is «81.2» (its key says which part, `n` only the chapter). */
export function numberOf(c: { k: string; n?: number }): string | undefined { const p = /#(\d+)$/.exec(c.k)?.[1]; return c.n === undefined ? undefined : p && Number.isInteger(c.n) ? `${c.n}.${p}` : String(c.n); }

const hays = new WeakMap<Work, string>();
const hayOf = (w: Work): string => { let s = hays.get(w); if (s === undefined) hays.set(w, (s = fold([...w.titles.map((t) => t.text), ...w.authors].join('\n')))); return s; };
/** By day, the last read first. `q`: in its names, its authors, the last chapter's number or name, or the extension it
 *  was read from (`source`). */
export function historyLines(all: ReadonlyMap<string, HistRecord>, o: { q?: string; show?: (w: Work) => boolean; title?: Parameters<typeof shownTitle>[1]; source?: (id: string) => string } = {}): HistDay[] {
  const show = o.show ?? ((w: Work): boolean => mayKeep(w)), words = fold(o.q ?? '').split(' ').filter(Boolean); const lines: HistLine[] = [];
  for (const [key, h] of all) {
    if (!show(h.w)) continue; const c = chaptersShown(h.w, h.c, (x) => x.t), last = c[0]; if (!last) continue; let by: string | undefined;
    if (words.length) {
      const hay = hayOf(h.w), rest = fold(`${numberOf(last) ?? ''}\n${last.t ?? ''}\n${o.source?.(last.r.split('|', 1)[0]) ?? ''}`); if (!words.every((w) => hay.includes(w) || rest.includes(w))) continue;
      by = h.w.titles.find((t) => { const f = fold(t.text); return words.some((w) => f.includes(w)); })?.text;
    }
    const title = shownTitle(h.w, { origin: h.w.origin, ...o.title }); if (by && words.some((w) => fold(title).includes(w))) by = undefined;
    lines.push({ key, keys: h.keys, work: h.w, title, ...(by ? { by } : {}), at: last.at, last, n: c.length });
  }
  const days = new Map<number, HistLine[]>(); for (const x of lines.sort((a, b) => b.at - a.at)) { const d = dayOf(x.at), l = days.get(d); if (l) l.push(x); else days.set(d, [x]); }
  return [...days].map(([day, rows]) => ({ day, at: dayStart(day), rows }));
}

type Undo = () => Promise<void>;
/** The last chapter of a row taken away in every record that has it. */
export async function forgetLast(x: Pick<HistLine, 'keys' | 'last'>, k: Keep = keep()): Promise<Undo> {
  const back: Undo[] = []; for (const key of x.keys) back.push(await forgetChapter(key, x.last.k, k)); return async () => { for (const f of back.reverse()) await f(); };
}
export const forgetRow = (x: Pick<HistLine, 'keys'>, k: Keep = keep()): Promise<Undo> => forgetWorks(x.keys, k);
