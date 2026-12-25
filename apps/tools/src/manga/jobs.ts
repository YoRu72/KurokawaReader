// Manga downloads as the section sees them: which chapters to fetch and from where, the queue over the part that does
// the work (jobsNative.ts), and what is on the device. Nothing here downloads: the queue, the pages and the files are
// the native side's, which goes on while the page is closed; this keeps a copy, told of every change.
//  - A chapter is one file in one language and edition: asked for again, from whatever group, it is not fetched twice.
//  - Its release is the one the reader's habit picks; the others in that language go along, so that one which dies is
//    replaced by the next best without asking.
import { getSettings } from '../settings';
import { layoutNow } from '../downloads/layoutRuntime';
import { APP_FOLDER, joinPath, safeName, showFolder, type Taken } from '../downloads/layout';
import { favouriteNames } from '../releases/favourites';
import { setItemWithRecovery } from '../storage/recovery';
import type { ChapterTable } from './chapters';
import { jobsNative, type JobEvent, type JobOptions, type MangaJob } from './jobsNative';
import { mangaEngine } from './engine';
import { choicesFor } from './library';
import { langMatch, langTag } from './lang';
import { onPassed } from './passes';
import { adultOn, chapterShown, isAdult, isNever, mayShow, onPolicyChange } from './policy';
import { mangaPrefs, readingLangs } from './prefs';
import { ledTo, provenOf, provenWays, type Taste } from './releaseOrder';
import { choicesOf, compareReleases, groupKey, pick, type Choice, type ReleasePrefs } from './releases';
import { keysOf } from './works';
import { prefersUncensored, setsOf } from './workStore';
import type { ChapterKey, ChapterRow, Lang, Release, Work } from './types';

export type { MangaJob, JobError } from './jobsNative';

/* ---------- how they run ---------- */
export interface JobPrefs { /** Chapters at once. */ atOnce: number; wifiOnly: boolean }
const PREFS = 'kt.manga.jobs'; const FOLDERS = 'kt.manga.folders'; const LET = 'kt.manga.deleted';
export const AT_ONCE = [1, 2, 3, 5] as const;
const json = <T extends object>(k: string, empty: T): T => { try { const v = JSON.parse(localStorage.getItem(k) ?? 'null') as T | null; return v && typeof v === 'object' && !Array.isArray(v) ? v : empty; } catch { return empty; } };
/** This device's, not a profile's. «Wi-Fi only» is the app's own switch until it is set here. */
export function jobPrefs(): JobPrefs {
  const v = json<Partial<JobPrefs>>(PREFS, {});
  return { atOnce: AT_ONCE.find((n) => n === v.atOnce) ?? 2, wifiOnly: typeof v.wifiOnly === 'boolean' ? v.wifiOnly : getSettings().power?.wifiOnly === true };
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
    const { pause: _p, error: _e, tried: _t, speed: _s, file: _f, doneAt: _d, from: _w, ...asked } = was; all.set(l.id, { ...asked, ...l });
  }
  for (const id of e.gone ?? []) { all.delete(id); out.delete(id); } if (e.gone?.length) line = line.filter((id) => all.has(id));
  if (strange) void again(); changed();
}
async function again(): Promise<void> { const n = jobsNative(); if (!n) return; const { jobs } = await n.mangaJobList(); all.clear(); for (const j of jobs) all.set(j.id, j); line = jobs.map((j) => j.id); const no = lostOf(jobs); changed();
  const ids = [...no].filter((j) => j.stage !== 'ready' && j.pause !== 'user').map((j) => j.id); if (ids.length) await n.mangaJobPause({ ids }).catch(() => undefined); // (nothing more of such a work is fetched)
}
/** Asks what is there, once; false where chapters cannot be downloaded. */
export function startJobs(): Promise<boolean> {
  return (started ??= (async () => {
    const n = jobsNative(); if (!n) { started = null; return false; }
    // (What changes while the list is on its way is kept and applied to it.)
    let early: JobEvent[] | null = []; off?.(); off = n.onMangaJob((e) => { if (early) early.push(e); else take(e); });
    await again(); const e = early; early = null; for (const x of e) take(x);
    offPolicy ??= onPolicyChange(() => { void sendOptions(); changed(); }); await sendOptions(); void import('./jobNotes').then((m) => m.watchJobs()).catch(() => undefined); return true;
  })().catch((e: unknown) => { started = null; throw e; }));
}
/** Forgets the copy (tests, a profile's page closed for good); the queue itself goes on. */
export function stopJobs(): void { off?.(); off = null; offPolicy?.(); offPolicy = null; started = null; all.clear(); line = []; out.clear(); changed(); }

/** Every job but those just deleted, the waiting ones in the order they run. */
export const mangaJobs = (): MangaJob[] => line.filter((id) => !out.has(id)).map((id) => all.get(id)).filter((j): j is MangaJob => !!j);
const workOf = (j: Pick<MangaJob, 'work' | 'workKey' | 'workTitle'>): Parameters<typeof mayShow>[0] => ({ ...j.work, key: j.workKey, title: j.workTitle, mine: true });
export const jobShown = (j: Pick<MangaJob, 'work' | 'workKey' | 'workTitle'> & { info?: MangaJob['info'] }): boolean => mayShow(workOf(j), 'library') && chapterShown(workOf(j), j.info?.title);
/** Of a work that is never shown, as its card, its key or the name of the chapter says. */
const lost = (j: MangaJob): boolean => isNever(workOf(j)) || !chapterShown(workOf(j), j.info?.title);
/** (Looked at twice: the last chapter's name may tell what the first one's does not.) */
const lostOf = (jobs: readonly MangaJob[]): Set<MangaJob> => { for (const j of jobs) lost(j); return new Set(jobs.filter(lost)); };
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
/** Which work has which folder: what was given out before, and what the jobs here say. */
const foldersNow = (): Taken => { const F: Taken = json(FOLDERS, {}); for (const j of all.values()) F[j.folder.toLowerCase()] ??= j.workKey; return F; };
/** The work's folder under Manga: the one it has already, under whatever key it was made. Two works never share one: the
 *  same chapter of both has the same file name. (Given out for good when its first chapter is added.) */
export function folderFor(w: Work, title: string): string {
  const keys = new Set(keysOf(w)); const had = [...all.values()].find((j) => keys.has(j.workKey))?.folder; if (had) return had;
  const F = foldersNow(); for (const [f, k] of Object.entries(F)) if (keys.has(k)) F[f] = w.key;
  const f = cut(showFolder({ id: w.key.replace(/[^\w-]+/g, ' ').trim(), title, year: w.year }, { ...F }), 200) || '_'; const free = (n: string): boolean => (F[n.toLowerCase()] ?? w.key) === w.key;
  // (Two long names that begin alike are one once cut.)
  for (let i = 1; ; i++) { const n = i > 1 ? `${cut(f, 190)} (${i})` : f; if (free(n)) return n; }
}
function keepFolders(jobs: readonly MangaJob[]): void {
  const F = foldersNow(); let more = false; for (const j of jobs) { const k = j.folder.toLowerCase(); if (F[k] !== j.workKey) { F[k] = j.workKey; more = true; } }
  if (more) try { localStorage.setItem(FOLDERS, JSON.stringify(F)); } catch { /* full: made again from the jobs */ }
}

/* ---------- what to fetch ---------- */
export const nameOf = (w: Work): string => (w.titles.find((x) => x.kind === 'main') ?? w.titles[0])?.text ?? w.key;
/** How this work's chapters are picked, wherever it is asked: what was chosen for it and what he reads it in, else the
 *  reader's languages and sources. */
export function habitOf(w: Work): Taste {
  const c = choicesFor(w), p = mangaPrefs(), s = setsOf(w);
  return { ...(c.lang ? { lang: c.lang } : {}), languages: readingLangs(p), ...(s.edition ? { edition: s.edition } : {}), ...(adultOn() && prefersUncensored() ? { uncensored: true } : {}), ...(c.preferredGroups?.length ? { groups: c.preferredGroups } : {}), ...(s.hand ? { chosen: [{ source: s.hand }] } : {}), ...(s.home ? { home: s.home } : {}), ...(s.homeByHand ? { homeByHand: true } : {}), favourites: favouriteNames('manga'), ...(s.last ? { before: s.last } : {}), ...(s.first ? { first: s.first } : {}), sources: p.sources };
}
/** (Every way to read a chapter, worked out once: a long series is asked about several times over.) */
const ways = new WeakMap<ChapterRow, Choice[]>(); const waysOf = (r: ChapterRow): Choice[] => { let v = ways.get(r); if (!v) ways.set(r, v = choicesOf(r)); return v; };
/** The languages these chapters can be had in, with how many of them: the one a whole download is offered in is the first. */
export function languagesOf(rows: readonly ChapterRow[], p: ReleasePrefs): { lang: Lang; count: number }[] {
  const n = new Map<Lang, number>(); for (const r of rows) for (const l of new Set(waysOf(r).filter((c) => c.access === 'open').map((c) => langTag(c.lang)))) n.set(l, (n.get(l) ?? 0) + 1);
  const want = [...(p.lang ? [p.lang] : []), ...(p.languages ?? [])]; const at = (l: Lang): number => { const i = want.findIndex((x) => langMatch(l, x) > 0); return i < 0 ? 99 : i; };
  return [...n].map(([lang, count]) => ({ lang, count })).sort((a, b) => at(a.lang) - at(b.lang) || b.count - a.count || (a.lang < b.lang ? -1 : 1));
}
/** The groups that made them in a language, the ones with the most chapters first. */
export function groupsOf(rows: readonly ChapterRow[], lang: Lang): { name: string; count: number }[] {
  const n = new Map<string, { name: string; count: number }>();
  for (const r of rows) { const here = new Map<string, string>(); for (const c of waysOf(r)) if (c.access === 'open' && langTag(c.lang) === langTag(lang)) for (const g of c.groups) here.set(groupKey([g]), g); for (const [k, g] of here) { const e = n.get(k) ?? { name: g, count: 0 }; e.count++; n.set(k, e); } }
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
export interface Planner { /** What it comes to, without making the jobs: cheap enough to ask while a range is being dragged. */ measure(rows: readonly ChapterRow[]): Omit<Plan, 'jobs'>; plan(rows: readonly ChapterRow[], choice?: Choice): Plan }
interface Want { row: ChapterRow; r: Release; next: Release[] }
/** (The one picked has its best place first, and its id is that place's: releaseOrder.ts placed.) */
const same = (a: Release, b: Release): boolean => a.id === b.id || a.places.some((p) => b.places.some((q) => p.sourceId === q.sourceId && p.url === q.url));
/** What downloading chapters of this work means, each looked at once however often it is asked about. */
export function plannerOf(w: Work, t: Pick<ChapterTable, 'rows'>, o: PlanOpts = {}): Planner {
  const prefs: Taste = { rows: t.rows, ...(o.prefs ?? habitOf(w)) }; const mine = jobsOf(w); const size = sizer(w, t); const one = (key: ChapterKey, r: Pick<Release, 'edition' | 'lang'>): string => `${key}|${r.edition}|${langTag(r.lang)}`; const here = new Set(mine.map((j) => one(j.chapterKey, j.release)));
  const bytesOf = (x: Want): number => size(x.r.pages, x.row.key.startsWith('vol:'));
  // (By itself nothing is fetched from an extension that may have another work of the same name.)
  const ok = ledTo(prefs, prefs.home?.source), rest = (rs: Release[]): Release[] => rs.flatMap((r) => provenOf(r, ok) ?? []);
  /** What is to be fetched of a chapter; null: it cannot be had in that language. None: it is here, or asked for. */
  const look = (row: ChapterRow, choice?: Choice): Want[] | null => {
    const c0 = choice ?? pick(row, prefs), c = c0 && (provenWays([c0], ok)[0] ?? (choice ? c0 : null)); if (!c || c.access !== 'open') return null; const lang = langTag(c.lang);
    const like = (r: Release): boolean => r.access === 'open' && r.edition === c.edition && langTag(r.lang) === lang; if (here.has(one(row.key, c))) return [];
    // (The whole of it, or its parts: whichever way it is here, it is here.)
    if (c.covers === 'whole') return row.parts?.length && row.parts.every((p) => here.has(one(p.key, c))) ? [] : [{ row, r: c.releases[0], next: rest(choicesOf(row, prefs).filter((x) => x.covers === 'whole' && !same(x.releases[0], c.releases[0]) && like(x.releases[0])).map((x) => x.releases[0])) }];
    return c.releases.flatMap((r) => { const part = row.parts?.find((p) => p.releases.some((x) => same(x, r))); return !part || here.has(one(part.key, r)) ? [] : [{ row: part, r, next: rest(part.releases.filter((x) => !same(x, r) && like(x)).sort((a, b) => compareReleases(a, b, prefs))) }]; });
  };
  const looked = new Map<ChapterRow, { want: Want[] | null; bytes: number }>(); const at = (row: ChapterRow): { want: Want[] | null; bytes: number } => { let v = looked.get(row); if (!v) { const want = look(row, o.choice); looked.set(row, v = { want, bytes: (want ?? []).reduce((n, x) => n + bytesOf(x), 0) }); } return v; };
  const measure = (rows: readonly ChapterRow[]): Omit<Plan, 'jobs'> => { const m = { chapters: 0, have: 0, missing: 0, bytes: 0 }; for (const row of rows) { const v = at(row); if (!v.want) m.missing++; else if (v.want.length) { m.chapters++; m.bytes += v.bytes; } else m.have++; } return m; };
  return { measure, plan(rows, choice) {
    const title = o.title ?? nameOf(w); const now = o.now ?? Date.now(); const batchId = rows.length > 1 ? `b${now.toString(36)}` : undefined; let folder: string | undefined; const jobs: MangaJob[] = []; const m = { chapters: 0, have: 0, missing: 0, bytes: 0 };
    // (A file just deleted counts too, until the deletion can no longer be undone: a new one by its name would go with it.)
    const keys = new Set(keysOf(w)); const names = new Map<string, string>(); for (const j of all.values()) if (keys.has(j.workKey)) names.set(j.name.toLowerCase(), j.id);
    for (const whole of rows) {
      const want = choice ? look(whole, choice) : at(whole).want; if (!want) { m.missing++; continue; } if (!want.length) { m.have++; continue; } m.chapters++;
      for (const { row, r, next } of want) {
        const id = `${w.key}|${row.key}|${langTag(r.lang)}|${r.edition}`; const volume = row.volume ?? whole.volume, name0 = row.title ?? whole.title; const name = fileName({ ...row, volume, title: name0 }, r, (n) => (names.get(n) ?? id) !== id); names.set(name.toLowerCase(), id);
        const estimate = bytesOf({ row, r, next }); m.bytes += estimate; folder ??= folderFor(w, title); const said = name0 ?? r.title;
        jobs.push({ id, workKey: w.key, workTitle: title, chapterKey: row.key, release: r, next, place: 0, stage: 'waiting', done: 0, total: r.pages ?? 0, bytes: 0, estimate, addedAt: now, folder, name, ...(batchId ? { batchId } : {}),
          info: { number: row.number, ...(row.piece ? { piece: true as const } : {}), ...(row.part ? { part: row.part } : {}), ...(volume ? { volume } : {}), ...(said ? { title: said } : {}), ...(w.authors.length ? { authors: w.authors.slice(0, 4) } : {}), ...(w.origin === 'ja' && !w.longStrip ? { rtl: true } : {}) },
          work: { adult: isAdult(w), format: w.format, ...(w.origin ? { origin: w.origin } : {}), ...(w.longStrip ? { longStrip: true } : {}) } });
      }
    }
    return { jobs, ...m };
  } };
}
/** What downloading these chapters means. */
export const planOf = (w: Work, t: Pick<ChapterTable, 'rows'>, rows: readonly ChapterRow[], o: PlanOpts = {}): Plan => plannerOf(w, t, o).plan(rows);

/* ---------- deleted by hand ---------- */
// (A file he deleted himself is not fetched again by itself: jobHabits.ts leaves these chapters out, until he asks for one
//  again. This device's, as the files are; the newest few thousand.)
const LET_MOST = 3000;
const letId = (j: Pick<MangaJob, 'chapterKey' | 'release'>, work: string): string => `${work}|${j.chapterKey.split('#', 1)[0]}|${langTag(j.release.lang)}|${j.release.edition}`;
const letNow = (): string[] => { const v = json<{ ids?: unknown }>(LET, {}).ids; return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []; };
function keepLet(jobs: readonly MangaJob[], on: boolean): void {
  const had = letNow(), mine = new Set(jobs.map((j) => letId(j, j.workKey))); if (!on && !had.some((x) => mine.has(x))) return; const next = [...had.filter((x) => !mine.has(x)), ...(on ? mine : [])].slice(-LET_MOST);
  try { localStorage.setItem(LET, JSON.stringify({ ids: next })); } catch { /* full: fetched again at worst */ }
}
/** Of these, what may be fetched without being asked for: not what he deleted himself, under any key the work ever had. */
export function notDeleted(w: Known, jobs: readonly MangaJob[]): MangaJob[] { const gone = new Set(letNow()); if (!gone.size) return [...jobs]; const keys = keysOf(w); return jobs.filter((j) => ![j.workKey, ...keys].some((k) => gone.has(letId(j, k)))); }

/* ---------- the queue ---------- */
const need = async (): Promise<NonNullable<ReturnType<typeof jobsNative>>> => { const n = jobsNative(); if (!n || !(await startJobs())) throw new Error('no-engine'); return n; };
export async function addJobs(jobs: readonly MangaJob[]): Promise<void> {
  const n = await need(), no = lostOf(jobs); const fresh = jobs.filter((j) => !no.has(j) && (all.get(j.id)?.stage !== 'ready' || out.has(j.id))); if (!fresh.length) return; keepLet(fresh, false);
  // (Deleted a moment ago and wanted again: it is there still.)
  const back = fresh.filter((j) => out.has(j.id) && all.get(j.id)?.stage === 'ready'); for (const j of back) out.delete(j.id); const send = fresh.filter((j) => !back.includes(j)); keepFolders(send);
  for (const j of send) { if (!all.has(j.id)) line.push(j.id); out.delete(j.id); all.set(j.id, j); } changed(); if (!send.length) return;
  try { await n.mangaJobAdd({ jobs: [...send] }); } catch (e) { await again().catch(() => undefined); throw e; }
}
/** (The answer on screen at once; the native side's word follows.) */
const local = (ids: readonly string[], f: (j: MangaJob) => MangaJob): string[] => { const hit = ids.filter((id) => { const j = all.get(id); return !!j && j.stage !== 'ready'; }); for (const id of hit) all.set(id, f(all.get(id)!)); if (hit.length) changed(); return hit; };
export async function pauseJobs(ids: readonly string[]): Promise<void> { const hit = local(ids, ({ speed: _s, ...j }) => ({ ...j, stage: 'waiting', pause: 'user' })); if (hit.length) await (await need()).mangaJobPause({ ids: hit }); }
/** Goes on, or tries again what failed. */
export async function resumeJobs(ids: readonly string[]): Promise<void> { const hit = local(ids.filter((id) => { const j = all.get(id); return !j || !lost(j); }), ({ pause: _p, error: _e, ...j }) => ({ ...j, stage: j.stage })); if (hit.length) await (await need()).mangaJobResume({ ids: hit }); }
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
 *  stops meanwhile. `byHand`: he deleted them himself, so what is done by itself does not fetch them again. */
export function takeOut(ids: readonly string[], byHand = false): { back(): void; commit(): Promise<void> } {
  const mine = ids.filter((id) => all.has(id)); const ran = mine.filter((id) => { const j = all.get(id)!; return j.stage !== 'ready' && j.pause !== 'user' && !j.error; }); const n = jobsNative(); const own = byHand ? mine.map((id) => all.get(id)!).filter((j) => j.stage === 'ready') : [];
  for (const id of mine) out.add(id); if (own.length) keepLet(own, true); changed(); if (ran.length) void n?.mangaJobPause({ ids: ran }).catch(() => undefined);
  return {
    back: () => { for (const id of mine) out.delete(id); if (own.length) keepLet(own, false); changed(); if (ran.length) void n?.mangaJobResume({ ids: ran }).catch(() => undefined); },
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
