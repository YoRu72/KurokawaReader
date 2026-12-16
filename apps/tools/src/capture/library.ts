// Capture — the section's library: the episodes added (kept across restarts unless the user says not to), each with
// what its runs saved — batches of stills, grids and GIFs with the time each was taken from —, and the gallery's list
// made from them. Pure apart from loadLib/saveLib (the browser's storage): the node tests run every rule here.
import type { Recipe } from './recipe';
import type { Pick, GifMoment } from './types';
import { fold } from '../util/arNorm';

export type EpState = 'new' | 'download' | 'queued' | 'scanning' | 'saving' | 'saved' | 'failed' | 'cancelled';
export type ItemKind = 'still' | 'grid' | 'gif' | 'clip' | 'pic';
/** Where a picture taken from a link came from (shown in its details; nothing else is kept). */
export interface LinkSource { link: string; author?: string; text?: string; href?: string }
export interface LibItem {
  kind: ItemKind; path: string; name: string;
  /** Where in the episode (seconds): a still's frame, a GIF's start. */
  t?: number; end?: number; scene?: number; bucket?: number;
  /** Kept when «Pick again» re-rolls the rest. */
  pinned?: boolean;
  at: number;
  /** A picture added from a link: its post. */
  from?: LinkSource;
  /** Tools 0.25.1: made in the app's working storage (auto-save off) — only in the app until saved. */
  work?: boolean;
  /** Where it was saved (keep.ts destKey: the gallery, a folder): saving there again copies nothing. */
  saved?: string[];
}
export interface LibBatch {
  id: string; dir: string; at: number;
  /** What made it (the same width, format, subtitles and names when one picture is made again). */
  recipe?: Recipe;
  /** All frames: the batch is a folder of numbered folders, read when the gallery opens. */
  all?: boolean; count?: number;
  /** Tools 0.25.1: made in the app's working storage (auto-save off). */
  work?: boolean;
  items: LibItem[];
}
export interface EpInfo { width: number; height: number; duration: number; subs: number; subName?: string }
export interface LibEpisode {
  id: string; src: string; name: string; size: number; mtime: number; addedAt: number;
  info?: EpInfo; state: EpState; progress?: number; error?: string;
  /** A download this file comes from (its run waits until the file is whole). */
  task?: { id: string; file: number };
  /** Its run was asked for while the file was still downloading (started once whole, even after a restart). */
  want?: boolean;
  batches: LibBatch[];
  /** Moments «Pick again» has offered for this episode (and let go since): never offered again until none is left. */
  offered?: { stills: number[]; gifs: { start: number; end: number }[] };
  /** Not an episode: the pictures added from one post's link (kept for the gallery only, never run). */
  post?: LinkSource;
  /** Tools 0.25.1: a video from a link kept in the app's cache (not on the device); `videoSaved`: the places it was
   *  saved to since (keep.ts destKey), `videoWhere` the last one's name; `videoGone`: the cached copy was deleted. */
  cached?: boolean; videoSaved?: string[]; videoWhere?: string; videoGone?: boolean;
}
export interface Library { v: 1; episodes: LibEpisode[] }
export interface NewFile { src: string; name: string; size?: number; mtime?: number; task?: { id: string; file: number }; cached?: boolean }

export const LIB_KEY = 'kt.capture.lib';
const MAX_EPISODES = 200; const MAX_BATCHES = 40;
export const emptyLib = (): Library => ({ v: 1, episodes: [] });
let seq = 0;
const nid = (p: string, now: number) => `${p}${now.toString(36)}${(seq++).toString(36)}`;

/** One file however it was named (Tools 0.24.4: a path and its file: address, two Unicode forms of one name, a Windows
 *  path in another case or with other slashes — one episode, not two). */
export function srcKey(src: string): string {
  let p = src;
  if (/^file:\/\//i.test(p)) { try { p = decodeURIComponent(p.replace(/^file:\/\//i, '')); } catch { /* as is */ } if (/^\/[a-z]:/i.test(p)) p = p.slice(1); }
  p = p.normalize('NFC');
  if (/^[a-z]:[\\/]/i.test(p) || p.includes('\\')) p = p.replace(/\\/g, '/').toLowerCase();
  return p;
}
const nameKey = (n: string) => n.normalize('NFC').toLowerCase();
/** The same file reached another way (a content: address from a picker, a path from the downloads): its name and size. */
const sameFile = (e: { src: string; name: string; size: number }, f: { src: string; name?: string; size?: number }): boolean =>
  srcKey(e.src) === srcKey(f.src) || (!!f.size && e.size === f.size && !!f.name && nameKey(e.name) === nameKey(f.name) && (/^content:/i.test(e.src) || /^content:/i.test(f.src)));
/** Files added: the new ones on top, in the order given; a file already listed stays where it is (its id kept), so adding twice does nothing. */
export function addEpisodes(lib: Library, files: NewFile[], now = Date.now()): { lib: Library; added: string[]; known: string[] } {
  const eps = lib.episodes.slice(); const added: string[] = []; const known: string[] = []; const fresh: LibEpisode[] = [];
  for (const f of files) {
    if (!f.src) continue;
    const had = eps.find((e) => sameFile(e, f)) ?? fresh.find((e) => sameFile(e, f));
    if (had) { known.push(had.id); continue; }
    const ep: LibEpisode = { id: nid('ep', now), src: f.src, name: f.name || f.src.split(/[\\/]/).pop() || f.src, size: f.size ?? 0, mtime: f.mtime ?? 0, addedAt: now, state: f.task ? 'download' : 'new', task: f.task, batches: [], ...(f.cached ? { cached: true } : {}) };
    fresh.push(ep); added.push(ep.id);
  }
  return { lib: { v: 1, episodes: [...fresh, ...eps].slice(0, MAX_EPISODES) }, added, known };
}
export const findEp = (lib: Library, id: string): LibEpisode | undefined => lib.episodes.find((e) => e.id === id);
/** One episode changed (a copy of the library with it replaced). */
export function patchEp(lib: Library, id: string, p: Partial<LibEpisode> | ((e: LibEpisode) => LibEpisode)): Library {
  return { v: 1, episodes: lib.episodes.map((e) => (e.id === id ? (typeof p === 'function' ? p(e) : { ...e, ...p }) : e)) };
}
/** An episode taken off the list (its saved files stay). */
export const removeEpisode = (lib: Library, id: string): Library => ({ v: 1, episodes: lib.episodes.filter((e) => e.id !== id) });
/** Every file an episode's runs saved (an All-frames batch: its folder). */
export const savedFiles = (e: LibEpisode): string[] => e.batches.flatMap((b) => (b.all ? [b.dir] : b.items.map((x) => x.path)));
/** «Clear history»: the list emptied; the files the runs saved given back, for the separate question whether to delete them. */
export function clearHistory(lib: Library): { lib: Library; files: string[] } { return { lib: emptyLib(), files: lib.episodes.flatMap(savedFiles) }; }
export function counts(e: LibEpisode): { stills: number; grids: number; gifs: number; clips: number; all: number } {
  const c = { stills: 0, grids: 0, gifs: 0, clips: 0, all: 0 };
  for (const b of e.batches) { if (b.all) c.all += b.count ?? 0; for (const x of b.items) { if (x.kind === 'still') c.stills++; else if (x.kind === 'grid') c.grids++; else if (x.kind === 'clip') c.clips++; else c.gifs++; } }
  return c;
}
/** The episode's picture: its first still kept (pinned first), else none. */
export const thumbOf = (e: LibEpisode): string | null => { const st = e.batches.flatMap((b) => b.items).filter((x) => x.kind === 'still'); return (st.find((x) => x.pinned) ?? st[0])?.path ?? null; };

const extOf = (p: string) => (/\.([a-z0-9]+)$/i.exec(p)?.[1] ?? '').toLowerCase();
const baseOf = (p: string) => p.split(/[\\/]/).pop() ?? p;
/** What a finished run saved, as a batch: the stills in the order of their picks, then the grid sheets, then the GIFs. */
export function batchFromRun(res: { dir: string; files: string[]; count: number }, recipe: Recipe, picks: Pick[], gifs: GifMoment[], now = Date.now(), work = false): LibBatch {
  const b = batchFromRun0(res, recipe, picks, gifs, now); return work ? { ...b, work: true, items: b.items.map((x) => ({ ...x, work: true })) } : b;
}
function batchFromRun0(res: { dir: string; files: string[]; count: number }, recipe: Recipe, picks: Pick[], gifs: GifMoment[], now: number): LibBatch {
  const id = nid('b', now);
  if (recipe.mode === 'all') return { id, dir: res.files[0] ?? res.dir, at: now, recipe, all: true, count: res.count, items: [] };
  const items: LibItem[] = []; let si = 0, gi = 0; const on = picks.filter((p) => !p.off);
  for (const f of res.files) {
    const ext = extOf(f); const name = baseOf(f);
    if (ext === 'gif') { const g = gifs[gi++]; items.push({ kind: 'gif', path: f, name, t: g?.start, end: g?.end, scene: g?.scene, at: now }); continue; }
    const isGrid = recipe.grid && (!recipe.stills || si >= on.length) && / grid( \d+)?\.[a-z0-9]+$/i.test(name);
    if (isGrid) { items.push({ kind: 'grid', path: f, name, at: now }); continue; }
    const p = on[si++]; items.push({ kind: 'still', path: f, name, t: p?.t, scene: p?.scene, bucket: p?.bucket, at: now });
  }
  return { id, dir: res.dir, at: now, recipe, items };
}
/** What a clip export saved, as a batch: each file with the segment it was made from (several joined: the first's start, the last's end). */
export function batchFromClips(res: { dir: string; files: string[] }, recipe: Recipe | undefined, spans: { a: number; b: number; name?: string }[][], now = Date.now()): LibBatch {
  const items: LibItem[] = res.files.map((f, i) => { const sp = spans[i] ?? []; const k: ItemKind = extOf(f) === 'gif' ? 'gif' : 'clip'; return { kind: k, path: f, name: baseOf(f), t: sp[0]?.a, end: sp[sp.length - 1]?.b, at: now }; });
  return { id: nid('b', now), dir: res.dir, at: now, recipe, items };
}
/** Two results that are the same picture: the same kind at the same moment (a still within half a frame; a picked GIF
 *  within 0.05 s at both ends). Grids and the editor's clips: only their path tells them apart. */
export function sameMoment(a: LibItem, b: LibItem): boolean {
  if (a.kind !== b.kind || a.t === undefined || b.t === undefined) return false;
  if (a.kind === 'still') return Math.abs(a.t - b.t) <= 0.02;
  // (Only the picker's GIFs (they carry their scene): the editor's clips and GIFs of one span in other shapes, sizes or
  // formats are different files made on purpose.)
  if (a.kind !== 'gif' || a.scene === undefined || b.scene === undefined) return false;
  return Math.abs(a.t - b.t) <= 0.05 && Math.abs((a.end ?? a.t) - (b.end ?? b.t)) <= 0.05;
}
/** Each path once and each moment once (the first kept: the newest, as batches are newest first). */
export function uniqueResults<T extends LibItem>(xs: T[]): T[] {
  const seen = new Set<string>(); const kept: T[] = [];
  for (const x of xs) { if (seen.has(x.path) || kept.some((y) => sameMoment(x, y))) continue; seen.add(x.path); kept.push(x); }
  return kept;
}
/** A batch added to an episode (newest first; the oldest let go past the cap — their files stay). */
export function addBatch(lib: Library, epId: string, b: LibBatch): Library {
  return patchEp(lib, epId, (e) => {
    // (Tools 0.24.3: a file already listed is never listed again — a run's end heard twice, a batch recorded twice;
    // the batch already there keeps it. Tools 0.24.4: nor the same moment under another name. Files are not touched.)
    const had = new Set(e.batches.flatMap((x) => (x.all ? [x.dir] : x.items.map((y) => y.path)))); const listed = e.batches.flatMap((x) => x.items);
    if (e.batches.some((x) => x.id === b.id) || (b.all && had.has(b.dir))) return { ...e, state: 'saved', progress: 1, error: undefined };
    const items = uniqueResults(b.items).filter((x) => !had.has(x.path) && !listed.some((y) => sameMoment(x, y)));
    if (!b.all && !items.length) return { ...e, state: e.batches.length ? 'saved' : 'new', progress: undefined, error: undefined };
    return { ...e, state: 'saved', progress: 1, error: undefined, batches: [{ ...b, items }, ...e.batches].slice(0, MAX_BATCHES) };
  });
}
/** The same path once (the first kept). */
export function uniqueItems<T extends { path: string }>(xs: T[]): T[] { const seen = new Set<string>(); return xs.filter((x) => (seen.has(x.path) ? false : (seen.add(x.path), true))); }
/** A library whose episodes list each file once (an older list with a batch recorded twice, read back). */
export function dedupeLib(lib: Library): Library {
  let changed = false;
  // (Tools 0.24.4: one file listed as two episodes — added by the picker and from the downloads, a path and its file:
  // address — becomes one, its batches together, newest first.)
  const eps: LibEpisode[] = [];
  for (const e of lib.episodes) {
    const k = eps.findIndex((x) => sameFile(x, e));
    if (k < 0) { eps.push(e); continue; }
    changed = true; const a = eps[k]; eps[k] = { ...a, batches: [...a.batches, ...e.batches].sort((x, y) => y.at - x.at), offered: a.offered || e.offered ? { stills: [...(a.offered?.stills ?? []), ...(e.offered?.stills ?? [])], gifs: [...(a.offered?.gifs ?? []), ...(e.offered?.gifs ?? [])] } : undefined };
  }
  const episodes = eps.map((e) => {
    const seen = new Set<string>(); const ids = new Set<string>(); const kept: LibItem[] = []; let ch = false;
    const batches = e.batches.filter((b) => (ids.has(b.id) ? ((ch = true), false) : (ids.add(b.id), true))).map((b) => {
      // (The same path twice, or the same moment under two names — 0.24.3's «Pick again» could land on a moment an
      // older batch has —: listed once, the newest kept. The other file stays on disk, unlisted.)
      if (b.all) return b; const items = b.items.filter((x) => (seen.has(x.path) || kept.some((y) => sameMoment(x, y)) ? ((ch = true), false) : (seen.add(x.path), kept.push(x), true))); return items.length === b.items.length ? b : { ...b, items };
    }).filter((b) => b.all || b.items.length);
    if (ch) changed = true; return ch ? { ...e, batches } : e;
  });
  return changed ? { v: 1, episodes } : lib;
}
/** The moments an episode already has as GIFs and stills (a run again of it does not make the same ones twice). */
export function savedMoments(e: LibEpisode): { gifs: { start: number; end: number }[]; stills: number[] } {
  const xs = e.batches.flatMap((b) => b.items);
  return { gifs: xs.filter((x) => x.kind === 'gif' && x.t !== undefined && x.end !== undefined).map((x) => ({ start: x.t!, end: x.end! })), stills: xs.filter((x) => x.kind === 'still' && x.t !== undefined).map((x) => x.t!) };
}
/** Every moment the episode has had: saved now, or offered by «Pick again» before (Tools 0.24.4: a fresh pick keeps away from all). */
export function seenMoments(e: LibEpisode): { gifs: { start: number; end: number }[]; stills: number[] } {
  const s = savedMoments(e); return { stills: [...s.stills, ...(e.offered?.stills ?? [])], gifs: [...s.gifs, ...(e.offered?.gifs ?? [])] };
}
/** How many offered moments an episode keeps of each kind (the oldest let go past it). */
export const OFFERED_MAX = 400;
/** Moments offered, remembered for the episode (kept with the list, so a restart does not offer them again).
 *  `reset`: that kind starts over from these (every moment had been offered: the cycle begins again). */
export function noteOffered(lib: Library, epId: string, o: { stills?: number[]; gifs?: { start: number; end: number }[]; reset?: { stills?: boolean; gifs?: boolean } }): Library {
  return patchEp(lib, epId, (e) => {
    const was = e.offered ?? { stills: [], gifs: [] }; const r = o.reset ?? {};
    const stills = [...(r.stills ? [] : was.stills), ...(o.stills ?? [])].map((t) => Math.round(t * 1000) / 1000).slice(-OFFERED_MAX);
    const gifs = [...(r.gifs ? [] : was.gifs), ...(o.gifs ?? []).map((g) => ({ start: g.start, end: g.end }))].slice(-OFFERED_MAX);
    return { ...e, offered: { stills, gifs } };
  });
}
/** One item put in another's place (a still made again: swapped, nudged). */
export function replaceItem(lib: Library, oldPath: string, next: LibItem): Library {
  return { v: 1, episodes: lib.episodes.map((e) => (e.batches.some((b) => b.items.some((x) => x.path === oldPath)) ? { ...e, batches: e.batches.map((b) => ({ ...b, items: b.items.map((x) => (x.path === oldPath ? next : x)) })) } : e)) };
}
/** An item added to a batch (a pick made on the scene map), kept in time order among the stills. */
export function addItem(lib: Library, batchId: string, it: LibItem): Library {
  return { v: 1, episodes: lib.episodes.map((e) => ({ ...e, batches: e.batches.map((b) => (b.id !== batchId ? b : { ...b, items: [...b.items, it].sort((x, y) => (x.kind === y.kind ? (x.t ?? 0) - (y.t ?? 0) : order[x.kind] - order[y.kind])) })) })) };
}
const order: Record<ItemKind, number> = { still: 0, grid: 1, gif: 2, clip: 3, pic: 4 };
/** Items taken off the list (their files deleted by the caller); a batch left empty goes too. */
export function removeItems(lib: Library, paths: Iterable<string>): Library {
  const gone = new Set(paths);
  return { v: 1, episodes: lib.episodes.map((e) => { const bs = e.batches.map((b) => ({ ...b, items: b.items.filter((x) => !gone.has(x.path)) })).filter((b) => b.all ? !gone.has(b.dir) : b.items.length > 0); return { ...e, batches: bs, state: bs.length ? e.state : e.state === 'saved' ? 'new' : e.state }; }) };
}
export function setPinned(lib: Library, path: string, pinned: boolean): Library {
  return { v: 1, episodes: lib.episodes.map((e) => ({ ...e, batches: e.batches.map((b) => ({ ...b, items: b.items.map((x) => (x.path === path ? { ...x, pinned } : x)) })) })) };
}
/** Files moved or deleted outside the app: quietly off the list (`present`: the paths that still exist). */
export function dropMissing(lib: Library, present: Set<string>): Library {
  const all = lib.episodes.flatMap(savedFiles); const gone = all.filter((p) => !present.has(p));
  return gone.length ? removeItems(lib, gone) : lib;
}

/** The real episodes (a post's pictures left out). */
export const episodesOnly = (lib: Library): LibEpisode[] => lib.episodes.filter((e) => !e.post);
/** Pictures saved from a post's link put in the gallery: under that post's record (made once), each picture once
 *  (one already saved from the same address is not added again). */
export function addLinkPictures(lib: Library, post: LinkSource, dir: string, pics: { path: string; name: string; href: string }[], now = Date.now()): { lib: Library; added: string[]; known: number } {
  const had = new Set(lib.episodes.flatMap((e) => e.batches.flatMap((b) => b.items.map((x) => x.from?.href).filter(Boolean))));
  const fresh = pics.filter((p) => !had.has(p.href)); const known = pics.length - fresh.length;
  if (!fresh.length) return { lib, added: [], known };
  const items: LibItem[] = fresh.map((p) => ({ kind: 'pic', path: p.path, name: p.name, at: now, from: { ...post, href: p.href } }));
  const batch: LibBatch = { id: nid('lb', now), dir, at: now, items };
  const ex = lib.episodes.find((e) => e.post?.link === post.link);
  const eps = ex ? lib.episodes.map((e) => (e === ex ? { ...e, batches: [...e.batches, batch] } : e)) : [{ id: nid('lp', now), src: post.link, name: post.author || post.link, size: 0, mtime: 0, addedAt: now, state: 'saved' as EpState, batches: [batch], post }, ...lib.episodes];
  return { lib: { v: 1, episodes: eps.slice(0, MAX_EPISODES) }, added: items.map((x) => x.path), known };
}

export type GalleryKind = 'all' | ItemKind;
export interface GalleryItem extends LibItem { ep: string; epName: string; batch: string; dir: string }
export interface GalleryQuery { kind: GalleryKind; ep?: string; sort: 'date' | 'name'; desc?: boolean; q?: string }
/** The gallery: every saved item of every episode, by kind, by episode, matched by its file name, sorted. */
export function galleryList(lib: Library, o: GalleryQuery): GalleryItem[] {
  const q = fold(o.q ?? '');
  const out: GalleryItem[] = []; const seen = new Set<string>();
  for (const e of lib.episodes) { if (o.ep && e.id !== o.ep) continue; for (const b of e.batches) for (const x of b.items) {
    if (o.kind !== 'all' && x.kind !== o.kind) continue; if (q && !fold(x.name).includes(q)) continue;
    if (seen.has(x.path) || out.some((y) => y.ep === e.id && sameMoment(x, y))) continue; seen.add(x.path);
    out.push({ ...x, ep: e.id, epName: e.name, batch: b.id, dir: b.dir });
  } }
  const desc = o.desc ?? o.sort === 'date';
  const cmp = o.sort === 'name' ? (a: GalleryItem, b: GalleryItem) => a.name.localeCompare(b.name, undefined, { numeric: true }) : (a: GalleryItem, b: GalleryItem) => a.at - b.at || (a.t ?? 0) - (b.t ?? 0);
  return out.sort((a, b) => (desc ? -cmp(a, b) : cmp(a, b)));
}
/** The files of a saved folder the gallery shows (pictures and GIFs; the run's staging names left out). */
export const isShowable = (name: string): boolean => /\.(png|jpe?g|webp|gif|mp4|mkv)$/i.test(name) && !/\.kt-part/i.test(name) && !name.startsWith('.');

/** A library read back: runs that were going when the app closed become waiting again; nothing else changed. */
export function settle(lib: Library): Library {
  return { v: 1, episodes: lib.episodes.map((e) => (['queued', 'scanning', 'saving'].includes(e.state) ? { ...e, state: e.batches.length ? 'saved' : e.task ? 'download' : 'new', progress: undefined } : e)) };
}
export function parseLib(raw: string | null): Library {
  try { const x = JSON.parse(raw ?? '') as Library; if (x && x.v === 1 && Array.isArray(x.episodes)) return dedupeLib(settle({ v: 1, episodes: x.episodes.filter((e) => e && typeof e.src === 'string' && typeof e.id === 'string').map((e) => ({ ...e, batches: Array.isArray(e.batches) ? e.batches : [], offered: e.offered && Array.isArray(e.offered.stills) && Array.isArray(e.offered.gifs) ? { stills: e.offered.stills.filter((t) => typeof t === 'number'), gifs: e.offered.gifs.filter((g) => g && typeof g.start === 'number' && typeof g.end === 'number') } : undefined })) })); } catch { /* none */ }
  return emptyLib();
}
export function loadLib(): Library { try { return parseLib(localStorage.getItem(LIB_KEY)); } catch { return emptyLib(); } }
/** Kept (history on) or let go (history off: the list lives only until the app closes). */
export function saveLib(lib: Library, keep: boolean): void {
  try { if (keep) localStorage.setItem(LIB_KEY, JSON.stringify({ v: 1, episodes: lib.episodes.map((e) => ({ ...e, progress: undefined })) })); else localStorage.removeItem(LIB_KEY); } catch { /* full or private: the list stays for now */ }
}
