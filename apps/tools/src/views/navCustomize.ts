// The bar as the reader wants it. A phone: one list dragged into order, cut in two — what stands on the bar (three to
// five) and what is in «≡», where a place can also be left out —; Settings may stand on the bar, and is never left out. A
// computer's sidebar: which places are on it and in what order, Settings always last.
import { h, icon, iconButton, openSheet } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { offerUndo } from '../ui/undo';
import { getSettings, updateSettings } from '../settings';
import { navPlacesAll, hiddenPlaces, phoneSplit, barMove, BAR_MAX } from '../ui/navPlaces';
import { reorderList, type ReorderRow } from '../ui/reorder';
import { lockedPlaces } from '../library/parentalGate';
import { activeProfile } from '../library/profiles';

/** A phone's: the list and what draws it. */
function phoneList(): { el: HTMLElement; draw: () => void } {
  let bar: string[] = []; let menu: string[] = [];
  const save = () => updateSettings({ navMain: bar, navOrder: [...bar, ...menu].filter((x) => x !== 'settings') });
  const ro = reorderList({ listClass: 'nav-custom', rowClass: 'nav-row', moveLabel: (n) => t('homeRowMove', { name: `\u2068${n}\u2069` }), move: (k, to) => {
    ({ bar, menu } = barMove(bar, menu, k, to - 1)); const hs = new Set(hiddenPlaces(getSettings())); if (bar.some((x) => hs.has(x))) updateSettings({ navHidden: [...hs].filter((x) => !bar.includes(x)) }); save(); draw(); } });
  const draw = () => {
    const s = getSettings(); const locked = new Set(lockedPlaces(activeProfile().id)); const hidden = new Set(hiddenPlaces(s)); const order = s.navOrder ?? [];
    const all = navPlacesAll(s).filter((p) => !locked.has(p[0])); const rank = (p: (typeof all)[number]) => { const i = order.indexOf(p[0]); return p[0] === 'settings' ? 1000 : i < 0 ? 100 + all.indexOf(p) : i; };
    const sorted = [...all].sort((a, b) => rank(a) - rank(b)); const split = phoneSplit(s, sorted.filter((p) => !hidden.has(p[0])));
    bar = split ? split.main.map((p) => p[0]) : sorted.filter((p) => !hidden.has(p[0])).map((p) => p[0]); menu = sorted.map((p) => p[0]).filter((x) => !bar.includes(x));
    const row = (id: string, on: 'bar' | 'menu'): ReorderRow => {
      const [, ic, key] = all.find((p) => p[0] === id)!; const label = t(key as 'navDownloads');
      return { key: id, label, body: [h('span', { class: 'nav-row-ic', 'data-in': on }, icon(ic)), h('span', { class: 'grow' + (hidden.has(id) ? ' off' : '') }, label)],
        tail: on === 'menu' && id !== 'settings' ? [h('label', { class: 'switch' }, h('input', { type: 'checkbox', role: 'switch', checked: !hidden.has(id), 'aria-label': t('navShowInMenu', { name: `\u2068${label}\u2069` }), onchange: (e: Event) => { const hs = new Set(hiddenPlaces(getSettings())); if ((e.target as HTMLInputElement).checked) hs.delete(id); else hs.add(id); updateSettings({ navHidden: [...hs] }); save(); draw(); } }), h('i'))] : [] };
    };
    ro.set([{ key: '^', label: '', head: true, body: [h('b', null, t('navInBar')), h('small', { class: 'src' }, `${localDigits(bar.length)}/${localDigits(BAR_MAX)}`)] },
      ...bar.map((id) => row(id, 'bar')), { key: '|', label: '', head: true, body: [h('b', null, t('navInMenu'))] }, ...menu.map((id) => row(id, 'menu'))]);
  };
  return { el: ro.el, draw };
}

export function navCustomizeSheet(): void {
  const pc = document.documentElement.classList.contains('pc'); const sh = openSheet(t(pc ? 'navCustomizePc' : 'navCustomize'), t('close')); const phone = pc ? null : phoneList(); const list = phone?.el ?? h('div', { class: 'dest-list nav-custom' });
  const draw = () => {
    if (phone) { phone.draw(); return; }
    const s = getSettings(); const all = navPlacesAll(s).filter((p) => p[0] !== 'settings'); const order = s.navOrder ?? []; const hidden = new Set(hiddenPlaces(s));
    const rank = (n: string) => { const i = order.indexOf(n); return i < 0 ? 100 + all.findIndex((d) => d[0] === n) : i; };
    const sorted = [...all].sort((a, b) => rank(a[0]) - rank(b[0])); const ids = sorted.map((p) => p[0]);
    const move = (i: number, d: number) => { const j = i + d; if (j < 0 || j >= ids.length) return; const next = [...ids]; [next[i], next[j]] = [next[j], next[i]]; updateSettings({ navOrder: next }); draw(); };
    const shown = ids.filter((x) => !hidden.has(x)).length;
    const always = h('div', { class: 'dest-row' }, h('input', { type: 'checkbox', checked: true, disabled: true, 'aria-label': t('navSettings') }), icon('settings'), h('span', { class: 'grow' }, t('navSettings')), h('small', { class: 'src' }, t('navAlways')));
    list.replaceChildren(...sorted.map(([id, ic, key], i) => h('div', { class: 'dest-row' + (hidden.has(id) ? '' : ' on') },
      h('input', { type: 'checkbox', checked: !hidden.has(id), disabled: !hidden.has(id) && shown <= 1, 'aria-label': t(key as 'navDownloads'), onchange: (e: Event) => { const on = (e.target as HTMLInputElement).checked; const hs = new Set(hiddenPlaces(getSettings())); if (on) hs.delete(id); else hs.add(id); updateSettings({ navHidden: [...hs], navOrder: ids }); draw(); } }),
      icon(ic), h('span', { class: 'grow' }, t(key as 'navDownloads')),
      iconButton('arrowUp', t('moveUp'), () => move(i, -1)), iconButton('arrowDown', t('moveDown'), () => move(i, 1)))),
      always);
  };
  sh.body.append(h('p', { class: 'hint' }, pc ? t('navCustomizeHintPc') : t('navDragHint', { more: t('navMore') })), list, ...(pc ? [] : [h('p', { class: 'hint' }, t('navHoldHint'))]));
  sh.actions.append(h('button', { type: 'button', class: 'btn text', onclick: () => { /* (undo-redo) */ const s0 = getSettings(); const was = { navOrder: [...(s0.navOrder ?? [])], navHidden: s0.navHidden && [...s0.navHidden], navMain: s0.navMain && [...s0.navMain] }; const reset = () => { updateSettings({ navOrder: [], navHidden: undefined, navMain: undefined }); draw(); }; reset(); offerUndo(t('barReset'), () => { updateSettings({ navOrder: [...was.navOrder], navHidden: was.navHidden && [...was.navHidden], navMain: was.navMain }); draw(); }, reset); } }, icon('refresh'), t('reset')));
  draw();
}
