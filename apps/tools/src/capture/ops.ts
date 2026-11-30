// Capture — what the section does to a saved picture: show it, make it again from another frame of its scene, a
// frame earlier or later, re-roll the batch (pinned ones kept), add a pick at a moment, delete, open, show its folder,
// share it, copy a selection elsewhere. Each picture made again goes to a staging name first and takes the old one's
// place only once written, so a failure leaves the old picture as it was.
import { captureIO } from './io';
import { prepare, renderStill, pickOptions, type PreparedPicks } from './job';
import { rerollOne, nudge, swapInScene, pickAt, pickScene, sceneAt } from './pick';
import { oneName, parseEpisode } from './naming';
import { getLib, setLib, sourceOf, sectionRecipe } from './live';
import { findEp, replaceItem, removeItems, addItem, type LibItem, type LibBatch, type LibEpisode } from './library';
import type { Pick } from './types';
import type { Recipe } from './recipe';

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
    return { kind: 'still', path, name, t: p.t, scene: p.scene, bucket: p.bucket, pinned: old?.pinned, at: Date.now() };
  }
  const dir = old ? dirOf(old.path) : batch.dir; const there = (await io.names(dir)).filter((n) => !old || n !== baseOf(old.path));
  const name = oneName(r.naming, index, count, p.t, rr.format, ctx, there); const staged = io.join(dir, name.replace(/(\.[^.]+)$/, '.kt-part$1'));
  try { await renderStill(sourceOf(ep), rr, p.t, staged, id, {}, io); } catch (err) { await io.remove(staged).catch(() => undefined); throw err; }
  if (old) await io.remove(old.path).catch(() => undefined);
  const path = await io.rename(staged, name);
  return { kind: 'still', path, name, t: p.t, scene: p.scene, bucket: p.bucket, pinned: old?.pinned, at: Date.now() };
}
const stillsOf = (b: LibBatch) => b.items.filter((x) => x.kind === 'still');

/** «Another from this scene»: the same scene, another good frame. */
export async function swapItem(path: string, seed = Date.now() >>> 0): Promise<boolean> {
  const w = where(path); if (!w || w.item.kind !== 'still') return false; const { scan } = await prepFor(w.ep.id);
  const np = swapInScene(scan, toPick(w.item, scan), seed); if (!np) return false;
  const st = stillsOf(w.batch); const next = await remake(w.ep.id, w.batch, w.item, np, st.indexOf(w.item), st.length); setLib(replaceItem(getLib(), path, next)); return true;
}
/** A frame (or a second) earlier or later. */
export async function nudgeItem(path: string, by: number, unit: 'frame' | 'second' = 'frame'): Promise<boolean> {
  const w = where(path); if (!w || w.item.kind !== 'still') return false; const { scan } = await prepFor(w.ep.id);
  const np = nudge(scan, toPick(w.item, scan), by, unit); const st = stillsOf(w.batch);
  const next = await remake(w.ep.id, w.batch, w.item, np, st.indexOf(w.item), st.length); setLib(replaceItem(getLib(), path, next)); return true;
}
/** «Pick again»: every still of the batch not pinned re-rolled (each from a good frame no other pick has). */
export async function pickAgain(epId: string, batchId: string, onStep?: (done: number, total: number) => void): Promise<number> {
  const ep = findEp(getLib(), epId); const batch = ep?.batches.find((b) => b.id === batchId); if (!ep || !batch) return 0;
  const { scan } = await prepFor(epId); const r = batch.recipe ?? sectionRecipe(); const st = stillsOf(batch);
  let picks = st.map((x) => toPick(x, scan)); let seed = (Date.now() & 0x7fffffff) >>> 0; const todo = st.map((x, i) => (x.pinned ? -1 : i)).filter((i) => i >= 0);
  for (const i of todo) { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; picks = rerollOne(scan, picks, i, pickOptions(r, seed), seed); }
  let n = 0;
  for (const i of todo) {
    const cur = findEp(getLib(), epId)?.batches.find((b) => b.id === batchId); const old = cur ? stillsOf(cur)[i] : null; if (!cur || !old) break;
    if (Math.abs((old.t ?? 0) - picks[i].t) < 1e-3) { onStep?.(++n, todo.length); continue; }
    const next = await remake(epId, cur, old, picks[i], i, st.length); setLib(replaceItem(getLib(), old.path, next)); onStep?.(++n, todo.length);
  }
  return n;
}
/** A still added to the episode's newest batch at a moment (or a scene's best frame) — the scene map's. */
export async function addPick(epId: string, o: { t?: number; scene?: number }): Promise<LibItem | null> {
  const ep = findEp(getLib(), epId); const batch = ep?.batches.find((b) => !b.all); if (!ep || !batch) return null;
  const { scan } = await prepFor(epId); const p = o.scene !== undefined ? pickScene(scan, o.scene) : pickAt(scan, o.t ?? 0); if (!p) return null;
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
/** A selection copied into a folder chosen now (the shell's own copy; the web build: one zip). */
export async function saveItemsTo(paths: string[]): Promise<'done' | 'none' | 'zip'> {
  const io = captureIO();
  if (io.kind === 'web' || paths.every(isWeb)) {
    const W = await import('./webkeep'); const { zipStore } = await import('./zip'); const files: { name: string; bytes: Uint8Array }[] = [];
    for (const p of paths) { const b = await W.webBytes(p); if (b) files.push({ name: baseOf(p), bytes: b }); }
    W.download(new Blob([zipStore(files) as Uint8Array<ArrayBuffer>], { type: 'application/zip' }), 'capture.zip'); return 'zip';
  }
  const dest = await io.pickDir(); if (!dest) return 'none';
  const host = (window.kurokawaTools ?? (await import('../native')).ktPlugin()) as unknown as { filesJob?(o: { id: string; op: 'copy'; paths: string[]; dest: string; conflict: string }): Promise<unknown> } | null;
  if (host?.filesJob) { await host.filesJob({ id: `capcopy${Date.now().toString(36)}`, op: 'copy', paths, dest, conflict: 'keep' }); return 'done'; }
  for (const p of paths) { const b = await io.read(p); if (b) await io.write(io.join(dest, baseOf(p)), b); }
  return 'done';
}
/** A picture's bytes (the grid tool's input). */
export async function itemBytes(path: string): Promise<Uint8Array | null> { if (isWeb(path)) return (await import('./webkeep')).webBytes(path); return captureIO().read(path); }
export { dirOf, baseOf };
