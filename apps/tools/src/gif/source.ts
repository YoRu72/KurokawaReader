// GIF — a file opened as a source of pictures (project.ts GifSource): its size as it is seen (a phone's video filmed on
// its side, pixels that are not square), its length and its rate. An animated WebP, which ffmpeg cannot read, and a
// GIF whose length it cannot tell are taken apart here by the web view's own decoder into still pictures.
import type { CaptureIO } from '../capture/io';
import type { GifSource } from './project';
import { workFolder } from './work';

export const VIDEO_FILE = /\.(mkv|mp4|m4v|webm|mov|avi|ts|m2ts|mpg|mpeg|wmv|flv|3gp|ogv)$/i;
export const MOVING_FILE = /\.(gif|webp|apng)$/i;
export const STILL_FILE = /\.(png|jpe?g|webp|bmp|avif|gif)$/i;
/** Why a file cannot be used: `still` — one picture that does not move; `unreadable` — nothing here reads it. */
export class SourceError extends Error { constructor(readonly why: 'still' | 'unreadable') { super(why); } }
/** A source and what it left on the disk (pictures taken apart), dropped when the source is let go. */
export interface Opened { src: GifSource; drop(): Promise<void> }

type Frame = { displayWidth: number; displayHeight: number; duration: number | null; close(): void };
type Decoder = { tracks: { ready: Promise<void>; selectedTrack: { frameCount: number; animated: boolean } | null }; completed: Promise<void>; decode(o: { frameIndex: number }): Promise<{ image: Frame }>; close(): void };
const Decode = (): (new (o: { data: Uint8Array; type: string }) => Decoder) | null => (globalThis as unknown as { ImageDecoder?: new (o: { data: Uint8Array; type: string }) => Decoder }).ImageDecoder ?? null;
/** The most pictures and the most of them in memory a picture taken apart may give. */
const MOST = 1500;

let count = 0;
async function takeApart(path: string, name: string, io: CaptureIO): Promise<Opened> {
  const D = Decode(); const data = D ? await io.read(path) : null; if (!D || !data) throw new SourceError('unreadable');
  const type = /\.gif$/i.test(path) ? 'image/gif' : /\.a?png$/i.test(path) ? 'image/png' : 'image/webp'; const dec = new D({ data, type }); let work: Awaited<ReturnType<typeof workFolder>> | null = null;
  try {
    await dec.tracks.ready; await dec.completed; const n = Math.min(MOST, dec.tracks.selectedTrack?.frameCount ?? 0); if (n < 2) throw new SourceError('still');
    work = await workFolder(io, `gif-src-${Date.now().toString(36)}-${++count}`); const files: string[] = [], ms: number[] = []; let c: HTMLCanvasElement | null = null;
    for (let i = 0; i < n; i++) {
      const { image } = await dec.decode({ frameIndex: i }); if (!c) { c = document.createElement('canvas'); c.width = image.displayWidth; c.height = image.displayHeight; }
      // (White where it is seen through, as a GIF made from it will be.)
      const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(image as unknown as CanvasImageSource, 0, 0); ms.push(Math.max(20, Math.round((image.duration ?? 100000) / 1000))); image.close();
      const b = await new Promise<Blob | null>((r) => c!.toBlob(r, 'image/png')); if (!b) throw new SourceError('unreadable'); files.push(await work.put(`f${String(i).padStart(5, '0')}.png`, new Uint8Array(await b.arrayBuffer())));
    }
    const dur = ms.reduce((s, v) => s + v, 0) / 1000; const w = work; return { src: { kind: 'frames', apart: true, name, w: c!.width, h: c!.height, files, ms, dur, fps: Math.max(1, Math.min(50, Math.round((n / dur) * 100) / 100)) }, drop: () => w.drop() };
  } catch (e) { await work?.drop(); throw e instanceof SourceError ? e : new SourceError('unreadable'); } finally { dec.close(); }
}

/** A video, a GIF, an animated PNG or WebP opened. */
export async function openSource(path: string, name: string, io: CaptureIO): Promise<Opened> {
  if (/\.webp$/i.test(name)) return takeApart(path, name, io);
  const p = await io.probe(path).catch(() => null); const moving = MOVING_FILE.test(name);
  if (!p?.width || !p.height) throw new SourceError('unreadable'); if (!(p.duration > 0)) { if (moving) return takeApart(path, name, io); throw new SourceError('unreadable'); }
  if (moving && p.duration * p.fps < 1.5) throw new SourceError('still');
  const sw = Math.max(1, Math.round(p.width * (p.sar ?? 1))); const [w, h] = p.turned ? [p.height, sw] : [sw, p.height];
  return { src: { kind: moving ? 'gif' : 'video', name, path, w, h, dur: p.duration, fps: Math.max(1, Math.min(240, p.fps)), ...(p.sar ? { stretch: true } : {}) }, drop: async () => undefined };
}
/** Still pictures chosen by the person, each shown for `ms`. */
export async function picturesSource(files: string[], ms: number, io: CaptureIO, name = files[0]?.split(/[\\/]/).pop() ?? ''): Promise<Opened> {
  const p = files.length > 1 ? await io.probe(files[0]).catch(() => null) : null; if (files.length < 2) throw new SourceError('still'); if (!p?.width || !p.height) throw new SourceError('unreadable');
  return { src: { kind: 'frames', name, files, ms: files.map(() => ms), w: p.width, h: p.height, dur: (files.length * ms) / 1000, fps: Math.max(1, Math.round(100000 / ms) / 100) }, drop: async () => undefined };
}
