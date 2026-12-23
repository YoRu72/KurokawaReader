// The rules of the Shorts that play in the feed (shortsPlay.ts), pure so they are tested alone (tests/shortsplay.cjs).
// The fill rule and the side zones follow REX Player's Shorts (Apache-2.0, see NOTICE.md), written anew.

/** The clip that plays: the one filling most of the feed, at least half of it. While none does (a swipe half way, the
 *  page away) and on a tie, the one that was. `parts` are the shares of the feed each clip fills, `was` its index or -1. */
export function currentClip(parts: readonly number[], was: number): number {
  let best = was >= 0 && was < parts.length ? was : -1; let most = best >= 0 ? parts[best] : 0;
  parts.forEach((p, i) => { if (p >= 0.5 && p > most) { best = i; most = p; } });
  return best;
}

/** The most of an upright clip's width that filling the feed may cut away, both sides together. */
export const MAX_CUT = 0.15;
/** Whether a clip of this shape fills a feed of that shape (width ÷ height): both upright, the clip the wider one, and
 *  no more than MAX_CUT of its width lost. Else it is shown whole. */
export function fillsFeed(clip: number, feed: number): boolean {
  if (!(clip > 0) || !(feed > 0) || clip >= 1 || feed >= 1 || clip <= feed) return false;
  return 1 - feed / clip <= MAX_CUT + 1e-9;
}

/** A clip without a picture after this long is left to the full player. */
export const NO_PICTURE_MS = 2500;
/** What becomes of a clip just started: it plays, the page cannot play it, or it is too soon to say. `known`: its size
 *  has been read; `width` 0 then means sound without a picture the page can decode. */
export function startOf(s: { error: boolean; frame: boolean; known: boolean; width: number; ms: number }): 'plays' | 'cannot' | 'wait' {
  if (s.error) return 'cannot'; if (s.frame) return 'plays';
  return (s.known && !s.width) || s.ms >= NO_PICTURE_MS ? 'cannot' : 'wait';
}

/** At a clip's end: on to the next when «Play on to the next» is on and there is one, else the same again. */
export const atEnd = (auto: boolean, index: number, count: number): 'next' | 'again' => (auto && index >= 0 && index + 1 < count ? 'next' : 'again');

/** The part of the width at each side that a hold speeds up. */
export const SIDE = 0.35;
export const onSide = (x: number, width: number): boolean => width > 0 && (x < width * SIDE || x > width * (1 - SIDE));
/** The speed while held: the player's own setting, 2× when there is none. */
export const heldRate = (setting: unknown): number => { const n = Number(setting); return Number.isFinite(n) && n > 0 && n !== 1 ? Math.max(0.25, Math.min(4, n)) : 2; };

/** The wheel's turns as clips: one a gesture. A mouse's notch is enough; a touch pad's long run counts once, and again
 *  only when it is kept up. */
export const WHEEL_PX = 40, WHEEL_QUIET_MS = 90, WHEEL_AGAIN_MS = 650;
export type Wheel = { sum: number; last: number; stepped: number };
export const wheel = (): Wheel => ({ sum: 0, last: -1e9, stepped: -1e9 });
export function wheelStep(w: Wheel, dy: number, now: number): 1 | -1 | 0 {
  const fresh = now - w.last > WHEEL_QUIET_MS; w.last = now;
  if (fresh) w.stepped = -1e9; if (fresh || Math.sign(dy) !== Math.sign(w.sum)) w.sum = 0;
  if (now - w.stepped < WHEEL_AGAIN_MS) { w.sum = 0; return 0; }
  w.sum += dy; if (Math.abs(w.sum) < WHEEL_PX) return 0;
  const d = w.sum > 0 ? 1 : -1; w.sum = 0; w.stepped = now; return d;
}

/** The feed drawn again while a clip plays (the library read further, a setting changed): the clips seen so far keep
 *  their order, the new ones come after them, so that nothing jumps under the reader. */
export function keepOrder<T extends { path: string }>(before: readonly string[], now: readonly T[]): T[] {
  const at = new Map(before.map((p, i) => [p, i])); const old = now.filter((v) => at.has(v.path)).sort((a, b) => at.get(a.path)! - at.get(b.path)!);
  return [...old, ...now.filter((v) => !at.has(v.path))];
}
