// The bottom bar as the reader wants it: which places are on it and in what order (Settings is always there, last).
import { h, icon, iconButton, openSheet } from '../ui/dom';
import { t } from '../i18n';
import { offerUndo } from '../ui/undo';
import { getSettings, updateSettings } from '../settings';
import { navPlacesAll, BAR_MAX } from '../ui/navPlaces';

export function navCustomizeSheet(): void {
  const pc = document.documentElement.classList.contains('pc'); const sh = openSheet(t(pc ? 'navCustomizePc' : 'navCustomize'), t('close')); const list = h('div', { class: 'dest-list nav-custom' });
  const draw = () => {
    const s = getSettings(); const all = navPlacesAll(s).filter((p) => p[0] !== 'settings'); const order = s.navOrder ?? []; const hidden = new Set(s.navHidden ?? []);
    const rank = (n: string) => { const i = order.indexOf(n); return i < 0 ? 100 + all.findIndex((d) => d[0] === n) : i; };
    const sorted = [...all].sort((a, b) => rank(a[0]) - rank(b[0])); const ids = sorted.map((p) => p[0]);
    const move = (i: number, d: number) => { const j = i + d; if (j < 0 || j >= ids.length) return; const next = [...ids]; [next[i], next[j]] = [next[j], next[i]]; updateSettings({ navOrder: next }); draw(); };
    const shown = ids.filter((x) => !hidden.has(x)).length;
    const always = h('div', { class: 'dest-row' }, h('input', { type: 'checkbox', checked: true, disabled: true, 'aria-label': t('navSettings') }), icon('settings'), h('span', { class: 'grow' }, t('navSettings')), h('small', { class: 'src' }, t('navAlways')));
    // (A phone with more places than its bar holds: «In the bar», at most four, and «In the menu» — its «≡».)
    if (!pc && shown > BAR_MAX) {
      const vis = ids.filter((x) => !hidden.has(x)); const main = s.navMain ? s.navMain.filter((x) => vis.includes(x)).slice(0, BAR_MAX) : vis.slice(0, BAR_MAX);
      const rest = sorted.filter((p) => !main.includes(p[0]));
      const setMain = (next: string[]) => { updateSettings({ navMain: next, navOrder: [...next, ...rest.map((p) => p[0]).filter((x) => !next.includes(x))] }); draw(); };
      const hide = (id: string, on: boolean) => { const hs = new Set(getSettings().navHidden ?? []); if (on) hs.delete(id); else hs.add(id); updateSettings({ navHidden: [...hs], navOrder: [...main, ...rest.map((p) => p[0])], navMain: main.filter((x) => x !== id) }); draw(); };
      const box = (id: string, key: string) => h('input', { type: 'checkbox', checked: !hidden.has(id), disabled: !hidden.has(id) && shown <= 1, 'aria-label': t(key as 'navDownloads'), onchange: (e: Event) => hide(id, (e.target as HTMLInputElement).checked) });
      const swap = (arr: string[], i: number, d: number) => { const j = i + d; if (j < 0 || j >= arr.length) return null; const n = [...arr]; [n[i], n[j]] = [n[j], n[i]]; return n; };
      const off = (b: HTMLButtonElement, no: boolean) => { b.disabled = no; return b; };
      list.replaceChildren(
        h('h4', { class: 'nav-split-head' }, t('navInBar'), h('small', { class: 'src' }, `${main.length}/${BAR_MAX}`)),
        ...main.map((id, i) => { const [, ic, key] = sorted.find((p) => p[0] === id)!; return h('div', { class: 'dest-row on', 'data-in': 'bar' }, box(id, key), icon(ic), h('span', { class: 'grow' }, t(key as 'navDownloads')),
          iconButton('arrowUp', t('moveUp'), () => { const n = swap(main, i, -1); if (n) setMain(n); }), iconButton('arrowDown', t('moveDown'), () => { const n = swap(main, i, 1); if (n) setMain(n); }),
          off(iconButton('menu', t('navToMenu'), () => setMain(main.filter((x) => x !== id))), main.length <= 1)); }),
        h('h4', { class: 'nav-split-head' }, t('navInMenu')),
        ...rest.map(([id, ic, key], i) => h('div', { class: 'dest-row' + (hidden.has(id) ? '' : ' on'), 'data-in': 'menu' }, box(id, key), icon(ic), h('span', { class: 'grow' }, t(key as 'navDownloads')),
          iconButton('arrowUp', t('moveUp'), () => { const n = swap(rest.map((p) => p[0]), i, -1); if (n) { updateSettings({ navOrder: [...main, ...n], navMain: main }); draw(); } }),
          iconButton('arrowDown', t('moveDown'), () => { const n = swap(rest.map((p) => p[0]), i, 1); if (n) { updateSettings({ navOrder: [...main, ...n], navMain: main }); draw(); } }),
          off(iconButton('pin', t('navToBar'), () => setMain([...main, id])), hidden.has(id) || main.length >= BAR_MAX))),
        always);
      return;
    }
    list.replaceChildren(...sorted.map(([id, ic, key], i) => h('div', { class: 'dest-row' + (hidden.has(id) ? '' : ' on') },
      h('input', { type: 'checkbox', checked: !hidden.has(id), disabled: !hidden.has(id) && shown <= 1, 'aria-label': t(key as 'navDownloads'), onchange: (e: Event) => { const on = (e.target as HTMLInputElement).checked; const hs = new Set(getSettings().navHidden ?? []); if (on) hs.delete(id); else hs.add(id); updateSettings({ navHidden: [...hs], navOrder: ids }); draw(); } }),
      icon(ic), h('span', { class: 'grow' }, t(key as 'navDownloads')),
      iconButton('arrowUp', t('moveUp'), () => move(i, -1)), iconButton('arrowDown', t('moveDown'), () => move(i, 1)))),
      always);
  };
  sh.body.append(h('p', { class: 'hint' }, t(pc ? 'navCustomizeHintPc' : 'navCustomizeHint')), list);
  sh.actions.append(h('button', { type: 'button', class: 'btn text', onclick: () => { /* (undo-redo) */ const s0 = getSettings(); const was = { navOrder: [...(s0.navOrder ?? [])], navHidden: [...(s0.navHidden ?? [])], navMain: s0.navMain && [...s0.navMain] }; const reset = () => { updateSettings({ navOrder: [], navHidden: [], navMain: undefined }); draw(); }; reset(); offerUndo(t('barReset'), () => { updateSettings({ navOrder: [...was.navOrder], navHidden: [...was.navHidden], navMain: was.navMain }); draw(); }, reset); } }, icon('refresh'), t('reset')));
  draw();
}
