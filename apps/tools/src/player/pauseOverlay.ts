// A quiet overlay over a paused video: after about 5 s paused with no input, the title, the episode, the time left
// and the clock time it would end at, and a line of the synopsis when one is known; the controls make way for it.
// Any key, touch, click, wheel or pointer movement takes it away (and the clock starts again); playing takes it away.
// Not over a sheet, a next-episode card or the end. Switched in Settings → Player (on by default; compact on a phone).
import { h } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { fmtTime, type PlayerSource } from './source';

export const PAUSE_DELAY_MS = 5000;
const pad = (n: number): string => String(n).padStart(2, '0');
/** The time left at this speed, and the clock time it ends at as HH:MM (24-hour, digits 0-9); null with no length. */
export function pauseInfo(cur: number, dur: number, rate: number, now: number): { left: number; endsAt: string } | null {
  if (!isFinite(dur) || dur <= 0) return null;
  const left = Math.max(0, dur - Math.max(0, cur)) / (rate > 0 ? rate : 1); const end = new Date(now + left * 1000);
  return { left, endsAt: `${pad(end.getHours())}:${pad(end.getMinutes())}` };
}
/** Whether the overlay is due: paused this long, no input for as long, nothing else in the way. */
export const pauseDue = (o: { paused: boolean; pausedAt: number; lastInput: number; now: number; busy: boolean }): boolean =>
  o.paused && !o.busy && o.now - o.pausedAt >= PAUSE_DELAY_MS && o.now - o.lastInput >= PAUSE_DELAY_MS;

export interface PauseOverlay { shown(): boolean; dispose(): void }
export function attachPauseOverlay(o: { root: HTMLElement; video: HTMLVideoElement; src: PlayerSource; compact: boolean; busy: () => boolean; now?: () => number }): PauseOverlay {
  const now = o.now ?? (() => Date.now());
  const m = o.src.task?.meta ?? o.src.meta;
  let pausedAt = now(); let lastInput = now(); let timer = 0; let el: HTMLElement | null = null;
  const hide = () => { if (!el) return; el.remove(); el = null; o.root.classList.remove('pause-ov'); };
  const show = () => {
    const info = pauseInfo(o.video.currentTime, o.video.duration, o.video.playbackRate, now());
    const show = m?.title && m.episode ? m.title : o.src.name;
    const ep = m?.episode ? t('episodeN', { n: localDigits(m.episode) }) : '';
    const synopsis = (m as { synopsis?: string } | undefined)?.synopsis;
    el = h('div', { class: 'kt-pause-ov' + (o.compact ? ' compact' : ''), 'aria-live': 'polite' },
      h('div', { class: 'kt-pause-box' },
        h('small', { class: 'kt-pause-label' }, t('pausedLabel')),
        h('b', { class: 'kt-pause-title', dir: 'auto' }, show),
        ep ? h('span', { class: 'kt-pause-ep', dir: 'auto' }, ep) : null,
        info ? h('span', { class: 'kt-pause-time' }, h('span', { class: 'kt-pause-left' }, t('pauseLeft', { t: fmtTime(info.left) })), h('span', { class: 'kt-pause-sep', 'aria-hidden': 'true' }, '·'), h('span', { class: 'kt-pause-end' }, t('pauseEndsAt', { t: `⁦${info.endsAt}⁩` }))) : null,
        synopsis && !o.compact ? h('p', { class: 'kt-pause-syn', dir: 'auto' }, synopsis) : null));
    o.root.append(el); o.root.classList.add('pause-ov');
  };
  const check = () => { if (!o.root.isConnected) { dispose(); return; } if (!el && pauseDue({ paused: o.video.paused && !o.video.ended, pausedAt, lastInput, now: now(), busy: o.busy() })) show(); };
  const input = () => { lastInput = now(); hide(); };
  const onPause = () => { pausedAt = now(); window.clearInterval(timer); timer = window.setInterval(check, 500); };
  const onPlay = () => { window.clearInterval(timer); timer = 0; hide(); };
  const evs = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'];
  for (const e of evs) window.addEventListener(e, input, { capture: true, passive: true });
  o.video.addEventListener('pause', onPause); o.video.addEventListener('play', onPlay); o.video.addEventListener('seeking', input);
  if (o.video.paused) onPause();
  function dispose() { window.clearInterval(timer); hide(); for (const e of evs) window.removeEventListener(e, input, { capture: true }); o.video.removeEventListener('pause', onPause); o.video.removeEventListener('play', onPlay); o.video.removeEventListener('seeking', input); }
  return { shown: () => !!el, dispose };
}
