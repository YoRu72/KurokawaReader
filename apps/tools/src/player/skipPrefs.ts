// Settings → Player → Skipping and Next episode, read with their defaults: the skip buttons on, every auto-skip off,
// no timestamp service (an empty address); the card at 99 %, «Still watching?» off.
import { getSettings } from '../settings';
import { getPrefs } from './prefs';
import { SKIP_DEFAULTS, type SkipPrefs } from './skipState';
import { clampNext, type NextPrefs } from './nextRules';

export function skipPrefs(): SkipPrefs {
  const s = getSettings().playerSkip ?? {};
  // (The older «Skip openings: off» of the player's own panel still turns the buttons off until this is set.)
  const buttons = typeof s.buttons === 'boolean' ? s.buttons : getPrefs().autoSkip !== 'off';
  const a = s.auto ?? {};
  return { buttons, auto: { intro: a.intro === true, recap: a.recap === true, outro: a.outro === true, preview: a.preview === true } };
}
/** The timestamp service's address: '' — none asked. */
export const segmentService = (): string => (getSettings().playerSkip?.base ?? '').trim();
export const nextPrefs = (): NextPrefs => clampNext(getSettings().playerNext);
export { SKIP_DEFAULTS };
