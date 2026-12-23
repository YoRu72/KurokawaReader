// «Notices»: what the app told lately and what of it was missed — swiped away in the system, or never shown there. Each
// with its picture, its words and its buttons, until one is pressed or it is cleared; all of them cleared at once, and
// brought back again. Opened from the menu, the new chapters' page and the settings. Loaded when it is opened.
import { localDigits, t } from '../i18n';
import { clear, looked, onTold, press, restore, textFor, told, type Kind, type Rec } from '../notify/notify';
import type { ActId } from '../notify/rules';
import { labelOf } from '../notify/words';
import { navigate } from '../router';
import { h, icon, iconButton, openSheet } from '../ui/dom';
import { offerUndo } from '../ui/undo';
import { near } from './checksCard';
import { noticeStyle } from './noticeStyle';

export const GLYPH: Partial<Record<Kind, string>> = { chapters: 'book', episodes: 'tv', done: 'check', failed: 'alert', site: 'globe', lists: 'list', app: 'apps' };
const WEEK = 7 * 864e5, iso = (s: string): string => `\u2068${s}\u2069`;
/** These are done where he is: the list stays open for the next one. The others lead to a page. */
const HERE: ReadonlySet<ActId> = new Set(['markRead', 'download']);

export function noticesList(at?: Event | { x: number; y: number }): void {
  noticeStyle(); const pc = document.documentElement.classList.contains('pc'); const sh = openSheet(t('unNotices'), t('close'), { ...(at && pc ? { at } : {}), onClose: () => off() }); sh.el.classList.add('nl-sheet', 'p12-solid');
  sh.el.querySelector('.sheet-head > .icon-btn')?.before(iconButton('settings', t('unTitle'), () => { sh.close(); navigate('/settings/notifications'); }));
  // (New is what was so when the list was opened: looking at it makes all of it seen.)
  const news = new Set(told().filter((r) => r.st === 'shown').map((r) => r.id)); void looked();
  const go = (r: Rec, a: ActId): void => { if (HERE.has(a)) { void press(r.id, a).then(() => clear([r.id])); return; } sh.close(); void press(r.id, a); };
  const drop = (l: readonly Rec[]): void => { void clear(l.map((r) => r.id)).then((was) => { if (was.length) offerUndo(t('unCleared'), () => void restore(was)); }); };
  const pic = (r: Rec): HTMLElement => { const none = (): HTMLElement => h('span', { class: `nl-pic none ${r.n.kind}` }, icon(GLYPH[r.n.kind] ?? 'bell')); return r.n.pic ? h('img', { src: r.n.pic, alt: '', loading: 'lazy', class: 'nl-pic', onerror: (e: Event) => (e.target as HTMLElement).replaceWith(none()) }) : none(); };
  const row = (r: Rec): HTMLElement => {
    const acts = r.did || Date.now() - r.at > WEEK ? [] : (r.n.acts ?? []).filter((a) => a.id !== 'later');
    return h('li', { class: `nl-item${news.has(r.id) ? ' new' : ''}`, 'data-id': r.id },
      h('button', { type: 'button', class: 'nl-open', onclick: () => go(r, 'open') }, pic(r), h('span', { class: 'nl-text' }, h('b', { dir: 'auto' }, r.n.title), h('span', { class: 'nl-line' }, textFor(r)), h('small', null, near(r.at)))),
      iconButton('close', t('unClear', { name: iso(r.n.title) }), () => drop([r])),
      acts.length ? h('div', { class: 'nl-acts' }, ...acts.map((a, i) => h('button', { type: 'button', class: `btn small ${i ? 'text' : 'tonal'}`, 'data-act': a.id, onclick: () => go(r, a.id) }, labelOf(a.id)))) : null);
  };
  let was = '';
  const draw = (): void => {
    const all = told(), sig = JSON.stringify(all.map((r) => [r.id, r.at, r.did, r.n.items?.length])); if (sig === was) return; was = sig; const y = sh.body.scrollTop;
    if (!all.length) { sh.body.replaceChildren(h('div', { class: 'nl-none' }, h('span', { class: 'nl-none-ic' }, icon('bell')), h('b', null, t('unNone')), h('p', null, t('unNoneNote')))); return; }
    const fresh = all.filter((r) => news.has(r.id)), rest = all.filter((r) => !news.has(r.id)); const part = (name: string, l: Rec[], end?: Node): Node[] => (l.length ? [h('div', { class: 'nl-head' }, h('h4', null, name), end ?? null), h('ul', { class: 'nl-list', role: 'list' }, ...l.map(row))] : []);
    const wipe = h('button', { type: 'button', class: 'btn text small nl-all', onclick: () => drop(told()) }, t('unClearAll')); sh.body.replaceChildren(...part(t('unNoticesN', { n: localDigits(fresh.length) }), fresh, wipe), ...part(t(fresh.length ? 'unEarlier' : 'unNoticesOld'), rest, fresh.length ? undefined : wipe)); sh.body.scrollTop = y;
  };
  const off = onTold(() => { if (sh.el.isConnected) draw(); }); draw();
}
