// Manga downloads as the section sees them: which chapters to fetch and from where, the queue over the part that does
// the work (jobsNative.ts), and what is on the device. Nothing here downloads: the queue, the pages and the files are
// the native side's, which goes on while the page is closed; this keeps a copy, told of every change.
//  - A chapter is one file in one language and edition: asked for again, from whatever group, it is not fetched twice.
//  - Its release is the one the reader's habit picks; the others in that language go along, so that one which dies is
//    replaced by the next best without asking.
import { getSettings } from '../settings';
import { layoutNow } from '../downloads/layoutRuntime';
import { APP_FOLDER, joinPath, safeName, showFolder, type Taken } from '../downloads/layout';
import { setItemWithRecovery } from '../storage/recovery';
import type { ChapterTable } from './chapters';
import { jobsNative, type JobEvent, type JobOptions, type MangaJob } from './jobsNative';
import { mangaEngine } from './engine';
import { choicesFor } from './library';
import { langMatch, langTag } from './lang';
import { onPassed } from './passes';
import { adultOn, isAdult, mayShow, onPolicyChange } from './policy';
import { mangaPrefs, readingLangs } from './prefs';
import type { Taste } from './releaseOrder';
import { byLanguage, choicesOf, compareReleases, groupKey, pick, type Choice, type ReleasePrefs } from './releases';
import { keysOf } from './works';
import { prefersUncensored, setsOf } from './workStore';
import type { ChapterKey, ChapterRow, Lang, Release, Work } from './types';

export type { MangaJob, JobError } from './jobsNative';

/* ---------- how they run ---------- */
export interface JobPrefs { /** Chapters at once. */ atOnce: number; wifiOnly: boolean; /** A chapter's file is deleted once it has been read. */ deleteRead: boolean }
const PREFS = 'kt.manga.jobs'; const FOLDERS = 'kt.manga.folders';
export const AT_ONCE = [1, 2, 3, 5] as const;
const json = <T extends object>(k: string, empty: T): T => { try { const v = JSON.parse(localStorage.getItem(k) ?? 'null') as T | null; return v && typeof v === 'object' && !Array.isArray(v) ? v : empty; } catch { return empty; } };
/** This device's, not a profile's. «Wi-Fi only» is the app's own switch until it is set here. */
export function jobPrefs(): JobPrefs {
  const v = json<Partial<JobPrefs>>(PREFS, {});
  return { atOnce: AT_ONCE.find((n) => n === v.atOnce) ?? 2, wifiOnly: typeof v.wifiOnly === 'boolean' ? v.wifiOnly : getSettings().power?.wifiOnly === true, deleteRead: v.deleteRead === true };
}
export async function setJobPrefs(patch: Partial<JobPrefs>): Promise<void> { setItemWithRecovery(PREFS, JSON.stringify({ ...json<Partial<JobPrefs>>(PREFS, {}), ...patch })); await sendOptions(); changed(); }
const rootNow = (): string | undefined => { const r = layoutNow()?.root; return r ? joinPath(r, APP_FOLDER) : undefined; };
const options = (): JobOptions => { const p = jobPrefs(), root = rootNow(); return { atOnce: p.atOnce, wifiOnly: p.wifiOnly, quiet: !mayShow({ adult: true, format: 'manga' }, 'notify'), ...(root ? { root } : {}) }; };
async function sendOptions(): Promise<void> { await jobsNative()?.mangaJobAdd({ options: options() }); }

/* ---------- the copy kept here ---------- */
const all = new Map<string, MangaJob>(); let line: string[] = []; const out = new Set<string>(); const subs = new Set<() => void>();
let started: Promise<boolean> | null = null; let off: (() => void) | null = null; let offPolicy: (() => void) | null = null; let told = false;
/** Everyone listening is told once for all the changes of one turn. */
function changed(): void { if (told) return; told = true; queueMicrotask(() => { told = false; for (const f of [...subs]) f(); }); }
export function onJobs(f: () => void): () => void { subs.add(f); return () => { subs.delete(f); }; }
function take(e: JobEvent): void {
  let strange = false;
  for (const l of e.jobs) {
    const was = all.get(l.id); if (!was) { strange = true; continue; }
    const { pause: _p, error: _e, tried: _t, speed: _s, file: _f, doneAt: _d, ...asked } = was; all.set(l.id, { ...asked, ...l });
  }
  for (const id of e.gone ?? []) { all.delete(id); out.delete(id); } if (e.gone?.length) line = line.filter((id) => all.has(id));
  if (strange) void again(); changed();
}
async function again(): Promise<void> { const n = jobsNative(); if (!n) return; const { jobs } = await n.mangaJobList(); all.clear(); for (const j of jobs) all.set(j.id, j); line = jobs.map((j) => j.id); changed(); }
/** Asks what is there, once; false where chapters cannot be downloaded. */
export function startJobs(): Promise<boolean> {
  return (started ??= (async () => {
    const n = jobsNative(); if (!n) { started = null; return false; }
    // (What changes while the list is on its way is kept and applied to it.)
    let early: JobEvent[] | null = []; off?.(); off = n.onMangaJob((e) => { if (early) early.push(e); else take(e); });
    await again(); const e = early; early = null; for (const x of e) take(x);
    offPolicy ??= onPolicyChange(() => { void sendOptions(); changed(); }); await sendOptions(); return true;
  })().catch((e: unknown) => { started = null; throw e; }));
}
/** Forgets the copy (tests, a profile's page closed for good); the queue itself goes on. */
export function stopJobs(): void { off?.(); off = null; offPolicy?.(); offPolicy = null; started = null; all.clear(); line = []; out.clear(); changed(); }

/** Every job but those just deleted, the waiting ones in the order they run. */
export const mangaJobs = (): MangaJob[] => line.filter((id) => !out.has(id)).map((id) => all.get(id)).filter((j): j is MangaJob => !!j);
export const jobShown = (j: Pick<MangaJob, 'work' | 'workKey' | 'workTitle'>): boolean => mayShow({ ...j.work, key: j.workKey, title: j.workTitle, mine: true }, 'library');
type Known = Pick<Work, 'key' | 'ids' | 'sourceRefs'>;
/** A work's jobs, under any key it ever had. */
export function jobsOf(w: Known): MangaJob[] { const k = new Set(keysOf(w)); return mangaJobs().filter((j) => k.has(j.workKey)); }
/** The chapter's job in this language (any, when none is said): what the chapter's row shows, and what the reader opens. */
export function jobFor(w: Known, key: ChapterKey, lang?: Lang): MangaJob | undefined {
  const mine = jobsOf(w).filter((j) => j.chapterKey === key && (!lang || langMatch(j.release.lang, lang) > 0)); return mine.find((j) => j.stage === 'ready') ?? mine[0];
}
/** What a work's files take on the device. */
export const storageOf = (jobs: readonly MangaJob[]): number => jobs.reduce((n, j) => n + (j.stage === 'ready' ? j.bytes : 0), 0);

/* ---------- names on the device ---------- */
const cps = (s: string): string[] => [...s];
/** At most `max` bytes as written on the device (most systems stop at 255): cut between letters, never inside one. */
function cut(s: string, max: number): string { const enc = new TextEncoder(); let n = 0, o = ''; for (const c of cps(s)) { n += enc.encode(c).length; if (n > max) break; o += c; } return o.replace(/[. ]+$/, ''); }
const num = (n: number): string => { const [a, b] = String(n).split('.'); return a.padStart(3, '0') + (b ? `.${b}` : ''); };
/** «Vol. 03 Ch. 012.5 p2 - The Name [en].cbz»: in order when sorted by name, in any script, safe on every system. */
export function fileName(row: Pick<ChapterRow, 'number' | 'part' | 'volume' | 'title' | 'key'>, r: Pick<Release, 'lang' | 'edition'>, taken: (name: string) => boolean = () => false): string {
  const vol = row.volume && row.volume !== 'none' ? `Vol. ${/^\d+$/.test(row.volume) ? row.volume.padStart(2, '0') : row.volume}` : '';
  const no = row.number !== null && !row.key.startsWith('vol:') ? `Ch. ${num(row.number)}${row.part ? ` p${row.part}` : ''}` : '';
  const head = [vol, no].filter(Boolean).join(' '); const tail = `${r.edition === 'main' ? '' : r.edition === 'other' ? ' (Other)' : ' (Colour)'} [${langTag(r.lang)}]`;
  const title = row.title ? safeName(row.title, 120) : ''; const stem = safeName(cut(safeName([head, title === '_' ? '' : title].filter(Boolean).join(' - ') || row.key.replace(/^x:/, ''), 160), 200), 200);
  for (let i = 1; ; i++) { const n = `${stem}${tail}${i > 1 ? ` (${i})` : ''}.cbz`; if (!taken(n.toLowerCase())) return n; }
}
/** The work's folder under Manga: the one it has already, under whatever key it was made. */
export function folderFor(w: Work, title: string): string {
  const keys = new Set(keysOf(w)); const F: Taken = json(FOLDERS, {}); for (const j of all.values()) F[j.folder.toLowerCase()] ??= j.workKey;
  const had = [...all.values()].find((j) => keys.has(j.workKey))?.folder; if (had) return had;
  for (const [f, k] of Object.entries(F)) if (keys.has(k)) F[f] = w.key;
  const f = cut(showFolder({ id: w.key.replace(/[^\w-]+/g, ' ').trim(), title, year: w.year }, F), 200) || '_';
  try { localStorage.setItem(FOLDERS, JSON.stringify(F)); } catch { /* full: made again from the jobs */ } return f;
}

/* ---------- what to fetch ---------- */
export const nameOf = (w: Work): string => (w.titles.find((x) => x.kind === 'main') ?? w.titles[0])?.text ?? w.key;
/** How this work's chapters are picked, wherever it is asked: what was chosen for it and what he reads it in, else the
 *  reader's languages and sources. */
export function habitOf(w: Work): Taste {
  const c = choicesFor(w), p = mangaPrefs(), s = setsOf(w);
  return { ...(c.lang ? { lang: c.lang } : {}), languages: readingLangs(p), ...(s.edition ? { edition: s.edition } : {}), ...(adultOn() && prefersUncensored() ? { uncensored: true } : {}), ...(c.preferredGroups?.length ? { groups: c.preferredGroups } : {}), ...(s.hand ? { chosen: [{ source: s.hand }] } : {}), ...(s.home ? { home: s.home } : {}), ...(s.last ? { before: s.last } : {}), ...(s.first ? { first: s.first } : {}), sources: p.sources };
}
/** The languages these chapters can be had in, with how many of them: the one a whole download is offered in is the first. */
export function languagesOf(rows: readonly ChapterRow[], p: ReleasePrefs): { lang: Lang; count: number }[] {
  const n = new Map<Lang, number>(); for (const r of rows) for (const l of byLanguage(r)) if (choicesOf(r).some((c) => c.access === 'open' && langTag(c.lang) === l.lang)) n.set(l.lang, (n.get(l.lang) ?? 0) + 1);
  const want = [...(p.lang ? [p.lang] : []), ...(p.languages ?? [])]; const at = (l: Lang): number => { const i = want.findIndex((x) => langMatch(l, x) > 0); return i < 0 ? 99 : i; };
  return [...n].map(([lang, count]) => ({ lang, count })).sort((a, b) => at(a.lang) - at(b.lang) || b.count - a.count || (a.lang < b.lang ? -1 : 1));
}
/** The groups that made them in a language, the ones with the most chapters first. */
export function groupsOf(rows: readonly ChapterRow[], lang: Lang): { name: string; count: number }[] {
  const n = new Map<string, { name: string; count: number }>();
  for (const r of rows) { const here = new Map<string, string>(); for (const c of choicesOf(r)) if (c.access === 'open' && langTag(c.lang) === langTag(lang)) for (const g of c.groups) here.set(groupKey([g]), g); for (const [k, g] of here) { const e = n.get(k) ?? { name: g, count: 0 }; e.count++; n.set(k, e); } }
  return [...n.values()].sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : 1));
}

const PAGE = 380_000, STRIP_PAGE = 520_000;
const middle = (xs: number[]): number => (xs.length ? xs.sort((a, b) => a - b)[xs.length >> 1] : 0);
/** Bytes a chapter will take: its pages (or the usual number here) times what a page of this work has taken so far. */
export function sizer(w: Work, t: Pick<ChapterTable, 'rows'>): (pages: number | undefined, volume?: boolean) => number {
  const got = (js: readonly MangaJob[]): number => { const r = js.filter((j) => j.stage === 'ready' && j.total > 0 && j.bytes > 0); const p = r.reduce((n, j) => n + j.total, 0); return p >= 20 ? r.reduce((n, j) => n + j.bytes, 0) / p : 0; };
  const page = got(jobsOf(w)) || (w.longStrip ? STRIP_PAGE : got(mangaJobs()) || PAGE); const usual = middle(t.rows.flatMap((r) => r.releases.map((x) => x.pages ?? 0)).filter((n) => n > 3)) || (w.longStrip ? 60 : 20);
  return (pages, volume) => Math.round((pages || usual * (volume ? 9 : 1)) * page);
}

export interface Plan {
  jobs: MangaJob[];
  /** Chapters to fetch (one cut into parts is one), those here or already asked for, and those not to be had in that language. */
  chapters: number; have: number; missing: number;
  bytes: number;
}
export interface PlanOpts { /** The name it is kept under. */ title?: string; prefs?: Taste; /** This way of reading it, when one was chosen for the chapter itself. */ choice?: Choice; now?: number }
/** What downloading these chapters means. */
export function planOf(w: Work, t: Pick<ChapterTable, 'rows'>, rows: readonly ChapterRow[], o: PlanOpts = {}): Plan {
  const prefs: Taste = { rows: t.rows, ...(o.prefs ?? habitOf(w)) }; const mine = jobsOf(w); const size = sizer(w, t); const title = o.title ?? nameOf(w); const now = o.now ?? Date.now(); const plan: Plan = { jobs: [], chapters: 0, have: 0, missing: 0, bytes: 0 };
  let folder: string | undefined; const names = new Set(mine.map((j) => j.name.toLowerCase())); const batchId = rows.length > 1 ? `b${now.toString(36)}` : undefined;
  const has = (key: ChapterKey, r: Release): boolean => mine.some((j) => j.chapterKey === key && j.release.edition === r.edition && langTag(j.release.lang) === langTag(r.lang));
  const add = (row: ChapterRow, r: Release, next: Release[], whole: ChapterRow): void => {
    const name = fileName({ ...row, volume: row.volume ?? whole.volume, title: row.title ?? whole.title }, r, (n) => names.has(n)); names.add(name.toLowerCase()); const estimate = size(r.pages, row.key.startsWith('vol:'));
    plan.bytes += estimate; folder ??= folderFor(w, title);
    plan.jobs.push({ id: `${w.key}|${row.key}|${langTag(r.lang)}|${r.edition}`, workKey: w.key, workTitle: title, chapterKey: row.key, release: r, next, place: 0, stage: 'waiting', done: 0, total: r.pages ?? 0, bytes: 0, estimate, addedAt: now, folder, name, ...(batchId ? { batchId } : {}),
      info: { number: row.number, ...(row.part ? { part: row.part } : {}), ...(row.volume ?? whole.volume ? { volume: row.volume ?? whole.volume } : {}), ...(row.title ?? whole.title ?? r.title ? { title: row.title ?? whole.title ?? r.title } : {}), ...(w.authors.length ? { authors: w.authors.slice(0, 4) } : {}), ...(w.origin === 'ja' && !w.longStrip ? { rtl: true } : {}) },
      work: { adult: isAdult(w), format: w.format, ...(w.origin ? { origin: w.origin } : {}), ...(w.longStrip ? { longStrip: true } : {}) }, ...(w.cover ? { cover: w.cover } : {}) });
  };
  for (const row of rows) {
    const c = o.choice ?? pick(row, prefs); if (!c || c.access !== 'open') { plan.missing++; continue; }
    const like = (r: Release): boolean => r.access === 'open' && r.edition === c.edition && langTag(r.lang) === langTag(c.lang);
    const before = plan.jobs.length; let had = 0;
    if (c.covers === 'whole') { if (has(row.key, c.releases[0])) had++; else add(row, c.releases[0], choicesOf(row, prefs).filter((x) => x.covers === 'whole' && x.releases[0].id !== c.releases[0].id && like(x.releases[0])).map((x) => x.releases[0]), row); }
    else for (const r of c.releases) {
      const part = row.parts?.find((p) => p.releases.some((x) => x.id === r.id)); if (!part) continue;
      if (has(part.key, r)) had++; else add(part, r, part.releases.filter((x) => x.id !== r.id && like(x)).sort((a, b) => compareReleases(a, b, prefs)), row);
    }
    if (plan.jobs.length > before) plan.chapters++; else if (had) plan.have++;
  }
  return plan;
}

/* ---------- the queue ---------- */
const need = async (): Promise<NonNullable<ReturnType<typeof jobsNative>>> => { const n = jobsNative(); if (!n || !(await startJobs())) throw new Error('no-engine'); return n; };
export async function addJobs(jobs: readonly MangaJob[]): Promise<void> {
  const n = await need(); const fresh = jobs.filter((j) => all.get(j.id)?.stage !== 'ready' || out.has(j.id)); if (!fresh.length) return;
  // (Deleted a moment ago and wanted again: it is there still.)
  const back = fresh.filter((j) => out.has(j.id) && all.get(j.id)?.stage === 'ready'); for (const j of back) out.delete(j.id); const send = fresh.filter((j) => !back.includes(j));
  for (const j of send) { if (!all.has(j.id)) line.push(j.id); out.delete(j.id); all.set(j.id, j); } changed(); if (!send.length) return;
  try { await n.mangaJobAdd({ jobs: [...send] }); } catch (e) { await again().catch(() => undefined); throw e; }
}
/** (The answer on screen at once; the native side's word follows.) */
const local = (ids: readonly string[], f: (j: MangaJob) => MangaJob): string[] => { const hit = ids.filter((id) => { const j = all.get(id); return !!j && j.stage !== 'ready'; }); for (const id of hit) all.set(id, f(all.get(id)!)); if (hit.length) changed(); return hit; };
export async function pauseJobs(ids: readonly string[]): Promise<void> { const hit = local(ids, ({ speed: _s, ...j }) => ({ ...j, stage: 'waiting', pause: 'user' })); if (hit.length) await (await need()).mangaJobPause({ ids: hit }); }
/** Goes on, or tries again what failed. */
export async function resumeJobs(ids: readonly string[]): Promise<void> { const hit = local(ids, ({ pause: _p, error: _e, ...j }) => ({ ...j, stage: j.stage })); if (hit.length) await (await need()).mangaJobResume({ ids: hit }); }
/** Puts these, in their own order, before another one (null: last). Only what waits has an order. */
export async function moveJobs(ids: readonly string[], before: string | null): Promise<void> {
  const mine = new Set(ids); const w = waitingIds(); const go = w.filter((id) => mine.has(id)); const rest = w.filter((id) => !mine.has(id)); const at = before === null ? rest.length : rest.indexOf(before);
  if (go.length && at >= 0) await inOrder([...rest.slice(0, at), ...go, ...rest.slice(at)]);
}
/** All that waits, put in order: by number — each work's chapters together, the works as they stand —, or by the day they came out (those that do not say, last). */
export async function sortJobs(by: 'number' | 'date', down = false): Promise<void> {
  const w = waitingIds().map((id, i) => ({ j: all.get(id)!, i })); const place = new Map<string, number>(); for (const { j, i } of w) if (!place.has(j.workKey)) place.set(j.workKey, i); const s = down ? -1 : 1;
  const no = (j: MangaJob): number => (j.info.number ?? 1e6) + (j.info.part ?? 0) / 100; const day = (j: MangaJob): number => j.release.at ?? (down ? -Infinity : Infinity);
  await inOrder(w.sort((a, b) => (by === 'number' ? place.get(a.j.workKey)! - place.get(b.j.workKey)! || s * (no(a.j) - no(b.j)) : day(a.j) === day(b.j) ? 0 : s * (day(a.j) < day(b.j) ? -1 : 1)) || a.i - b.i).map((x) => x.j.id));
}
const waitingIds = (): string[] => line.filter((id) => all.get(id)?.stage === 'waiting');
async function inOrder(next: string[]): Promise<void> {
  const w = waitingIds(); if (next.every((id, i) => id === w[i])) return;
  let i = 0; line = line.map((id) => (all.get(id)?.stage === 'waiting' ? next[i++] : id)); changed(); await (await need()).mangaJobAdd({ order: next });
}
/** Takes jobs away, their files with them, once `commit` is called; `back` brings them back as they were. What was running
 *  stops meanwhile. */
export function takeOut(ids: readonly string[]): { back(): void; commit(): Promise<void> } {
  const mine = ids.filter((id) => all.has(id)); const ran = mine.filter((id) => { const j = all.get(id)!; return j.stage !== 'ready' && j.pause !== 'user' && !j.error; }); const n = jobsNative();
  for (const id of mine) out.add(id); changed(); if (ran.length) void n?.mangaJobPause({ ids: ran }).catch(() => undefined);
  return {
    back: () => { for (const id of mine) out.delete(id); changed(); if (ran.length) void n?.mangaJobResume({ ids: ran }).catch(() => undefined); },
    commit: async () => { const gone = mine.filter((id) => out.has(id)); if (!gone.length) return; try { await n?.mangaJobRemove({ ids: gone }); for (const id of gone) { all.delete(id); out.delete(id); } line = line.filter((id) => all.has(id)); } catch (e) { for (const id of gone) out.delete(id); throw e; } finally { changed(); } },
  };
}
/** The site's page was passed: the chapters of that source go on. */
export const siteOpened = (sourceId: string): Promise<void> => resumeJobs(mangaJobs().filter((j) => j.error === 'needs-page' && sourceOf(j) === sourceId).map((j) => j.id));
/** A site let the reader through, wherever its page was opened: the chapters of all its sources go on. */
onPassed((stands) => void (async () => {
  if (!(await startJobs())) return; const ids = new Set(mangaJobs().filter((j) => j.error === 'needs-page').map(sourceOf)); if (!ids.size) return;
  for (const s of (await mangaEngine()?.sources()) ?? []) if (ids.has(s.id) && stands(s.home)) await siteOpened(s.id);
})().catch(() => undefined));
/** The source a job is at (where it is taken from, or failed). */
export const sourceOf = (j: MangaJob): string => { const p = [j.release, ...j.next].flatMap((r) => r.places.filter((x) => (x.access ?? 'open') === 'open')); return (p[j.place] ?? p[0])?.sourceId ?? ''; };

/** Told by the reader when a finished chapter is left (its pages are no longer on screen): its file goes, when «Delete
 *  after reading» is on. Answers whether it did. */
export async function finishedReading(w: Known, key: ChapterKey): Promise<boolean> {
  if (!jobPrefs().deleteRead || !(await startJobs())) return false; const hit = jobsOf(w).filter((j) => j.stage === 'ready' && (j.chapterKey === key || j.chapterKey.startsWith(`${key}#`)));
  if (!hit.length) return false; await takeOut(hit.map((j) => j.id)).commit(); return true;
}
