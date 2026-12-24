// Films and series already on the disk, known to TV & Movies: the chosen folders (and the downloads folder) read for
// video files, each file's title told by a person's own correction, else the .nfo beside it, else the ids in its name,
// else the download it came from, else its name looked up in the catalogue — and kept, so a second look reads only what
// changed. The same on the computer and on Android (both list folders; a .nfo is read through the player's file door).
import { getSettings, updateSettings } from '../settings';
import { getEngine } from '../engine';
import { ktPlugin } from '../native';
import type { Task } from '../engine/types';
import { db } from '../db';
import { list } from '../anime/library';
import { readName, isExtra, titleKey } from './diskName';
import { parseNfo, type Nfo } from './nfo';
import { sortVersions } from './diskVersions';

export interface DiskFile { path: string; name: string; size: number; mtime: number; key: string; title: string; year?: number; season?: number; episode?: number; episodeEnd?: number; part?: number; /** Subtitle files that go with it, whatever their names. */ subs?: string[];
  /** What the names and the .nfo say it is. */ imdb?: string; tmdb?: number; from?: 'nfo' | 'name' | 'task'; nfo?: number }
export interface Match { id: string; type: 'movie' | 'series'; name: string; poster?: string; year?: string; by: 'hand' | 'nfo' | 'name' | 'task' | 'search'; at: number }
/** A title as the screens show it: its files, and the page they belong to (none: not known yet). */
export interface DiskTitle { key: string; keys: string[]; type: 'movie' | 'series'; title: string; year?: number; match?: Match; files: DiskFile[]; at: number }
interface Index { v: 1; at: number; files: DiskFile[] }
interface Hand { titles: Record<string, Match | 'out'>; /** One file by its path: another title, or another place in the show. */ files: Record<string, { match?: Match; season?: number; episode?: number }> }
type Entry = { name: string; path: string; dir: boolean; size: number; mtime: number };

const VIDEO = /\.(mkv|mp4|m4v|webm|avi|mov|ts|m2ts|wmv|flv|mpg|mpeg|ogm)$/i; const SUB = /\.(srt|ass|ssa|vtt|sub)$/i;
const MIN_SIZE = 20 << 20; const MAX_FILES = 20000; const MAX_DEPTH = 6; const FRESH = 6 * 3600e3;
const IX = 'tv.disk.index', MX = 'tv.disk.match', HX = 'tv.disk.hand';
const clean = (d: string) => d.replace(/[\\/]+$/, '');
const inside = (p: string, d: string) => p === d || p.startsWith(`${d}/`) || p.startsWith(`${d}\\`);

/** Whether folders can be read here at all (the computer's app, the phone's app; not a plain browser page). */
export const canScan = (): boolean => !!(window.kurokawaTools as unknown as { listDir?: unknown } | undefined)?.listDir || !!ktPlugin();
export const chosenDirs = (): string[] => getSettings().tvDiskDirs ?? [];
export const withDownloads = (): boolean => getSettings().tvDiskDownloads !== false;
export function addDir(d: string): void { updateSettings({ tvDiskDirs: [...new Set([...chosenDirs(), clean(d)])] }); }
export function dropDir(d: string): void { updateSettings({ tvDiskDirs: chosenDirs().filter((x) => x !== d) }); }
export async function downloadsDir(): Promise<string | null> {
  const own = getSettings().downloadDir; if (own && !own.startsWith('content:')) return clean(own);
  try { const d = window.kurokawaTools as unknown as { defaultDir?(): Promise<string> } | undefined; return clean(d?.defaultDir ? await d.defaultDir() : (await ktPlugin()?.defaultDir())?.dir ?? '') || null; } catch { return null; }
}
/** The folders read, one inside another only once. */
export async function scanDirs(): Promise<string[]> {
  const base = withDownloads() ? await downloadsDir() : null; const all = [...new Set([...chosenDirs().map(clean), ...(base ? [base] : [])])];
  return all.filter((d) => !all.some((o) => o !== d && inside(d, o)));
}

let index: Index | null = null; let matches: Record<string, Match | { none: number }> = {}; let hand: Hand = { titles: {}, files: {} }; let loaded: Promise<void> | null = null;
const load = (): Promise<void> => (loaded ??= Promise.all([db.getMeta<Index>(IX), db.getMeta<typeof matches>(MX), db.getMeta<Hand>(HX)]).then(([i, m, h]) => { index = i?.v === 1 ? i : null; matches = m ?? {}; hand = h ?? hand; }).catch(() => undefined));
const changed = () => window.dispatchEvent(new CustomEvent('kt-tv-disk'));

/** The videos and what lies beside them, folder by folder. (`near`: the folder's files and its subtitles' own folder.) */
interface Found { e: Entry; rel: string[]; root: string; near: Entry[]; ups: Entry[][] }
async function walk(dirs: string[], onDir: (n: number) => void): Promise<Found[]> {
  const out: Found[] = []; let seen = 0;
  const go = async (d: string, rel: string[], root: string, ups: Entry[][]): Promise<void> => {
    if (out.length >= MAX_FILES) return; let es: Entry[]; try { es = await list(d); } catch { return; }
    onDir(++seen); const files = es.filter((e) => !e.dir && !e.name.startsWith('.')); const near = [...files]; const here = [files, ...ups];
    for (const e of files) if (VIDEO.test(e.name) && e.size >= MIN_SIZE && !isExtra([...rel, e.name])) out.push({ e, rel: [...rel, e.name], root, near, ups: here });
    // (Subtitles in a folder of their own beside the video: «Subs», «Subtitles», one folder a language or an episode.)
    if (rel.length < MAX_DEPTH) for (const e of es) if (e.dir && !/^[.$@]|^(?:System Volume Information|node_modules|Android)$/i.test(e.name)) {
      if (/^sub(?:s|titles?)?$/i.test(e.name)) { const take = async (p: string, deep: boolean) => { try { for (const x of await list(p)) { if (x.dir) { if (deep) await take(x.path, false); } else if (SUB.test(x.name)) near.push(x); } } catch { /* unreadable */ } }; await take(e.path, true); continue; }
      await go(e.path, [...rel, e.name], root, here);
    }
  };
  for (const d of dirs) await go(d, [], d.split(/[\\/]/).pop() ?? '', []);
  return out;
}
/** What a folder holds, read once however many videos are in it: how many videos, its .nfo files by name, and the
 *  subtitles by the video they go with. */
interface Folder { videos: number; big: number; nfo: Map<string, Entry>; subs: Entry[]; of: Map<string, Entry[]> }
const folders = new WeakMap<Entry[], Folder>(); const stemOf = (n: string): string => n.replace(/\.[^.]+$/, '').toLowerCase();
function folder(es: Entry[]): Folder {
  let f = folders.get(es); if (f) return f; const vs = es.filter((x) => VIDEO.test(x.name)); const stems = new Set(vs.map((x) => stemOf(x.name))); const subs = es.filter((x) => SUB.test(x.name)); const of = new Map<string, Entry[]>();
  const put = (k: string, x: Entry) => { const l = of.get(k); if (!l) of.set(k, [x]); else if (l[l.length - 1] !== x) l.push(x); };
  for (const x of subs) { const n = x.name.toLowerCase(); for (let i = 1; i < n.length; i++) if ('._ -'.includes(n[i]) && stems.has(n.slice(0, i))) put(n.slice(0, i), x); const up = x.path.toLowerCase().split(/[\\/]/).slice(-2, -1)[0]; if (up && stems.has(up)) put(up, x); }
  f = { videos: vs.length, big: vs.filter((x) => x.size >= MIN_SIZE).length, nfo: new Map(es.filter((x) => /\.nfo$/i.test(x.name)).map((x) => [x.name.toLowerCase(), x])), subs, of }; folders.set(es, f); return f;
}
/** The subtitles that go with a video: all of the folder's when it holds one video only, else those that begin with its
 *  name (or lie in a folder named after it). (Harbor's rule, local_lib.rs; MIT, NOTICE.md.) */
export function subsBeside(video: Entry, near: Entry[]): string[] {
  const f = folder(near); return (f.big === 1 ? f.subs : f.of.get(stemOf(video.name)) ?? []).slice(0, 60).map((x) => x.path);
}
async function readNfo(path: string): Promise<Nfo | null> { try { const { readLocal } = await import('../player/files'); const b = await readLocal(path); return b && b.length < 2 << 20 ? parseNfo(new TextDecoder().decode(b)) : null; } catch { return null; } }

export type Step = { at: 'folders'; n: number } | { at: 'titles'; n: number; of: number };
let running: Promise<void> | null = null; let reading = ''; const hears = new Set<(s: Step) => void>(); const tell = (s: Step): void => hears.forEach((f) => f(s));
const breath = (): Promise<void> => new Promise((r) => setTimeout(r));
/** The folders read again and what is new matched; the titles found so far show as they come (kt-tv-disk). One at a time:
 *  whoever asks while it runs waits for the same one and hears its steps, and it goes on when its page is left. Folders
 *  chosen meanwhile are read after it. */
export async function scan(onStep: (s: Step) => void = () => undefined): Promise<void> {
  hears.add(onStep);
  try { for (;;) { await (running ??= readAll().finally(() => { running = null; })); if (reading === (await scanDirs()).join('\n')) return; } } finally { hears.delete(onStep); }
}
async function readAll(): Promise<void> {
  await load(); const dirs = await scanDirs(); reading = dirs.join('\n'); let tasks: Task[] = []; try { tasks = await getEngine().list(); } catch { /* none */ }
  const found = await walk(dirs, (n) => tell({ at: 'folders', n }));
  const had = new Map((index?.files ?? []).map((f) => [f.path, f])); const nfos = new Map<string, Promise<Nfo | null>>(); const nfo = (p: string) => { let x = nfos.get(p); if (!x) { x = readNfo(p); nfos.set(p, x); } return x; };
  // (A download still coming is not on the disk yet; one that is done says by itself which title it is.)
  const roots = tasks.filter((x) => x.dir && !x.dir.startsWith('content:')).map((x) => ({ x, root: `${clean(x.dir!)}/${x.name}`.replace(/\\/g, '/') })); const taskOf = (p0: string) => { const p = p0.replace(/\\/g, '/'); return roots.find((r) => inside(p, r.root))?.x; };
  const files: DiskFile[] = [];
  let at = 0;
  for (const f of found) {
    if (++at % 200 === 0) await breath();
    const task = taskOf(f.e.path); if (task && task.state !== 'done') continue; const tm = task?.meta as { imdbId?: string; anilistId?: number; season?: number; episode?: number } | undefined; if (tm?.anilistId) continue;
    const n = readName(f.rel, f.root); const stem = stemOf(f.e.name);
    // (Its own .nfo, its folder's movie.nfo — a lone film's folder: whatever .nfo it holds —, the show's tvshow.nfo above it.)
    const by = folder(f.near).nfo; const alone = folder(f.ups[0]).videos === 1;
    const own = by.get(`${stem}.nfo`) ?? (n.episode !== undefined ? undefined : f.rel.length > 1 && by.get('movie.nfo') || (alone ? by.values().next().value : undefined)); const show = f.ups.map((u) => folder(u).nfo.get('tvshow.nfo')).find(Boolean);
    const stamp = (own?.mtime ?? 0) + (show?.mtime ?? 0); const old = had.get(f.e.path); const subs = subsBeside(f.e, f.near);
    if (old && old.size === f.e.size && old.mtime === f.e.mtime && (old.nfo ?? 0) === stamp && !tm?.imdbId) { files.push({ ...old, ...(subs.length ? { subs } : { subs: undefined }) }); continue; }
    const [a, b] = await Promise.all([own ? nfo(own.path) : null, show ? nfo(show.path) : null]);
    const said = b && (n.episode !== undefined || a?.of === 'episode') ? b : a && a.of !== 'episode' && !(a.of === 'movie' && n.episode !== undefined) ? a : null;
    if (n.fansub && !said && !n.imdb) continue;
    const season = a?.of === 'episode' ? a.season ?? n.season : n.season; const episode = a?.of === 'episode' ? a.episode ?? n.episode : n.episode;
    const ids = said?.imdb || said?.tmdb ? { imdb: said.imdb, tmdb: said.tmdb, from: 'nfo' as const } : tm?.imdbId ? { imdb: tm.imdbId, from: 'task' as const } : n.imdb || n.tmdb ? { imdb: n.imdb, tmdb: n.tmdb, from: 'name' as const } : {};
    const title = said?.title || (b?.title ?? (a?.of === 'episode' ? a.title : undefined)) || n.title; const year = said?.year ?? n.year;
    const g = { title, year, season, episode, ...ids };
    files.push({ path: f.e.path, name: f.e.name, size: f.e.size, mtime: f.e.mtime, key: titleKey(g), ...JSON.parse(JSON.stringify({ ...g, episodeEnd: n.episodeEnd, part: n.part, subs: subs.length ? subs : undefined, nfo: stamp || undefined })) as Omit<DiskFile, 'path' | 'name' | 'size' | 'mtime' | 'key'> });
  }
  index = { v: 1, at: Date.now(), files }; await db.setMeta(IX, index).catch(() => undefined); changed();
  await matchAll((n, of) => tell({ at: 'titles', n, of }));
}
export const scanning = (): boolean => !!running;

/** What the catalogue says a group of files is: its id asked for its name and picture, or its name looked up. */
async function find(f: DiskFile): Promise<Match | null> {
  const type = f.episode !== undefined ? 'series' as const : 'movie' as const; const cm = await import('./cinemeta');
  let id = f.imdb;
  if (!id && f.tmdb) { try { const T = await import('./tmdb'); if (T.tmdbKey()) id = (await T.imdbOf(type === 'movie' ? 'movie' : 'tv', f.tmdb)) ?? undefined; } catch { /* no key, no net */ } }
  if (id) { const m = await cm.meta(type, id); return { id: m.id, type: m.type, name: m.name, poster: m.poster, year: m.releaseInfo ?? m.year, by: f.from ?? 'name', at: Date.now() }; }
  const M = await import('../meta/match'); const ask = (title: string, year?: number) => M.matchRelease({ title, year, season: f.season, episode: f.episode, anime: false, batch: false });
  // («Wonder Woman 1984»: the year may belong to the title.)
  const c = (await ask(f.title, f.year)) ?? (f.year ? await ask(`${f.title} ${f.year}`) : null);
  return c?.ids.imdb && c.kind !== 'anime' ? { id: c.ids.imdb, type: c.kind, name: c.title, poster: c.cover, ...(c.year ? { year: String(c.year) } : {}), by: 'search', at: Date.now() } : null;
}
async function matchAll(onStep: (n: number, of: number) => void): Promise<void> {
  const firsts = new Map<string, DiskFile>(); for (const f of index?.files ?? []) if (!firsts.has(f.key)) firsts.set(f.key, f);
  // (One not found is asked again after three days; a page once found stays, until it is corrected.)
  const todo = [...firsts.values()].filter((f) => { const m = matches[f.key]; return !hand.titles[f.key] && !(m && ('id' in m || Date.now() - m.none < 3 * 86400e3)); });
  let at = 0, done = 0, failed = 0; const one = async (): Promise<void> => { while (at < todo.length && failed < 6) { const f = todo[at++]; try { matches[f.key] = (await find(f)) ?? { none: Date.now() }; failed = 0; } catch { failed++; /* the net: asked again next time */ } onStep(++done, todo.length); if (done % 8 === 0) { await db.setMeta(MX, matches).catch(() => undefined); changed(); } } };
  await Promise.all([one(), one(), one(), one()]);
  // (What is not there now may be on a drive that is unplugged: its page is remembered, up to a few thousand of them.)
  const gone = Object.keys(matches).filter((k) => !firsts.has(k)); let spare = Object.keys(matches).length - 5000; for (const k of gone) if ('none' in matches[k] || spare-- > 0) delete matches[k];
  await db.setMeta(MX, matches).catch(() => undefined); changed();
}
/** Read again in the background when the last look is old (only once folders were looked at before). */
export async function refreshStale(): Promise<void> { await load(); if (index && canScan() && Date.now() - index.at > FRESH) await scan().catch(() => undefined); }
/** A file found gone when it was to be played: not offered again. */
export async function forget(paths: string[]): Promise<void> { await load(); if (!index) return; const out = new Set(paths); index = { ...index, files: index.files.filter((f) => !out.has(f.path)) }; await db.setMeta(IX, index).catch(() => undefined); changed(); }
export async function scannedAt(): Promise<number> { await load(); return index?.at ?? 0; }

/** Every title on the disk: the files of one page together, whatever their names say. */
export async function titles(): Promise<DiskTitle[]> {
  await load(); const out = new Map<string, DiskTitle>();
  for (const f0 of index?.files ?? []) {
    const fh = hand.files[f0.path]; const f = fh && (fh.season !== undefined || fh.episode !== undefined) ? { ...f0, season: fh.season ?? f0.season, episode: fh.episode ?? f0.episode } : f0;
    const h = hand.titles[f.key]; if (h === 'out' && !fh?.match) continue; const auto = matches[f.key]; const match = fh?.match ?? (h && h !== 'out' ? h : auto && 'id' in auto ? auto : undefined);
    const k = match ? match.id : f.key; const g = out.get(k) ?? { key: k, keys: [], type: match?.type ?? (f.episode !== undefined ? 'series' : 'movie'), title: match?.name ?? f.title, year: f.year, ...(match ? { match } : {}), files: [], at: 0 };
    g.files.push(f); if (!g.keys.includes(f.key)) g.keys.push(f.key); g.at = Math.max(g.at, f.mtime); out.set(k, g);
  }
  return [...out.values()];
}
/** The files of a page (its tt id), without those of a download still in the list (the page shows that one by itself). */
export async function filesOf(id: string, tasks: Task[] = []): Promise<DiskFile[]> {
  const t = (await titles()).find((x) => x.match?.id === id); if (!t) return [];
  const roots = tasks.filter((x) => x.dir).map((x) => `${clean(x.dir!)}/${x.name}`.replace(/\\/g, '/')); return t.files.filter((f) => !roots.some((r) => inside(f.path.replace(/\\/g, '/'), r)));
}
/** A show's files by «season:episode», each episode's versions the best first; a double episode under both. */
export function byEpisode(files: DiskFile[]): Map<string, DiskFile[]> {
  const m = new Map<string, DiskFile[]>(); for (const f of files) if (f.episode !== undefined) for (let e = f.episode; e <= Math.min(f.episodeEnd ?? f.episode, f.episode + 9); e++) { const k = `${f.season ?? 1}:${e}`; const l = m.get(k); if (l) l.push(f); else m.set(k, [f]); }
  for (const [k, v] of m) m.set(k, sortVersions(v)); return m;
}
export const versionsOf = (files: DiskFile[]): DiskFile[] => sortVersions(files.filter((f) => !f.part || f.part === 1));

// ---- corrections by hand
const keepHand = async (): Promise<void> => { await db.setMeta(HX, hand).catch(() => undefined); changed(); };
/** All of a title's files put on another page; null: asked of the catalogue again; «out»: not a film nor a series. */
export async function setTitle(keys: string[], m: Omit<Match, 'by' | 'at'> | null | 'out', files: DiskFile[] = []): Promise<() => Promise<void>> {
  await load(); const was = JSON.parse(JSON.stringify(hand)) as Hand;
  for (const k of keys) { if (m) hand.titles[k] = m === 'out' ? 'out' : { ...m, by: 'hand', at: Date.now() }; else { delete hand.titles[k]; delete matches[k]; } }
  for (const f of files) if (hand.files[f.path]) delete hand.files[f.path].match;
  await keepHand(); return async () => { hand = was; await keepHand(); };
}
/** One file put on another page, or at another season and episode. */
export async function setFile(path: string, o: { match?: Omit<Match, 'by' | 'at'>; season?: number; episode?: number }): Promise<void> {
  await load(); const x = (hand.files[path] ??= {}); if (o.match) x.match = { ...o.match, by: 'hand', at: Date.now() }; if (o.season !== undefined) x.season = o.season; if (o.episode !== undefined) x.episode = o.episode; await keepHand();
}
export const outCount = async (): Promise<number> => { await load(); return Object.values(hand.titles).filter((x) => x === 'out').length; };
export async function bringBack(): Promise<void> { await load(); for (const [k, v] of Object.entries(hand.titles)) if (v === 'out') delete hand.titles[k]; await keepHand(); }

// ---- which version was played last (offered first the next time)
const LAST = 'kt.tv.diskLast'; const lastAll = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(LAST) ?? '{}') as Record<string, string>; } catch { return {}; } };
/** A title's words for its version («4K HDR10 REMUX»): another episode's file of the same kind is taken with it. */
const kindOf = (f: DiskFile): string => f.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/s\d+\s?e\d+.*?(?=\d{3,4}p|$)/i, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').slice(-6).join(' ');
export function rememberVersion(id: string, f: DiskFile): void { const a = lastAll(); a[id] = kindOf(f); const ks = Object.keys(a); if (ks.length > 300) delete a[ks[0]]; try { localStorage.setItem(LAST, JSON.stringify(a)); } catch { /* full */ } }
export function preferred(id: string, versions: DiskFile[]): DiskFile | undefined { const k = lastAll()[id]; return (k ? versions.find((f) => kindOf(f) === k) : undefined) ?? versions[0]; }
