// A download's own menu and the sheets the downloads page opens (remove, a new link, another folder, the list as a
// file and back, the numbers): fetched on the first tap that opens one — none is on the first screen (views/downloads.ts).
import { h, icon, iconButton, toast, openSheet } from '../ui/dom';
import { t, formatBytes, localDigits, countNum } from '../i18n';
import { getEngine, displayName, mainFilePath } from '../engine';
import { canShareFiles, shareFiles } from '../ui/shareMany';
import { exportList, importList, stats } from '../downloads/extras';
import type { Task } from '../engine/types';
import { navigate } from '../router';
import { getSettings } from '../settings';
import { ktPlugin } from '../native';
import { canArchive, isArchiveName } from '../archiveNames';
import { updateSettings } from '../settings';
import { dlPrefs, showRoute } from './downloadsOptions';
import { offerUndo } from '../ui/undo';
import { removeWithUndo } from './downloads';

/** A fresh link for a download whose link ran out: the same file, gone on from where it stopped. */
/** A download's own menu (its row's ⋮, a computer's right-click, and the ⋮ of its page, DL1-A): `o.details` adds
 *  «Details» (not on the page itself); `o.leave` runs after it is removed (the page closed). */
export function openTaskMenu(x: Task, at?: Event, o: { details?: () => void; leave?: () => void } = {}): void {
  const sh = openSheet(displayName(x), t('close'), { at });
  const eng = getEngine();
  const row = (ic: string, label: string, fn: () => void) => sh.body.append(h('button', { type: 'button', class: 'dest-row', onclick: () => { sh.close(); fn(); } }, icon(ic), h('span', { class: 'grow' }, label)));
  if (o.details) row('info', t('details'), o.details);
  { const go = showRoute(x.meta); if (go) row('tv', t('dlGoToShow'), () => navigate(go)); }
  if (x.state === 'done' && eng.open) { row('external', t('open'), () => void eng.open!(x.id).catch((er) => toast(String(er.message ?? er) === 'notFound' ? t('fileGone') : String(er.message ?? er), 'error'))); row('folder', t('showInFolder'), () => void import('./folder').then((m) => m.showInFolder(x))); if (canShareFiles() && mainFilePath(x)) row('share', t('share'), () => void shareFiles([mainFilePath(x)]).catch((er) => toast(String(er.message ?? er), 'error'))); if (eng.rename) row('pen', t('rename'), () => void import('./folder').then((m) => m.renameSheet(x))); }
  if (x.state === 'done' && x.kind !== 'torrent' && canArchive() && isArchiveName(displayName(x)) && x.dir && !x.dir.startsWith('content:')) row('archive', t('extract'), async () => { if (!getSettings().addons.includes('archives')) { const { needAddon } = await import('../addons/need'); if (!(await needAddon('archives', t('addonWhyArchives')))) return; } void import('./extract').then((m) => m.extractSheet(`${x.dir.replace(/[\\/]$/, '')}/${x.name}`)); });
  if (x.state === 'done' && x.kind !== 'torrent' && canArchive() && isArchiveName(displayName(x)) && x.dir && !x.dir.startsWith('content:')) row('folder', t('archiveBrowse'), () => void import('./archiveBrowse').then((m) => m.browseArchive(`${x.dir.replace(/[\\/]$/, '')}/${x.name}`)));
  // (An app among what came — a plain download, or a torrent's files —: installed from here; several, one row each.)
  if (x.state === 'done' && x.dir && !x.dir.startsWith('content:')) {
    const base = x.dir.replace(/[\\/]$/, '');
    const apps = x.kind === 'torrent' ? x.files.filter((f) => /\.(apk|apks|xapk|apkm)$/i.test(f.path)).map((f) => ({ path: `${base}/${f.path}`, name: f.path.split('/').pop() ?? f.path })) : /\.(apk|apks|xapk|apkm)$/i.test(displayName(x)) ? [{ path: `${base}/${displayName(x)}`, name: displayName(x) }] : [];
    if (apps.length) void import('./apk').then((m) => { if (!m.canInstallApps()) return; const at = sh.body.children[1] ?? null; for (const a of apps.slice(0, 8)) sh.body.insertBefore(h('button', { type: 'button', class: 'dest-row', onclick: () => { sh.close(); void m.installSheet(a.path); } }, icon('apps'), h('span', { class: 'name' }, apps.length > 1 ? `${t('installApp')} · ${a.name}` : t('installApp'))), at); });
  }
  // (An iOS app among what came: looked into, and handed to the iPhone's installer.)
  if (x.state === 'done' && (x.kind !== 'torrent' ? /\.ipa$/i.test(displayName(x)) : x.files.some((f) => /\.ipa$/i.test(f.path)))) {
    const f = x.kind === 'torrent' ? x.files.find((g) => /\.ipa$/i.test(g.path)) : undefined; const rel = f ? f.path : displayName(x);
    row('apps', t('ipaTitle'), () => void (async () => {
      let file: Blob | undefined;
      try { if (x.dir && !x.dir.startsWith('content:')) { const { localFileUrl } = await import('../player/files'); const { localPathOf } = await import('../engine/localPath'); const lp = f ? localPathOf(x, f.index) : `${x.dir.replace(/[\\/]$/, '')}/${rel}`; const u = lp ? await localFileUrl(lp) : null; if (u) file = await (await fetch(u)).blob(); } } catch { /* the link alone */ }
      const m = await import('./ipa'); await m.ipaSheet({ file, url: x.source.url, name: rel.split('/').pop() });
    })());
  }
  if (x.state === 'done' && x.dir && !x.dir.startsWith('content:') && x.kind !== 'torrent') { const fp = x.kind === 'video' ? mainFilePath(x) : `${x.dir.replace(/[\\/]$/, '')}/${displayName(x)}`; void import('./convert').then((m) => { const k = m.kindOf(fp); const at = sh.body.children[2] ?? null; if (m.canConvert() && k) { sh.body.insertBefore(h('button', { type: 'button', class: 'dest-row', onclick: () => { sh.close(); void m.convertSheet(fp, 'convert'); } }, icon('convert'), h('span', { class: 'name' }, t('convertTitle'))), at); if (k !== 'image' || true) sh.body.insertBefore(h('button', { type: 'button', class: 'dest-row', onclick: () => { sh.close(); void m.convertSheet(fp, 'shrink'); } }, icon('archive'), h('span', { class: 'name' }, t('shrinkTitle'))), at); } }); row('check', t('verifyTitle'), () => void import('../downloads/prism').then((m) => m.verifySheet(fp))); }
  if (x.source.magnet) row('copy', t('copyMagnet'), () => void navigator.clipboard?.writeText(x.source.magnet!).then(() => toast(t('copied'))));
  if (x.source.url) row('copy', t('copyLink'), () => void navigator.clipboard?.writeText(x.source.url!).then(() => toast(t('copied'))));
  if (eng.move && (x.state === 'queued' || x.state === 'paused' || (x.state === 'downloading' && eng.id === 'native'))) {
    // (undo-redo) Moving in the queue shows the list in queue order; that change of sort is said, with an Undo that puts the
    // sort back as it was. (The move itself is not offered back: the engine's queue may hold more than the list shows,
    // so the step back could not be promised exact — the arrows here are its way back.)
    const mv = (how: -2 | -1 | 1 | 2) => () => { const st = getSettings(); if (st.sort !== 'queue') { const was = { sort: st.sort, dl: { ...dlPrefs() } }; const toQueue = () => updateSettings({ sort: 'queue', dl: { ...was.dl, desc: false } }); toQueue(); offerUndo(t('sortedQueue'), () => updateSettings({ sort: was.sort, dl: { ...was.dl } }), toQueue); } void eng.move!(x.id, how).catch((er) => toast(String(er.message ?? er), 'error')); };
    sh.body.append(h('div', { class: 'move-row' }, h('span', { class: 'grow' }, t('queuePlace')), iconButton('top', t('moveTop'), mv(-2)), iconButton('up', t('moveUp'), mv(-1)), iconButton('down', t('moveDown'), mv(1)), iconButton('bottom', t('moveBottom'), mv(2))));
  }
  if (x.kind === 'http' && x.state === 'failed' && x.source.url) void import('../browser').then((m) => { if (m.canBrowse()) row('globe', t('openInBrowser'), () => m.openBrowser(x.source.url!)); });
  if (x.kind === 'http' && x.state !== 'done' && eng.setUrl) row('link', t('newUrl'), () => newUrlSheet(x));
  if ((x.kind === 'http' && x.source.url) || (x.kind === 'torrent' && x.source.magnet)) { if (x.state === 'done' || x.state === 'failed' || x.state === 'seeding') row('refresh', t('redownload'), () => { if (!confirm(t('confirmRedownload', { name: displayName(x) }))) return; void (async () => { await eng.remove(x.id, true); await eng.add({ source: x.source, dir: x.dir, name: x.kind === 'http' ? displayName(x) : undefined, meta: x.meta }); toast(t('taskAdded', { name: displayName(x) })); })().catch((er) => toast(String(er.message ?? er), 'error')); }); }
  sh.actions.append(h('button', { type: 'button', class: 'btn tonal danger', onclick: () => { sh.close(); removeSheet([x], o.leave); } }, icon('trash'), t('removeTask')));
}
export function newUrlSheet(x: Task): void {
  const sh = openSheet(t('newUrl'), t('close'));
  const input = h('input', { type: 'url', dir: 'ltr', class: 'wide-input', value: '', placeholder: x.source.url ?? 'https://', autocomplete: 'off' }) as HTMLInputElement;
  const go = h('button', { type: 'button', class: 'btn primary' }, icon('link'), t('newUrlSet')) as HTMLButtonElement;
  go.addEventListener('click', () => {
    const v = input.value.trim(); if (!/^https?:\/\/\S+$/i.test(v)) { toast(t('invalidLink'), 'error'); input.focus(); return; }
    go.disabled = true; void getEngine().setUrl!(x.id, v).then(() => { toast(t('newUrlSet')); sh.close(); }).catch((e) => { go.disabled = false; toast(String((e as Error).message ?? e), 'error'); });
  });
  sh.body.append(h('p', { class: 'hint' }, t('newUrlHint')), input); sh.actions.append(go);
  setTimeout(() => input.focus(), 50);
}
/** A download whose folder cannot be written (gone, no longer allowed, full): a folder picked, and the download begun
 *  there — what was in the old place is deleted with it (it cannot go on from there). */
export async function intoAnotherFolder(x: Task): Promise<void> {
  let d: string | null = null;
  try { if (window.kurokawaTools?.pickDir) d = await window.kurokawaTools.pickDir(); else if (ktPlugin()) d = (await ktPlugin()!.pickDir()).dir; } catch (e) { toast(String((e as Error).message ?? e), 'error'); return; }
  if (!d) return; const eng = getEngine();
  try { await eng.remove(x.id, true).catch(() => eng.remove(x.id, false)); await eng.add({ source: x.source, dir: d, name: x.kind === 'http' ? displayName(x) : undefined, meta: x.meta }); toast(t('movedToFolder', { folder: d.split(/[\\/]/).filter(Boolean).pop() ?? d })); }
  catch (e) { toast(String((e as Error).message ?? e), 'error'); }
}
/** Prism's «remove the ones whose files are gone»: finished downloads whose file was deleted outside the app. */
export async function removeMissing(ts: Task[]): Promise<void> {
  const { existing } = await import('../downloads/net'); const M = await import('../downloads/missing');
  const done = ts.filter((x) => (x.state === 'done' || x.state === 'seeding') && x.dir && !x.dir.startsWith('content:'));
  const lists = done.map((x) => M.presencePaths(x, x.kind === 'torrent' ? x.name : displayName(x))); const paths = lists.flat();
  const there = paths.length ? await existing(paths) : [];
  if (!there) { toast(t('notHere'), 'error'); return; }
  const goneAt = M.goneOf(lists, there); const gone = done.filter((_, i) => goneAt[i]);
  if (!gone.length) { toast(t('noneMissing')); return; }
  removeWithUndo(gone, t('removedMissing', { n: countNum(gone.length) }));
}


/** Removing downloads, as Flud asks it: from the list only, or — the box ticked — their files deleted from the
 *  device too (what is half-downloaded as well). */
export function removeSheet(tasks: Task[], done?: () => void): void {
  if (!tasks.length) return; const eng = getEngine();
  const sh = openSheet(tasks.length === 1 ? t('removeTask') : t('removeTasksN', { n: localDigits(tasks.length) }), t('close'), { stack: true });
  const canDelete = eng.id !== 'aria2' || !getSettings().aria2.use;
  const box = h('input', { type: 'checkbox', checked: false, disabled: !canDelete }) as HTMLInputElement;
  sh.body.append(h('p', { dir: 'auto' }, tasks.length === 1 ? displayName(tasks[0]) : t('removeTasksAsk', { n: localDigits(tasks.length) })),
    h('label', { class: 'row switch-row remove-files' }, h('span', null, t('deleteFromDevice'), h('small', { class: 'src' }, t('deleteFromDeviceHint'))), box));
  // (With the files deleted: whether their titles stay in the library is a choice of its own.)
  let lib: import('./libActions').KeepPart | null = null;
  void import('./libActions').then(async (m) => { lib = await m.keepPart(tasks.flatMap((x) => m.titleOfTask(x.meta, displayName(x)))); if (!lib) return; lib.el.hidden = !box.checked; box.addEventListener('change', () => { lib!.el.hidden = !box.checked; }); sh.body.append(lib.el); }).catch(() => undefined);
  sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => sh.close() }, t('cancel')), h('button', { type: 'button', class: 'btn primary danger', onclick: async () => {
    sh.close(); let n = 0;
    // (undo-redo) From the list only: held with an Undo. With the files deleted: for good — there is no Undo for that.
    if (!box.checked) { removeWithUndo(tasks, t('tasksRemoved', { n: countNum(tasks.length) })); done?.(); return; }
    for (const x of tasks) { try { await eng.remove(x.id, box.checked); n++; } catch (er) { toast(String((er as Error).message ?? er), 'error'); } }
    toast(box.checked ? t('removedWithFiles', { n: localDigits(n) }) : t('tasksRemoved', { n: countNum(n) })); if (n) lib?.done(); done?.();
  } }, icon('trash'), t('remove')));
}

/** The list as a file (links, magnets, names, folders, notes): saved where the platform saves files. */
export async function exportListFile(tasks: Task[]): Promise<void> {
  const text = JSON.stringify(exportList(tasks), null, 1); const name = `kurokawa-downloads-${new Date().toISOString().slice(0, 10)}.json`;
  try { const { saveText } = await import('../native'); await saveText(name, text, 'application/json'); toast(t('exportedList', { n: countNum(tasks.length) })); }
  catch { try { await navigator.clipboard.writeText(text); toast(t('copied')); } catch (e) { toast(String((e as Error).message ?? e), 'error'); } }
}
/** A list brought back: a file of the app's, or links pasted (one a line); those already here skipped. */
export function importListSheet(tasks: Task[]): void {
  const sh = openSheet(t('importList'), t('close'));
  const area = h('textarea', { class: 'text-input', rows: '6', dir: 'ltr', placeholder: t('importListHint') }) as HTMLTextAreaElement;
  const fin = h('input', { type: 'checkbox' }) as HTMLInputElement;
  const file = h('input', { type: 'file', accept: '.json,.txt', hidden: true, onchange: async () => { const f = file.files?.[0]; if (f) area.value = await f.text(); } }) as HTMLInputElement;
  sh.body.append(area, h('div', { class: 'row-actions' }, file, h('button', { type: 'button', class: 'btn tonal small', onclick: () => file.click() }, icon('folder'), t('importFromFile'))), h('label', { class: 'row switch-row' }, h('span', null, t('importFinishedToo')), fin));
  sh.actions.append(h('button', { type: 'button', class: 'btn primary', onclick: async () => { if (!area.value.trim()) return; const r = await importList(area.value, { finishedToo: fin.checked }, tasks); sh.close(); toast(t('importedList', { added: countNum(r.added), skipped: localDigits(r.skipped) })); } }, icon('download'), t('importList')));
}
/** What the app has fetched: in the list now, and since it was installed. */
export function statsSheet(tasks: Task[]): void {
  const sh = openSheet(t('dlStats'), t('close')); const s = stats();
  const by = (f: (x: Task) => boolean) => tasks.filter(f).length; const size = tasks.reduce((n, x) => n + (x.state === 'done' || x.state === 'seeding' ? x.total || x.done : x.done), 0);
  const rows: [string, string][] = [[t('statsAllTime'), `${countNum(s.files)} · ${formatBytes(s.bytes)}`], [t('statsSince'), new Date(s.since).toLocaleDateString(document.documentElement.lang || undefined)],
    [t('statsInList'), countNum(tasks.length)], [t('filterDone'), localDigits(by((x) => x.state === 'done' || x.state === 'seeding'))], [t('filterActive'), localDigits(by((x) => ['downloading', 'metadata', 'checking', 'queued', 'paused'].includes(x.state)))], [t('filterFailed'), localDigits(by((x) => x.state === 'failed'))],
    [t('statsTorrents'), localDigits(by((x) => x.kind === 'torrent'))], [t('statsOnDisk'), formatBytes(size)]];
  const list = h('div', { class: 'info-list' }, ...rows.map(([k, v]) => h('div', { class: 'row' }, h('span', null, k), h('b', { dir: 'auto' }, v))));
  sh.body.append(list);
  // (The storage panel: what the deduplication index knows — files hashed, links made, bytes saved, what is still on disk.)
  const p = ktPlugin() as unknown as { dedupeStats?(): Promise<{ hashed: number; links: number; saved: number; present: number; bytes: number }> } | null;
  if (p?.dedupeStats) void p.dedupeStats().then((d) => { const more: [string, string][] = [[t('statsHashed'), countNum(d.hashed)], [t('statsLinked'), `${countNum(d.links)} · ${formatBytes(d.saved)}`], [t('statsIndexed'), `${countNum(d.present)} · ${formatBytes(d.bytes)}`]]; list.append(h('div', { class: 'files-sec' }, t('statsStorage')), ...more.map(([k, v]) => h('div', { class: 'row' }, h('span', null, k), h('b', { dir: 'auto' }, v)))); if (!getSettings().dedupe) list.append(h('p', { class: 'hint' }, t('dedupeOffHint'))); }).catch(() => undefined);
}
