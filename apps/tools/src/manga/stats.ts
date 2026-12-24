// What the library and the history add up to: works, chapters, time, by type and language, days in a row. Works that may
// not be shown are in none of the numbers, nor is the time spent on them.
import { mayKeep } from './gate';
import { chaptersShown } from './policy';
import type { HistWork } from './history';
import { kindsOf, type Kind, type ShelfRow } from './shelf';
import type { Lang, Work } from './types';
import { dayOf, dayStart, type Day } from './upcoming';
import { isOver } from './updates';

const DAYS_MAX = 30 * 366; // (A clock once set wrong does not make a chart of a century.)
export interface Share<T extends string> { id: T; works: number; chapters: number; seconds: number }
export interface MangaStats {
  works: number; /** Read to the end of everything there will be. */ finished: number; started: number; unread: number; local: number; tracked: number;
  chapters: { total: number; read: number; downloaded: number };
  /** From the history, within the time asked for. */
  read: { seconds: number; chapters: number; works: number; days: number };
  kinds: Share<Kind>[]; langs: Share<Lang>[];
  streak: { now: number; best: number; /** Read today already: the row grows tomorrow. */ today: boolean };
  /** Every day of the time asked for (at most the last thirty years), the oldest first: for the chart. */
  days: { day: Day; at: number; seconds: number; chapters: number }[];
  /** The reader's own scores, out of 100. */
  score?: { mean: number; n: number };
}
/** `since`: only what was read from that moment on (the library's own numbers are always those of now). */
export function mangaStats(o: { rows: readonly ShelfRow[]; history: ReadonlyMap<string, HistWork>; now: number; since?: number; show?: (w: Work) => boolean }): MangaStats {
  const show = o.show ?? ((w: Work): boolean => mayKeep(w)); const rows = o.rows.filter((r) => show(r.entry.work)), hist = [...o.history].filter(([, h]) => show(h.w) && (!h.c.length || chaptersShown(h.w, h.c, (c) => c.t).length > 0)); const sum = (f: (r: ShelfRow) => number): number => rows.reduce((n, r) => n + f(r), 0);
  const today = dayOf(o.now), from = o.since === undefined ? -Infinity : dayOf(o.since); const days = new Map<Day, [number, number]>(), every = new Set<Day>(); const kinds = new Map<Kind, Share<Kind>>(), langs = new Map<Lang, Share<Lang>>();
  const of = <T extends string>(m: Map<T, Share<T>>, id: T): Share<T> => { let x = m.get(id); if (!x) m.set(id, (x = { id, works: 0, chapters: 0, seconds: 0 })); return x; };
  for (const r of rows) { for (const k of r.kinds) of(kinds, k).works++; if (r.lang ?? r.info.lang) of(langs, (r.lang ?? r.info.lang)!).works++; }
  let seconds = 0, chapters = 0, works = 0;
  for (const [, h] of hist) {
    let any = false; const ks = kindsOf(h.w);
    for (const [day, lang, s, c] of h.d) {
      if (s >= 60 || c) every.add(day); if (day < from || day > today) continue; any = true; seconds += s; chapters += c; const d = days.get(day); if (d) { d[0] += s; d[1] += c; } else days.set(day, [s, c]);
      for (const k of ks) { const x = of(kinds, k); x.seconds += s; x.chapters += c; } if (lang) { const x = of(langs, lang); x.seconds += s; x.chapters += c; }
    }
    if (any) works++;
  }
  // (A day not over yet does not break the row.)
  const read = [...every].filter((d) => d <= today).sort((a, b) => a - b); let best = 0, run = 0, now = 0; read.forEach((d, i) => { run = i && read[i - 1] === d - 1 ? run + 1 : 1; best = Math.max(best, run); if (d === today || d === today - 1) now = run; });
  const first = Math.max(o.since === undefined ? Math.min(today, ...days.keys()) : from, today - DAYS_MAX); const scored = rows.filter((r) => r.mine); const by = <T extends string>(m: Map<T, Share<T>>): Share<T>[] => [...m.values()].sort((a, b) => b.works - a.works || b.seconds - a.seconds);
  return {
    works: rows.length, finished: rows.filter((r) => r.total > 0 && !r.unread && isOver(r.entry.work, r.info, o.now)).length, started: rows.filter((r) => r.started).length, unread: rows.filter((r) => r.unread > 0).length, local: rows.filter((r) => r.local).length, tracked: rows.filter((r) => r.tracked).length,
    chapters: { total: sum((r) => r.total), read: sum((r) => r.read), downloaded: sum((r) => r.downloaded) }, read: { seconds, chapters, works, days: days.size }, kinds: by(kinds), langs: by(langs), streak: { now, best, today: every.has(today) },
    days: Array.from({ length: today - first + 1 }, (_, i) => { const d = first + i, x = days.get(d); return { day: d, at: dayStart(d), seconds: x?.[0] ?? 0, chapters: x?.[1] ?? 0 }; }),
    ...(scored.length ? { score: { mean: scored.reduce((n, r) => n + r.mine!, 0) / scored.length, n: scored.length } } : {}),
  };
}
