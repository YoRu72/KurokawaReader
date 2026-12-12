// A show's episode downloads, in one button and its menu (anime and TV & Movies): the season (what is still to fetch,
// counted; «Season downloaded» and off when nothing is), the unwatched ones only when that differs, a range chosen by
// hand, new episodes fetched as they air (a switch) and that rule's options. On a computer a menu under the button, on
// a phone a sheet. The button takes the accent's tone while new episodes are fetched.
// (Its styles come with it, as text put in the page once: CSS imported from a lazy module would land in app.css.)
import css from '../styles/epmenu.css' with { type: 'text' };
import { h, icon, openSheet } from '../ui/dom';
import { t, countEpisodes, localDigits } from '../i18n';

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
  if (!document.getElementById('epmenu-css')) document.head.append(h('style', { id: 'epmenu-css' }, css as string));
  const sh = openSheet(t('epMenuTitle'), t('close'), { at, onClose: () => opener?.setAttribute('aria-expanded', 'false') }); sh.el.classList.add('ep-menu-dl'); sh.body.setAttribute('role', 'menu');
  opener?.setAttribute('aria-expanded', 'true');
  const row = (ic: string, label: string, sub: string, fn: (() => void) | null, cls: string) => h('button', { type: 'button', role: 'menuitem', class: `dest-row ${cls}`, disabled: !fn, onclick: () => { sh.close(); fn?.(); } },
    icon(ic), h('span', { class: 'grow' }, h('span', { class: 'ep-menu-l' }, label), sub ? h('small', { class: 'src' }, sub) : null));
  const n = m.pending;
  sh.body.append(row(n ? 'download' : 'check', n ? t('epMenuSeason') : t('sdlAllHave'), n ? countEpisodes(n) : '', n ? m.onSeason : null, 'ep-menu-season'));
  if (m.onUnwatched && m.unwatched && m.unwatched < n) sh.body.append(row('eye', t('epMenuUnwatched', { n: localDigits(m.unwatched) }), '', m.onUnwatched, 'ep-menu-unwatched'));
  if (m.onChoose) sh.body.append(row('list', t('epMenuChoose'), '', m.onChoose, 'ep-menu-choose'));
  if (m.auto) {
    const a = m.auto;
    const sw = h('input', { type: 'checkbox', role: 'switch', checked: a.on, 'aria-label': t('epMenuAuto'), onchange: () => { sh.close(); a.set(sw.checked); } }) as HTMLInputElement;
    sh.body.append(h('hr', { class: 'ep-menu-sep' }),
      h('label', { class: 'dest-row switch-row ep-menu-auto' }, icon('bell'), h('span', { class: 'grow' }, h('span', { class: 'ep-menu-l' }, t('epMenuAuto')), h('small', { class: 'src' }, a.on ? t('epMenuAutoOn') : t('epMenuAutoOff'))), sw));
    if (a.on) sh.body.append(row('settings', t('epMenuOptions'), '', a.options, 'ep-menu-options'));
  }
}
