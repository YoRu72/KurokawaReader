// On a computer a site's own page is a window over the app (desktop-tauri manga.rs). Above it, along the app's upper edge,
// stands what the app has to say: whose page it is, one line, and the ways out of it. Nothing of this is inside the page.
import css from '../styles/manga-page-bar.css' with { type: 'text' };
import { h, icon } from '../ui/dom';
import type { PageResult, PageWords } from './engine';

export interface PageBar { /** Its lower edge, in the page's pixels. */ bottom(): number; chose(): Pick<PageResult, 'other' | 'chose'>; close(): void }

export function pageBar(site: string, words: PageWords | undefined, leave: () => void): PageBar {
  if (!document.getElementById('mpb-css')) document.head.append(h('style', { id: 'mpb-css' }, css as string));
  const said: Pick<PageResult, 'other' | 'chose'> = {}; const before = document.activeElement as HTMLElement | null;
  const btn = (label: string | undefined, cls: string, ic: string | null, press: () => void): HTMLElement | null => (label ? h('button', { type: 'button', class: `btn ${cls}`, onclick: () => { press(); leave(); } }, ic ? icon(ic) : null, label) : null);
  const several = !!(words?.step || words?.skip);
  const bar = h('section', { class: 'mpb', role: 'dialog', 'aria-label': site },
    h('div', { class: 'mpb-say' }, h('div', { class: 'mpb-site' }, icon('globe'), h('b', { dir: 'ltr' }, site), words?.step ? h('span', { class: 'mpb-step' }, words.step) : null),
      words?.line ? h('p', { dir: 'auto' }, words.line) : null, words?.note ? h('small', { dir: 'auto' }, words.note) : null),
    h('div', { class: 'mpb-acts' }, btn(words?.other, 'tonal', null, () => { said.other = true; }), btn(words?.skip, 'tonal', null, () => { said.chose = 'skip'; }), btn(words?.close, 'text', several ? null : 'close', () => { if (several) said.chose = 'stop'; })));
  const back = h('div', { class: 'scrim mpb-scrim' }); const key = (e: KeyboardEvent): void => { if (e.key !== 'Escape') return; e.preventDefault(); e.stopPropagation(); if (several) said.chose = 'stop'; leave(); };
  document.addEventListener('keydown', key, true); document.body.append(back, bar);
  return { bottom: () => bar.getBoundingClientRect().bottom + 12, chose: () => said, close() { document.removeEventListener('keydown', key, true); back.remove(); bar.remove(); before?.focus?.({ preventScroll: true }); } };
}
