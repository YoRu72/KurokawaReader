// GIF — the preview's pictures: a stretch of the source taken by ffmpeg as small JPEGs (plan.ts planPreview) into a
// folder of their own, read as they appear, and kept as decoded pictures only around what is being shown. The stretch
// is the project's range with a little on either side, so an end moved a second is there at once; one outside it is
// taken anew, the old pictures shown until the new ones come. The folder goes when the preview is closed.
import type { CaptureIO } from '../capture/io';
import { planPreview, previewName } from './plan';
import type { GifSource } from './project';
import { workFolder, type Work } from './work';

export type Pic = { width: number; height: number; close?(): void };
export interface StoreOptions {
  /** The pictures' longest side. */ side: number; /** How many decoded pictures are kept. */ keep: number;
  /** Something changed: more pictures are there, or it failed. */ onChange(): void;
  /** One JPEG decoded (the page's createImageBitmap; the tests' own). */ decode?(b: Uint8Array): Promise<Pic>;
}
/** The stretch on the disk: from where, how many pictures a second, how many in all and how many so far. */
export interface Stretch { from: number; to: number; rate: number; count: number; have: number; done: boolean }
type Run = Stretch & { id: string; work: Work | null; jpeg: Map<number, Promise<Uint8Array | null>>; dead: boolean };

/** Seconds kept on either side of the range; a source this short is taken whole. */
const PAD = 2; const WHOLE_UP_TO = 20;
/** The stretch wanted for a range: with its margins, inside the source. */
export function stretchFor(src: Pick<GifSource, 'kind' | 'dur'>, a: number, b: number): [number, number] {
  return src.kind !== 'video' || src.dur <= WHOLE_UP_TO ? [0, src.dur] : [Math.max(0, a - PAD), Math.min(src.dur, b + PAD)];
}
/** The picture on at a moment: the last that had begun. */
export const pictureAt = (s: Pick<Stretch, 'from' | 'rate' | 'count'>, t: number): number => Math.min(s.count - 1, Math.max(0, Math.floor((t - s.from) * s.rate + 0.05)));

let serial = 0;
export class FrameStore {
  error: string | null = null;
  private now: Run | null = null; private next: Run | null = null; private pics = new Map<string, Pic>(); private coming = new Map<string, Promise<void>>(); private closed = false; private timer = 0;
  constructor(private src: GifSource, private io: CaptureIO, private o: StoreOptions) {}
  /** The stretch being shown (and, while another is taken, its progress is `loading`). */
  get stretch(): Stretch | null { return this.now; }
  get loading(): boolean { const r = this.next ?? this.now; return !!r && !r.done && !this.error; }

  /** The range on the screen: its pictures are taken unless they are there. `now`: without waiting for the hand to rest. */
  want(a: number, b: number, now = false): void {
    if (this.closed) return; const cur = this.next ?? this.now; const [x, y] = stretchFor(this.src, a, b); clearTimeout(this.timer);
    if (cur && !this.error && a >= cur.from - 0.02 && b <= cur.to + 0.02) return;
    if (now || !cur) void this.take(x, y); else this.timer = setTimeout(() => void this.take(x, y), 300) as unknown as number;
  }
  /** Taken again after a failure. */
  retry(a: number, b: number): void { this.error = null; const [x, y] = stretchFor(this.src, a, b); void this.take(x, y); }

  private async take(from: number, to: number): Promise<void> {
    this.error = null; if (this.next) this.end(this.next); const id = `gifprev${Date.now().toString(36)}${++serial}`; const plan = planPreview(this.src, from, to, this.o.side);
    const r: Run = { id, from, to, rate: plan.rate, count: plan.count, have: 0, done: false, work: null, jpeg: new Map(), dead: false }; this.next = r; if (!this.now) this.show(r); this.o.onChange();
    let log = '', code = 1;
    try {
      r.work = await workFolder(this.io, id); if (r.dead) { await r.work.drop(); return; }
      const args = await r.work.fill(plan.args, plan.files); const watch = setInterval(() => void this.count(r), 300);
      try { ({ code, log } = await this.io.ff(args, id)); } finally { clearInterval(watch); }
    } catch (e) { log = (e as Error).message; }
    // (Ended meanwhile: what ffmpeg still wrote after the folder went is taken away too.)
    if (r.dead) { await r.work?.drop(); return; } await this.count(r, true); if (r.dead) return;
    // (A film cut short gives fewer pictures than it promised: those there are used.)
    if (!r.have) { this.error = code === 0 ? 'no frame decoded' : log.split(/[\r\n]+/).filter((l) => l.trim()).pop()?.slice(0, 200) || 'ffmpeg'; if (this.next === r) this.next = null; if (this.now === r) this.now = null; this.end(r); this.o.onChange(); return; }
    r.count = r.have; r.done = true; this.show(r); this.o.onChange();
  }
  /** The pictures written so far: one is whole once the next has been begun, all of them when the run has ended. */
  private async count(r: Run, all = false): Promise<void> {
    if (!r.work || r.dead) return; const n = (await this.io.names(r.work.dir)).filter((x) => /^p\d+\.jpg$/.test(x)).length; const have = all ? n : Math.max(0, n - 1);
    if (r.dead || have <= r.have) return; r.have = have; if (this.next === r) this.show(r); this.o.onChange();
  }
  /** A stretch becomes the one shown; the one before it goes. */
  private show(r: Run): void { if (this.next === r && (r.have || !this.now)) { const old = this.now; this.now = r; if (r.done) this.next = null; if (old && old !== r) this.end(old); } else if (this.now === r && r.done && this.next === r) this.next = null; }
  private end(r: Run): void {
    r.dead = true; if (!r.done) void this.io.cancel(r.id).catch(() => undefined); void r.work?.drop(); r.jpeg.clear();
    for (const [k, p] of this.pics) if (k.startsWith(`${r.id}:`)) { p.close?.(); this.pics.delete(k); }
  }

  private file(r: Run, i: number): Promise<Uint8Array | null> { let j = r.jpeg.get(i); if (!j) { j = this.io.read(this.io.join(r.work!.dir, previewName(i))).catch(() => null); r.jpeg.set(i, j); void j.then((b) => { if (!b?.length) r.jpeg.delete(i); }); } return j; }
  private async load(r: Run, i: number): Promise<void> {
    const k = `${r.id}:${i}`; if (this.pics.has(k)) return; let c = this.coming.get(k);
    if (!c) { c = (async () => { const b = await this.file(r, i); if (!b?.length || r.dead) return; const p = await (this.o.decode ?? ((x) => createImageBitmap(new Blob([x as BlobPart], { type: 'image/jpeg' }))))(b).catch(() => null); if (!p) return; if (r.dead || this.closed) { p.close?.(); return; } this.pics.set(k, p); this.trim(); })().finally(() => this.coming.delete(k)); this.coming.set(k, c); }
    await c;
  }
  private trim(): void { while (this.pics.size > this.o.keep) { const [k, p] = this.pics.entries().next().value!; p.close?.(); this.pics.delete(k); } }
  /** The picture of a moment, decoded; null while it is not there yet (it is asked for). `ahead`: moments wanted next. */
  at(t: number, ahead: number[] = []): Pic | null {
    const r = this.now; if (!r?.work || !r.have) return null; const pick = (x: number) => Math.min(pictureAt(r, x), r.have - 1); const i = pick(t); const k = `${r.id}:${i}`; const p = this.pics.get(k);
    if (p) { this.pics.delete(k); this.pics.set(k, p); } else void this.load(r, i).then(() => { if (!r.dead) this.o.onChange(); });
    for (const x of ahead.slice(0, Math.max(0, this.o.keep - 4))) void this.load(r, pick(x)); return p ?? null;
  }
  /** Whether the moment's own picture has been taken already. */
  taken(t: number): boolean { const r = this.now; return !!r && (r.done || pictureAt(r, t) < r.have) && t >= r.from - 0.05 && t <= r.to + 0.05; }
  /** The JPEG of a moment (the strip's pictures). */
  async jpeg(t: number): Promise<Uint8Array | null> { const r = this.now; return r?.work && r.have ? this.file(r, Math.min(pictureAt(r, t), r.have - 1)) : null; }
  /** The disk and the memory given back while nobody looks; `want` takes the pictures again. */
  rest(): void { clearTimeout(this.timer); for (const r of [this.now, this.next]) if (r && !r.dead) this.end(r); this.now = this.next = null; for (const p of this.pics.values()) p.close?.(); this.pics.clear(); }
  async close(): Promise<void> { this.closed = true; this.rest(); }
}
