// Two of REX Player's track rules (TrackManager.kt toggleSubtitle, TrackSelector.kt rememberSubtitleTrack /
// findMatchingTrack), pure (tests/rexsubs.cjs):
// - a tap on a track in the list: the main one tapped turns it off — the second, when there is one, takes its place —;
//   the second tapped turns the second off; with nothing on, the track becomes the main one; with only a main one on,
//   it is stacked as the second (a picture subtitle cannot be: it replaces the main one); with both on, it replaces
//   the main one.
// - the track chosen by hand, by its title and language, carried to the next video: matched on both, then the title,
//   then (a choice with no title) the language.
import { sameSlot, type Slot } from './subSelect';
import { normLang } from './langPrefs';

/** The slots after a tap on `slot` (main first). `canSecond`: the track can be a second subtitle (text, not pictures). */
export function tapPlan(now: Slot[], slot: Slot, canSecond: boolean): Slot[] {
  const [main, second] = now;
  if (sameSlot(main, slot)) return second ? [second] : [];
  if (sameSlot(second, slot)) return main ? [main] : [];
  if (!main) return [slot];
  if (!second && canSecond) return [main, slot];
  return second ? [slot, second] : [slot];
}

export interface CarryChoice { title: string; lang: string }
let carried: CarryChoice | null = null;
/** The choice made by hand in this run of the app (REX keeps it for the app's life, not on the disk). */
export const carryNow = (): CarryChoice | null => carried;
export function carryPick(title: string | undefined, lang: string | undefined): void { carried = { title: (title ?? '').trim().toLowerCase(), lang: (lang ?? '').trim().toLowerCase() }; }
export function carryClear(): void { carried = null; }
const sameLang = (a: string | undefined, b: string): boolean => { const x = (a ?? '').trim().toLowerCase(); if (!x || !b) return false; if (x === b || x.startsWith(b) || b.startsWith(x)) return true; const na = normLang(x); return !!na && na === normLang(b); };
/** The track of the next video that matches the carried choice, or null. `titleOf`: a track's own title (not a file name). */
export function matchCarry<T>(cands: T[], c: CarryChoice | null, titleOf: (x: T) => string | undefined, langOf: (x: T) => string | undefined): T | null {
  if (!c || (!c.title && !c.lang)) return null;
  const tt = (x: T) => (titleOf(x) ?? '').trim().toLowerCase();
  if (c.title && c.lang) { const m = cands.find((x) => tt(x) === c.title && sameLang(langOf(x), c.lang)); if (m) return m; }
  if (c.title) { const m = cands.find((x) => tt(x) === c.title); if (m) return m; }
  if (!c.title && c.lang) { const m = cands.find((x) => sameLang(langOf(x), c.lang)); if (m) return m; }
  return null;
}
