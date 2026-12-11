// A phone's bars around the picture, laid out as another player's capsules:
//   top — back and the title (with n/N in a playlist) in one capsule, the clock; the top tools, subtitles, audio, the
//   batch's files and More in another (a second line when the phone is upright);
//   centre — previous, the back step, play, the forward step, next (the steps' numbers from the seek-step choice, held:
//   that choice);
//   bottom — the chapter pill and the skip chip above the seek row; lock, the bar's tools (the speed, Frames and A/B,
//   the clip…), your own buttons, the tools grid and the screen's turn under it.
// Mirrored in Arabic but for the seek row and the centre cluster (playback runs left to right).
import { h, icon, iconButton, onLongPress } from '../../ui/dom';
import { t, localDigits } from '../../i18n';
import { getPrefs, updatePrefs, SEEK_STEP_OPTIONS } from '../prefs';
import { customLabel, barIds, type Control, type Controls } from '../controls';
import { openMenu } from '../menu/host';
import type { Chrome, PlayerApi } from '../core';

/** The seek bar and its marks (A, B, the A/B range); the bar's segments and bookmarks are drawn into it. */
export const seekBar = (): HTMLElement => h('div', { class: 'kt-seek', role: 'slider', tabindex: '0', 'aria-label': t('seekBar') }, h('div', { class: 'kt-buf' }), h('div', { class: 'kt-played' }), h('div', { class: 'kt-knob' }), h('i', { class: 'kt-abrange', hidden: true }), h('i', { class: 'kt-mark a', hidden: true, 'data-l': 'A' }), h('i', { class: 'kt-mark b', hidden: true, 'data-l': 'B' }));
export const timeLabels = (api: PlayerApi): [HTMLElement, HTMLElement] => [h('span', { class: 'kt-time' }, '0:00'), h('button', { type: 'button', class: 'kt-time end', title: t('showRemaining'), onclick: () => api.toggleTimeEnd() }, '–:––')];
/** Your own buttons (another player's custom buttons), before the built-in ones. */
export const drawCustomIn = (box: HTMLElement, api: PlayerApi): void => { box.replaceChildren(...getPrefs().customButtons.map((b) => h('button', { type: 'button', class: 'kt-chip', onclick: () => api.runCustom(b) }, customLabel(b)))); };
/** The centre's own pictures (another player's skip previous / next), not in the app's icon set. */
const OWN: Record<string, string> = { skipPrev: '<path d="M6 5v14"/><path d="M19 5 9 12l10 7z"/>', skipNext: '<path d="M18 5v14"/><path d="M5 5l10 7-10 7z"/>' };
const ownButton = (name: string, label: string, run: () => void): HTMLButtonElement => { const b = iconButton(name, label, run); b.querySelector('svg')!.innerHTML = OWN[name]; return b; };
const upright = (): boolean => window.innerHeight > window.innerWidth;
type StepKey = 'seekStepBack' | 'seekStepFwd';
const stepOf = (k: StepKey): number => { const v = getPrefs()[k]; return (SEEK_STEP_OPTIONS as readonly number[]).includes(v) ? v : 10; };

/** A seek step button: the numbered arrow (the computer's pictures), the step seeked; held, the step chosen. */
function stepButton(api: PlayerApi, dir: 'back' | 'forward'): HTMLElement {
  const k: StepKey = dir === 'back' ? 'seekStepBack' : 'seekStepFwd'; const sign = dir === 'back' ? -1 : 1;
  const img = h('img', { class: 'kt-step-img', width: '30', height: '30', alt: '', draggable: 'false' }) as HTMLImageElement;
  const b = h('button', { type: 'button', class: 'icon-btn kt-step', 'data-dir': dir, onclick: () => api.seekBy(sign * stepOf(k)) }, img);
  const paint = () => { const n = stepOf(k); img.src = `player-icons/seek-${dir}-${n}.png`; b.setAttribute('aria-label', t(dir === 'back' ? 'pcxBackN' : 'pcxFwdN', { n: localDigits(n) })); b.title = b.getAttribute('aria-label')!; };
  // (Both of a step's buttons — the centre's and the bottom row's — show the step just chosen.)
  queueMicrotask(() => api.root.addEventListener('kt-steps', paint));
  onLongPress(b, () => {
    const m = openMenu(t('pcxSeekStep'), { id: 'seek-step' });
    const row = h('div', { class: 'chips kt-step-chips', dir: 'ltr' }, ...SEEK_STEP_OPTIONS.map((n) => h('button', { type: 'button', class: 'chip' + (n === stepOf(k) ? ' on' : ''), 'aria-pressed': String(n === stepOf(k)), onclick: () => { updatePrefs({ [k]: n }); api.root.dispatchEvent(new Event('kt-steps')); m.close(); } }, `${sign < 0 ? '−' : '+'}${localDigits(n)} s`)));
    m.body.append(row);
  });
  paint(); return b;
}

/** The bar's tools placed again: on the button row, the tools that do not fit in its line are left to the tools grid,
 *  never half shown — no sideways scroller. The skip chip sits above the seek bar, not on the row. */
function placeTools(ctl: Controls, root: HTMLElement, toolBox: HTMLElement, topToolBox: HTMLElement, skipBox: HTMLElement, row: HTMLElement): void {
  const P2 = getPrefs(); const placed = (ids: string[]) => ids.map((id) => ctl.byId(id)).filter((x): x is Control => !!x).map((x) => ctl.button(x));
  const ids = barIds(P2, upright());
  skipBox.replaceChildren(...placed(ids.filter((id) => id === 'skip')));
  toolBox.replaceChildren(...placed(ids.filter((id) => id !== 'skip')));
  // (Upright, the chapters are the pill above the seek bar: not again in the top capsule.)
  topToolBox.replaceChildren(...placed((P2.topTools ?? []).filter((id) => !(upright() && id === 'chapters'))));
  if (root.isConnected) for (let n = 0; n < 24 && toolBox.lastElementChild; n++) {
    const rr = row.getBoundingClientRect(); const kids = [...row.querySelectorAll('button')].map((c) => c.getBoundingClientRect()).filter((r) => r.width > 0);
    const out = kids.some((r) => r.right > rr.right + 0.5 || r.left < rr.left - 0.5);
    const ys = kids.map((r) => r.top + r.height / 2); if (!out && Math.max(...ys) - Math.min(...ys) <= 8) break;
    toolBox.lastElementChild.remove();
  }
}

export function phoneChrome(api: PlayerApi, ctl: Controls): Chrome {
  const { src, video } = api; const P = getPrefs();
  const list = src.playlist ?? []; const at = list.findIndex((x) => x.url === src.url);
  const title = h('span', { class: 'kt-title grow', dir: 'auto' }, src.name);
  const head = h('div', { class: 'kt-cap kt-ph-head' }, iconButton('back', t('back'), () => api.close()), h('i', { class: 'kt-cap-div', 'aria-hidden': 'true' }), title,
    list.length > 1 && at >= 0 ? h('small', { class: 'kt-ph-pos', dir: 'ltr' }, localDigits(`${at + 1}/${list.length}`)) : null);
  const clock = h('span', { class: 'kt-clock', hidden: !P.showClock });
  const topToolBox = h('span', { class: 'kt-tools kt-top-tools' });
  const tools = h('div', { class: 'kt-cap kt-ph-tools' }, topToolBox, iconButton('subtitles', t('navSubs'), (e) => api.sheet('subs', e)), iconButton('music', t('audioSection'), () => api.sheet('audio')), api.batchCount() > 1 ? iconButton('list', t('batchFiles'), () => api.sheet('batch')) : null, iconButton('more', t('more'), () => api.sheet('more')));
  const top = h('div', { class: 'kt-top kt-phc' }, head, clock, tools);
  // ---- the centre cluster: previous · the back step · play · the forward step · next (left to right in every language)
  const playBtn = iconButton('play', t('play'), () => api.playTap()); playBtn.classList.add('kt-play');
  const nextEpBtn = ownButton('skipNext', t('nextGroup'), () => api.nextEpisode()); nextEpBtn.hidden = true;
  const centre = h('div', { class: 'kt-ctr', dir: 'ltr' },
    list.length ? ownButton('skipPrev', t('previous'), () => api.neighbour(-1)) : null, stepButton(api, 'back'), playBtn, stepButton(api, 'forward'),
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
  const customBox = h('span', { class: 'kt-custom' }); const toolBox = h('span', { class: 'kt-tools' });
  const lockBtn = iconButton('lock', t('lockScreen'), () => api.lock(true)); const gridBtn = iconButton('grid', t('playerTools'), () => ctl.toolsSheet());
  // (The player has the whole screen already — its last button turns the screen, upright ↔ sideways, kept so.)
  const fsBtn = iconButton('screenRotate', t('rotateScreen'), () => api.rotateTurn()); fsBtn.dataset.act = 'rotate';
  gridBtn.classList.add('kt-ph-grid');
  // (Beside the lock: play / pause, and the two steps with it when all three fit — on its side, or a wide phone;
  // none where the row is full. The bar's tools, the grid and the screen turn sit together at the end.)
  const miniPlay = iconButton('play', t('play'), () => api.playTap()); miniPlay.classList.add('kt-mini-play');
  const mini = h('span', { class: 'kt-ph-mini', dir: 'ltr' }, stepButton(api, 'back'), miniPlay, stepButton(api, 'forward'));
  const hideMini = () => { for (const k of [...mini.children] as HTMLElement[]) k.hidden = true; }; hideMini();
  const fitMini = () => {
    const kids = [...mini.children] as HTMLElement[];
    if (!api.root.isConnected) return;
    const cs = getComputedStyle(buttons); const gap = parseFloat(cs.columnGap) || 8;
    const items = [lockBtn, ...([...toolBox.children] as HTMLElement[]), customBox, gridBtn, fsBtn].map((e) => e.getBoundingClientRect().width).filter((w) => w > 0);
    const free = buttons.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - items.reduce((a, w) => a + w, 0) - gap * items.length;
    const n = free >= 48 * 3 + gap * 3 + 2 ? 3 : free >= 48 + gap + 2 ? 1 : 0;
    const show = (k: number) => { miniPlay.hidden = k < 1; kids[0].hidden = kids[2].hidden = k < 3; };
    // (Measured, not trusted: a step down while anything of the row is partly outside it.)
    const out = () => { const rr = buttons.getBoundingClientRect(); return [...buttons.querySelectorAll('button')].map((c) => c.getBoundingClientRect()).some((r) => r.width > 0 && (r.right > rr.right + 0.5 || r.left < rr.left - 0.5)); };
    show(n); if (n === 3 && out()) show(1); if (n && out()) show(0);
  };
  const buttons = h('div', { class: 'kt-row buttons', dir: 'ltr' }, lockBtn, mini, toolBox, customBox, gridBtn, fsBtn);
  const bottom = h('div', { class: 'kt-bottom kt-phc' },
    h('div', { class: 'kt-ph-chips' }, chapPill, h('span', { class: 'grow' }), skipBox),
    // (Playback runs left to right in every language, as on every player: elapsed at the left, the thumb moving right.)
    h('div', { class: 'kt-row', dir: 'ltr' }, timeNow, bar, timeEnd),
    buttons);
  return { top, bottom, title, clock, seek: bar, timeNow, timeEnd, playBtn, nextEpBtn, centre,
    drawTools: () => { hideMini(); placeTools(ctl, api.root, toolBox, topToolBox, skipBox, buttons); fitMini(); chapShown = -3; queueMicrotask(paintChapter); },
    paintPlay: (on: boolean) => { for (const b of [playBtn, miniPlay]) { b.replaceChildren(icon(on ? 'pause' : 'play')); b.setAttribute('aria-label', t(on ? 'pause' : 'play')); } }, drawCustom: () => drawCustomIn(customBox, api), paintFull: () => undefined };
}
