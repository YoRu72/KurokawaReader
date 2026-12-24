// «?» on a computer: the keys that work here — the page's own first, then the app's (as the reader set them) — in a
// sheet, with the way to change them. The player lists its own (player/shortcuts). Loaded on the first «?».
import { h, icon, openSheet } from './dom';
import { t } from '../i18n';
import { navigate, parseRoute, sectionOfRoute } from '../router';
import { APP_ACTIONS, appKeysOf, appComboLabel, loadAppKeys } from './appKeyTable';
import css from '../styles/keyhints.css' with { type: 'text' };

type Hint = [label: string, ...keys: string[]];
/** The page's own keys, by the section it is in. Pure: read by the test. */
export function pageKeys(section: string): Hint[] {
  const common: Hint[] = [[t('akFocusSearch'), 'Ctrl+F'], [t('kbReloadPage'), 'F5'], [t('kbBack'), 'Alt+←'], [t('kbRowMenu'), 'Shift+F10']];
  if (section === 'downloads') return [[t('addDownload'), 'Ctrl+N'], [t('kbPasteLink'), 'Ctrl+V'], [t('kbLimiter'), 'Ctrl+L'], [t('filesSelectAll'), 'Ctrl+A'], [t('kbPauseSel'), t('kbSpace')], [t('removeTask'), 'Delete'], ...common];
  if (section === 'files') return [[t('filesSelectAll'), 'Ctrl+A'], [t('kbCopyCut'), 'Ctrl+C', 'Ctrl+X', 'Ctrl+V'], [t('rename'), 'F2'], [t('kbUpFolder'), 'Alt+↑', 'Backspace'], [t('delete'), 'Delete'], ...common];
  return [[t('addDownload'), 'Ctrl+N'], ...common];
}
export function keyHintsSheet(): void {
  if (!document.getElementById('kt-keyhints-css')) document.head.append(h('style', { id: 'kt-keyhints-css' }, css));
  const sh = openSheet(t('akShowKeys'), t('close')); sh.el.classList.add('key-hints');
  const row = ([label, ...keys]: Hint): HTMLElement => h('div', { class: 'kh-row' }, h('span', { class: 'grow' }, label), h('span', { class: 'kh-keys', dir: 'ltr' }, ...keys.map((k) => h('kbd', null, k))));
  const col = (title: string, rows: Hint[]): HTMLElement => h('section', { class: 'kh-col' }, h('h4', null, title), ...rows.map(row));
  const app = appKeysOf(loadAppKeys());
  sh.body.append(h('div', { class: 'kh-cols' },
    col(t('kbThisPage'), pageKeys(sectionOfRoute(parseRoute()))),
    col(t('kbWholeApp'), APP_ACTIONS.filter((a) => app[a.id].length).map((a): Hint => [t(a.label as 'akFullscreen'), ...app[a.id].slice(0, 2).map(appComboLabel)]))));
  sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => { sh.close(); navigate('/settings/shortcuts'); } }, icon('keyboard'), t('kbChange')));
}
