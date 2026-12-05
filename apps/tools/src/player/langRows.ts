// Settings → Player → Subtitles → «Preferred subtitle languages» (PERF1): an ordered list in place of a text field.
// Each language a row — its name in the app's language and its own («Arabic · العربية») — moved by the shared reorder
// list (ui/reorder.ts: drag by the handle, Alt+↑/↓, ↑/↓ buttons) and removed by its button; «Add a language» opens a
// searchable sheet (common languages first, several picked at once). The order is the priority (the first wins). It
// writes the same setting as before (settings.subLangs, the codes in order), so every reader of it is unchanged; a
// value typed before keeps each token (one not known stays as a row showing its code).
import { h, icon, iconButton, openSheet } from '../ui/dom';
import { t, getLang } from '../i18n';
import { reorderList } from '../ui/reorder';
import { getSettings, updateSettings, onSettingsChange } from '../settings';
import { LANG_ORDER, langLabel, parseLangList } from './langPrefs';

export function subLangRows(): HTMLElement {
  const box = h('div', { class: 'kt-sublangs', 'data-row': 'sublangs' });
  const codes = (): string[] => parseLangList(getSettings().subLangs ?? []).map((x) => x.code);
  const save = (l: string[]) => { updateSettings({ subLangs: l }); draw(); };
  const label = (c: string) => { const n = langLabel(c, getLang()); return n.own ? `${n.name} · ${n.own}` : n.name; };
  const ro = reorderList({ listClass: 'kt-sublang-list', rowClass: 'kt-sublang-row', moveLabel: (n) => t('subLangMove', { name: n }),
    move: (k, to) => { const l = codes().filter((x) => x !== k); l.splice(to, 0, k); save(l); } });
  const empty = h('p', { class: 'hint kt-sublang-empty' }, t('subLangNone'));
  let drawn = '';
  const draw = () => {
    const l = codes(); empty.hidden = l.length > 0; drawn = l.join(',');
    ro.set(l.map((c) => { const name = label(c);
      return { key: c, label: name, body: [h('span', { class: 'grow kt-sublang-name', dir: 'auto', 'data-lang': c }, name)],
        tail: [iconButton('close', t('subLangRemove', { name }), () => save(codes().filter((x) => x !== c)))] }; }));
  };
  const add = () => {
    const sh = openSheet(t('subLangAdd'), t('close')); sh.el.classList.add('p12-solid', 'kt-sublang-sheet');
    const q = h('input', { type: 'search', class: 'search-input small', dir: 'auto', placeholder: t('subLangSearch'), 'aria-label': t('subLangSearch') }) as HTMLInputElement;
    const list = h('div', { class: 'dest-list kt-sublang-picks' }); const picked: string[] = [];
    const done = h('button', { type: 'button', class: 'btn primary', 'data-act': 'add-picked', disabled: true, onclick: () => { sh.close(); if (picked.length) save([...codes(), ...picked.filter((x) => !codes().includes(x))]); } }, icon('check'), t('subLangAddPicked'));
    const fill = () => {
      const w = q.value.trim().toLowerCase(); const have = codes();
      const rows = LANG_ORDER.filter((c) => !have.includes(c)).map((c) => ({ c, n: langLabel(c, getLang()) })).filter((x) => !w || x.c === w || x.n.name.toLowerCase().includes(w) || x.n.own.toLowerCase().includes(w));
      list.replaceChildren(...(rows.length ? rows.map((x) => { const on = picked.includes(x.c);
        return h('label', { class: 'row switch-row kt-sublang-pick', 'data-lang': x.c }, h('span', { class: 'grow', dir: 'auto' }, x.n.own ? `${x.n.name} · ${x.n.own}` : x.n.name),
          h('input', { type: 'checkbox', role: 'switch', checked: on, 'aria-label': x.n.name, onchange: (e: Event) => { const v = (e.target as HTMLInputElement).checked; const i = picked.indexOf(x.c); if (v && i < 0) picked.push(x.c); if (!v && i >= 0) picked.splice(i, 1); (done as HTMLButtonElement).disabled = !picked.length; } })); })
        : [h('p', { class: 'empty small' }, t('subLangNoMatch'))]));
    };
    q.addEventListener('input', fill); fill(); sh.body.append(q, list); sh.actions.append(done);
  };
  draw();
  // (The same list is in two places — Settings → Player and the Subtitles card —: a change in one redraws the other;
  // let go once this one is gone from the page.)
  let seen = false; queueMicrotask(() => { seen = box.isConnected; });
  const off = onSettingsChange(() => { if (!box.isConnected) { if (seen) off(); return; } seen = true; if (codes().join(',') !== drawn) draw(); });
  box.append(h('div', { class: 'kt-sublangs-head' }, h('span', { class: 'kt-sublangs-title' }, t('subPreferredLangs')), h('small', { class: 'src' }, t('subPreferredLangsHint2'))), ro.el, empty,
    h('button', { type: 'button', class: 'btn tonal small kt-sublang-add', 'data-act': 'add-lang', onclick: add }, icon('plus'), t('subLangAdd')));
  return box;
}
