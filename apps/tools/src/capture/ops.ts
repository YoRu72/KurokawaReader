// Capture — what the section does to a saved picture: show it, make it again from another frame of its scene, a
// frame earlier or later, re-roll the batch (pinned ones kept), add a pick at a moment, delete, open, show its folder,
// share it, copy a selection elsewhere. Each picture made again goes to a staging name first and takes the old one's
// place only once written, so a failure leaves the old picture as it was.
import { captureIO, scanMedia } from './io';
import { prepare, renderStill, renderGif, renderGrid, pickOptions, gifOptions, type PreparedPicks } from './job';
import { nudge, swapInScene, pickAt, pickScene, sceneAt, freshStills, freshGifs, nextSeed } from './pick';
import { oneName, parseEpisode } from './naming';
import { getLib, setLib, sourceOf, sectionRecipe } from './live';
import { findEp, replaceItem, removeItems, addItem, seenMoments, noteOffered, type LibItem, type LibBatch, type LibEpisode } from './library';
import type { Pick, GifMoment } from './types';
import type { Recipe } from './recipe';
import { logSaveFailures } from './savelog';
import { hear } from '../nativeHear';

const baseOf = (p: string) => p.split(/[\\/]/).pop() ?? p;
const dirOf = (p: string) => p.slice(0, Math.max(0, p.length - baseOf(p).length - 1));
const extOf = (p: string) => (/\.([a-z0-9]+)$/i.exec(p)?.[1] ?? 'png').toLowerCase();
export const isWeb = (p: string): boolean => p.startsWith('web:');

/** A picture's address for an <img> (a saved file through the shell or the phone's server; the web build's from memory). */
export async function itemUrl(path: string): Promise<string | null> {
  if (isWeb(path)) return (await import('./webkeep')).webUrl(path);
  try { return await (await import('../player/files')).localFileUrl(path); } catch { return null; }
}

/* ---- the scan of an episode (from the cache: at once once scanned) ---- */
const preps = new Map<string, Promise<PreparedPicks>>();
export function prepFor(epId: string, onProgress?: (p: number) => void): Promise<PreparedPicks> {
  const had = preps.get(epId); if (had) return had;
  const ep = findEp(getLib(), epId); if (!ep) return Promise.reject(new Error('gone'));
  const r = sectionRecipe(); const p = prepare(sourceOf(ep), { ...r, stills: false, grid: false, gifs: false }, 1, { id: `capmap${Date.now().toString(36)}`, onProgress });
  preps.set(epId, p); p.catch(() => preps.delete(epId)); return p;
}
/** A scan let go (the cache cleared: every one). */
export const forgetPrep = (epId?: string): void => { if (epId) preps.delete(epId); else preps.clear(); };

function where(path: string): { ep: LibEpisode; batch: LibBatch; item: LibItem } | null {
  for (const ep of getLib().episodes) for (const batch of ep.batches) { const item = batch.items.find((x) => x.path === path); if (item) return { ep, batch, item }; }
  return null;
}
const toPick = (it: LibItem, scan: PreparedPicks['scan']): Pick => ({ t: it.t ?? 0, scene: it.scene ?? sceneAt(scan, it.t ?? 0), bucket: it.bucket ?? -1, reason: 'random' });

/** One still of a batch made at `t` (its number in the batch kept), the old file let go once the new one is there. */
async function remake(epId: string, batch: LibBatch, old: LibItem | null, p: Pick, index: number, count: number): Promise<LibItem> {
  const ep = findEp(getLib(), epId)!; const r: Recipe = batch.recipe ?? sectionRecipe(); const io = captureIO();
  const ext = old ? extOf(old.path) : r.format; const fmt = (ext === 'jpeg' ? 'jpg' : ext) as Recipe['format']; const rr = { ...r, format: ['png', 'jpg', 'webp'].includes(fmt) ? fmt : r.format };
  const e = parseEpisode(ep.name); const ctx = { name: ep.name, custom: r.naming.custom, show: e.show, ep: e.ep, date: new Date().toISOString().slice(0, 10) };
  const id = `capre${Date.now().toString(36)}`;
  if (io.kind === 'web' || (old && isWeb(old.path))) {
    const W = await import('./webkeep'); const names = batch.items.filter((x) => x !== old).map((x) => baseOf(x.path));
    const name = oneName(r.naming, index, count, p.t, rr.format, ctx, names); const got = await renderStill(sourceOf(ep), rr, p.t, '', id, {}, io);
    if (!got.bytes) throw new Error('frame'); const path = `${batch.dir}/${name}`; W.putWeb(path, got.bytes); if (old) W.dropWeb(old.path);
    return { kind: 'still', path, name, t: p.t, scene: p.scene, bucket: p.bucket, pinned: old?.pinned, at: Date.now(), ...workOf(old, batch) };
  }
  const dir = old ? dirOf(old.path) : batch.dir; const there = (await io.names(dir)).filter((n) => !old || n !== baseOf(old.path));
  const name = oneName(r.naming, index, count, p.t, rr.format, ctx, there); const staged = io.join(dir, name.replace(/(\.[^.]+)$/, '.kt-part$1'));
  try { await renderStill(sourceOf(ep), rr, p.t, staged, id, {}, io); } catch (err) { await io.remove(staged).catch(() => undefined); throw err; }
  if (old) await io.remove(old.path).catch(() => undefined);
  const path = await io.rename(staged, name);
  return { kind: 'still', path, name, t: p.t, scene: p.scene, bucket: p.bucket, pinned: old?.pinned, at: Date.now(), ...workOf(old, batch) };
}
const stillsOf = (b: LibBatch) => b.items.filter((x) => x.kind === 'still');
/** A picture made again: where the one it replaces lived (Tools 0.25.1: one only in the app stays so — a new picture,
 *  not saved yet, whatever the old one was; pinning is kept apart and never counts as saved). */
const workOf = (old: LibItem | null, batch: LibBatch): { work?: boolean } => ((old ? old.work : batch.work) ? { work: true } : {});

/** «Another from this scene»: the same scene, another good frame. */
export async function swapItem(path: string, seed = nextSeed()): Promise<boolean> {
  const w = where(path); if (!w || w.item.kind !== 'still') return false; const { scan } = await prepFor(w.ep.id);
  // (Tools 0.24.4: never onto a moment another still of the episode has — the same picture twice.)
  const others = w.ep.batches.flatMap((b) => b.items).filter((x) => x.kind === 'still' && x !== w.item && x.t !== undefined).map((x) => x.t!);
  let np: Pick | null = null; for (let k = 0; k < 8 && (!np || others.some((t) => Math.abs(t - np!.t) < 0.5)); k++) np = swapInScene(scan, toPick(w.item, scan), (seed + k * 7919) >>> 0);
  if (!np || others.some((t) => Math.abs(t - np!.t) < 0.5)) return false;
  const st = stillsOf(w.batch); const next = await remake(w.ep.id, w.batch, w.item, np, st.indexOf(w.item), st.length); setLib(replaceItem(getLib(), path, next)); return true;
}
/** A frame (or a second) earlier or later. */
export async function nudgeItem(path: string, by: number, unit: 'frame' | 'second' = 'frame'): Promise<boolean> {
  const w = where(path); if (!w || w.item.kind !== 'still') return false; const { scan } = await prepFor(w.ep.id);
  const np = nudge(scan, toPick(w.item, scan), by, unit); const st = stillsOf(w.batch);
  const next = await remake(w.ep.id, w.batch, w.item, np, st.indexOf(w.item), st.length); setLib(replaceItem(getLib(), path, next)); return true;
}
/** What «Pick again» did: how many pictures it made anew, and whether some slot had no fresh moment left (the best
 *  shown again — the caller says so). */
export interface PickAgainReport { made: number; stale: boolean }
/** «Pick again» (Tools 0.24.4): every still and GIF of the batch not pinned (or only the ones given) replaced by a
 *  FRESH moment — never one offered or saved for the episode before, at least `freshGap` from each, an unseen scene
 *  first, its own stretch first —; the moments let go and the new ones remembered with the episode (kept across a
 *  restart). A grid of the batch is drawn again from its stills. Pinned ones are never touched; the count stays. */
export async function pickAgain(epId: string, batchId: string, onStep?: (done: number, total: number) => void, only?: string[]): Promise<PickAgainReport> {
  const ep = findEp(getLib(), epId); const batch = ep?.batches.find((b) => b.id === batchId); if (!ep || !batch) return { made: 0, stale: false };
  const prep = await prepFor(epId); const { scan } = prep; const r = batch.recipe ?? sectionRecipe(); const st = stillsOf(batch); const gs = batch.items.filter((x) => x.kind === 'gif');
  const want = (x: LibItem) => !x.pinned && (!only || only.includes(x.path));
  const seed = nextSeed(); const seen = seenMoments(ep);
  const todo = st.map((x, i) => (want(x) ? i : -1)).filter((i) => i >= 0);
  const fs = todo.length ? freshStills(scan, st.map((x) => toPick(x, scan)), todo, pickOptions(r, seed), seen.stills, seed) : { picks: [], stale: [] };
  const gtodo = gs.map((x, i) => (want(x) && x.t !== undefined && x.end !== undefined ? i : -1)).filter((i) => i >= 0);
  const gm: GifMoment[] = gs.map((x) => ({ start: x.t ?? 0, end: x.end ?? x.t ?? 0, scene: x.scene ?? sceneAt(scan, ((x.t ?? 0) + (x.end ?? 0)) / 2), bucket: x.bucket ?? -1, reason: 'motion', loop: 0 }));
  const fg = gtodo.length ? freshGifs(scan, gm, gtodo, gifOptions(r, seed, prep.cues), seen.gifs, seed) : { gifs: [], stale: [] };
  const total = todo.length + gtodo.length; let n = 0; let made = 0; const stamp = Date.now();
  const gone: number[] = []; const goneG: { start: number; end: number }[] = []; const newS: number[] = []; const newG: { start: number; end: number }[] = [];
  for (const i of todo) {
    const cur = findEp(getLib(), epId)?.batches.find((b) => b.id === batchId); const old = cur ? stillsOf(cur)[i] : null; if (!cur || !old) break; const p = fs.picks[i];
    if (!p || Math.abs((old.t ?? 0) - p.t) < 1e-3) { onStep?.(++n, total); continue; }
    const next = await remake(epId, cur, old, p, i, st.length); setLib(replaceItem(getLib(), old.path, next)); gone.push(old.t ?? 0); newS.push(p.t); made++; onStep?.(++n, total);
  }
  for (const i of gtodo) {
    const cur = findEp(getLib(), epId)?.batches.find((b) => b.id === batchId); const old = cur?.items.filter((x) => x.kind === 'gif')[i]; if (!cur || !old) break; const g = fg.gifs[i];
    if (!g || (Math.abs((old.t ?? 0) - g.start) < 1e-3 && Math.abs((old.end ?? 0) - g.end) < 1e-3)) { onStep?.(++n, total); continue; }
    const next = await remakeGif(epId, cur, old, g, i, gs.length); setLib(replaceItem(getLib(), old.path, next)); goneG.push({ start: old.t ?? 0, end: old.end ?? 0 }); newG.push(g); made++; onStep?.(++n, total);
  }
  // (Every moment fresh used up: that kind starts over from what is shown now, so the next press finds fresh ones again.)
  const staleS = fs.stale.length > 0, staleG = fg.stale.length > 0;
  setLib(noteOffered(getLib(), epId, { stills: staleS ? newS : [...gone, ...newS], gifs: staleG ? newG : [...goneG, ...newG], reset: { stills: staleS, gifs: staleG } }));
  if (newS.length) await redrawGrid(epId, batchId, scan).catch(() => undefined);
  const now = findEp(getLib(), epId)?.batches.find((b) => b.id === batchId)?.items ?? []; void scanMedia(now.filter((x) => x.at >= stamp && !x.work).map((x) => x.path));
  return { made, stale: staleS || staleG };
}
/** One GIF of a batch made at another moment (its number kept), the old file let go once the new one is there. */
async function remakeGif(epId: string, batch: LibBatch, old: LibItem, g: GifMoment, index: number, count: number): Promise<LibItem> {
  const ep = findEp(getLib(), epId)!; const r: Recipe = batch.recipe ?? sectionRecipe(); const io = captureIO();
  const e = parseEpisode(ep.name); const ctx = { name: ep.name, custom: r.naming.custom, show: e.show, ep: e.ep, date: new Date().toISOString().slice(0, 10) };
  const dir = dirOf(old.path); const there = (await io.names(dir)).filter((x) => x !== baseOf(old.path));
  const name = oneName(r.naming, index, count, g.start, 'gif', ctx, there); const staged = io.join(dir, name.replace(/(\.[^.]+)$/, '.kt-part$1'));
  try { await renderGif(sourceOf(ep), r, g, staged, `capre${Date.now().toString(36)}`, io); } catch (err) { await io.remove(staged).catch(() => undefined); throw err; }
  await io.remove(old.path).catch(() => undefined); const path = await io.rename(staged, name);
  return { kind: 'gif', path, name, t: g.start, end: g.end, scene: g.scene, bucket: g.bucket, pinned: old.pinned, at: Date.now(), ...workOf(old, batch) };
}
/** The batch's grid (not pinned) drawn again from its stills as they are now, in the old grid's place. */
async function redrawGrid(epId: string, batchId: string, scan: PreparedPicks['scan']): Promise<void> {
  const ep = findEp(getLib(), epId); const b = ep?.batches.find((x) => x.id === batchId); const old = b?.items.find((x) => x.kind === 'grid' && !x.pinned); if (!ep || !b || !old || isWeb(old.path)) return;
  const r: Recipe = b.recipe ?? sectionRecipe(); const io = captureIO(); const times = stillsOf(b).map((x) => x.t ?? 0).sort((x, y) => x - y);
  const bytes = await renderGrid(sourceOf(ep), r, times, scan, `capgr${Date.now().toString(36)}`, io); if (!bytes) return;
  const staged = io.join(dirOf(old.path), baseOf(old.path).replace(/(\.[^.]+)$/, '.kt-part$1')); await io.write(staged, bytes);
  await io.remove(old.path).catch(() => undefined); const path = await io.rename(staged, baseOf(old.path));
  setLib(replaceItem(getLib(), old.path, { ...old, path, at: Date.now(), saved: old.work ? undefined : old.saved }));
}
/** A still added to the episode's newest batch at a moment (or a scene's best frame) — the scene map's. */
export async function addPick(epId: string, o: { t?: number; scene?: number }): Promise<(LibItem & { had?: boolean }) | null> {
  const ep = findEp(getLib(), epId); const batch = ep?.batches.find((b) => !b.all); if (!ep || !batch) return null;
  const { scan } = await prepFor(epId); const p = o.scene !== undefined ? pickScene(scan, o.scene) : pickAt(scan, o.t ?? 0); if (!p) return null;
  // (Tools 0.24.4: «Pick this scene» on a scene the episode has a still of at that very moment — the automatic pick takes
  // the same sharpest frame — gives that still back, not a second copy of it.)
  const same = ep.batches.flatMap((b) => b.items).find((x) => x.kind === 'still' && x.t !== undefined && Math.abs(x.t - p.t) <= 0.02); if (same) return { ...same, had: true };
  const st = stillsOf(batch); const it = await remake(epId, batch, null, p, st.length, st.length + 1); setLib(addItem(getLib(), batch.id, it)); return it;
}
/** Pictures deleted (files and list entries). */
export async function deleteItems(paths: string[]): Promise<void> {
  const io = captureIO(); const W = paths.some(isWeb) ? await import('./webkeep') : null;
  for (const p of paths) { if (isWeb(p)) W?.dropWeb(p); else await io.remove(p).catch(() => undefined); }
  setLib(removeItems(getLib(), paths));
}
export async function openItem(path: string): Promise<void> { if (!isWeb(path)) await captureIO().open(path).catch(() => undefined); }
export async function showFolder(path: string): Promise<void> { if (!isWeb(path)) await captureIO().open(dirOf(path) || path).catch(() => undefined); }
export async function shareItems(paths: string[]): Promise<void> { const { shareFiles } = await import('../ui/shareMany'); await shareFiles(paths.filter((p) => !isWeb(p))); }
/** What «Save to…» did: how many files are now in the folder, which were not and why, and where. */
export interface SaveReport { kind: 'saved' | 'none' | 'zip'; saved: number; failed: SaveFail[]; where: string;
  /** Tools 0.25.1: the place's key (keep.ts destKey), the paths really saved there, and how many were there already. */
  key?: string; savedPaths?: string[]; skipped?: number; /** A computer's folder written to (its «Open folder»). */ dir?: string }
/** One file not saved: the short reason the page says, and the technical one the save log keeps. */
export interface SaveFail { name: string; why: string; step?: string; tech?: string }
/** A folder «Save to…» wrote to last (a phone: the system picker's folder, its grant kept; a computer: a path). */
export interface SaveDest { uri?: string; dir?: string; name: string }
/** The phone's gallery (Pictures/Kurokawa through the system's media store): no picker, no permission. */
export const GALLERY_ALBUM = 'Kurokawa';
const LAST_DEST = 'kt.capture.saveTo';
export function lastSaveDest(): SaveDest | null { try { const x = JSON.parse(localStorage.getItem(LAST_DEST) ?? 'null') as SaveDest | null; return x && (x.uri || x.dir) ? x : null; } catch { return null; } }
const keepDest = (d: SaveDest) => { try { localStorage.setItem(LAST_DEST, JSON.stringify(d)); } catch { /* private */ } };
const treeName = (uri: string): string => { try { const id = decodeURIComponent(uri.split('/tree/').pop() ?? ''); return id.split(':').pop()?.split('/').filter(Boolean).pop() || id || uri; } catch { return uri; } };
type TreeAnswer = { saved?: string[]; failed?: SaveFail[]; name?: string };
type TreePlug = { pickDir(o?: { start?: string }): Promise<{ dir: string; uri?: string; treeWritable?: boolean; name?: string; grantWhy?: string }>; treeSave?(o: { id: string; uri: string; paths: string[] }): Promise<TreeAnswer>; mediaSave?(o: { id: string; paths: string[]; album: string }): Promise<TreeAnswer>; treeOk?(o: { uri: string }): Promise<{ ok: boolean; name?: string }>; addListener?(ev: string, fn: (d: { id?: string; status?: string; files?: number; ofFiles?: number }) => void): Promise<{ remove(): void }> };
type JobEnd = { id?: string; status?: string; files?: number; ofFiles?: number; failed?: string[]; message?: string };
type JobHost = { filesJob?(o: { id: string; op: 'copy'; paths: string[]; dest: string; conflict: string }): Promise<unknown>; onFilesJob?(cb: (ev: JobEnd) => void): () => void; addListener?(ev: string, fn: (d: JobEnd) => void): Promise<{ remove(): void }> };
/** Whether the folder chosen last can still be written to (a phone: its grant is still held). */
export async function lastDestOk(d: SaveDest | null = lastSaveDest()): Promise<boolean> {
  if (!d) return false; const io = captureIO();
  if (d.uri) { if (io.kind !== 'android') return false; const pl = (await import('../native')).ktPlugin() as unknown as TreePlug | null; try { return !!(await pl?.treeOk?.({ uri: d.uri }))?.ok; } catch { return false; } }
  return io.kind === 'pc' && !!d.dir;
}
/** A selection saved into a folder (the one given — the last one — or chosen now). A phone writes through the system's
 *  document provider into the folder its picker gave (the grant kept, so the folder is offered again next time); a
 *  computer copies with its shell. The report says what is really there afterwards, never what was only asked; the
 *  web build hands over one zip. */
export async function saveItemsTo(paths: string[], o: { dest?: SaveDest | 'pick' | 'gallery'; onStep?(done: number, total: number): void; /** Tools 0.25.1: once the place is known, the paths to copy there (those saved there already left out). */ only?(key: string, paths: string[]): string[] } = {}): Promise<SaveReport> {
  const r0 = await saveItemsTo0(paths, o);
  if (r0.kind === 'none') return r0;
  const bad = new Set(r0.failed.map((f) => f.name)); const tried = r0.key && o.only ? o.only(r0.key, paths) : paths;
  return { ...r0, savedPaths: r0.kind === 'zip' ? tried : r0.saved ? tried.filter((p) => !isWeb(p) && !bad.has(baseOf(p))) : [] };
}
async function saveItemsTo0(paths0: string[], o: { dest?: SaveDest | 'pick' | 'gallery'; onStep?(done: number, total: number): void; only?(key: string, paths: string[]): string[] }): Promise<SaveReport> {
  const { destKey } = await import('./keep'); let skipped = 0;
  const only = (key: string, xs: string[]): string[] => { if (!o.only) return xs; const go = o.only(key, xs); skipped = xs.length - go.length; return go; };
  const io = captureIO(); let paths = paths0; let files = paths.filter((p) => !isWeb(p));
  if (io.kind === 'web' || !files.length) {
    paths = only('zip', paths); if (!paths.length) return { kind: 'saved', saved: 0, failed: [], where: 'capture.zip', key: 'zip', skipped };
    const W = await import('./webkeep'); const { zipStore } = await import('./zip'); const got: { name: string; bytes: Uint8Array }[] = [];
    for (const p of paths) { const b = await W.webBytes(p); if (b) got.push({ name: baseOf(p), bytes: b }); }
    W.download(new Blob([zipStore(got) as Uint8Array<ArrayBuffer>], { type: 'application/zip' }), 'capture.zip'); return { kind: 'zip', saved: got.length, failed: [], where: 'capture.zip', key: 'zip', skipped };
  }
  const none: SaveReport = { kind: 'none', saved: 0, failed: [], where: '' };
  let dest: SaveDest | null = o.dest && o.dest !== 'pick' && o.dest !== 'gallery' ? o.dest : null;
  if (io.kind === 'android') {
    const pl = (await import('../native')).ktPlugin() as unknown as TreePlug | null; if (!pl) return none;
    // (Tools 0.24.4: «Save to gallery» — one tap, through the media store.)
    if (o.dest === 'gallery') {
      files = only('gallery', files); if (!files.length) return { kind: 'saved', saved: 0, failed: [], where: `Pictures/${GALLERY_ALBUM}`, key: 'gallery', skipped };
      const k = { key: 'gallery', skipped };
      if (!pl.mediaSave) return logged({ kind: 'saved', saved: 0, failed: files.map((p) => ({ name: baseOf(p), why: 'unknown', step: 'mediaSave', tech: 'mediaSave missing in this build' })), where: `Pictures/${GALLERY_ALBUM}`, ...k }, 'gallery');
      return logged({ ...(await provider((id) => pl.mediaSave!({ id, paths: files, album: GALLERY_ALBUM }), pl, files, `Pictures/${GALLERY_ALBUM}`, o.onStep)), ...k }, 'gallery');
    }
    if (!dest) {
      const last = lastSaveDest(); let r: Awaited<ReturnType<TreePlug['pickDir']>> | null = null;
      try { r = await pl.pickDir(last?.uri ? { start: last.uri } : undefined); } catch (e) { const m = String((e as Error)?.message ?? e); if (/cancel/i.test(m)) return none; return logged({ kind: 'saved', saved: 0, failed: files.map((p) => ({ name: baseOf(p), why: 'picker', step: 'pickDir', tech: m })), where: '' }, 'tree'); }
      if (!r) return none; const uri = r.uri ?? (r.dir.startsWith('content:') ? r.dir : undefined); dest = { uri, dir: uri ? undefined : r.dir, name: r.name || (uri ? treeName(uri) : baseOf(r.dir)) };
      // (A folder the system lets be chosen but not written in — a storage's root, Download's root on some phones —: said
      // at once, «choose another folder»; it is not remembered.)
      if (uri && r.treeWritable === false) return logged({ kind: 'saved', saved: 0, failed: files.map((p) => ({ name: baseOf(p), why: 'refused', step: 'pickDir', tech: `tree not writable${r!.grantWhy ? ` (${r!.grantWhy})` : ''}` })), where: dest.name }, 'tree', uri);
    }
    { const key = destKey(dest); files = only(key, files); if (!files.length) return { kind: 'saved', saved: 0, failed: [], where: dest.name, key, skipped }; }
    if (dest.uri && pl.treeSave) {
      const d = dest; let notImpl = false; const key = destKey(d);
      const rep = await provider((id) => pl.treeSave!({ id, uri: d.uri!, paths: files }), pl, files, d.name, o.onStep, () => { notImpl = true; });
      if (!notImpl) { if (rep.saved) keepDest({ ...d, name: rep.where || d.name }); return logged({ ...rep, key, skipped }, 'tree', d.uri); }
    }
    if (!dest.dir) return logged({ kind: 'saved', saved: 0, failed: files.map((p) => ({ name: baseOf(p), why: 'noAccess', step: 'no path', tech: `no writer for ${dest!.uri ?? ''}` })), where: dest.name }, 'tree', dest.uri);
  } else { if (!dest) { const d = await io.pickDir(); if (!d) return none; dest = { dir: d, name: baseOf(d) || d }; }
    const key = destKey(dest); files = only(key, files); if (!files.length) return { kind: 'saved', saved: 0, failed: [], where: dest.name, key, skipped }; }
  // A path (a computer; a phone without the provider's writer): the shell's copy, its end awaited; else one by one.
  const dir = dest.dir!; const report = await copyInto(files, dir, o.onStep); if (report.saved) keepDest(dest); return logged({ ...report, where: dest.name, key: destKey(dest), skipped, dir }, 'copy', dir);
}
/** A save through the phone's providers (a picked folder or the gallery), its progress heard, its answer read; a
 *  rejection's technical reason (Capacitor's code and data) kept. `notImpl`: the build has no such writer. */
async function provider(go: (id: string) => Promise<TreeAnswer>, pl: TreePlug, files: string[], where: string, onStep?: (d: number, n: number) => void, notImpl?: () => void): Promise<SaveReport> {
  const id = `capsave${Date.now().toString(36)}`; const sub = await hear(pl as never, 'files', (d: { id: string; status: string; files?: number; ofFiles?: number }) => { if (d.id === id && d.status === 'progress' && d.ofFiles) onStep?.(d.files ?? 0, d.ofFiles); });
  try {
    const r = await go(id); const failed = Array.isArray(r?.failed) ? r.failed : [];
    // (A plugin that answers without saying what it saved: nothing is claimed.)
    if (!Array.isArray(r?.saved)) return { kind: 'saved', saved: 0, failed: files.map((p) => ({ name: baseOf(p), why: 'unknown', step: 'answer', tech: `no «saved» list in ${JSON.stringify(r).slice(0, 200)}` })), where };
    return { kind: 'saved', saved: r.saved.length, failed, where: r.name || where };
  } catch (e) {
    const err = e as Error & { code?: string; data?: { step?: string; tech?: string } }; const m = String(err?.message ?? e);
    if (/not implemented|unimplemented/i.test(m) && notImpl) { notImpl(); return { kind: 'none', saved: 0, failed: [], where }; }
    const why = err?.code === 'noAccess' || m === 'noAccess' ? 'noAccess' : m;
    return { kind: 'saved', saved: 0, failed: files.map((p) => ({ name: baseOf(p), why, step: err?.data?.step ?? 'call', tech: err?.data?.tech ?? `${err?.name ?? 'Error'}: ${m}` })), where };
  } finally { sub?.remove(); }
}
/** Every failure of a save written to the save log (the plain and the technical reason, the folder). */
function logged(r: SaveReport, how: 'gallery' | 'tree' | 'copy', addr?: string): SaveReport {
  if (r.failed.length) logSaveFailures(r.failed.map((f) => ({ how, file: f.name, why: f.why, step: f.step, tech: f.tech, where: addr ?? r.where })));
  return r;
}
async function copyInto(files: string[], dir: string, onStep?: (d: number, n: number) => void): Promise<Omit<SaveReport, 'where'>> {
  const io = captureIO(); const before = new Set((await io.names(dir)).map((x) => x.toLowerCase()));
  const host = (window.kurokawaTools ?? (await import('../native')).ktPlugin()) as unknown as JobHost | null;
  if (host?.filesJob && (host.onFilesJob || host.addListener)) {
    const id = `capcopy${Date.now().toString(36)}`; let res: (ev: JobEnd) => void = () => undefined; const end = new Promise<JobEnd>((r) => { res = r; });
    const on = (ev: JobEnd) => { if (ev.id !== id) return; heard = Date.now(); if (ev.status === 'progress' && ev.ofFiles) onStep?.(ev.files ?? 0, ev.ofFiles); if (ev.status === 'done' || ev.status === 'failed' || ev.status === 'cancelled') res(ev); };
    // (Listened to before the job starts: its end cannot pass unheard.)
    const u0 = host.onFilesJob ? host.onFilesJob(on) : await hear(host as never, 'files', on).then((x) => () => x.remove());
    const un: () => void = typeof u0 === 'function' ? u0 : () => undefined;
    // (A shell whose end never comes: the folder itself watched — every file there, or nothing new for 20 s, ends it.)
    let heard = Date.now(); const watch = setInterval(() => void (async () => {
      const now = (await io.names(dir)).map((x) => x.toLowerCase()).filter((x) => !before.has(x)); const k = files.filter((p) => { const n = baseOf(p).toLowerCase(); const st = n.replace(/\.[^.]+$/, ''); return now.includes(n) || now.some((x) => x.startsWith(`${st} (`) && x.endsWith(n.slice(st.length))); }).length;
      if (k !== seen) { seen = k; heard = Date.now(); onStep?.(k, files.length); }
      if (k >= files.length || Date.now() - heard > 20000) res({ id, status: 'done' });
    })(), 800); let seen = -1;
    try { await host.filesJob({ id, op: 'copy', paths: files, dest: dir, conflict: 'keep' }); const ev = await end; return measured(files, dir, before, ev.status === 'failed' ? ev.message ?? 'failed' : '', ev.failed ?? []); }
    catch (e) { return measured(files, dir, before, String((e as Error)?.message ?? e), []); } finally { un(); clearInterval(watch); }
  }
  const failed: { name: string; why: string }[] = []; let saved = 0; let k = 0;
  for (const p of files) { try { const b = await io.read(p); if (!b) throw new Error('unreadable'); await io.write(io.join(dir, baseOf(p)), b); saved++; } catch (e) { failed.push({ name: baseOf(p), why: String((e as Error)?.message ?? e) }); } onStep?.(++k, files.length); }
  return { kind: 'saved', saved, failed };
}
/** What a copy really left in the folder: each file's name (or the name it was given beside a file of the same name) counted there. */
async function measured(files: string[], dir: string, before: Set<string>, err: string, said: string[]): Promise<Omit<SaveReport, 'where'>> {
  const now = (await captureIO().names(dir)).map((x) => x.toLowerCase()); const fresh = now.filter((x) => !before.has(x));
  // (A folder this side cannot list: the copy's own account taken.)
  if (!now.length && !err) { const bad = said.map((x) => ({ name: x.split(': ')[0], why: x.split(': ').slice(1).join(': ') || 'unknown' })); return { kind: 'saved', saved: Math.max(0, files.length - bad.length), failed: bad }; }
  const failed: { name: string; why: string }[] = []; let saved = 0;
  for (const p of files) {
    const n = baseOf(p).toLowerCase(); const stem = n.replace(/\.[^.]+$/, ''); const ext = n.slice(stem.length);
    const there = fresh.includes(n) || fresh.some((x) => x.startsWith(`${stem} (`) && x.endsWith(ext));
    if (there) saved++; else failed.push({ name: baseOf(p), why: said.find((x) => x.startsWith(baseOf(p)))?.split(': ').slice(1).join(': ') || err || 'unknown' });
  }
  return { kind: 'saved', saved, failed };
}
/** A picture's bytes (the grid tool's input). */
export async function itemBytes(path: string): Promise<Uint8Array | null> { if (isWeb(path)) return (await import('./webkeep')).webBytes(path); return captureIO().read(path); }
export { dirOf, baseOf };
