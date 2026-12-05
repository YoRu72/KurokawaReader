// The A/B strip's rules (PL1), pure: A set (again: moved), B set only after A (B before A refused — the strip shakes),
// × clears both and, pressed with nothing set, closes the strip; the clip only with both set and B after A. The marks
// are the player's A/B loop's (abA/abB), so the loop keeps working as before.
export interface AbMarks { a: number | null; b: number | null }
export const AB_MIN = 0.1;
export function setA(m: AbMarks, t: number): AbMarks { const a = Math.max(0, t); return { a, b: m.b !== null && m.b - a >= AB_MIN ? m.b : null }; }
export function setB(m: AbMarks, t: number): { marks: AbMarks; ok: boolean } {
  if (m.a === null || t - m.a < AB_MIN) return { marks: m, ok: false };
  return { marks: { a: m.a, b: t }, ok: true };
}
export function clearAb(m: AbMarks): { marks: AbMarks; close: boolean } { return { marks: { a: null, b: null }, close: m.a === null && m.b === null }; }
export const canCut = (m: AbMarks): boolean => m.a !== null && m.b !== null && m.b - m.a >= AB_MIN;
/** The strip's place in an older version (the A|B pill's, «kt.player.abpos»): read as the starting place. */
export const LEGACY_AB_POS = 'kt.player.abpos';
