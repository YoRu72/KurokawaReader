// (Windows, a computer's mpv) NVIDIA RTX Video: HDR made from SDR and Super Resolution, as mpv's d3d11vpp filter
// added once the file is loaded — only for an SDR source (never PQ or HLG, never BT.2020), Super Resolution only to a
// size that stays within 3840×2160. The shell started mpv with native D3D11 frames for it (hwdec=d3d11va).
import type { MpvControl } from './mpv';

const LABEL = '@kt-rtx';
const HINT_MODE = 'target-colorspace-hint-mode';
const HDR_GAMMAS = new Set(['pq', 'hlg']);

export function rtxEligibleSource(gamma: unknown, primaries: unknown): boolean {
  if (typeof gamma !== 'string' || typeof primaries !== 'string') return false;
  const g = gamma.trim().toLowerCase(); const p = primaries.trim().toLowerCase();
  return g.length > 0 && p.length > 0 && !HDR_GAMMAS.has(g) && p !== 'bt.2020';
}
export function rtxVsrScale(width: unknown, height: unknown): number | null {
  const w = Number(width), h = Number(height);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  for (const f of [4, 3, 2, 1.5]) if (w * f <= 3840 && h * f <= 2160) return f;
  return null;
}
export function rtxFilter(hdr: boolean, scale: number | null): string | null {
  const o: string[] = [];
  if (hdr) o.push('nvidia-true-hdr');
  if (scale != null) o.push(`scale=${scale}`, 'scaling-mode=nvidia');
  return o.length ? `${LABEL}:d3d11vpp=${o.join(':')}` : null;
}

/** The filter put on the playing file (nothing for an HDR source or a size it cannot scale). */
export async function applyRtxVideo(m: MpvControl, req: { hdr: boolean; vsr: boolean }): Promise<string | null> {
  if (!req.hdr && !req.vsr) return null;
  const [gamma, prim, w, h] = await Promise.all([m.get('video-dec-params/gamma'), m.get('video-dec-params/primaries'), m.get('video-dec-params/w'), m.get('video-dec-params/h')]);
  const sdr = rtxEligibleSource(gamma, prim);
  let hdr = req.hdr && sdr; const scale = req.vsr && sdr ? rtxVsrScale(w, h) : null;
  // (HDR out needs mpv to hint the source's own colour space to the screen.)
  if (hdr) { if ((await m.get(HINT_MODE)) === null) hdr = false; else m.set(HINT_MODE, 'source'); }
  const f = rtxFilter(hdr, scale);
  m.command('vf', 'remove', LABEL);
  if (f) m.command('vf', 'add', f);
  return f;
}
