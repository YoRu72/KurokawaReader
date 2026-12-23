// The phone's sleep timer: which lengths it offers and keeps (the sheet: menu/sleep.ts). The slider, its steps of five
// minutes and the ready lengths follow REX Player's SleepTimerSheet.kt (Apache License 2.0; see NOTICE.md), written anew.
// Added here: a length typed to the minute, the length used last, and the viewer's own kept beside the ready ones.

/** The ready lengths, in minutes. */
export const SLEEP_MINUTES = [15, 30, 45, 60, 90, 120];
/** The slider's ends and step; what may be typed. */
export const SLEEP_SLIDER = { min: 5, max: 180, step: 5 };
export const SLEEP_TYPED = { min: 1, max: 600, step: 1 };

/** A length as it may be used: whole minutes, 1 to 600; half an hour when it is no number. */
export function sleepLength(v: unknown): number { return typeof v === 'number' && Number.isFinite(v) ? Math.min(SLEEP_TYPED.max, Math.max(SLEEP_TYPED.min, Math.round(v))) : 30; }

/** One press of − or +: to the next full five minutes, never below five nor past what may be typed. */
export function sleepStep(v: number, dir: 1 | -1): number {
  const s = SLEEP_SLIDER.step;
  return dir > 0 ? Math.min(SLEEP_TYPED.max, Math.floor(v / s) * s + s) : v <= SLEEP_SLIDER.min ? v : Math.max(SLEEP_SLIDER.min, Math.ceil(v / s) * s - s);
}

/** The lengths on the chips: the ready ones, then one of the viewer's own — the one running, else the last one used.
 *  (After the ready ones, not between them: those keep their places.) */
export function sleepChips(own: unknown, running: number | null): number[] {
  const extra = [running, own].find((x): x is number => typeof x === 'number' && x >= SLEEP_TYPED.min && !SLEEP_MINUTES.includes(x));
  return extra === undefined ? SLEEP_MINUTES : [...SLEEP_MINUTES, sleepLength(extra)];
}

/** What is remembered of a length that was used. */
export const sleepUsed = (n: number): { sleepLast: number; sleepOwn?: number } => ({ sleepLast: n, ...(SLEEP_MINUTES.includes(n) ? {} : { sleepOwn: n }) });
