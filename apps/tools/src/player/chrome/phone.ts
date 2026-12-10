// A phone's bars around the picture: the top bar (back, title, clock, the top tools, subtitles, audio, the batch's
// files, More) and the bottom one (the seek row; lock, the transport, the volume, your own buttons, the bar's tools,
// the tools grid and the screen's turn). Mirrored in Arabic but for the seek row and the button row under it.
import { h, icon, iconButton } from '../../ui/dom';
import { t } from '../../i18n';
import { getPrefs } from '../prefs';
import { barIds, customLabel, type Control, type Controls } from '../controls';
import type { Chrome, PlayerApi } from '../core';

/** The seek bar and its marks (A, B, the A/B range); the bar's segments and bookmarks are drawn into it. */
export const seekBar = (): HTMLElement => h('div', { class: 'kt-seek', role: 'slider', tabindex: '0', 'aria-label': t('seekBar') }, h('div', { class: 'kt-buf' }), h('div', { class: 'kt-played' }), h('div', { class: 'kt-knob' }), h('i', { class: 'kt-abrange', hidden: true }), h('i', { class: 'kt-mark a', hidden: true, 'data-l': 'A' }), h('i', { class: 'kt-mark b', hidden: true, 'data-l': 'B' }));
export const timeLabels = (api: PlayerApi): [HTMLElement, HTMLElement] => [h('span', { class: 'kt-time' }, '0:00'), h('button', { type: 'button', class: 'kt-time end', title: t('showRemaining'), onclick: () => api.toggleTimeEnd() }, '–:––')];
/** Your own buttons (another player's custom buttons), before the built-in ones. */
export const drawCustomIn = (box: HTMLElement, api: PlayerApi): void => { box.replaceChildren(...getPrefs().customButtons.map((b) => h('button', { type: 'button', class: 'kt-chip', onclick: () => api.runCustom(b) }, customLabel(b)))); };
/** A computer's volume, as a player there has it: the speaker to mute, a slider beside it; the wheel and ↑ ↓ too. */
export function volumeBox(api: PlayerApi): HTMLElement {
  const { video } = api;
  const volIcon = iconButton('volume', t('scMute'), () => { video.muted = !video.muted; paintVol(); });
  const volSlider = h('input', { type: 'range', class: 'kt-vol-slider', min: '0', max: '100', step: '1', 'aria-label': t('scVolume'), oninput: () => { video.muted = false; api.setVolume(Number(volSlider.value) / 100); paintVol(); } }) as HTMLInputElement;
  const paintVol = () => { const v = video.muted ? 0 : Math.min(1, api.level()); volSlider.value = String(Math.round(v * 100)); volSlider.style.setProperty('--v', `${Math.round(v * 100)}%`); volIcon.replaceChildren(icon(v === 0 ? 'volumeOff' : 'volume')); };
  video.addEventListener('volumechange', paintVol); queueMicrotask(paintVol);
  return h('div', { class: 'kt-vol' }, volIcon, volSlider);
}
/** The bar's tools and the top tools placed again: on the bar, the tools that do not fit in the line are left to the
 *  tools grid, never half shown — no sideways scroller. `ends`: the buttons after the tools on the same line. */
export function placeTools(ctl: Controls, root: HTMLElement, toolBox: HTMLElement, topToolBox: HTMLElement, ends: HTMLElement[], lockBtn: HTMLElement): void {
  const P2 = getPrefs(); const placed = (ids: string[]) => ids.map((id) => ctl.byId(id)).filter((x): x is Control => !!x).map((x) => ctl.button(x));
  toolBox.replaceChildren(...placed(barIds(P2, window.innerHeight > window.innerWidth)));
  topToolBox.replaceChildren(...placed(P2.topTools ?? []));
  // (The strip — tools, grid, full screen — is one line: beside the transport buttons in a short landscape screen, else a line of its own.)
  if (root.isConnected) for (let n = 0; n < 24 && toolBox.lastElementChild; n++) {
    const strip = [...toolBox.children, ...ends]; const ts = strip.map((c) => c.getBoundingClientRect().top); const lo = Math.min(...ts), hi = Math.max(...ts);
    const rr = toolBox.parentElement!.getBoundingClientRect(); const out = strip.some((c) => { const r = c.getBoundingClientRect(); return r.width > 0 && (r.right > rr.right + 0.5 || r.left < rr.left - 0.5); });
    if (!out && hi - lo <= 8 && (window.innerHeight >= 420 || Math.abs(lockBtn.getBoundingClientRect().top - lo) <= 8)) break;
    toolBox.lastElementChild.remove();
  }
}

export function phoneChrome(api: PlayerApi, ctl: Controls): Chrome {
  const { src } = api; const P = getPrefs();
  const title = h('span', { class: 'kt-title grow', dir: 'auto' }, src.name);
  const clock = h('span', { class: 'kt-clock', hidden: !P.showClock });
  const topToolBox = h('span', { class: 'kt-tools kt-top-tools' });
  const top = h('div', { class: 'kt-top' }, iconButton('back', t('back'), () => api.close()), title, clock, topToolBox, iconButton('subtitles', t('navSubs'), (e) => api.sheet('subs', e)), iconButton('music', t('audioSection'), () => api.sheet('audio')), api.batchCount() > 1 ? iconButton('list', t('batchFiles'), () => api.sheet('batch')) : null, iconButton('more', t('more'), () => api.sheet('more')));
  const [timeNow, timeEnd] = timeLabels(api); const bar = seekBar();
  const playBtn = iconButton('play', t('play'), () => api.toggle()); playBtn.classList.add('kt-play');
  const customBox = h('span', { class: 'kt-custom' }); const toolBox = h('span', { class: 'kt-tools' });
  const lockBtn = iconButton('lock', t('lockScreen'), () => api.lock(true)); const gridBtn = iconButton('grid', t('playerTools'), () => ctl.toolsSheet());
  // (The player has the whole screen already — its last button turns the screen, upright ↔ sideways, kept so.)
  const fsBtn = iconButton('screenRotate', t('rotateScreen'), () => api.rotateTurn()); fsBtn.dataset.act = 'rotate';
  // (An episode with no list: the next one, from the card's rules — there even after its card was put away.)
  const nextEpBtn = iconButton('chevronRight', t('nextGroup'), () => api.nextEpisode()); nextEpBtn.hidden = true;
  const bottom = h('div', { class: 'kt-bottom' },
    // (Playback runs left to right in every language, as on every player: elapsed at the left, the thumb moving right, rewind · play · forward in that order.)
    h('div', { class: 'kt-row', dir: 'ltr' }, timeNow, bar, timeEnd),
    // (So is the button row: lock first, the tools after, the same order in Arabic as in English.)
    h('div', { class: 'kt-row buttons', dir: 'ltr' }, lockBtn, h('span', { class: 'kt-transport', dir: 'ltr' }, src.playlist?.length ? iconButton('chevronLeft', t('previous'), () => api.neighbour(-1)) : null, iconButton('rewind', t('frameBack'), () => api.frameStep(-1)), playBtn, iconButton('fastForward', t('frameForward'), () => api.frameStep(1)), src.playlist?.length ? iconButton('chevronRight', t('next'), () => api.neighbour(1)) : nextEpBtn), volumeBox(api),
      h('span', { class: 'grow' }), customBox, toolBox, gridBtn, fsBtn));
  return { top, bottom, title, clock, seek: bar, timeNow, timeEnd, playBtn, nextEpBtn,
    drawTools: () => placeTools(ctl, api.root, toolBox, topToolBox, [gridBtn, fsBtn], lockBtn), drawCustom: () => drawCustomIn(customBox, api), paintFull: () => undefined };
}
