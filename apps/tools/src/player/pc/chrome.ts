// A computer's bars around the picture, laid out from its slots (controls.ts pcLayout: top-left, top-right, the seek
// row's two ends, bottom-left, bottom-center, bottom-right): the fixed parts by id, the registry's tools in each slot's
// tools box. In every language the top bar and the whole control bar run left to right — only their words, menus and
// panels read right to left in Arabic.
import { h, icon, iconButton } from '../../ui/dom';
import { t } from '../../i18n';
import { getPrefs } from '../prefs';
import { pcLayout, controlsInSlot, type Controls, type PlayerSlot } from '../controls';
import { seekBar, timeLabels, drawCustomIn, volumeBox, placeTools } from '../chrome/phone';
import type { Chrome, PlayerApi } from '../core';

/** The transport's ids: one group, left to right in every language. */
const TRANSPORT = new Set(['prev', 'frame-back', 'play-pause', 'frame-forward', 'next']);
/** Where a slot's tools box sits among its fixed parts: where its tools start (pcLayout's order 10). */
const TOOLS_AT = 10;

export function pcChrome(api: PlayerApi, ctl: Controls): Chrome {
  const { src } = api; const P = getPrefs();
  const title = h('span', { class: 'kt-title grow', dir: 'auto' }, src.name);
  const clock = h('span', { class: 'kt-clock', hidden: !P.showClock });
  const [timeNow, timeEnd] = timeLabels(api); const bar = seekBar();
  const playBtn = iconButton('play', t('play'), () => api.toggle()); playBtn.classList.add('kt-play');
  const customBox = h('span', { class: 'kt-custom' });
  const fsBtn = iconButton('fullscreen', t('fullscreen'), () => void api.fullscreen());
  const lockBtn = iconButton('lock', t('lockScreen'), () => api.lock(true)); const gridBtn = iconButton('grid', t('playerTools'), () => ctl.toolsSheet());
  // (An episode with no list: the next one, from the card's rules — there even after its card was put away.)
  const nextEpBtn = iconButton('chevronRight', t('nextGroup'), () => api.nextEpisode()); nextEpBtn.hidden = true;
  const list = !!src.playlist?.length;
  const parts: Record<string, HTMLElement | null> = {
    back: iconButton('back', t('back'), () => api.close()), title, clock,
    'subs-menu': iconButton('subtitles', t('navSubs'), (e) => api.sheet('subs', e)), 'audio-menu': iconButton('music', t('audioSection'), () => api.sheet('audio')),
    batch: api.batchCount() > 1 ? iconButton('list', t('batchFiles'), () => api.sheet('batch')) : null, more: iconButton('more', t('more'), () => api.sheet('more')),
    'time-start': timeNow, 'time-end': timeEnd,
    lock: lockBtn, prev: list ? iconButton('chevronLeft', t('previous'), () => api.neighbour(-1)) : null,
    'frame-back': iconButton('rewind', t('frameBack'), () => api.frameStep(-1)), 'play-pause': playBtn, 'frame-forward': iconButton('fastForward', t('frameForward'), () => api.frameStep(1)),
    next: list ? iconButton('chevronRight', t('next'), () => api.neighbour(1)) : nextEpBtn, volume: volumeBox(api),
    custom: customBox, 'tools-grid': gridBtn, fullscreen: fsBtn,
  };
  const boxes: Partial<Record<PlayerSlot, HTMLElement>> = { 'top-right': h('span', { class: 'kt-tools kt-top-tools' }), 'bottom-right': h('span', { class: 'kt-tools' }) };
  /** A slot's parts in order: the fixed ones by id, its tools box where its tools start, the transport in one group. */
  const slot = (s: PlayerSlot): HTMLElement[] => {
    const out: HTMLElement[] = []; let tr: HTMLElement | null = null; const box = boxes[s]; let boxed = !box;
    for (const c of controlsInSlot(pcLayout(getPrefs()), s)) {
      if (!boxed && c.order >= TOOLS_AT) { out.push(box!); boxed = true; }
      if (!(c.id in parts)) continue;   // (a registry tool: drawn in the tools box)
      const el = parts[c.id]; if (TRANSPORT.has(c.id)) { if (!tr) { tr = h('span', { class: 'kt-transport', dir: 'ltr' }); out.push(tr); } if (el) tr.append(el); continue; }
      tr = null; if (el) out.push(el);
    }
    if (!boxed) out.push(box!);
    return out;
  };
  const top = h('div', { class: 'kt-top', dir: 'ltr' }, ...slot('top-left'), ...slot('top-right'));
  const bottom = h('div', { class: 'kt-bottom', dir: 'ltr' },
    h('div', { class: 'kt-row', dir: 'ltr' }, ...slot('seek-leading'), bar, ...slot('seek-trailing')),
    h('div', { class: 'kt-row buttons' }, ...slot('bottom-left'), ...slot('bottom-center'), h('span', { class: 'grow' }), ...slot('bottom-right')));
  api.root.classList.add('pcx');
  return { top, bottom, title, clock, seek: bar, timeNow, timeEnd, playBtn, nextEpBtn,
    drawTools: () => placeTools(ctl, api.root, boxes['bottom-right']!, boxes['top-right']!, [gridBtn, fsBtn], lockBtn), drawCustom: () => drawCustomIn(customBox, api),
    // (The button draws what it will do: the corners out to enter, in to leave.)
    paintFull: (on) => { fsBtn.replaceChildren(icon(on ? 'fullscreenExit' : 'fullscreen')); fsBtn.title = t(on ? 'fullscreenExit' : 'fullscreen'); fsBtn.setAttribute('aria-label', fsBtn.title); fsBtn.setAttribute('aria-pressed', String(on)); } };
}
