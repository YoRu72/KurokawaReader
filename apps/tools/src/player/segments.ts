// Skip segments: the parts of an episode a viewer may jump over — the intro, a recap, the outro (the credits), the
// next episode's preview, a «mixed» part (an intro or an outro laid over the story), a sponsor stretch (chapters a
// video add-on marks with the sponsor-segment convention), a silence (found in a local file) — each a time range
// with the source that told it and how sure it is; and a post-credits scene, never a skip of its own but where skipping the
// credits lands. Pure: the sources' answers merged (merge), the one playing now (activeAt), where a skip lands
// (skipTarget). The sources are in segSources.ts; the button and auto-skip in skipState.ts and skipHost.ts.

import { dropOutvoted, dropSelfContradicting, voter } from './segConsensus';

export type SegKind = 'intro' | 'recap' | 'outro' | 'preview' | 'mixed' | 'post' | 'sponsor' | 'silence';
/** Who told it: the file's own chapters, a timestamp service, our own audio fingerprint (P11), or a guess. */
export type SegSource = 'chapters' | 'timestamps' | 'fingerprint' | 'heuristic' | 'silence';
/** What auto-skip and the labels know: a mixed part counts as the side it stands for, when known. */
export type SkipKind = 'intro' | 'recap' | 'outro' | 'preview' | 'sponsor';
/** The episode's own parts (the «Skip …» buttons and their auto-skip switches); sponsor and silence keep their own settings. */
export const EPISODE_KINDS = ['intro', 'recap', 'outro', 'preview'] as const;
export interface Segment {
  kind: SegKind; start: number; end: number; source: SegSource;
  /** 0..1: how sure the source is (chapters named plainly 0.9, a service's answer 0.8 or its own, a guess lower). */
  confidence: number;
  /** A mixed part: the intro's or the outro's. */
  of?: 'intro' | 'outro';
  /** The length of the file the source measured it on (a service's), when it says. */
  measuredOn?: number;
  /** A sponsor stretch's own words (its chapter title after the marker). */
  label?: string;
  /** A timestamp service's own name (several may answer; each is a voter of its own — segConsensus.ts). */
  service?: string;
}

export const SEG = {
  /** Shorter parts are dropped. */ minLen: 5,
  /** Longer parts are dropped (a whole act called «Intro» is no intro) — but a film's credits may run long. */ maxLen: 240, maxFilmOutro: 900,
  /** A file shorter than this is a placeholder or a clip: nothing to skip. */ realContent: 121,
  /** A service's answer measured on a file whose length differs by more than this is for another cut: dropped. */ tolAbs: 4, tolRel: 0.01,
  /** The same kind starting this soon after the one left takes over without the button going away. */ grace: 2,
  /** Parts of one kind this close are one part. */ joinGap: 1,
};
/** The sources in their order: the file's own chapters first, then the services (in the order their lists are given),
 *  then our fingerprint, then a guess from the chapters' shape. */
export const PRIORITY: SegSource[] = ['chapters', 'timestamps', 'fingerprint', 'heuristic', 'silence'];
const rank = (s: SegSource): number => PRIORITY.indexOf(s);

/** The side a part stands for (a mixed part's own side), or null when it is never skipped by itself. */
export function skipKindOf(s: Pick<Segment, 'kind' | 'of'>): SkipKind | null {
  if (s.kind === 'mixed') return s.of ?? null;
  // (A silence is drawn on the seek bar only: silence.ts plays it.)
  return s.kind === 'post' || s.kind === 'silence' ? null : s.kind;
}
/** The button's words: «Skip intro», «Skip recap», «Skip credits», «Skip preview»; a mixed part of no known side «Skip». */
export function labelKey(s: Pick<Segment, 'kind' | 'of'>): 'skipIntro' | 'skipRecap' | 'skipCredits' | 'skipPreview' | 'skipPart' | 'skipSponsorBtn' {
  const k = skipKindOf(s);
  if (k === 'sponsor') return 'skipSponsorBtn';
  return k === 'intro' ? 'skipIntro' : k === 'recap' ? 'skipRecap' : k === 'outro' ? 'skipCredits' : k === 'preview' ? 'skipPreview' : 'skipPart';
}
/** The toast after an auto-skip: «Skipped the intro» … */
export function skippedKey(k: SkipKind): 'skippedIntro' | 'skippedRecap' | 'skippedCredits' | 'skippedPreview' | 'skippedSponsor' {
  if (k === 'sponsor') return 'skippedSponsor';
  return k === 'intro' ? 'skippedIntro' : k === 'recap' ? 'skippedRecap' : k === 'outro' ? 'skippedCredits' : 'skippedPreview';
}
/** What one source may supply only once (the first source in order that has it wins it): a mixed part counts as its side. */
const category = (s: Segment): string => (s.kind === 'mixed' ? s.of ?? 'mixed' : s.kind);
export const segId = (s: Pick<Segment, 'source' | 'kind' | 'start' | 'end'>): string => `${s.source}:${s.kind}:${s.start.toFixed(2)}:${s.end.toFixed(2)}`;
export const isOutro = (s: Pick<Segment, 'kind' | 'of'>): boolean => skipKindOf(s) === 'outro';

/** A tolerance for a service's measured length against this file's. */
export const tolerance = (duration: number): number => Math.max(SEG.tolAbs, duration * SEG.tolRel);

/** One source's parts made fit for this file: lengths checked, ranges clamped to the file, too short or too long
 *  dropped, parts of one kind that touch joined. */
function clean(list: Segment[], duration: number, film: boolean): Segment[] {
  const out: Segment[] = [];
  for (const s0 of list) {
    if (!s0 || typeof s0.start !== 'number' || typeof s0.end !== 'number' || Number.isNaN(s0.start) || Number.isNaN(s0.end)) continue;
    if (s0.measuredOn !== undefined && s0.measuredOn > 0 && Math.abs(s0.measuredOn - duration) > tolerance(duration)) continue;
    const start = Math.max(0, s0.start); const end = Math.min(duration, s0.end === Infinity ? duration : s0.end);
    // (A sponsor stretch may be short and long; a silence is checked where it is found.)
    const free = s0.kind === 'sponsor' || s0.kind === 'silence';
    if (!Number.isFinite(start) || !Number.isFinite(end) || start >= duration || end - start < (free ? 0.5 : SEG.minLen)) continue;
    const top = s0.kind === 'post' || free ? Infinity : isOutro(s0) && film ? SEG.maxFilmOutro : SEG.maxLen;
    if (end - start > top) continue;
    out.push({ ...s0, start, end, confidence: Math.max(0, Math.min(1, Number.isFinite(s0.confidence) ? s0.confidence : 0.5)) });
  }
  out.sort((a, b) => a.start - b.start);
  const joined: Segment[] = [];
  for (const s of out) {
    const prev = [...joined].reverse().find((x) => x.kind === s.kind && x.of === s.of);
    if (prev && s.kind !== 'sponsor' && s.start - prev.end <= SEG.joinGap && s.start >= prev.start) { prev.end = Math.max(prev.end, s.end); prev.confidence = Math.max(prev.confidence, s.confidence); continue; }
    joined.push({ ...s });
  }
  return joined;
}

/** The sources' answers as one list for this file (sorted by start):
 *  - none for a file under the real-content length;
 *  - a source's intro and recap that overlap dropped, and a part no other source backs dropped when two sources back
 *    a clashing one of its kind (segConsensus.ts);
 *  - per kind, the first source in order (chapters, the services, our fingerprint, a guess) that has that kind supplies it;
 *  - overlapping parts: the higher source (then the surer one) keeps its range, the other is cut to its larger free
 *    side, and dropped when that is under the minimum. */
export function merge(lists: Segment[][], duration: number, film = false): Segment[] {
  if (!(duration > 0)) return [];
  // (A short clip has no episode parts — but a video's sponsor stretches count at any length.)
  // (Each source's self-contradicting parts out, then the outvoted ones — segConsensus.ts —; per kind the first voter in
  // order wins: by source, then by the list's place, so of several services the first that has the kind supplies it.)
  const lists2 = dropOutvoted(lists.map((l) => dropSelfContradicting(clean(l ?? [], duration, film).filter((s) => duration >= SEG.realContent || s.kind === 'sponsor'))));
  const all = lists2.flat(); const ord = new Map<Segment, number>(); lists2.forEach((l, i) => l.forEach((s) => ord.set(s, rank(s.source) * 1000 + i)));
  const winner = new Map<string, string>();
  for (const s of [...all].sort((a, b) => (ord.get(a) ?? 0) - (ord.get(b) ?? 0))) if (!winner.has(category(s))) winner.set(category(s), voter(s));
  const chosen = all.filter((s) => winner.get(category(s)) === voter(s));
  const placed: Segment[] = [];
  for (const s of chosen.sort((a, b) => rank(a.source) - rank(b.source) || b.confidence - a.confidence || a.start - b.start)) {
    let { start, end } = s; let gone = false;
    for (const p of placed) {
      if (end <= p.start || start >= p.end) continue;
      // (The free part before the placed one, or after it — the longer.)
      const before = p.start - start; const after = end - p.end;
      if (before <= 0 && after <= 0) { gone = true; break; }
      if (before >= after) end = p.start; else start = p.end;
    }
    if (gone || end - start < (s.kind === 'sponsor' || s.kind === 'silence' ? 0.5 : SEG.minLen)) continue;
    placed.push({ ...s, start, end });
  }
  return placed.sort((a, b) => a.start - b.start);
}

/** The part playing at `t` that a button is offered for (start ≤ t < end; a post-credits scene never); with the one
 *  shown before: a part of its kind starting within the grace takes over at once. */
export function activeAt(segs: Segment[], t: number, prev?: Segment | null, ok: (s: Segment) => boolean = () => true): Segment | null {
  const here = segs.find((s) => s.kind !== 'post' && t >= s.start && t < s.end && ok(s));
  if (here) return here;
  if (prev) { const soon = segs.find((s) => s !== prev && s.kind !== 'post' && ok(s) && category(s) === category(prev) && s.start > t && s.start - t <= SEG.grace); if (soon) return soon; }
  return null;
}

/** The post-credits scene after an outro: a «post» part that starts at or after its end (and inside the file). */
export function sceneAfter(segs: Segment[], s: Segment, duration: number): Segment | null {
  if (!isOutro(s)) return null;
  return segs.filter((x) => x.kind === 'post' && x.start >= s.end - 0.5 && x.end > x.start && x.start < duration).sort((a, b) => a.start - b.start)[0] ?? null;
}

/** Where skipping a part lands: its end (never past the file's last moment); the credits with a scene after them →
 *  the scene; the credits with none → their end and the next episode offered. */
export function skipTarget(segs: Segment[], s: Segment, duration: number): { to: number; scene: boolean; offerNext: boolean } {
  const scene = sceneAfter(segs, s, duration);
  const last = Math.max(0, duration - 0.05);
  if (scene) return { to: Math.min(scene.start, last), scene: true, offerNext: false };
  return { to: Math.min(s.end, last), scene: false, offerNext: isOutro(s) };
}

/** The outro the next-episode rules go by: the latest (largest end) outro part, or null. */
export function latestOutro(segs: Segment[]): Segment | null {
  return segs.filter(isOutro).sort((a, b) => b.end - a.end)[0] ?? null;
}
