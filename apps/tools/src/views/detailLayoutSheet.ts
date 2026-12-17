// «Arrange this page» (a title's page): each section with its place moved up or down and a switch to show it; Reset.
import { h, icon, iconButton, openSheet } from '../ui/dom';
import { t } from '../i18n';
import * as D from '../library/detailLayout';

export function detailLayoutSheet(page: D.DetailPage, sections: [key: string, label: string][], changed: () => void, all?: string[]): void {
  const sh = openSheet(t('dlayTitle'), t('close')); sh.el.classList.add('detail-layout-sheet', 'p12-solid');
  const keys = sections.map(([k]) => k); const label = new Map(sections);
  // (Ordered on the page's whole list of sections — «all», those this title lacks too — so the rows stand as the page does.)
  const whole = all ?? keys;
  const draw = () => {
    const l = D.detailLayout(page); const order = D.orderedKeys(whole, l).filter((k) => label.has(k)); const hidden = new Set(l.hidden);
    const put = (n: D.DetailLayout) => { D.setDetailLayout(page, n); draw(); changed(); };
    sh.body.replaceChildren(h('p', { class: 'hint' }, t('dlayHint')), h('div', { class: 'dl-list', role: 'list' }, ...order.map((k, i) => {
      const i2 = h('input', { type: 'checkbox', role: 'switch', checked: !hidden.has(k), 'aria-label': label.get(k) ?? k, onchange: () => put({ ...l, hidden: i2.checked ? l.hidden.filter((x) => x !== k) : [...l.hidden, k] }) }) as HTMLInputElement;
      const up = iconButton('chevronUp', t('dlayUp'), () => put(D.moveKey(l, whole, k, -1, keys))); const down = iconButton('chevronDown', t('dlayDown'), () => put(D.moveKey(l, whole, k, 1, keys)));
      up.disabled = i === 0; down.disabled = i === order.length - 1;
      return h('div', { class: 'row dl-row' + (hidden.has(k) ? ' off' : ''), role: 'listitem', dataset: { key: k } }, icon('layout'), h('span', { class: 'grow' }, label.get(k) ?? k), up, down, h('label', { class: 'switch' }, i2, h('i')));
    })));
  };
  sh.actions.append(h('button', { type: 'button', class: 'btn text dl-reset', onclick: () => { D.setDetailLayout(page, null); draw(); changed(); } }, icon('undo'), t('dlayReset')), h('button', { type: 'button', class: 'btn primary', onclick: () => sh.close() }, t('done')));
  draw();
}
