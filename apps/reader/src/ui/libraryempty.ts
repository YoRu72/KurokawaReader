// The library's field found nothing: the ways on from there (loaded only then). The books the filters hide, a word one
// letter off put right from the titles and authors there are, and the same words looked for inside the books.
import { h, icon } from './dom';
import { t, countBooks } from '../i18n';
import { updateSettings } from '../settings';
import type { Book } from '../db';
import { nameKeys } from '../booktitles';
import { searchFormOf } from '../formats/types';

const WORDS = /[\p{L}\p{M}\p{N}]+/gu;
const formOf = (w: string): string => searchFormOf(w.toLowerCase());
/** One letter apart: put in, left out, another in its place, or two that changed places. */
function near(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1 || a === b) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  let j = 0; while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  const x = a.slice(i, a.length - j), y = b.slice(i, b.length - j);
  return (x.length <= 1 && y.length <= 1) || (x.length === 2 && x[0] === y[1] && x[1] === y[0]);
}
/** What was typed with each word that is in no title and no author's name put right by one that is — where some book has them all. */
function meant(books: Book[], typed: string, has: (b: Book, words: string[]) => boolean): string[] {
  const known = new Map<string, string>();
  for (const b of books) { const k = nameKeys(b); for (const w of `${k.titles.join(' ')} ${k.extra}`.match(WORDS) ?? []) { const f = formOf(w); if (f.length > 2 && !known.has(f)) known.set(f, w); } }
  const forms = [...known.keys()], bare = (f: string) => f.replace(/^ال(?=...)/, '');
  let tries: string[][] = [[]];
  for (const w of typed.match(WORDS) ?? []) {
    const f = formOf(w);
    const put = f.length < 3 || forms.some((k) => k.includes(f)) ? [w] : forms.filter((k) => near(f, k) || near(f, bare(k))).slice(0, 5).map((k) => known.get(k)!);
    tries = tries.flatMap((l) => put.map((x) => [...l, x])).slice(0, 25);
  }
  return tries.filter((l) => l.length && books.some((b) => has(b, l.map(formOf)))).map((l) => l.join(' ')).slice(0, 3);
}

export function waysOn(box: HTMLElement | null, o: { books: Book[]; search: HTMLInputElement; words(): string[]; keyOf(b: Book): string; level(): void; inside(): void }): void {
  if (!box || box.dataset.ways) return; box.dataset.ways = '1';   // (drawn again while this code was fetched: once)
  const typed = o.search.value.trim(), has = (b: Book, words: string[]) => { const k = o.keyOf(b); return words.every((w) => k.includes(w)); };
  const hidden = o.books.filter((b) => has(b, o.words())).length;
  const others = hidden ? [] : meant(o.books, typed, has);
  if (others.length) box.append(h('p', null, t('didYouMean')), h('div', { class: 'actions' }, ...others.map((x) => h('button', { type: 'button', class: 'btn tonal', dir: 'auto', onclick: () => { o.search.value = x; o.search.dispatchEvent(new Event('input')); } }, x))));
  // (Out of the folder, the series and the tag, and every filter off: the words are looked for in the whole library.)
  const unfilter = () => { for (const k of ['kr.folder', 'kr.series']) localStorage.removeItem(k); updateSettings({ formatFilter: [], statusFilter: [], languageFilter: [] }); o.level(); };
  box.append(h('div', { class: 'actions' },
    hidden ? h('button', { type: 'button', class: 'btn tonal', onclick: unfilter }, icon('filter'), h('span', null, t('withoutFilters', { n: countBooks(hidden) }))) : null,
    h('button', { type: 'button', class: 'btn', onclick: o.inside }, icon('search'), h('span', null, `${t('searchBooks')}: `, h('bdi', null, typed)))));
}
