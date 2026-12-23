// The speed the player shows and counts with while «Skip silences» plays a quiet part faster: the viewer's own. Kept
// apart and tiny — the player reads it from the start, silence.ts itself is loaded only while the switch is on.
const boosted = new WeakMap<HTMLVideoElement, number>();
/** The viewer's speed while a silence is played faster; null: the speed is their own again. */
export function setBoosted(v: HTMLVideoElement, base: number | null): void { if (base === null) boosted.delete(v); else boosted.set(v, base); }
export const shownRate = (v: HTMLVideoElement): number => boosted.get(v) ?? v.playbackRate;
