// A phone's «≡» menu: who is using the app, every place as a tile (the bar's own too, the open one marked, what is
// waiting counted on Downloads), then Settings and the bar's own arrangement — where places are put on the bar. A new
// place (ui/navPlaces.ts) is a tile here by itself.
import { h, icon, openSheet } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { activeProfile, profiles } from '../library/profiles';
import { avatar, chooser } from './profilesUi';
import { navigate } from '../router';
import { freshCount } from './noticesBadge';

type Place = [id: string, icon: string, key: string, go: () => void];

/** `counts`: a place's badge by its id («4» downloads not over yet). */
export function navMenuSheet(places: Place[], here: string, counts: Record<string, string> = {}): void {
  const sh = openSheet(t('navMenu'), t('close')); sh.el.classList.add('nav-menu-sheet');
  const go = (fn: () => void) => () => { sh.close(); fn(); };
  const p = activeProfile(); const name = p.name || t('profileN', { n: localDigits(profiles().indexOf(p) + 1 || 1) });
  const next = () => h('span', { class: 'lk-go' }, icon('chevronRight'));
  const me = h('button', { type: 'button', class: 'lk-row nav-me', onclick: go(() => void chooser()) }, avatar(p, 'nav-me-av'), h('span', { class: 'grow' }, h('b', { dir: 'auto' }, name), h('small', null, t('profileSwitch'))), next());
  const attrs = (id: string) => ({ type: 'button' as const, 'data-dest': id, 'aria-current': id === here ? 'page' : undefined });
  const tile = ([id, ic, key, open]: Place) => h('button', { ...attrs(id), class: 'tile nav-menu-go' + (id === here ? ' on' : ''), onclick: go(open) },
    h('span', { class: 'tile-ic' }, icon(ic), counts[id] ? h('span', { class: 'dl-n' }, counts[id]) : null), h('span', { class: 'tile-name' }, t(key as 'navDownloads')));
  const unread = freshCount(); const set = places.find((x) => x[0] === 'settings');
  // (The whole app searched from here: the field's look, the search page's own field to type in.)
  const find = h('button', { type: 'button', class: 'nav-find', onclick: go(() => navigate('/find')) }, icon('search'), h('span', null, t('findTitle')));
  sh.body.append(find, h('div', { class: 'lk-card' }, me), h('div', { class: 'tiles nav-places' }, ...places.filter((x) => x !== set).map(tile)),
    h('div', { class: 'lk-card' },
      h('button', { type: 'button', class: 'lk-row nav-notices', onclick: go(() => void import('./noticesList').then((m) => m.noticesList())) }, icon('bell'), h('span', { class: 'grow' }, t('unNotices')), unread ? h('span', { class: 'nav-n', 'aria-label': t('unNoticesN', { n: unread }) }, unread) : null, next()),
      set ? h('button', { ...attrs('settings'), class: 'lk-row nav-menu-go' + (here === 'settings' ? ' on' : ''), onclick: go(set[3]) }, icon(set[1]), h('span', { class: 'grow' }, t(set[2] as 'navSettings')), next()) : null,
      h('button', { type: 'button', class: 'lk-row nav-menu-edit', onclick: go(() => void import('./navCustomize').then((m) => m.navCustomizeSheet())) }, icon('pen'), h('span', { class: 'grow' }, t('navCustomizeOpen')), next())));
}
