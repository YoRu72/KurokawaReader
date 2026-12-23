// A show's episode downloads, in one button and its menu (anime and TV & Movies): the season (what is still to fetch,
// counted; «Season downloaded» and off when nothing is), the unwatched ones only when that differs, a range chosen by
// hand, new episodes fetched as they air (a switch) and that rule's options. On a computer a menu under the button, on
// a phone a sheet. The button takes the accent's tone while new episodes are fetched.
import { h, icon, openSheet } from '../ui/dom';
import { t, countEpisodes, localDigits } from '../i18n';
import { menuCards } from './menuCards';

export interface EpMenu {
  /** The episodes «Download this season» would fetch. */
  pending: number;
  onSeason: () => void;
  /** Of those, the ones not yet watched: a row of their own when fewer, and some. */
  unwatched?: number;
  onUnwatched?: () => void;
  /** «Choose episodes…» (a range by hand); no row when not given. */
  onChoose?: () => void;
  /** New episodes fetched as they air; no switch when not given. */
  auto?: { on: boolean; set: (on: boolean) => void; options: () => void };
}

/** The button; `get` read at each tap, so the counts are the moment's. */
export function epMenuButton(get: () => EpMenu, autoOn: boolean): HTMLButtonElement {
  const b = h('button', { type: 'button', class: 'btn tonal small ep-dl-menu' + (autoOn ? ' on' : ''), 'aria-haspopup': 'true', 'aria-expanded': 'false', title: autoOn ? t('epMenuAutoOn') : t('epMenuTitle'),
    onclick: (ev: Event) => openEpMenu(get(), ev, b) }, icon('download'), t('epDlStart')) as HTMLButtonElement;
  return b;
}

export function openEpMenu(m: EpMenu, at: Event | undefined, opener?: HTMLElement): void {
  const sh = openSheet(t('epMenuTitle'), t('close'), { at, onClose: () => opener?.setAttribute('aria-expanded', 'false') }); sh.el.classList.add('ep-menu-dl');
  opener?.setAttribute('aria-expanded', 'true');
  const M = menuCards(sh); const get = M.card(), next = M.card(); const n = m.pending;
  get.row(n ? 'download' : 'check', n ? t('epMenuSeason') : t('sdlAllHave'), () => m.onSeason(), { cls: 'ep-menu-season', sub: n ? countEpisodes(n) : undefined, disabled: !n });
  if (m.onUnwatched && m.unwatched && m.unwatched < n) get.row('eye', t('epMenuUnwatched', { n: localDigits(m.unwatched) }), () => m.onUnwatched!(), { cls: 'ep-menu-unwatched' });
  if (m.onChoose) get.row('list', t('epMenuChoose'), () => m.onChoose!(), { cls: 'ep-menu-choose' });
  if (m.auto) {
    const a = m.auto;
    next.toggle('bell', t('epMenuAuto'), () => a.on, (v) => { sh.close(); a.set(v); }, { cls: 'ep-menu-auto', sub: a.on ? t('epMenuAutoOn') : t('epMenuAutoOff') });
    if (a.on) next.row('settings', t('epMenuOptions'), () => a.options(), { cls: 'ep-menu-options' });
  }
}
