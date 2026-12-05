// The A/B strip's rules (PL1), pure: A set (again: moved), B set after A (B before A: the two swapped; with no A or on A
// itself refused — the strip shakes),
// × clears both and, pressed with nothing set, closes the strip; the clip only with both set and B after A. The marks
// are the player's A/B loop's (abA/abB), so the loop keeps working as before.
export interface AbMarks { a: number | null; b: number | null }
export const AB_MIN = 0.1;
export function setA(m: AbMarks, t: number): AbMarks { const a = Math.max(0, t); return { a, b: m.b !== null && m.b - a >= AB_MIN ? m.b : null }; }
/** B set at `t`: after A → B; before A (by more than AB_MIN) → the two swapped, the earlier place the start (CUT1: an
 *  error there surprised more than it helped); on A itself, or with no A → refused (asks for A). */
export function setB(m: AbMarks, t: number): { marks: AbMarks; ok: boolean } {
  if (m.a === null || Math.abs(t - m.a) < AB_MIN) return { marks: m, ok: false };
  if (t < m.a) return { marks: { a: Math.max(0, t), b: m.a }, ok: true };
  return { marks: { a: m.a, b: t }, ok: true };
}
export function clearAb(m: AbMarks): { marks: AbMarks; close: boolean } { return { marks: { a: null, b: null }, close: m.a === null && m.b === null }; }
export const canCut = (m: AbMarks): boolean => m.a !== null && m.b !== null && m.b - m.a >= AB_MIN;
/** The strip's place in an older version (the A|B pill's, «kt.player.abpos»): read as the starting place. */
export const LEGACY_AB_POS = 'kt.player.abpos';
