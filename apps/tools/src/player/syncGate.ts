// (S8) The safety gate a sync result passes before it changes anything — Harbor's fp-gate.ts rules and thresholds,
// fed by this app's speech engine (subsync.ts): each rule sets a ceiling (refuse < offer < apply) and the lowest wins.
//  - promotion: applied only when two independent signals agree at ≥ 0.90 (the voice level and the voice onsets each
//    finding the line there, or another subtitle of the same language landing on the same delay — the consensus tier);
//    one signal ≥ 0.65 is offered; less is refused;
//  - bounded search: past 60 s refused, past 30 s refused, a rate off the frame-rate grid refused;
//  - format: a styled (ASS) file is only ever moved, never re-timed by a rate;
//  - opt-in: a result found by the audio is only offered unless «Apply automatically» is on;
//  - never worse: the fit after must clear an absolute floor and beat the fit before by 0.08;
//  - coverage: at least 60 % of the dialogue lines must land on speech;
//  - conflict: the two signals pulling apart (K) caps at offer, far apart refuses;
//  - already good: a subtitle that fits well already is left alone.
// Harbor's fits are a cross-correlation of cue and speech masks; this engine's are Pearson's r of the same masks with
// the onsets — lower numbers for the same alignment —, so the three fit floors are put on its scale (FIT); the rest are
// Harbor's own. The held-out, speech-recognition, calibration and runtime rules have no counterpart here. Pure
// (tests/syncgate.cjs).
export type Outcome = 'refuse' | 'offer' | 'apply';
export const THRESHOLDS = { applyExact: 0.97, applyMulti: 0.9, offerFloor: 0.65, minImprovement: 0.08, minCoverage: 0.6, maxConflict: 0.35, hardConflict: 0.6 };
/** The fit floors on this engine's scale: Harbor's 0.55 absolute floor and 0.85 «already good» as r (subsync.ts MIN_PEAK
 *  is the least it calls a peak; a fit of 0.45 is a subtitle that lines up line for line). */
export const FIT = { minAbsolute: 0.15, alreadyGood: 0.45 };
export const BOUNDS = { maxOffsetSec: 30, hardOffsetCapSec: 60, maxFramerateDev: 0.1, knownRatios: [1, 25 / 24, 24 / 25, 25 / 23.976, 23.976 / 25, 24 / 23.976, 23.976 / 24, 30 / 29.97, 29.97 / 30], ratioSnapTol: 0.0015 };
const RANK: Record<Outcome, number> = { refuse: 0, offer: 1, apply: 2 };

export interface GateInput {
  /** The move: the new delay against the one in use, and the rate. */ offsetSec: number; ratio: number;
  /** The peak (subsync.ts alignSpeech): its score and the best score away from it; ok — sure by the engine's own test. */ score: number; second: number; ok: boolean;
  /** How many independent signals put the line there (1 or 2), and how far apart they pull (0–1). */ agreeing: number; conflict: number;
  /** The fit with the delay in use, and with the new one; the share of dialogue lines on speech after. */ fitBefore: number; fitAfter: number; coverage: number;
  format: 'srt' | 'vtt' | 'ass' | 'ssa' | 'unknown'; applyAuto: boolean;
}
export interface GateDecision { decision: Outcome; rule: string; pCorrect: number }

/** The engine's peak as a probability, calibrated to its own tiers: below its «sure» test under 0.65 (refused); sure
 *  (score ≥ 0.15, ≥ 0.07 above the runner-up) from 0.65; a clear peak (≥ 0.30, ≥ 0.10 above) from 0.90; up to 0.99. */
export function pCorrectOf(score: number, second: number, ok: boolean): number {
  const margin = score - second; const c = (v: number) => Math.max(0, Math.min(1, v));
  if (!ok) return 0.6 * c(score / 0.15) * c(margin / 0.07);
  const a = c((score - 0.15) / 0.15), b = c((margin - 0.07) / 0.03);
  return Math.min(0.99, 0.65 + 0.25 * Math.min(a, b) + 0.09 * (a >= 1 && b >= 1 ? c((margin - 0.1) / 0.1) : 0));
}
const delayOnly = (r: number) => Math.abs(r - 1) < 1e-6;
const snaps = (r: number) => BOUNDS.knownRatios.some((k) => Math.abs(r - k) <= BOUNDS.ratioSnapTol);
type Rule = [string, Outcome];
export function evaluateGate(g: GateInput): GateDecision {
  const p = pCorrectOf(g.score, g.second, g.ok); const off = Math.abs(g.offsetSec);
  const rules: Rule[] = [
    ['format-safety', delayOnly(g.ratio) ? 'apply' : g.format === 'ass' || g.format === 'ssa' || g.format === 'unknown' ? 'refuse' : 'apply'],
    ['structural-opt-in', g.applyAuto ? 'apply' : 'offer'],
    ['promotion', g.agreeing >= 2 && p >= THRESHOLDS.applyMulti ? 'apply' : p >= THRESHOLDS.offerFloor ? 'offer' : 'refuse'],
    ['bounded-search', off > BOUNDS.hardOffsetCapSec || (Math.abs(g.ratio - 1) > BOUNDS.maxFramerateDev && !snaps(g.ratio)) || off > BOUNDS.maxOffsetSec ? 'refuse' : 'apply'],
    ['never-worse', g.fitAfter < FIT.minAbsolute || g.fitAfter - g.fitBefore < THRESHOLDS.minImprovement ? 'refuse' : 'apply'],
    ['coverage', g.coverage < THRESHOLDS.minCoverage ? 'refuse' : 'apply'],
    ['conflict', g.conflict > THRESHOLDS.hardConflict ? 'refuse' : g.conflict > THRESHOLDS.maxConflict ? 'offer' : 'apply'],
    ['already-good', g.fitBefore >= FIT.alreadyGood ? 'refuse' : 'apply'],
  ];
  let decision: Outcome = 'apply'; let rule = 'default';
  for (const [name, ceiling] of rules) if (RANK[ceiling] < RANK[decision]) { decision = ceiling; rule = name; }
  return { decision, rule, pCorrect: p };
}
/** (Consensus) Other subtitles of the same language aligned against the same speech: how many land within 0.3 s of
 *  this delay at the same rate. */
export const consensusOf = (shift: number, ratio: number, others: { shift: number; ratio: number }[]): number => others.filter((o) => Math.abs(o.ratio - ratio) < 1e-4 && Math.abs(o.shift - shift) <= 0.3).length;
