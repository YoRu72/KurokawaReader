// Buffering (Settings → Player): how far ahead mpv reads and how much it keeps — the in-app mpv on a phone, the
// outside mpv on a computer (the web view's own player has no such controls). Off by default: mpv's own defaults.
//   · read-ahead (seconds): 5 .. upper; · cache (seconds): read-ahead .. upper; · cache size (MB): 50 .. the device's
//   maximum, never below 25. Upper: a phone 120 s (steps of 5 s), a computer 1200 s (steps of 10 s); the size: a
//   phone up to a quarter of its memory (512 MB when unknown, at most 1024), a computer 2048 MB.
export type BufferPlat = 'phone' | 'pc';
export interface BufferPrefs { on: boolean; cacheSecs: number; readAhead: number; cacheMb: number }
export const BUFFER_DEFAULTS: BufferPrefs = { on: false, cacheSecs: 45, readAhead: 15, cacheMb: 100 };
export interface Limit { min: number; max: number; step: number }

/** The device's top cache size in MB: a computer 2048; a phone a quarter of its memory (GB × 256), 512 unknown, 1024 at most. */
export const deviceMaxMb = (plat: BufferPlat, memGb?: number): number => (plat === 'pc' ? 2048 : Math.min(1024, Math.max(50, memGb && memGb > 0 ? Math.round(memGb * 256) : 512)));
export function bufferLimits(plat: BufferPlat, memGb?: number): { cacheSecs: Limit; readAhead: Limit; cacheMb: Limit } {
  const upper = plat === 'pc' ? 1200 : 120; const step = plat === 'pc' ? 10 : 5;
  return { readAhead: { min: 5, max: upper, step: 5 }, cacheSecs: { min: 5, max: upper, step }, cacheMb: { min: 50, max: Math.max(50, deviceMaxMb(plat, memGb)), step: 25 } };
}
const num = (v: unknown, d: number): number => { const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN; return Number.isFinite(n) ? n : d; };
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const snap = (v: number, step: number, lo: number, hi: number): number => clamp(Math.round(v / step) * step, lo, hi);
/** Any stored values made safe for this platform. */
export function clampBuffer(x: Partial<BufferPrefs> | undefined, plat: BufferPlat, memGb?: number): BufferPrefs {
  const L = bufferLimits(plat, memGb); const d = BUFFER_DEFAULTS;
  const readAhead = snap(num(x?.readAhead, d.readAhead), L.readAhead.step, L.readAhead.min, L.readAhead.max);
  const cacheSecs = Math.max(readAhead, snap(num(x?.cacheSecs, d.cacheSecs), L.cacheSecs.step, L.cacheSecs.min, L.cacheSecs.max));
  const cacheMb = Math.max(25, snap(num(x?.cacheMb, d.cacheMb), L.cacheMb.step, L.cacheMb.min, L.cacheMb.max));
  return { on: x?.on === true, cacheSecs, readAhead, cacheMb };
}
/** As mpv's options (the in-app mpv): nothing when off. */
export function mpvBufferOptions(b: BufferPrefs): Record<string, string> {
  if (!b.on) return {};
  return { cache: 'yes', 'cache-secs': String(b.cacheSecs), 'demuxer-readahead-secs': String(b.readAhead), 'demuxer-max-bytes': `${b.cacheMb}MiB` };
}
/** For the outside mpv (the shell builds the arguments itself and checks these again): nothing when off. */
export function extBufferRequest(b: BufferPrefs): { secs: number; readahead: number; mb: number } | undefined {
  return b.on ? { secs: b.cacheSecs, readahead: b.readAhead, mb: b.cacheMb } : undefined;
}
