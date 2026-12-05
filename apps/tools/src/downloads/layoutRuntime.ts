// (AN3-E) The folder layout in use: which root (the PC's picked one; on the phone its own download folder when that is
// a real path), the folder of a show / a film / everything else for the next download, the root's presence checked
// first (an unplugged drive or a removed folder stops the download with a clear line — never another disk instead).
import { getSettings, updateSettings } from '../settings';
import type { Task } from '../engine/types';
import { animeDir, tvDir, movieDir, otherDir, sectionDir, joinPath, subsDirOf, type Layout, type Section, type Taken } from './layout';

const TKEY = 'kt.dl.showFolders';
const taken = (): Taken => { try { return JSON.parse(localStorage.getItem(TKEY) ?? '{}') as Taken; } catch { return {}; } };
const keepTaken = (t: Taken) => { try { localStorage.setItem(TKEY, JSON.stringify(t)); } catch { /* full */ } };
/** The layout as it applies here: the PC's picked root; on the phone, its own download folder (a real path only). */
export function layoutNow(): Layout | null {
  const s = getSettings(); const l = s.dlLayout ?? {};
  if (window.kurokawaTools) return l.root || l.anime || l.tv || l.movies || l.other ? l : null;
  const d = s.downloadDir; return d && !d.startsWith('content:') ? { ...l, root: d } : null;
}
export class RootGone extends Error { constructor(public dir: string) { super(dir); } }
let okAt = 0; let okFor = '';
/** The layout's root there now (listed within the last half minute)? */
export async function rootAvailable(dir: string, fresh = false): Promise<boolean> {
  if (!fresh && okFor === dir && Date.now() - okAt < 30000) return true;
  const L = await import('../anime/library');
  try { await L.list(dir); okFor = dir; okAt = Date.now(); return true; }
  catch { if (okFor === dir) okAt = 0; return false; }
}
async function checked(dir: string | undefined, l: Layout): Promise<string | undefined> {
  if (!dir) return undefined; const root = l.root ?? dir;
  // (The root's own parent must be there: the app folder and the sections are made by the engine as the download starts.)
  if (!(await rootAvailable(root))) { await gone(root); throw new RootGone(root); }
  return dir;
}
async function gone(root: string): Promise<void> {
  const { toast } = await import('../ui/dom'); const { t } = await import('../i18n'); const { navigate } = await import('../router');
  toast(t('dlRootGone', { dir: root }), 'error', 8000, { label: t('dlRootChoose'), run: () => navigate('/settings/downloads') });
}
/** The folder for a download of this meta (an anime episode, a series' episode, a film), or undefined (the engine's default). */
export async function dirForMeta(meta: Task['meta'] | undefined, o: { year?: number | string; movie?: boolean } = {}): Promise<string | undefined> {
  const l = layoutNow(); if (!l || !meta) return undefined; const tk = taken(); let d: string | undefined;
  if (meta.anilistId) {
    const AL = await import('../anilist'); const a = await AL.media(meta.anilistId).catch(() => null); if (!a) return undefined;
    const { titleOf } = await import('../views/anime');
    d = animeDir(l, { id: `al${a.id}`, title: titleOf(a) || a.title, year: a.seasonYear }, tk);
  } else if (meta.imdbId) {
    const title = meta.title ?? meta.imdbId;
    d = o.movie || meta.season === undefined ? movieDir(l, { id: meta.imdbId, title, year: o.year }, tk) : tvDir(l, { id: meta.imdbId, title, year: o.year }, meta.season, tk);
  } else return undefined;
  keepTaken(tk);
  return checked(d, l);
}
/** The Subtitles folder of the show a subtitle is for (beside the season's episodes for a series). */
export async function subsDirForMeta(meta: Task['meta'] | undefined): Promise<string | undefined> { const d = await dirForMeta(meta).catch(() => undefined); return d ? subsDirOf(d) : undefined; }
export const sectionPath = (s: Section): string | undefined => { const l = layoutNow(); return l ? sectionDir(l, s) : undefined; };
/** The root picked: new downloads go there (everything else into its Downloads section); the old root stays scanned. */
export function setRoot(root: string | null): void {
  const s = getSettings(); const l = { ...(s.dlLayout ?? {}) }; const was = l.root;
  if (root) { l.root = root; if (was && was !== root) l.past = [...new Set([...(l.past ?? []), was])]; } else { if (was) l.past = [...new Set([...(l.past ?? []), was])]; delete l.root; }
  const other = otherDir(l);
  updateSettings({ dlLayout: l, ...(other ? { downloadDir: other } : root === null ? { downloadDir: '' } : {}) });
}
export function setSection(sec: Section, dir: string | null): void {
  const s = getSettings(); const l = { ...(s.dlLayout ?? {}) }; if (dir) l[sec] = dir; else delete l[sec];
  updateSettings({ dlLayout: l, ...(sec === 'other' && otherDir(l) ? { downloadDir: otherDir(l)! } : {}) });
}
/** Every folder the layout has used (the anime library and the episode index read them all). */
export function layoutDirs(): string[] { const l = getSettings().dlLayout ?? {}; const out: string[] = []; for (const r of [l.root, ...(l.past ?? [])]) if (r) out.push(joinPath(r, 'KurokawaTools')); for (const k of ['anime', 'tv', 'movies'] as const) if (l[k]) out.push(l[k]!); return out; }
/** The episode's own file name (a download's, or a file on the disk), to name its subtitle after it. */
export async function episodeFileName(meta: Task['meta'] | undefined): Promise<string | undefined> {
  if (!meta?.episode) return undefined;
  if (meta.anilistId) {
    const AL = await import('../anilist'); const S = await import('../anime/epState'); const a = await AL.media(meta.anilistId).catch(() => null); if (!a) return undefined;
    const l = await S.localFor(a, meta.episode).catch(() => null); if (!l) return undefined;
    return 'task' in l ? l.task.files.find((f) => f.index === l.fileIdx)?.path.split('/').pop() : l.name;
  }
  if (meta.imdbId) {
    const { getEngine, isVideo } = await import('../engine'); const ts = await getEngine().list().catch(() => [] as Task[]);
    const x = ts.find((y) => y.meta?.imdbId === meta.imdbId && y.meta?.season === meta.season && y.meta?.episode === meta.episode && y.meta?.kind !== 'subtitle');
    const f = x ? [...x.files].filter((g) => isVideo(g.path)).sort((p, q) => q.size - p.size)[0] : undefined; return f?.path.split('/').pop();
  }
  return undefined;
}
/* ---------- the shell's file system, for moving existing downloads (the Files page's own jobs and commands) ---------- */
type Ev = { id: string; status: string; message?: string };
type Sh = { filesJob(o: { id: string; op: 'move'; paths: string[]; dest: string; conflict: string }): Promise<unknown>; filesStat(o: { path: string }): Promise<{ exists: boolean; size?: number }>; filesMkdir(o: { path: string }): Promise<{ ok: boolean }>; filesRename(o: { path: string; name: string }): Promise<{ ok: boolean }>; onFilesJob?(cb: (e: Ev) => void): () => void; addListener?(ev: string, cb: (e: Ev) => void): Promise<{ remove(): void }> | { remove(): void } };
export async function shellFs(): Promise<import('./layout').MoveFs | null> {
  const { ktPlugin } = await import('../native');
  const d = ((window.kurokawaTools as unknown as Sh | undefined)?.filesJob ? window.kurokawaTools : ktPlugin()) as unknown as Sh | null;
  if (!d?.filesJob || !d.filesStat || !d.filesMkdir || !d.filesRename) return null;
  const stat = async (p: string) => { try { const r = await d.filesStat({ path: p }); return r?.exists ? r : null; } catch { return null; } };
  const parent = (p: string) => p.slice(0, Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')));
  const base = (p: string) => p.slice(Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')) + 1);
  const listen = async (cb: (e: Ev) => void): Promise<() => void> => { if (d.onFilesJob) return d.onFilesJob(cb); const s = await d.addListener!('files', cb); return () => s.remove(); };
  return {
    exists: async (p) => !!(await stat(p)),
    size: async (p) => (await stat(p))?.size ?? -1,
    mkdirp: async (dir) => { const sep = dir.includes('\\') && !dir.includes('/') ? '\\' : '/'; const parts = dir.split(/[\\/]/); let cur = ''; for (let i = 0; i < parts.length; i++) { cur = i ? `${cur}${sep}${parts[i]}` : parts[i]; if (!cur || /^[A-Za-z]:$/.test(cur)) continue; if (!(await stat(cur))) await d.filesMkdir({ path: cur }); } },
    move: async (from, to) => {
      const id = `lay${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`; let off: () => void = () => undefined;
      const end = new Promise<void>((res, rej) => { void listen((e) => { if (e.id !== id) return; if (e.status === 'done') res(); else if (e.status === 'failed' || e.status === 'cancelled') rej(new Error(e.message ?? e.status)); }).then((o) => { off = o; }); });
      try { await d.filesJob({ id, op: 'move', paths: [from], dest: parent(to), conflict: 'skip' }); await end; } finally { off(); }
      if (base(from) !== base(to)) await d.filesRename({ path: `${parent(to)}${to[parent(to).length]}${base(from)}`, name: base(to) });
    },
  };
}
/** Moved files remembered (task id + file → new path): the app's own downloads found where they now are. */
const RKEY = 'kt.dl.relocated';
export const relocated = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(RKEY) ?? '{}') as Record<string, string>; } catch { return {}; } };
export function noteRelocated(items: { taskId: string; fileIdx: number; to: string }[], back = false): void {
  const m = relocated(); for (const x of items) { const k = `${x.taskId}:${x.fileIdx}`; if (back) delete m[k]; else m[k] = x.to; } try { localStorage.setItem(RKEY, JSON.stringify(m)); } catch { /* full */ }
  void import('../engine/localPath').then((x) => x.relocatedChanged());
}
/** (AN3) A show's batch placed by the engine itself where it can: each file's path under the show's folder (the
 *  torrent's wrapper dropped, extras under Extras/). None when the files were not read yet, or the batch mixes shows
 *  (kept together then — said in the plan of the tidy). */
export async function placePathsFor(source: import('../engine/types').TaskSource, a: import('../anilist').Anime): Promise<Record<string, string> | undefined> {
  if (!layoutNow() || tidyOff()) return undefined;
  const { knownFiles } = await import('../views/pickFiles'); const fs = knownFiles(source); if (!fs || fs.length < 2) return undefined;
  const AL = await import('../anilist'); const S = await import('../anime/epState'); const E = await import('../anime/epIndex'); const { extraKind } = await import('../anime/anitomy'); const { placeBatch } = await import('./layout');
  const ref = S.showRefOf(a, AL.titlesOf(a)); const fe = E.fileEpsOf(fs, ref);
  const files = fs.map((f) => { const m = E.mapFile(f.path, ref); return { index: f.index, path: f.path, eps: fe[String(f.index)], extra: !!extraKind(f.path), otherShow: E.isVideoName(f.path) && !!m.wrong }; });
  const pl = placeBatch(files, false); if (pl.mixed || !pl.wrapper) return undefined;
  return Object.fromEntries(Object.entries(pl.to).filter(([, r]) => !!r).map(([i, r]) => [i, r]));
}
/** «Tidy finished downloads into the folder layout» (on unless turned off). */
export const tidyOff = (): boolean => getSettings().dlTidy === false;
/** One download's move into the layout: where its files go (a show's batch placed: wrapper dropped, extras under Extras/; generic downloads into Downloads). */
export async function planTaskOf(x: Task): Promise<import('./layout').PlanTask> {
  const lay = layoutNow(); const { localPathOf } = await import('../engine/localPath'); const { sectionDir: sd, placeBatch } = await import('./layout');
  const m = x.meta; let dest: string | undefined; let place: import('./layout').PlanTask['place'];
  try { dest = m?.kind === 'subtitle' ? await subsDirForMeta(m) : m?.anilistId || m?.imdbId ? await dirForMeta(m) : lay ? sd(lay, 'other') : undefined; } catch { dest = undefined; }
  if (x.files.length > 1 && m?.anilistId) {
    const AL = await import('../anilist'); const S = await import('../anime/epState'); const E = await import('../anime/epIndex'); const { extraKind } = await import('../anime/anitomy');
    const a = await AL.media(m.anilistId).catch(() => null);
    if (a) { const ref = S.showRefOf(a, AL.titlesOf(a)); const fe = E.taskFileEps(x, ref, S.derivedFileEps(ref)); place = placeBatch(x.files.map((f) => ({ index: f.index, path: f.path, eps: fe[String(f.index)], extra: !!extraKind(f.path), otherShow: E.isVideoName(f.path) && !!E.mapFile(f.path, ref).wrong })), false); }
  } else if (x.files.length > 1) place = { wrapper: null, mixed: false, to: Object.fromEntries(x.files.map((f) => [f.index, f.path])) };
  return { id: x.id, state: x.state, files: x.files, from: (i) => localPathOf(x, i), dest, place };
}
