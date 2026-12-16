// Capture — the large view of a saved picture (the results' and the gallery's): ← → (and the keyboard's arrows on a
// computer, a swipe on a phone) through the list, zoom (buttons, the wheel, a double tap), its details (where in the
// episode, resolution, size), delete with a question first, its folder (a computer) or share (a phone).
import { h, icon, iconButton, openSheet } from '../ui/dom';
import { t, formatBytes } from '../i18n';
import { pushLayer } from '../ui/backstack';
import { itemUrl, deleteItems, showFolder, shareItems, isWeb } from './ops';
import { timeLabel } from './job';
import type { ItemKind, LinkSource } from './library';
import { mpvOnly, videoStill } from '../ui/videoStill';
import { zoomOf } from '../ui/zoomOf';

export interface ViewItem { path: string; name: string; kind: ItemKind; t?: number; end?: number; from?: LinkSource }
const isPc = () => document.documentElement.classList.contains('pc');

/** A question before pictures are deleted; true when the user said yes. */
export function confirmDelete(n: number): Promise<boolean> {
  return new Promise((res) => {
    let said = false; const sh = openSheet(t('capDelTitle'), t('close'), { stack: true, onClose: () => { if (!said) res(false); } });
    sh.body.append(h('p', null, n === 1 ? t('capDelOne') : t('capDelMany', { n: String(n) })));
    sh.actions.classList.add('cap-actions');
    sh.actions.append(h('button', { type: 'button', class: 'btn', onclick: () => sh.close() }, t('cancel')), h('button', { type: 'button', class: 'btn primary danger', onclick: () => { said = true; res(true); sh.close(); } }, t('delete')));
  });
}

export function openViewer(items: ViewItem[], start: number, o: { onGone?(path: string): void } = {}): () => void {
  let i = Math.max(0, Math.min(items.length - 1, start)); let zoom = 1; let px = 0, py = 0;
  const img = h('img', { class: 'cap-view-img', alt: '', draggable: false }) as HTMLImageElement;
  // (A clip: where video goes through mpv only (Android, Windows), its still with a Play button — the clip then plays in the
  // app's player, this view hidden under it and back when the player is left —; the browser build's <video> plays it here.)
  const vid = mpvOnly() ? null : h('video', { class: 'cap-view-img cap-view-vid', controls: true, playsinline: true, preload: 'metadata', hidden: true }) as HTMLVideoElement;
  const playClip = async () => {
    const it = items[i]; const u = await itemUrl(it.path); if (!u || shut) return;
    const back = () => { root.hidden = false; }; root.hidden = true;
    try { const { openPlayer } = await import('../views/player'); await openPlayer(u, it.name, { localPath: it.path, after: back }); } finally { if (!document.querySelector('.kt-player')) back(); }
  };
  const playBtn = h('button', { type: 'button', class: 'cap-view-play', hidden: true, 'aria-label': t('play'), onclick: () => void playClip() }, icon('play'));
  const stage = h('div', { class: 'cap-view-stage' }, img, ...(vid ? [vid] : [playBtn]));
  const title = h('b', { class: 'grow cap-view-name', dir: 'auto' }); const count = h('span', { class: 'cap-view-count', dir: 'ltr' });
  const details = h('p', { class: 'cap-view-details', dir: 'auto' });
  const rtl = () => document.documentElement.dir === 'rtl';
  const prev = iconButton('chevronLeft', t('capPrev'), () => go(-1)); prev.classList.add('cap-view-prev');
  const next = iconButton('chevronRight', t('capNext'), () => go(1)); next.classList.add('cap-view-next');
  const zoomIn = iconButton('zoomIn', t('capZoomIn'), () => setZoom(zoom * 2)); const zoomOut = iconButton('zoomOut', t('capZoomOut'), () => setZoom(zoom / 2));
  const del = iconButton('trash', t('delete'), () => void remove());
  const where = isPc() ? iconButton('folder', t('openFolder'), () => void showFolder(items[i].path)) : iconButton('share', t('share'), () => void shareItems([items[i].path]));
  const bar = h('div', { class: 'cap-view-bar' }, zoomOut, zoomIn, ...(isWeb(items[i]?.path ?? '') ? [] : [where]), del);
  const root = h('div', { class: 'cap-viewer', role: 'dialog', 'aria-label': t('capViewer') },
    h('div', { class: 'cap-view-head' }, title, count, iconButton('close', t('close'), () => close())), stage, prev, next, h('div', { class: 'cap-view-foot' }, details, bar));
  const setZoom = (z: number) => { zoom = Math.max(1, Math.min(8, z)); if (zoom === 1) { px = 0; py = 0; } paintZoom(); };
  const paintZoom = () => { img.style.transform = `translate(${px}px, ${py}px) scale(${zoom})`; stage.classList.toggle('zoomed', zoom > 1); zoomOut.disabled = zoom <= 1; zoomIn.disabled = zoom >= 8; };
  let seq = 0;
  const show = async () => {
    const it = items[i]; const my = ++seq; zoom = 1; px = 0; py = 0; paintZoom();
    title.textContent = it.name; count.textContent = `${i + 1} / ${items.length}`; prev.disabled = i <= 0; next.disabled = i >= items.length - 1;
    const u = await itemUrl(it.path); if (my !== seq) return; const clip = it.kind === 'clip';
    if (vid) { img.hidden = clip; vid.hidden = !clip; if (clip) { img.removeAttribute('src'); vid.src = u ?? ''; } else { vid.pause(); vid.removeAttribute('src'); img.src = u ?? ''; } }
    else { playBtn.hidden = !clip; if (clip) { img.removeAttribute('src'); const s = await videoStill(it.path, 1280); if (my !== seq) return; img.src = s ?? ''; } else img.src = u ?? ''; }
    const parts: string[] = []; if (it.t !== undefined) parts.push(t('capAtTime', { time: timeLabel(it.t) }));
    // (A picture from a link: its post — the author, the link, the post's words.)
    if (it.from) { if (it.from.author) parts.push(t('lkByAuthor', { name: it.from.author })); parts.push(t('lkFromLink', { link: it.from.link })); if (it.from.text) parts.push(it.from.text.slice(0, 200)); }
    details.textContent = parts.join(' · ');
    const fill = async () => {
      if (my !== seq) return; const more = [...parts]; if (img.naturalWidth) more.push(`${img.naturalWidth}×${img.naturalHeight}`);
      const size = await sizeOf(it.path); if (size) more.push(formatBytes(size)); if (my === seq) details.textContent = more.join(' · ');
    };
    if (clip) { if (it.end !== undefined && it.t !== undefined) parts.push(`${timeLabel(it.t)} – ${timeLabel(it.end)}`); const sz = await sizeOf(it.path); if (my === seq) details.textContent = [...parts, ...(sz ? [formatBytes(sz)] : [])].join(' · '); return; }
    if (img.complete && img.naturalWidth) void fill(); else img.onload = () => void fill();
  };
  const go = (d: number) => { const j = i + d; if (j < 0 || j >= items.length) return; i = j; void show(); };
  const remove = async () => { const it = items[i]; if (!(await confirmDelete(1))) return; await deleteItems([it.path]); o.onGone?.(it.path); items.splice(i, 1); if (!items.length) { close(); return; } i = Math.min(i, items.length - 1); void show(); };
  const onKey = (e: KeyboardEvent) => {
    if (root.hidden || document.querySelectorAll('.sheet').length) return;
    const back = rtl() ? 'ArrowRight' : 'ArrowLeft', fwd = rtl() ? 'ArrowLeft' : 'ArrowRight';
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } else if (e.key === back) { e.preventDefault(); go(-1); } else if (e.key === fwd) { e.preventDefault(); go(1); }
    else if (e.key === '+' || e.key === '=') setZoom(zoom * 2); else if (e.key === '-') setZoom(zoom / 2); else if (e.key === 'Delete') void remove();
  };
  // (A swipe changes the picture when not zoomed; zoomed, a drag moves it. A double tap or double click zooms.)
  let sx = 0, sy = 0, down = false, bx = 0, by = 0;
  stage.addEventListener('pointerdown', (e) => { if (playBtn.contains(e.target as Node)) return; down = true; sx = e.clientX; sy = e.clientY; bx = px; by = py; try { stage.setPointerCapture?.(e.pointerId); } catch { /* a pointer the browser no longer has */ } });
  stage.addEventListener('pointermove', (e) => { if (!down || zoom <= 1) return; const z = zoomOf(stage); px = bx + (e.clientX - sx) / z; py = by + (e.clientY - sy) / z; paintZoom(); });
  stage.addEventListener('pointerup', (e) => { if (!down) return; down = false; const dx = e.clientX - sx, dy = e.clientY - sy; if (zoom <= 1 && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) go((dx < 0) !== rtl() ? 1 : -1); });
  stage.addEventListener('dblclick', () => setZoom(zoom > 1 ? 1 : 2));
  stage.addEventListener('wheel', (e) => { if (!isPc()) return; e.preventDefault(); setZoom(e.deltaY < 0 ? zoom * 1.25 : zoom / 1.25); }, { passive: false });
  const unLayer = pushLayer({ kind: 'overlay', back: () => { close(); return true; }, on: () => root.isConnected, name: 'capture viewer' });
  window.addEventListener('keydown', onKey, true);
  let shut = false;
  function close(): void { if (shut) return; shut = true; vid?.pause(); vid?.removeAttribute('src'); window.removeEventListener('keydown', onKey, true); unLayer(); root.remove(); }
  document.body.append(root); void show(); setTimeout(() => (isPc() ? next : root).focus?.(), 30);
  return close;
}
async function sizeOf(path: string): Promise<number> {
  if (isWeb(path)) { const b = await (await import('./webkeep')).webBytes(path); return b?.length ?? 0; }
  const d = window.kurokawaTools as unknown as { filesStat?(o: { path: string }): Promise<{ size?: number }> } | undefined;
  const p = (await import('../native')).ktPlugin() as unknown as { filesStat?(o: { path: string }): Promise<{ size?: number }> } | null;
  try { return (await (d?.filesStat ?? p?.filesStat)?.({ path }))?.size ?? 0; } catch { return 0; }
}
