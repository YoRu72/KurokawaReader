// The card system's small parts (the sizes themselves are CSS: styles/cards.css, one base size → poster, square,
// landscape, wide): the four shapes, the skeleton card and row (the very box of the real card, so nothing jumps when
// the data comes), the «Watched» mark and the progress bar of a part-watched title.
import { h, icon } from './dom';
import { t, localDigits } from '../i18n';

export type CardShape = 'poster' | 'square' | 'landscape' | 'wide';
/** The rail kinds of the Discover pages, as shapes. */
export const shapeOfKind = (kind: 'poster' | 'tile' | 'wide' | 'square' | 'cont' | 'land'): CardShape => (kind === 'tile' || kind === 'land' ? 'landscape' : kind === 'cont' || kind === 'wide' ? 'wide' : kind);

/** A card that is only its picture (a tile, «continue watching») is the picture; a poster has its picture, its title
 *  and a line of facts under it. */
const hasLines = (s: CardShape): boolean => s === 'poster';

/** The placeholder of one card: same shape, same picture box, same lines (fixed heights) as the real one. */
export function skeletonCard(shape: CardShape, lines = hasLines(shape)): HTMLElement {
  if (!lines) return h('div', { class: `kc kc-${shape} kc-pic kc-skel dc-ph`, 'aria-hidden': 'true' });
  return h('div', { class: `kc kc-${shape} kc-text kc-skel dc-ph`, 'aria-hidden': 'true' }, h('span', { class: 'kc-pic' }), h('span', { class: 'kc-title' }, h('span', { class: 'kc-skel-bar', style: { width: '76%' } })), h('span', { class: 'kc-sub' }, h('span', { class: 'kc-skel-bar', style: { width: '48%' } })));
}
/** A row of placeholders: the row element is the one the real cards go into. */
export function skeletonCards(shape: CardShape, count: number, lines?: boolean): HTMLElement[] { return Array.from({ length: count }, () => skeletonCard(shape, lines)); }
/** A grid of placeholders (for a page of results). */
export function skeletonGrid(count = 12): HTMLElement {
  return h('div', { class: 'kc-grid kc-grid-skel', role: 'status', 'aria-label': t('rowLoading') }, ...skeletonCards('poster', count));
}

/** A list of placeholders for rows of text (a list of results, a schedule, files): a picture square and two lines each. */
export function skeletonRows(count = 6): HTMLElement {
  return h('div', { class: 'kc-rows', role: 'status', 'aria-label': t('rowLoading') }, ...Array.from({ length: count }, () => h('div', { class: 'kc-skel-row kc-skel', 'aria-hidden': 'true' }, h('span', { class: 'kc-skel-pic' }), h('span', { class: 'kc-skel-lines' }, h('span', { class: 'kc-skel-bar', style: { width: '62%' } }), h('span', { class: 'kc-skel-bar', style: { width: '38%' } })))));
}

/** The «Watched» mark: a round badge at the top corner (the word beside the tick on the wide shapes), named for a reader. */
export function watchedMark(): HTMLElement {
  return h('span', { class: 'kc-watched', role: 'img', 'aria-label': t('cardWatched'), title: t('cardWatched') }, icon('check'), h('span', { class: 'kc-watched-t', 'aria-hidden': 'true' }, t('cardWatched')));
}
/** The progress bar of a title partly watched (0..1), over the foot of its picture. */
export function progressBar(frac: number): HTMLElement {
  const pct = Math.max(2, Math.min(100, Math.round(frac * 100)));
  return h('span', { class: 'kc-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct), 'aria-label': t('cardWatchedPct', { n: pct }) }, h('i', { style: { width: `${pct}%` } }));
}
/** Marks a card as watched: the badge into its picture, and the class that makes room for it. */
export function markWatched(card: HTMLElement, pic?: HTMLElement | null): void {
  card.classList.add('kc-watched-on'); (pic ?? card).append(watchedMark());
}

/** A title's rating as the app shows it: a star and the number, named «Rating: 7.0» for a screen reader — never the name
 *  of the site the number came from. */
/** A title's years as they are read: «2019–2024», «2023–» while it goes on (the data writes a hyphen). */
export const yearsOf = (m: { releaseInfo?: string; year?: string } | null | undefined): string => (m?.releaseInfo ?? m?.year ?? '').trim().replace(/(\d)\s*-\s*(?=\d|$)/g, '$1–').replace(/\d+/g, (d) => localDigits(d));
export function ratingMark(n: string): HTMLElement { return h('span', { class: 'kt-rating', role: 'img', 'aria-label': t('ratingAria', { n }) }, '★\u00a0' + n); }
/** Short facts with « · » between them, each kept whole: where they take a second line, no dot is left at a line's end or
 *  start (styles/base.css: .dots). The words read as before. */
export function dotted(text: string, node: (x: string) => (string | Node)[] = (x) => [x]): HTMLElement[] {
  return text.split(' · ').flatMap((x, i) => [...(i ? [h('span', { class: 'sep' }, ' · ')] : []), h('span', { class: 'lp' }, ...node(x))]);
}
/** A line of facts with «★ 7.0» in it: that part made a rating mark, the rest left as text. */
export function withRating(text: string): (string | Node)[] {
  const out: (string | Node)[] = []; let last = 0;
  for (const m of text.matchAll(/★\s?([0-9٠-٩][0-9٠-٩.,٫]*)/g)) { if (m.index! > last) out.push(text.slice(last, m.index)); out.push(ratingMark(m[1])); last = m.index! + m[0].length; }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
