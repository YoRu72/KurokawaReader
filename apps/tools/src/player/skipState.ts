// The skip button's life and auto-skip, with a clock of the caller's own (pure: the host in skipHost.ts draws it).
// - Playback enters a part → the button shows, labelled by kind. It stays 10 s (counted only while the controls are
//   hidden), then tucks into the controls: shown again whenever the controls are, as long as playback is inside the
//   part. A part of the same kind starting within the grace keeps it as it is.
// - Auto-skip (per kind, off unless switched on): each part at most once per play, only while playing, not while
//   scrubbing, and never a part the user sought into on purpose. Undo puts playback back at the part's start and
//   leaves that part alone afterwards.
import { activeAt, skipKindOf, skipTarget, segId, type Segment, type SkipKind } from './segments';

export const SKIP_SHOW_MS = 10_000;
export interface SkipPrefs { buttons: boolean; auto: Record<SkipKind, boolean> }
export const SKIP_DEFAULTS: SkipPrefs = { buttons: true, auto: { intro: false, recap: false, outro: false, preview: false } };

export interface SkipTick { controls: boolean; playing: boolean; scrubbing: boolean; prefs: SkipPrefs }
export interface SkipView {
  /** The part shown (null: no button). */ seg: Segment | null;
  /** Floating by itself (counting), or shown because the controls are (tucked). */ mode: 'none' | 'float' | 'tucked';
  /** 0..1 of the 10 s used. */ progress: number;
  /** An auto-skip to make now. */ auto?: { seg: Segment; kind: SkipKind; to: number; offerNext: boolean };
}

export class SkipState {
  segs: Segment[] = []; duration = 0;
  private active: Segment | null = null; private used = 0; private last = 0; private tucked = false;
  private autoDone = new Set<string>(); private noAuto = new Set<string>();
  constructor(private now: () => number) {}
  setSegments(segs: Segment[], duration: number): void { this.segs = segs; this.duration = duration; }
  /** A seek the user made (the bar, keys, chapters…): a part it lands in is never auto-skipped. */
  userSeek(to: number): void { for (const s of this.segs) if (to >= s.start && to < s.end) this.noAuto.add(segId(s)); }
  /** Undo of an auto-skip: back to the part's start, and that part left alone. */
  undo(seg: Segment): number { this.noAuto.add(segId(seg)); this.autoDone.add(segId(seg)); return seg.start; }
  /** The button pressed (or its key): where to go. Pressed means seen: no auto-skip of it after. */
  press(seg: Segment): { to: number; scene: boolean; offerNext: boolean } { this.autoDone.add(segId(seg)); return skipTarget(this.segs, seg, this.duration); }
  tick(t: number, o: SkipTick): SkipView {
    const n = this.now(); const dt = this.last ? Math.max(0, n - this.last) : 0; this.last = n;
    const seg = activeAt(this.segs, t, this.active);
    if (seg !== this.active) { this.active = seg; this.used = 0; this.tucked = false; }
    if (!seg || !o.prefs.buttons && !this.autoWanted(seg, o)) return { seg: null, mode: 'none', progress: 0 };
    const kind = skipKindOf(seg);
    if (kind && this.autoWanted(seg, o) && o.playing && !o.scrubbing && t >= seg.start) {
      this.autoDone.add(segId(seg)); const to = skipTarget(this.segs, seg, this.duration);
      return { seg: null, mode: 'none', progress: 0, auto: { seg, kind, to: to.to, offerNext: to.offerNext } };
    }
    if (!o.prefs.buttons) return { seg: null, mode: 'none', progress: 0 };
    if (!o.controls && !this.tucked) { if (o.playing) this.used += dt; if (this.used >= SKIP_SHOW_MS) this.tucked = true; }
    const progress = Math.min(1, this.used / SKIP_SHOW_MS);
    if (o.controls) return { seg, mode: this.tucked ? 'tucked' : 'float', progress };
    return this.tucked ? { seg: null, mode: 'none', progress: 1 } : { seg, mode: 'float', progress };
  }
  private autoWanted(seg: Segment, o: SkipTick): boolean {
    const k = skipKindOf(seg); const id = segId(seg);
    return !!k && !!o.prefs.auto[k] && !this.autoDone.has(id) && !this.noAuto.has(id);
  }
}
