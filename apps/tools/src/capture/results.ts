// Capture — an episode's results: what its runs saved, the stills FIRST (each with its time), then the grids and the
// GIFs; a click opens the large view; each picture's menu: another from this scene, a frame earlier or later, pin
// (kept by «Pick again»), remove, open, its folder (a computer) or share (a phone); several chosen: save them
// elsewhere, delete them, make a grid of them. Under them the scene map. Shown under the episode (by default) or in
// a side panel (a computer) / a sheet (a phone).
import { h, icon, iconButton, openSheet, toast, onLongPress } from '../ui/dom';
import { t, countLabel, countNum, getLang } from '../i18n';
import { getLib, onLib, setLib } from './live';
import { findEp, setPinned, uniqueResults, type LibItem, type LibBatch } from './library';
import { itemUrl, swapItem, nudgeItem, pickAgain, deleteItems, openItem, showFolder, shareItems, isWeb, dirOf } from './ops';
import { selectionBar } from './selbar';
import { saveSelection } from './saveTo';
import { timeLabel } from './job';
import { captureIO } from './io';
import { openViewer, confirmDelete } from './viewer';
import { isUnsaved, markOf } from './keep';
import { autoSaveSwitch, afterSaveRow } from './keepui';
import { progressView } from '../ui/progress';

const isPc = () => document.documentElement.classList.contains('pc');
const num = (n: number): string => (getLang() === 'ar' ? countNum(n) : String(n));

export function resultsPane(epId: string, o: { side: boolean; onClose?(): void }): HTMLElement & { dispose(): void } {
  let selecting = false; const picked = new Set<string>(); let busy = ''; let mapOpen = false; let anchor = ''; let justSaved = false;
  const status = h('div', { class: 'cap-res-status', role: 'status', 'aria-live': 'polite' });
  // (Tools 0.25.1: a save's progress — files and bytes — on the app's own bar.)
  const savePv = progressView(t('capSaveTo'), 'cap-save-prog');
  // (Tools 0.25.1: a save's outcome said on a line of the results — a floating toast lay over their controls on a phone.)
  const noteBox = h('div', { class: 'cap-res-note', role: 'status', 'aria-live': 'polite', hidden: true }); let noteT = 0;
  const note = (msg: string, kind: 'info' | 'error', ms: number, action?: { label: string; run: () => void }) => {
    clearTimeout(noteT); noteBox.hidden = false; noteBox.classList.toggle('error', kind === 'error');
    noteBox.replaceChildren(...[icon(kind === 'error' ? 'alert' : 'check'), h('span', { class: 'grow', dir: 'auto' }, msg), action ? h('button', { type: 'button', class: 'btn tonal small toast-act', onclick: () => action.run() }, action.label) : null].filter((x): x is NonNullable<typeof x> => !!x));
    noteT = window.setTimeout(() => { noteBox.hidden = true; noteBox.replaceChildren(); }, Math.max(ms, 6000));
  };
  const tiles = h('div', { class: 'cap-res-body' });
  const mapBox = h('div', { class: 'cap-map-box' });
  const root = h('section', { class: 'cap-results' + (o.side ? ' side' : ''), 'data-ep': epId, 'aria-label': t('capResults') }) as HTMLElement & { dispose(): void };
  const urlCache = new Map<string, Promise<string | null>>();
  // (Keyed by the file's path AND when it was made: a picture made again under the same name — names without the
  // time — must not be shown from the old one's address.)
  const url = (p: string, at = 0) => { const k = `${p}|${at}`; let u = urlCache.get(k); if (!u) { u = itemUrl(p).then((x) => (x && /^https?:/.test(x) && at ? `${x}${x.includes('?') ? '&' : '?'}v=${at}` : x)); urlCache.set(k, u); } return u; };
  let mapCtl: { dispose(): void; picks(times: number[]): void } | null = null;

  const run = async (label: string, fn: () => Promise<unknown>) => {
    if (busy) return; busy = label; draw();
    try { await fn(); } catch (e) { toast(t('capFailed', { why: String((e as Error)?.message ?? e).slice(0, 160) }), 'error', 5000); } finally { busy = ''; draw(); }
  };
  // («Pick again» for the batch, or for one picture: fresh moments; told plainly when none is left — Tools 0.24.4.)
  const again = (batchId: string, only?: string[]) => run(t('capPickAgain'), async () => {
    const rep = await pickAgain(epId, batchId, (d, n) => { status.textContent = t('capRemaking', { n: `${num(d)}/${num(n)}` }); }, only); status.textContent = '';
    if (rep.stale) toast(t('capNoFreshLeft'), 'info', 5000);
  });
  const batchOf = (path: string) => findEp(getLib(), epId)?.batches.find((b) => b.items.some((x) => x.path === path))?.id;
  const menu = (it: LibItem, ev?: Event) => {
    const sh = openSheet(it.name, t('close'), { stack: true, at: ev });
    const act = (ic: string, label: string, fn: () => void, off = false) => { const b = h('button', { type: 'button', class: 'dest-row cap-menu-row', disabled: off, onclick: () => { sh.close(); fn(); } }, icon(ic), h('span', null, label)); return b; };
    const still = it.kind === 'still' && it.t !== undefined;
    sh.body.append(h('div', { class: 'dest-list' },
      ...(still ? [act('shuffle', t('capSwap'), () => void run(t('capSwap'), async () => { if (!(await swapItem(it.path))) toast(t('capSwapNone')); })),
        act('rewind', t('capEarlier1f'), () => void run(t('capEarlier1f'), () => nudgeItem(it.path, -1))), act('fastForward', t('capLater1f'), () => void run(t('capLater1f'), () => nudgeItem(it.path, 1))),
        act('pin', it.pinned ? t('capUnpin') : t('capPin'), () => setLib(setPinned(getLib(), it.path, !it.pinned)))] : []),
      ...(it.kind === 'still' || (it.kind === 'gif' && it.t !== undefined && it.end !== undefined) ? [act('refresh', t('capReroll'), () => { const b = batchOf(it.path); if (b) void again(b, [it.path]); }, !!it.pinned)] : []),
      ...(it.kind === 'gif' && it.t !== undefined ? [act('pin', it.pinned ? t('capUnpin') : t('capPin'), () => setLib(setPinned(getLib(), it.path, !it.pinned)))] : []),
      ...(isWeb(it.path) ? [] : [act('external', t('capOpenFile'), () => void openItem(it.path)), isPc() ? act('folder', t('capShowFolder'), () => void showFolder(it.path)) : act('share', t('share'), () => void shareItems([it.path]))]),
      act('trash', t('capRemove'), () => void (async () => { if (await confirmDelete(1)) await deleteItems([it.path]); })())));
  };
  const tile = (it: LibItem, list: LibItem[]) => {
    const im = (it.kind === 'clip' ? h('video', { muted: true, preload: 'metadata', playsinline: true }) : h('img', { alt: '', loading: 'lazy' })) as HTMLImageElement; void url(it.path, it.at).then((u) => { if (u) im.src = it.kind === 'clip' ? `${u}#t=0.1` : u; });
    const on = picked.has(it.path); const mk = markOf(it);
    const b = h('button', { type: 'button', class: 'cap-rtile' + (it.pinned ? ' pinned' : ''), 'data-kind': it.kind, 'data-path': it.path, 'aria-pressed': selecting ? String(on) : null, 'aria-label': `${it.name}${it.t !== undefined ? ` — ${timeLabel(it.t)}` : ''}`,
      onclick: (e: MouseEvent) => {
        // (Tools 0.25.1, a computer: Ctrl/⌘-click starts or changes a selection, Shift-click takes the run from the last one.)
        const pc = isPc(); if (pc && !selecting && (e.ctrlKey || e.metaKey || e.shiftKey)) { selecting = true; picked.clear(); }
        if (selecting) {
          if (pc && e.shiftKey && anchor && order().includes(anchor)) { const xs = order(); const a = xs.indexOf(anchor), b = xs.indexOf(it.path); for (const p of xs.slice(Math.min(a, b), Math.max(a, b) + 1)) picked.add(p); }
          else if (picked.has(it.path)) picked.delete(it.path); else picked.add(it.path);
          anchor = it.path; draw(); return;
        }
        const xs = list; openViewer(xs.map((x) => ({ path: x.path, name: x.name, kind: x.kind, t: x.t, end: x.end })), xs.indexOf(it)); } },
      im, it.kind === 'clip' ? h('span', { class: 'cap-clipmark', 'aria-hidden': 'true' }, icon('play')) : null, it.t !== undefined ? h('span', { class: 'cap-time', dir: 'ltr' }, timeLabel(it.t)) : h('span', { class: 'cap-time' }, it.kind === 'grid' ? t('capGrid') : 'GIF'),
      it.pinned ? h('span', { class: 'cap-pinmark', 'aria-hidden': 'true' }, icon('pin')) : null, selecting && (on || !isPc()) ? h('span', { class: 'cap-selmark' + (on ? ' on' : ''), 'aria-hidden': 'true' }, icon(on ? 'check' : 'circle')) : null,
      // (Tools 0.25.1: whether it is only in the app or saved.)
      h('span', { class: `cap-keepmark ${mk}`, 'data-keep': mk, title: mk === 'unsaved' ? t('capUnsavedMark') : t('capSavedMark') }, icon(mk === 'unsaved' ? 'cloud' : 'check')));
    b.setAttribute('aria-label', `${b.getAttribute('aria-label')} — ${mk === 'unsaved' ? t('capUnsavedMark') : t('capSavedMark')}`); b.dataset.keep = mk;
    b.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!selecting && isPc()) menu(it, e); });
    // (Tools 0.25.1: tap-and-hold starts a selection with this one; its menu stays on «⋯».)
    onLongPress(b, (e) => { if (selecting) return; if (isPc()) { menu(it, e); return; } selecting = true; picked.clear(); picked.add(it.path); anchor = it.path; draw(); });
    const more = iconButton('more', t('capItemMenu'), (e) => { e.stopPropagation(); menu(it, e); }); more.classList.add('cap-rtile-more');
    return h('div', { class: 'cap-rtile-wrap' }, b, selecting ? null : more);
  };
  const group = (label: string, xs: LibItem[], kind: string) => (xs.length ? h('div', { class: 'cap-res-group', 'data-group': kind }, h('h4', null, label, ' ', h('small', { class: 'src' }, countLabel(xs.length))), h('div', { class: 'cap-res-tiles' }, ...xs.map((x) => tile(x, xs)))) : null);

  let shown: string[] = []; const order = () => shown;
  /** «Save all»: every result of the episode not saved yet, to the place the user picks. */
  const saveAll = (paths: string[]) => run(t('capSaveAll'), async () => { const r = await saveSelection(paths, (x) => { status.textContent = x; }, undefined, savePv, { note }); if (r?.saved) justSaved = true; });
  function draw(): void {
    const ep = findEp(getLib(), epId); if (!ep) { root.replaceChildren(h('p', { class: 'hint' }, t('capGone'))); return; }
    const batches = ep.batches.filter((b) => !b.all); const latest: LibBatch | undefined = batches[0];
    const items = uniqueResults(batches.flatMap((b) => b.items)); for (const p of [...picked]) if (!items.some((x) => x.path === p)) picked.delete(p);
    shown = [...items.filter((x) => x.kind === 'still'), ...items.filter((x) => x.kind === 'grid'), ...items.filter((x) => x.kind === 'gif'), ...items.filter((x) => x.kind === 'clip')].map((x) => x.path);
    const unsaved = items.filter(isUnsaved); const hasWork = items.some((x) => x.work);
    const stills = items.filter((x) => x.kind === 'still'), grids = items.filter((x) => x.kind === 'grid'), gifs = items.filter((x) => x.kind === 'gif'), clips = items.filter((x) => x.kind === 'clip');
    const allB = ep.batches.filter((b) => b.all);
    const head = h('div', { class: 'cap-res-head' }, h('h3', { class: 'grow', dir: 'auto' }, o.side ? ep.name : t('capResults')), o.onClose ? iconButton('close', t('close'), () => o.onClose?.()) : null);
    const selItems = items.filter((x) => picked.has(x.path)); const selPics = selItems.filter((x) => x.kind !== 'gif' && x.kind !== 'clip'); const selStills = selItems.filter((x) => x.kind === 'still');
    const acts = selecting
      ? selectionBar({ count: t('capSelected', { n: num(picked.size) }), onDone: () => { selecting = false; picked.clear(); draw(); },
        actions: [
          { key: 'save', icon: 'download', wide: true, label: io0() ? t('capSaveZip') : t('capSaveSelected', { n: num(picked.size) }), disabled: !picked.size || !!busy, run: () => void run(t('capSaveTo'), async () => { const r = await saveSelection([...picked], (x) => { status.textContent = x; }, undefined, savePv, { note }); if (r?.saved) justSaved = true; }) },
          { key: 'make-grid', icon: 'grid', label: t('capMakeGrid'), disabled: !selPics.length, run: () => void (async () => { const { openGridTool } = await import('./gridtool'); openGridTool({ items: selPics.map((x) => ({ path: x.path, name: x.name, t: x.t })), header: (await import('./grid')).headerLine({ ...(await import('./naming')).parseEpisode(ep.name), width: ep.info?.width, height: ep.info?.height, duration: ep.info?.duration, file: ep.name }), name: ep.name.replace(/\.[^.]+$/, ''), dir: selPics[0] && !isWeb(selPics[0].path) && !selPics[0].work ? dirOf(selPics[0].path) : undefined }); })() },
          // (Tools 0.24: «Frames → GIF» from the stills chosen — framesGif.ts.)
          ...(io0() ? [] : [{ key: 'make-gif', icon: 'images', label: t('framesGifMake'), disabled: selStills.length < 2, run: () => void (async () => { const { openFramesGif } = await import('./framesGif'); openFramesGif({ items: selStills.map((x) => ({ path: x.path, name: x.name, t: x.t })), epId, name: ep.name.replace(/\.[^.]+$/, ''), dir: selStills[0] && !isWeb(selStills[0].path) ? dirOf(selStills[0].path) : undefined }); })() }])],
        del: { disabled: !picked.size || !!busy, run: () => void (async () => { const ps = [...picked]; if (await confirmDelete(ps.length)) { await deleteItems(ps); picked.clear(); draw(); } })() } })
      : resActs(latest, items, unsaved.map((x) => x.path), hasWork);
    const body: (HTMLElement | null)[] = [
      group(t('capStills'), stills, 'stills'), group(t('capGrids'), grids, 'grids'), group(t('capGifs'), gifs, 'gifs'), group(t('capClips'), clips, 'clips'),
      ...allB.map((b) => h('div', { class: 'cap-res-all' }, icon('images'), h('span', { class: 'grow' }, t('capAllBatch', { n: countLabel(b.count ?? 0) })),
        h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'all-gif', onclick: () => void (async () => { const F = await import('./framesGif'); const xs = await F.batchFrames(b.dir, F.FRAMES_MAX + 1); if (xs.length < 2) { toast(t('framesGifNone'), 'error'); return; } F.openFramesGif({ items: xs.slice(0, F.FRAMES_MAX), epId, name: ep.name.replace(/\.[^.]+$/, ''), dir: dirOf(b.dir) || undefined, truncated: xs.length > F.FRAMES_MAX }); })() }, icon('images'), h('span', null, t('framesGifMake'))),
        isPc() ? h('button', { type: 'button', class: 'btn tonal small', onclick: () => void captureIO().open(b.dir).catch(() => undefined) }, icon('folder'), h('span', null, t('openFolder'))) : null)),
      !items.length && !allB.length ? h('p', { class: 'hint' }, t('capNoResults')) : null];
    tiles.replaceChildren(...body.filter((x): x is HTMLElement => !!x));
    if (busy) status.textContent = status.textContent || t('capWorking', { what: busy }); else if (!/\//.test(status.textContent ?? '')) status.textContent = '';
    const map = h('details', { class: 'cap-map', open: mapOpen, ontoggle: (e: Event) => { mapOpen = (e.target as HTMLDetailsElement).open; if (mapOpen) void openMap(); } }, h('summary', null, icon('chart'), h('span', null, t('capSceneMap'))), mapBox);
    // (The thumbnails first, right under the episode's own line: what was asked for is seen without scrolling.)
    // (Tools 0.25.1: once something was saved, the cached video can go — and the cache.)
    const afterRow = justSaved && !selecting ? afterSaveRow(epId, () => draw()) : null;
    root.replaceChildren(head, tiles, status, savePv.el, noteBox, ...(afterRow ? [afterRow] : []), acts, ...(ep.state === 'download' ? [] : [map]));
    mapCtl?.picks(stills.map((x) => x.t ?? 0));
  }
  const io0 = () => captureIO().kind === 'web';
  /** The results' actions (Tools 0.25.1). A computer: one toolbar — «Pick again», «Save all · n», «Select», the auto-save
   *  switch. A phone: a bottom bar of two equal buttons — «Save all · n» and «Select» —, then «Pick again» on its
   *  line and the switch. «Save all» shows when the episode has results made in the app. */
  const resActs = (latest: LibBatch | undefined, items: LibItem[], unsaved: string[], hasWork: boolean): HTMLElement => {
    const again0 = h('button', { type: 'button', class: 'btn tonal', 'data-act': 'pick-again', disabled: !!busy || !latest || !latest.items.some((x) => (x.kind === 'still' || x.kind === 'gif') && !x.pinned), onclick: () => void again(latest!.id) }, icon('shuffle'), h('span', null, t('capPickAgain')));
    const all = hasWork || unsaved.length ? h('button', { type: 'button', class: 'btn primary', 'data-act': 'save-all', disabled: !!busy || !unsaved.length, onclick: () => void saveAll(unsaved) }, icon('download'), h('span', null, t('capSaveAllN', { n: num(unsaved.length) }))) : null;
    const sel = h('button', { type: 'button', class: 'btn tonal', 'data-act': 'select', disabled: !items.length, onclick: () => { selecting = true; picked.clear(); draw(); } }, icon('check'), h('span', null, t('capSelect')));
    const sw = autoSaveSwitch(() => draw(), true);
    if (isPc()) return h('div', { class: 'cap-res-acts pc', role: 'toolbar', 'aria-label': t('capResults') }, again0, all, sel, sw);
    // (The bar first: held above the bottom navigation while the pictures scroll, it never lies over «Pick again».)
    return h('div', { class: 'cap-res-acts phone' }, h('div', { class: 'cap-res-savebar', 'data-n': all ? '2' : '1' }, all, sel),
      h('div', { class: 'cap-res-again' }, again0), sw);
  };
  const openMap = async () => {
    if (mapCtl) return; mapBox.replaceChildren(h('p', { class: 'hint' }, t('capPhaseScan')));
    const { sceneMap } = await import('./mapview'); mapCtl = sceneMap(epId, mapBox, { onPicked: () => draw() });
    const ep = findEp(getLib(), epId); mapCtl.picks((ep?.batches ?? []).flatMap((b) => b.items).filter((x) => x.kind === 'still').map((x) => x.t ?? 0));
  };
  const off = onLib(() => { if (root.isConnected) draw(); });
  root.dispose = () => { off(); mapCtl?.dispose(); };
  draw();
  return root;
}
