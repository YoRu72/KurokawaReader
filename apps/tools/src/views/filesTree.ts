// Two folders compared with all that is in them (the walk: views/filesTreeWalk.ts): what only one of them has, what
// differs and which is the newer, told while it is looked for; what is missing or older is copied across in one press.
import { h, icon, openSheet } from '../ui/dom';
import { confirmSheet } from '../ui/askFirst';
import { t, formatBytes, formatDate, localDigits, countItems } from '../i18n';
import { joinMeta } from './filesNames';
import { walkTrees, copyPlan, type Diff, type Item, type WalkEnd } from './filesTreeWalk';
import { nameEl } from './files';
import { pageStyles, nDigits } from './filesPages';

export interface TreeHost { name(path: string): string; where(path: string): string; iconOf(e: { name: string; dir: boolean }): string; /** A folder's items; null: it cannot be read. */ list(path: string): Promise<Item[] | null>; /** `over`: the paths there that may be replaced — nothing else is. */ copy(paths: string[], dest: string, over: string[]): Promise<unknown>; go(path: string, find: string): void }
type Filter = 'all' | 'left' | 'right' | 'diff';
const PAGE = 150;
export function treeSheet(a: string, b: string, host: TreeHost): void {
  pageStyles(); let stop = false; let end: WalkEnd | null = null; let shown = PAGE; let filter: Filter = 'all'; const all: Diff[] = []; const picked = new Set<Diff>(); let folders = 0;
  const sh = openSheet(t('fpCmp'), t('close'), { onClose: () => { stop = true; } }); sh.el.classList.add('fx-cmp');
  const A = host.name(a), B = host.name(b); const two = A === B; const tag = (s: 'left' | 'right') => (s === 'left' ? (two ? '1' : A) : two ? '2' : B); const iso = (x: string) => `⁨${x}⁩`;
  const head = h('div', { class: 'fx-cmp-two' }, ...([[a, A, '1'], [b, B, '2']] as const).map(([p, n, i]) => h('div', null, h('i', { 'aria-hidden': 'true' }, localDigits(i)), h('span', { class: 'files-main' }, h('b', null, h('bdi', null, n)), h('small', { class: 'src' }, h('bdi', null, host.where(p)))))));
  const line = h('p', { class: 'fx-line', role: 'status' }); const chips = h('div', { class: 'fx-chips' }); const list = h('ul', { class: 'fx-cmp-list' }); const moreB = h('button', { type: 'button', class: 'btn tonal', hidden: true, onclick: () => { shown += PAGE; paint(); } }, t('fpMore'));
  const is = (d: Diff, f: Filter): boolean => f === 'all' || (f === 'diff' ? d.mark !== 'left' && d.mark !== 'right' : d.mark === f); const inView = () => all.filter((d) => is(d, filter));
  const word = (d: Diff): string => (d.mark === 'left' ? t('fpCmpOnly', { name: iso(tag('left')) }) : d.mark === 'right' ? t('fpCmpOnly', { name: iso(tag('right')) }) : d.mark === 'leftNew' ? t('fpCmpNew', { name: iso(tag('left')) }) : d.mark === 'rightNew' ? t('fpCmpNew', { name: iso(tag('right')) }) : t('fpCmpOther'));
  const rowOf = (d: Diff): HTMLElement => { const e = d.left ?? d.right!; const on = picked.has(d); return h('li', null, h('button', { type: 'button', class: 'fx-row-main', 'aria-pressed': String(on), 'data-mark': d.mark, onclick: (ev: Event) => { const now = !picked.has(d); if (now) picked.add(d); else picked.delete(d); (ev.currentTarget as HTMLElement).setAttribute('aria-pressed', String(now)); acts(); } },
    h('span', { class: `files-ic${e.dir ? ' dir' : ''}` }, icon(host.iconOf(e))), h('span', { class: 'files-main grow' }, nameEl(e.name), h('small', { class: 'src' }, h('bdi', null, joinMeta([word(d), d.dir ? iso(d.dir) : '', e.dir ? '' : formatBytes(e.size), !e.dir && e.mtime > 0 ? formatDate(e.mtime) : ''])))), h('span', { class: 'fx-tick' }, icon('check')))); };
  const chip = (f: Filter, label: string) => { const n = f === 'all' ? all.length : all.filter((d) => is(d, f)).length; return h('button', { type: 'button', class: 'chip' + (filter === f ? ' on' : ''), 'aria-pressed': String(filter === f), onclick: () => { filter = f; shown = PAGE; picked.clear(); paint(); } }, h('bdi', null, label), h('small', null, nDigits(n))); };
  const across = (to: 'left' | 'right'): Diff[] => (picked.size ? [...picked] : inView()).filter((d) => (to === 'right' ? d.mark === 'left' || d.mark === 'leftNew' || (picked.has(d) && !!d.left) : d.mark === 'right' || d.mark === 'rightNew' || (picked.has(d) && !!d.right)) && !(d.left && d.right && d.left.dir !== d.right.dir));
  const run = async (to: 'left' | 'right') => {
    const ds = across(to); if (!ds.length) return; const old = ds.filter((d) => d.left && d.right).map((d) => (to === 'right' ? d.right! : d.left!).path); const over = old.length; const plan = copyPlan(ds, to, to === 'right' ? b : a);
    if (over && !(await confirmSheet(t('fpCmpTo', { name: iso(tag(to)) }), [t('fpCmpOver', { n: nDigits(over) })], t('filesCopy'), true))) return;
    sh.close(); for (const g of plan) await host.copy(g.paths, g.dest, old);
  };
  const acts = () => { const btn = (to: 'left' | 'right') => { const n = across(to).length; const x = h('button', { type: 'button', class: 'btn tonal', onclick: () => void run(to) }, icon('copy'), h('span', null, h('span', null, t('fpCmpTo', { name: iso(tag(to)) })), h('small', null, countItems(n)))) as HTMLButtonElement; x.disabled = !n || !end; return x; }; sh.actions.replaceChildren(...(all.length ? [btn('right'), btn('left')] : [])); };
  const paint = () => {
    const v = inView(); chips.hidden = !all.length; chips.replaceChildren(chip('all', t('filesKindAll')), ...(['left', 'right'] as const).map((s) => chip(s, t('fpCmpOnly', { name: iso(tag(s)) }))), chip('diff', t('fpCmpDiffer')));
    if (list.childElementCount > shown || !v.length || list.dataset.f !== filter) list.replaceChildren(); list.dataset.f = filter; for (let i = list.childElementCount; i < Math.min(shown, v.length); i++) list.append(rowOf(v[i])); moreB.hidden = v.length <= shown; acts();
    if (!end) line.replaceChildren(h('span', { class: 'fx-busy' }, h('span', { class: 'spinner tiny' }), t('fpCmpBusy', { n: nDigits(folders) })));
    else if (!all.length && !end.unread.length) { line.replaceChildren(); list.replaceChildren(h('li', { class: 'fx-say' }, h('span', { class: 'fx-say-ic' }, icon('check')), h('b', null, t('fpCmpNone')), h('p', null, countItems(end.same)))); }
    else line.replaceChildren(h('span', null, joinMeta([t(end.full ? 'fpCmpFirst' : 'fpCmpFound', { n: nDigits(all.length) }), t('fpCmpSame', { n: nDigits(end.same) }), end.unread.length ? t('fpCmpUnread', { n: nDigits(end.unread.length) }) : ''])));
  };
  sh.body.append(head, line, chips, list, moreB); paint(); let due = 0;
  void walkTrees(a, b, host.list, (d) => { folders++; all.push(...d); const now = performance.now(); if (now - due > 160) { due = now; paint(); } }, () => stop).then((r) => { if (stop) return; end = r; paint(); });
}
