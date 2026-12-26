import { getLang } from '../i18n';
import type { ChapterTable } from './chapters';
import { addJobs, habitOf, jobsOf, notDeleted, planOf, startJobs, takeOut, type MangaJob } from './jobs';
import { choice, obj, oneOf, strings } from './keep';
import { langMatch, langTag } from './lang';
import { categories, libraryEntry, marksOf } from './library';
import { mangaPrefs } from './prefs';
import type { ReadMarks } from './readMarks';
import { shownTitle } from './titles';
import type { ChapterKey, ChapterRow, Lang, LibraryEntry, Work } from './types';
import { inCategories } from './upcoming';
import { chapterOf } from './updateRows';
import type { Found } from './updates';

export const AHEAD_BY = [0, 2, 3, 5, 10] as const;
export const AFTER = [0, 1, 2, 3, 4, 5] as const;
export interface Habits {
  fresh: boolean; freshOut: string[];
  ahead: (typeof AHEAD_BY)[number];
  after: (typeof AFTER)[number]; marked: boolean; keepOf: string[];
}
export const habits = choice<Habits>('kt.manga.habits', (x) => {
  const o = obj(x); return { fresh: o.fresh === true, freshOut: strings(o.freshOut), ahead: oneOf(o.ahead, AHEAD_BY, 0), after: oneOf(o.after, AFTER, 0), marked: o.marked === true, keepOf: strings(o.keepOf) };
});
export const leftOut = (cats: readonly string[], out: readonly string[], there: readonly string[] = categories({ all: true }).map((c) => c.id)): boolean => !inCategories(cats.filter((c) => there.includes(c)), { in: [], out });

const PREFER = { preferred: 'lang', english: 'english', romaji: 'romaji', native: 'native' } as const;
const title = (w: Work): string => shownTitle(w, { lang: getLang(), prefer: PREFER[mangaPrefs().titles], origin: w.origin });
const whole = (k: ChapterKey): ChapterKey => k.split('#', 1)[0];
export const jobRead = (j: Pick<MangaJob, 'chapterKey' | 'info'>, m: ReadMarks): boolean => m.isRead({ key: j.chapterKey, number: j.info.number, ...(j.info.volume ? { volume: j.info.volume } : {}), ...(j.info.part ? { part: j.info.part } : {}), releases: [], order: 0 });

export async function foundNew(found: readonly Found[]): Promise<number> {
  const h = habits.get(); if (!h.fresh || !found.length || !(await startJobs())) return 0; const jobs: MangaJob[] = []; let n = 0;
  for (const f of found) {
    const e = libraryEntry(f.key); if (!e || leftOut(e.category, h.freshOut)) continue; const m = marksOf(e.work); const rows = f.rows.map(chapterOf).filter((r) => !m.isRead(r));
    for (const [i, row] of rows.entries()) { const p = planOf(e.work, { rows }, [rows[i]], { title: title(e.work), prefs: { ...habitOf(e.work), lang: row.releases[0].lang } }); const go = notDeleted(e.work, p.jobs); jobs.push(...go); if (go.length) n += p.chapters; }
  }
  if (jobs.length) await addJobs(jobs); return n;
}
export async function readOn(w: Work, t: Pick<ChapterTable, 'rows'>, key: ChapterKey, lang: Lang): Promise<number> {
  const n = habits.get().ahead; if (!n || !libraryEntry(w) || !(await startJobs())) return 0; const rows = [...t.rows].sort((a, b) => a.order - b.order), at = rows.findIndex((r) => r.key === whole(key)); if (at < 0) return 0;
  const m = marksOf(w), has = (r: ChapterRow): boolean => [...r.releases, ...(r.parts ?? []).flatMap((p) => p.releases)].some((x) => x.access === 'open' && langMatch(x.lang, lang) > 0);
  const p = planOf(w, t, rows.slice(at + 1).filter((r) => !m.isRead(r) && has(r)).slice(0, n), { title: title(w), prefs: { ...habitOf(w), lang } }); const go = notDeleted(w, p.jobs); if (go.length) await addJobs(go); return new Set(go.map((j) => whole(j.chapterKey))).size;
}

const placeOf = (k: ChapterKey): [string, number] | null => { const m = /^(?:v([^/]+)\/)?n:(\d+(?:\.\d+)?)/.exec(k); return m ? [m[1] === undefined ? 'n' : 'v', (m[1] === undefined ? 0 : (Number.parseFloat(m[1]) || 0) * 1e5) + Number(m[2])] : null; };
async function mayGo(w: Work | Pick<Work, 'key' | 'ids' | 'sourceRefs'>, jobs: readonly MangaJob[], h: Habits): Promise<MangaJob[]> {
  if (!jobs.length) return []; const e: LibraryEntry | null = libraryEntry(jobs[0].workKey) ?? libraryEntry(w.key); if (leftOut(e?.category ?? [], h.keepOf)) return [];
  return (await import('./lastPlaces')).mayGo(e ? e.work : w, jobs);
}
async function drop(w: Parameters<typeof mayGo>[0], jobs: readonly MangaJob[], h: Habits): Promise<boolean> { const go = await mayGo(w, jobs, h); if (!go.length) return false; await takeOut(go.map((j) => j.id)).commit(); return true; }

export async function finishedReading(w: Work | Pick<Work, 'key' | 'ids' | 'sourceRefs'>, key: ChapterKey, lang?: Lang): Promise<boolean> {
  const h = habits.get(); if (!h.after || !(await startJobs())) return false; const ready = jobsOf(w).filter((j) => j.stage === 'ready'); const langs = (l: readonly MangaJob[]): number => new Set(l.map((j) => langTag(j.release.lang))).size;
  let hit = ready.filter((j) => j.chapterKey === key || j.chapterKey.startsWith(`${key}#`));
  if (h.after > 1) {
    const me = placeOf(key); if (!me) return false; const mine = ready.filter((j) => !lang || langTag(j.release.lang) === langTag(lang)); const before = new Map<number, MangaJob[]>();
    for (const j of mine) { const p = placeOf(j.chapterKey); if (p && p[0] === me[0] && p[1] < me[1]) before.set(p[1], [...(before.get(p[1]) ?? []), j]); }
    const m = marksOf(w as Work); hit = (before.get([...before.keys()].sort((a, b) => b - a)[h.after - 2]) ?? []).filter((j) => jobRead(j, m));
  }
  const go = lang ? hit.filter((j) => langTag(j.release.lang) === langTag(lang)) : langs(hit) > 1 ? [] : hit; return drop(w, go, h);
}

const UNDO = 12_000; const due = new Map<string, { w: Work; keys: Set<ChapterKey> }>(); let timer: ReturnType<typeof setTimeout> | undefined;
export function markedRead(w: Work, keys: readonly ChapterKey[], wait = UNDO): void {
  if (!keys.length || !habits.get().marked) return; const d = due.get(w.key) ?? { w, keys: new Set<ChapterKey>() }; for (const k of keys) d.keys.add(whole(k)); due.set(w.key, d); clearTimeout(timer); timer = setTimeout(() => void sweepMarked().catch(() => undefined), wait);
}
export async function sweepMarked(): Promise<number> {
  const list = [...due.values()]; due.clear(); const h = habits.get(); if (!h.marked || !list.length || !(await startJobs())) return 0; let n = 0;
  for (const { w, keys } of list) { const m = marksOf(w); const mine = jobsOf(w).filter((j) => j.stage === 'ready' && keys.has(whole(j.chapterKey)) && jobRead(j, m)); if (await drop(w, mine, h)) n += mine.length; }
  return n;
}
