// A video shown as a still (a tile, a poster) where the app plays videos through mpv only: on Android (mpv in the APK)
// the phone's own frame — KtFiles.videoFrame: the system's frame reader at 10 s / 15 s / the start, a frame of one
// colour passed over, the ffmpeg pack where the reader gets nothing —; on Windows (libmpv with the program) a frame by
// mpv itself with no window — mpvwin/still.rs: 10 % in, a quarter, the start, a flat frame passed over —, kept on
// disk by both; as an <img>, the video itself then playing in the app's player (mpv). The web view's <video> is left
// to the browser build and the Linux dev shell (their tests).
import { h } from './dom';
import { nativePlatform, ktPlugin } from '../native';

type DeskStill = { os?: string; mpvStill?(o: { path: string; px: number; at?: number | string; meta?: boolean }): Promise<{ url?: string; w?: number; h?: number; duration?: number }> };
const desk = (): DeskStill | null => (window as unknown as { kurokawaTools?: DeskStill }).kurokawaTools ?? null;
/** Windows' shell, whose player is its own libmpv. */
const winMpv = (): boolean => { const d = desk(); return !!d && typeof d.mpvStill === 'function' && /^win/.test(d.os ?? ''); };

/** Whether this shell shows video through mpv only (never a <video> element). */
export const mpvOnly = (): boolean => nativePlatform() === 'android' || winMpv();

/** A local video's still as a data: address (at most `px` on its longer side), or null where none can be had. */
export async function videoStill(path: string, px: number): Promise<string | null> {
  if (!path) return null;
  const d = desk();
  if (d?.mpvStill && winMpv()) { try { return (await d.mpvStill({ path, px })).url || null; } catch { return null; } }
  const p = ktPlugin() as unknown as { filesThumb?(o: { path: string; px: number }): Promise<{ url?: string }> } | null;
  if (!p?.filesThumb) return null;
  try { return (await p.filesThumb({ path, px })).url || null; } catch { return null; }
}

/** (Windows) A frame `at` (seconds, or «35%») of a local video, with its size and length — the background library's check. */
export async function videoFrameMeta(path: string, px: number, at: number | string): Promise<{ url: string; w: number; h: number; duration: number } | null> {
  const d = desk(); if (!d?.mpvStill || !winMpv()) return null;
  try { const r = await d.mpvStill({ path, px, at, meta: true }); return r.url ? { url: r.url, w: r.w ?? 0, h: r.h ?? 0, duration: r.duration ?? NaN } : null; } catch { return null; }
}

/** A tile's picture of a video file: its still (mpv-only shells), else a muted <video> paused `at` seconds in. */
export function videoTile(path: string, url: () => Promise<string | null>, px: number, at = 0.1): HTMLElement {
  if (mpvOnly()) {
    const im = h('img', { alt: '', loading: 'lazy', decoding: 'async', 'data-still': '' }) as HTMLImageElement;
    void videoStill(path, px).then((u) => { if (u) im.src = u; });
    return im;
  }
  const v = h('video', { muted: true, preload: 'metadata', playsinline: true }) as HTMLVideoElement;
  void url().then((u) => { if (u) v.src = `${u}#t=${at}`; });
  return v;
}
