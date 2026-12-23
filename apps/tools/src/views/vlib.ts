// The video library's rules, apart from its screens (views/videosPhone.ts) so tests/vlib.cjs can run them on made-up
// lists: folders keyed by their real path, the two sorts and their directions, pins, hidden folders, the NEW label,
// marks, the tree, search, the subtitle files beside a video, the Shorts pick, the library prefs and the walk of the
// folders Android's media index leaves out (.nomedia, dot-folders, roots added by hand).
export type Vid = { id: number; path: string; name: string; folder: string; /** (LIB-01) The folder's full path (newer plugins). */ dir?: string; duration: number; size: number; width: number; height: number; mtime: number; /** Degrees the picture is turned (Android's media index). */ rot?: number; /** Found by the app's own walk, not Android's index. */ walked?: boolean };
export type Mem = { pos: number; duration: number; watched?: boolean; at: number; /** The file's size in bytes, and the path a copy of this record was given to (player/contentKey.ts). */ size?: number; given?: string };
export type VSort = 'date' | 'name' | 'size' | 'length';
export type FSort = VSort | 'count';
export type FieldsV = { thumb: boolean; length: boolean; ext: boolean; size: boolean; res: boolean; fps: boolean; subs: boolean; progress: boolean; date: boolean };
export type FieldsF = { count: boolean; length: boolean; size: boolean; date: boolean; path: boolean };
export type LibPrefs = {
  layout: 'list' | 'grid'; colsPortrait: number; colsLandscape: number;
  fieldsV: FieldsV; fieldsF: FieldsF;
  folderSort: FSort; folderAsc: boolean; videoSort: VSort; videoAsc: boolean;
  view: 'albums' | 'tree' | 'all'; flatten: boolean; treePath: boolean;
  fullNames: boolean; newLabel: boolean; newDays: number; autoScroll: boolean; highlight: boolean; playButton: 'fab' | 'header' | 'off';
  pinsIsolate: boolean; excluded: string[]; roots: string[]; nomedia: boolean; hidden: boolean;
  covers: boolean; thumbPos: number; history: boolean; historyExternal: boolean; historyMax: number; dropDeleted: boolean;
  shortsMaxMin: number; shortsHorizontal: boolean; shortsFolders: string[]; shortsAuto: boolean; /** The clips play in the feed itself. */ shortsFeed: boolean;
};
export const LIB_DEFAULTS: LibPrefs = {
  layout: 'list', colsPortrait: 2, colsLandscape: 4,
  fieldsV: { thumb: true, length: true, ext: false, size: true, res: true, fps: false, subs: true, progress: true, date: false },
  fieldsF: { count: true, length: false, size: true, date: false, path: false },
  folderSort: 'date', folderAsc: false, videoSort: 'date', videoAsc: false,
  view: 'albums', flatten: true, treePath: false,
  fullNames: false, newLabel: true, newDays: 7, autoScroll: true, highlight: true, playButton: 'fab',
  pinsIsolate: false, excluded: [], roots: [], nomedia: false, hidden: false,
  covers: true, thumbPos: -1, history: true, historyExternal: true, historyMax: 1000, dropDeleted: false,
  shortsMaxMin: 2, shortsHorizontal: true, shortsFolders: [], shortsAuto: true, shortsFeed: true,
};
type Store = { getItem(k: string): string | null; setItem(k: string, v: string): void };
const KEY = 'kt.videos.lib';
const store = (): Store | null => { try { return localStorage; } catch { return null; } };
export function libPrefs(s: Store | null = store()): LibPrefs {
  let p: Partial<LibPrefs> = {}; try { p = JSON.parse(s?.getItem(KEY) ?? '{}') as Partial<LibPrefs>; } catch { /* defaults */ }
  // (The one sort the list had before: kept for both kinds.)
  const old = s?.getItem('kt.videos.sort') as VSort | null;
  const base = old && !p.videoSort ? { ...LIB_DEFAULTS, videoSort: old, folderSort: old, videoAsc: old === 'name', folderAsc: old === 'name' } : LIB_DEFAULTS;
  return { ...base, ...p, fieldsV: { ...LIB_DEFAULTS.fieldsV, ...(p.fieldsV ?? {}) }, fieldsF: { ...LIB_DEFAULTS.fieldsF, ...(p.fieldsF ?? {}) } };
}
export function setLibPrefs(o: Partial<LibPrefs>, s: Store | null = store()): LibPrefs { const p = { ...libPrefs(s), ...o }; try { s?.setItem(KEY, JSON.stringify(p)); } catch { /* full */ } return p; }

/* ---------- paths ---------- */
export const dirOf = (p: string): string => { const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')); return i < 0 ? '' : i === 0 ? '/' : p.slice(0, i); };
export const baseOf = (p: string): string => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? p;
export const stemOf = (n: string): string => { const i = n.lastIndexOf('.'); return i > 0 ? n.slice(0, i) : n; };
export const extOf = (n: string): string => { const i = n.lastIndexOf('.'); return i > 0 ? n.slice(i + 1).toLowerCase() : ''; };
/** (LIB-01) The folder a video is in, by its full path — two «Movies» folders stay two. */
export const dirKey = (v: Vid): string => v.dir || dirOf(v.path) || v.folder || '—';
/** A computer's path (C:\\…, \\\\server\\…) read with «/» for comparing; a phone's left as it is (a «\\» is a name's there). */
const isWin = (p: string): boolean => /^[A-Za-z]:|^\\\\/.test(p);
export const slashed = (p: string): string => (isWin(p) ? p.replace(/\\/g, '/') : p);
/** Back to the separator `like` uses. */
const sepLike = (p: string, like: string): string => (isWin(like) && like.includes('\\') ? p.replace(/\//g, '\\') : p);
/** `p` is `root` or inside it (either separator on a computer). */
export const under = (p: string, root: string): boolean => { const a = slashed(p), r = slashed(root); return a === r || a.startsWith(r.endsWith('/') ? r : r + '/'); };

/* ---------- folders and sorting ---------- */
export type Folder = { key: string; name: string; vids: Vid[]; count: number; size: number; length: number; newest: number };
export function groupFolders(all: Vid[]): Folder[] {
  const by = new Map<string, Vid[]>(); for (const v of all) { const k = dirKey(v); (by.get(k) ?? by.set(k, []).get(k)!).push(v); }
  return [...by.entries()].map(([key, vids]) => ({ key, name: vids[0].folder || baseOf(key) || key, vids, count: vids.length, size: vids.reduce((s, v) => s + v.size, 0), length: vids.reduce((s, v) => s + (v.duration || 0), 0), newest: Math.max(...vids.map((v) => v.mtime)) }));
}
const coll = (): Intl.Collator => (cmp ??= new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })); let cmp: Intl.Collator | null = null;
/** The videos in their own sort, ascending or descending (the arrow beside the sort). */
export function sortVids(vs: Vid[], key: VSort, asc: boolean): Vid[] {
  const f = (a: Vid, b: Vid): number => key === 'name' ? coll().compare(a.name, b.name) : key === 'size' ? a.size - b.size : key === 'length' ? a.duration - b.duration : a.mtime - b.mtime;
  return [...vs].sort((a, b) => (asc ? f(a, b) : -f(a, b)) || coll().compare(a.name, b.name));
}
/** (LIB-16) The folders in theirs — also by how many videos and how long they are in all. */
export function sortFolders(fs: Folder[], key: FSort, asc: boolean): Folder[] {
  const f = (a: Folder, b: Folder): number => key === 'name' ? coll().compare(a.name, b.name) : key === 'size' ? a.size - b.size : key === 'length' ? a.length - b.length : key === 'count' ? a.count - b.count : a.newest - b.newest;
  return [...fs].sort((a, b) => (asc ? f(a, b) : -f(a, b)) || coll().compare(a.name, b.name));
}

/* ---------- choosing several (LIB-18) ---------- */
/** The run from `from` to `to`, both with it, in the order the list shows; `to` alone where `from` is not in that list. */
export function runOf(shown: readonly string[], from: string, to: string): string[] {
  const i = shown.indexOf(from), j = shown.indexOf(to); return i < 0 || j < 0 ? [to] : shown.slice(Math.min(i, j), Math.max(i, j) + 1);
}
/** What is chosen, and the item the next run starts from. */
export interface Picks { sel: Set<string>; anchor: string }
/** One item touched while choosing. «one» (a tap, Ctrl+click): it alone, on or off. «run» (a hold): everything from the
 *  last one touched, added. «only» (Shift+click): that run instead of what was chosen, its start kept, so that the next
 *  Shift+click makes it longer or shorter — as in Files; «more» (Ctrl+Shift+click): the same, added. */
export type PickBy = 'one' | 'run' | 'only' | 'more';
export function pick(s: Picks, shown: readonly string[], p: string, by: PickBy): void {
  if (!s.sel.size) s.anchor = '';
  if (by === 'one') { if (!s.sel.delete(p)) s.sel.add(p); s.anchor = p; return; }
  const run = runOf(shown, s.anchor, p); if (by === 'only') s.sel.clear();
  for (const x of run) s.sel.add(x);
  if (by === 'run' || !shown.includes(s.anchor)) s.anchor = p;
}
/** What a mouse's click asks for while its keys are held; null: a plain click. */
export const clickPick = (e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }): PickBy | null => { const mod = e.ctrlKey || e.metaKey; return e.shiftKey ? (mod ? 'more' : 'only') : mod ? 'one' : null; };

/* ---------- pins (LIB-27): kept at the top whatever the sort; one set, or one per view ---------- */
const PINS = 'kt.videos.pins';
export function pins(view: string, isolate: boolean, s: Store | null = store()): string[] { try { const all = JSON.parse(s?.getItem(PINS) ?? '{}') as Record<string, string[]>; return all[isolate ? view : '*'] ?? []; } catch { return []; } }
export function togglePin(path: string, view: string, isolate: boolean, s: Store | null = store()): boolean {
  let all: Record<string, string[]> = {}; try { all = JSON.parse(s?.getItem(PINS) ?? '{}') as Record<string, string[]>; } catch { /* none */ }
  const k = isolate ? view : '*'; const l = all[k] ?? []; const on = !l.includes(path); all[k] = on ? [path, ...l] : l.filter((x) => x !== path);
  try { s?.setItem(PINS, JSON.stringify(all)); } catch { /* full */ } return on;
}
export function pinnedFirst<T>(list: T[], keyOf: (x: T) => string, pinned: string[]): T[] {
  if (!pinned.length) return list; const set = new Set(pinned);
  return [...list.filter((x) => set.has(keyOf(x))), ...list.filter((x) => !set.has(keyOf(x)))];
}

/* ---------- hidden folders (LIB-28): out of the library only, their subfolders with them ---------- */
export const excludedBy = (path: string, excluded: string[]): boolean => excluded.some((e) => under(path, e));
export const visible = (all: Vid[], excluded: string[]): Vid[] => (excluded.length ? all.filter((v) => !excludedBy(dirKey(v), excluded)) : all);

/* ---------- marks and labels (LIB-24/25/26) ---------- */
export type Mark = 'new' | 'none';
const MARKS = 'kt.videos.marks';
export function marks(s: Store | null = store()): Record<string, Mark> { try { return JSON.parse(s?.getItem(MARKS) ?? '{}') as Record<string, Mark>; } catch { return {}; } }
export function setMark(path: string, m: Mark | null, s: Store | null = store()): void { const a = marks(s); if (m) a[path] = m; else delete a[path]; try { s?.setItem(MARKS, JSON.stringify(a)); } catch { /* full */ } }
/** NEW: added within the last `days` and never played — or marked New; «None» takes the label away. */
export function isNew(v: Vid, mem: Mem | undefined, mk: Mark | undefined, days: number, now = Date.now()): boolean {
  if (mk === 'new') return !mem || (!mem.pos && !mem.watched);
  if (mk === 'none' || mem) return false;
  return days > 0 && v.mtime > 0 && now - v.mtime < days * 86_400_000;
}
/** Which of these was played last (the highlight, the place the list scrolls to, «Play» continuing). */
export function lastPlayed(vs: Vid[], mem: Record<string, Mem>): Vid | null { let best: Vid | null = null; let at = 0; for (const v of vs) { const m = mem[v.path]; if (m && m.at > at) { at = m.at; best = v; } } return best; }
/** (LIB-23) What «Play» starts: the one played last when it was not finished, else the one after it, else the first. */
export function playTarget(vs: Vid[], mem: Record<string, Mem>): number {
  if (!vs.length) return -1; const l = lastPlayed(vs, mem); if (!l) return 0; const i = vs.indexOf(l);
  return mem[l.path]?.watched && i + 1 < vs.length ? i + 1 : i;
}
/** (LIB-26) Mark as: New (no memory, the label on), Last played (its time now), Finished (watched), None (no memory, no label). */
export function markAs(mem: Record<string, Mem>, v: { path: string; duration: number; size?: number }, how: 'new' | 'last' | 'finished' | 'none', s: Store | null = store(), now = Date.now()): Record<string, Mem> {
  const out = { ...mem };
  if (how === 'new' || how === 'none') { delete out[v.path]; setMark(v.path, how === 'new' ? 'new' : 'none', s); }
  else { setMark(v.path, null, s); const prev = out[v.path] ?? { pos: 0, duration: v.duration / 1000, at: now, ...(v.size ? { size: v.size } : {}) }; out[v.path] = how === 'finished' ? { ...prev, watched: true, at: now } : { ...prev, at: now }; }
  return out;
}

/* ---------- memory following renames and deletions (LIB-20) ---------- */
/** Where each path is after these moves, all at once (two names swapped stay two): the item itself, or the folder above
 *  it that moved; a path none of them touches is given back as it is. */
export function movedBy(pairs: [string, string][]): (p: string) => string {
  const at = new Map(pairs.map(([from, to]) => [slashed(from), to]));
  return (p) => { const s = slashed(p); for (let i = s.length; i > 0; i = s.lastIndexOf('/', i - 1)) { const to = at.get(s.slice(0, i)); if (to !== undefined) return to + p.slice(i); } return p; };
}
/** The memory under its new paths; a record that moved wins over one of the file it replaced. */
export function memRe(mem: Record<string, Mem>, re: (p: string) => string): Record<string, Mem> {
  const out: Record<string, Mem> = {}; const went = new Set<string>();
  for (const [k, m] of Object.entries(mem)) { const to = re(k); if (to !== k) went.add(to); else if (went.has(k)) continue; out[to] = m; }
  return out;
}
export const memMoved = (mem: Record<string, Mem>, from: string, to: string): Record<string, Mem> => memRe(mem, movedBy([[from, to]]));
/** (LIB-19) The files a move carried, each with the path it arrived as: those the job says it placed; an engine that
 *  does not say, those it did not leave behind (`remaining`), under their plain names. A skipped, failed or cancelled
 *  file is in neither. */
export function jobMoved(paths: string[], e: { placed?: Record<string, string>; remaining?: string[] }, dest: string): [string, string][] {
  if (e.placed) return paths.filter((p) => e.placed![p]).map((p) => [p, e.placed![p]]);
  const left = new Set(e.remaining ?? []); const sep = dest.includes('\\') && !dest.includes('/') ? '\\' : '/';
  return paths.filter((p) => !left.has(p)).map((p) => [p, `${dest.replace(/[\\/]+$/, '')}${sep}${baseOf(p)}`]);
}
export function memDropped(mem: Record<string, Mem>, gone: string[]): Record<string, Mem> { const out = { ...mem }; for (const k of Object.keys(out)) if (gone.some((g) => under(k, g))) delete out[k]; return out; }

/* ---------- the tree (LIB-30) ---------- */
export type Node = { path: string; name: string; count: number; size: number; length: number; newest: number; sample: Vid };
/** Where the tree starts: the deepest folder every video is under. */
export function treeRoot(all: Vid[]): string {
  const ds = [...new Set(all.map(dirKey))]; if (!ds.length) return '/';
  let pre = slashed(ds[0]).split('/'); for (const d of ds) { const p = slashed(d).split('/'); let i = 0; while (i < pre.length && i < p.length && pre[i] === p[i]) i++; pre = pre.slice(0, i); }
  return sepLike(pre.join('/'), ds[0]) || '/';
}
/** A folder of the tree: its subfolders that hold videos (somewhere under them) and its own videos. `flatten`: a
 *  folder with no videos of its own and one subfolder is passed through to it («Show/Season 1» as one step). */
export function treeAt(all: Vid[], at: string, flatten: boolean): { dirs: Node[]; vids: Vid[] } {
  const base = at === '/' ? '' : at; const nb = slashed(base); const vids: Vid[] = []; const kids = new Map<string, Vid[]>();
  // (A computer's back-slashed paths compared with «/»; above two of its drives the top is '/', «C:» and «D:» its folders.)
  for (const v of all) {
    const d = slashed(dirKey(v)); if (d === slashed(at)) { vids.push(v); continue; }
    const drive = nb === '' && !d.startsWith('/'); if (!drive && !d.startsWith(nb + '/')) continue; const c = sepLike((drive ? '' : nb + '/') + (drive ? d : d.slice(nb.length + 1)).split('/')[0], dirKey(v)); (kids.get(c) ?? kids.set(c, []).get(c)!).push(v); }
  const dirs: Node[] = [...kids.entries()].map(([p, vs]) => {
    let path = p;
    if (flatten) for (;;) { const sub = treeAt(vs, path, false); if (sub.vids.length || sub.dirs.length !== 1) break; path = sub.dirs[0].path; }
    return { path, name: base === '' && !path.startsWith('/') ? path : path.slice(base.length + 1), count: vs.length, size: vs.reduce((s, v) => s + v.size, 0), length: vs.reduce((s, v) => s + (v.duration || 0), 0), newest: Math.max(...vs.map((v) => v.mtime)), sample: vs.reduce((a, b) => (b.mtime > a.mtime ? b : a)) };
  });
  return { dirs, vids };
}

/* ---------- search (LIB-17): folders by name too; in a folder, that folder only unless asked for all ---------- */
export function search(all: Vid[], q: string, fold: (s: string) => string, inDir?: string): { folders: Folder[]; vids: Vid[] } {
  const k = fold(q); if (!k) return { folders: [], vids: [] };
  const pool = inDir !== undefined ? all.filter((v) => under(dirKey(v), inDir)) : all;
  return { folders: inDir !== undefined ? [] : groupFolders(pool).filter((f) => fold(f.name).includes(k)), vids: pool.filter((v) => fold(v.name).includes(k)) };
}

/* ---------- subtitles beside a video (LIB-15): the same name, any case, any of these formats ---------- */
export const SUB_EXT = /\.(srt|ass|ssa|vtt|sub|idx|sup|smi|ttml|lrc)$/i;
/** Each name (lower case, without extension) and its subtitle formats — «Ep 1.en.srt» counts for «Ep 1.en» and «Ep 1». */
export function subsIndex(names: string[]): Map<string, string[]> {
  const by = new Map<string, Set<string>>();
  for (const n of names) {
    if (!SUB_EXT.test(n)) continue; const ext = extOf(n).toUpperCase(); let stem = stemOf(n).trim().toLowerCase(); if (!stem) continue;
    for (let i = 0; i < 2 && stem; i++) { (by.get(stem) ?? by.set(stem, new Set()).get(stem)!).add(ext); const d = stem.lastIndexOf('.'); if (d <= 0) break; stem = stem.slice(0, d); }
  }
  return new Map([...by.entries()].map(([k, s]) => [k, [...s].sort()]));
}
export const subsFor = (videoName: string, idx: Map<string, string[]>): string[] => idx.get(stemOf(videoName).trim().toLowerCase()) ?? [];
/** A sidecar picture for a video: its own name first, then a folder's cover (REX's order). */
export function coverFor(videoName: string, names: string[]): string | null {
  const low = new Map(names.map((n) => [n.toLowerCase(), n])); const s = stemOf(videoName).toLowerCase();
  for (const st of [s, 'poster', 'cover', 'folder', 'fanart', 'album', 'art', 'front']) for (const e of ['jpg', 'jpeg', 'png', 'webp']) { const hit = low.get(`${st}.${e}`); if (hit) return hit; }
  return null;
}

/* ---------- Shorts (LIB-35): upright videos, and short level ones when asked ---------- */
export function shortsOf(all: Vid[], o: { maxMin: number; horizontal: boolean; folders: string[]; blocked: string[] }): Vid[] {
  const blocked = new Set(o.blocked);
  return all.filter((v) => {
    if (blocked.has(v.path)) return false; if (o.folders.length && !o.folders.some((f) => under(dirKey(v), f))) return false;
    const turned = (v.rot ?? 0) % 180 !== 0; const w = turned ? v.height : v.width, h = turned ? v.width : v.height;
    if (h > w && h > 0) return true;
    return o.horizontal && w > 0 && v.duration > 0 && v.duration <= o.maxMin * 60_000;
  });
}
/** A fair shuffle, with its own seed (the feed's order kept until «Reshuffle»). */
export function shuffled<T>(l: T[], seed: number): T[] { const a = [...l]; let x = seed >>> 0 || 1; for (let i = a.length - 1; i > 0; i--) { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; const j = x % (i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }

/* ---------- the walk (LIB-29): folders the media index leaves out ---------- */
export const VIDEO_RE = /\.(mp4|mkv|webm|avi|mov|m4v|ts|m2ts|mts|wmv|flv|3gp|mpg|mpeg|ogv)$/i;
export type WalkEntry = { name: string; path: string; dir: boolean; size: number; mtime: number };
/** Each root walked, breadth first, within the limits: a dot-folder only with `hidden`, a folder holding .nomedia only
 *  with `nomedia`; Android's own data folders never. Videos already known (by path) are not repeated. */
export async function walk(roots: string[], list: (dir: string) => Promise<WalkEntry[] | null>, o: { hidden: boolean; nomedia: boolean; known?: Set<string>; maxDirs?: number; maxFiles?: number; onlyOdd?: boolean; cancelled?: () => boolean }): Promise<Vid[]> {
  const out: Vid[] = []; const seen = new Set<string>(); const q: { dir: string; odd: boolean }[] = roots.map((r) => ({ dir: r, odd: false })); let dirs = 0;
  while (q.length && dirs < (o.maxDirs ?? 4000) && out.length < (o.maxFiles ?? 20000)) {
    if (o.cancelled?.()) break;
    const { dir, odd } = q.shift()!; if (seen.has(dir)) continue; seen.add(dir); dirs++;
    const es = await list(dir).catch(() => null); if (!es) continue;
    const nm = es.some((e) => !e.dir && e.name === '.nomedia'); if (nm && !o.nomedia) continue;
    const oddHere = odd || nm;
    for (const e of es) {
      if (e.dir) { if (e.name.startsWith('.') && !o.hidden) continue; if (/^(Android)$/.test(e.name) && /\/(emulated\/\d+|[0-9A-F]{4}-[0-9A-F]{4})$/i.test(dir)) continue; q.push({ dir: e.path, odd: oddHere || e.name.startsWith('.') }); continue; }
      if (!VIDEO_RE.test(e.name) || o.known?.has(e.path)) continue; if (e.name.startsWith('.') && !o.hidden) continue;
      if (o.onlyOdd && !oddHere) continue;
      out.push({ id: 0, path: e.path, name: e.name, folder: baseOf(dir), dir, duration: 0, size: e.size, width: 0, height: 0, mtime: e.mtime, walked: true });
    }
  }
  return out;
}
export const total = (vs: Vid[]): { count: number; size: number; length: number } => ({ count: vs.length, size: vs.reduce((s, v) => s + v.size, 0), length: vs.reduce((s, v) => s + (v.duration || 0), 0) });

/* ---------- a file's streams (LIB-32, LIB-15): ffprobe's JSON, or the phone's own reader (KtLibProbe), as one shape ---------- */
export type Stream = { type: 'video' | 'audio' | 'subtitle' | 'other'; codec: string; lang?: string; title?: string; width?: number; height?: number; fps?: number; bitrate?: number; channels?: number; rate?: number; isDefault?: boolean };
export type Probe = { container: string; duration: number; bitrate: number; streams: Stream[] };
const SUB_NAMES: Record<string, string> = { subrip: 'SRT', srt: 'SRT', ass: 'ASS', ssa: 'SSA', hdmv_pgs_subtitle: 'PGS', pgssub: 'PGS', dvd_subtitle: 'VOBSUB', dvdsub: 'VOBSUB', mov_text: 'TX3G', webvtt: 'VTT', dvb_subtitle: 'DVB', eia_608: 'CC', ttml: 'TTML' };
/** A subtitle codec's short name for a chip (PGS, ASS, SRT…). */
export const subName = (codec: string): string => SUB_NAMES[codec.toLowerCase()] ?? codec.toUpperCase().replace(/^S_TEXT\//, '').slice(0, 8);
export function fromFfprobe(j: unknown): Probe {
  const o = (j ?? {}) as { streams?: { codec_type?: string; codec_name?: string; width?: number; height?: number; avg_frame_rate?: string; r_frame_rate?: string; bit_rate?: string; channels?: number; sample_rate?: string; tags?: Record<string, string>; disposition?: { default?: number; attached_pic?: number } }[]; format?: { format_name?: string; duration?: string; bit_rate?: string } };
  const rate = (r?: string) => { const [a, b] = (r ?? '').split('/').map(Number); return a && b ? Math.round((a / b) * 1000) / 1000 : 0; };
  return {
    container: (o.format?.format_name ?? '').split(',')[0], duration: Number(o.format?.duration) || 0, bitrate: Number(o.format?.bit_rate) || 0,
    streams: (o.streams ?? []).filter((s) => !s.disposition?.attached_pic).map((s) => {
      const type = s.codec_type === 'video' || s.codec_type === 'audio' || s.codec_type === 'subtitle' ? s.codec_type : 'other';
      return { type, codec: s.codec_name ?? '', lang: s.tags?.language, title: s.tags?.title, width: s.width, height: s.height, fps: type === 'video' ? rate(s.avg_frame_rate) || rate(s.r_frame_rate) : undefined, bitrate: Number(s.bit_rate) || undefined, channels: s.channels, rate: Number(s.sample_rate) || undefined, isDefault: !!s.disposition?.default } as Stream;
    }),
  };
}
/** The facts the list shows (kept small per file): the subtitle codecs inside and the frame rate. */
export const probeFacts = (p: Probe): { subs: string[]; fps: number } => ({ subs: [...new Set(p.streams.filter((s) => s.type === 'subtitle').map((s) => subName(s.codec)))], fps: p.streams.find((s) => s.type === 'video')?.fps ?? 0 });
/** «1080p@23.976». */
export const fpsLabel = (fps: number): string => (fps > 0 ? `@${Math.round(fps * 1000) / 1000}` : '');
/** The sheet's text (copied or shared): one line a fact, a block a stream. */
export function probeText(name: string, path: string, size: number, p: Probe, L: { general: string; video: string; audio: string; subtitle: string; other: string }, fmt: { bytes: (n: number) => string; time: (s: number) => string }): string {
  const kbps = (b?: number) => (b ? `${Math.round(b / 1000)} kb/s` : '');
  const out = [`${L.general}`, `  ${name}`, `  ${path}`, ...[p.container && `  ${p.container}`, `  ${fmt.bytes(size)}`, p.duration ? `  ${fmt.time(p.duration)}` : '', p.bitrate ? `  ${kbps(p.bitrate)}` : ''].filter(Boolean)];
  const n: Record<string, number> = {};
  for (const s of p.streams) {
    n[s.type] = (n[s.type] ?? 0) + 1;
    out.push('', `${L[s.type]} #${n[s.type]}${s.isDefault ? ' *' : ''}`, ...[s.codec && `  ${s.type === 'subtitle' ? subName(s.codec) : s.codec}`, s.width ? `  ${s.width}×${s.height}${s.fps ? ` ${fpsLabel(s.fps).slice(1)} fps` : ''}` : '', s.channels ? `  ${s.channels} ch` : '', s.rate ? `  ${s.rate} Hz` : '', kbps(s.bitrate) && `  ${kbps(s.bitrate)}`, s.lang && `  ${s.lang}`, s.title && `  ${s.title}`].filter((x): x is string => !!x));
  }
  return out.join('\n');
}
