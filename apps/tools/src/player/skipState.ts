// The skip button's life and auto-skip, with a clock of the caller's own (pure: the host in skipHost.ts draws it).
// Each kind has a mode — off, a button, or skipped by itself (auto) —: the episode's parts from Settings → Player →
// Skipping, a sponsor stretch from the player's own «Sponsor segments» choice, a silence from «Skip silences» (auto
// or off; never a button, never a toast — jumped over quietly, as before).
// - Playback enters a part → the button shows, labelled by kind, and stays while playback is inside the part (as
//   Harbor's). After 10 s (counted only while the controls are hidden and playback runs) it turns quiet (tucked). Its X
//   (dismiss) tucks it into the controls: shown again only with them, as long as playback is inside the part. A part of
//   the same kind starting within the grace keeps it as it is.
// - Auto-skip: each part at most once per play, only while playing, not while scrubbing, and never a part the user
//   sought into on purpose. Undo puts playback back where it was before the skip (by default the part's start) and
//   leaves that part alone afterwards.
import { activeAt, skipKindOf, skipTarget, segId, type Segment, type SkipKind } from './segments';

export const SKIP_SHOW_MS = 10_000;
/** How long «Undo skip» stays after a skip (Harbor's 4 s). */
export const UNDO_MS = 4000;
export type SkipMode = 'off' | 'button' | 'auto';
export interface SkipPrefs { mode: Record<SkipKind, SkipMode> }
export const SKIP_DEFAULTS: SkipPrefs = { mode: { intro: 'button', recap: 'button', outro: 'button', preview: 'button', sponsor: 'button', silence: 'off' } };
/** A silence is left this far before its end (the sound's first syllable kept). */
export const SILENCE_LEAD = 0.2;

export interface SkipTick { controls: boolean; playing: boolean; scrubbing: boolean; prefs: SkipPrefs }
export interface SkipView {
  /** The part shown (null: no button). */ seg: Segment | null;
  /** Floating by itself (counting), or shown because the controls are (tucked). */ mode: 'none' | 'float' | 'tucked';
  /** 0..1 of the 10 s used. */ progress: number;
  /** An auto-skip to make now (`quiet`: a silence — no toast). */ auto?: { seg: Segment; kind: SkipKind; to: number; offerNext: boolean; quiet: boolean };
}
/** A part's mode (a mixed part of no known side goes by the intro's, never by itself). */
export function modeOf(s: Segment, p: SkipPrefs): SkipMode {
  const k = skipKindOf(s); if (k) return p.mode[k];
  return p.mode.intro === 'off' ? 'off' : 'button';
}

export class SkipState {
  segs: Segment[] = []; duration = 0;
  private active: Segment | null = null; private used = 0; private last = 0; private tucked = false; private dismissed = false;
  private autoDone = new Set<string>(); private noAuto = new Set<string>();
  constructor(private now: () => number) {}
  setSegments(segs: Segment[], duration: number): void { this.segs = segs; this.duration = duration; }
  /** A seek the user made (the bar, keys, chapters…): a part it lands in is never auto-skipped. */
  userSeek(to: number): void { for (const s of this.segs) if (s.kind !== 'silence' && to >= s.start && to < s.end) this.noAuto.add(segId(s)); }
  /** Undo of a skip: back to where playback was (`from`; else the part's start), and that part left alone. */
  undo(seg: Segment, from?: number): number { this.noAuto.add(segId(seg)); this.autoDone.add(segId(seg)); return from ?? seg.start; }
  /** The button's X: tucked into the controls for the rest of this part. */
  dismiss(): void { this.tucked = true; this.dismissed = true; }
  /** The button pressed (or its key): where to go. Pressed means seen: no auto-skip of it after. */
  press(seg: Segment): { to: number; scene: boolean; offerNext: boolean } { this.autoDone.add(segId(seg)); return skipTarget(this.segs, seg, this.duration); }
  tick(t: number, o: SkipTick): SkipView {
    const n = this.now(); const dt = this.last ? Math.max(0, n - this.last) : 0; this.last = n;
    const seg = activeAt(this.segs, t, this.active, (s) => modeOf(s, o.prefs) !== 'off');
    if (seg !== this.active) { this.active = seg; this.used = 0; this.tucked = false; this.dismissed = false; }
    if (!seg) return { seg: null, mode: 'none', progress: 0 };
    const kind = skipKindOf(seg); const mode = modeOf(seg, o.prefs); const id = segId(seg);
    const quiet = seg.kind === 'silence';
    if (kind && mode === 'auto' && !this.autoDone.has(id) && (quiet || !this.noAuto.has(id)) && o.playing && !o.scrubbing && t >= seg.start) {
      this.autoDone.add(id);
      const to = quiet ? { to: Math.max(seg.start, seg.end - SILENCE_LEAD), offerNext: false } : skipTarget(this.segs, seg, this.duration);
      return { seg: null, mode: 'none', progress: 0, auto: { seg, kind, to: to.to, offerNext: to.offerNext, quiet } };
    }
    if (quiet) return { seg: null, mode: 'none', progress: 0 };
    if (!o.controls && !this.tucked) { if (o.playing) this.used += dt; if (this.used >= SKIP_SHOW_MS) this.tucked = true; }
    const progress = Math.min(1, this.used / SKIP_SHOW_MS);
    if (o.controls) return { seg, mode: this.tucked ? 'tucked' : 'float', progress };
    return this.dismissed ? { seg: null, mode: 'none', progress: 1 } : { seg, mode: this.tucked ? 'tucked' : 'float', progress };
  }
}
