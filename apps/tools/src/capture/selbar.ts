// Capture — the bar of a selection (an episode's results, the gallery): how many are chosen, what can be done with
// them, Delete kept apart, and the end of the selection. A phone: two lines — the count with Delete and the end on
// the first, the actions on the second as equal targets (an icon over a one-line label, 48 px at least; past three,
// the rest under «More») — held above the bottom bar while the pictures scroll. A computer: one line, the actions of
// one width, Delete apart from them at the end.
import { h, icon, iconButton, openSheet } from '../ui/dom';
import { t } from '../i18n';

export interface SelAction { key: string; icon: string; label: string; disabled?: boolean; run(): void; /** A phone: on a line of its own, the whole width (Tools 0.25.1: «Save selected · n»). */ wide?: boolean }
export interface SelBarOpts { count: string; actions: SelAction[]; del?: { disabled?: boolean; run(): void }; onDone(): void; extraClass?: string }

const isPc = () => document.documentElement.classList.contains('pc');

export function selectionBar(o: SelBarOpts): HTMLElement {
  const pc = isPc();
  const act = (a: SelAction) => h('button', { type: 'button', class: 'btn tonal cap-sel-act', 'data-act': a.key, disabled: !!a.disabled, title: a.label, onclick: () => a.run() }, icon(a.icon), h('span', { class: 'cap-sel-label' }, a.label));
  const del = o.del ? h('button', { type: 'button', class: 'btn tonal danger cap-sel-del', 'data-act': 'delete', disabled: !!o.del.disabled, title: t('delete'), onclick: () => o.del?.run() }, icon('trash'), h('span', { class: 'cap-sel-label' }, t('delete'))) : null;
  const done = iconButton('close', t('capSelectDone'), () => o.onDone()); done.classList.add('cap-sel-done');
  const count = h('span', { class: 'cap-sel-count', role: 'status', 'aria-live': 'polite' }, o.count);
  const cls = `cap-res-selbar cap-selbar ${pc ? 'pc' : 'phone'}${o.extraClass ? ` ${o.extraClass}` : ''}`;
  if (pc) return h('div', { class: cls, role: 'toolbar', 'aria-label': o.count }, count, h('div', { class: 'cap-sel-acts' }, ...o.actions.map(act)), del, done);
  // (A phone: at most three actions in the row; the rest under «More».)
  const wide = o.actions.filter((a) => a.wide); const row = o.actions.filter((a) => !a.wide);
  const shown = row.length > 3 ? row.slice(0, 2) : row; const rest = row.length > 3 ? row.slice(2) : [];
  const more = rest.length ? h('button', { type: 'button', class: 'btn tonal cap-sel-act', 'data-act': 'more', title: t('capSelMore'), onclick: (e: Event) => {
    const sh = openSheet(t('capSelMore'), t('close'), { stack: true, at: e });
    sh.body.append(h('div', { class: 'dest-list' }, ...rest.map((a) => h('button', { type: 'button', class: 'dest-row cap-menu-row', disabled: !!a.disabled, 'data-act': a.key, onclick: () => { sh.close(); a.run(); } }, icon(a.icon), h('span', null, a.label)))));
  } }, icon('more'), h('span', { class: 'cap-sel-label' }, t('capSelMore'))) : null;
  return h('div', { class: cls, role: 'toolbar', 'aria-label': o.count },
    h('div', { class: 'cap-sel-top' }, done, count, del),
    ...wide.map((a) => { const b = act(a); b.classList.add('wide'); return b; }),
    h('div', { class: 'cap-sel-acts', 'data-n': String(shown.length + (more ? 1 : 0)) }, ...shown.map(act), more));
}
