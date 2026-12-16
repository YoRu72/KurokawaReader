// The month calendar's arithmetic, kept free of the page so it can be tested alone: which weekday a week starts on in
// each language, a month moved by ±n across year ends, and the month laid out as whole weeks of day keys.

/** 0 = Sunday … 6 = Saturday. Arabic calendars start the week on Saturday; the other languages here on Sunday. */
export const weekStartFor = (lang: string): number => (lang === 'ar' ? 6 : 0);
/** The switch «Start the week on Monday» (the release calendar's options), shared by every month calendar. */
export const MONDAY_KEY = 'kt.cal.monday';
export const mondayFirst = (): boolean => { try { return localStorage.getItem(MONDAY_KEY) === '1'; } catch { return false; } };
/** The week's first day as the user set it: Monday when asked for, else the language's own. */
export const weekStartPref = (lang: string): number => (mondayFirst() ? 1 : weekStartFor(lang));

/** The month `delta` months from year `y`, month `m` (0–11), across year ends either way. */
export function shiftMonth(y: number, m: number, delta: number): { y: number; m: number } {
  const i = y * 12 + m + delta; return { y: Math.floor(i / 12), m: ((i % 12) + 12) % 12 };
}

export const dayKey = (y: number, m: number, d: number): string => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** The weekdays in column order. */
export const weekdayOrder = (weekStart: number): number[] => Array.from({ length: 7 }, (_, i) => (weekStart + i) % 7);

/** The month as whole weeks: null before the 1st and after the last day, else the day's key (YYYY-MM-DD). */
export function monthCells(y: number, m: number, weekStart: number): (string | null)[] {
  const lead = (new Date(y, m, 1).getDay() - weekStart + 7) % 7; const n = new Date(y, m + 1, 0).getDate();
  const out: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= n; d++) out.push(dayKey(y, m, d));
  while (out.length % 7) out.push(null);
  return out;
}

/** How strongly a day is marked, 0–4, from the episodes watched that day (the year view's steps). */
export const level = (n: number): number => (n === 0 ? 0 : n < 2 ? 1 : n < 4 ? 2 : n < 8 ? 3 : 4);
