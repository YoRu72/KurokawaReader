// The computer's Downloads list (styles/desk.css): a header over its columns — a column's name sorts by it, again back to
// newest first — and, in the empty page's card, a way to add a download. Loaded only on a computer, after the start.
import { h, icon } from '../ui/dom';
import { t, getLang } from '../i18n';
import { getEngine } from '../engine';
import { getSettings, updateSettings, onSettingsChange, type Settings } from '../settings';

export function dlPc(list: HTMLElement, empty: HTMLElement, draw: () => void): void {
  if (list.parentElement?.querySelector(':scope > .dl-cols')) return;
  // (Time left and Added: their own columns only in a list wide enough for them — a big window, styles/pcwide.css.)
  const cols: [Settings['sort'], string][] = [['name', t('sort_name')], ['progress', t('dlColProgress')], ['eta', t('statLeft')], ['speed', t('speedTitle')], ['size', t('sort_size')], ['added', t('infoAdded')]];
  const btns = cols.map(([k, label]) => h('button', { type: 'button', class: 'dl-col', 'data-k': k, onclick: () => { updateSettings({ sort: getSettings().sort === k ? 'added' : k }); draw(); } }, h('span', null, label), icon('sort')));
  const head = h('div', { class: 'dl-cols' }, h('div', { class: 'dl-cols-in' }, ...btns));
  const mark = () => { for (const b of btns) b.setAttribute('aria-pressed', String(getSettings().sort === b.dataset.k)); };
  mark();
  const off = onSettingsChange(() => { if (!head.isConnected) { off(); return; } mark(); });
  list.before(head);
  // (The «Added» column: each row's date — the time for one added today —, kept in step with the list as it is drawn.)
  const added = new Map<string, number>(); const day = new Intl.DateTimeFormat(getLang(), { day: 'numeric', month: 'short' }); const hour = new Intl.DateTimeFormat(getLang(), { hour: '2-digit', minute: '2-digit' });
  const when = (ms: number) => { const d = new Date(ms); return d.toDateString() === new Date().toDateString() ? hour.format(d) : day.format(d); };
  let frame = 0;
  const fill = () => { frame = 0; for (const c of list.querySelectorAll<HTMLElement>('.task-card[data-id]')) { const at = added.get(c.dataset.id!); const m = c.querySelector('.task-main'); if (!at || !m) continue; const txt = when(at); const cell = m.querySelector<HTMLElement>(':scope > .dl-added'); if (!cell) m.append(h('span', { class: 'dl-added' }, txt)); else if (cell.textContent !== txt) cell.textContent = txt; } };
  const soon = () => { if (!frame) frame = requestAnimationFrame(fill); };
  const mo = new MutationObserver(soon); mo.observe(list, { childList: true, subtree: true });
  // (The engine may answer before onChange has returned: the way to stop is not there yet, so the next answer stops it.)
  let unTasks: (() => void) | undefined;
  unTasks = getEngine().onChange((ts) => { if (!head.isConnected) { unTasks?.(); mo.disconnect(); return; } for (const x of ts) if (x.addedAt) added.set(x.id, x.addedAt); soon(); });
  // (The same menu as the sidebar's «New download», opened from its button.)
  empty.append(h('button', { type: 'button', class: 'btn primary empty-go', onclick: () => document.querySelector<HTMLElement>('.nav-rail .rail-fab')?.click() }, icon('plus'), t('addDownload')));
}
