// The TV & Movies library (the watchlist): in the order chosen (when added, title, year, rating), kept to a type, to
// watched or not, or to one collection — remembered per profile —; the collections themselves (a phone shows those
// chosen as rows above the titles; a computer shows them on its home). One search field only: on a computer the
// toolbar's field filters the library while it is open; a phone has its Search tab.
import { h, icon, iconButton, openSheet } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { navigate } from '../router';
import type { SearchHooks } from '../ui/homeRows';
import { watchlist, seen } from '../tv/library';
import type { TvKind } from '../tv/cinemeta';
import * as C from '../library/collections';
import { libView, setLibView, libShown, LIB_DEFAULT, type LibItem, type LibViewPrefs } from '../library/libView';
import { collectionsSheet, withMenu, titleHrefOf } from './libraryUi';

type Card = (m: { id: string; type: TvKind; name: string; poster?: string; year?: string; imdbRating?: string }) => HTMLElement;
interface Item extends LibItem { kind: 'tv' | 'anime'; poster?: string }
const isPc = (): boolean => document.documentElement.classList.contains('pc');

export function libraryTab(body: HTMLElement, o: { live: () => boolean; bar: { input: HTMLInputElement; hooks: SearchHooks } | null; card: Card }): () => void {
  const bar = h('div', { class: 'lib-bar', role: 'toolbar', 'aria-label': t('libFilters') });
  const cols = h('div', { class: 'lib-cols' }); const gridBox = h('div', { class: 'lib-grid-box' });
  body.append(bar, cols, gridBox);
  const s = seen(); const watchedIds = new Set<string>(); for (const k of Object.keys(s)) watchedIds.add(k.split(':')[0]);
  const cardOf = (x: Item): HTMLElement => {
    if (x.kind === 'tv') return o.card({ id: x.id, type: x.type, name: x.name, poster: x.poster, year: x.year, imdbRating: x.rating });
    // (An anime from a collection: its cover and name, its page on a tap; the same menu.)
    return withMenu(h('button', { type: 'button', class: 'anime-card kc kc-poster lib-anime', onclick: () => navigate(titleHrefOf(x)) }, h('span', { class: 'anime-cover kc-pic' }, x.poster ? h('img', { src: x.poster, alt: '', loading: 'lazy' }) : icon('film')),
      h('span', { class: 'anime-text' }, h('span', { class: 'anime-title', dir: 'auto' }, x.name), h('span', { class: 'anime-facts' }, [t('navAnime'), x.year ?? ''].filter(Boolean).join(' · ')))), { kind: 'anime', id: x.id, name: x.name, poster: x.poster, year: x.year });
  };
  const items = (v: LibViewPrefs): Item[] => {
    const c = v.col ? C.collectionOf(v.col) : undefined;
    if (c) return c.items.map((x) => ({ kind: x.kind, id: x.id, type: x.type ?? (x.kind === 'anime' ? 'series' : 'movie'), name: x.name, poster: x.poster, year: x.year, rating: x.rating, added: x.added }));
    return watchlist().map((x) => ({ kind: 'tv' as const, id: x.id, type: x.type, name: x.name, poster: x.poster, year: x.year, rating: x.rating, added: x.added }));
  };
  const SORTS = (): [LibViewPrefs['sort'], string][] => [['recent', t('libSortRecent')], ['title', t('sortTitle')], ['year', t('libSortYear')], ['rating', t('tvSortRating')]];
  /** The filters in force, each with its name and how it is taken off. */
  const active = (v: LibViewPrefs): { label: string; off: Partial<LibViewPrefs> }[] => [
    ...(v.type !== 'all' ? [{ label: v.type === 'series' ? t('tvSeriesPl') : t('tvFilmsPl'), off: { type: 'all' as const } }] : []),
    ...(v.watched !== 'all' ? [{ label: v.watched === 'watched' ? t('libWatched') : t('libUnwatched'), off: { watched: 'all' as const } }] : []),
    ...(v.col && C.collectionOf(v.col) ? [{ label: C.collectionOf(v.col)!.name, off: { col: '' } }] : []),
  ];
  /** Every choice in one sheet (a computer: a menu beside the button): sort, type, watched, collection; «Reset» and «Done». */
  const sheet = (at: Event) => {
    const sh = openSheet(t('libSortFilter'), t('close'), isPc() ? { at } : {}); sh.el.classList.add('lib-sheet', 'p12-solid');
    const box = h('div', { class: 'lib-sheet-body' });
    const group = (title: string, kids: HTMLElement[], extra?: HTMLElement) => h('section', { class: 'lib-group', role: 'group', 'aria-label': title }, h('div', { class: 'lib-group-head' }, h('h4', null, title), extra ?? null), h('div', { class: 'chip-row wrap' }, ...kids));
    const fill = () => { const v = libView(); box.replaceChildren(
      group(t('sortBy'), SORTS().map(([k, l]) => pick(v.sort === k, l, { sort: k }))),
      group(t('libType'), [pick(v.type === 'all', t('tvAll'), { type: 'all' }), pick(v.type === 'series', t('tvSeriesPl'), { type: 'series' }), pick(v.type === 'movie', t('tvFilmsPl'), { type: 'movie' })]),
      group(t('libState'), [pick(v.watched === 'all', t('libAnyState'), { watched: 'all' }), pick(v.watched === 'watched', t('libWatched'), { watched: 'watched' }), pick(v.watched === 'unwatched', t('libUnwatched'), { watched: 'unwatched' })]),
      group(t('colTitle'), [pick(!v.col, t('libWatchlist'), { col: '' }), ...C.collections().map((c) => pick(v.col === c.id, c.name, { col: c.id }, 'lib-col-chip'))],
        h('button', { type: 'button', class: 'btn text small lib-col-edit', onclick: () => collectionsSheet(() => { fill(); draw(); }) }, icon('pen'), t('colManage')))); };
    const pick = (on: boolean, label: string, set: Partial<LibViewPrefs>, cls = '') => h('button', { type: 'button', class: 'chip ' + cls + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: () => { setLibView(set); fill(); draw(); } }, label);
    sh.body.append(box);
    sh.actions.append(h('button', { type: 'button', class: 'btn tonal lib-reset', onclick: () => { setLibView({ ...LIB_DEFAULT }); fill(); draw(); } }, t('reset')), h('button', { type: 'button', class: 'btn primary lib-done', onclick: () => sh.close() }, t('libDone')));
    fill();
  };
  const draw = () => {
    if (!o.live()) return;
    let v = libView(); if (v.col && !C.collectionOf(v.col)) v = setLibView({ col: '' });
    const on = active(v); const sortName = SORTS().find(([k]) => k === v.sort)?.[1] ?? '';
    bar.replaceChildren(
      h('div', { class: 'lib-top' },
        h('button', { type: 'button', class: 'btn tonal lib-sf', 'aria-haspopup': 'dialog', onclick: (e: Event) => sheet(e) }, icon('filter'), h('span', null, t('libSortFilter')), on.length ? h('span', { class: 'lib-badge', 'aria-label': t('libActiveN', { n: localDigits(on.length) }) }, localDigits(on.length)) : null),
        h('span', { class: 'lib-sorted', dir: 'auto' }, icon('sort'), t('libSortedBy', { s: sortName }))),
      ...(on.length ? [h('div', { class: 'lib-active', role: 'group', 'aria-label': t('libFilters') }, ...on.map((f) => h('button', { type: 'button', class: 'chip on lib-active-chip', 'aria-label': t('libRemoveFilter', { name: `\u2068${f.label}\u2069` }), onclick: () => { setLibView(f.off); draw(); } }, h('span', { dir: 'auto' }, f.label), icon('close'))))] : []));
    // (A phone: the collections chosen for the library as rows over the titles, when no collection is picked.)
    cols.replaceChildren(...(!isPc() && !v.col ? C.collections().filter((c) => c.home && c.items.length).map((c) => h('section', { class: 'lib-col-row', 'data-col': c.id },
      h('div', { class: 'lib-col-head' }, h('h3', { class: 'lib-h grow', dir: 'auto' }, c.name), iconButton('pen', t('colManage'), () => collectionsSheet(draw)), h('button', { type: 'button', class: 'btn text small', onclick: () => { setLibView({ col: c.id }); draw(); } }, t('seeAll'))),
      h('div', { class: 'cont-row lib-col-cards' }, ...c.items.slice(0, 12).map((x) => cardOf({ kind: x.kind, id: x.id, type: x.type ?? 'series', name: x.name, poster: x.poster, year: x.year, rating: x.rating, added: x.added }))))) : []));
    const all = items(v); const shown = libShown(all, v, { watched: (x) => x.kind === 'tv' && watchedIds.has(x.id), q: o.bar?.input.value });
    gridBox.replaceChildren(shown.length ? h('div', { class: 'anime-grid kc-grid lib-grid' }, ...shown.map(cardOf))
      : h('div', { class: 'empty' }, h('div', { class: 'glyph' }, icon('bookmark')), h('p', null, all.length ? t('tvNoMatchFilters') : v.col ? t('colEmpty') : t('tvWatchlistEmpty'))));
  };
  if (o.bar) { o.bar.hooks.input = draw; o.bar.hooks.submit = draw; o.bar.input.placeholder = t('libSearchHint'); o.bar.input.setAttribute('aria-label', t('libSearchHint')); }
  const off = C.onCollections(() => draw());
  draw();
  return () => { off(); if (o.bar) { o.bar.input.placeholder = t('homeSearchHint'); o.bar.input.setAttribute('aria-label', t('homeSearchHint')); } };
}
