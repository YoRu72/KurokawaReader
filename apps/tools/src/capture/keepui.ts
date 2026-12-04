// Capture — the page's side of keep.ts (Tools 0.25.1): the «Save captures automatically» switch (the settings' and
// the results' quick one), the one-time notice, the room the unsaved results take, and «Clear unsaved» with Undo.
import { h, icon, iconButton, openSheet, toast } from '../ui/dom';
import { t, countLabel, formatBytes } from '../i18n';
import { captureIO, workDir } from './io';
import { getLib, setLib, prefs, setPrefs, statOf, isBusy } from './live';
import { autoSaveOn, needsSaveNotice, unsavedItems, clearUnsaved, restoreCleared, orphanEntries, linkVideoChoice, hasCachedVideo, videoSavedAt, markVideoSaved, markVideoGone, cachePlan, applyCachePlan, afterSave, type CachePlan } from './keep';
import { isWeb } from './ops';

/** The switch (a settings row, or the results' compact one): turning it on or off also retires the notice. */
export function autoSaveSwitch(onChange?: () => void, compact = false): HTMLElement {
  const on = autoSaveOn(prefs());
  return h('label', { class: `row switch-row cap-autosave${compact ? ' compact' : ''}` },
    h('span', null, t('capAutoSave'), compact ? null : h('small', { class: 'src' }, t('capAutoSaveHint'))),
    h('input', { type: 'checkbox', role: 'switch', checked: on, 'data-sw': 'autosave', 'aria-label': t('capAutoSave'), onchange: (e: Event) => { setPrefs({ autoSave: (e.target as HTMLInputElement).checked, saveNotice: true }); onChange?.(); } }));
}
/** «Captures are no longer saved by themselves — choose what to keep»: once, closed for good. Null when not due. */
export function saveNotice(onClose: () => void): HTMLElement | null {
  if (!needsSaveNotice(prefs(), getLib())) return null;
  const close = iconButton('close', t('close'), () => { setPrefs({ saveNotice: true }); onClose(); }); close.setAttribute('data-act', 'notice-close');
  return h('div', { class: 'cap-save-notice', role: 'status' }, icon('info'), h('span', { class: 'grow' }, t('capNoAutoSaveNotice')), close);
}
/** What the unsaved results and the left-over working files take: how many results, how many bytes. */
export async function workUsage(): Promise<{ n: number; bytes: number }> {
  const n = unsavedItems(getLib()).length; const io = captureIO(); if (io.kind === 'web') return { n, bytes: 0 };
  const dir = await workDir().catch(() => ''); if (!dir) return { n, bytes: 0 }; let bytes = 0;
  for (const name of await io.names(dir)) {
    const p = io.join(dir, name); const kids = await io.names(p);
    if (!kids.length) { bytes += (await statOf(p))?.size ?? 0; continue; }
    for (const k of kids) bytes += (await statOf(io.join(p, k)))?.size ?? 0;
  }
  return { n, bytes };
}
/** «Clear unsaved»: off the list at once, «Undo» offered; the files deleted when its chance is over (with the working
 *  storage's left-overs: folders no listed result is in, a run in progress left alone). */
export async function clearUnsavedNow(after?: () => void): Promise<void> {
  const c = clearUnsaved(getLib()); const io = captureIO(); const dir = await workDir().catch(() => '');
  if (!c.removed.length && !dir) return;
  setLib(c.lib); after?.();
  const commit = async () => {
    for (const p of c.files) { if (isWeb(p)) (await import('./webkeep')).dropWeb(p); else await io.remove(p).catch(() => undefined); }
    if (!dir || getLib().episodes.some((e) => isBusy(e.id))) return;
    const tops = (await io.names(dir)).filter((x) => !x.startsWith('.')).map((x) => io.join(dir, x));
    for (const p of orphanEntries(getLib(), tops)) await io.remove(p).catch(() => undefined);
  };
  const { offerUndo } = await import('../ui/undo');
  offerUndo(t('capUnsavedCleared', { n: countLabel(c.files.length) }), () => { setLib(restoreCleared(getLib(), c.removed)); after?.(); }, undefined, { commit });
}
/** The settings' line: the room taken and the button. */
export function unsavedRow(after: () => void): HTMLElement {
  const line = h('span', { class: 'grow', 'data-unsaved': '' }, t('capUnsavedLine', { n: countLabel(unsavedItems(getLib()).length), size: '…' }));
  const btn = h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'clear-unsaved', onclick: () => void clearUnsavedNow(after) }, icon('trash'), h('span', null, t('capClearUnsaved'))) as HTMLButtonElement;
  void workUsage().then((u) => { line.textContent = t('capUnsavedLine', { n: countLabel(u.n), size: formatBytes(u.bytes) }); btn.disabled = !u.n && !u.bytes; });
  return h('div', { class: 'row cap-unsaved' }, line, btn);
}

/* ---- Tools 0.25.1: videos from links kept in the cache; the cache cleared ---- */
const isPcNow = () => document.documentElement.classList.contains('pc');
/** «Where should the video go?»: the app's cache or the device; null when closed. */
export function askVideoPlace(): Promise<'cache' | 'phone' | null> {
  return new Promise((res) => {
    let done = false; const end = (v: 'cache' | 'phone' | null) => { if (done) return; done = true; res(v); };
    const sh = openSheet(t('capVideoAskTitle'), t('close'), { stack: true, onClose: () => end(null) }); sh.el.classList.add('cap-video-ask');
    sh.body.append(h('p', { class: 'hint' }, t('capVideoAskHint')));
    sh.actions.classList.add('cap-actions', 'cap-even');
    sh.actions.append(h('button', { type: 'button', class: 'btn tonal', 'data-act': 'video-phone', onclick: () => { end('phone'); sh.close(); } }, icon('download'), h('span', null, isPcNow() ? t('capVideoPc') : t('capVideoPhone'))),
      h('button', { type: 'button', class: 'btn primary', 'data-act': 'video-cache', onclick: () => { end('cache'); sh.close(); } }, icon('storage'), h('span', null, t('capVideoCache'))));
  });
}
/** A confirm of this app's own (the two buttons of one width): for what cannot be undone. */
function confirmKeep(title: string, lines: string[], ok: string): Promise<boolean> {
  return new Promise((res) => {
    let done = false; const end = (v: boolean) => { if (done) return; done = true; res(v); };
    const sh = openSheet(title, t('close'), { stack: true, onClose: () => end(false) }); sh.el.classList.add('cap-keep-confirm');
    sh.body.append(...lines.map((l) => h('p', { dir: 'auto' }, l)));
    sh.actions.classList.add('cap-actions', 'cap-even');
    sh.actions.append(h('button', { type: 'button', class: 'btn tonal', 'data-act': 'confirm-cancel', onclick: () => { end(false); sh.close(); } }, t('cancel')),
      h('button', { type: 'button', class: 'btn primary danger', 'data-act': 'confirm-delete', onclick: () => { end(true); sh.close(); } }, icon('trash'), h('span', null, ok)));
  });
}
const sizeOf = async (p: string): Promise<number> => (await statOf(p))?.size ?? 0;
/** The cached video's size (0: gone or unknown). */
export const videoBytes = async (epId: string): Promise<number> => { const e = getLib().episodes.find((x) => x.id === epId); return e && hasCachedVideo(e) ? sizeOf(e.src) : 0; };
/** «Save the video to phone / this computer»: through «Save to…» (the gallery first on a phone), never twice to one place. */
export async function saveVideo(epId: string): Promise<void> {
  const e = getLib().episodes.find((x) => x.id === epId); if (!e || !hasCachedVideo(e)) return;
  const { saveSelection } = await import('./saveTo');
  await saveSelection([e.src], undefined, undefined, undefined, { only: (key, xs) => { const cur = getLib().episodes.find((x) => x.id === epId); return cur && videoSavedAt(cur, key) ? [] : xs; }, after: (r) => { if (r.key && r.savedPaths?.length) setLib(markVideoSaved(getLib(), epId, r.key, r.where)); } });
}
/** The cached video deleted (asked first in the app's own sheet: it cannot be undone), its download let go too. */
export async function deleteCachedVideo(epId: string, ask = true, after?: () => void): Promise<boolean> {
  const e = getLib().episodes.find((x) => x.id === epId); if (!e || !hasCachedVideo(e)) return false; const bytes = await sizeOf(e.src);
  if (ask && !(await confirmKeep(t('capVideoDeleteTitle'), [t('capVideoDeleteBody', { size: formatBytes(bytes) })], t('delete')))) return false;
  await dropVideoFile(e.src); setLib(markVideoGone(getLib(), epId)); after?.();
  toast(t('capVideoDeleted', { size: formatBytes(bytes) }), 'info', 4000); return true;
}
async function dropVideoFile(src: string): Promise<void> {
  try { const { getEngine } = await import('../engine'); const { localPathOf } = await import('../engine/localPath'); const eng = getEngine();
    for (const x of await eng.list().catch(() => [])) if (x.files.some((f) => localPathOf(x, f.index) === src)) await eng.remove(x.id, false).catch(() => undefined); } catch { /* no engine here */ }
  await captureIO().remove(src).catch(() => undefined);
}
/** Everything Capture keeps in its cache, measured: the cached videos, the unsaved results (and left-overs), the scans. */
export async function cacheInfo(): Promise<CachePlan> {
  const lib = getLib(); const videos: Record<string, number> = {};
  for (const e of lib.episodes.filter(hasCachedVideo)) videos[e.src] = await sizeOf(e.src);
  let unsaved = 0; for (const x of unsavedItems(lib)) if (!isWeb(x.path)) unsaved += await sizeOf(x.path);
  const io = captureIO(); const dir = await workDir().catch(() => '');
  if (dir) for (const p of orphanEntries(lib, (await io.names(dir)).filter((x) => !x.startsWith('.') && x !== 'videos').map((x) => io.join(dir, x)))) { const kids = await io.names(p); if (!kids.length) unsaved += await sizeOf(p); else for (const k of kids) unsaved += await sizeOf(io.join(p, k)); }
  const scans = (await (await import('./scan')).scanCacheInfo().catch(() => ({ bytes: 0 }))).bytes;
  return cachePlan(lib, { videos, unsaved, scans });
}
/** «Clear cache»: asked in the app's own sheet (videos cannot be brought back) — what it frees and the unsaved captures
 *  it takes with it counted —, then done. Saved results and anything on the device stay. */
export async function clearCacheAsk(after?: () => void): Promise<boolean> {
  const plan = await cacheInfo(); const lines = [t('capClearCacheBody', { size: formatBytes(plan.bytes) })];
  if (plan.unsaved) lines.push(t('capClearCacheUnsaved', { n: countLabel(plan.unsaved) }) + (plan.pinned ? ` · ${t('capClearCachePinned', { n: countLabel(plan.pinned) })}` : ''));
  if (!(await confirmKeep(t('capClearCacheTitle'), lines, t('capClear')))) return false;
  for (const v of plan.videos) await dropVideoFile(v.path);
  const io = captureIO(); for (const p of plan.files) { if (isWeb(p)) (await import('./webkeep')).dropWeb(p); else await io.remove(p).catch(() => undefined); }
  setLib(applyCachePlan(getLib(), plan));
  const dir = await workDir().catch(() => ''); if (dir && !getLib().episodes.some((e) => isBusy(e.id))) for (const p of orphanEntries(getLib(), (await io.names(dir)).filter((x) => !x.startsWith('.') && x !== 'videos').map((x) => io.join(dir, x)))) await io.remove(p).catch(() => undefined);
  const S = await import('./scan'); await S.forgetScans(); (await import('./ops')).forgetPrep();
  const L = await import('./live'); for (const e of getLib().episodes) L.forgetThumb(e.id);
  after?.(); toast(t('capCacheAllCleared', { size: formatBytes(plan.bytes) }), 'info', 4000); return true;
}
/** The settings' rows: where videos from links go, the switch that deletes them after saving, and the cache with «Clear». */
export function videoRows(after: () => void): HTMLElement[] {
  const p = prefs(); const v = linkVideoChoice(p);
  const seg = h('div', { class: 'cap-field' }, h('span', { class: 'cap-label' }, t('capVideoPlace')), h('div', { class: 'segmented cap-seg', role: 'group', 'aria-label': t('capVideoPlace'), 'data-seg': 'linkvideo' },
    ...([['cache', t('capVideoCache')], ['phone', isPcNow() ? t('capVideoPc') : t('capVideoPhone')], ['ask', t('capVideoAsk')]] as const).map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(k === v), 'data-v': k, onclick: () => { setPrefs({ linkVideo: k }); after(); } }, l))));
  const drop = h('label', { class: 'row switch-row' }, h('span', null, t('capDropVideo'), h('small', { class: 'src' }, t('capDropVideoHint'))), h('input', { type: 'checkbox', role: 'switch', 'data-sw': 'dropvideo', checked: p.dropVideoAfterSave === true, onchange: (e: Event) => { setPrefs({ dropVideoAfterSave: (e.target as HTMLInputElement).checked }); after(); } }));
  const line = h('span', { class: 'grow', 'data-cacheall': '' }, t('capCacheAll', { size: '…' }));
  const btn = h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'clear-cache-all', disabled: true, onclick: () => void clearCacheAsk(after) }, icon('trash'), h('span', null, t('capClear'))) as HTMLButtonElement;
  void cacheInfo().then((c) => { line.textContent = t('capCacheAll', { size: formatBytes(c.bytes) }); btn.disabled = !c.bytes && !c.unsaved && !c.videos.length; });
  return [seg, drop, h('div', { class: 'row cap-cacheall' }, line, btn)];
}
/** After a save: «Delete the cached video · size» and «Clear cache · size», side by side of one width (none when the
 *  episode has no cached video). With the switch on and nothing left unsaved, the video goes by itself. */
export function afterSaveRow(epId: string, after: () => void): HTMLElement | null {
  const e = getLib().episodes.find((x) => x.id === epId); if (!e) return null; const a = afterSave(e, prefs());
  if (!a.offer) return null;
  if (a.auto) { void deleteCachedVideo(epId, false, after); return null; }
  const del = h('button', { type: 'button', class: 'btn tonal', 'data-act': 'delete-video' }, icon('trash'), h('span', null, t('capVideoDelete', { size: '…' }))) as HTMLButtonElement;
  const clr = h('button', { type: 'button', class: 'btn tonal', 'data-act': 'clear-cache' }, icon('storage'), h('span', null, t('capClearCacheN', { size: '…' }))) as HTMLButtonElement;
  del.onclick = () => void deleteCachedVideo(epId, true, after); clr.onclick = () => void clearCacheAsk(after);
  void videoBytes(epId).then((b) => { del.lastChild!.textContent = t('capVideoDelete', { size: formatBytes(b) }); });
  void cacheInfo().then((c) => { clr.lastChild!.textContent = t('capClearCacheN', { size: formatBytes(c.bytes) }); });
  return h('div', { class: 'cap-after-save' }, del, clr);
}
/** A cached episode's own menu: save its video (or where it was saved), delete the cached copy. */
export function videoMenu(epId: string, ev: Event, after: () => void): void {
  const e = getLib().episodes.find((x) => x.id === epId); if (!e) return;
  const sh = openSheet(e.name, t('close'), { stack: true, at: ev }); const row = (ic: string, label: string, fn: (() => void) | null, act: string) => h('button', { type: 'button', class: 'dest-row cap-menu-row', 'data-act': act, disabled: !fn, onclick: () => { sh.close(); fn?.(); } }, icon(ic), h('span', { dir: 'auto' }, label));
  const live = hasCachedVideo(e);
  sh.body.append(h('div', { class: 'dest-list' },
    e.videoWhere ? row('check', t('capVideoSavedAt', { where: `⁨${e.videoWhere}⁩` }), null, 'video-where') : null,
    live ? row('download', isPcNow() ? t('capVideoSavePc') : t('capVideoSave'), () => void saveVideo(epId).then(after), 'video-save') : row('info', t('capVideoGone'), null, 'video-gone'),
    live ? row('trash', t('capVideoDelete', { size: '' }).replace(/\s·\s*$/, ''), () => void deleteCachedVideo(epId, true, after), 'video-delete') : null));
}
