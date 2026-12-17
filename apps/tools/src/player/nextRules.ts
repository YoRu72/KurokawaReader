// The next-episode rules, pure: when the «next episode» card shows (from the outro when one is known, else by a
// percentage or by the minutes left — Settings → Player → Next episode), when a film's post-play screen shows, when
// the next episode's streams are fetched ahead, when an episode counts as watched, where a kept place is not used,
// and the «Still watching?» count of episodes started by themselves in a row.
import { latestOutro, sceneAfter, SEG, type Segment } from './segments';

export interface NextPrefs { mode: 'percent' | 'minutes'; percent: number; minutes: number; stillWatching: boolean; stillWatchingAfter: number }
export const NEXT_DEFAULTS: NextPrefs = { mode: 'percent', percent: 99, minutes: 2, stillWatching: false, stillWatchingAfter: 3 };
export const NEXT_LIMITS = { percent: { min: 97, max: 100, step: 0.5 }, minutes: { min: 0, max: 3.5, step: 0.5 }, after: { min: 1, max: 10, step: 1 } };
/** A clip shorter than real content: the card this long before its end (a percentage means nothing there). */
export const SHORT_LEAD_S = 20;
/** A post-credits scene guessed when the outro ends this long before the file does. */
export const POST_GAP_S = 5;
/** A film's post-play screen without known credits: at this share. */
export const FILM_POSTPLAY_PCT = 96;
/** «Watched»: at this share, or at the outro's start when it is known. */
export const WATCHED_PCT = 90;
/** «Still watching?»: how long it waits for an answer. */
export const STILL_WATCHING_S = 60;

const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
export function clampNext(p?: Partial<NextPrefs> | null): NextPrefs {
  const x = p ?? {};
  return {
    mode: x.mode === 'minutes' ? 'minutes' : 'percent',
    percent: clamp(num(x.percent, NEXT_DEFAULTS.percent), NEXT_LIMITS.percent.min, NEXT_LIMITS.percent.max),
    minutes: clamp(num(x.minutes, NEXT_DEFAULTS.minutes), NEXT_LIMITS.minutes.min, NEXT_LIMITS.minutes.max),
    stillWatching: x.stillWatching === true,
    stillWatchingAfter: Math.round(clamp(num(x.stillWatchingAfter, NEXT_DEFAULTS.stillWatchingAfter), NEXT_LIMITS.after.min, NEXT_LIMITS.after.max)),
  };
}
/** The threshold alone: the percentage's place, or the minutes before the end. */
export const thresholdAt = (dur: number, p: NextPrefs): number => (p.mode === 'minutes' ? Math.max(0, dur - p.minutes * 60) : Math.ceil((dur * p.percent) / 100));

/** Where the card shows (seconds), or null when it never does:
 *  - a clip under the real-content length: 20 s before its end;
 *  - no outro known: the threshold;
 *  - an outro and a scene after it named by a source: at the scene's end, or the threshold if later;
 *  - an outro ending more than 5 s before the file (a guessed scene): the threshold, unless that guessed scene is
 *    shorter than the threshold's window — then at the very end;
 *  - an outro running to the end: at the outro's start. */
export function cardAt(dur: number, segs: Segment[], p: NextPrefs): number | null {
  if (!(dur > 0)) return null;
  if (dur < SEG.realContent) return Math.max(0, dur - SHORT_LEAD_S);
  const trig = thresholdAt(dur, p);
  const outro = latestOutro(segs); if (!outro) return trig;
  const scene = sceneAfter(segs, outro, dur);
  if (scene) return Math.max(Math.min(scene.end, dur), trig);
  if (dur - outro.end > POST_GAP_S) return dur - outro.end < dur - trig ? dur : trig;
  const first = segs.filter((s) => s.kind === outro.kind && s.of === outro.of).sort((a, b) => a.start - b.start)[0] ?? outro;
  return first.start;
}
/** The card due now (always at the natural end). */
export function cardDue(pos: number, dur: number, segs: Segment[], p: NextPrefs, ended = false): boolean {
  if (ended) return dur > 0;
  const at = cardAt(dur, segs, p); return at !== null && pos >= at && pos <= dur + 1;
}
/** A film's post-play screen: at its credits' start when known, else at 96 % (a short clip: 20 s before the end). */
export function postPlayAt(dur: number, segs: Segment[]): number | null {
  if (!(dur > 0)) return null;
  if (dur < SEG.realContent) return Math.max(0, dur - SHORT_LEAD_S);
  const o = latestOutro(segs); return o && o.start >= dur * 0.5 ? o.start : Math.ceil((dur * FILM_POSTPLAY_PCT) / 100);
}
/** Where an episode counts as watched: the outro's start when known (and past the middle), else the share (90 %). */
export function watchedAt(dur: number, segs: Segment[], pct = WATCHED_PCT): number {
  const o = latestOutro(segs);
  const first = o ? segs.filter((s) => s.kind === o.kind && s.of === o.of && s.start >= dur * 0.5).sort((a, b) => a.start - b.start)[0] : undefined;
  return first ? first.start : (dur * pct) / 100;
}
/** Never before the last 90 s: a prepared debrid link runs out a couple of minutes after it is asked for. */
export const PRELOAD_GATE_S = 90;
/** The next episode's streams fetched now: once the card or the end is within the lead (10–30 s), and only in the
 *  last 90 s (another player's prefetch gate). */
export function preloadDue(pos: number, dur: number, card: number | null, leadS: number): boolean {
  if (!(dur > 0) || dur - pos > PRELOAD_GATE_S) return false;
  return dur - pos <= leadS || (card !== null && card - pos <= leadS);
}
/** A kept place used to start from: not in the first 5 s, not in the last 10 s, not once the video was watched
 *  past 90 %. */
export function resumeAllowed(pos: number, dur: number, watched = false): boolean {
  if (!(pos > 5)) return false;
  if (dur > 0 && pos >= dur - 10) return false;
  if (watched && dur > 0 && pos >= (dur * WATCHED_PCT) / 100) return false;
  return true;
}
/** mpv's start, given when it opens (it is not sought later: resume.ts): the place asked for by the opener, else the
 *  kept place under the same rules as the web view's — a finished episode starts again from the beginning. */
export function mpvStart(o: { startAt?: number; mem?: { pos: number; duration: number; watched?: boolean }; resume: string; /** «Ask» resuming by itself (resume.ts). */ autoResumeAsk?: boolean }): number {
  if (o.startAt) return o.startAt;
  const m = o.mem; return m && (o.resume === 'always' || (o.resume === 'ask' && o.autoResumeAsk === true)) && resumeAllowed(m.pos, m.duration, !!m.watched) ? m.pos : 0;
}
/** A sleep timer carried into the next video: only for the hand-over itself — a next player that never opened leaves
 *  it behind, not for a video opened later. */
export const SLEEP_CARRY_MS = 3 * 60_000;
export function carriedSleep<T extends { made: number }>(c: T | null, now: number): T | null { return c && now - c.made >= 0 && now - c.made < SLEEP_CARRY_MS ? c : null; }
/** What plays is a film (no episode) of a known title. */
export const isFilm = (m?: { episode?: number; anilistId?: number; imdbId?: string } | null): boolean => !!m && !m.episode && !!(m.anilistId || m.imdbId);

/** Episodes started by themselves in a row with no input from the viewer (kept for the session). */
export class StillWatching {
  constructor(private store: { get(): string | null; set(v: string): void }) {}
  get count(): number { const n = Number(this.store.get() ?? 0); return Number.isFinite(n) && n > 0 ? n : 0; }
  /** An episode started by the countdown. */ noteAuto(): void { this.store.set(String(this.count + 1)); }
  /** Any input in the player. */ noteInput(): void { if (this.count) this.store.set('0'); }
  /** The question asked before the next countdown. */
  due(p: NextPrefs): boolean { return p.stillWatching && this.count >= p.stillWatchingAfter; }
}
