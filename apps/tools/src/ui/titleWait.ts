// A title's page (Anime, TV) while its title is asked for the first time: the page's own shape, the cover beside its lines, the button and the four actions, then rows.
import { h } from './dom';
import { skeletonRows } from './cards';

export function titleWait(): HTMLElement {
  const bar = (width: string) => h('span', { class: 'kc-skel-bar', style: { width } });
  return h('div', { class: 'entry-wait' },
    h('div', { class: 'anime-head', 'aria-hidden': 'true' }, h('div', { class: 'anime-head-row' }, h('span', { class: 'kc-skel kc-pic' }), h('span', { class: 'kc-skel-lines' }, bar('70%'), bar('45%'), bar('55%'))),
      h('div', { class: 'tw-acts' }, h('span', { class: 'kc-skel-bar tw-go' }), h('div', { class: 'tw-row' }, ...[0, 1, 2, 3].map(() => h('span', { class: 'kc-skel-bar' }))))),
    skeletonRows(5));
}
