// What a tap on the phone's picture does to the controls and which zone's action it runs (another player's tap engine,
// adapted): pure, the clock passed in, tested alone (tests/taprex.cjs).
// - A clean single tap shows or hides the controls when the finger lifts («Instant controls», on by default); off, the
//   toggle waits until the double-tap window has closed, so a double tap never shows them for a moment.
// - A double tap leaves the controls exactly as they were before its first tap; taps after it keep running a seek on
//   the same side (+10, +20…) and are otherwise ignored.
// - With «single tap» on for the centre or the sides, one tap there runs the zone's action at once — except in the top
//   or bottom quarter, where it still shows or hides the controls.
// - A touch that became a drag, a pinch or a hold («not clean») does nothing here and starts no double-tap window.

/** -1 the left zone, 0 the centre, 1 the right one — after «Swap left and right taps». */
export type TapRegion = -1 | 0 | 1;
export interface TapEnv { chromeShown: boolean; panelOpen: boolean }
export interface TapConfig {
  width: number; height: number; /** Each side zone's width, % of the picture. */ areaPct: number; reverse: boolean;
  instantCentre: boolean; instantSides: boolean; seekLeft: boolean; seekRight: boolean;
  /** Off: the toggle waits for the double-tap window (no flash during a double-tap seek). */ instantControls: boolean;
}
export interface TapListener { show(): void; hide(): void; action(region: TapRegion, single: boolean): void }
export const DOUBLE_TAP_MS = 300, CHAIN_MS = 650, TAP_SLOP = 100;

type Kind = 'first' | 'second' | 'more' | 'swallowed';
export class TapEngine {
  private count = 0; private lastTime = 0; private lastUp = 0; private lastX = 0; private lastY = 0; private lastRegion: TapRegion | null = null;
  private chainSeeking = false; private shownBefore = false; private committed = false;
  private pending = false; private pendingAt = 0;
  private kind: Kind = 'first'; private region: TapRegion = 0; private downTime = 0; private downX = 0; private downY = 0; private spent = false; private live = false;
  constructor(private readonly on: TapListener, private readonly config: () => TapConfig) {}

  /** When a waiting toggle is due (the host sets a timer for it and calls `tick`); null: none waits. */
  nextDeadline(): number | null { return this.pending ? this.pendingAt : null; }
  /** The double-tap window closed by `now`: a waiting toggle made, the sequence forgotten. */
  tick(now: number, env?: TapEnv): void {
    if (env && !(this.live && this.kind === 'second')) this.flush(now, env, false);
    if (this.count === 1 && now - this.lastUp >= DOUBLE_TAP_MS) { this.count = 0; this.lastRegion = null; this.committed = false; }
  }
  /** The zone of a point (sides as seen, then swapped when asked). */
  regionOf(x: number, c = this.config()): TapRegion {
    const f = c.areaPct / 100; const raw: TapRegion = x > c.width * (1 - f) ? 1 : x < c.width * f ? -1 : 0;
    return c.reverse ? (-raw as TapRegion) : raw;
  }
  /** A finger down: only classed here — nothing changes on screen until it lifts. */
  down(time: number, x: number, y: number, env: TapEnv): void {
    const c = this.config(); this.tick(time);
    this.region = this.regionOf(x, c); this.downTime = time; this.downX = x; this.downY = y; this.live = true;
    const zone = c.height * 0.25; const inQuarter = y < zone || y > c.height - zone;
    this.spent = (this.region === 0 ? c.instantCentre : c.instantSides) && !inQuarter;
    const near = this.lastRegion === this.region && Math.hypot(x - this.lastX, y - this.lastY) < TAP_SLOP;
    const closes = this.count === 1 && near && time - this.lastTime < DOUBLE_TAP_MS;
    this.kind = closes ? 'second' : this.count >= 2 && this.chainSeeking && near && time - this.lastTime < CHAIN_MS ? 'more' : this.count >= 2 && time - this.lastTime < DOUBLE_TAP_MS ? 'swallowed' : 'first';
    // (A waiting toggle is dropped only by the touch that can still make its tap a double; any other proves it single.)
    // (A touch that may make it a double keeps it waiting: dropped if it lifts as a tap, made if it drags or holds.)
    if (this.pending && !closes) this.flush(time, env, true);
    if (this.kind === 'first') { this.committed = false; this.chainSeeking = false; }
  }
  /** The finger lifted; `clean`: one finger, never a drag, a pinch or a hold. */
  up(time: number, env: TapEnv, clean: boolean): void {
    if (!this.live) return; this.live = false;
    // (A second touch that became a drag or a hold leaves the first tap's toggle as it was made — or makes it, if it waited.)
    if (!clean) { if (this.kind === 'first') { this.restore(); this.pending = false; } else if (this.kind === 'second') this.flush(time, env, true); return; }
    const c = this.config();
    if (this.kind === 'second' || this.kind === 'swallowed') this.pending = false;
    if (this.kind === 'swallowed') return;
    if (this.kind === 'second' || this.kind === 'more') {
      if (this.kind === 'second') { this.restore(); this.count = 2; this.chainSeeking = this.region < 0 ? c.seekLeft : this.region > 0 ? c.seekRight : false; } else this.count++;
      this.lastTime = this.downTime; this.lastX = this.downX; this.lastY = this.downY; this.on.action(this.region, false); return;
    }
    this.count = 1; this.lastTime = this.downTime; this.lastUp = time; this.lastX = this.downX; this.lastY = this.downY; this.lastRegion = this.region;
    if (this.spent) { this.on.action(this.region, true); return; }
    if (env.panelOpen) return;
    // (The window closes at the first touch's time, not its lift: the shortest wait the rule allows.)
    if (!c.instantControls) { this.pending = true; this.pendingAt = this.downTime + DOUBLE_TAP_MS; return; }
    this.shownBefore = env.chromeShown; this.committed = true;
    if (env.chromeShown) this.on.hide(); else this.on.show();
  }
  private restore(): void { if (!this.committed) return; if (this.shownBefore) this.on.show(); else this.on.hide(); this.committed = false; }
  private flush(now: number, env: TapEnv, force: boolean): void {
    if (!this.pending || (!force && now < this.pendingAt)) return; this.pending = false;
    if (env.panelOpen) return;
    this.shownBefore = env.chromeShown; this.committed = true;
    if (env.chromeShown) this.on.hide(); else this.on.show();
  }
}
