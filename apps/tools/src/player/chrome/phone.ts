// A phone's bars around the picture, laid out as another player's capsules:
//   top — back and the title (with n/N in a playlist) in one capsule, the clock; the top tools, subtitles, audio, the
//   batch's files and More in another (a second line when the phone is upright);
//   centre — previous, play, next (a double tap at either side seeks, as in REX Player: no step buttons);
//   bottom — the chapter pill and the skip chip, then REX Player's button row in capsules (left: lock, the screen's
//   turn, the speed; then Frames/A-B, the clip and the bar's other tools; at the right: the floating window, the
//   aspect, the camera, the tools grid; scrolled sideways where the phone is narrower), the seek row the lowest.
// Mirrored in Arabic but for the seek row and the centre cluster (playback runs left to right).
import { customIcon, iconImg } from '../iconStore';
import { h, icon, iconButton } from '../../ui/dom';
import { t, localDigits } from '../../i18n';
import { getPrefs } from '../prefs';
import { customLabel, barIds, type Controls } from '../controls';
import type { Chrome, PlayerApi } from '../core';

/** The seek bar and its marks (A, B, the A/B range); the bar's segments and bookmarks are drawn into it. */
export const seekBar = (): HTMLElement => h('div', { class: 'kt-seek', role: 'slider', tabindex: '0', 'aria-label': t('seekBar') }, h('div', { class: 'kt-buf' }), h('div', { class: 'kt-played' }), h('div', { class: 'kt-knob' }), h('i', { class: 'kt-abrange', hidden: true }), h('i', { class: 'kt-mark a', hidden: true, 'data-l': 'A' }), h('i', { class: 'kt-mark b', hidden: true, 'data-l': 'B' }));
export const timeLabels = (api: PlayerApi): [HTMLElement, HTMLElement] => [h('span', { class: 'kt-time' }, '0:00'), h('button', { type: 'button', class: 'kt-time end', title: t('showRemaining'), onclick: () => api.toggleTimeEnd() }, '–:––')];
/** Your own buttons (another player's custom buttons), before the built-in ones. */
export const drawCustomIn = (box: HTMLElement, api: PlayerApi): void => { box.replaceChildren(...getPrefs().customButtons.map((b) => h('button', { type: 'button', class: 'kt-chip', onclick: () => api.runCustom(b) }, customLabel(b)))); };
/** The centre's own pictures (another player's skip previous / next), not in the app's icon set. */
const OWN: Record<string, string> = { skipPrev: '<path d="M6 5v14"/><path d="M19 5 9 12l10 7z"/>', skipNext: '<path d="M18 5v14"/><path d="M5 5l10 7-10 7z"/>' };
const ownButton = (name: string, label: string, run: () => void): HTMLButtonElement => { const b = iconButton(name, label, run); b.querySelector('svg')!.innerHTML = OWN[name]; const u = customIcon(name === 'skipPrev' ? 'prev' : 'next'); if (u) b.replaceChildren(iconImg(u)); return b; };
const upright = (): boolean => window.innerHeight > window.innerWidth;

/** Which of REX Player's bottom capsules a bar tool sits in (REX's defaults, app/…/preferences/AppearancePreferences.kt:
 *  bottom left LOCK_CONTROLS, SCREEN_ROTATION, PLAYBACK_SPEED, then REPEAT_MODE, AB_LOOP; bottom right PICTURE_IN_PICTURE,
 *  ASPECT_RATIO, the screenshot). Any other tool joins the middle one; the order inside a capsule is the bar's own, but
 *  the right one's three read as REX's (floating window · aspect · camera) whatever their order on the bar (a computer's). */
const CAPSULE: Record<string, 'left' | 'right'> = { rotation: 'left', speed: 'left', pip: 'right', aspect: 'right', shot: 'right' };
/** Bar tools the phone's bars already have as fixed buttons (the bottom left capsule's lock and turn, the top capsule's
 *  subtitles and audio). */
const FIXED_TWIN = ['lock', 'rotation', 'subs', 'audio'];
export interface PhoneRow { row: HTMLElement; left: HTMLElement; nav: HTMLElement; right: HTMLElement; size?: string }

/** A fade at the row's end that has more (the row scrolls sideways). */
const edges = (row: HTMLElement): void => { const x = row.scrollLeft, m = row.scrollWidth - row.clientWidth; row.classList.toggle('more-l', x > 1); row.classList.toggle('more-r', x < m - 1); };
/** The bar's tools placed again in their capsules. An upright phone is narrower than REX's nine 48 px buttons (432 px):
 *  the row scrolls sideways — every tool stays on the bar, none is sent to the grid —, and starts at its left end in every
 *  language whenever the screen's size changes. The skip chip sits above, not on the row. */
function placeTools(ctl: Controls, root: HTMLElement, at: PhoneRow, topToolBox: HTMLElement, skipBox: HTMLElement): void {
  const P2 = getPrefs(); const one = (id: string) => { const x = ctl.byId(id); return x ? ctl.button(x, false, id === 'aspect') : null; };
  const placed = (ids: string[]) => ids.map(one).filter((x): x is HTMLElement => !!x);
  // (A tool that is one of the bars' own fixed buttons — the lock, the screen's turn, subtitles, audio — is not drawn a
  // second time beside it; it stays in the tools grid, and on a computer's bar.)
  const ids = barIds(P2, upright()).filter((id) => !FIXED_TWIN.includes(id));
  skipBox.replaceChildren(...placed(ids.filter((id) => id === 'skip')));
  const tools = ids.filter((id) => id !== 'skip').map((id) => [id, one(id)] as const).filter((x): x is readonly [string, HTMLElement] => !!x[1]);
  const REX_RIGHT = ['pip', 'aspect', 'shot'];
  const into = (box: HTMLElement, side: 'left' | 'right' | undefined, before: Element | null) => {
    const mine = tools.filter(([id]) => CAPSULE[id] === side); if (side === 'right') mine.sort((a, b) => REX_RIGHT.indexOf(a[0]) - REX_RIGHT.indexOf(b[0]));
    for (const [, b] of mine) box.insertBefore(b, before); };
  // (The capsules' fixed buttons keep their places: the lock and the turn first at the left, the grid last at the right.)
  for (const box of [at.left, at.nav, at.right]) for (const k of [...box.children]) if (!(k as HTMLElement).dataset.fixed) k.remove();
  into(at.left, 'left', null); into(at.nav, undefined, null); into(at.right, 'right', at.right.querySelector('[data-fixed="grid"]'));
  // (Upright, the chapters are the pill above the seek bar: not again in the top capsule.)
  topToolBox.replaceChildren(...placed((P2.topTools ?? []).filter((id) => !FIXED_TWIN.includes(id) && !(upright() && id === 'chapters'))));
  if (!root.isConnected) return;
  const k = `${window.innerWidth}x${window.innerHeight}`; if (at.size !== k) { at.size = k; at.row.scrollLeft = 0; }
  edges(at.row);
}

export function phoneChrome(api: PlayerApi, ctl: Controls): Chrome {
  const { src, video } = api; const P = getPrefs();
  const list = src.playlist ?? []; const at = list.findIndex((x) => x.url === src.url);
  const title = h('span', { class: 'kt-title grow', dir: 'auto' }, src.name);
  const head = h('div', { class: 'kt-cap kt-ph-head' }, iconButton('back', t('back'), () => api.close()), h('i', { class: 'kt-cap-div', 'aria-hidden': 'true' }), title,
    list.length > 1 && at >= 0 ? h('small', { class: 'kt-ph-pos', dir: 'ltr' }, localDigits(`${at + 1}/${list.length}`)) : null);
  const clock = h('span', { class: 'kt-clock', hidden: !P.showClock });
  const topToolBox = h('span', { class: 'kt-tools kt-top-tools' });
  const tools = h('div', { class: 'kt-cap kt-ph-tools' }, topToolBox, iconButton('subtitles', t('navSubs'), (e) => api.sheet('subs', e)), iconButton('music', t('audioSection'), () => api.sheet('audio')), api.batchCount() > 1 ? iconButton('list', t('batchFiles'), () => api.sheet('batch')) : null, api.queued() ? iconButton('list', t('queueTitle'), () => api.sheet('queue')) : null, iconButton('more', t('more'), () => api.sheet('more')));
  const top = h('div', { class: 'kt-top kt-phc', dir: 'ltr' }, head, clock, tools);
  // ---- the centre cluster: previous · play · next (left to right in every language)
  const playBtn = iconButton('play', t('play'), () => api.playTap()); playBtn.classList.add('kt-play');
  const nextEpBtn = ownButton('skipNext', t('nextGroup'), () => api.nextEpisode()); nextEpBtn.hidden = true;
  const prevQBtn = ownButton('skipPrev', t('queuePrev'), () => api.queuePrev()); prevQBtn.hidden = true;
  const centre = h('div', { class: 'kt-ctr', dir: 'ltr' },
    list.length ? ownButton('skipPrev', t('previous'), () => api.neighbour(-1)) : prevQBtn, playBtn,
    list.length ? ownButton('skipNext', t('next'), () => api.neighbour(1)) : nextEpBtn);
  // ---- above the seek row: the chapter here (a tap: the list), and the skip chip
  const chapText = h('span', { class: 'kt-chap-t', dir: 'auto' }); const chapN = h('b', { class: 'kt-chap-n', dir: 'ltr' });
  const chapPill = h('button', { type: 'button', class: 'kt-chap', hidden: true, 'aria-label': t('chapters'), onclick: () => api.sheet('chapters') }, icon('chapters'), chapN, chapText);
  let chapShown = -2;
  const paintChapter = () => { const ch = api.chapters(); const c = video.currentTime; const i = ch.length ? ch.findIndex((x) => c >= x.start && c < x.end) : -1; const k = ch.length ? i : -2; if (k === chapShown) return; chapShown = k;
    chapPill.hidden = ch.length < 1 || i < 0; if (i < 0) return; chapN.textContent = localDigits(`${i + 1}/${ch.length}`); chapText.textContent = ch[i].title || t('chapterN', { n: localDigits(i + 1) }); };
  // (Once the player is built: the chapters are its.)
  queueMicrotask(() => { video.addEventListener('timeupdate', paintChapter); video.addEventListener('seeked', paintChapter); });
  const skipBox = h('span', { class: 'kt-ph-skip' });
  const [timeNow, timeEnd] = timeLabels(api); const bar = seekBar();
  const customBox = h('span', { class: 'kt-custom' });
  const fixed = (b: HTMLElement, k: string) => { b.dataset.fixed = k; return b; };
  const lockBtn = fixed(iconButton('lock', t('lockScreen'), () => api.lock(true)), 'lock');
  // (The player has the whole screen already — the turn's button turns the screen, upright ↔ sideways, kept so.)
  const turnBtn = fixed(iconButton('screenRotate', t('rotateScreen'), () => api.rotateTurn()), 'turn'); turnBtn.dataset.act = 'rotate';
  const gridBtn = fixed(iconButton('grid', t('playerTools'), () => ctl.toolsSheet()), 'grid'); gridBtn.classList.add('kt-ph-grid');
  // (A capsule's buttons are one joined group, as a segmented control — kt-join: 48 px each, no gap between.)
  // (REX Player's bottom row, PlayerControls.kt: the left region's capsules from the start, the right region's at the end,
  // the row above the seek bar. Left to right in every language.)
  const caps: PhoneRow = { left: h('div', { class: 'kt-cap kt-ph-cap kt-join left' }, lockBtn, turnBtn), nav: h('div', { class: 'kt-cap kt-ph-cap kt-join nav' }),
    right: h('div', { class: 'kt-cap kt-ph-cap kt-join right' }, gridBtn), row: null as unknown as HTMLElement };
  caps.row = h('div', { class: 'kt-row buttons', dir: 'ltr' }, caps.left, caps.nav, customBox, caps.right);
  caps.row.addEventListener('scroll', () => edges(caps.row), { passive: true });
  const bottom = h('div', { class: 'kt-bottom kt-phc' },
    // (The whole phone chrome keeps one left-to-right order in every language, as players do; only words follow their own direction.)
    h('div', { class: 'kt-ph-chips', dir: 'ltr' }, chapPill, h('span', { class: 'grow' }), skipBox),
    caps.row,
    // (Playback runs left to right in every language, as on every player: elapsed at the left, the thumb moving right.)
    h('div', { class: 'kt-row', dir: 'ltr' }, timeNow, bar, timeEnd));
  return { top, bottom, title, clock, seek: bar, timeNow, timeEnd, playBtn, nextEpBtn, prevQBtn, centre,
    drawTools: () => { placeTools(ctl, api.root, caps, topToolBox, skipBox); chapShown = -3; queueMicrotask(paintChapter); },
    paintPlay: (on: boolean) => { const u = customIcon(on ? 'play-pause:playing' : 'play-pause:paused'); playBtn.replaceChildren(u ? iconImg(u) : icon(on ? 'pause' : 'play')); playBtn.setAttribute('aria-label', t(on ? 'pause' : 'play')); }, drawCustom: () => drawCustomIn(customBox, api), paintFull: () => undefined };
}
