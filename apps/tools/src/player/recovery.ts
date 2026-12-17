// Playback recovery, the rules alone (no page, no timers of its own: the player samples it once a second and tells
// it the first frame and the errors; tests drive it with a clock of their own).
//   · Start: no progress for 20 s, or no first frame 30 s after the open (a network source; a torrent still coming
//     is exempt — its line tells the swarm), or an auto-picked source's own start-up time (15 s by default) → the
//     start failed. Ready but no frame for 12 s while not paused: playback is asked for once; 12 s more → failed.
//     Time in the background does not count.
//   · Mid-stream: an error, or no progress for 20 s while waiting for data → asked again at the last good place,
//     at most twice; the count starts over after 5 s of steady playback. (A web-view stream's network trouble is
//     streamGuard.ts's, which asks again twice itself: then only its final failure comes here.)
//   · Black screen: playing with no picture size (0×0) for 6 s, no picture seen yet → asked again; stuck on load: no
//     length and nothing played 18 s after the open (not a torrent still coming) → asked again from the start. These
//     two checks ask again 5 times at most (another player's auto-retry); the web view's picture size only.
//   · After that, the chain (nextStep): mpv's decode failure at the start tried once more in software (Settings → Player →
//     Decoding, on by default; not for a network failure); mpv never leaves for the web view; the next
//     source of the gathered list (an auto-picked source, the user's picking rule); on a computer the ffmpeg
//     conversion for a picture the web view cannot decode, then the outside mpv when one is found; else the failure
//     screen, which lists what was tried.

export const REC = { stallMs: 20_000, capMs: 30_000, firstFrameMs: 12_000, retries: 2, stableMs: 5_000, blackMs: 6_000, stuckMs: 18_000, autoMax: 5 };
/** The stall wait the reader may choose (Settings → Player → Recovery & stats), in seconds; 0 is the app's own (20 s
 *  here, 10 s in the stream guard). Another player's choices, kept within 5–120 s. */
export const STALL_WAIT_OPTIONS = [0, 10, 20, 30, 45, 60] as const;
export function stallWaitMs(v: number | undefined): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return undefined;
  return Math.min(120, Math.max(5, Math.round(v))) * 1000;
}

export type FailKind = 'stall' | 'cap' | 'frame' | 'error' | 'startup';
export interface Fail { kind: FailKind; why: string; startup: boolean }
export type Step = { do: 'retry'; at: number; n: number; of: number; why?: 'black' | 'stuck' } | { do: 'kick' } | { do: 'fail'; fail: Fail } | null;
/** What the player sees now. */
export interface Sample { pos: number; buffered: number; readyState: number; paused: boolean; waiting: boolean; hidden: boolean; offline?: boolean;
  /** The picture's size (the web view's; left out where it means nothing: mpv, a sound file). */ w?: number; h?: number;
  /** The length known so far (0 none yet; left out: not checked). */ dur?: number }

export interface RecoveryOpts {
  now(): number;
  /** An auto-picked source's start-up time (src.startup.ms). */
  startupMs?: number;
  /** A network source: the 30 s cap and the start stall apply. */
  network: boolean;
  /** A torrent still coming: no cap, no start stall (its own line tells why). */
  torrent?: boolean;
  /** Mid-stream stalls and network errors are another part's (streamGuard.ts). */
  guarded?: boolean;
  /** Retries already used (the player reopened by a retry). */
  retriesUsed?: number;
  /** Where the last open started (a retry's place). */
  startAt?: number;
  /** The black-screen and stuck-on-load checks (Settings → Player → Recovery & stats; both on unless false). */
  black?: boolean; stuck?: boolean;
  /** The reader's own stall wait (stallWaitMs); else REC.stallMs. */
  stallMs?: number;
  /** Opened paused on purpose («Play when opened» off): a start whose data is there waits for the play button —
   *  no «kick» into playback, no start failure counted while it waits. */
  openedPaused?: boolean;
}

export class Recovery {
  private active = 0; private lastTick: number; private lastMove = 0; private sig = ''; private readyAt = -1; private kickedAt = -1;
  private stableFrom = -1; private blackFrom = -1; private stuckFrom = 0; private seen = false; started = false; done = false; retries: number; lastGood: number;
  /** The black-screen and stuck-on-load checks' own count (REC.autoMax). */ autos = 0;
  get stallMs(): number { return this.o.stallMs ?? REC.stallMs; }
  /** (A longer stall wait chosen: the start's time cap waits past it, or the cap would always come first.) */
  get capMs(): number { return Math.max(REC.capMs, this.stallMs + 10_000); }
  constructor(private o: RecoveryOpts) { this.lastTick = o.now(); this.retries = o.retriesUsed ?? 0; this.lastGood = o.startAt ?? 0; }

  /** The first frame was shown (the web view's «playing», mpv's first «playing»). */
  frame(): void { this.started = true; this.lastMove = this.active; this.stableFrom = this.active; }
  /** Once a second. */
  tick(s: Sample): Step {
    const now = this.o.now(); const dt = Math.max(0, now - this.lastTick); this.lastTick = now;
    if (this.done) return null;
    const sig = `${Math.round(s.pos * 4)}|${s.buffered.toFixed(1)}|${s.readyState}`;
    if (sig !== this.sig) { this.sig = sig; this.lastMove = this.active; }
    // (Held: hidden, offline, or paused once it has started — or paused at the start with its data there: the play
    // button is the answer, not a spinner. Held time is not counted, and nothing has stalled.)
    const readyPaused = !this.started && s.paused && s.readyState >= 2 && (this.kickedAt >= 0 || !!this.o.openedPaused);
    if (s.hidden || s.offline || (this.started && s.paused && !s.waiting) || readyPaused) { this.lastMove = this.active; if (this.stableFrom >= 0) this.stableFrom = this.active; return null; }
    this.active += dt;
    if ((s.w ?? 0) > 0 && (s.h ?? 0) > 0) this.seen = true;
    if (!this.started) return this.stuck(s) ?? this.startTick(s);
    // (Sound and no picture: the picture asked for again.)
    if (this.o.black !== false && s.w === 0 && s.h === 0 && !this.seen && !s.paused && this.autos < REC.autoMax) {
      if (this.blackFrom < 0) this.blackFrom = this.active;
      else if (this.active - this.blackFrom >= REC.blackMs) { this.blackFrom = -1; this.autos++; return { do: 'retry', at: this.lastGood, n: this.autos, of: REC.autoMax, why: 'black' }; }
    } else this.blackFrom = -1;
    // (Steady playback: the retries start over.)
    if (!s.waiting && !s.paused && s.readyState >= 3) { if (s.pos > 0) this.lastGood = s.pos; if (this.stableFrom < 0) this.stableFrom = this.active; if (this.active - this.stableFrom >= REC.stableMs) this.retries = 0; }
    else this.stableFrom = -1;
    if (this.o.guarded) return null;
    if (this.active - this.lastMove >= this.stallMs) { this.lastMove = this.active; return this.again('stall', 'stall'); }
    return null;
  }
  /** Nothing known 18 s after the open (no length, nothing played): asked again from the start. */
  private stuck(s: Sample): Step {
    if (this.o.stuck === false || this.o.torrent || s.dur === undefined || s.dur > 0 || s.pos > 0 || this.autos >= REC.autoMax) return null;
    if (this.active - this.stuckFrom < REC.stuckMs) return null;
    this.stuckFrom = this.active; this.autos++; return { do: 'retry', at: this.o.startAt ?? 0, n: this.autos, of: REC.autoMax, why: 'stuck' };
  }
  private startTick(s: Sample): Step {
    const a = this.active;
    if (this.o.startupMs && a >= this.o.startupMs) return this.fail('startup', 'startup', true);
    if (this.o.network && !this.o.torrent) {
      if (a >= this.capMs) return this.fail('cap', 'cap', true);
      if (a - this.lastMove >= this.stallMs) return this.fail('stall', 'stall', true);
    }
    if (s.readyState >= 2) {
      if (this.readyAt < 0) this.readyAt = a;
      if (this.kickedAt < 0 && a - this.readyAt >= REC.firstFrameMs) { this.kickedAt = a; return { do: 'kick' }; }
      if (this.kickedAt >= 0 && !s.paused && a - this.kickedAt >= REC.firstFrameMs) return this.fail('frame', 'frame', true);
    }
    return null;
  }
  /** A playback error: before the first frame the start failed; after it, asked again (twice), then failed. */
  error(why: string): Step {
    if (this.done) return null;
    if (!this.started) return this.fail('error', why, true);
    return this.again('error', why);
  }
  private again(kind: FailKind, why: string): Step {
    if (this.retries < REC.retries) { this.retries++; this.stableFrom = -1; return { do: 'retry', at: this.lastGood, n: this.retries, of: REC.retries }; }
    return this.fail(kind, why, false);
  }
  private fail(kind: FailKind, why: string, startup: boolean): Step { this.done = true; return { do: 'fail', fail: { kind, why, startup } }; }
  /** Recovery taken back up after a failure was handled in place (Retry on the failure screen). */
  reset(): void { this.done = false; this.retries = 0; this.autos = 0; this.blackFrom = -1; this.stuckFrom = 0; this.seen = false; this.active = 0; this.lastMove = 0; this.readyAt = -1; this.kickedAt = -1; this.started = false; this.stableFrom = -1; this.lastTick = this.o.now(); }
}

/** What happens after a failure the retries did not mend. */
export type ChainStep = 'software' | 'source' | 'convert' | 'final';
export interface ChainCtx {
  platform: 'android' | 'desktop' | 'web'; engine: 'mpv' | 'web';
  /** An auto-picked source with failing over on (src.startup). */
  canFallback: boolean;
  /** The picture or sound cannot be decoded here (a media error 3/4 with the file answering); the conversion is
   *  available and not tried yet. */
  codecError: boolean; canConvert: boolean; converted: boolean;
  /** mpv failed to decode (decodeFailure), the retry in software is on, not decoding in software already, not tried. */
  softwareRetry?: boolean;
}
/** A failure that looks like the decoder's: before the first frame, an error, or data there and no frame — not a
 *  stall, a time cap or a start-up limit, not an error that names the network; one mid-way keeps P06's own chain. */
export function decodeFailure(f: Fail): boolean {
  if (!f.startup || (f.kind !== 'error' && f.kind !== 'frame')) return false;
  return !/\b(http|https|tcp|network|timed? ?out|refused|unreachable|resolve|dns|403|404|5\d\d|forbidden|not found|connection)\b/i.test(f.why || '');
}
export function nextStep(c: ChainCtx): ChainStep {
  if (c.softwareRetry && c.engine === 'mpv') return 'software';
  // (mpv is the only player, on a phone as on a computer: no switch to the web view's own.)
  if (c.canFallback) return 'source';
  if (c.platform === 'desktop' && c.engine === 'web' && c.codecError && c.canConvert && !c.converted) return 'convert';
  return 'final';
}

/** What was tried for one episode or file, across the players its recovery opened (the failure screen lists it). */
export interface Tried { what: 'start' | 'retry' | 'software' | 'source'; label: string; why?: string }
const journal = new Map<string, Tried[]>();
export const triedFor = (key: string): Tried[] => journal.get(key) ?? [];
export function noteTried(key: string, x: Tried): void { const l = journal.get(key) ?? []; l.push(x); if (l.length > 20) l.shift(); journal.set(key, l); if (journal.size > 50) journal.delete(journal.keys().next().value as string); }
export function forgetTried(key: string): void { journal.delete(key); }
/** The failure's details as plain text (Copy details). */
export function detailsText(o: { name: string; url: string; engine: string; why: string; tried: Tried[]; at?: number }): string {
  const lines = [`name: ${o.name}`, `engine: ${o.engine}`, `error: ${o.why}`, ...(o.at ? [`position: ${o.at.toFixed(1)} s`] : []), `source: ${o.url.replace(/([?&](?:token|key|sig|signature|auth|apikey|api_key)=)[^&]*/gi, '$1…')}`];
  for (const [i, x] of o.tried.entries()) lines.push(`${i + 1}. ${x.what}: ${x.label}${x.why ? ` (${x.why})` : ''}`);
  return lines.join('\n');
}
