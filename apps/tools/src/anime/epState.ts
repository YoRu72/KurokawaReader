// (AN3) The episode index of a show, gathered: the engine's downloads (single episodes and batches alike, each file's
// own progress), the files on the disk for this show (read on demand — the library tab need not have been opened —,
// kept per show, read again in the background at most every ten minutes, never holding the page), and the known
// files checked for being still there (one listing per folder). Kept in memory; on the device only each download's
// episode map (in its meta, or here for downloads added before it existed) and the per-show disk list.
import { getEngine } from '../engine';
import type { Task } from '../engine/types';
import { getSettings } from '../settings';
import type { Anime, EpisodeArt } from '../anilist';
import { buildIndex, fileEpsOf, haveSet, titleFits, type DiskFile, type FileEps, type ShowIndex, type ShowRef } from './epIndex';
import { parseFilename } from './anitomy';

/* ---------- the show: its titles, its count, where a second season's numbers start ---------- */
const SKEY = 'kt.anime.epseason'; const STTL = 14 * 86400000;
type SeasonInfo = { at: number; off: number; season: number; part?: number };
const seasons = (): Record<string, SeasonInfo> => { try { return JSON.parse(localStorage.getItem(SKEY) ?? '{}') as Record<string, SeasonInfo>; } catch { return {}; } };
/** Where the show's numbers start (episodes of the seasons before it) and which season it is: from the episode
 *  host's absolute numbers when it has them, else by walking the prequels (TV seasons only, four at most). */
export async function seasonInfo(a: Anime, art?: Map<number, EpisodeArt>): Promise<{ off: number; season: number; part?: number }> {
  // (Kept before `part` was: walked again — their season may have counted a split cour's halves as two seasons.)
  const k = seasons()[String(a.id)]; if (k && 'part' in k && Date.now() - k.at < STTL) return k;
  let off = 0, season = 1;
  const abs = art?.get(1)?.absolute; if (abs && abs > 1) off = abs - 1;
  const AL = await import('../anilist');
  // (The season the titles name wins over the count of prequels: a split cour — «Part 1», «Part 2» — is two entries of one
  // season. The earlier parts of that same season give `part`: «S2 - 13» of a second part is its episode 1.)
  const seasonOf = (x: Anime): number | undefined => AL.titlesOf(x).map((y) => parseFilename(y).season).find((y) => y && y > 1);
  const named = seasonOf(a);
  let cur: Anime | null = a; let hops = 0; let sum = 0; let part = 0; let same = !!named;
  try {
    while (cur && hops < 4) {
      const pre = cur.relations?.find((r) => r.relation === 'PREQUEL' && (r.format === 'TV' || r.format === 'TV_SHORT' || r.format === 'ONA'));
      if (!pre) break; const p = await AL.media(pre.id); hops++; sum += p.episodes ?? 0; cur = p;
      if (same && seasonOf(p) === named) part += p.episodes ?? 0; else same = false;
    }
  } catch { /* what was walked */ }
  if (hops) { season = named ?? hops + 1; if (!off) off = sum; }
  else if (named) season = named;
  const all = seasons(); all[String(a.id)] = { at: Date.now(), off, season, part }; try { localStorage.setItem(SKEY, JSON.stringify(all)); } catch { /* full */ }
  return { off, season, part };
}
/** The show as the index matches files to it; the season known so far (sync — the walk comes later). */
export function showRefOf(a: Anime, titles: string[]): ShowRef {
  const k = seasons()[String(a.id)];
  return { id: a.id, titles: [...new Set([a.title, ...titles])].filter(Boolean), episodes: a.episodes ?? null, offset: k?.off ?? 0, season: k?.season ?? 1, ...(k?.part ? { part: k.part } : {}), movie: a.format === 'MOVIE' };
}

/* ---------- the episode map of downloads added before it was kept with them ---------- */
const FKEY = 'kt.anime.fileEps'; const FMAX = 200;
let fmem: Record<string, FileEps> | null = null;
const fstore = (): Record<string, FileEps> => { if (fmem) return fmem; try { fmem = JSON.parse(localStorage.getItem(FKEY) ?? '{}') as Record<string, FileEps>; } catch { fmem = {}; } return fmem; };
/** An older download's map, derived from its files once and kept (keyed by the download and its file count). */
export function derivedFileEps(show: ShowRef): (t: Task) => FileEps | undefined {
  return (t) => {
    if (!t.files.length) return undefined; const k = `${t.id}:${t.files.length}`; const s = fstore(); if (s[k]) return s[k];
    const fe = fileEpsOf(t.files, show); s[k] = fe;
    const keys = Object.keys(s); for (const x of keys.slice(0, Math.max(0, keys.length - FMAX))) delete s[x];
    try { localStorage.setItem(FKEY, JSON.stringify(s)); } catch { /* full */ }
    return fe;
  };
}
/** An older download's map as derived and kept by the index (none derived yet: undefined). */
export const keptFileEps = (t: Task): FileEps | undefined => (t.files.length ? fstore()[`${t.id}:${t.files.length}`] : undefined);
/** The map to keep with a new download, when its file list was already read (the picker, a batch's smart pick). */
export async function fileEpsForAdd(source: import('../engine/types').TaskSource, a: Anime): Promise<FileEps | undefined> {
  if (!source.magnet && !source.torrent) return undefined;
  const { knownFiles } = await import('../views/pickFiles'); const fs = knownFiles(source); if (!fs || fs.length < 2) return undefined;
  const AL = await import('../anilist');
  return fileEpsOf(fs, showRefOf(a, AL.titlesOf(a)));
}

/* ---------- the disk: this show's files, kept per show ---------- */
const DKEY = 'kt.anime.epdisk'; const DMAX = 40; const RESCAN = 10 * 60000;
type DiskStore = Record<string, { at: number; files: DiskFile[] }>;
const dstore = (): DiskStore => { try { return JSON.parse(localStorage.getItem(DKEY) ?? '{}') as DiskStore; } catch { return {}; } };
export const keptDisk = (id: number): { at: number; files: DiskFile[] } | null => dstore()[String(id)] ?? null;
function keepDisk(id: number, files: DiskFile[]): void {
  const all = dstore(); all[String(id)] = { at: Date.now(), files: files.slice(0, 400) };
  const keys = Object.keys(all).sort((x, y) => all[y].at - all[x].at); for (const k of keys.slice(DMAX)) delete all[k];
  try { localStorage.setItem(DKEY, JSON.stringify(all)); } catch { /* full */ }
}
let scan: { at: number; p: Promise<import('./library').LibFile[]> } | null = null;
/** Every video under the download folders, read at most once in ten minutes for all shows (bounded by the library's own limits). */
async function allFiles(): Promise<import('./library').LibFile[]> {
  if (scan && Date.now() - scan.at < RESCAN) return scan.p;
  const L = await import('./library');
  const p = (async () => { const tasks = await getEngine().list().catch(() => [] as Task[]); return L.scanFiles(await L.libraryDirs(tasks)); })().catch(() => [] as import('./library').LibFile[]);
  scan = { at: Date.now(), p }; return p;
}
/** This show's files on the disk: the kept list at once, then (in the background, when old) read again and `fresh` told. */
export function diskFiles(a: Anime, ref: ShowRef, fresh: (files: DiskFile[]) => void): DiskFile[] {
  const kept = keptDisk(a.id); const now = kept?.files ?? [];
  if (!kept || Date.now() - kept.at > RESCAN) {
    window.setTimeout(() => void (async () => {
      const L = await import('./library'); const lib = L.lastLibrary();
      const fromLib = lib ? lib.shows.filter((g) => g.anilistId === a.id).flatMap((g) => g.files) : [];
      const files = (await allFiles()).filter((f) => isThisShow(f, ref));
      const out = new Map<string, DiskFile>(); for (const f of [...fromLib, ...files]) out.set(f.path, { path: f.path, name: f.name, size: f.size, mtime: f.mtime });
      const list = [...out.values()]; keepDisk(a.id, list); fresh(list);
    })().catch(() => undefined), 250);
  }
  return now;
}
const isThisShow = (f: { title: string }, ref: ShowRef): boolean => titleFits(ref, f.title) === true;

/* ---------- files gone from the disk (deleted or moved outside the app) ---------- */
const goneSeen = new Map<string, boolean>();
/** The paths among `paths` no longer there: each folder listed once (forty at most), the answer kept for the session. */
export async function checkGone(paths: string[]): Promise<Set<string>> {
  const L = await import('./library'); const byDir = new Map<string, string[]>();
  for (const p of paths) { const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')); if (i <= 0) continue; const d = p.slice(0, i); byDir.set(d, [...(byDir.get(d) ?? []), p]); }
  const out = new Set<string>();
  for (const [d, ps] of [...byDir].slice(0, 40)) {
    let names: Set<string> | null = null;
    try { names = new Set((await L.list(d)).map((e) => e.name)); } catch { names = null; }
    // (A folder that cannot be listed — no access, a phone's own address — says nothing: never «gone» by doubt.)
    if (!names) continue;
    // (An empty answer says nothing either — a platform without listing answers empty —: the folder counts as gone only
    // when its parent lists other things and not it.)
    if (!names.size) { const cut = Math.max(d.lastIndexOf('/'), d.lastIndexOf('\\')); const up = await L.list(d.slice(0, cut)).catch(() => null); if (!up?.length || up.some((e) => e.name === d.slice(cut + 1))) continue; }
    for (const p of ps) { const n = p.slice(d.length + 1); const g = !names.has(n); goneSeen.set(p, g); if (g) out.add(p); }
  }
  return out;
}

/* ---------- the index ---------- */
export interface IndexCtx { a: Anime; titles: string[]; disk: DiskFile[]; gone: Set<string>; aired: number }
export function indexOf(tasks: Task[], c: IndexCtx): ShowIndex {
  const ref = showRefOf(c.a, c.titles);
  return buildIndex({ show: ref, tasks, disk: c.disk, gone: c.gone, watched: c.a.entry?.progress ?? 0, aired: c.aired, quality: getSettings().animeQuality, fileEps: derivedFileEps(ref) });
}
/** The index now, for an action (download the missing ones, the auto downloader): the tasks and the kept disk list,
 *  the disk read first when it was never read for this show. */
export async function indexNow(a: Anime, aired?: number): Promise<ShowIndex> {
  const AL = await import('../anilist'); const titles = AL.titlesOf(a); const ref = showRefOf(a, titles);
  const tasks = await getEngine().list().catch(() => [] as Task[]);
  let disk = keptDisk(a.id)?.files;
  if (!disk) { const files = (await allFiles()).filter((f) => isThisShow(f, ref)); disk = files.map((f) => ({ path: f.path, name: f.name, size: f.size, mtime: f.mtime })); keepDisk(a.id, disk); }
  const gone = new Set([...goneSeen].filter(([, g]) => g).map(([p]) => p));
  return indexOf(tasks, { a, titles, disk, gone, aired: aired ?? a.episodes ?? 0 });
}
/** Episodes had or coming (downloaded, on the disk, downloading, waiting): never fetched again. */
export async function haveEpisodes(a: Anime): Promise<Set<number>> { return haveSet(await indexNow(a)); }
/** Where an episode can be played from on this device: a download's file (its own, or a batch's), else a file on the disk. */
export async function localFor(a: Anime, ep: number): Promise<{ task: Task; fileIdx: number } | { path: string; name: string } | null> {
  const ix = await indexNow(a); const e = ix.eps.get(ep); const b = e?.best; if (!e || !b) return null;
  if (e.state !== 'downloaded' && e.state !== 'ondisk' && e.state !== 'downloading' && e.state !== 'paused' && e.state !== 'partly') return null;
  if (b.kind === 'task' && b.taskId !== undefined) { const t = (await getEngine().list().catch(() => [] as Task[])).find((x) => x.id === b.taskId); if (t) return { task: t, fileIdx: b.fileIdx ?? 0 }; }
  if (b.kind === 'disk' && b.path && b.state === 'done') return { path: b.path, name: b.name };
  return null;
}
