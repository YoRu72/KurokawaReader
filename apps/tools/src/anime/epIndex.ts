// (AN3) Which episodes of a show you have — one answer for the whole app. Pure: handed the downloads (the engine's
// tasks), the files found on the disk and the paths found missing, it says for every episode whether it is downloaded,
// coming (and how far, by its OWN file inside a batch), waiting in a batch, in parts, only on the disk, gone, or not
// there; which files hold it (task and file, or a path), their quality, group, version, size and subtitles; and the
// extras (openings, endings, specials) apart, never counted as episodes. Nothing here asks the engine or the disk:
// anime/epState.ts gathers the inputs and keeps the result in memory.
import { parseFilename, similar, type ExtraKind } from './anitomy';
import type { Task } from '../engine/types';
import { localPathOf } from '../engine/localPath';

/** The show the files are matched to: its titles, its episode count, and where its numbers start when a release
 *  counts from the first season («absolute 25» is episode 1 of a second season after 24). */
export interface ShowRef { id: number; titles: string[]; episodes?: number | null; offset?: number; season?: number; movie?: boolean;
  /** The episodes of the earlier parts of the same season (a split cour): «S2 - 13» of a second part of 12 is its 1. */
  part?: number }
/** A download's files by episode, kept in the task's meta: the file's index → its episodes ([] for an extra or a file of another show). */
export type FileEps = Record<string, number[]>;
export interface FileMap { eps: number[]; extra?: ExtraKind; part?: number; version: number; group?: string; quality?: string; crc?: string; wrong?: boolean }

const VIDEO = /\.(mkv|mp4|m4v|webm|avi|mov|ts|m2ts|mts|wmv|flv|ogv|3gp)$/i;
const SUB = /\.(ass|ssa|srt|vtt|sup|idx)$/i;
export const isVideoName = (n: string): boolean => VIDEO.test(n);
const baseName = (p: string): string => p.split(/[\\/]/).pop() ?? p;
const stemOf = (p: string): string => baseName(p).replace(/\.[^.]+$/, '').toLowerCase();

/** A title for comparing: lower case, no season words, letters and digits only. */
export const normTitle = (s: string): string => s.toLowerCase().replace(/\b(season|s)\s*\d+\b|\b\d+(st|nd|rd|th)\s+season\b|\bpart\s*\d+\b/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Does a name's title belong to the show? undefined when the name has no title to tell by («05.mkv»). */
export function titleFits(show: ShowRef, title: string): boolean | undefined {
  const t = normTitle(title); if (t.length < 3 || /^[\d ]+$/.test(t)) return undefined;
  return show.titles.some((x) => { const n = normTitle(x); if (!n) return false; return n === t || (t.length >= 4 && n.startsWith(t)) || (n.length >= 4 && t.startsWith(n)) || similar(n, t) >= 0.62; });
}
const seasonOfPath = (path: string): number | undefined => { const m = /(?:^|[\\/])(?:season|s)[ ._-]?(\d{1,2})(?:[\\/]|$)/i.exec(path); return m ? Number(m[1]) : undefined; };

/** One file's episodes for this show (by its name, then its folder): numbering from the first season brought into
 *  this one, a range in one file («01-02») split, a special or an opening an extra, another season or another show
 *  `wrong` — never matched by the number alone. */
export function mapFile(path: string, show: ShowRef): FileMap {
  const name = baseName(path); const p = parseFilename(name);
  const base: FileMap = { eps: [], version: p.version ?? 1, ...(p.group ? { group: p.group } : {}), ...(p.resolution ? { quality: p.resolution } : {}), ...(p.crc ? { crc: p.crc } : {}), ...(p.part ? { part: p.part } : {}) };
  if (p.extra) return { ...base, extra: p.extra };
  const season = p.season ?? seasonOfPath(path); const want = show.season ?? 1;
  let ep = p.episode;
  // (A film, or a show of one episode: its one file, numbered or not.)
  if (ep === undefined) return (show.movie || show.episodes === 1) ? { ...base, eps: [1] } : base;
  if (season === 0) return { ...base, extra: 'sp' };
  const off = show.offset ?? 0; const count = show.episodes ?? undefined;
  const absolute = (n: number) => off > 0 && n > off && (count === undefined || n > count) && (count === undefined || n - off <= count);
  if (season !== undefined && season !== want) {
    // (Another season's file — unless it counts from the first season and lands in this one: «S01E25» in a pack.)
    if (!(absolute(ep) && season < want)) return { ...base, wrong: true };
  }
  const part = show.part ?? 0; const inPart = (n: number) => part > 0 && count !== undefined && n > count && n > part && n - part <= count;
  const fix = (n: number) => (absolute(n) ? n - off : inPart(n) ? n - part : n);
  if (p.episodeEnd !== undefined && p.episodeEnd > ep) {
    // (Two or three episodes in one file; a longer range in one file's name is a whole pack's name, not a file's.)
    if (p.episodeEnd - ep > 3) return base;
    const out: number[] = []; for (let n = ep; n <= p.episodeEnd; n++) out.push(fix(n)); return { ...base, eps: out };
  }
  ep = fix(ep);
  if (count !== undefined && count > 0 && ep > count && !absolute(p.episode!) && !inPart(p.episode!)) return { ...base, wrong: true };
  return { ...base, eps: [ep] };
}
/** A download's files by episode — what is kept in its meta as `fileEps`. In a folder of several shows, a file whose
 *  title is plainly another show's is left out; when no file's title can be told, the names alone decide. */
export function fileEpsOf(files: { index: number; path: string }[], show: ShowRef): FileEps {
  const vids = files.filter((f) => VIDEO.test(f.path));
  const fits = vids.map((f) => titleFits(show, parseFilename(baseName(f.path)).title) ?? titleFits(show, parseFilename(f.path.split(/[\\/]/).slice(-2, -1)[0] ?? '').title));
  const mixed = fits.some((x) => x === true) && fits.some((x) => x === false);
  const out: FileEps = {};
  vids.forEach((f, i) => { const m = mapFile(f.path, show); out[String(f.index)] = m.wrong || m.extra || (mixed && fits[i] === false) ? [] : m.eps; });
  return out;
}

/* ---------- the index ---------- */
export type EpState = 'none' | 'queued' | 'downloading' | 'paused' | 'partly' | 'downloaded' | 'ondisk' | 'gone';
export type CopyState = 'queued' | 'waiting' | 'downloading' | 'paused' | 'done' | 'gone';
export interface EpCopy { kind: 'task' | 'disk'; taskId?: string; fileIdx?: number; path?: string; name: string; size: number; done: number; state: CopyState; quality?: string; group?: string; version: number; sub: boolean; inBatch: boolean; part?: number; speed?: number; superseded?: boolean }
export interface EpInfo { ep: number; state: EpState; pct?: number; speed?: number; inBatch: boolean; parts?: { done: number; total: number }; copies: EpCopy[]; best?: EpCopy; have: number; watched: boolean }
export interface ExtraInfo { kind: ExtraKind; name: string; path?: string; taskId?: string; fileIdx?: number; size: number; done: boolean }
export interface Summary { total: number; downloaded: number; downloading: number; missing: number }
export interface ShowIndex { eps: Map<number, EpInfo>; extras: ExtraInfo[]; summary: Summary }
export interface DiskFile { path: string; name: string; size: number; mtime?: number }
export interface IndexInput {
  show: ShowRef; tasks: Task[]; disk?: DiskFile[];
  /** Paths found missing from the disk (deleted or moved outside the app). */ gone?: Set<string>;
  /** Episodes watched (the list's progress). */ watched?: number;
  /** Episodes aired (counted as missing when not here). */ aired?: number;
  /** The user's quality preference («1080»), for the copy Play takes. */ quality?: string;
  /** A task's files by episode when its meta has none (older downloads): derived once and kept by the caller. */ fileEps?: (t: Task) => FileEps | undefined;
}
const resNum = (q?: string): number => Number(/(\d{3,4})/.exec(q ?? '')?.[1] ?? 0);
/** The better of two copies by the user's quality, then the higher resolution, then the newer version, then size. */
export function better(a: EpCopy, b: EpCopy, want?: string): number {
  const w = (c: EpCopy) => (want && c.quality && c.quality.startsWith(want) ? 1 : 0);
  return w(b) - w(a) || resNum(b.quality) - resNum(a.quality) || b.version - a.version || (b.kind === 'task' ? 1 : 0) - (a.kind === 'task' ? 1 : 0) || b.size - a.size;
}
type EpMeta = { fileEps?: FileEps; episode?: number; batch?: boolean; fileIdx?: number } | undefined;
/** The file of a one-episode download that is that episode: the one chosen in it; else, when it holds several videos
 *  (a season pack streamed for one of its episodes), the one mapped to the episode; else its largest wanted video. */
function ownFile(vids: Task['files'], m: { episode?: number; fileIdx?: number }, epsOf: (i: number) => number[] | undefined): Task['files'][number] | undefined {
  return vids.find((f) => f.index === m.fileIdx && f.priority > 0)
    ?? (vids.length > 1 ? vids.filter((f) => epsOf(f.index)?.includes(m.episode!)).sort((x, y) => y.done - x.done || y.size - x.size)[0] : undefined)
    ?? [...vids].filter((f) => f.priority > 0 || f.done > 0).sort((x, y) => y.size - x.size)[0] ?? vids[0];
}
/** A task's files by episode: its meta's, else derived (an older download), else — one episode's download — its video. */
export function taskFileEps(t: Task, show: ShowRef, derived?: (t: Task) => FileEps | undefined): FileEps {
  const m = t.meta as EpMeta;
  const vids = t.files.filter((f) => VIDEO.test(f.path)); const map = () => m?.fileEps ?? derived?.(t) ?? fileEpsOf(t.files, show);
  if (m?.episode && !m.batch) {
    // (One episode's download: its own file is that episode, whatever the name says. A pack gone on in for the next
    // episodes: the others by their names, once the names tell the first one too — else their numbers are not this show's.)
    const all = vids.length > 1 ? map() : {}; const pick = ownFile(vids, m, (i) => all[String(i)]); if (!pick) return {};
    return { ...(Object.values(all).some((l) => l.includes(m.episode!)) ? all : {}), [String(pick.index)]: [m.episode] };
  }
  return map();
}
/** The episode a file's own name says (the last of a multi-episode file). */
export function episodeInName(path: string): number | undefined {
  const p = parseFilename(baseName(path)); if (p.extra || p.episode === undefined || !Number.isInteger(p.episode)) return undefined;
  return p.episodeEnd === undefined ? p.episode : p.episodeEnd - p.episode <= 3 ? p.episodeEnd : undefined;
}
/** The episode a download's file holds, for marking it watched: a single episode's download its own (its chosen file,
 *  else its largest video, as taskFileEps), else the file's episodes by the kept map (the last of a multi-episode file),
 *  else its name; undefined for an extra or a file with no number. */
export function episodeOfFile(t: Task, fileIndex: number, kept?: FileEps): number | undefined {
  const m = t.meta as EpMeta; const fe = m?.fileEps ?? kept;
  const named = (i: number): number | undefined => { const f = t.files.find((g) => g.index === i); return f && episodeInName(f.path); };
  if (m?.episode && !m.batch) {
    const vids = t.files.filter((f) => VIDEO.test(f.path)); if (vids.length <= 1) return m.episode;
    // (Never the first episode's number for another file only because that file is the largest: the next episode, played
    // from the same pack, was counted as the first again — and the one fetched ahead was the one being watched.)
    const own = ownFile(vids, m, (i) => { const l = fe?.[String(i)]; if (l) return l; const n = named(i); return n === undefined ? undefined : [n]; });
    if (!own || own.index === fileIndex) return m.episode;
  }
  const l = fe?.[String(fileIndex)]; if (l) return l.length ? l[l.length - 1] : undefined;
  return named(fileIndex);
}
export function buildIndex(o: IndexInput): ShowIndex {
  const { show } = o; const eps = new Map<number, EpInfo>(); const extras: ExtraInfo[] = []; const gone = o.gone ?? new Set<string>();
  const ownPaths = new Set<string>();
  const slot = (n: number): EpInfo => { let e = eps.get(n); if (!e) { e = { ep: n, state: 'none', inBatch: false, copies: [], have: 0, watched: (o.watched ?? 0) >= n }; eps.set(n, e); } return e; };
  for (const t of o.tasks) {
    const m = t.meta as { anilistId?: number; episode?: number; batch?: boolean } | undefined; if (m?.anilistId !== show.id) continue;
    const vids = t.files.filter((f) => VIDEO.test(f.path)); const subs = t.files.filter((f) => SUB.test(f.path));
    for (const f of t.files) { const lp = localPathOf(t, f.index); if (lp) ownPaths.add(lp); }
    const inBatch = !!m.batch || vids.length > 1;
    // (No file list yet — a magnet's details still coming —: one episode's download is that episode, queued; a batch is not known yet.)
    if (!vids.length) {
      if (m.episode && t.state !== 'failed') { const s = slot(m.episode); s.copies.push({ kind: 'task', taskId: t.id, name: t.name, size: t.total, done: t.done, state: t.state === 'paused' ? 'paused' : t.state === 'downloading' && t.done > 0 ? 'downloading' : 'queued', version: 1, sub: false, inBatch: false, speed: t.downSpeed || undefined }); }
      continue;
    }
    const fe = taskFileEps(t, show, o.fileEps);
    const active = vids.filter((f) => f.priority > 0 && !(f.size > 0 && f.done >= f.size) && (fe[String(f.index)] ?? []).length > 0);
    for (const f of vids) {
      const name = baseName(f.path); const complete = (f.size > 0 && f.done >= f.size) || ((t.state === 'done' || t.state === 'seeding') && f.priority > 0);
      const mapped = fe[String(f.index)]; const map = mapFile(f.path, show);
      if (map.extra && !(m.episode && !m.batch && mapped?.length)) { if (f.priority > 0 || complete) extras.push({ kind: map.extra, name, path: localPathOf(t, f.index), taskId: t.id, fileIdx: f.index, size: f.size, done: complete }); continue; }
      if (!mapped?.length) continue;
      if (!complete && f.priority === 0) continue;   // (left out of the download: not wanted, not coming)
      if (!complete && t.state === 'failed') continue;
      const path = localPathOf(t, f.index);
      let state: CopyState = complete ? 'done' : t.state === 'paused' ? 'paused' : t.state === 'queued' || t.state === 'metadata' || t.state === 'checking' ? 'queued' : f.done > 0 || f.priority === 2 || !inBatch ? 'downloading' : 'waiting';
      if (complete && path && gone.has(path)) state = 'gone';
      const stem = stemOf(f.path); const sub = subs.some((x) => stemOf(x.path).startsWith(stem));
      const speed = state === 'downloading' && active.length === 1 ? t.downSpeed || undefined : undefined;
      for (const n of mapped) slot(n).copies.push({ kind: 'task', taskId: t.id, fileIdx: f.index, path, name, size: f.size, done: complete ? f.size : f.done, state, quality: map.quality ?? (t.meta as { quality?: string } | undefined)?.quality, group: map.group, version: map.version, sub, inBatch, ...(map.part ? { part: map.part } : {}), ...(speed ? { speed } : {}) });
    }
  }
  for (const d of o.disk ?? []) {
    if (ownPaths.has(d.path) || !VIDEO.test(d.name)) continue;
    const p = parseFilename(d.name); const folder = d.path.split(/[\\/]/).slice(-2, -1)[0] ?? '';
    const fits = titleFits(show, p.title) ?? titleFits(show, parseFilename(folder).title);
    if (fits !== true) continue;   // (on the disk nothing tells the show but the name: it must say it)
    const map = mapFile(d.path, show);
    if (map.extra) { extras.push({ kind: map.extra, name: d.name, path: d.path, size: d.size, done: true }); continue; }
    if (map.wrong) continue;
    for (const n of map.eps) slot(n).copies.push({ kind: 'disk', path: d.path, name: d.name, size: d.size, done: d.size, state: gone.has(d.path) ? 'gone' : 'done', quality: map.quality, group: map.group, version: map.version, sub: false, inBatch: false, ...(map.part ? { part: map.part } : {}) });
  }
  for (const e of eps.values()) settle(e, o.quality);
  const total = Math.max(o.aired ?? 0, show.episodes ?? 0);
  const upto = Math.max(o.aired ?? total, 0); let downloaded = 0, downloading = 0;
  for (const e of eps.values()) { if (e.ep > Math.max(total, upto) && total) continue; if (e.state === 'downloaded' || e.state === 'ondisk') downloaded++; else if (e.state !== 'none' && e.state !== 'gone') downloading++; }
  const missing = Math.max(0, upto - [...eps.values()].filter((e) => e.ep <= upto && e.state !== 'none' && e.state !== 'gone').length);
  return { eps, extras, summary: { total, downloaded, downloading, missing } };
}
/** One episode's state from its copies: the newer version of a group over the older, parts counted, the best copy for Play. */
function settle(e: EpInfo, want?: string): void {
  // (v2 beats v1 of the same group and quality: the older is kept in the list but never played first.)
  for (const c of e.copies) if (e.copies.some((d) => d !== c && d.part === c.part && d.group === c.group && d.quality === c.quality && d.version > c.version && d.state !== 'gone')) c.superseded = true;
  const ready = e.copies.filter((c) => c.state === 'done' && !c.superseded);
  const whole = ready.filter((c) => !c.part);
  const parted = e.copies.filter((c) => c.part && !c.superseded);
  const byTask = new Map<string, EpCopy[]>(); for (const c of parted) { const k = c.taskId ?? c.path ?? ''; byTask.set(k, [...(byTask.get(k) ?? []), c]); }
  let parts: { done: number; total: number } | undefined;
  for (const cs of byTask.values()) { const tot = Math.max(cs.length, ...cs.map((c) => c.part ?? 1)); const done = cs.filter((c) => c.state === 'done').length; if (!parts || done / tot > parts.done / parts.total) parts = { done, total: tot }; }
  const sorted = [...ready].sort((a, b) => better(a, b, want));
  e.have = whole.length + (parts && parts.done === parts.total ? 1 : 0);
  e.inBatch = e.copies.some((c) => c.inBatch && c.state !== 'done');
  if (whole.some((c) => c.kind === 'task') || (parts && parts.done === parts.total && parted.some((c) => c.kind === 'task'))) { e.state = 'downloaded'; e.best = sorted.find((c) => c.kind === 'task') ?? sorted[0]; }
  else if (whole.length || (parts && parts.done === parts.total)) { e.state = 'ondisk'; e.best = sorted[0]; }
  else if (parts && parts.total > 1 && parts.done > 0) { e.state = 'partly'; e.parts = parts; e.best = sorted[0]; }
  else {
    const live = e.copies.filter((c) => c.state !== 'gone' && c.state !== 'done');
    const dl = live.filter((c) => c.state === 'downloading').sort((a, b) => b.done / Math.max(1, b.size) - a.done / Math.max(1, a.size))[0];
    const ps = live.find((c) => c.state === 'paused'); const q = live.find((c) => c.state === 'queued' || c.state === 'waiting');
    const cur = dl ?? ps ?? q;
    if (cur) { e.state = dl ? 'downloading' : ps ? 'paused' : 'queued'; e.best = cur; e.pct = cur.size > 0 ? Math.min(99, Math.floor((cur.done * 100) / cur.size)) : undefined; if (cur.speed) e.speed = cur.speed; e.inBatch = cur.inBatch; }
    else if (e.copies.some((c) => c.state === 'gone')) { e.state = 'gone'; e.best = e.copies.find((c) => c.state === 'gone'); }
  }
  if (parts && parts.total > 1 && e.state !== 'partly' && parts.done < parts.total && e.state !== 'downloaded' && e.state !== 'ondisk') e.parts = parts;
}
/** Episodes had or coming — never fetched again unless another version is asked for. */
export const HAVE: EpState[] = ['downloaded', 'ondisk', 'downloading', 'paused', 'queued', 'partly'];
export function haveSet(ix: ShowIndex): Set<number> { const s = new Set<number>(); for (const e of ix.eps.values()) if (HAVE.includes(e.state)) s.add(e.ep); return s; }
/** The aired episodes from–to that are not here nor coming. */
export function missingEps(ix: ShowIndex, from: number, to: number): number[] { const have = haveSet(ix); const out: number[] = []; for (let n = Math.max(1, from); n <= to; n++) if (!have.has(n)) out.push(n); return out; }
/** A batch's files to tick when some of its episodes are already here: the others' videos and their subtitles, and
 *  the files that are no episode and no extra (fonts); `skipped` the episodes left out because they are here. */
export function pickMissing(files: { index: number; path: string }[], have: Set<number>, show: ShowRef): { keep: number[]; skipped: number[] } {
  const fe = fileEpsOf(files, show); const skipped = new Set<number>(); const keepVid: { index: number; path: string }[] = [];
  for (const f of files) {
    if (!VIDEO.test(f.path)) continue; const e = fe[String(f.index)] ?? [];
    if (!e.length) continue;
    if (e.every((n) => have.has(n))) { for (const n of e) skipped.add(n); continue; }
    keepVid.push(f);
  }
  const stems = keepVid.map((f) => stemOf(f.path));
  const keep = files.filter((f) => keepVid.includes(f) || (SUB.test(f.path) && stems.some((s) => stemOf(f.path).startsWith(s))) || (!VIDEO.test(f.path) && !SUB.test(f.path) && !mapFile(f.path, show).extra && keepVid.length > 0)).map((f) => f.index);
  return { keep, skipped: [...skipped].sort((a, b) => a - b) };
}
