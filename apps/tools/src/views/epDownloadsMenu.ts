// A show's episode downloads, in one button and its menu (anime and TV & Movies): the season (what is still to fetch,
// counted; «Season downloaded» and off when nothing is), the unwatched ones only when that differs, a range chosen by
// hand, new episodes fetched as they air (a switch) and that rule's options. On a computer a menu under the button, on
// a phone a sheet. (Its button is one of the title's four actions: views/titleHead.ts; in the accent's tone while new episodes are fetched.)
import { openSheet } from '../ui/dom';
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
  /** A whole season's release picked by hand (a batch); no row when not given. */
  onRelease?: () => void;
  /** New episodes fetched as they air; no switch when not given. */
  auto?: { on: boolean; set: (on: boolean) => void; options: () => void };
}

export function openEpMenu(m: EpMenu, at: Event | undefined, opener?: HTMLElement): void {
  const sh = openSheet(t('epMenuTitle'), t('close'), { at, onClose: () => opener?.setAttribute('aria-expanded', 'false') }); sh.el.classList.add('ep-menu-dl');
  opener?.setAttribute('aria-expanded', 'true');
  const M = menuCards(sh); const get = M.card(), next = M.card(); const n = m.pending;
  get.row(n ? 'download' : 'check', n ? t('epMenuSeason') : t('sdlAllHave'), () => m.onSeason(), { cls: 'ep-menu-season', sub: n ? countEpisodes(n) : undefined, disabled: !n });
  if (m.onUnwatched && m.unwatched && m.unwatched < n) get.row('eye', t('epMenuUnwatched', { n: localDigits(m.unwatched) }), () => m.onUnwatched!(), { cls: 'ep-menu-unwatched' });
  if (m.onChoose) get.row('list', t('epMenuChoose'), () => m.onChoose!(), { cls: 'ep-menu-choose' });
  if (m.onRelease) get.row('magnet', t('epChoose'), () => m.onRelease!(), { cls: 'ep-menu-release', sub: t('epChooseHint') });
  if (m.auto) {
    const a = m.auto;
    next.toggle('bell', t('epMenuAuto'), () => a.on, (v) => { sh.close(); a.set(v); }, { cls: 'ep-menu-auto', sub: a.on ? t('epMenuAutoOn') : t('epMenuAutoOff') });
    if (a.on) next.row('settings', t('epMenuOptions'), () => a.options(), { cls: 'ep-menu-options' });
  }
}
