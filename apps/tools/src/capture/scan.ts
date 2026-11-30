// Capture — the scan: one fast low-resolution pass over the video, a chunk at a time (so it shows progress, can be
// cancelled between chunks and goes on later from where it stopped), each sampled frame turned into numbers
// (features.ts), then the cuts, scenes and ranges (analyze.ts). Kept per file — its path, size and time — in a small
// index (the last few files), so a second batch from the same episode starts at once.
import { db } from '../db';
import type { ScanResult, Sample, Chapter, CueLite } from './types';
import { frameSample } from './features';
import { analyze } from './analyze';
import type { CaptureIO, ProbeInfo } from './io';

const IX = 'capture:scans'; const CAP = 12; const VERSION = 2;
type Packed = { v: number; key: string; duration: number; fps: number; width: number; height: number; scanned: number; complete: boolean; s: number[][] };
const pack = (r: ScanResult): Packed => ({ v: VERSION, key: r.key, duration: r.duration, fps: r.fps, width: r.width, height: r.height, scanned: r.scanned, complete: r.complete, s: r.samples.map((x) => [x.t, x.luma, x.hash[0], x.hash[1], x.sharp, x.motion, ...x.color, x.skin ?? 0, ...(x.sig ?? [])]) });
const unpackSamples = (p: Packed): Sample[] => p.s.map((a) => ({ t: a[0], luma: a[1], hash: [a[2] >>> 0, a[3] >>> 0], sharp: a[4], motion: a[5], color: [a[6], a[7], a[8]], skin: a[9] ?? 0, sig: a.length >= 22 ? a.slice(10, 22) : undefined }));

/** A file's identity for the cache. */
export const scanKey = (path: string, size = 0, mtime = 0): string => `${path}|${size}|${Math.round(mtime)}`;
export async function cachedScan(key: string): Promise<Packed | null> { try { const p = await db.getMeta<Packed>(`capture:scan:${key}`); return p && p.v === VERSION ? p : null; } catch { return null; } }
async function store(r: ScanResult): Promise<void> {
  try {
    await db.setMeta(`capture:scan:${r.key}`, pack(r));
    const ix = ((await db.getMeta<{ key: string; at: number }[]>(IX)) ?? []).filter((x) => x.key !== r.key); ix.push({ key: r.key, at: Date.now() });
    // (The oldest let go past the cap.)
    while (ix.length > CAP) { const old = ix.shift()!; await db.deleteMeta(`capture:scan:${old.key}`).catch(() => undefined); }
    await db.setMeta(IX, ix);
  } catch { /* private mode: no cache */ }
}
/** The scan cache: how many files, and roughly how much room (the section's «Clear cache» line). */
export async function scanCacheInfo(): Promise<{ count: number; bytes: number }> {
  try { const ix = (await db.getMeta<{ key: string }[]>(IX)) ?? []; let bytes = 0; for (const x of ix) { const p = await db.getMeta<Packed>(`capture:scan:${x.key}`); if (p) bytes += p.s.length * (p.s[0]?.length ?? 22) * 8 + 200; } return { count: ix.length, bytes }; } catch { return { count: 0, bytes: 0 }; }
}
export async function forgetScans(): Promise<void> { try { for (const x of (await db.getMeta<{ key: string }[]>(IX)) ?? []) await db.deleteMeta(`capture:scan:${x.key}`); await db.deleteMeta(IX); } catch { /* none */ } }

export interface ScanOptions { fps?: number; chunk?: number; chapters?: Chapter[]; cues?: CueLite[]; onProgress?(done: number, total: number): void; isCancelled?(): boolean; waitIfPaused?(): Promise<void>; id: string; probe?: ProbeInfo }

/** The scan of `src` (from the cache when it is there and complete; a partial one goes on). */
export async function scanVideo(io: CaptureIO, src: string, key: string, o: ScanOptions): Promise<ScanResult> {
  const pr = o.probe ?? await io.probe(src); const fps = o.fps ?? 3; const chunk = o.chunk ?? 120;
  const cached = await cachedScan(key); let samples: Sample[] = cached ? unpackSamples(cached) : []; let scanned = cached?.scanned ?? 0;
  const duration = pr.duration || cached?.duration || 0;
  const result = (complete: boolean): ScanResult => { const a = analyze(samples, duration || scanned, o.chapters ?? pr.chapters, o.cues ?? []); return { key, duration: duration || scanned, fps: pr.fps || 24, width: pr.width, height: pr.height, samples, ...a, scanned, complete }; };
  if (cached?.complete) { o.onProgress?.(1, 1); return result(true); }
  let prev: Uint8Array | null = null;
  while (!duration || scanned < duration - 0.05) {
    if (o.isCancelled?.()) throw new Error('cancelled');
    await o.waitIfPaused?.();
    const len = duration ? Math.min(chunk, duration - scanned) : chunk;
    const g = await io.scan(src, scanned, len, fps, `${o.id}-scan`);
    const px = g.w * g.h, cx = g.cw * g.ch * 3;
    for (let k = 0; k < g.count; k++) {
      const gray = g.gray.subarray(k * px, (k + 1) * px); const t = scanned + k / fps;
      samples.push(frameSample(t, gray, g.w, g.h, g.rgb.subarray(k * cx, (k + 1) * cx), prev, g.cw)); prev = gray.slice();
    }
    scanned = duration ? Math.min(duration, scanned + len) : scanned + g.count / fps;
    o.onProgress?.(duration ? scanned / duration : 0, 1);
    const last = !duration ? g.count < Math.floor(len * fps) - 1 : scanned >= duration - 0.05;
    await store({ key, duration: duration || scanned, fps: pr.fps || 24, width: pr.width, height: pr.height, samples, cuts: [], scenes: [], ranges: [], scanned, complete: last || g.count === 0 });
    if (last || g.count === 0) break;
  }
  samples = samples.sort((a, b) => a.t - b.t);
  return result(true);
}
