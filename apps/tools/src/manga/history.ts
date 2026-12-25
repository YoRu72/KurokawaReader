// What was read and when: one record a work, with its chapters, the time spent and the days it was read on. The list
// shows a work once, at the last chapter opened. Nothing is written in private reading, and what is for adults is not
// listed, counted or hinted at while it is switched off.
import { partsKept } from './partPlace';
import { fold } from '../util/arNorm';
import { mayKeep } from './gate';
import { chaptersShown } from './policy';
import { keep, type Keep, type Op } from './keep';
import { isPrivate } from './private';
import { offKept } from './samePage';
import { shownTitle } from './titles';
import type { ChapterKey, Lang, Work } from './types';
import { dayOf, dayStart } from './upcoming';
import { keysOf } from './works';

export interface HistChapter { k: ChapterKey; n?: number; t?: string; l?: Lang; /** The release read, the page (from 0) and how many it has. */ r: string; p: number; of: number; /** The place within that page (samePage.ts). */ o?: number; at: number; /** Seconds. */ s: number; /** Read to its end. */ d?: 1 }
export interface HistWork { w: Work; /** The last read first. */ c: HistChapter[]; /** Day, language, seconds, chapters finished. */ d: [number, Lang, number, number][] }
const CHAPTERS_MAX = 5000; export const histKey = (work: string): string => `hist:${work}`;
const card = (w: Work): Work => { const { relations: _r, banner: _b, books: _v, ...rest } = w; const parts = partsKept(w); return { ...rest, synopses: [], ...(parts?.length ? { parts } : {}), titles: w.titles.slice(0, 6) }; };

/** Two records of what turned out to be one work. */
export function joinHist(a: HistWork, b: HistWork): HistWork {
  const c = new Map<string, HistChapter>(); for (const x of [...a.c, ...b.c]) { const o = c.get(x.k); c.set(x.k, !o ? x : { ...(o.at >= x.at ? o : x), s: o.s + x.s, ...(o.d || x.d ? { d: 1 as const } : {}) }); }
  const d = new Map<string, [number, Lang, number, number]>(); for (const x of [...a.d, ...b.d]) { const k = `${x[0]} ${x[1]}`, o = d.get(k); d.set(k, o ? [x[0], x[1], o[2] + x[2], o[3] + x[3]] : [...x]); }
  return { w: a.w, c: [...c.values()].sort((x, y) => y.at - x.at), d: [...d.values()].sort((x, y) => x[0] - y[0]) };
}
export interface Reading { key: ChapterKey; number?: number | null; title?: string; lang?: Lang; releaseId: string; page: number; pages: number; off?: number; /** Seconds read since the last note (ReadClock). */ seconds?: number; done?: boolean }
/** Noted when a page has settled, a chapter ends, or the reader is left. False: private, nothing was written. */
export async function noteReading(w: Work, x: Reading, o: { now?: number; keep?: Keep } = {}): Promise<boolean> {
  if (isPrivate(w, x.releaseId)) return false; const k = o.keep ?? keep(), now = o.now ?? Date.now(), s = Math.min(3600, Math.max(0, Math.round(x.seconds ?? 0))), l = x.lang ?? ''; const to = histKey(w.key), others = keysOf(w).filter((y) => y !== w.key).map(histKey);
  await k.together([to, ...others], async (is) => {
    // (Read before a catalogue knew it: brought along from its older keys, in the same write that takes them away. Two
    // numbers of AniList are two works, whatever address they share.)
    const ops: Op[] = []; let h = (is.get(to) as HistWork | undefined) ?? { w: card(w), c: [], d: [] }; for (const y of others) { const o = is.get(y) as HistWork | undefined; if (!o || (o.w.ids.al && w.ids.al && o.w.ids.al !== w.ids.al)) continue; h = joinHist(h, o); ops.push([y, undefined]); }
    const was = h.c.find((c) => c.k === x.key); const first = !!x.done && !was?.d;
    const c: HistChapter = { k: x.key, ...(x.number !== undefined && x.number !== null ? { n: x.number } : {}), ...(x.title ? { t: x.title.slice(0, 120) } : {}), ...(l ? { l } : {}), r: x.releaseId, p: Math.max(0, Math.floor(x.page)), of: Math.max(0, Math.floor(x.pages)), ...offKept(x.off), at: now, s: (was?.s ?? 0) + s, ...(x.done || was?.d ? { d: 1 as const } : {}) };
    const day = dayOf(now), d = h.d.map((y): HistWork['d'][number] => [...y]); const today = d.find((y) => y[0] === day && y[1] === l); if (today) { today[2] += s; if (first) today[3]++; } else if (s || first) d.push([day, l, s, first ? 1 : 0]);
    await k.write([...ops, [to, { w: card(w), c: [c, ...h.c.filter((y) => y.k !== x.key)].slice(0, CHAPTERS_MAX), d } satisfies HistWork]]);
  });
  return true;
}
const STILL = 120_000;
/** The time spent reading: a page left open counts for two minutes at most, and nothing while the app is away. */
export class ReadClock {
  private at: number | null = null; private sum = 0;
  constructor(private now: () => number = Date.now) {}
  /** Reading begins, or a page was turned. */
  turn(): void { const t = this.now(); if (this.at !== null) this.sum += Math.min(STILL, Math.max(0, t - this.at)); this.at = t; }
  /** Being read now: not away, and a page turned lately (a reader left open on the table is not reading). */
  get running(): boolean { return this.at !== null && this.now() - this.at < STILL; }
  pause(): void { if (this.at !== null) { this.turn(); this.at = null; } }
  /** Seconds since this was last asked. */
  take(): number { if (this.at !== null) this.turn(); const s = Math.floor(this.sum / 1000); this.sum -= s * 1000; return s; }
}

/* ---------- the list ---------- */
export const allHistory = (k: Keep = keep()): Promise<Map<string, HistWork>> => k.many<HistWork>('hist:');
export interface HistRow { key: string; work: Work; title: string; at: number; last: HistChapter; /** Chapters of it in the history. */ n: number }
/** By day, the last read first. `q`: in its names, its authors, or the last chapter's number. */
export function historyDays(all: ReadonlyMap<string, HistWork>, o: { q?: string; show?: (w: Work) => boolean; title?: Parameters<typeof shownTitle>[1] } = {}): { day: number; at: number; rows: HistRow[] }[] {
  const show = o.show ?? ((w: Work): boolean => mayKeep(w)), words = fold(o.q ?? '').split(' ').filter(Boolean); const days = new Map<number, HistRow[]>();
  const rows = [...all].map(([key, h]): [string, HistWork] => [key, h.c.length && show(h.w) ? { ...h, c: [...chaptersShown(h.w, h.c, (c) => c.t)] } : { ...h, c: [] }]).filter(([, h]) => h.c.length).filter(([, h]) => { if (!words.length) return true; const hay = fold([...h.w.titles.map((t) => t.text), ...h.w.authors, String(h.c[0].n ?? ''), h.c[0].t ?? ''].join('\n')); return words.every((w) => hay.includes(w)); });
  for (const [key, h] of rows.sort((a, b) => b[1].c[0].at - a[1].c[0].at)) { const r: HistRow = { key, work: h.w, title: shownTitle(h.w, o.title), at: h.c[0].at, last: h.c[0], n: h.c.length }; const d = dayOf(r.at), l = days.get(d); if (l) l.push(r); else days.set(d, [r]); }
  return [...days].map(([day, l]) => ({ day, at: dayStart(day), rows: l }));
}
/** Where reading goes on: in the chapter left in the middle, or after the one read last. */
export const resumeAt = (c: HistChapter): { open: ChapterKey; releaseId: string; page: number } | { after: ChapterKey; releaseId: string } => (c.d || (c.of > 0 && c.p >= c.of - 1) ? { after: c.k, releaseId: c.r } : { open: c.k, releaseId: c.r, page: c.p });

/* ---------- taken away ---------- */
type Undo = () => Promise<void>;
/** What was taken away joined with what was read since. */
const backIn = (now: HistWork | undefined, away: HistWork | undefined): HistWork | undefined => (now && away ? joinHist(now, away) : now ?? away);
/** One chapter's line, everything of these works, or all of it — the time and the days too. Each answers how to take it
 *  back. (Read marks stay; library.ts hideReading takes a work off «continue reading».) */
export async function forgetChapter(work: string, chapter: ChapterKey, k: Keep = keep()): Promise<Undo> {
  let away: HistWork | undefined; await k.change<HistWork>(histKey(work), (h) => { const x = h?.c.find((c) => c.k === chapter); if (!h || !x) return h; const c = h.c.filter((y) => y !== x); if (!c.length) { away = h; return undefined; }
    // (Its time goes from the day it was last read on, as far as that day holds it.)
    let s = x.s; let done = x.d ? 1 : 0; const gone: HistWork['d'] = []; const d = h.d.map((y): HistWork['d'][number] => [...y]).sort((a, b) => b[0] - a[0]); for (const y of d) { if (y[0] > dayOf(x.at) || (x.l ?? '') !== y[1]) continue; const t = Math.min(s, y[2]), n = done && y[3] ? 1 : 0; y[2] -= t; s -= t; y[3] -= n; done -= n; if (t || n) gone.push([y[0], y[1], t, n]); if (!s && !done) break; }
    away = { w: h.w, c: [x], d: gone }; return { ...h, c, d: d.filter((y) => y[2] || y[3]).reverse() }; });
  return async () => { await k.change<HistWork>(histKey(work), (h) => backIn(h, away)); };
}
export async function forgetWorks(works: readonly string[], k: Keep = keep()): Promise<Undo> {
  const keys = works.map(histKey); const was = await k.together(keys, async (is) => { await k.write(keys.map((x) => [x, undefined])); return is as Map<string, HistWork>; });
  return () => k.together([...was.keys()], (is) => k.write([...was].map(([x, h]) => [x, backIn(is.get(x) as HistWork | undefined, h)])));
}
/** Everything. Works that are hidden just now go too: the history is empty after this, whatever is switched on later. */
export async function clearHistory(k: Keep = keep()): Promise<Undo> { return forgetWorks([...(await allHistory(k)).keys()], k); }
