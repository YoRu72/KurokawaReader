// Capture — the shapes the engine passes around (stills, grids and GIF moments taken from a video). Shared by the
// player's Capture sheet (CP1), the Capture section (CP2) and the clip editor (CP3).

/** One sampled frame (2–4 a second) of the low-resolution scan. */
export interface Sample {
  /** Seconds from the start of the file. */
  t: number;
  /** Mean brightness, 0–255. */
  luma: number;
  /** 64-bit perceptual hash, [high 32 bits, low 32 bits]. */
  hash: [number, number];
  /** Variance of the Laplacian at the scan's size (higher = sharper). */
  sharp: number;
  /** Mean absolute difference from the sample before, 0–255. */
  motion: number;
  /** Dominant colour [r, g, b]. */
  color: [number, number, number];
  /** Colour signature: the mean colour of each quarter [r,g,b ×4] (two picks of one shot look alike here). */
  sig?: number[];
  /** Share (0–1) of skin-toned pixels in the middle of the frame: a face or a person likely there. */
  skin?: number;
}

/** A scene boundary: a hard cut (`from` = `to`) or a transition — a fade or a dissolve — spanning `from`…`to`. */
export interface Cut { at: number; from: number; to: number; kind: 'cut' | 'dissolve' | 'fade' }
export interface Scene {
  index: number; start: number; end: number; length: number;
  /** Mean motion and brightness of its samples; its dominant colour (the middle sample's). */
  motion: number; luma: number; color: [number, number, number];
  /** Index (into the scan's samples) of its sharpest usable sample, or -1 when it has none. */
  best: number;
  /** Indices of its samples [first, last]. */
  samples: [number, number];
}
export type RangeKind = 'opening' | 'ending' | 'credits' | 'preview';
/** A marked stretch to leave out: from the file's chapters, by detection, or set by hand. */
export interface MarkedRange { kind: RangeKind; start: number; end: number; source: 'chapters' | 'detected' | 'user'; confidence: number }

export interface Chapter { start: number; end: number; title: string }
/** A subtitle line, for GIF moments bound to a line and for telling dialogue from karaoke. */
export interface CueLite { start: number; end: number; text: string; karaoke?: boolean; /** A sign (placed or drawn on-screen text), not speech. */ sign?: boolean }

export interface ScanResult {
  /** The file's identity: path + size + mtime. */
  key: string;
  duration: number;
  fps: number;
  width: number; height: number;
  samples: Sample[];
  cuts: Cut[];
  scenes: Scene[];
  ranges: MarkedRange[];
  /** Seconds scanned so far (a resumed scan goes on from here); `duration` when complete. */
  scanned: number;
  complete: boolean;
}

export type PickReason = 'sharpest' | 'random' | 'reroll' | 'nudged' | 'fallback' | 'manual';
export interface Pick {
  t: number;
  /** The scene it is in (-1 when unknown). */
  scene: number;
  /** Which of the N stretches of the kept runtime it stands for (-1 for a hand-made one). */
  bucket: number;
  reason: PickReason;
  /** Unticked in the preview: not saved. */
  off?: boolean;
}
export interface GifMoment { start: number; end: number; scene: number; bucket: number; reason: 'motion' | 'loop' | 'line'; /** Hash distance between its first and last sample (small = loops well). */ loop: number; cue?: string }

export interface PickOptions {
  /** Leave out the marked ranges (opening, ending, credits, preview). */
  skipRanges: boolean;
  /** Ranges to use instead of the scan's own (callers' overrides). */
  ranges?: MarkedRange[];
  /** Drop near-duplicates (hash distance below `dupDistance`). */
  dropDupes: boolean;
  dupDistance?: number;
  /** Reject black/near-black, mid-transition and blurred frames. */
  rejectBad: boolean;
  /** Seeded shuffle among the good candidates (same seed = same set); off = the best of each stretch. */
  random: boolean;
  seed: number;
}
export interface GifOptions extends PickOptions { minLen: number; maxLen: number; /** Bound each moment by one subtitle line. */ byLine: boolean; cues?: CueLite[] }
