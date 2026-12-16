// The «Blu-ray» chip and what is said when it leaves nothing: one look for the stream list, the anime release sheet
// and the torrent search (src/streams/bluray.ts tells the releases).
import { h, icon } from '../ui/dom';
import { t, localDigits } from '../i18n';

/** The «Blu-ray» chip (on: only Blu-ray releases), with how many there are. */
export function bdChip(on: boolean, n: number, toggle: () => void): HTMLElement {
  return h('button', { type: 'button', class: 'chip small bd-chip' + (on ? ' on' : ''), 'aria-pressed': String(on), title: t('bdOnlyHint'), onclick: toggle }, icon('disc'), h('span', null, t('bdChip')), h('small', { class: 'bd-n' }, localDigits(n)));
}
/** What is said when only Blu-ray is shown and there is none: the way back, and another search when one fits. */
export function bdEmpty(showAll: () => void, searchBd?: () => void): HTMLElement {
  return h('div', { class: 'empty small bd-empty', role: 'status' }, h('p', null, t('bdNone')),
    h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn tonal small bd-show-all', onclick: showAll }, t('bdShowAll')),
      searchBd ? h('button', { type: 'button', class: 'btn text small bd-search', onclick: searchBd }, icon('search'), t('bdSearch')) : null));
}
