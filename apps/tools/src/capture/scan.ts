// Capture — the scan: one fast low-resolution pass over the video, a chunk at a time (so it shows progress, can be
// cancelled between chunks and goes on later from where it stopped), each sampled frame turned into numbers
// (features.ts), then the cuts, scenes and ranges (analyze.ts). Kept per file — its path, size and time — in a small
// index (the last few files), so a second batch from the same episode starts at once.
import { db } from '../db';
import type { ScanResult, Sample, Chapter, CueLite } from './types';
import { chunkSamples } from './features';
import { analyze } from './analyze';
import type { CaptureIO, Gray, ProbeInfo } from './io';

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

/** The chunks' numbers worked out in a worker (assets/capscan.js), so a long scan does not hold the page; where no
 *  worker can be made (or it fails) the same code here. One per scan, in order. */
function chunkMath(): { run(g: Gray, from: number, fps: number, prev: Uint8Array | null): Promise<{ samples: Sample[]; prev: Uint8Array | null }>; close(): void } {
  let w: Worker | null = null; let n = 0; const wait = new Map<number, { res(x: { samples: Sample[]; prev: Uint8Array | null }): void; rej(e: unknown): void }>();
  try {
    if (typeof Worker !== 'undefined') {
      w = new Worker(new URL('./capscan.js', import.meta.url));
      w.onmessage = (e: MessageEvent<{ n: number; samples?: Sample[]; prev?: Uint8Array | null; error?: string }>) => { const p = wait.get(e.data.n); if (!p) return; wait.delete(e.data.n); if (e.data.error || !e.data.samples) p.rej(new Error(e.data.error ?? 'worker')); else p.res({ samples: e.data.samples, prev: e.data.prev ?? null }); };
      w.onerror = (e) => { e.preventDefault?.(); const ps = [...wait.values()]; wait.clear(); w?.terminate(); w = null; for (const p of ps) p.rej(new Error('worker')); };
    }
  } catch { w = null; }
  return {
    async run(g, from, fps, prev) {
      if (w) {
        // (A copy of the frame before stays here: the worker's answer may not come.)
        const k = n++; const keep = prev ? prev.slice() : null; const bufs = [...new Set([g.gray.buffer, g.rgb.buffer])] as ArrayBuffer[];
        const msg = { n: k, g: { gray: g.gray, rgb: g.rgb, count: g.count, w: g.w, h: g.h, cw: g.cw, ch: g.ch }, from, fps, prev };
        const g2 = { ...g, gray: g.gray.slice(), rgb: g.rgb.slice() };
        try { return await new Promise((res, rej) => { wait.set(k, { res, rej }); w!.postMessage(msg, bufs); }); }
        catch { w?.terminate(); w = null; return chunkSamples(g2, from, fps, keep); }
      }
      return chunkSamples(g, from, fps, prev);
    },
    close() { w?.terminate(); w = null; },
  };
}

/** The scan of `src` (from the cache when it is there and complete; a partial one goes on). On a computer the next
 *  chunk is decoded while this one is (two ffmpeg runs at once); the chunks, their times and their order as before. */
export async function scanVideo(io: CaptureIO, src: string, key: string, o: ScanOptions): Promise<ScanResult> {
  const pr = o.probe ?? await io.probe(src); const fps = o.fps ?? 3; const chunk = o.chunk ?? 120;
  const cached = await cachedScan(key); let samples: Sample[] = cached ? unpackSamples(cached) : []; let scanned = cached?.scanned ?? 0;
  const duration = pr.duration || cached?.duration || 0;
  const result = (complete: boolean): ScanResult => { const a = analyze(samples, duration || scanned, o.chapters ?? pr.chapters, o.cues ?? []); return { key, duration: duration || scanned, fps: pr.fps || 24, width: pr.width, height: pr.height, samples, ...a, scanned, complete }; };
  if (cached?.complete) { o.onProgress?.(1, 1); return result(true); }
  let prev: Uint8Array | null = null; const math = chunkMath();
  const ahead = io.kind === 'pc' && duration > 0; const busy = new Map<number, { id: string; p: Promise<Gray> }>();
  const decode = (i: number, from: number, len: number) => { if (busy.has(i)) return; const id = ahead && i % 2 ? `${o.id}-scan2` : `${o.id}-scan`; const p = io.scan(src, from, len, fps, id); p.catch(() => undefined); busy.set(i, { id, p }); };
  try {
    for (let i = 0; !duration || scanned < duration - 0.05; i++) {
      if (o.isCancelled?.()) throw new Error('cancelled');
      await o.waitIfPaused?.();
      const len = duration ? Math.min(chunk, duration - scanned) : chunk;
      decode(i, scanned, len);
      if (ahead && scanned + len < duration - 0.05) decode(i + 1, scanned + len, Math.min(chunk, duration - scanned - len));
      const g = await busy.get(i)!.p; busy.delete(i);
      const r = await math.run(g, scanned, fps, prev); prev = r.prev; for (const x of r.samples) samples.push(x);
      scanned = duration ? Math.min(duration, scanned + len) : scanned + g.count / fps;
      o.onProgress?.(duration ? scanned / duration : 0, 1);
      const last = !duration ? g.count < Math.floor(len * fps) - 1 : scanned >= duration - 0.05;
      await store({ key, duration: duration || scanned, fps: pr.fps || 24, width: pr.width, height: pr.height, samples, cuts: [], scenes: [], ranges: [], scanned, complete: last || g.count === 0 });
      if (last || g.count === 0) break;
    }
  } finally { math.close(); for (const b of busy.values()) void io.cancel(b.id).catch(() => undefined); }
  samples = samples.sort((a, b) => a.t - b.t);
  return result(true);
}
