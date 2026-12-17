import { customIcon, iconImg } from '../iconStore';
// A phone's bars around the picture, laid out as another player's regions of capsules (layout.ts):
//   top — back and the title (with n/N in a playlist) in one capsule; then the top left region, the clock, the top
//   right region (REX's default: the top tools, subtitles, audio, the batch's files and More; a second line upright);
//   centre — the centre region: previous, play, next (a double tap at either side seeks, as in REX Player: no step
//   buttons); «Play controls» may put them at the start of the bottom row or hide them;
//   bottom — the chapter pill and the skip chip, then the bottom left and bottom right regions (upright: one bottom
//   row; scrolled sideways where the phone is narrower), the seek row the lowest.
// The layout is the reader's own (Edit layout, layoutEditor.ts) or the one made from the bar's prefs. Every row keeps
// one left-to-right order in every language, as players do; only words follow their own direction.
import { h, icon, iconButton, onLongPress } from '../../ui/dom';
import { t, localDigits } from '../../i18n';
import { getPrefs } from '../prefs';
import { customLabel, tapOrDouble, type Controls } from '../controls';
import { derivedLayout, normalize, withLate, cleanStyle, styleVars, buttonsOf, type PhoneLayout, type CtlStyle, type Region, type LNode } from '../layout';
import { fmtTime } from '../source';
import type { Chrome, PlayerApi } from '../core';

/** The seek bar and its marks (A, B, the A/B range); the bar's segments and bookmarks are drawn into it. */
export const seekBar = (): HTMLElement => h('div', { class: 'kt-seek', role: 'slider', tabindex: '0', 'aria-label': t('seekBar') }, h('div', { class: 'kt-buf' }), h('div', { class: 'kt-played' }), h('div', { class: 'kt-knob' }), h('i', { class: 'kt-abrange', hidden: true }), h('i', { class: 'kt-mark a', hidden: true, 'data-l': 'A' }), h('i', { class: 'kt-mark b', hidden: true, 'data-l': 'B' }));
export const timeLabels = (api: PlayerApi): [HTMLElement, HTMLElement] => [h('span', { class: 'kt-time' }, '0:00'), h('button', { type: 'button', class: 'kt-time end', title: t('showRemaining'), onclick: () => api.toggleTimeEnd() }, '–:––')];
/** Your own buttons (another player's custom buttons), before the built-in ones: the shown ones, a hold their second action. */
export const drawCustomIn = (box: HTMLElement, api: PlayerApi): void => {
  box.replaceChildren(...getPrefs().customButtons.filter((b) => !b.off).map((b) => { const el = h('button', { type: 'button', class: 'kt-chip', dir: 'auto', onclick: () => api.runCustom(b) }, customLabel(b)); if (b.hold) onLongPress(el, () => api.runCustom(b, true)); return el; }));
};
/** The centre's own pictures (another player's skip previous / next), not in the app's icon set. */
const OWN: Record<string, string> = { skipPrev: '<path d="M6 5v14"/><path d="M19 5 9 12l10 7z"/>', skipNext: '<path d="M18 5v14"/><path d="M5 5l10 7-10 7z"/>' };
const ownButton = (name: string, label: string, run?: () => void): HTMLButtonElement => { const b = iconButton(name, label, run); b.querySelector('svg')!.innerHTML = OWN[name]; const u = customIcon(name === 'skipPrev' ? 'prev' : 'next'); if (u) b.replaceChildren(iconImg(u)); return b; };
const upright = (): boolean => window.innerHeight > window.innerWidth;

/** The chrome's own buttons (not tools of the registry): their icon and name, for the editor's lists. */
export const PARTS: Record<string, [string, () => string]> = {
  lock: ['lock', () => t('lockScreen')], turn: ['screenRotate', () => t('rotateScreen')], grid: ['grid', () => t('playerTools')], more: ['more', () => t('more')],
  subs: ['subtitles', () => t('navSubs')], audio: ['music', () => t('audioSection')], batch: ['list', () => t('batchFiles')], queue: ['list', () => t('queueTitle')], custom: ['plus', () => t('customButtons')],
  prev: ['skipPrev', () => t('previous')], play: ['play', () => t('play')], next: ['skipNext', () => t('next')],
};
/** Every button a layout may hold, with its icon and name: the chrome's own, then the registry's tools. */
export function layoutItems(ctl: Controls): { id: string; icon: string; text?: string; label: string }[] {
  return [...Object.entries(PARTS).map(([id, [ic, l]]) => ({ id, icon: ic, label: l() })), ...ctl.all.filter((x) => !(x.id in PARTS)).map((x) => ({ id: x.id, icon: x.icon, text: x.text, label: x.label }))];
}
/** A small picture of a button for the editor's lists (the centre's own drawn as on the player). */
export const itemIcon = (it: { icon: string; text?: string }): Element => { if (it.text) return h('b', { class: 'kt-tool-text' }, it.text); const s = icon(it.icon); if (OWN[it.icon]) s.innerHTML = OWN[it.icon]; return s; };

/** A fade at the row's end that has more (the row scrolls sideways). */
const edges = (row: HTMLElement): void => { const x = row.scrollLeft, m = row.scrollWidth - row.clientWidth; row.classList.toggle('more-l', x > 1); row.classList.toggle('more-r', x < m - 1); };

/** The live editor's hold on the chrome: a draft drawn instead of the saved layout, its style, and every node drawn
 *  (the ones with nothing to show today too, faded) so each can be chosen. */
export interface PhoneEdit { draft: PhoneLayout | null; style: CtlStyle | null }
export type PhoneChrome = Chrome & { edit: PhoneEdit; layoutNow(): PhoneLayout };

export function phoneChrome(api: PlayerApi, ctl: Controls): PhoneChrome {
  const { src, video } = api; const P = getPrefs();
  const list = src.playlist ?? []; const at = list.findIndex((x) => x.url === src.url);
  // (C8: the title — a tap, the playlist where there is one; a hold, Media info.)
  const title = h('span', { class: 'kt-title grow', dir: 'auto', onclick: () => { if (list.length > 1) api.sheet('playlist'); else if (api.batchCount() > 1) api.sheet('batch'); } }, src.name);
  onLongPress(title, () => api.sheet('info'));
  const head = h('div', { class: 'kt-cap kt-ph-head' }, iconButton('back', t('back'), () => api.close()), h('i', { class: 'kt-cap-div', 'aria-hidden': 'true' }), title,
    list.length > 1 && at >= 0 ? h('small', { class: 'kt-ph-pos', dir: 'ltr' }, localDigits(`${at + 1}/${list.length}`)) : null);
  const clock = h('span', { class: 'kt-clock', hidden: !P.showClock });
  const rg = (k: string) => h('span', { class: `kt-rg ${k}` });
  const rgTL = rg('tl'), rgTR = rg('tr'), rgBL = rg('bl'), rgBR = rg('br');
  const top = h('div', { class: 'kt-top kt-phc', dir: 'ltr' }, head, rgTL, clock, rgTR);
  // ---- the transport: previous · play · next (left to right in every language)
  const playBtn = iconButton('play', t('play'), () => api.playTap()); playBtn.classList.add('kt-play');
  const nextEpBtn = ownButton('skipNext', t('nextGroup'), () => api.nextEpisode()); nextEpBtn.hidden = true;
  const prevQBtn = ownButton('skipPrev', t('queuePrev'), () => api.queuePrev()); prevQBtn.hidden = true;
  const prevBtn = ownButton('skipPrev', t('previous'), () => api.neighbour(-1)); const nextBtn = ownButton('skipNext', t('next'), () => api.neighbour(1));
  const centre = h('div', { class: 'kt-ctr', dir: 'ltr' });
  // ---- above the seek row: the chapter here (C9: «m:ss • title»; a tap the list, a double tap the next chapter when
  // switched on, a hold a bookmark here), and the skip chip
  const chapText = h('span', { class: 'kt-chap-t', dir: 'auto' }); const chapN = h('b', { class: 'kt-chap-n', dir: 'ltr' });
  const chapPill = h('button', { type: 'button', class: 'kt-chap', hidden: true, 'aria-label': t('chapters'), onclick: tapOrDouble(() => api.sheet('chapters'), () => api.nextChapter(), () => !!getPrefs().chapterDoubleTap) }, icon('chapters'), chapN, chapText);
  onLongPress(chapPill, () => api.addBookmark());
  let chapShown = -2;
  const paintChapter = () => { const ch = api.chapters(); const c = video.currentTime; const i = ch.length ? ch.findIndex((x) => c >= x.start && c < x.end) : -1; const k = ch.length ? i : -2; if (k === chapShown) return; chapShown = k;
    chapPill.hidden = ch.length < 1 || i < 0; if (i < 0) return; chapN.textContent = `${fmtTime(ch[i].start)} •`; chapText.textContent = ch[i].title || t('chapterN', { n: localDigits(i + 1) }); };
  // (Once the player is built: the chapters are its.)
  queueMicrotask(() => { video.addEventListener('timeupdate', paintChapter); video.addEventListener('seeked', paintChapter); });
  const skipBox = h('span', { class: 'kt-ph-skip' });
  const [timeNow, timeEnd] = timeLabels(api); const bar = seekBar();
  const customBox = h('span', { class: 'kt-custom' });
  // ---- the chrome's own buttons, each one element for the player's life
  const lockBtn = iconButton('lock', t('lockScreen'), () => api.lock(true));
  // (The player has the whole screen already — the turn's button turns the screen, upright ↔ sideways, kept so.)
  const turnBtn = iconButton('screenRotate', t('rotateScreen'), () => api.rotateTurn()); turnBtn.dataset.act = 'rotate';
  const gridBtn = iconButton('grid', t('playerTools'), () => ctl.toolsSheet()); gridBtn.classList.add('kt-ph-grid');
  // (C7: held — the subtitles' delay, the sound's delay, the picture's filters.)
  const subsBtn = iconButton('subtitles', t('navSubs'), (e) => api.sheet('subs', e)); subsBtn.dataset.act = 'subs'; onLongPress(subsBtn, () => api.sheet('subDelay'));
  const audioBtn = iconButton('music', t('audioSection'), () => api.sheet('audio')); onLongPress(audioBtn, () => api.sheet('audioDelay'));
  const moreBtn = iconButton('more', t('more'), () => api.sheet('more')); onLongPress(moreBtn, () => api.sheet('filters'));
  const batchBtn = iconButton('list', t('batchFiles'), () => api.sheet('batch'));
  const queueBtn = iconButton('list', t('queueTitle'), () => api.sheet('queue'));
  const caps = { row: h('div', { class: 'kt-row buttons', dir: 'ltr' }, rgBL, rgBR), size: '' };
  caps.row.addEventListener('scroll', () => edges(caps.row), { passive: true });
  const bottom = h('div', { class: 'kt-bottom kt-phc' },
    h('div', { class: 'kt-ph-chips', dir: 'ltr' }, chapPill, h('span', { class: 'grow' }), skipBox),
    caps.row,
    // (Playback runs left to right in every language, as on every player: elapsed at the left, the thumb moving right.)
    h('div', { class: 'kt-row', dir: 'ltr' }, timeNow, bar, timeEnd));
  const edit: PhoneEdit = { draft: null, style: null }; let ready = false;
  // (A layout saved before a late button — the play queue's — gets it, where it would have been.)
  const layoutNow = (): PhoneLayout => { const P = getPrefs(); return edit.draft ?? (P.phoneLayout ? withLate(normalize(P.phoneLayout), P.phoneLayoutKnows) : derivedLayout(P)); };

  /** A button's element, or null where it has nothing to do now (no playlist, one file, a tool not here). */
  const partOf = (id: string): HTMLElement | null => {
    const pn = getPrefs().showPrevNext !== false;
    switch (id) {
      case 'lock': return lockBtn; case 'turn': return turnBtn; case 'grid': return gridBtn; case 'more': return moreBtn; case 'subs': return subsBtn; case 'audio': return audioBtn;
      case 'batch': return api.batchCount() > 1 ? batchBtn : null; case 'queue': return api.queued() ? queueBtn : null; case 'custom': return getPrefs().customButtons.some((b) => !b.off) ? customBox : null;
      case 'prev': return !pn ? null : list.length ? prevBtn : prevQBtn; case 'next': return !pn ? null : list.length ? nextBtn : nextEpBtn; case 'play': return playBtn;
    }
    const x = ctl.byId(id); return x ? ctl.button(x, false, id === 'aspect') : null;
  };
  /** Drawn while editing for a button with nothing to show now: its icon, faded, so it can still be chosen. */
  const ghosts = new Map<string, HTMLElement>();
  const ghostOf = (id: string): HTMLElement => { let g = ghosts.get(id); if (!g) { const it = layoutItems(ctl).find((x) => x.id === id); g = h('button', { type: 'button', class: 'icon-btn kt-ghost', 'aria-label': it?.label ?? id, tabindex: '-1' }, it ? itemIcon(it) : icon('more')); ghosts.set(id, g); } return g; };
  const mark = (el: HTMLElement, id: string) => { el.dataset.lbtn = id; return el; };
  /** A region's nodes drawn: a capsule as one joined group (kt-join: 48 px each, no gap between), a lone button in a
   *  surface of its own; the skip chip of the bottom rows lifted above them (`lift`). */
  const nodesEls = (nodes: LNode[], r: Region, lift?: (el: HTMLElement) => void): HTMLElement[] => {
    const editing = !!edit.draft; const out: HTMLElement[] = [];
    for (const n of nodes) {
      const els = (n.g ?? (n.b ? [n.b] : [])).map((id) => { const el = partOf(id) ?? (editing ? ghostOf(id) : null); if (el) { mark(el, id); el.dataset.lnode = n.id; } return [id, el] as const; });
      const shown = els.filter((x): x is readonly [string, HTMLElement] => !!x[1] && !(lift && x[0] === 'skip' && (lift(x[1]), true)));
      if (n.g) {
        if (!shown.length && !editing) continue;
        out.push(h('div', { class: 'kt-cap kt-ph-cap kt-join kt-lnode' + (shown.length ? '' : ' kt-empty'), 'data-lnode': n.id, 'data-region': r }, ...(shown.length ? shown.map((x) => x[1]) : [icon('plus')])));
      } else if (shown.length) {
        const [id, el] = shown[0];
        // (Your own buttons are chips of their own; the centre's are round, as before.)
        out.push(id === 'custom' ? Object.assign(el, { className: 'kt-custom kt-lnode' }) : h('span', { class: 'kt-solo kt-lnode', 'data-lnode': n.id, 'data-region': r }, el));
        if (id === 'custom') { el.dataset.region = r; }
      }
    }
    return out;
  };
  /** The layout placed again: each region in its box, the style on the player. */
  function place(): void {
    const portrait = upright(); const L = layoutNow(); const pc = getPrefs().playControls ?? 'center';
    for (const [k, v] of Object.entries(styleVars(cleanStyle(edit.style ?? getPrefs().ctlStyle)))) api.root.style.setProperty(k, v);
    drawCustomIn(customBox, api);
    // (Every element out of its old place first: a button moved between regions is not left behind.)
    for (const box of [rgTL, rgTR, rgBL, rgBR, centre]) box.replaceChildren();
    skipBox.replaceChildren(); const lift = (el: HTMLElement) => { skipBox.append(el); };
    const R = (land: Region, port: Region): [LNode[], Region] => (portrait ? [L[port] ?? [], port] : [L[land] ?? [], land]);
    const [tl, rTL] = R('tl', 'ptl'), [tr, rTR] = R('tr', 'ptr'), [ce, rCE] = R('center', 'pcenter');
    rgTL.append(...nodesEls(tl, rTL)); rgTR.append(...nodesEls(tr, rTR));
    const ctr = pc === 'hidden' && !edit.draft ? [] : nodesEls(ce, rCE);
    if (pc === 'bottom' && !edit.draft) rgBL.append(...ctr); else centre.append(...ctr);
    if (portrait) rgBL.append(...nodesEls(L.pb ?? [], 'pb', edit.draft ? undefined : lift));
    else { rgBL.append(...nodesEls(L.bl ?? [], 'bl', edit.draft ? undefined : lift)); rgBR.append(...nodesEls(L.br ?? [], 'br', edit.draft ? undefined : lift)); }
    rgBL.classList.toggle('pb', portrait);
    // (The first capsule of the bottom row is «left», as REX's: tests and styles find the lock there.)
    for (const c of caps.row.querySelectorAll('.kt-ph-cap')) c.classList.remove('left', 'right');
    caps.row.querySelector('.kt-ph-cap')?.classList.add('left');
    [...caps.row.querySelectorAll('.kt-ph-cap')].pop()?.classList.add('right');
    centre.hidden = !centre.childElementCount;
    if (!api.root.isConnected) return;
    const k = `${window.innerWidth}x${window.innerHeight}`; if (caps.size !== k) { caps.size = k; caps.row.scrollLeft = 0; }
    edges(caps.row);
  }
  return { top, bottom, title, clock, seek: bar, timeNow, timeEnd, playBtn, nextEpBtn, prevQBtn, centre, edit, layoutNow,
    drawTools: () => { ready = true; place(); chapShown = -3; queueMicrotask(paintChapter); },
    paintPlay: (on: boolean) => { const u = customIcon(on ? 'play-pause:playing' : 'play-pause:paused'); playBtn.replaceChildren(u ? iconImg(u) : icon(on ? 'pause' : 'play')); playBtn.setAttribute('aria-label', t(on ? 'pause' : 'play')); },
    // (Your own buttons drawn again; the whole layout only once the player is built — the subtitles ask early — and when
    // the box came or went: a hidden-or-shown change.)
    drawCustom: () => { const had = customBox.isConnected; drawCustomIn(customBox, api); if (ready && had !== getPrefs().customButtons.some((b) => !b.off)) place(); }, paintFull: () => undefined };
}
/** The buttons of a layout's orientation that open More (the editor's note when none is left). */
export const hasMore = (L: PhoneLayout, portrait: boolean): boolean => (portrait ? ['ptl', 'ptr', 'pcenter', 'pb'] as Region[] : ['tl', 'tr', 'center', 'bl', 'br'] as Region[]).some((r) => buttonsOf(L[r]).includes('more'));
