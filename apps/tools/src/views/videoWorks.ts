// «Works with»: the sites videos are downloaded from, the ones that ask for a sign-in, and what is not possible.
import { h, icon, openSheet } from '../ui/dom';
import { t } from '../i18n';
import { SHUT_NAMES, SIGN_IN, WORKS } from '../video/sites';
import { styles } from './videoSearch';

export function worksWith(): void {
  styles(); const sh = openSheet(t('vwTitle'), t('close'), { stack: true }); sh.el.classList.add('vw-sheet');
  const names = (xs: readonly string[]): HTMLElement => h('ul', { class: 'vw-names' }, ...xs.map((x) => h('li', { dir: 'auto' }, x, SIGN_IN.includes(x) ? h('span', { class: 'vw-key', role: 'img', 'aria-label': t('vwSignIn'), title: t('vwSignIn') }, icon('key')) : null)));
  sh.body.append(h('div', { class: 'vw' },
    ...WORKS.map((g) => h('section', null, h('h3', null, t(g.key)), names(g.sites))),
    h('p', { class: 'vw-line' }, icon('key'), h('span', null, t('vwSignIn'))),
    h('p', { class: 'vw-line' }, icon('link'), h('span', null, t('vwMore'))),
    h('section', { class: 'vw-shut' }, h('h3', null, icon('lock'), t('vwShutTitle')), h('p', null, t('vwShutWhy')), names(SHUT_NAMES))));
}
