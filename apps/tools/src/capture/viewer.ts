// Capture — the large view of a saved picture (the results' and the gallery's): the app's own (views/pictureViewer.ts)
// with its details (where in the episode, resolution, size), delete with a question first, its folder (a computer) or
// share (a phone).
import { h, openSheet } from '../ui/dom';
import { t, formatBytes } from '../i18n';
import { openPictures, type Picture } from '../views/pictureViewer';
import { itemUrl, deleteItems, showFolder, shareItems, isWeb } from './ops';
import { timeLabel } from './job';
import type { ItemKind, LinkSource } from './library';
import { mpvOnly, videoStill } from '../ui/videoStill';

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
  const by = new Map(items.map((x) => [x.path, x])); const it = (p: Picture): ViewItem => by.get(p.id)!; const pics = (): Picture[] => items.map((x) => ({ id: x.path, title: x.name, play: x.kind === 'clip' && mpvOnly() }));
  // (A clip: where video goes through mpv only (Android, Windows), its still with a Play button — the clip then plays in the
  // app's player, this view hidden under it and back when the player is left —; the browser build's <video> plays it here.)
  const play = async (x: ViewItem): Promise<void> => {
    const u = await itemUrl(x.path); if (!u || !v.el.isConnected) return; const back = () => { v.el.hidden = false; }; v.el.hidden = true;
    try { const { openPlayer } = await import('../views/player'); await openPlayer(u, x.name, { localPath: x.path, after: back }); } finally { if (!document.querySelector('.kt-player')) back(); }
  };
  const remove = async (p: Picture): Promise<void> => { if (!(await confirmDelete(1))) return; await deleteItems([p.id]); const i = items.findIndex((x) => x.path === p.id); o.onGone?.(p.id); if (i >= 0) items.splice(i, 1); v.set(pics(), Math.min(i, items.length - 1)); };
  const details = async (p: Picture, img: HTMLImageElement): Promise<string> => {
    const x = it(p); const parts: string[] = []; if (x.t !== undefined) parts.push(t('capAtTime', { time: timeLabel(x.t) }));
    // (A picture from a link: its post — the author, the link, the post's words.)
    if (x.from) { if (x.from.author) parts.push(t('lkByAuthor', { name: x.from.author })); parts.push(t('lkFromLink', { link: x.from.link })); if (x.from.text) parts.push(x.from.text.slice(0, 200)); }
    if (x.kind === 'clip') { if (x.end !== undefined && x.t !== undefined) parts.push(`${timeLabel(x.t)} – ${timeLabel(x.end)}`); } else if (img.naturalWidth) parts.push(`\u2066${img.naturalWidth}×${img.naturalHeight}\u2069`);
    const n = await sizeOf(x.path); if (n) parts.push(formatBytes(n)); return parts.join(' · ');
  };
  const v = openPictures({
    items: pics(), start, label: t('capViewer'), name: 'capture viewer', cls: 'cap-viewer', alias: 'cap-view', ratio: 16 / 9, strip: false, zoomButtons: true, details,
    load: async (p, size) => { const x = it(p); if (size === 'small') return null; return x.kind === 'clip' ? await videoStill(x.path, 1280) : await itemUrl(x.path); },
    own: (p) => { const x = it(p); if (x.kind !== 'clip' || mpvOnly()) return null; const el = h('video', { class: 'cap-view-vid', controls: true, playsinline: true, preload: 'metadata' }) as HTMLVideoElement; void itemUrl(x.path).then((u) => { if (u) el.src = u; }); return { el, stop: () => { el.pause(); el.removeAttribute('src'); } }; },
    onPlay: (p) => void play(it(p)),
    actions: [
      // (A GIF or a clip goes on in the GIF editor.)
      { id: 'gif-edit', icon: 'gif', label: t('gifMakeHere'), when: (p) => !isWeb(p.id) && ['gif', 'clip'].includes(it(p).kind), run: (p) => { const x = it(p); void import('../gif/open').then((m) => m.openGif({ files: [x.path], name: x.name }, t('gifMakeWhy'), () => v.close())); } },
      isPc() ? { id: 'folder', icon: 'folder', label: t('openFolder'), when: (p) => !isWeb(p.id), run: (p) => showFolder(p.id) } : { id: 'share', icon: 'share', label: t('share'), when: (p) => !isWeb(p.id), run: (p) => shareItems([p.id]) },
      { id: 'delete', icon: 'trash', label: t('delete'), key: 'Delete', run: (p) => remove(p) },
    ],
  });
  return () => v.close();
}
async function sizeOf(path: string): Promise<number> {
  if (isWeb(path)) { const b = await (await import('./webkeep')).webBytes(path); return b?.length ?? 0; }
  const d = window.kurokawaTools as unknown as { filesStat?(o: { path: string }): Promise<{ size?: number }> } | undefined;
  const p = (await import('../native')).ktPlugin() as unknown as { filesStat?(o: { path: string }): Promise<{ size?: number }> } | null;
  try { return (await (d?.filesStat ?? p?.filesStat)?.({ path }))?.size ?? 0; } catch { return 0; }
}
