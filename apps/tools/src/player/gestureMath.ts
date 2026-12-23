// The phone player's touch gestures as plain numbers (Tools 0.26.7), tested alone: which way a drag goes, how far a
// sideways swipe seeks, how a vertical drag moves the DEVICE's volume (its steps, then the boost above full) and the
// window's brightness, and the seeks a drag sends (a few at most, coarse while moving, exact at the end).
// The thresholds follow a long-used Android player's gesture handling (see NOTICE.md).

/** Change per pixel of vertical drag: the whole range in about 455 px — 0…1 brightness, 0…max steps, 0…cap boost. */
export const SENS = 0.0022;
/** Pixels a finger must move before its drag is classed; one axis must lead the other by this ratio. */
export const AXIS_PX = 20, AXIS_RATIO = 1.5;
/** Pixels of the screen's edges where a vertical drag is left to the system (Back gesture, status and nav bars). */
export const EDGE_PX = 24;
/** A sideways swipe seeks once it is 30 px long, flat enough (within ~70° of horizontal) and 100 ms old (not a tap). */
export const SEEK_START_PX = 30, SEEK_FLAT = 2.75, SEEK_AFTER_MS = 100;
/** Seconds per pixel of a sideways swipe at 100 % sensitivity. */
export const SEEK_SEC_PER_PX = 0.05;
/** Seeks while dragging are sent at most this often (a file here; a stream). */
export const COALESCE_LOCAL_MS = 40, COALESCE_REMOTE_MS = 150;
/** Videos shorter than this seek exactly even while dragging (a keyframe could be the whole video away). */
export const EXACT_UNDER_S = 120;

/** The drag's axis once it has moved far enough; null while undecided. */
export function axisOf(dx: number, dy: number): 'x' | 'y' | null {
  const ax = Math.abs(dx), ay = Math.abs(dy); if (ax <= AXIS_PX && ay <= AXIS_PX) return null;
  return ax > ay * AXIS_RATIO ? 'x' : ay > ax * AXIS_RATIO ? 'y' : null;
}
/** A vertical drag that starts on an edge of the screen is the system's. */
export const nearEdge = (x: number, y: number, w: number, h: number, edge = EDGE_PX): boolean => x < edge || x > w - edge || y < edge || y > h - edge;
/** Whether a sideways swipe has become a seek. */
export const seekStarts = (dx: number, dy: number, ms: number): boolean => Math.abs(dx) > SEEK_START_PX && Math.abs(dy) < Math.abs(dx) * SEEK_FLAT && ms > SEEK_AFTER_MS;
/** Where a swipe lands: the start plus the distance in seconds, held in 0…duration. `sens` in % (100 = 0.05 s/px). */
export function seekTarget(startT: number, dx: number, duration: number, sens = 100): number {
  const to = startT + dx * SEEK_SEC_PER_PX * (sens / 100); const d = Number.isFinite(duration) && duration > 0 ? duration : Infinity;
  return Math.max(0, Math.min(d, to));
}
/** m:ss or h:mm:ss. */
export const clock = (s: number): string => { const a = Math.max(0, Math.round(s)); const h = Math.floor(a / 3600), m = Math.floor((a % 3600) / 60), x = a % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`; };
/** The swipe's words: where it lands and by how much («12:40 (+0:35)»). */
export const seekText = (to: number, from: number): string => `${clock(to)} (${to - from >= 0 ? '+' : '−'}${clock(Math.abs(to - from))})`;
/** The seek mode while dragging: exact for short videos, keyframes otherwise. */
export const dragSeekMode = (duration: number): 'exact' | 'keyframes' => (duration > 0 && duration < EXACT_UNDER_S ? 'exact' : 'keyframes');

/** Seeks sent at most every `ms`: the last asked wins; `flush` sends what is pending at once. */
export function coalescer(send: (t: number) => void, ms: number, timer = { now: () => Date.now(), set: (f: () => void, d: number) => setTimeout(f, d) as unknown as number, clear: (id: number) => clearTimeout(id) }) {
  let last = -Infinity, pending: number | null = null, id = 0;
  const fire = () => { id = 0; if (pending === null) return; last = timer.now(); const t = pending; pending = null; send(t); };
  return {
    ask(t: number) { pending = t; const wait = ms - (timer.now() - last); if (wait <= 0) { if (id) { timer.clear(id); id = 0; } fire(); } else if (!id) id = timer.set(fire, wait); },
    flush() { if (id) { timer.clear(id); id = 0; } fire(); },
    drop() { if (id) { timer.clear(id); id = 0; } pending = null; },
  };
}

/** The device's media volume during one vertical drag: its steps, and the boost (the player's own volume above 100 %,
 *  `cap` % at most) once the device is at its last step — dragging further up raises the boost, dragging down lowers
 *  the boost first and then the device. Each part counts from where the finger was when it took over. */
export interface Vol { step: number; max: number; boost: number }
export function volumeDrag(start: Vol, startY: number, cap: number) {
  let step = start.step, boost = Math.max(100, start.boost);
  // (Both parts count from the touch's start until the drag passes from one to the other: then from there.)
  let devFrom: number | null = step, devY = startY, boostFrom: number | null = boost, boostY = startY;
  return {
    move(y: number): Vol {
      const amount = y - startY; const extra = boost - 100;
      const boosting = cap > 0 && step === start.max && ((extra < cap && amount < 0) || (extra > 0 && extra <= cap && amount > 0));
      if (boosting) {
        if (boostFrom === null) { boostFrom = boost; boostY = y; } devFrom = null;
        boost = Math.max(100, Math.min(100 + cap, boostFrom + Math.trunc((boostY - y) * Math.max(1, cap) * SENS)));
      } else {
        if (devFrom === null) { devFrom = step; devY = y; } boostFrom = null;
        step = Math.max(0, Math.min(start.max, devFrom + Math.trunc((devY - y) * start.max * SENS)));
      }
      return { step, max: start.max, boost };
    },
  };
}
/** The level shown: the device's share (0…100 %), its steps, and the boost above full when on. */
export const volumeLabel = (v: Vol): { pct: number; steps: string; boost: number } => ({ pct: v.max ? Math.round((v.step / v.max) * 100) : 0, steps: `${v.step}/${v.max}`, boost: Math.max(0, v.boost - 100) });

/** Where the brightness starts: the window's own level when set, else the system's (read only), else the middle. */
export const brightnessStart = (windowLevel: number, systemLevel: number): number => (windowLevel >= 0 ? windowLevel : systemLevel >= 0 ? systemLevel : 0.5);
/** How far past the bottom a brightness drag goes on before it means «Auto»: follow the phone again (about 45 px). */
export const AUTO_PAST = 0.1;
/** A brightness drag's level, or null once it is pulled past the bottom: follow the phone. */
export const brightnessStep = (start: number, startY: number, y: number): number | null => (start + (startY - y) * SENS < -AUTO_PAST ? null : brightnessDrag(start, startY, y));
/** The window's brightness during a vertical drag (0…1). */
export const brightnessDrag = (start: number, startY: number, y: number): number => Math.max(0, Math.min(1, start + (startY - y) * SENS));

/** A still touch becomes a long press after this long, if it stayed within this many pixels of where it began. */
export const LONG_PRESS_MS = 500, LONG_PRESS_STILL_PX = 10;
/** The held speed is reached, and given back on release, in this many steps this far apart (no audio-filter stutter). */
export const RAMP_STEPS = 5, RAMP_STEP_MS = 16;
/** The speeds a sideways swipe moves through while held; it counts once the finger is this far from where it held. */
export const SPEED_PRESETS = [0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 3, 3.5, 4] as const;
export const PRESET_SWIPE_PX = 10;
/** The speeds of a ramp from one speed to another, the last one exactly the target. */
export const rampSteps = (from: number, to: number): number[] => Array.from({ length: RAMP_STEPS }, (_, i) => (i === RAMP_STEPS - 1 ? to : from + ((to - from) * (i + 1)) / RAMP_STEPS));
/** The held speed after a sideways swipe of `dx` on a screen `width` wide: the whole width moves 9 × 3.5 presets from
 *  the held one (1× when it is not a preset); before the swipe counts, the held speed. */
export function presetSpeed(held: number, dx: number, width: number): number {
  if (Math.abs(dx) < PRESET_SWIPE_PX || !(width > 0)) return held;
  const n = SPEED_PRESETS.length; let i0 = SPEED_PRESETS.findIndex((s) => Math.abs(s - held) < 0.01); if (i0 < 0) i0 = 3;
  return SPEED_PRESETS[Math.max(0, Math.min(n - 1, i0 + Math.trunc((dx / width) * (n - 1) * 3.5)))];
}
/** Two fingers become a pinch once they have settled this long and their distance changed by more than this. */
export const PINCH_SETTLE_MS = 40, PINCH_START_PX = 5;
/** The zoom as a power of two (0 = as it is): each frame adds ln(distance ratio) × 1.2, held in −1…3. */
export const pinchZoom = (z: number, d: number, prev: number): number => (prev > 0 && d > 0 ? Math.max(-1, Math.min(3, z + Math.log(d / prev) * 1.2)) : z);
/** A sideways swipe that starts in the top or bottom quarter of the picture, a subtitle on, goes from line to line once
 *  it is this long: to the right the line before, to the left the next one. */
export const SUB_SEEK_ZONE = 0.25, SUB_SEEK_PX = 50;
export const inSubSeekZone = (y: number, h: number): boolean => y < h * SUB_SEEK_ZONE || y > h - h * SUB_SEEK_ZONE;

// ---- (A9) the held speed locked; four fingers; the subtitles mpv draws moved and sized by touch
/** While the speed is held: a swipe up this far keeps it after the finger lifts, down this far lets it go; «Swipe up to
 *  lock» shows after 2 s of holding, the first few times only. */
export const SPEED_LOCK_PX = 60, LOCK_HINT_AFTER_MS = 2000, LOCK_HINTS = 3;
/** The lock's turn for a vertical move while held: 'lock', 'unlock' or nothing. */
export const lockTurn = (dy: number, locked: boolean): 'lock' | 'unlock' | null => (!locked && dy < -SPEED_LOCK_PX ? 'lock' : locked && dy > SPEED_LOCK_PX ? 'unlock' : null);
/** Four fingers down together and lifted without moving (each within this many px): the More menu. */
export const FOUR_TAP_SLOP = 16, FOUR_TAP_MS = 500;
/** mpv's subtitle box as the touch finds it (another player's estimate): `pos` sub-pos 0–150, `scale` sub-scale,
 *  `lines` the lines on screen (sub-text), the picture's top and height on the stage. The box's bottom is where mpv puts
 *  the line's bottom ((height − 12/720 of it) × place / 100), each line 55 units tall at 720 (sub-font-size) times the
 *  scale, and 34 units of room around it so a finger finds it. */
export interface SubGeo { pos: number; scale: number; lines: number; vrT: number; vrH: number }
export function subBox(g: SubGeo): { top: number; bottom: number } | null {
  if (!(g.lines > 0) || !(g.vrH > 0)) return null; const u = g.vrH / 720;
  const tall = g.lines * 55 * Math.max(0.1, g.scale) * u * 1.15;
  // (mpv keeps a line that would go above the picture at its top edge: the box follows it there — a line at place 0,
  // the second one at the top.)
  const bottom = Math.max(g.vrT + tall, g.vrT + (g.vrH - 12 * u) * Math.min(150, Math.max(0, g.pos)) / 100);
  return { top: bottom - tall - 34 * u, bottom: bottom + 34 * u };
}
/** The lines in mpv's sub-text (its ASS tags left out; an empty one none). */
export const subLines = (text: string | null | undefined): number => (text ?? '').replace(/\{[^}]*\}/g, '').split(/\n|\\N/).filter((l) => l.trim()).length;
/** A drag claims the subtitle unless it runs sideways: |dx| × 2.75 under |dy| × 2 (another player's claim ratio). */
export const SUB_CLAIM = 2.75;
/** The place after a drag of `dy` px on a picture `vrH` tall: mpv's 0–150, whole numbers. */
export const subDragPos = (p0: number, dy: number, vrH: number): number => Math.max(0, Math.min(150, Math.round(p0 + (dy / Math.max(1, vrH)) * 100)));
/** The size after a pinch from `d0` to `d` px (a base under 8 px ignored): 40–250 % in steps of 5. */
export const subPinchSize = (s0: number, d: number, d0: number): number => (d0 < 8 ? s0 : Math.max(40, Math.min(250, Math.round((s0 * d) / d0 / 5) * 5)));

// ---- (REX port) double-tap totals, the subtitle drag's limit, image subtitles found by touch
/** The double-tap total after one more tap of `step` s at `pos` of `duration`: it only grows while there is room —
 *  nothing is added back at 0:00 or forward at the end (no «−30s» shown at the start). */
export const dtapTotal = (total: number, step: number, pos: number, duration: number): number =>
  step < 0 ? (pos > 0 ? total + step : total) : !(duration > 0) || pos < duration ? total + step : total;
/** The lowest place (mpv's sub-pos, 0–150) a line of `lines` at `scale` may be dragged to: the whole line inside the
 *  stage (`H` tall, the picture `vrT`…`vrT + vrH` on it), and at least a finger's strip of it above the stage's bottom —
 *  so a big line is never pushed out of reach. It depends on the scale, which a pinch changes. */
export function subMaxPos(g: { lines: number; scale: number; vrT: number; vrH: number; H?: number }): number {
  if (!(g.vrH > 0)) return 150; const u = g.vrH / 720; const H = g.H ?? g.vrT + g.vrH; const usable = Math.max(1, g.vrH - 12 * u);
  const tall = Math.max(1, g.lines) * 55 * Math.max(0.1, g.scale) * u * 1.15; const pad = (2 + 3 * Math.max(0.1, g.scale)) * u;
  const inside = ((H - pad - g.vrT) / usable) * 100; const grab = ((H - SUB_STRIP_PX + tall - g.vrT) / usable) * 100;
  return Math.max(0, Math.min(150, Math.floor(Math.min(inside, grab))));
}
/** A finger's strip of a subtitle always left on the stage (px). */
export const SUB_STRIP_PX = 24;
/** The place after a drag, held under `max` — or where the line already was when that was lower, until it is moved up. */
export const subDragPosIn = (p0: number, dy: number, vrH: number, max: number): number => Math.min(subDragPos(p0, dy, vrH), Math.max(max, Math.min(150, Math.round(p0))));
/** Where an image subtitle (PGS, VobSub, DVB — no text to measure) is looked for: its usual place a little above the
 *  picture's bottom (96 %), a fifth of the height tall, moved by (100 − place) % of the height, grown or shrunk around
 *  its middle with the scale, 20 % in from each side. Estimates, not measurements. */
export function bitmapSubBox(pos: number, scale: number, vrT: number, vrH: number, W: number): { top: number; bottom: number; left: number; right: number } | null {
  if (!(vrH > 0) || !(W > 0)) return null; const shift = ((100 - Math.max(0, Math.min(150, pos))) / 100) * vrH; const zone = vrH * 0.2;
  const bottom = Math.max(zone, Math.min(vrH, vrH * 0.96 - shift)); const top = bottom - zone; const mid = (top + bottom) / 2; const f = Math.max(0.3, Math.min(5, scale));
  return { top: vrT + Math.max(0, mid - (mid - top) * f), bottom: vrT + Math.min(vrH, mid + (bottom - mid) * f), left: W * 0.2, right: W * 0.8 };
}
/** A picture subtitle's codec. */
export const isBitmapCodec = (codec?: string | null): boolean => /pgs|hdmv|dvd_?sub|dvb_?sub|xsub|vobsub/i.test(codec ?? '');
