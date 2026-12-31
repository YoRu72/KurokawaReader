// Words another app shared (or handed over from its selection menu), without a link among them: shown, to be changed
// where they are long or not quite the ones wanted, with what can be done with them. The reader's own books first —
// they are on the device. Nothing is asked of any site before a tap.
import { h, icon, openSheet, toast, type IconName } from './dom';
import { t } from '../i18n';
import { navigate, parseRoute } from '../router';
import { db, type Folder } from '../db';

async function inMyBooks(q: string): Promise<void> {
  const back = { q, scope: { kind: 'all' as const }, scroll: 0, shown: {} };
  if (parseRoute().name !== 'library') { (await import('../booksearch')).setReturn(back); navigate('/'); return; }
  // (Already there: the library asks for a search to return to only as it opens.)
  const [m, books, folders] = await Promise.all([import('./librarysearch'), db.allBooks(), db.getMeta<Folder[]>('folders')]);
  m.librarySearchSheet(books, folders ?? [], null, back);
}

export function sharedWordsSheet(text: string): void {
  const words = text.replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim(); if (!words) return;
  const sh = openSheet(t('sharedWords'), t('close'));
  sh.el.classList.add('shared-words'); sh.body.style.fontFamily = 'var(--font-ui)';
  const box = h('textarea', { dir: 'auto', rows: words.length > 60 || words.includes('\n') ? 4 : 1, 'aria-label': t('sharedWords'), style: { width: '100%' } }) as HTMLTextAreaElement;
  box.value = words;
  const now = () => box.value.trim(); const line = () => now().replace(/\s+/g, ' ').slice(0, 200);
  const row = (ic: IconName, label: string, run: () => unknown) => h('li', null, h('button', { type: 'button', onclick: () => { if (!now()) { box.focus(); return; } sh.close(); void run(); } }, icon(ic), label));
  sh.body.append(box, h('ul', { class: 'plain-list' },
    row('search', t('searchBooks'), () => inMyBooks(line())),
    row('book', t('defineSelected'), () => { const w = line(); void import('./lookup').then((m) => m.showDefinition(w)); }),
    row('translate', t('translateSelected'), () => { const w = now(); void import('./lookup').then((m) => m.showTranslation(w)); }),
    row('globe', t('searchAllSources'), () => navigate(`/sources/~all?q=${encodeURIComponent(line())}`)),
    row('copy', t('copySelected'), () => navigator.clipboard.writeText(now()).then(() => toast(t('copied')), () => undefined))));
}
