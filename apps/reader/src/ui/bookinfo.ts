// "Book information" sheet — the Moon+-style summary: file facts, position,
// reading time and speed, per-day history, size of the text, time left.
import { h, openSheet, append } from './dom';
import { t, formatBytes, formatDate, formatDuration, formatPercent, localDigits, countMinutes, countSeconds } from '../i18n';
import type { Book, ReadingStats } from '../db';
import { coverUrl } from '../library';
import { getSettings } from '../settings';
import { todayKey } from '../stats';

export interface BookInfoInput {
  book: Book;
  stats: ReadingStats;
  speed: number | null;
  chapters?: number;
  currentChapter?: string;
  currentChapterIndex?: number;
  pages?: number;
  currentPage?: number;
  pct: number;
  wordsLeftInChapter?: number;
  wordsLeftInBook?: number;
}

const grouped = (n: number) => localDigits(n.toLocaleString('en-US'));

export function showBookInfo(i: BookInfoInput): void {
  const { book, stats } = i;
  const sheet = openSheet(t('bookInfo'), t('close'));
  sheet.body.style.fontFamily = 'var(--font-ui)';
  sheet.body.style.fontSize = '14.5px';
  sheet.body.style.lineHeight = '1.75';
  const cover = coverUrl(book);
  const row = (k: string, v: string | number | undefined) => v === undefined || v === '' ? null : h('div', null, h('b', null, k + ': '), h('span', { dir: 'auto' }, typeof v === 'number' ? localDigits(v) : v));
  const days = Object.entries(stats.days ?? {}).sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, 14);
  const speed = i.speed;
  const leftChapter = speed && i.wordsLeftInChapter != null ? Math.ceil(i.wordsLeftInChapter / speed) : undefined;
  const leftBook = speed && i.wordsLeftInBook != null ? Math.ceil(i.wordsLeftInBook / speed) : undefined;
  const goal = getSettings().readingGoalMinutes;
  const todayMs = stats.days?.[todayKey()]?.ms ?? 0;

  append(sheet.body, [
    cover ? h('img', { src: cover, alt: '', style: { width: '100%', maxHeight: '220px', objectFit: 'contain', borderRadius: '14px', marginBottom: '14px', background: 'var(--md-surface-container)' } }) : null,
    h('div', { style: { fontSize: '17px', fontWeight: '600', marginBottom: '10px' }, dir: 'auto' }, book.title, book.author ? h('span', { style: { fontWeight: '400', color: 'var(--md-on-surface-dim)' } }, ` — ${book.author}`) : null),
    row(t('format'), `${book.format.toUpperCase()} · ${book.fileName}`),
    row(t('size'), formatBytes(book.size)),
    row(t('archMadeFrom'), book.madeFrom),
    row(t('added'), formatDate(book.addedAt)),
    i.pages != null ? row(t('pages'), i.pages) : null,
    i.currentPage != null ? row(t('currentPage'), i.currentPage) : null,
    i.chapters != null ? row(t('chapters'), i.chapters) : null,
    i.currentChapter ? row(t('currentChapter'), `${i.currentChapterIndex != null ? localDigits(i.currentChapterIndex + 1) + ' · ' : ''}${i.currentChapter}`) : null,
    row(t('progress'), formatPercent(Math.round(i.pct * 100))),
    h('div', { style: { height: '12px' } }),
    row(t('readingHours'), formatDuration(stats.ms)),
    row(t('readingSessions'), stats.sessions || undefined),
    row(t('pagesRead'), stats.pages ? Math.round(stats.pages) : undefined),
    row(t('readingSpeed'), speed ?? '—'),
    days.length ? h('div', null, h('b', null, t('readingHistory') + ':'), h('div', { class: 'book-days' },
      // (Each part on its own, so the line runs the way the interface does and no number crosses into the next.)
      ...days.map(([d, v]) => h('div', { class: 'book-day' }, ...[formatDate(Date.parse(`${d}T12:00`)), v.ms < 60000 ? countSeconds(Math.round(v.ms / 1000)) : countMinutes(Math.round(v.ms / 60000)), v.ms > 30000 && v.words > 20 ? `${Math.round(v.words / (v.ms / 60000))} ${t('wpm')}` : '', formatPercent(Math.round(v.pct * 100))].map((x) => h('bdi', null, localDigits(x))))))) : null,
    h('div', { class: 'goal-line' },
      h('span', null, `${t('today')}: ${formatDuration(todayMs)}`),
      goal ? h('div', { class: 'bar' }, h('span', { style: { width: `${Math.min(100, (todayMs / (goal * 60000)) * 100)}%` } })) : null,
      goal ? h('span', null, countMinutes(goal)) : null),
    h('div', { style: { height: '12px' } }),
    stats.bookChars != null ? row(t('charsInBook'), grouped(stats.bookChars)) : null,
    stats.bookWords != null ? row(t('wordsInBook'), grouped(stats.bookWords)) : null,
    leftChapter != null ? h('p', { style: { fontStyle: 'italic', color: 'var(--md-on-surface-dim)', margin: '12px 0 0' } }, t('minsLeftChapter', { n: countMinutes(leftChapter) })) : null,
    leftBook != null ? h('p', { style: { fontStyle: 'italic', color: 'var(--md-on-surface-dim)', margin: '2px 0 0' } }, t('minsLeftBook', { n: countMinutes(leftBook) })) : null,
  ]);
}
