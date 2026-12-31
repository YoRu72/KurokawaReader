// What was read and when (Mihon's History): the books opened, latest first, under the day they were last
// read — today, yesterday, then dates — each with where the reading stands; a tap carries on reading, the
// bin takes the book out of the history (the book stays in the library), and the whole history can be cleared.
import { namesSearchForm } from '../booktitles';
import { searchFormOf } from '../formats/types';
import { h, icon, iconButton, openSheet, toast, coverColors, confirmSheet, debounce } from './dom';
import { t, dateLocale, formatClock, formatPercent } from '../i18n';
import { db, type Book } from '../db';
import { coverUrl } from '../library';
import { navigate } from '../router';
import { getSettings, updateSettings } from '../settings';

const dayKey = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };

function dayLabel(ms: number): string {
  const now = new Date(); const d = new Date(ms);
  const today = dayKey(now.getTime()), yest = dayKey(now.getTime() - 86400000);
  if (dayKey(ms) === today) return t('today');
  if (dayKey(ms) === yest) return t('yesterday');
  return d.toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
}

/** So many rows are made at first, and as many more each time the end of them comes near. */
const ROWS = 60;

export async function historySheet(): Promise<void> {
  let nearEnd: IntersectionObserver | null = null;
  const sh = openSheet(t('history'), t('close'), { onClose: () => nearEnd?.disconnect() });
  sh.el.classList.add('history-sheet'); sh.body.style.fontFamily = 'var(--font-ui)';
  const find = h('input', { type: 'search', class: 'src-search', placeholder: t('search'), dir: 'auto' }) as HTMLInputElement;
  const list = h('div', { class: 'history-list' });
  // (Incognito: what is read from now on is not put here, nor in the reading stats, nor sent to AniList.)
  const inc = h('input', { type: 'checkbox', checked: getSettings().incognito }) as HTMLInputElement;
  inc.addEventListener('change', () => { updateSettings({ incognito: inc.checked }); toast(t(inc.checked ? 'incognitoOn' : 'incognitoOff')); });
  sh.body.append(h('label', { class: 'incognito-row' }, icon('eye'), h('span', { class: 'incognito-text' }, h('b', null, t('incognito')), h('small', { class: 'src' }, t('incognitoHint'))), inc), find, list);
  let books: Book[] = [], made = 0;
  // (`rows`: how many are made at once — as many as there were when one is taken out, so that the place is kept.)
  const draw = (rows = ROWS) => {
    if (!sh.el.isConnected) return;
    const words = searchFormOf(find.value).split(/\s+/).filter(Boolean);
    const shown = books.filter((b) => b.lastOpenedAt && words.every((w) => namesSearchForm(b).includes(w)))
      .sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0));
    nearEnd?.disconnect(); list.replaceChildren(); made = 0;
    if (!shown.length) { list.append(h('p', { class: 'hint history-empty' }, words.length ? t('noResults') : t('historyEmpty'))); return; }
    let day = '';
    const end = h('div', { 'aria-hidden': 'true' }); list.append(end);
    const more = (n: number) => { for (const b of shown.slice(made, made += n)) row(b); if (made >= shown.length) { nearEnd?.disconnect(); end.remove(); } };
    const row = (b: Book) => {
      const k = dayKey(b.lastOpenedAt!);
      if (k !== day) { day = k; end.before(h('h4', { class: 'history-day' }, dayLabel(b.lastOpenedAt!))); }
      const url = coverUrl(b); const [c1, c2] = coverColors(b.title);
      const pct = Math.round((b.progress?.pct ?? 0) * 100);
      const time = formatClock(new Date(b.lastOpenedAt!));
      end.before(h('div', { class: 'history-row' },
        h('button', { type: 'button', class: 'history-open', onclick: () => { sh.close(); navigate(`/read/${b.id}`); } },
          url ? h('img', { class: 'history-cover', src: url, alt: '' }) : h('span', { class: 'history-cover', style: { background: `linear-gradient(160deg, ${c1}, ${c2})` } }),
          h('span', { class: 'history-text' },
            h('b', { dir: 'auto' }, b.title),
            h('small', null, h('bdi', null, time), pct ? ' · ' : '', pct ? h('bdi', null, formatPercent(pct)) : '', b.author ? ' · ' : '', b.author ? h('bdi', { dir: 'auto' }, b.author) : ''))),
        iconButton('trash', t('removeFromHistory'), async () => {
          await db.updateBook(b.id, (x) => { delete x.lastOpenedAt; }); b.lastOpenedAt = undefined; draw(Math.max(ROWS, made)); toast(t('removedFromHistory'));
        })));
    };
    more(rows);
    if (made < shown.length) { nearEnd = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { more(ROWS); nearEnd?.unobserve(end); if (end.isConnected) nearEnd?.observe(end); } }, { root: sh.body, rootMargin: '100% 0px' }); nearEnd.observe(end); }
  };
  find.addEventListener('input', debounce(() => draw(), 120));
  sh.actions.append(h('button', { type: 'button', class: 'btn text', onclick: async () => {
    if (!await confirmSheet({ title: t('clearHistory'), lines: [t('clearHistoryConfirm')], ok: t('clearHistory') })) return;
    for (const b of books.filter((x) => x.lastOpenedAt)) { await db.updateBook(b.id, (x) => { delete x.lastOpenedAt; }); b.lastOpenedAt = undefined; }
    draw(); toast(t('historyCleared'));
  } }, icon('trash'), t('clearHistory')));
  books = await db.allBooks();
  draw();
}
