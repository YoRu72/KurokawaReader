// Capture — the scan's numbers worked out off the page's thread (built on its own as assets/capscan.js, see
// scripts/build.mjs): a chunk's frames in, its samples and its last frame out — the same code as scan.ts's fallback.
import { chunkSamples } from './features';

type In = { n: number; g: Parameters<typeof chunkSamples>[0]; from: number; fps: number; prev: Uint8Array | null };
const me = self as unknown as { onmessage: ((e: { data: In }) => void) | null; postMessage(m: unknown, t?: Transferable[]): void };
me.onmessage = (e) => {
  const { n, g, from, fps, prev } = e.data;
  try { const r = chunkSamples(g, from, fps, prev); me.postMessage({ n, samples: r.samples, prev: r.prev }, r.prev ? [r.prev.buffer] : []); }
  catch (err) { me.postMessage({ n, error: String((err as Error)?.message ?? err) }); }
};
