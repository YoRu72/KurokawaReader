// Capture — the section's live side, kept apart from its view so it outlives it: the library in memory (kept, or not,
// by «Do not keep history»), files added from anywhere (the section, the Files browser), each episode's facts and
// picture, and its runs — the engine's queue does one at a time; a file still downloading waits and starts by itself
// once whole (the download engine's own signal). What a run saved becomes a batch of the episode.
import { getSettings, updateSettings } from '../settings';
import { captureIO } from './io';
import { enqueue, estimateAll, sweepParts, type CaptureSource, type CaptureJob, type AllEstimate } from './job';
import { allPresets, cleanRecipe, sectionPrefs, DEFAULT_RECIPE, type Recipe, type SectionPrefs } from './recipe';
import { addEpisodes, addBatch, batchFromRun, batchFromClips, findEp, loadLib, patchEp, saveLib, savedMoments, seenMoments, type Library, type LibEpisode, type NewFile } from './library';
import { db } from '../db';
import { autoSaveOn } from './keep';
import type { Task } from '../engine/types';
import type { Pick } from './types';

let lib: Library = loadLib();
const subs = new Set<(l: Library) => void>();
export const getLib = (): Library => lib;
export function setLib(next: Library): void { lib = next; saveLib(lib, prefs().keep); for (const f of subs) f(lib); }
export function onLib(fn: (l: Library) => void): () => void { subs.add(fn); return () => subs.delete(fn); }
const patch = (id: string, p: Partial<LibEpisode>) => setLib(patchEp(lib, id, p));

/* ---- the section's choices and its recipe ---- */
export const prefs = (): SectionPrefs => sectionPrefs(getSettings().capture);
export function setPrefs(p: Partial<SectionPrefs>): void {
  const cap = getSettings().capture ?? { presets: [] };
  updateSettings({ capture: { ...cap, presets: cap.presets ?? [], section: { ...(cap.section ?? {}), ...p } } });
  if ('keep' in p) saveLib(lib, prefs().keep);
}
/** The recipe the section runs: its own last one, else its preset's, else the default. */
export function sectionRecipe(): Recipe {
  const p = prefs(); if (p.recipe) return p.recipe;
  const pre = allPresets(getSettings().capture).find((x) => x.id === (p.preset ?? 'b:stills'));
  return cleanRecipe(pre?.recipe ?? DEFAULT_RECIPE);
}

/* ---- the files: their facts and a picture ---- */
type Stat = { size?: number; mtime?: number; exists?: boolean };
export async function statOf(path: string): Promise<Stat | null> {
  const d = window.kurokawaTools as unknown as { filesStat?(o: { path: string }): Promise<Stat> } | undefined;
  const p = (await import('../native')).ktPlugin() as unknown as { filesStat?(o: { path: string }): Promise<Stat> } | null;
  try { return (await (d?.filesStat ?? p?.filesStat)?.({ path })) ?? null; } catch { return null; }
}
/** Whether each path is still there (an unknown answer counts as there: nothing is dropped on a guess). */
export async function stillThere(paths: string[]): Promise<Set<string>> {
  const out = new Set<string>(); const io = captureIO();
  if (io.kind === 'web') { for (const x of paths) out.add(x); return out; }
  for (const x of paths) { const s = await statOf(x); if (!s || s.exists !== false) out.add(x); }
  return out;
}
const thumbs = new Map<string, string>();
/** The picture of an episode not yet captured: a frame a tenth of the way in (kept in the app's own store). */
export async function thumbFor(id: string): Promise<string | null> {
  const had = thumbs.get(id); if (had) return had;
  let b = await db.getMeta<Uint8Array>(`capture:thumb2:${id}`).catch(() => undefined);
  if (!b) {
    const ep = findEp(lib, id); if (!ep || ep.state === 'download') return null; const io = captureIO();
    // (Tools 0.24.3: the frame a tenth of the way in may be black — a fade, a title card, a dark HDR scene. A few
    // moments are tried and the first that is not dark nor flat is kept; none: the file's own mark stays.)
    try {
      const pr = await io.probe(ep.src); let best: { b: Uint8Array; lv: number } | null = null;
      for (const t of thumbTimes(pr.duration)) {
        const r = await io.frame(ep.src, t, { width: 0, format: 'jpg', quality: 80, tile: 320 }, `capthumb-${id}`).catch(() => null); if (!r?.tile?.length) continue;
        const lv = await frameLevel(r.tile); if (lv === null) { best = { b: r.tile, lv: 255 }; break; }
        if (!best || lv > best.lv) best = { b: r.tile, lv }; if (lv >= THUMB_OK) break;
      }
      b = best && best.lv >= THUMB_MIN ? best.b : undefined;
    } catch { b = undefined; }
    if (b) await db.setMeta(`capture:thumb2:${id}`, b).catch(() => undefined);
  }
  if (!b) return null; const u = URL.createObjectURL(new Blob([b as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' })); thumbs.set(id, u); return u;
}
export function forgetThumb(id: string): void { const u = thumbs.get(id); if (u) URL.revokeObjectURL(u); thumbs.delete(id); void db.deleteMeta(`capture:thumb:${id}`).catch(() => undefined); void db.deleteMeta(`capture:thumb2:${id}`).catch(() => undefined); }
/** The moments tried for an episode's picture: a tenth of the way in (90 s at most), then a quarter, two fifths, half, three fifths, three quarters. */
export function thumbTimes(duration: number): number[] { const d = duration > 0 ? duration : 0; if (!d) return [0]; return [Math.min(d * 0.1, 90), d * 0.25, d * 0.4, d * 0.5, d * 0.6, d * 0.75].map((x) => Math.max(0, Math.min(d - 0.5, x))).filter((x, i, a) => a.indexOf(x) === i); }
const THUMB_OK = 28, THUMB_MIN = 6;
/** How much there is to see in a small JPEG: its mean brightness when it is not flat (else 0); null: cannot be read here. */
async function frameLevel(jpg: Uint8Array): Promise<number | null> {
  try {
    if (typeof createImageBitmap !== 'function') return null; const bm = await createImageBitmap(new Blob([jpg as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }));
    const c = document.createElement('canvas'); c.width = 32; c.height = 18; const g = c.getContext('2d', { willReadFrequently: true }); if (!g) return null; g.drawImage(bm, 0, 0, 32, 18); bm.close?.();
    const d = g.getImageData(0, 0, 32, 18).data; let sum = 0, sq = 0; const n = d.length / 4;
    for (let i = 0; i < d.length; i += 4) { const y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; sum += y; sq += y * y; }
    const mean = sum / n; const sd = Math.sqrt(Math.max(0, sq / n - mean * mean)); return sd < 3 ? Math.min(mean, 5) : mean;
  } catch { return null; }
}
/** An episode's resolution, runtime and subtitles read (once). */
export async function probeEp(id: string): Promise<void> {
  const ep = findEp(lib, id); if (!ep || ep.info || ep.state === 'download') return;
  try { const pr = await captureIO().probe(ep.src); const cur = findEp(lib, id); if (cur) setLib(patchEp(lib, id, { info: { width: pr.width, height: pr.height, duration: pr.duration, subs: pr.subs.length, subName: pr.subs[0]?.title || pr.subs[0]?.lang || pr.subs[0]?.codec } })); } catch { /* unreadable: left without */ }
}

/* ---- adding ---- */
/** Files added (from the section, its picker, a drop, the Files browser): listed, read, and — «Run by itself» on — run. */
export async function addFiles(files: NewFile[], o: { run?: boolean } = {}): Promise<{ added: string[]; known: string[] }> {
  const filled: NewFile[] = [];
  for (const f of files) { if (f.size || f.mtime || captureIO().kind === 'web' || f.task) { filled.push(f); continue; } const s = await statOf(f.src); filled.push({ ...f, size: s?.size ?? 0, mtime: s?.mtime ?? 0 }); }
  const r = addEpisodes(lib, filled); setLib(r.lib);
  for (const id of r.added) { const ep = findEp(lib, id); if (ep?.task) hookDownload(ep); void probeEp(id); }
  if (o.run ?? prefs().auto) for (const id of r.added) runEpisode(id);
  return r;
}
/** The video files of the downloads (finished and in progress), for «From downloads». */
export async function downloadVideos(): Promise<{ task: Task; file: number; path: string; name: string; whole: boolean }[]> {
  const { getEngine, isVideo } = await import('../engine'); const { localPathOf } = await import('../engine/localPath');
  const ts = await getEngine().list().catch(() => [] as Task[]); const out: { task: Task; file: number; path: string; name: string; whole: boolean }[] = [];
  for (const x of ts) for (const f of x.files) { if (!isVideo(f.path)) continue; const p = localPathOf(x, f.index); if (!p) continue; out.push({ task: x, file: f.index, path: p, name: f.path.split(/[\\/]/).pop() ?? f.path, whole: wholeFile(x, f.index) }); }
  return out;
}
const wholeFile = (x: Task | undefined, fi: number) => !!x && (x.state === 'done' || x.state === 'seeding' || x.files.some((f) => f.index === fi && f.size > 0 && f.done >= f.size));

/* ---- a download's file: waits until whole ---- */
// (Tools 0.25.1: how far it has come — the bytes and, when the server said, the size — for the episode's card.)
const dl = new Map<string, { done: number; total: number }>(); const dlSubs = new Set<() => void>();
export const dlProgress = (id: string): { done: number; total: number } | undefined => dl.get(id);
export function onDlProgress(fn: () => void): () => void { dlSubs.add(fn); return () => dlSubs.delete(fn); }
function noteDl(id: string, x: Task | undefined, fi: number): void {
  if (!x) return; const f = x.files.find((y) => y.index === fi) ?? x.files[0]; const done = f ? f.done : x.done; const total = f ? f.size : x.total;
  const was = dl.get(id); if (was && was.done === done && was.total === total) return; dl.set(id, { done: Math.max(0, done || 0), total: Math.max(0, total || 0) }); for (const g of dlSubs) g();
}
const hooks = new Map<string, () => void>();
const whenWhole = new Map<string, Set<() => void>>();
function hookDownload(ep: LibEpisode): void {
  if (!ep.task || hooks.has(ep.id)) return; const tk = ep.task;
  void import('../engine').then(async ({ getEngine }) => {
    const eng = getEngine(); const now = wholeFile((await eng.list().catch(() => [] as Task[])).find((y) => y.id === tk.id), tk.file);
    if (now) { done(ep.id); return; }
    const un = eng.onChange((ts) => { const x = ts.find((y) => y.id === tk.id); noteDl(ep.id, x, tk.file); if (wholeFile(x, tk.file)) { un(); hooks.delete(ep.id); dl.delete(ep.id); done(ep.id); } });
    hooks.set(ep.id, un);
  });
  const done = (id: string) => {
    const cur = findEp(lib, id); if (!cur) return;
    setLib(patchEp(lib, id, { task: undefined, state: cur.state === 'download' ? 'new' : cur.state }));
    void probeEp(id); const fs = whenWhole.get(id); whenWhole.delete(id); for (const f of fs ?? []) f();
    // (Its run was asked for before the app last closed: started now.)
    if (cur.want && !isBusy(id)) runEpisode(id);
  };
}
/** The episode as the engine takes it (a file still downloading: with the «complete» signal). */
export function sourceOf(ep: LibEpisode): CaptureSource {
  const s: CaptureSource = { src: ep.src, name: ep.name, size: ep.size, mtime: ep.mtime };
  if (ep.task) s.stream = { complete: () => !findEp(lib, ep.id)?.task, onComplete: (fn) => { const set = whenWhole.get(ep.id) ?? new Set(); set.add(fn); whenWhole.set(ep.id, set); hookDownload(ep); return () => set.delete(fn); } };
  return s;
}

/* ---- runs ---- */
const jobs = new Map<string, CaptureJob>();
export const jobOf = (id: string): CaptureJob | undefined => jobs.get(id);
export const isBusy = (id: string): boolean => { const j = jobs.get(id); return !!j && ['waiting', 'queued', 'running', 'paused'].includes(j.state); };
const listeners = new Set<(id: string, j: CaptureJob) => void>();
/** Every run's news (the section's queue line): which episode, and its job. */
export function onRuns(fn: (id: string, j: CaptureJob) => void): () => void { listeners.add(fn); return () => listeners.delete(fn); }
/** The episode run with the section's recipe (or the one given): queued behind the others; one still downloading waits. */
export function runEpisode(id: string, o: { recipe?: Recipe; estimate?: AllEstimate; picks?: Pick[]; /** A folder the user chose for this run (the editor's): saved there as asked. */ toDest?: boolean } = {}): CaptureJob | null {
  const ep = findEp(lib, id); if (!ep || isBusy(id)) return jobs.get(id) ?? null;
  const r = o.recipe ?? sectionRecipe();
  // (Tools 0.25.1: «Save captures automatically» off — the default — keeps a pick's results in the app until saved.
  // «All frames» is an export the user sizes and confirms: it goes to its folder as before.)
  const work = !o.toDest && r.mode === 'pick' && !autoSaveOn(prefs());
  // (Tools 0.24.3: a run again of an episode does not make again the GIFs and stills it already has — the moments
  // are chosen the same way each time, so a second run listed the same GIFs twice. Tools 0.24.4: the moments it has
  // or was offered are taken in their place by fresh ones — the count kept —, see job.ts.)
  const job = enqueue(sourceOf(ep), r, { estimate: o.estimate, picks: o.picks, skip: o.picks ? undefined : seenMoments(ep), work });
  trackJob(id, job); return job;
}
/** A run of an episode followed: its state on the card, what it saved added as a batch (a clip export's too). */
const tracked = new WeakSet<CaptureJob>();
export function trackJob(id: string, job: CaptureJob): void {
  const ep = findEp(lib, id); if (!ep) return; const r = job.recipe;
  // (Followed once; what it saved recorded once — its end heard again, or followed twice, adds nothing.)
  if (tracked.has(job)) return; tracked.add(job); let recorded = false;
  jobs.set(id, job); patch(id, { state: job.state === 'waiting' ? 'download' : 'queued', progress: 0, error: undefined, want: job.state === 'waiting' ? true : undefined });
  job.on((j) => {
    const st = j.state; const cur = findEp(lib, id); for (const f of listeners) f(id, j); if (!cur) return;
    if (st === 'running' || st === 'paused') { const state = j.phase === 'scan' || j.phase === 'pick' ? 'scanning' : 'saving'; const pr = j.overall ?? j.progress; if (cur.state !== state || Math.abs((cur.progress ?? 0) - pr) > 0.009) { lib = patchEp(lib, id, { state, progress: pr }); for (const f of subs) f(lib); } }
    else if (st === 'queued' && cur.state !== 'queued') patch(id, { state: 'queued', want: undefined });
    else if (st === 'done' && recorded) { if (cur.state !== 'saved' && cur.batches.length) patch(id, { state: 'saved', progress: 1 }); }
    else if (st === 'done' && j.result && j.kind === 'clip') { recorded = true; setLib(addBatch(lib, id, batchFromClips(j.result, undefined, j.result.spans ?? []))); }
    else if (st === 'done' && j.result) {
      recorded = true; const res = j.result; const picks = j.picks ?? [], gifs = j.gifs ?? [];
      // (The web build: the zip handed over, its pictures kept in memory to be shown.)
      if (res.zip) void import('./webkeep').then(async (m) => setLib(addBatch(lib, id, batchFromRun(await m.keepZip(j.id, res, ep.name, !j.work), r, picks, gifs, Date.now(), !!j.work))));
      else { const b = batchFromRun(res, r, picks, gifs, Date.now(), !!j.work); setLib(addBatch(lib, id, b)); if (!b.all && !b.items.length) void import('../ui/dom').then(async (D) => D.toast((await import('../i18n')).t('capNothingNew'))); }
    } else if (st === 'failed') patch(id, { state: 'failed', error: j.error });
    else if (st === 'cancelled') patch(id, { state: cur.batches.length ? 'saved' : cur.task ? 'download' : 'cancelled' });
  });
}
/** An episode shown as still working whose run is over (its end missed — the view re-drawn as it ended, a window in
 *  the background): put right from the run itself. True when something was changed. */
export function settleEnded(): boolean {
  let next = lib;
  for (const e of lib.episodes) {
    if (!['queued', 'scanning', 'saving'].includes(e.state) || isBusy(e.id)) continue; const j = jobs.get(e.id);
    if (j && j.state === 'waiting') continue;
    const state = j?.state === 'failed' ? 'failed' : e.batches.length ? 'saved' : e.task ? 'download' : j?.state === 'cancelled' ? 'cancelled' : 'new';
    next = patchEp(next, e.id, { state, progress: state === 'saved' ? 1 : undefined, error: j?.state === 'failed' ? j.error : e.error });
  }
  if (next === lib) return false; setLib(next); return true;
}
/** «All frames» first measured: how many pictures and how much room (the section asks before a large one). */
export async function estimateFor(id: string): Promise<AllEstimate | null> { const ep = findEp(lib, id); if (!ep) return null; return estimateAll(sourceOf(ep), sectionRecipe()).catch(() => null); }
/** At the start: downloads still waited for are watched again. */
export function startLive(): void {
  for (const e of lib.episodes) if (e.task) hookDownload(e);
  // (What a run killed with the app left behind — its «.kt-part» staging — cleared once, quietly.)
  void sweepParts().catch(() => undefined);
  // (Tools 0.25.1: someone new to Capture never had captures saved by themselves — the notice is not for them.)
  const p = prefs(); if (!p.saveNotice && !p.autoSave && !lib.episodes.length) setPrefs({ saveNotice: true });
}

/* ---- the editor asked for (the player's «Open in editor»): the episode it opens on ---- */
let editorAsk: string | null = null;
export function askEditor(id: string): void { editorAsk = id; }
export const peekEditor = (): string | null => editorAsk;
export function takeEditor(): string | null { const x = editorAsk; editorAsk = null; return x; }
/** A file opened in the editor from elsewhere (the player): listed without running, the editor asked for, the section shown. */
export async function openInEditor(src: string, name: string): Promise<void> {
  const r = await addFiles([{ src, name }], { run: false }); const id = r.added[0] ?? r.known[0]; if (!id) return;
  askEditor(id); const { navigate } = await import('../router');
  if (/^#\/capture\b/.test(location.hash)) { for (const f of editorWatch) f(); } else navigate('/capture');
}
const editorWatch = new Set<() => void>();
/** Told when the editor is asked for while the section is already shown. */
export function onEditorAsk(fn: () => void): () => void { editorWatch.add(fn); return () => editorWatch.delete(fn); }
