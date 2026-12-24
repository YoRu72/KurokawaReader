// A stream come in full (or the next episode fetched ahead): not a download of the user's, so no card, no sound and no
// notice of the system — a small line at the top of the player (of the app, when none is open) for four seconds.
import { h, icon } from '../ui/dom';
import { t } from '../i18n';

export const PILL_MS = 4000;
let el: HTMLElement | null = null; let timer = 0;
export function loadedPill(next = false): void {
  window.clearTimeout(timer); el?.remove();
  const pill = h('div', { class: 'kt-loaded', role: 'status' }, icon('check'), h('span', { dir: 'auto' }, t(next ? 'nextLoaded' : 'streamLoaded'))); el = pill;
  // (Inside the player, which may be the whole screen: only what is in it shows then.)
  (document.querySelector('.kt-player:not(.kt-start)') ?? document.fullscreenElement ?? document.body).append(pill);
  timer = window.setTimeout(() => { pill.classList.add('leaving'); window.setTimeout(() => pill.remove(), 200); if (el === pill) el = null; }, PILL_MS);
}
