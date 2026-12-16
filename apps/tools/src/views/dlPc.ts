// The computer's Downloads list (styles/desk.css): a header over its columns — a column's name sorts by it, again back to
// newest first — and, in the empty page's card, a way to add a download. Loaded only on a computer, after the start.
import { h, icon } from '../ui/dom';
import { t } from '../i18n';
import { getSettings, updateSettings, onSettingsChange, type Settings } from '../settings';

export function dlPc(list: HTMLElement, empty: HTMLElement, draw: () => void): void {
  if (list.parentElement?.querySelector(':scope > .dl-cols')) return;
  const cols: [Settings['sort'], string][] = [['name', t('sort_name')], ['progress', t('dlColProgress')], ['speed', t('speedTitle')], ['size', t('sort_size')]];
  const btns = cols.map(([k, label]) => h('button', { type: 'button', class: 'dl-col', 'data-k': k, onclick: () => { updateSettings({ sort: getSettings().sort === k ? 'added' : k }); draw(); } }, h('span', null, label), icon('sort')));
  const head = h('div', { class: 'dl-cols' }, h('div', { class: 'dl-cols-in' }, ...btns));
  const mark = () => { for (const b of btns) b.setAttribute('aria-pressed', String(getSettings().sort === b.dataset.k)); };
  mark();
  const off = onSettingsChange(() => { if (!head.isConnected) { off(); return; } mark(); });
  list.before(head);
  // (The same menu as the sidebar's «New download», opened from its button.)
  empty.append(h('button', { type: 'button', class: 'btn primary empty-go', onclick: () => document.querySelector<HTMLElement>('.nav-rail .rail-fab')?.click() }, icon('plus'), t('addDownload')));
}
