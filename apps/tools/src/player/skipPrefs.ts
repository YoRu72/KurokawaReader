// Settings → Player → Skipping and Next episode, read with their defaults, and the older choices carried over:
// - the episode's parts (intro, recap, credits, preview): a button each, auto-skip per kind off — unless the older
//   «Skip openings» choice of the player's own panel said otherwise and nothing newer was set: «off» → no buttons,
//   «auto» → each kind skipped by itself, «button» → buttons;
// - sponsor stretches: the player's own «Sponsor segments» choice (off / button / auto), as it was;
// - silences: «Skip silences» (on = skipped by itself), as it was;
// - the shared skip-times source: asked by default at its built-in address (kept here only, never shown); an address
//   of one's own replaces it; its switch alone turns it on or off (an empty address is the built-in one);
// - the TV and film services (by IMDb id): on, with a key of one's own optional. Next episode: the card at 99 %, «Still watching?» off.
import { getSettings } from '../settings';
import { getPrefs } from './prefs';
import { SKIP_DEFAULTS, type SkipPrefs, type SkipMode } from './skipState';
import { clampNext, type NextPrefs } from './nextRules';
import { EPISODE_KINDS } from './segments';

/** The shared skip-times source's own address (an anime episode's opening, ending and recap times shared by its
 *  viewers): {mal} {episode} {duration} filled in (segSources.ts lookupUrl). */
export const DEFAULT_SKIP_SOURCE = 'https://api.aniskip.com/v2/skip-times/{mal}/{episode}?types[]=op&types[]=ed&types[]=mixed-op&types[]=mixed-ed&types[]=recap&episodeLength={duration}';

export function skipPrefs(): SkipPrefs {
  const s = getSettings().playerSkip ?? {}; const old = getPrefs();
  const buttons = typeof s.buttons === 'boolean' ? s.buttons : old.autoSkip !== 'off';
  const mode = { ...SKIP_DEFAULTS.mode };
  for (const k of EPISODE_KINDS) { const a = s.auto?.[k]; const auto = typeof a === 'boolean' ? a : old.autoSkip === 'auto'; mode[k] = auto ? 'auto' : buttons ? 'button' : 'off'; }
  mode.sponsor = (['off', 'button', 'auto'] as SkipMode[]).includes(old.skipSponsor) ? old.skipSponsor : 'button';
  mode.silence = old.skipSilence ? 'auto' : 'off';
  return { mode };
}
/** The buttons of the episode's parts shown (Settings' switch, or the older choice). */
export const skipButtonsOn = (): boolean => { const s = getSettings().playerSkip ?? {}; return typeof s.buttons === 'boolean' ? s.buttons : getPrefs().autoSkip !== 'off'; };
/** The address of one's own typed in Settings ('' — none: the built-in one). */
export const customSkipSource = (): string => { const b = (getSettings().playerSkip?.base ?? '').trim(); return b === DEFAULT_SKIP_SOURCE ? '' : b; };
/** The timestamp source's address: one's own, else the built-in one; '' — none asked (switched off). */
export function segmentService(): string {
  if (getSettings().playerSkip?.shared === false) return '';
  return customSkipSource() || DEFAULT_SKIP_SOURCE;
}
/** The TV and film skip-time services (skipServices.ts): asked unless switched off; the key of one's own ('' — none). */
export const skipServicesOn = (): boolean => getSettings().playerSkip?.services !== false;
export const skipServiceKey = (): string => (getSettings().playerSkip?.introDbKey ?? '').trim();
// (PERF1: asked at every timeupdate — clamped once per stored value, not each time.)
let nextMemo: { raw: unknown; v: NextPrefs } | null = null;
export const nextPrefs = (): NextPrefs => { const raw = getSettings().playerNext; if (!nextMemo || nextMemo.raw !== raw) nextMemo = { raw, v: clampNext(raw) }; return nextMemo.v; };
export { SKIP_DEFAULTS };
