// A background video of the reader's own on Windows (theme/bgRun.ts): played by mpv, never by the web view's <video> —
// a core of its own (mpvwin/bg.rs), muted and looped, its window under the page on the background's place; the page
// clear there (html.kt-mpv-bg) and its canvas drawing only the veil, the dimming and the scrim over it. The fit, the
// place and the blur are mpv's own options; the scrim is measured on a frame mpv gives now and then. The library keeps
// the file in the web view's storage: a copy is written once to the app's cache for mpv (by its entry's id).
import { trackRect, type MpvRect } from '../player/mpvDesk';
import type { BgItem } from './bgLib';

type Desk = { mpvBg(o: Record<string, unknown>): Promise<unknown> };
const desk = (): Desk | null => { const d = (window as unknown as { kurokawaTools?: Partial<Desk> }).kurokawaTools; return d?.mpvBg ? (d as Desk) : null; };
/** A frame for the scrim this often while it plays (ms). */
const GRAB_MS = 2500;
const CHUNK = 4 * 1024 * 1024;
const extOf = (type: string): string => (/webm/.test(type) ? 'webm' : /matroska|mkv/.test(type) ? 'mkv' : /quicktime/.test(type) ? 'mov' : 'mp4');
const b64 = (b: Uint8Array): string => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };

/** The file on disk for mpv under `key` (an entry's id, or «import»): written in pieces when it is not there whole. */
export async function bgFile(key: string, type: string, blob: Blob): Promise<string> {
  const d = desk(); if (!d) throw new Error('no mpv');
  const base = { op: 'file', id: key, ext: extOf(type), size: blob.size };
  let r = (await d.mpvBg(base)) as { path: string; have: boolean };
  for (let off = 0; !r.have && off < blob.size; off += CHUNK) r = (await d.mpvBg({ ...base, offset: off, b64: b64(new Uint8Array(await blob.slice(off, off + CHUNK).arrayBuffer())) })) as { path: string; have: boolean };
  if (!r.have) throw new Error('the copy for mpv was not written');
  return r.path;
}
/** An entry's copy removed (its entry deleted). */
export function dropBgFile(key: string): void { void desk()?.mpvBg({ op: 'file', id: key, ext: 'mp4', size: 0, drop: true }).catch(() => undefined); }

/** mpv's options for an entry's fit, place, blur and speed. */
export function bgOptions(it: BgItem, speed = 1): Record<string, string> {
  const o: Record<string, string> = { keepaspect: 'yes', panscan: '0', 'video-unscaled': 'no', 'video-zoom': '0', speed: String(speed) };
  if (it.fit === 'cover') o.panscan = '1';
  else if (it.fit === 'fill') o.keepaspect = 'no';
  else if (it.fit === 'center') { o['video-unscaled'] = 'yes'; o['video-zoom'] = Math.log2(window.devicePixelRatio || 1).toFixed(3); }
  o['video-align-x'] = (it.x * 2 - 1).toFixed(3); o['video-align-y'] = (it.y * 2 - 1).toFixed(3);
  // (The canvas's blur is in CSS pixels of the window; mpv's in the video's own: about the same share of the height.)
  const sigma = it.blur > 0 ? Math.min(60, Math.max(0.5, it.blur * (it.h || 1080) / Math.max(1, window.innerHeight))) : 0;
  o.vf = sigma ? `lavfi=[gblur=sigma=${sigma.toFixed(1)}]` : '';
  return o;
}

export interface BgMpv {
  /** The latest frame from mpv (for the scrim), and whether it came since last asked. */
  still: ImageBitmap | null; fresh: boolean; readonly playing: boolean;
  /** Its window kept on `host`'s place. */
  mount(host: HTMLElement): void;
  run(on: boolean): void; speed(k: number): void; ground(hex: string): void;
  close(): void;
}

/** The entry's video opened in mpv (paused until run). Throws when mpv cannot (no shell's mpv, the copy not written). */
export async function openBgMpv(it: BgItem, blob: Blob): Promise<BgMpv> {
  const d = desk(); if (!d) throw new Error('no mpv');
  const path = await bgFile(it.id, it.type, blob);
  await d.mpvBg({ op: 'open', path, options: { ...bgOptions(it), pause: 'yes' } });
  const html = document.documentElement; html.classList.add('kt-mpv-bg');
  let rects: { force(): void; stop(): void } | null = null; let timer = 0; let on = false; let dead = false;
  const set = (name: string, value: string) => { void d.mpvBg({ op: 'set', name, value }).catch(() => undefined); };
  const grab = async () => {
    if (dead) return;
    try {
      const r = (await d.mpvBg({ op: 'frame', format: 'jpg' })) as { url?: string }; if (!r?.url || dead) return;
      const bmp = await createImageBitmap(await (await fetch(r.url)).blob()); if (dead) { bmp.close(); return; }
      c.still?.close(); c.still = bmp; c.fresh = true;
    } catch { /* the next one */ }
  };
  const c: BgMpv = {
    still: null, fresh: false, get playing() { return on; },
    mount: (host) => { rects?.stop(); rects = trackRect(host, (r: MpvRect) => d.mpvBg({ op: 'rect', ...r }).then(() => undefined)); },
    run: (want) => {
      if (dead || want === on) return; on = want; set('pause', want ? 'no' : 'yes');
      window.clearInterval(timer); timer = 0; if (want) { window.setTimeout(() => void grab(), 400); timer = window.setInterval(() => void grab(), GRAB_MS); }
    },
    speed: (k) => set('speed', String(k)), ground: (hex) => set('background-color', hex),
    close: () => { if (dead) return; dead = true; window.removeEventListener('pagehide', c.close); window.clearInterval(timer); rects?.stop(); rects = null; c.still?.close(); c.still = null; html.classList.remove('kt-mpv-bg'); void d.mpvBg({ op: 'close' }).catch(() => undefined); },
  };
  window.setTimeout(() => void grab(), 1200);
  // (The page left — reloaded, closed —: mpv let go with it.)
  window.addEventListener('pagehide', c.close);
  return c;
}
