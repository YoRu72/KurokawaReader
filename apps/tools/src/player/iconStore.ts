// Your own pictures for the player's buttons (another player's custom icons): a picture of your choosing (PNG, JPG,
// WebP or SVG — made a 96 px square, an SVG kept as drawn) or a ready-made set, for the transport (play, pause, the seek
// steps, the episodes), back, full screen and every tool of the bars; Reset gives the app's own back. Kept on this
// device. The ready-made sets are plain shapes (never a person).
import { h } from '../ui/dom';

const KEY = 'kt.player.icons';
/** The transport's and the bars' own buttons that take a picture (the tools take one by their registry id). */
export const FIXED_SLOTS = ['play-pause:paused', 'play-pause:playing', 'seek-back', 'seek-forward', 'prev', 'next', 'back', 'fullscreen'] as const;
export const MAX_BYTES = 2 * 1024 * 1024;

let cache: Record<string, string> | null = null;
export function customIcons(): Record<string, string> {
  if (cache) return cache;
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>; cache = Object.fromEntries(Object.entries(v ?? {}).filter((e): e is [string, string] => typeof e[1] === 'string' && /^data:image\//.test(e[1]))); }
  catch { cache = {}; }
  return cache;
}
export const customIcon = (id: string): string | null => customIcons()[id] ?? null;
export function setCustomIcon(id: string, url: string | null): void {
  const next = { ...customIcons() }; if (url) next[id] = url; else delete next[id]; cache = next;
  try { if (Object.keys(next).length) localStorage.setItem(KEY, JSON.stringify(next)); else localStorage.removeItem(KEY); } catch { /* full */ }
  window.dispatchEvent(new Event('kt-player-icons'));
}
/** A button's picture: the image, sized as the icon it stands for. */
export const iconImg = (url: string, size = 24): HTMLImageElement => h('img', { class: 'kt-cicon', src: url, alt: '', width: String(size), height: String(size), draggable: 'false' }) as HTMLImageElement;

const svg = (inner: string): string => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="#ffffff">${inner}</svg>`)}`;
/** The ready-made «Solid» set (filled shapes) for the transport. */
export const SOLID: Record<string, string> = {
  'play-pause:paused': svg('<path d="M8 5v14l11-7z"/>'),
  'play-pause:playing': svg('<rect x="6.5" y="4.5" width="4" height="15" rx="1.3"/><rect x="13.5" y="4.5" width="4" height="15" rx="1.3"/>'),
  'seek-back': svg('<path d="M11 6 3 12l8 6zm9 0-8 6 8 6z"/>'),
  'seek-forward': svg('<path d="M4 6l8 6-8 6zm9 0 8 6-8 6z"/>'),
  prev: svg('<rect x="6" y="5.5" width="2.6" height="13" rx="1"/><path d="M19 6l-9 6 9 6z"/>'),
  next: svg('<rect x="15.4" y="5.5" width="2.6" height="13" rx="1"/><path d="M5 6l9 6-9 6z"/>'),
};

/** A chosen file as a button's picture: an SVG kept as it is, any other picture drawn into a 96 px square. */
export async function fileToIcon(file: Blob): Promise<string> {
  if (file.size > MAX_BYTES) throw new Error('too-big');
  const url = await new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(r.error); r.readAsDataURL(file); });
  if (/^data:image\/svg\+xml/.test(url)) return url;
  const img = new Image(); img.src = url; await img.decode();
  const c = document.createElement('canvas'); c.width = c.height = 96; const g = c.getContext('2d'); if (!g) return url;
  const k = Math.min(96 / img.naturalWidth, 96 / img.naturalHeight); const w = img.naturalWidth * k, hh = img.naturalHeight * k;
  g.drawImage(img, (96 - w) / 2, (96 - hh) / 2, w, hh);
  return c.toDataURL('image/png');
}
