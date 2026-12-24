// From a section's own search to the search of the whole app, with the words typed so far (views/findAll.ts). A phone's: a
// computer has its command line for it.
import { h, icon } from './dom';
import { t } from '../i18n';
import { navigate } from '../router';

export function wholeApp(words: () => string): HTMLElement | null {
  if (document.documentElement.classList.contains('pc')) return null;
  return h('button', { type: 'button', class: 'btn tonal find-whole', onclick: () => { const q = words().trim(); navigate(q ? `/find?q=${encodeURIComponent(q)}` : '/find'); } }, icon('search'), t('findTitle'));
}
