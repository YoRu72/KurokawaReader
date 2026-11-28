// Capture — an episode's results: what its runs saved, the stills FIRST (each with its time), then the grids and the
// GIFs; a click opens the large view; each picture's menu: another from this scene, a frame earlier or later, pin
// (kept by «Pick again»), remove, open, its folder (a computer) or share (a phone); several chosen: save them
// elsewhere, delete them, make a grid of them. Under them the scene map. Shown under the episode (by default) or in
// a side panel (a computer) / a sheet (a phone).
import { h, icon, iconButton, openSheet, toast, onLongPress } from '../ui/dom';
import { t, countLabel, countNum, getLang } from '../i18n';
import { getLib, onLib, setLib } from './live';
import { findEp, setPinned, type LibItem, type LibBatch } from './library';
import { itemUrl, swapItem, nudgeItem, pickAgain, deleteItems, openItem, showFolder, shareItems, saveItemsTo, isWeb, dirOf } from './ops';
import { timeLabel } from './job';
import { captureIO } from './io';
import { openViewer, confirmDelete } from './viewer';

const isPc = () => document.documentElement.classList.contains('pc');
const num = (n: number): string => (getLang() === 'ar' ? countNum(n) : String(n));

export function resultsPane(epId: string, o: { side: boolean; onClose?(): void }): HTMLElement & { dispose(): void } {
  let selecting = false; const picked = new Set<string>(); let busy = ''; let mapOpen = false;
  const status = h('div', { class: 'cap-res-status', role: 'status', 'aria-live': 'polite' });
  const tiles = h('div', { class: 'cap-res-body' });
  const mapBox = h('div', { class: 'cap-map-box' });
  const root = h('section', { class: 'cap-results' + (o.side ? ' side' : ''), 'data-ep': epId, 'aria-label': t('capResults') }) as HTMLElement & { dispose(): void };
  const urlCache = new Map<string, Promise<string | null>>();
  const url = (p: string) => { let u = urlCache.get(p); if (!u) { u = itemUrl(p); urlCache.set(p, u); } return u; };
  let mapCtl: { dispose(): void; picks(times: number[]): void } | null = null;

  const run = async (label: string, fn: () => Promise<unknown>) => {
    if (busy) return; busy = label; draw();
    try { await fn(); } catch (e) { toast(t('capFailed', { why: String((e as Error)?.message ?? e).slice(0, 160) }), 'error', 5000); } finally { busy = ''; draw(); }
  };
  const menu = (it: LibItem, ev?: Event) => {
    const sh = openSheet(it.name, t('close'), { stack: true, at: ev });
    const act = (ic: string, label: string, fn: () => void, off = false) => { const b = h('button', { type: 'button', class: 'dest-row cap-menu-row', disabled: off, onclick: () => { sh.close(); fn(); } }, icon(ic), h('span', null, label)); return b; };
    const still = it.kind === 'still' && it.t !== undefined;
    sh.body.append(h('div', { class: 'dest-list' },
      ...(still ? [act('shuffle', t('capSwap'), () => void run(t('capSwap'), async () => { if (!(await swapItem(it.path))) toast(t('capSwapNone')); })),
        act('rewind', t('capEarlier1f'), () => void run(t('capEarlier1f'), () => nudgeItem(it.path, -1))), act('fastForward', t('capLater1f'), () => void run(t('capLater1f'), () => nudgeItem(it.path, 1))),
        act('pin', it.pinned ? t('capUnpin') : t('capPin'), () => setLib(setPinned(getLib(), it.path, !it.pinned)))] : []),
      ...(isWeb(it.path) ? [] : [act('external', t('capOpenFile'), () => void openItem(it.path)), isPc() ? act('folder', t('capShowFolder'), () => void showFolder(it.path)) : act('share', t('share'), () => void shareItems([it.path]))]),
      act('trash', t('capRemove'), () => void (async () => { if (await confirmDelete(1)) await deleteItems([it.path]); })())));
  };
  const tile = (it: LibItem, list: LibItem[]) => {
    const im = (it.kind === 'clip' ? h('video', { muted: true, preload: 'metadata', playsinline: true }) : h('img', { alt: '', loading: 'lazy' })) as HTMLImageElement; void url(it.path).then((u) => { if (u) im.src = it.kind === 'clip' ? `${u}#t=0.1` : u; });
    const on = picked.has(it.path);
    const b = h('button', { type: 'button', class: 'cap-rtile' + (it.pinned ? ' pinned' : ''), 'data-kind': it.kind, 'data-path': it.path, 'aria-pressed': selecting ? String(on) : null, 'aria-label': `${it.name}${it.t !== undefined ? ` — ${timeLabel(it.t)}` : ''}`,
      onclick: () => { if (selecting) { if (picked.has(it.path)) picked.delete(it.path); else picked.add(it.path); draw(); return; } const xs = list; openViewer(xs.map((x) => ({ path: x.path, name: x.name, kind: x.kind, t: x.t, end: x.end })), xs.indexOf(it)); } },
      im, it.kind === 'clip' ? h('span', { class: 'cap-clipmark', 'aria-hidden': 'true' }, icon('play')) : null, it.t !== undefined ? h('span', { class: 'cap-time', dir: 'ltr' }, timeLabel(it.t)) : h('span', { class: 'cap-time' }, it.kind === 'grid' ? t('capGrid') : 'GIF'),
      it.pinned ? h('span', { class: 'cap-pinmark', 'aria-hidden': 'true' }, icon('pin')) : null, selecting ? h('span', { class: 'cap-selmark' + (on ? ' on' : ''), 'aria-hidden': 'true' }, icon(on ? 'check' : 'circle')) : null);
    b.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!selecting) menu(it, e); });
    onLongPress(b, (e) => { if (!selecting) menu(it, e); });
    const more = iconButton('more', t('capItemMenu'), (e) => { e.stopPropagation(); menu(it, e); }); more.classList.add('cap-rtile-more');
    return h('div', { class: 'cap-rtile-wrap' }, b, selecting ? null : more);
  };
  const group = (label: string, xs: LibItem[], kind: string) => (xs.length ? h('div', { class: 'cap-res-group', 'data-group': kind }, h('h4', null, label, ' ', h('small', { class: 'src' }, countLabel(xs.length))), h('div', { class: 'cap-res-tiles' }, ...xs.map((x) => tile(x, xs)))) : null);

  function draw(): void {
    const ep = findEp(getLib(), epId); if (!ep) { root.replaceChildren(h('p', { class: 'hint' }, t('capGone'))); return; }
    const batches = ep.batches.filter((b) => !b.all); const latest: LibBatch | undefined = batches[0];
    const items = batches.flatMap((b) => b.items); for (const p of [...picked]) if (!items.some((x) => x.path === p)) picked.delete(p);
    const stills = items.filter((x) => x.kind === 'still'), grids = items.filter((x) => x.kind === 'grid'), gifs = items.filter((x) => x.kind === 'gif'), clips = items.filter((x) => x.kind === 'clip');
    const allB = ep.batches.filter((b) => b.all);
    const head = h('div', { class: 'cap-res-head' }, h('h3', { class: 'grow', dir: 'auto' }, o.side ? ep.name : t('capResults')), o.onClose ? iconButton('close', t('close'), () => o.onClose?.()) : null);
    const acts = selecting
      ? h('div', { class: 'cap-res-selbar' }, h('span', { class: 'grow' }, t('capSelected', { n: num(picked.size) })),
        h('button', { type: 'button', class: 'btn tonal small', disabled: !picked.size, onclick: () => void run(t('capSaveTo'), async () => { const r = await saveItemsTo([...picked]); if (r === 'done') toast(t('capCopied')); }) }, icon('download'), h('span', null, io0() ? t('capSaveZip') : t('capSaveTo'))),
        h('button', { type: 'button', class: 'btn tonal small', disabled: picked.size < 1, onclick: () => void (async () => { const { openGridTool } = await import('./gridtool'); const sel = items.filter((x) => picked.has(x.path) && x.kind !== 'gif' && x.kind !== 'clip'); openGridTool({ items: sel.map((x) => ({ path: x.path, name: x.name, t: x.t })), header: (await import('./grid')).headerLine({ ...(await import('./naming')).parseEpisode(ep.name), width: ep.info?.width, height: ep.info?.height, duration: ep.info?.duration, file: ep.name }), name: ep.name.replace(/\.[^.]+$/, ''), dir: sel[0] && !isWeb(sel[0].path) ? dirOf(sel[0].path) : undefined }); })() }, icon('grid'), h('span', null, t('capMakeGrid'))),
        // (Tools 0.24: «Frames → GIF» from the stills chosen — framesGif.ts.)
        io0() ? null : h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'make-gif', disabled: items.filter((x) => picked.has(x.path) && x.kind === 'still').length < 2, onclick: () => void (async () => { const sel = items.filter((x) => picked.has(x.path) && x.kind === 'still'); const { openFramesGif } = await import('./framesGif'); openFramesGif({ items: sel.map((x) => ({ path: x.path, name: x.name, t: x.t })), epId, name: ep.name.replace(/\.[^.]+$/, ''), dir: sel[0] && !isWeb(sel[0].path) ? dirOf(sel[0].path) : undefined }); })() }, icon('images'), h('span', null, t('framesGifMake'))),
        h('button', { type: 'button', class: 'btn tonal small danger', disabled: !picked.size, onclick: () => void (async () => { const ps = [...picked]; if (await confirmDelete(ps.length)) { await deleteItems(ps); picked.clear(); draw(); } })() }, icon('trash'), h('span', null, t('delete'))),
        iconButton('close', t('capSelectDone'), () => { selecting = false; picked.clear(); draw(); }))
      : h('div', { class: 'cap-res-acts' },
        h('button', { type: 'button', class: 'btn tonal', disabled: !!busy || !latest || !latest.items.some((x) => x.kind === 'still' && !x.pinned), onclick: () => void run(t('capPickAgain'), async () => { await pickAgain(epId, latest!.id, (d, n) => { status.textContent = t('capRemaking', { n: `${d}/${n}` }); }); status.textContent = ''; }) }, icon('shuffle'), h('span', null, t('capPickAgain'))),
        h('button', { type: 'button', class: 'btn tonal', disabled: !items.length, onclick: () => { selecting = true; draw(); } }, icon('check'), h('span', null, t('capSelect'))));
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
    root.replaceChildren(head, tiles, status, acts, ...(ep.state === 'download' ? [] : [map]));
    mapCtl?.picks(stills.map((x) => x.t ?? 0));
  }
  const io0 = () => captureIO().kind === 'web';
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
