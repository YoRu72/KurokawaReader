// Seek-bar previews of a stream (a link from an add-on or a debrid service — not a file on this device): no sheets made
// ahead, the whole stream is not read. Instead the picture of the moment under the pointer is asked of ffmpeg when it
// is hovered — one frame, from a seek into the link, on the same 10 s grid the local sheets use —, then the pictures
// on either side of it, one at a time; the newest hover goes first, older asks are dropped. The nearest picture made
// so far shows meanwhile. Pictures are kept in memory for this playing only (a signed link expires; nothing on disk).
// HDR tone-mapped as the sheets are. A torrent still downloading has none (a far seek would steal its pieces).
// Ported from Harbor's src-tauri/src/thumbs.rs (MIT) — its hidden second mpv — onto our ffmpeg route.
import { audioRoute } from './subsyncRun';
import { readLocal } from './files';
import { SPRITE, HDR_TONEMAP, spritePlan, tileIndex, type SpritePlan } from './seekSprite';

/** The ffmpeg arguments of the frame at `at` s of `url`: the seek before the input (the server's ranges), a network
 *  read that gives up after 8 s of silence, the first video picture only, 160 px wide. */
export function frameArgs(url: string, at: number, out: string, headers?: Record<string, string>, hdr = false): string[] {
  const hs = headers && Object.keys(headers).length ? ['-headers', Object.entries(headers).map(([k, v]) => `${k}: ${v}\r\n`).join('')] : [];
  return ['-y', '-hide_banner', '-nostdin', '-v', 'error', ...hs, '-rw_timeout', '8000000', '-ss', String(Math.max(0, at)), '-i', url, '-map', '0:v:0', '-an', '-sn', '-dn',
    '-frames:v', '1', '-vf', `${hdr ? `${HDR_TONEMAP},` : ''}scale=${SPRITE.width}:-2`, '-q:v', '5', out];
}
/** What to make next: the newest wanted picture, then its neighbours outward (two each side), none already made. Pure. */
export function nextWanted(want: number, made: ReadonlySet<number>, failed: ReadonlySet<number>, tiles: number): number[] {
  if (want < 0 || !tiles) return [];
  const out: number[] = [];
  for (const j of [want, want + 1, want - 1, want + 2, want - 2]) if (j >= 0 && j < tiles && !made.has(j) && !failed.has(j)) out.push(j);
  return out;
}
/** The made picture nearest to `i` (-1: none yet). */
export function nearestMade(i: number, made: ReadonlySet<number>): number {
  let best = -1, d = Infinity; for (const j of made) { const e = Math.abs(j - i); if (e < d || (e === d && j > best)) { best = j; d = e; } } return best;
}

export class StreamFrames {
  readonly plan: SpritePlan; private urls = new Map<number, string>(); private failed = new Set<number>();
  private listeners: (() => void)[] = []; private stopped = false; private busy = false; private want = -1; private running = ''; private seq = 0;
  constructor(private url: string, private headers: Record<string, string> | undefined, duration: number, private hdr = false, private allowed: () => Promise<boolean> = async () => true) { this.plan = spritePlan(duration); }
  onReady(f: () => void): void { this.listeners.push(f); }
  /** The picture for `t` (made on demand: this asks for it), the nearest made one meanwhile; null — none yet. */
  at(t: number): { url: string; col: number; row: number; exact: boolean; single: true } | null {
    const i = tileIndex(t, this.plan); if (i < 0) return null;
    if (i !== this.want) { this.want = i; void this.work(); }
    const j = this.urls.has(i) ? i : nearestMade(i, new Set(this.urls.keys())); if (j < 0) return null;
    return { url: this.urls.get(j)!, col: 0, row: 0, exact: j === i, single: true };
  }
  get readyCount(): number { return this.urls.size; }
  private async work(): Promise<void> {
    if (this.busy || this.stopped) return; const r = audioRoute(); if (!r) return; this.busy = true;
    try {
      for (;;) {
        const n = nextWanted(this.want, new Set(this.urls.keys()), this.failed, this.plan.tiles)[0];
        // (A link ffmpeg cannot read at all — three misses and nothing made: no more asks this playing.)
        if (n === undefined || this.stopped || (this.failed.size >= 3 && !this.urls.size) || !(await this.allowed())) return;
        const id = `streamprev-${Date.now()}-${++this.seq}`; const out = await r.temp(`${id}.jpg`); this.running = id;
        let x = await r.run({ id, args: frameArgs(this.url, n * this.plan.step, out, this.headers, this.hdr) }).catch(() => null); this.running = '';
        // (An ffmpeg without the tone-mapping filters: plain pictures from then on.)
        if (this.hdr && x?.code !== 0 && !this.stopped) { this.hdr = false; this.running = id; x = await r.run({ id, args: frameArgs(this.url, n * this.plan.step, out, this.headers) }).catch(() => null); this.running = ''; }
        const b = x?.code === 0 && !this.stopped ? await readLocal(out).catch(() => null) : null; void r.remove?.(out).catch(() => undefined);
        if (this.stopped) return;
        if (!b || !b.length) { this.failed.add(n); continue; }
        this.urls.set(n, URL.createObjectURL(new Blob([b as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' })));
        for (const f of this.listeners) f();
      }
    } finally { this.busy = false; }
  }
  stop(): void {
    this.stopped = true;
    if (this.running) { const id = this.running; const d = window.kurokawaTools as unknown as { ffmpegCancel?(id: string): Promise<void> } | undefined; if (d?.ffmpegCancel) void d.ffmpegCancel(id).catch(() => undefined); else void import('../native').then(({ ktPlugin }) => (ktPlugin() as unknown as { ffmpegCancel?(o: { id: string }): Promise<void> } | null)?.ffmpegCancel?.({ id })).catch(() => undefined); }
    for (const u of this.urls.values()) URL.revokeObjectURL(u); this.urls.clear();
  }
}
