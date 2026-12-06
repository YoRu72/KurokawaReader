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
/** The window's brightness during a vertical drag (0…1). */
export const brightnessDrag = (start: number, startY: number, y: number): number => Math.max(0, Math.min(1, start + (startY - y) * SENS));
