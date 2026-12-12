// Seek-bar previews of a local file: small pictures of the video every 10 s (fewer and further apart for a long one —
// 180 at most), 160 px wide, laid out in sheets of 10 × 3 that ffmpeg makes in the background after playback starts,
// one sheet at a time — the one around where playback is first, then outward. Until a sheet is there the nearest
// picture that is shows (the time is shown at once regardless). Sheets are kept on disk in the app's temporary folder
// (an index here: what is kept, how big, when used), the oldest videos' let go past the size limit (200 MB by
// default); «Clear preview cache» in Settings → Player lets them all go. On a phone they are made only while it
// charges, unless «Also on battery» is on. Streams have none (the time alone). The planning is pure (tested); the
// making is ffmpeg's route, as «Sync to speech» uses it (subsyncRun.ts).
import { audioRoute } from './subsyncRun';
import { readLocal } from './files';
import { getPrefs } from './prefs';

export const SPRITE = {
  /** Seconds between pictures, at least; and how many pictures at most. */ step: 10, maxTiles: 180,
  /** A picture's width (px); the sheet's columns and rows. */ width: 160, cols: 10, rows: 3,
  /** The cache's limit by default (bytes). */ cap: 200 * 1048576,
};
export interface SpritePlan { step: number; tiles: number; perSheet: number; sheets: number }
/** The pictures of a video `duration` s long: every `step` s (10, or longer so there are no more than 180). */
export function spritePlan(duration: number): SpritePlan {
  const d = Math.max(0, duration || 0); const step = Math.max(SPRITE.step, Math.ceil(d / SPRITE.maxTiles));
  const tiles = d > 0 ? Math.min(SPRITE.maxTiles, Math.max(1, Math.ceil(d / step))) : 0; const perSheet = SPRITE.cols * SPRITE.rows;
  return { step, tiles, perSheet, sheets: Math.ceil(tiles / perSheet) };
}
/** The picture for time `t`: picture i is the frame at i × step. */
export const tileIndex = (t: number, p: SpritePlan): number => (p.tiles ? Math.max(0, Math.min(p.tiles - 1, Math.round(Math.max(0, t) / p.step))) : -1);
/** Where picture i is: its sheet, column and row. */
export function tilePlace(i: number, p: SpritePlan): { sheet: number; col: number; row: number } {
  const sheet = Math.floor(i / p.perSheet), k = i % p.perSheet; return { sheet, col: k % SPRITE.cols, row: Math.floor(k / SPRITE.cols) };
}
/** The nearest picture to i whose sheet is made (-1: none yet). */
export function nearestReady(i: number, p: SpritePlan, ready: ReadonlySet<number>): number {
  if (i < 0 || !ready.size) return -1;
  for (let d = 0; d < p.tiles; d++) for (const j of d ? [i - d, i + d] : [i]) if (j >= 0 && j < p.tiles && ready.has(tilePlace(j, p).sheet)) return j;
  return -1;
}
/** The order sheets are made in: the one around `at` s first, then the nearest on either side, the later first. */
export function sheetOrder(p: SpritePlan, at: number): number[] {
  if (!p.sheets) return []; const first = tilePlace(Math.max(0, tileIndex(at, p)), p).sheet; const out = [first];
  for (let d = 1; out.length < p.sheets; d++) for (const s of [first + d, first - d]) if (s >= 0 && s < p.sheets) out.push(s);
  return out;
}
/** The kept videos to let go — the least recently used first — so the rest fit in `cap` bytes (`keep`: the one
 *  playing, never let go). */
export function evict(entries: { key: string; bytes: number; at: number }[], cap: number, keep?: string): string[] {
  let total = entries.reduce((a, e) => a + e.bytes, 0); const out: string[] = [];
  for (const e of [...entries].sort((a, b) => a.at - b.at)) { if (total <= cap) break; if (e.key === keep) continue; out.push(e.key); total -= e.bytes; }
  return out;
}
/** An HDR picture (PQ, HLG) brought to SDR: linear light, BT.709 primaries, the Hable curve, then BT.709 again. */
export const HDR_TONEMAP = 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p';
/** The ffmpeg arguments of sheet `n`: only the key frames decoded (fast even for a long, heavy video), one every
 *  `step` s from the sheet's start, tone-mapped when HDR, scaled to 160 px wide and laid out 10 × 3, as one JPEG. */
export function sheetArgs(path: string, p: SpritePlan, n: number, out: string, hdr = false): string[] {
  const from = n * p.perSheet * p.step; const count = Math.min(p.perSheet, p.tiles - n * p.perSheet);
  return ['-y', '-hide_banner', '-nostdin', '-v', 'error', '-skip_frame', 'nokey', '-ss', String(from), '-t', String(count * p.step), '-i', path, '-map', '0:v:0', '-an', '-sn', '-dn',
    '-vf', `fps=1/${p.step}:round=down,${hdr ? `${HDR_TONEMAP},` : ''}scale=${SPRITE.width}:-2,tile=${SPRITE.cols}x${SPRITE.rows}`, '-frames:v', '1', '-q:v', '5', out];
}

/* ---------- the cache's index (the sheets themselves are files) ---------- */
const INDEX = 'kt.player.seekprev';
type Kept = Record<string, { sheets: Record<string, { path: string; bytes: number }>; at: number }>;
const loadIndex = (): Kept => { try { return JSON.parse(localStorage.getItem(INDEX) ?? '{}') as Kept; } catch { return {}; } };
const saveIndex = (k: Kept): void => { try { localStorage.setItem(INDEX, JSON.stringify(k)); } catch { /* full */ } };
const bytesOf = (e: Kept[string]): number => Object.values(e.sheets).reduce((a, s) => a + s.bytes, 0);
/** How much the previews kept on disk take (bytes). */
export const previewCacheSize = (): number => Object.values(loadIndex()).reduce((a, e) => a + bytesOf(e), 0);
/** «Clear preview cache»: every kept sheet removed. */
export async function clearPreviewCache(): Promise<void> {
  const k = loadIndex(); localStorage.removeItem(INDEX); const r = audioRoute();
  for (const e of Object.values(k)) for (const s of Object.values(e.sheets)) await r?.remove?.(s.path).catch(() => undefined);
}
/** Where previews are made: a local file and ffmpeg's route. */
export const canMakePreviews = (localPath?: string): boolean => !!localPath && !!audioRoute();
/** May they be made now: on a computer always; on a phone while charging, or on battery when allowed. */
export async function mayMakeNow(): Promise<boolean> {
  const r = audioRoute(); if (!r) return false; if (!r.phone || getPrefs().seekPreviewBattery) return true;
  try { const b = await (navigator as Navigator & { getBattery?(): Promise<{ charging: boolean }> }).getBattery?.(); return !!b?.charging; } catch { return false; }
}

/** One video's previews: sheets made in the background (`start`), a picture asked for at any time (`at`). */
export class SpriteSheets {
  readonly plan: SpritePlan; private urls = new Map<number, string>(); private ready = new Set<number>(); private stopped = false; private key: string;
  private listeners: (() => void)[] = []; private running = '';
  constructor(private path: string, duration: number, private hdr = false) { this.plan = spritePlan(duration); this.key = `${path}|${Math.round(duration)}${hdr ? '|hdr' : ''}`; }
  /** Told whenever a sheet is ready. */ onReady(f: () => void): void { this.listeners.push(f); }
  /** The picture for `t`: its sheet's address and where in it, the nearest made one meanwhile; null — none yet. */
  at(t: number): { url: string; col: number; row: number; exact: boolean } | null {
    const want = tileIndex(t, this.plan); const i = nearestReady(want, this.plan, this.ready); if (i < 0) return null;
    const pl = tilePlace(i, this.plan); return { url: this.urls.get(pl.sheet)!, col: pl.col, row: pl.row, exact: i === want };
  }
  get readyCount(): number { return this.ready.size; }
  /** Kept sheets shown at once; the rest made one at a time from `from` s outward, while `allowed`. */
  async start(from: number, allowed: () => Promise<boolean>): Promise<void> {
    const r = audioRoute(); if (!r || !this.plan.sheets) return;
    const idx = loadIndex(); const mine = idx[this.key] ?? { sheets: {}, at: 0 }; mine.at = Date.now(); idx[this.key] = mine; saveIndex(idx);
    for (const n of sheetOrder(this.plan, from)) {
      if (this.stopped) return;
      const had = mine.sheets[n];
      if (had) { const b = await readLocal(had.path).catch(() => null); if (b && b.length) { this.place(n, b); continue; } delete mine.sheets[n]; }
      if (!(await allowed()) || this.stopped) return;
      const id = `seekprev-${Date.now()}-${n}`; const out = (await r.temp(`${id}.jpg`)); this.running = id;
      let x = await r.run({ id, args: sheetArgs(this.path, this.plan, n, out, this.hdr) }).catch(() => null); this.running = '';
      // (An ffmpeg without the tone-mapping filters: the plain sheets from then on.)
      if (this.hdr && x?.code !== 0 && !this.stopped) { this.hdr = false; this.running = id; x = await r.run({ id, args: sheetArgs(this.path, this.plan, n, out) }).catch(() => null); this.running = ''; }
      if (this.stopped) { void r.remove?.(out).catch(() => undefined); return; }
      const b = x?.code === 0 ? await readLocal(out).catch(() => null) : null; if (!b || !b.length) { void r.remove?.(out).catch(() => undefined); continue; }
      this.place(n, b);
      const all = loadIndex(); const me = all[this.key] ?? { sheets: {}, at: Date.now() }; me.sheets[n] = { path: out, bytes: b.length }; me.at = Date.now(); all[this.key] = me;
      // (Past the limit: the least recently watched videos' sheets let go.)
      for (const k of evict(Object.entries(all).map(([key, e]) => ({ key, bytes: bytesOf(e), at: e.at })), SPRITE.cap, this.key)) { for (const s of Object.values(all[k].sheets)) void r.remove?.(s.path).catch(() => undefined); delete all[k]; }
      saveIndex(all);
      await new Promise((res) => window.setTimeout(res, 50));
    }
  }
  private place(n: number, b: Uint8Array): void {
    this.urls.set(n, URL.createObjectURL(new Blob([b as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }))); this.ready.add(n);
    for (const f of this.listeners) f();
  }
  stop(): void {
    this.stopped = true; if (this.running) cancelRun(this.running);
    for (const u of this.urls.values()) URL.revokeObjectURL(u); this.urls.clear(); this.ready.clear();
  }
}
function cancelRun(id: string): void {
  const d = window.kurokawaTools as unknown as { ffmpegCancel?(id: string): Promise<void> } | undefined; if (d?.ffmpegCancel) { void d.ffmpegCancel(id).catch(() => undefined); return; }
  void import('../native').then(({ ktPlugin }) => (ktPlugin() as unknown as { ffmpegCancel?(o: { id: string }): Promise<void> } | null)?.ffmpegCancel?.({ id })).catch(() => undefined);
}
