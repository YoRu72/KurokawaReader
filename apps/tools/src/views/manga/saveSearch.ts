// Saving a manga search under a name, and the ones saved: a tap runs one again.
import { chosenOf } from './chosen';
import { h, icon, iconButton, openSheet, toast } from '../../ui/dom';
import { t } from '../../i18n';
import { savedDrop, savedNow, searchSave } from '../../manga/policy';
import { isEmpty, type MangaQuery } from '../../manga/query';

export function saveSheet(q: MangaQuery, use: (q: MangaQuery) => void, adult?: boolean): void {
  const sh = openSheet(t(isEmpty(q) ? 'mfSavedList' : 'mfSaveSearch'), t('close'), { stack: true }); sh.el.classList.add('mf-sheet');
  if (!isEmpty(q)) {
    const wanted = chosenOf(q).filter((c) => c.state === 1).map((c) => c.label); const name = h('input', { type: 'text', 'aria-label': t('mfSaveName'), placeholder: t('mfSaveName'), dir: 'auto', maxlength: '60', autocomplete: 'off', value: [q.text.trim(), ...wanted].filter(Boolean).slice(0, 3).join(t('listSep')) }) as HTMLInputElement;
    const row = h('input', { type: 'checkbox', role: 'switch' }) as HTMLInputElement; const save = h('button', { type: 'button', class: 'btn primary', onclick: () => { const n = name.value.trim(); if (!n) { name.focus(); return; } searchSave(n, q, row.checked, adult); sh.close(); toast(t('mfSaveDone')); } }, t('save'));
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); save.click(); } });
    sh.body.append(h('div', { class: 'mf-field' }, icon('bookmark'), name), h('label', { class: 'switch-row' }, h('span', { class: 'grow' }, t('mfSaveRow')), row)); sh.actions.append(save); if (document.documentElement.classList.contains('pc')) requestAnimationFrame(() => name.select());
  }
  const box = h('div', { class: 'mf-saved' }); const draw = () => {
    const all = savedNow(); box.replaceChildren(...(all.length ? [...(isEmpty(q) ? [] : [h('h4', null, t('mfSavedList'))]), ...all.map((s) => h('div', { class: 'mf-savedrow' }, h('button', { type: 'button', class: 'mf-src', onclick: () => { sh.close(); use(s.query); } }, h('span', { class: 'grow' }, h('span', { class: 'mf-n', dir: 'auto' }, s.name), h('small', { dir: 'auto' }, chosenOf(s.query).map((c) => (c.state === 1 ? c.label : `− ${c.label}`)).join(t('listSep'))))),
      iconButton('trash', t('tagRemove', { name: s.name }), () => { const undo = savedDrop(s.id); draw(); toast(t('mfSavedGone'), 'info', 5000, { label: t('undo'), run: () => { undo(); draw(); } }); })))] : []));
  };
  draw(); sh.body.append(box);
}
