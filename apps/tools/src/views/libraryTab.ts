// The TV & Movies library (the watchlist): in the order chosen (when added, title, year, rating), kept to a type, to
// watched or not, or to one collection — remembered per profile —; the collections themselves (a phone shows those
// chosen as rows above the titles; a computer shows them on its home). One search field only: on a computer the
// toolbar's field filters the library while it is open; a phone has its Search tab. Over it: the watchlist or the
// History (views/libraryHistory.ts), and the featured titles of the pane open (views/libraryHero.ts); in the order
// «when added», the watchlist cut by date (Today, This week, This month, each year) or one list.
import { h, icon, iconButton, openSheet } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { navigate } from '../router';
import type { SearchHooks } from '../ui/homeRows';
import { watchlist, seen } from '../tv/library';
import type { TvKind } from '../tv/cinemeta';
import * as C from '../library/collections';
import * as Q from '../library/queue';
import { libView, setLibView, libShown, LIB_DEFAULT, type LibItem, type LibViewPrefs } from '../library/libView';
import { collectionsSheet, withMenu, titleHrefOf } from './libraryUi';
import { oneLine } from '../ui/phoneHeader';
import { groupByDate, countByType, histPrefs, setHistPrefs } from '../library/history';

type Card = (m: { id: string; type: TvKind; name: string; poster?: string; year?: string; imdbRating?: string }, extra?: HTMLElement | null) => HTMLElement;
interface Item extends LibItem { kind: 'tv' | 'anime'; poster?: string }
const isPc = (): boolean => document.documentElement.classList.contains('pc');

export function libraryTab(body: HTMLElement, o: { live: () => boolean; bar: { input: HTMLInputElement; hooks: SearchHooks } | null; card: Card }): () => void {
  const bar = h('div', { class: 'lib-bar', role: 'toolbar', 'aria-label': t('libFilters') });
  const cols = h('div', { class: 'lib-cols' }); const gridBox = h('div', { class: 'lib-grid-box' });
  // (The profile's own ratings and its year in review, a tap away from its library: views/ratingsUi.ts, views/wrapped.ts.)
  // (On the panes' own line: before «Featured» on a computer, at its end on a phone, where the line scrolls sideways.)
  const more = [
    h('button', { type: 'button', class: 'chip lib-ratings-btn', onclick: () => void import('./ratingsUi').then((m) => m.ratingsSheet()) }, icon('star'), t('ratingsMine')),
    h('button', { type: 'button', class: 'chip lib-wrapped-btn', onclick: () => void import('./wrapped').then((m) => m.wrappedSheet()) }, icon('calendar'), t('wrappedTitle'))];
  const panes = oneLine(h('div', { class: 'lib-panes' })); const heroBox = h('div', { class: 'lib-hero-box', hidden: true });
  const wlBox = h('div', { class: 'lib-wl' }, bar, cols, gridBox); const histBox = h('div', { class: 'lib-hist', hidden: true });
  body.append(panes, heroBox, wlBox, histBox);
  let heroOf: ((box: HTMLElement, src: import('./libraryHero').FeatSrc[], pane: string, live: () => boolean) => void) | null = null;
  /** The featured titles of the pane open (off: none). */
  const feed = (src: import('./libraryHero').FeatSrc[], pane: string) => {
    if (!histPrefs().hero || src.length < 2) { heroBox.replaceChildren(); heroBox.hidden = true; return; }
    if (heroOf) { heroOf(heroBox, src, pane, () => o.live() && histPrefs().pane === pane); return; }
    void import('./libraryHero').then((m) => { heroOf = m.libraryHero; if (o.live() && histPrefs().pane === pane) feed(src, pane); });
  };
  let hist: { draw: () => void } | null = null;
  const seg = (label: string, cls: string, opts: [string, string, boolean, () => void, string?][]) => h('div', { class: 'segmented lib-seg ' + cls, role: 'group', 'aria-label': label }, ...opts.map(([k, l, on, run, ic]) => h('button', { type: 'button', 'data-k': k, 'aria-pressed': String(on), onclick: run }, ic ? icon(ic) : null, l)));
  const drawPanes = () => { const p = histPrefs(); panes.replaceChildren(
    seg(t('libPanes'), 'lib-pane', [['watchlist', t('libWatchlist'), p.pane === 'watchlist', () => { setHistPrefs({ pane: 'watchlist' }); drawAll(); }, 'bookmark'], ['history', t('libPaneHistory'), p.pane === 'history', () => { setHistPrefs({ pane: 'history' }); drawAll(); }, 'history']]), ...(isPc() ? more : []),
    h('button', { type: 'button', class: 'chip lib-feat' + (p.hero ? ' on' : ''), 'aria-pressed': String(p.hero), title: t('libFeaturedHint'), onclick: () => { setHistPrefs({ hero: !histPrefs().hero }); drawAll(); } }, icon(p.hero ? 'eye' : 'eyeOff'), t('libFeatured')), ...(isPc() ? [] : more)); };
  /** The pane open drawn again (the words typed, a pane chosen). */
  const drawAll = () => {
    if (!o.live()) return; drawPanes(); const p = histPrefs();
    wlBox.hidden = p.pane !== 'watchlist'; histBox.hidden = p.pane !== 'history';
    if (p.pane === 'watchlist') { draw(); return; }
    if (hist) { hist.draw(); return; }
    void import('./libraryHistory').then((m) => { if (!o.live() || hist) return; hist = m.historyPane(histBox, { live: () => o.live() && histPrefs().pane === 'history', q: () => o.bar?.input.value ?? '', card: o.card, hero: (src) => feed(src, 'history') }); });
  };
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
      group(t('libType'), (() => { const n = countByType(items(v)); return [pick(v.type === 'all', t('tvAll'), { type: 'all' }, '', n.all), pick(v.type === 'series', t('tvSeriesPl'), { type: 'series' }, '', n.series), pick(v.type === 'movie', t('tvFilmsPl'), { type: 'movie' }, '', n.movie)]; })()),
      ...(v.sort === 'recent' && !isPc() ? [group(t('libGrouping'), [flatPick(false, t('libGrouped')), flatPick(true, t('libOneList'))])] : []),
      group(t('libState'), [pick(v.watched === 'all', t('libAnyState'), { watched: 'all' }), pick(v.watched === 'watched', t('libWatched'), { watched: 'watched' }), pick(v.watched === 'unwatched', t('libUnwatched'), { watched: 'unwatched' })]),
      group(t('colTitle'), [pick(!v.col, t('libWatchlist'), { col: '' }), ...C.collections().map((c) => pick(v.col === c.id, c.name, { col: c.id }, 'lib-col-chip'))],
        h('button', { type: 'button', class: 'btn text small lib-col-edit', onclick: () => collectionsSheet(() => { fill(); draw(); }) }, icon('pen'), t('colManage')))); };
    const flatPick = (flat: boolean, label: string) => h('button', { type: 'button', class: 'chip lib-flat-chip' + (histPrefs().flatLib === flat ? ' on' : ''), 'data-k': flat ? 'flat' : 'grouped', 'aria-pressed': String(histPrefs().flatLib === flat), onclick: () => { setHistPrefs({ flatLib: flat }); fill(); draw(); } }, label);
    const pick = (on: boolean, label: string, set: Partial<LibViewPrefs>, cls = '', count?: number) => h('button', { type: 'button', class: 'chip ' + cls + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: () => { setLibView(set); fill(); draw(); } }, h('span', null, label), count !== undefined ? h('span', { class: 'lib-count' }, localDigits(count)) : null);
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
        h('span', { class: 'lib-sorted', dir: 'auto' }, icon('sort'), t('libSortedBy', { s: sortName })),
        // (In the order «when added»: cut by date, or one list — a computer's bar; a phone keeps its bar one row: in the sheet.)
        // (The end of the bar, a cluster of its own: the grouping and the play queue — not a pair with «Sort and filter».)
        h('span', { class: 'lib-end' }, v.sort === 'recent' && isPc() ? seg(t('libGrouping'), 'lib-flat', [['grouped', t('libGrouped'), !histPrefs().flatLib, () => { setHistPrefs({ flatLib: false }); draw(); }], ['flat', t('libOneList'), histPrefs().flatLib, () => { setHistPrefs({ flatLib: true }); draw(); }]]) : null,
        // (The play queue — views/queueSheet.ts —, with how many wait in it.)
        h('button', { type: 'button', class: 'btn tonal lib-queue', 'aria-haspopup': 'dialog', onclick: () => void import('./queueSheet').then((X) => X.queueSheet()) }, icon('list'), h('span', null, Q.queue().length ? t('queueN', { n: localDigits(Q.queue().length) }) : t('queueTitle'))))),
      ...(on.length ? [h('div', { class: 'lib-active', role: 'group', 'aria-label': t('libFilters') }, ...on.map((f) => h('button', { type: 'button', class: 'chip on lib-active-chip', 'aria-label': t('libRemoveFilter', { name: `\u2068${f.label}\u2069` }), onclick: () => { setLibView(f.off); draw(); } }, h('span', { dir: 'auto' }, f.label), icon('close'))))] : []));
    // (A phone: the collections chosen for the library as rows over the titles, when no collection is picked.)
    cols.replaceChildren(...(!isPc() && !v.col ? C.collections().filter((c) => c.home && c.items.length).map((c) => h('section', { class: 'lib-col-row', 'data-col': c.id },
      h('div', { class: 'lib-col-head' }, h('h3', { class: 'lib-h grow', dir: 'auto' }, c.name), iconButton('pen', t('colManage'), () => collectionsSheet(draw)), h('button', { type: 'button', class: 'btn text small', onclick: () => { setLibView({ col: c.id }); draw(); } }, t('seeAll'))),
      h('div', { class: 'cont-row lib-col-cards' }, ...c.items.slice(0, 12).map((x) => cardOf({ kind: x.kind, id: x.id, type: x.type ?? 'series', name: x.name, poster: x.poster, year: x.year, rating: x.rating, added: x.added }))))) : []));
    const all = items(v); const shown = libShown(all, v, { watched: (x) => x.kind === 'tv' && watchedIds.has(x.id), q: o.bar?.input.value });
    feed(shown.map((x) => ({ kind: x.kind, id: x.id, type: x.type, name: x.name, poster: x.poster, year: x.year, href: titleHrefOf(x) })), 'watchlist');
    const grid = (xs: Item[]) => h('div', { class: 'anime-grid kc-grid lib-grid' }, ...xs.map(cardOf));
    gridBox.replaceChildren(shown.length ? (v.sort === 'recent' && !histPrefs().flatLib ? h('div', { class: 'lib-dated' }, ...groupByDate(shown, (x) => x.added).map((g) => h('section', { class: 'hist-group', 'data-b': g.b },
      h('h3', { class: 'lib-h hist-h' }, h('span', null, g.b === 'today' ? t('histToday') : g.b === 'week' ? t('histWeek') : g.b === 'month' ? t('histMonth') : g.b === 'year' ? localDigits(String(g.year)) : t('histNoDate')), h('span', { class: 'lib-count' }, localDigits(g.items.length))), grid(g.items)))) : grid(shown))
      : h('div', { class: 'empty' }, h('div', { class: 'glyph' }, icon('bookmark')), ...(all.length || v.col ? [h('p', null, all.length ? t('tvNoMatchFilters') : t('colEmpty'))] : [h('h2', null, t('libEmptyTitle')), h('p', null, t(isPc() ? 'tvWatchlistEmpty' : 'tvWatchlistEmptyTap'))]),
        all.length && !on.length ? null : h('div', { class: 'actions' }, on.length ? h('button', { type: 'button', class: 'btn tonal', 'data-act': 'clear-filters', onclick: () => { setLibView({ ...LIB_DEFAULT, sort: v.sort }); draw(); } }, icon('close'), t('clearFilters')) : h('button', { type: 'button', class: 'btn primary', 'data-act': 'discover', onclick: () => navigate('/tv?tab=discover') }, icon('star'), t('tvDiscover')))));
  };
  if (o.bar) { o.bar.hooks.input = drawAll; o.bar.hooks.submit = drawAll; o.bar.input.placeholder = t('libSearchHint'); o.bar.input.setAttribute('aria-label', t('libSearchHint')); }
  const off = C.onCollections(() => drawAll()); const offQ = Q.onQueue(() => drawAll());
  drawAll();
  return () => { off(); offQ(); if (o.bar) { o.bar.input.placeholder = t('homeSearchHint'); o.bar.input.setAttribute('aria-label', t('homeSearchHint')); } };
}
