// A title's page (Anime, TV) while its title is asked for the first time: the page's own shape, the cover beside its lines, then rows.
import { h } from './dom';
import { skeletonRows } from './cards';

export function titleWait(): HTMLElement {
  const bar = (width: string) => h('span', { class: 'kc-skel-bar', style: { width } });
  return h('div', { class: 'entry-wait' },
    h('div', { class: 'anime-head', 'aria-hidden': 'true' }, h('div', { class: 'anime-head-row' }, h('span', { class: 'kc-skel kc-pic' }), h('span', { class: 'kc-skel-lines' }, bar('70%'), bar('45%'), bar('55%')))),
    skeletonRows(5));
}
