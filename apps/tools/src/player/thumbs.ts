// The seek bar's preview: over the bar while the pointer hovers it (a computer) or a finger drags it (a phone) — the
// time at once, and a small picture of that moment from the video's preview sheets (seekSprite.ts: a local file's,
// made in the background; the nearest picture made so far meanwhile). No sheets (a stream): the time alone. With
// chapters (seekMarks.ts), the chapter's name under the time in the pill.
import { SPRITE } from './seekSprite';
import { zoomOf } from '../ui/zoomOf';
/** Where the pictures come from: a local file's sheets (seekSprite.ts) or a stream's frames (streamFrames.ts). */
export interface PreviewSource { at(t: number): { url: string; col: number; row: number; exact: boolean; single?: boolean } | null; onReady(f: () => void): void; stop(): void }

export class SeekPreview {
  private pic: HTMLElement; private label: HTMLElement; private lastT = -1;
  readonly el: HTMLElement;
  constructor(private sheets: PreviewSource | null, private fmt: (s: number) => string, private aspect: () => number, private chapter: (t: number) => string = () => '') {
    this.pic = document.createElement('i'); this.pic.className = 'kt-preview-pic'; this.pic.hidden = true;
    this.label = document.createElement('b');
    this.el = document.createElement('div'); this.el.className = 'kt-preview'; this.el.hidden = true; this.el.append(this.pic, this.label);
    // (A sheet made while the preview is up: its picture shown at once.)
    sheets?.onReady(() => { if (!this.el.hidden && this.lastT >= 0) this.draw(this.lastT); });
  }
  private draw(t: number): void {
    const p = this.sheets?.at(t); if (!p) { this.pic.hidden = true; this.el.classList.remove('has-pic'); return; }
    const a = this.aspect(); const h = Math.round(SPRITE.width / (a > 0.2 && a < 5 ? a : 16 / 9));
    const s = this.pic.style; s.width = `${SPRITE.width}px`; s.height = `${h}px`; s.backgroundImage = `url("${p.url}")`;
    s.backgroundSize = p.single ? `${SPRITE.width}px ${h}px` : `${SPRITE.cols * SPRITE.width}px ${SPRITE.rows * h}px`; s.backgroundPosition = `${-p.col * SPRITE.width}px ${-p.row * h}px`;
    this.pic.hidden = false; this.pic.dataset.exact = String(p.exact); this.el.classList.add('has-pic');
  }
  /** Shown at `x` px within a box `barWidth` wide, for time `t`. */
  show(t: number, x: number, barWidth: number): void {
    this.lastT = t; this.el.hidden = false; this.label.textContent = this.fmt(t); this.draw(t);
    const name = this.chapter(t); if (name) { const c = document.createElement('span'); c.className = 'kt-pill-chap'; c.dir = 'auto'; c.textContent = name; this.label.append(c); }
    const w = this.el.offsetWidth || SPRITE.width;
    // (`x` and `barWidth` are the window's px: in the picture's own, divided by its zoom — the interface size, pcwide.css.)
    const z = zoomOf(this.el); this.el.style.left = `${Math.max(0, Math.min(barWidth / z - w, x / z - w / 2))}px`;
  }
  hide(): void { this.el.hidden = true; this.lastT = -1; }
  dispose(): void { this.sheets?.stop(); this.el.remove(); }
}
