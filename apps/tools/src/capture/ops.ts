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
/** What «Save to…» did: how many files are now in the folder, which were not and why, and where. */
export interface SaveReport { kind: 'saved' | 'none' | 'zip'; saved: number; failed: { name: string; why: string }[]; where: string }
/** A folder «Save to…» wrote to last (a phone: the system picker's folder, its grant kept; a computer: a path). */
export interface SaveDest { uri?: string; dir?: string; name: string }
const LAST_DEST = 'kt.capture.saveTo';
export function lastSaveDest(): SaveDest | null { try { const x = JSON.parse(localStorage.getItem(LAST_DEST) ?? 'null') as SaveDest | null; return x && (x.uri || x.dir) ? x : null; } catch { return null; } }
const keepDest = (d: SaveDest) => { try { localStorage.setItem(LAST_DEST, JSON.stringify(d)); } catch { /* private */ } };
const treeName = (uri: string): string => { try { const id = decodeURIComponent(uri.split('/tree/').pop() ?? ''); return id.split(':').pop()?.split('/').filter(Boolean).pop() || id || uri; } catch { return uri; } };
type TreePlug = { pickDir(o?: { start?: string }): Promise<{ dir: string; uri?: string }>; treeSave?(o: { id: string; uri: string; paths: string[] }): Promise<{ saved?: string[]; failed?: { name: string; why: string }[]; name?: string }>; treeOk?(o: { uri: string }): Promise<{ ok: boolean; name?: string }>; addListener?(ev: string, fn: (d: { id?: string; status?: string; files?: number; ofFiles?: number }) => void): Promise<{ remove(): void }> };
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
export async function saveItemsTo(paths: string[], o: { dest?: SaveDest | 'pick'; onStep?(done: number, total: number): void } = {}): Promise<SaveReport> {
  const io = captureIO(); const files = paths.filter((p) => !isWeb(p));
  if (io.kind === 'web' || !files.length) {
    const W = await import('./webkeep'); const { zipStore } = await import('./zip'); const got: { name: string; bytes: Uint8Array }[] = [];
    for (const p of paths) { const b = await W.webBytes(p); if (b) got.push({ name: baseOf(p), bytes: b }); }
    W.download(new Blob([zipStore(got) as Uint8Array<ArrayBuffer>], { type: 'application/zip' }), 'capture.zip'); return { kind: 'zip', saved: got.length, failed: [], where: 'capture.zip' };
  }
  const none: SaveReport = { kind: 'none', saved: 0, failed: [], where: '' };
  let dest: SaveDest | null = o.dest && o.dest !== 'pick' ? o.dest : null;
  if (io.kind === 'android') {
    const pl = (await import('../native')).ktPlugin() as unknown as TreePlug | null; if (!pl) return none;
    if (!dest) { const last = lastSaveDest(); const r = await pl.pickDir(last?.uri ? { start: last.uri } : undefined).catch(() => null); if (!r) return none; const uri = r.uri ?? (r.dir.startsWith('content:') ? r.dir : undefined); dest = { uri, dir: uri ? undefined : r.dir, name: uri ? treeName(uri) : baseOf(r.dir) }; }
    if (dest.uri && pl.treeSave) {
      const id = `capsave${Date.now().toString(36)}`; const sub = await pl.addListener?.('files', (d) => { if (d.id === id && d.status === 'progress' && d.ofFiles) o.onStep?.(d.files ?? 0, d.ofFiles); }).catch(() => null);
      try {
        const r = await pl.treeSave({ id, uri: dest.uri, paths: files });
        const saved = Array.isArray(r?.saved) ? r.saved.length : 0; const failed = Array.isArray(r?.failed) ? r.failed : [];
        // (A plugin that answers without saying what it saved: nothing is claimed.)
        if (!Array.isArray(r?.saved)) return { kind: 'saved', saved: 0, failed: files.map((p) => ({ name: baseOf(p), why: 'unknown' })), where: dest.name };
        keepDest({ ...dest, name: r.name || dest.name }); return { kind: 'saved', saved, failed, where: r.name || dest.name };
      } catch (e) {
        const why = String((e as Error)?.message ?? e);
        if (!/not implemented|unimplemented/i.test(why)) return { kind: 'saved', saved: 0, failed: files.map((p) => ({ name: baseOf(p), why })), where: dest.name };
      } finally { sub?.remove(); }
    }
    if (!dest.dir) return { kind: 'saved', saved: 0, failed: files.map((p) => ({ name: baseOf(p), why: 'noAccess' })), where: dest.name };
  } else if (!dest) { const d = await io.pickDir(); if (!d) return none; dest = { dir: d, name: baseOf(d) || d }; }
  // A path (a computer; a phone without the provider's writer): the shell's copy, its end awaited; else one by one.
  const dir = dest.dir!; const report = await copyInto(files, dir, o.onStep); if (report.saved) keepDest(dest); return { ...report, where: dest.name };
}
async function copyInto(files: string[], dir: string, onStep?: (d: number, n: number) => void): Promise<Omit<SaveReport, 'where'>> {
  const io = captureIO(); const before = new Set((await io.names(dir)).map((x) => x.toLowerCase()));
  const host = (window.kurokawaTools ?? (await import('../native')).ktPlugin()) as unknown as JobHost | null;
  if (host?.filesJob && (host.onFilesJob || host.addListener)) {
    const id = `capcopy${Date.now().toString(36)}`; let res: (ev: JobEnd) => void = () => undefined; const end = new Promise<JobEnd>((r) => { res = r; });
    const on = (ev: JobEnd) => { if (ev.id !== id) return; heard = Date.now(); if (ev.status === 'progress' && ev.ofFiles) onStep?.(ev.files ?? 0, ev.ofFiles); if (ev.status === 'done' || ev.status === 'failed' || ev.status === 'cancelled') res(ev); };
    // (Listened to before the job starts: its end cannot pass unheard.)
    const u0 = host.onFilesJob ? host.onFilesJob(on) : await host.addListener!('files', on).then((x) => () => x.remove(), () => () => undefined);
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
