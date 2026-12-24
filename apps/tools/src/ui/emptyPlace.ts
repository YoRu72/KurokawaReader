// A page or a list with nothing in it yet: what it is, why it is empty, and the way on — the first button the main one.
import { h, icon } from './dom';

export type WayOn = [ic: string, label: string, run: () => void];
export function emptyPlace(ic: string, title: string, text: string, ...ways: WayOn[]): HTMLElement {
  return h('div', { class: 'empty' }, h('div', { class: 'glyph' }, icon(ic)), h('h2', null, title.replace(/[.。]$/, '')), text ? h('p', null, text) : null,
    ways.length ? h('div', { class: 'actions' }, ...ways.map(([i, label, run], n) => h('button', { type: 'button', class: `btn ${n ? 'tonal' : 'primary'}`, onclick: run }, icon(i), label))) : null);
}
