// Where a video was left: the place, speed and subtitle kept under its key (prefs.ts's memory), where it starts again
// when it opens, and the question «Continue from …?» when that is the choice.
import { h } from '../ui/dom';
import { t } from '../i18n';
import { remember, type PlayerPrefs, type VideoMemory } from './prefs';
import { fmtTime, type PlayerSource } from './source';
import { resumeAllowed } from './nextRules';
import { openMenu } from './menu/host';

/** What is kept of the playback now. */
export interface PlaceNow { pos: number; duration: number; speed: number; sub?: string; subDelay: number }
/** The place kept; with the show's details for an online episode or a download that has them (Continue watching). */
export function keepPlace(key: string, now: PlaceNow, src?: PlayerSource): void {
  const m = src ? src.task?.meta ?? src.meta : undefined;
  remember(key, { ...now, ...(m?.anilistId || m?.imdbId ? { anilistId: m.anilistId, imdbId: m.imdbId, season: m.season, episode: m.episode, show: m.title, cover: m.cover } : {}) });
}
/** Where to start once the length is known: a place asked for by the opener, the place kept (always), or a question
 *  (ask). mpv was told its start when it opened (engine.ts), so nothing is sought for it here. */
export function startChoice(o: { startAt?: number; mem?: VideoMemory; duration: number; resume: PlayerPrefs['resume']; mpv: boolean }): { seek?: number; ask?: number } {
  if (o.startAt) return o.mpv ? {} : { seek: o.startAt };
  // (Not a place in the first 5 s or the last 10 s, nor one past 90 % of a video already watched: nextRules.ts.)
  const m = o.mem; if (!m || !resumeAllowed(m.pos, o.duration, !!m.watched)) return {};
  if (o.resume === 'always') return o.mpv ? {} : { seek: m.pos };
  if (o.resume === 'ask') return { ask: m.pos };
  return {};
}
/** «Continue from …?»: from the start, or from the place kept. */
export function askResume(pos: number, seek: (s: number) => void): void {
  const sh = openMenu(t('resumeTitle')); sh.body.append(h('p', null, t('resumeBody', { t: fmtTime(pos) })));
  sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => { sh.close(); } }, t('resumeFromStart')), h('button', { type: 'button', class: 'btn primary', onclick: () => { seek(pos); sh.close(); } }, t('resumeContinue')));
}
