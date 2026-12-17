// Where a video was left: the place, speed and subtitle kept under its key (prefs.ts's memory), where it starts again
// when it opens, and the question «Continue from …?» when that is the choice.
import { h, icon } from '../ui/dom';
import { t } from '../i18n';
import { remember, type PlayerPrefs, type VideoMemory } from './prefs';
import { fmtTime, type PlayerSource } from './source';
import { resumeAllowed } from './nextRules';

/** What is kept of the playback now. */
export interface PlaceNow { pos: number; duration: number; speed: number; sub?: string; subDelay: number }
/** The place kept; with the show's details for an online episode or a download that has them (Continue watching). */
export function keepPlace(key: string, now: PlaceNow, src?: PlayerSource): void {
  const m = src ? src.task?.meta ?? src.meta : undefined;
  remember(key, { ...now, ...(m?.anilistId || m?.imdbId ? { anilistId: m.anilistId, imdbId: m.imdbId, season: m.season, episode: m.episode, show: m.title, cover: m.cover } : {}) });
}
/** Where to start once the length is known: a place asked for by the opener, the place kept (always, or «ask» that
 *  resumes by itself) — `resumed`, said in a pill with «Restart» —, or the start with the place offered (`offer`: «ask»
 *  that does not). mpv was told its start when it opened (engine.ts), so nothing is sought for it here. */
export function startChoice(o: { startAt?: number; mem?: VideoMemory; duration: number; resume: PlayerPrefs['resume']; autoResumeAsk?: boolean; mpv: boolean }): { seek?: number; resumed?: number; offer?: number } {
  if (o.startAt) return o.mpv ? {} : { seek: o.startAt };
  // (Not a place in the first 5 s or the last 10 s, nor one past 90 % of a video already watched: nextRules.ts.)
  const m = o.mem; if (!m || !resumeAllowed(m.pos, o.duration, !!m.watched)) return {};
  if (o.resume === 'always' || (o.resume === 'ask' && o.autoResumeAsk === true)) return o.mpv ? { resumed: m.pos } : { seek: m.pos, resumed: m.pos };
  if (o.resume === 'ask') return { offer: m.pos };
  return {};
}
/** The pill at the top (another player's): «Resumed from 12:34 · Restart» or «Watched up to 12:34 · Resume» — playback
 *  goes on under it; gone after a few seconds or once used. */
export function resumePill(root: HTMLElement, o: { resumed?: number; offer?: number; seek: (s: number) => void; top: () => number }): () => void {
  const pos = o.resumed ?? o.offer; if (pos === undefined) return () => undefined;
  const restart = o.resumed !== undefined;
  const off = () => { window.clearTimeout(timer); el.remove(); };
  const act = h('button', { type: 'button', class: 'kt-resume-act', onclick: (e: Event) => { e.stopPropagation(); o.seek(restart ? 0 : pos); off(); } }, icon(restart ? 'undo' : 'play'), t(restart ? 'resumeRestart' : 'resumeAct'));
  const el = h('div', { class: 'kt-resume-pill', role: 'status' }, h('span', { class: 'kt-resume-text' }, t(restart ? 'resumedFrom' : 'watchedUpTo', { t: fmtTime(pos) })), act);
  // (Its own pointer events: a tap on it is never the picture's tap.)
  el.addEventListener('pointerdown', (e) => e.stopPropagation());
  el.style.top = `${o.top()}px`; root.append(el);
  const timer = window.setTimeout(off, 8000);
  return off;
}
