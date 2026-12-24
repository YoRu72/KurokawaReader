// Something dragged over the window (ui/dropzone.ts): the areas it can be dropped on, side by side — Download (a link, a
// magnet, a .torrent), Play (a video or music file, a link to one, a torrent as it comes), Capture (episodes) — only
// those that fit what is dragged. Let go between them, the first one takes it. Loaded with the first drag.
import { h, icon, toast } from './dom';
import { t } from '../i18n';
import { getSettings } from '../settings';
import { navigate } from '../router';
import { getEngine, parseSources, isVideo } from '../engine';
import type { TaskSource } from '../engine/types';
import css from '../styles/droparea.css' with { type: 'text' };

export type Area = 'download' | 'play' | 'capture';
/** Which areas fit, from what a drag tells before it is let go: its items' kinds and types (a .mkv often has none). */
export function areasFor(items: { kind: string; type: string }[], o: { player: boolean }): Area[] {
  const files = items.filter((x) => x.kind === 'file');
  if (!files.length) return o.player ? ['download', 'play'] : ['download'];
  const torrent = files.some((x) => /bittorrent/i.test(x.type)); const media = files.some((x) => /^(video|audio)\//i.test(x.type)); const film = files.some((x) => /^video\//i.test(x.type));
  const unknown = files.some((x) => !x.type || /octet-stream/i.test(x.type));
  const out: Area[] = [];
  if (torrent || unknown || !media) out.push('download');
  if (o.player && (media || unknown || torrent)) out.push('play');
  if (o.player && (film || unknown)) out.push('capture');
  return out;
}
const MEDIA = /\.(mkv|mp4|m4v|webm|avi|mov|ts|m2ts|mts|wmv|flv|ogv|3gp|mp3|m4a|flac|ogg|opus|wav|aac)$/i;
const mediaLink = (u: string): boolean => { try { return MEDIA.test(new URL(u).pathname) || /\.m3u8$/i.test(new URL(u).pathname); } catch { return false; } };
const nameOf = (u: string): string => { try { return decodeURIComponent(new URL(u).pathname.split('/').pop() ?? '') || u; } catch { return u; } };
const TEXT: Record<Area, { ic: string; title: () => string; hint: () => string }> = {
  download: { ic: 'download', title: () => t('dropHere'), hint: () => t('dropHint') },
  play: { ic: 'play', title: () => t('dropPlay'), hint: () => t('dropPlayHint') },
  capture: { ic: 'aperture', title: () => t('dropCapture'), hint: () => t('dropCaptureHint') },
};

export interface Veil { el: HTMLElement; at(x: number, y: number): Area; remove(): void }
export function dropVeil(items: { kind: string; type: string }[]): Veil {
  if (!document.getElementById('kt-droparea-css')) document.head.append(h('style', { id: 'kt-droparea-css' }, css));
  const areas = areasFor(items, { player: getSettings().addons.includes('player') }); const list = areas.length ? areas : ['download' as Area];
  const cards = list.map((a) => h('div', { class: 'drop-area', 'data-area': a }, h('span', { class: 'drop-ic' }, icon(TEXT[a].ic)), h('b', null, TEXT[a].title()), h('small', null, TEXT[a].hint())));
  const el = h('div', { class: 'drop-veil', role: 'status' }, h('div', { class: 'drop-areas', style: { '--n': String(cards.length) } }, ...cards)); document.body.append(el);
  let on = '';
  const at = (x: number, y: number): Area => { const c = cards.find((k) => { const r = k.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; }) ?? cards[0]; const a = c.dataset.area as Area; if (a !== on) { on = a; for (const k of cards) k.classList.toggle('on', k === c); } return a; };
  at(-1, -1);
  return { el, at, remove: () => el.remove() };
}

/** A torrent watched as it comes: added, and played as soon as its files are known. */
async function playSource(source: TaskSource, title: string): Promise<void> {
  const eng = getEngine(); const { openStart } = await import('../player/starting'); let off = false;
  const start = openStart({ title, onCancel: () => { off = true; } }); start.status(t('streamStarting'));
  try {
    const tk = await eng.add({ source, sequential: true });
    for (let i = 0; i < 90 && !off; i++) {
      const x = (await eng.list()).find((y) => y.id === tk.id); if (x?.state === 'failed') throw new Error(x.error || t('stateFailed'));
      const f = x?.files.filter((g) => isVideo(g.path)).sort((a, b) => b.size - a.size)[0];
      if (x && f) { await (await import('../views/player')).playTaskFile(x, f.index, { start }); return; }
      if (x && x.files.length && x.state !== 'metadata') throw new Error(t('playerCantPlay'));
      await new Promise((r) => setTimeout(r, 1000));
    }
    if (!off) throw new Error(t('playerCantPlay'));
  } catch (e) { if (!off) start.fail(String((e as Error).message ?? e), { retry: () => void playSource(source, title) }); }
}
const b64 = async (f: File): Promise<string> => { const u = new Uint8Array(await f.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
async function playFile(f: File): Promise<void> {
  const { pathOfDropped } = await import('../capture/dropped'); const p = await pathOfDropped(f); const { openPlayer } = await import('../views/player');
  if (p) { const { localFileUrl } = await import('../player/files'); const u = await localFileUrl(p); if (u) { await openPlayer(u, f.name, { localPath: p }); return; } }
  await openPlayer(URL.createObjectURL(f), f.name);
}
/** What was let go, done where it was dropped. A thing that does not fit its area goes to the one it does. */
export async function dropOn(area: Area, files: File[], text: string): Promise<void> {
  const add = (s: string, torrent?: File): void => void import('../views/add').then((m) => m.addSheet(s, torrent ? { torrent } : {}));
  const torrent = files.find((f) => /\.torrent$/i.test(f.name)); const media = files.filter((f) => MEDIA.test(f.name) || /^(video|audio)\//.test(f.type));
  if (torrent) { if (area === 'play' && getEngine().streamUrl) { await playSource({ torrent: await b64(torrent) }, torrent.name.replace(/\.torrent$/i, '')); return; } add('', torrent); return; }
  if (files.length && !media.length) { toast(t('dropNothing'), 'error'); return; }
  if (media.length) {
    if (area === 'capture') { const { handToCapture } = await import('../capture/dropped'); navigate('/capture'); setTimeout(() => handToCapture(media), 0); return; }
    await playFile(media[0]); return;
  }
  const lines = text.split(/\r?\n/).filter((l) => l && !l.startsWith('#')).join('\n'); const srcs = parseSources(lines);
  if (!srcs.length) { toast(t('dropNothing'), 'error'); return; }
  if (area === 'play') {
    const s = srcs[0];
    if (s.magnet && getEngine().streamUrl) { await playSource(s, new URLSearchParams(s.magnet.split('?')[1] ?? '').get('dn') ?? t('play')); return; }
    if (s.url && mediaLink(s.url)) { await (await import('../views/player')).openPlayer(s.url, nameOf(s.url)); return; }
    toast(t('dropNoPlay'));
  }
  add(lines);
}
