// (AN3-E) Where downloads go when the user picks a download folder: one app folder under it and a section per kind —
//   <root>/KurokawaTools/Anime/<Show>/<episode files>            (+ Subtitles/ once the app saves subtitles for it)
//   <root>/KurokawaTools/TV/<Show>/Season NN/<episode files>     (+ Subtitles/ beside them)
//   <root>/KurokawaTools/Movies/<Title (year)>/<file>            (+ Subtitles/)
//   <root>/KurokawaTools/Downloads/<everything else>
// each section's folder overridable. Pure: names made safe for Windows, paths kept under its length limit, two shows
// that would share a folder told apart, a batch's own wrapper folder stripped (extras under Extras/), and the plan to
// move existing downloads into the layout — run against a file system handed in (the shell's, or a fake in the tests).

export interface Layout { root?: string; anime?: string; tv?: string; movies?: string; other?: string; /** Roots used before (still scanned). */ past?: string[] }
export type Section = 'anime' | 'tv' | 'movies' | 'other';
export const APP_FOLDER = 'KurokawaTools';
export const SECTION_FOLDER: Record<Section, string> = { anime: 'Anime', tv: 'TV', movies: 'Movies', other: 'Downloads' };
/** Windows' whole-path limit (MAX_PATH less the terminating character). */
export const PATH_MAX = 259;
const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$/i;

const sepOf = (root: string): string => (root.includes('\\') && !root.includes('/') ? '\\' : '/');
export const joinPath = (base: string, ...parts: string[]): string => { const s = sepOf(base); return [base.replace(/[\\/]+$/, ''), ...parts.filter(Boolean)].join(s); };

/** A name made safe as one folder or file name on Windows (and everywhere): no <>:"/\|?*, no control characters, no
 *  trailing dots or spaces, no reserved device name, spaces collapsed, at most `max` characters (extension kept). */
export function safeName(s: string, max = 80): string {
  let x = (s ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/[<>:"/\\|?*]/g, ' ').replace(/\s+/g, ' ').trim();
  x = x.replace(/[. ]+$/, '').replace(/^[. ]+/, '');
  const ext = /(\.[A-Za-z0-9]{1,5})$/.exec(x)?.[1] ?? '';
  if ([...x].length > max) { const cps = [...x.slice(0, x.length - ext.length)]; x = cps.slice(0, Math.max(1, max - ext.length)).join('').replace(/[. ]+$/, '') + ext; }
  const stem = x.replace(/\.[^.]*$/, '');
  if (RESERVED.test(stem) || RESERVED.test(x)) x = `${x}_`;
  return x || '_';
}
/** The section's folder: the override when set, else <root>/KurokawaTools/<Section>. */
export function sectionDir(l: Layout, s: Section): string | undefined {
  const o = l[s]; if (o) return o.replace(/[\\/]+$/, '');
  return l.root ? joinPath(l.root, APP_FOLDER, SECTION_FOLDER[s]) : undefined;
}
export interface ShowKey { id: string; title: string; year?: number | string }
/** Folders taken by shows (folder name, lower case → the show's id), kept by the caller. */
export type Taken = Record<string, string>;
/** A show's folder name: its title made safe; «(year)», then the id, added only when another show already has the name. */
export function showFolder(k: ShowKey, taken: Taken, max = 80): string {
  const base = safeName(k.title, max);
  const tries = [base, ...(k.year ? [safeName(`${k.title} (${k.year})`, max)] : []), safeName(`${k.title} [${k.id}]`, max)];
  for (const n of tries) { const owner = taken[n.toLowerCase()]; if (!owner || owner === k.id) { taken[n.toLowerCase()] = k.id; return n; } }
  return tries[tries.length - 1];
}
/** A full path kept under the limit: the show folder, then the file's stem shortened (its extension kept). */
export function fitPath(dir: string, name: string, limit = PATH_MAX): string {
  const s = sepOf(dir); let full = `${dir}${s}${name}`; if (full.length <= limit) return full;
  const ext = /(\.[A-Za-z0-9]{1,5})$/.exec(name)?.[1] ?? ''; const room = limit - dir.length - 1 - ext.length;
  if (room >= 8) { full = `${dir}${s}${[...name.slice(0, name.length - ext.length)].slice(0, room).join('').replace(/[. ]+$/, '')}${ext}`; return full; }
  // (The folder itself too long: its last part shortened, then the name.)
  const cut = dir.lastIndexOf(s); const head = dir.slice(0, cut); const last = dir.slice(cut + 1); const keep = Math.max(8, limit - head.length - 2 - Math.min(name.length, 40));
  return fitPath(`${head}${s}${safeName(last, Math.max(8, keep))}`, name.length > 40 ? safeName(name, 40) : name, limit);
}
export function animeDir(l: Layout, k: ShowKey, taken: Taken): string | undefined { const d = sectionDir(l, 'anime'); return d ? joinPath(d, showFolder(k, taken)) : undefined; }
export function tvDir(l: Layout, k: ShowKey, season: number | undefined, taken: Taken): string | undefined { const d = sectionDir(l, 'tv'); return d ? joinPath(d, showFolder(k, taken), season !== undefined ? `Season ${String(season).padStart(2, '0')}` : '') : undefined; }
export function movieDir(l: Layout, k: ShowKey, taken: Taken): string | undefined { const d = sectionDir(l, 'movies'); return d ? joinPath(d, showFolder({ ...k, title: k.year ? `${k.title} (${k.year})` : k.title, year: undefined }, taken)) : undefined; }
export const otherDir = (l: Layout): string | undefined => sectionDir(l, 'other');
export const subsDirOf = (showDir: string): string => joinPath(showDir, 'Subtitles');
/** A subtitle's name after its episode's file, so players pick it up: «<episode file stem>.<lang>.<ext>». */
export function subName(episodeFile: string, lang: string, ext: string): string {
  const stem = (episodeFile.split(/[\\/]/).pop() ?? episodeFile).replace(/\.[^.]+$/, '');
  return safeName(`${stem}.${(lang || 'und').toLowerCase()}.${ext.replace(/^\./, '').toLowerCase()}`, 200);
}
/** Subtitles of a video in its show's Subtitles folder: those named after it (any language). */
export function subsFor(videoPath: string, inSubsFolder: string[]): string[] {
  const stem = (videoPath.split(/[\\/]/).pop() ?? '').replace(/\.[^.]+$/, '').toLowerCase();
  return inSubsFolder.filter((p) => { const n = (p.split(/[\\/]/).pop() ?? '').toLowerCase(); return n.startsWith(`${stem}.`) && /\.(srt|ass|ssa|vtt|sup)$/.test(n); });
}

/* ---------- a batch placed: its episodes straight in the show's folder ---------- */
export interface PlaceFile { index: number; path: string; eps?: number[]; extra?: boolean; otherShow?: boolean }
export interface Placement { wrapper: string | null; to: Record<number, string>; mixed: boolean }
const VIDEO = /\.(mkv|mp4|m4v|webm|avi|mov|ts|m2ts|wmv|flv)$/i; const SUB = /\.(ass|ssa|srt|vtt|sup|idx|sub)$/i;
/** Where each file of a batch goes, relative to the show's folder: the torrent's own top folder dropped when it only
 *  wraps the episodes; episodes and their subtitles straight in; extras under Extras/; other files (fonts) keep their
 *  folders. Files of another show/season (only when the episode index is sure) are marked; when unsure, nothing moves
 *  apart — the batch stays together (`mixed` says so). */
export function placeBatch(files: PlaceFile[], sure = true): Placement {
  const tops = new Set(files.map((f) => (f.path.includes('/') ? f.path.slice(0, f.path.indexOf('/')) : '')));
  const wrapper = tops.size === 1 && [...tops][0] ? [...tops][0] : null;
  const rel = (p: string) => (wrapper ? p.slice(wrapper.length + 1) : p);
  const mixed = files.some((f) => f.otherShow);
  const to: Record<number, string> = {};
  for (const f of files) {
    const r = rel(f.path); const name = r.split('/').pop() ?? r;
    if (mixed && !sure) { to[f.index] = r; continue; }
    if (f.otherShow) { to[f.index] = ''; continue; }   // (its own show's folder: the caller places it)
    if (f.extra) to[f.index] = `Extras/${name}`;
    else if (VIDEO.test(name) && f.eps?.length) to[f.index] = name;
    else if (SUB.test(name) && !/(^|\/)(extras?|specials?|nc[\w]*)\//i.test(r)) to[f.index] = name;
    else to[f.index] = r;
  }
  return { wrapper, to, mixed };
}

/* ---------- moving existing downloads into the layout ---------- */
export interface MoveItem { taskId: string; fileIdx: number; from: string; to: string; size: number }
export interface MovePlan { items: MoveItem[]; skipped: { taskId: string; why: 'seeding' | 'active' | 'same' | 'unknown' }[]; bytes: number }
export interface PlanTask { id: string; state: string; files: { index: number; path: string; size: number; done: number; priority: number }[]; from: (index: number) => string | undefined; dest: string | undefined; place?: Placement }
/** The dry run: each finished file of each download, from where it is to where the layout puts it. Downloads still
 *  running or seeding are left (the engines cannot move a live download's folder); nothing is moved onto itself. */
export function planMove(ts: PlanTask[]): MovePlan {
  const items: MoveItem[] = []; const skipped: MovePlan['skipped'] = [];
  for (const t of ts) {
    if (!t.dest) { skipped.push({ taskId: t.id, why: 'unknown' }); continue; }
    if (t.state === 'seeding') { skipped.push({ taskId: t.id, why: 'seeding' }); continue; }
    if (t.state !== 'done') { skipped.push({ taskId: t.id, why: 'active' }); continue; }
    let n = 0;
    for (const f of t.files) {
      if (f.priority === 0 && f.done < f.size) continue; const from = t.from(f.index); if (!from) continue;
      const rel = t.place ? t.place.to[f.index] : (f.path.split('/').pop() ?? f.path); if (rel === '' || rel === undefined) continue;
      const to = fitPath(joinPath(t.dest, ...rel.split('/').slice(0, -1)), rel.split('/').pop()!);
      if (to === from) continue; items.push({ taskId: t.id, fileIdx: f.index, from, to, size: f.size }); n++;
    }
    if (!n) skipped.push({ taskId: t.id, why: 'same' });
  }
  return { items, skipped, bytes: items.reduce((s, x) => s + x.size, 0) };
}
/** The file system the move runs on (the shell's file jobs, or a fake). */
export interface MoveFs { exists(p: string): Promise<boolean>; size(p: string): Promise<number>; mkdirp(dir: string): Promise<void>; move(from: string, to: string): Promise<void> }
export interface MoveResult { moved: MoveItem[]; failed: { item: MoveItem; why: 'exists' | 'missing' | 'size' | 'error' }[] }
/** The move: one file at a time, never over an existing file, the size checked after each, progress told; `done`
 *  (moves finished before an interruption) skipped, so it can be run again to resume. */
export async function runMove(items: MoveItem[], fs: MoveFs, on: (doneBytes: number, total: number, i: number) => void = () => undefined, done = new Set<string>()): Promise<MoveResult> {
  const total = items.reduce((s, x) => s + x.size, 0); let got = 0; const out: MoveResult = { moved: [], failed: [] };
  for (let i = 0; i < items.length; i++) {
    const it = items[i]; const key = `${it.from}→${it.to}`;
    if (done.has(key)) { got += it.size; out.moved.push(it); on(got, total, i + 1); continue; }
    try {
      if (!(await fs.exists(it.from))) { out.failed.push({ item: it, why: 'missing' }); continue; }
      if (await fs.exists(it.to)) { out.failed.push({ item: it, why: 'exists' }); continue; }
      await fs.mkdirp(it.to.slice(0, Math.max(it.to.lastIndexOf('/'), it.to.lastIndexOf('\\'))));
      await fs.move(it.from, it.to);
      const sz = await fs.size(it.to); if (sz !== it.size) { out.failed.push({ item: it, why: 'size' }); continue; }
      done.add(key); out.moved.push(it); got += it.size; on(got, total, i + 1);
    } catch { out.failed.push({ item: it, why: 'error' }); }
  }
  return out;
}
/** Undo: what was moved, moved back. */
export const undoItems = (r: MoveResult): MoveItem[] => r.moved.map((x) => ({ ...x, from: x.to, to: x.from })).reverse();
