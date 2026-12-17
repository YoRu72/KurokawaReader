// The pure parts of the manual offset bar (syncBar.ts, S19) and the auto-sync verdict over the player (syncPop.ts,
// S23): a step clamped to the player's ±60 s and rounded to 0.01 s; «Discard» only when the delay moved since the bar
// opened; how long each verdict stays (synced 6 s, 1.6 s once thanked, «Still off» until closed; an offer or another
// version 12 s; declined or an error 7 s; the check itself while it runs). Tests: tests/structsync.cjs.
export const stepDelay = (v: number, d: number): number => Math.round(Math.max(-60, Math.min(60, v + d)) * 100) / 100;
export const isDirty = (now: number, was: number): boolean => Math.round(now * 100) !== Math.round(was * 100);
export type VerdictPhase = 'analyzing' | 'synced' | 'offer' | 'wrong' | 'declined' | 'error';
export function dwellFor(phase: VerdictPhase, thumb: 'up' | 'down' | null): number | null {
  if (phase === 'synced') return thumb === 'down' ? null : thumb === 'up' ? 1600 : 6000;
  if (phase === 'offer' || phase === 'wrong') return 12000;
  if (phase === 'declined' || phase === 'error') return 7000;
  return null;
}
