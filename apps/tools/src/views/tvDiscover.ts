// The TV & Movies tab's «Discover» page: a hero of what is popular (each title's own wide picture and logo), continue
// watching (how much of an episode or a film is left, the next episode once it is out), the popular series and films
// ranked, the best rated, what came out this year, and the genres as picture tiles that open «Browse» on them.
import { handsOn, slipIn } from '../ui/slipIn';
import { h, icon, iconButton } from '../ui/dom';
import { getSettings, updateSettings } from '../settings';
import { offerUndo } from '../ui/undo';
import { t, localDigits, countMinutes } from '../i18n';
import { yearsOf } from '../ui/cards';
import { navigate } from '../router';
import * as cm from '../tv/cinemeta';
import type { TvMeta, TvKind } from '../tv/cinemeta';
import { watchingIds, lastSeen, isSeen, seen, watchlist, toggleWatchlist } from '../tv/library';
import { hero, rail, poster, tile, continueCard, hueOf } from '../ui/discover';
import { heroApi, pickHeroItems, isUnreleased, hideUnreleased, type HeroItem } from '../ui/homeHero';
import { rowKeys, scrubber, catTile, goToRow, type CatTile } from '../ui/homeRows';
import { streamLinkRow } from './cardActions';
import { withMenu, applyHomeLayout, collectionRows, customizeButton, homeLayoutSheet, type HomeRow, type MenuRow } from './libraryUi';
import { cwEntries, removeFromCw, setCw, cwPrefs } from '../library/continueWatching';
import { newEpisodesFor, newBadge, newSince, nextOf, resurfaces, untilText, type NewEp } from '../library/cwMore';
import { framesFor } from '../library/cwFrames';
import { newEpisodesRow } from './newEpisodes';
import { offerUndo as undoOffer } from '../ui/undo';
import { layout, isRanked, heroRowsOf, arrange, isHidden } from '../library/homeLayout';
import { dedupeRows } from '../ui/rowDedupe';
import { leftOut, enough, noteSeries, placesOf, whenBack, hideSeenOn, MIN_LEFT } from '../library/hideSeen';
import { withoutAnime, detect as detectAnime } from '../tv/animeHide';
import { tvKept } from '../library/tagsOut';
import { tvGenreName } from '../tv/genres';
export { tvGenreName };
import { genreLog } from '../tv/alerts';
import { pickedForYou, hasTrackers } from '../tv/extras';
import { tastePicks } from '../tv/tastePicks';
import { netReason } from '../ui/netReason';
import { customCover, ownLater } from '../anime/covers';
import { few } from '../ui/panelLoad';

const isPc = () => document.documentElement.classList.contains('pc');
const PREF_KEY = 'kt.tv.discover'; const ART_KEY = 'kt.tv.art';
const open = (m: { type: TvKind; id: string; addon?: string; addonType?: string }) => () => navigate(cm.titleHref(m));
const kindName = (m: TvMeta) => (m.type === 'movie' ? t('tvFilm') : t('tvSeries'));
const overlayOf = (m: TvMeta) => [kindName(m), m.imdbRating ? `★ ${localDigits(m.imdbRating)}` : ''].filter(Boolean).join(' • ');
// (A computer's card menu can make the title's wide picture the app's background: views/cardBackdrop.ts.)
const backdropRow = (m: TvMeta): MenuRow[] => (isPc() && m.background ? [{ icon: 'images', label: t('hlSetBackdrop'), run: () => void import('./cardBackdrop').then((x) => x.useAsBackdrop(m.background!, m.name)) }] : []);
// (A picture of the person's own stands for the title here too, as an anime's does.)
const owned = (el: HTMLElement, id: string): HTMLElement => { ownLater(id, el.querySelector('.kc-pic')); return el; };
const card = (m: TvMeta, badge?: string, rank = false) => withMenu(owned(poster({ key: m.id, shape: 'landscape', backdrop: customCover(m.id) ? undefined : m.background, logo: m.logo, image: customCover(m.id) ?? m.poster, title: m.name, sub: yearsOf(m), badge, badgeKind: rank ? 'rank' : 'plain', overlay: overlayOf(m), watched: isSeen(m.id), onClick: open(m) }), m.id), { kind: 'tv', id: m.id, type: m.type, name: m.name, poster: m.poster, year: m.releaseInfo ?? m.year, rating: m.imdbRating }, () => backdropRow(m));
const unreleased = (m: TvMeta) => isUnreleased(m.released, m.releaseInfo);
/** What a home row shows of a catalogue: «Hide unreleased» applied. */
const visible = (ms: TvMeta[]) => tvKept(withoutAnime(hideUnreleased() ? ms.filter((m) => !unreleased(m)) : ms));
/** A title as the hero shows it. */
/** A catalogue's run time («52 min», «1h 52min») in the app's language; anything else stays as the data has it. */
export function runtimeName(r: string | undefined, short = false): string {
  if (!r) return ''; const m = /^\s*(?:(\d+)\s*h(?:ours?|r)?)?\s*(?:(\d+)\s*(?:min(?:ute)?s?|m))?\s*$/i.exec(r); if (!m || (!m[1] && !m[2])) return r;
  const mins = (m[1] ? Number(m[1]) * 60 : 0) + (m[2] ? Number(m[2]) : 0); return short ? t('minShort', { n: localDigits(mins) }) : countMinutes(mins);
}
/** A series' status in the app's language when the app has the word; otherwise as the data has it. */
export function statusName(s: string): string {
  const k = s.trim().toLowerCase(); if (/^(continuing|returning series|ongoing|in production)$/.test(k)) return t('dcOngoing'); if (/^(ended|finished|canceled|cancelled|completed)$/.test(k)) return t('dcFinished'); return s;
}
function heroItem(m: TvMeta): HeroItem {
  const status = m.type === 'series' && m.status ? statusName(m.status) : '';
  return { key: m.id, image: m.background, fallbacks: [m.poster], logo: m.logo, title: m.name, onClick: open(m), play: { run: open(m) },
    facts: [kindName(m), ...m.genres.slice(0, 2).map(tvGenreName), runtimeName(m.runtime), yearsOf(m)].filter(Boolean),
    chips: [...(status ? [{ text: status, kind: 'status' as const }] : []), ...(m.imdbRating ? [{ text: localDigits(m.imdbRating), kind: 'rating' as const }] : [])],
    text: m.description?.replace(/\s+/g, ' ').slice(0, 400),
    list: { on: watchlist().some((w) => w.id === m.id), run: () => (watchlist().some((w) => w.id === m.id) ? true : toggleWatchlist(m)) } };
}

/** The Discover page drawn into `body`; what it answers lets go of what it watches (the genre tiles' observer). */
export function tvDiscover(body: HTMLElement, o: { live: () => boolean; browse: (p: { type: TvKind; cat: cm.Catalog; genre: string }) => void }): () => void {
  // («Hide what I have watched»: what this drawing of the page leaves out — library/hideSeen.ts. A catalogue left short
  // by it gives its next pages too.)
  let done = leftOut('tv'); const left = (ms: TvMeta[]) => visible(ms).filter((m) => !done(m));
  const titlesOf = async (type: TvKind, cat: cm.Catalog, genre?: string): Promise<{ metas: TvMeta[] }> => {
    let r = await cm.catalog(type, cat, genre); let skip = r.metas.length;
    return { metas: await enough(r.metas, left, async () => { if (!r.more) return []; r = await cm.catalog(type, cat, genre, skip); skip += r.metas.length; return r.metas; }) };
  };
  const heroBox = h('div', { class: 'dc-hero-box' }, hero([]));
  const top = heroBox;
  const cont = rail(t('continueWatching'), 'history', { kind: 'cont', count: 3 }); cont.el.hidden = true; let drawCont = (): void => undefined;
  const newEps = newEpisodesRow();
  const year = String(new Date().getFullYear());
  const rows: { r: ReturnType<typeof rail>; type: TvKind; cat: cm.Catalog; genre?: string; rank?: boolean; key: string; ic: string }[] = [
    { r: rail(t('tvPopularSeries'), 'tv', { kind: 'land', seeAll: () => o.browse({ type: 'series', cat: 'top', genre: '' }) }), type: 'series', cat: 'top', rank: true, key: 'series:top', ic: 'tv' },
    { r: rail(t('tvPopularFilms'), 'film', { kind: 'land', seeAll: () => o.browse({ type: 'movie', cat: 'top', genre: '' }) }), type: 'movie', cat: 'top', rank: true, key: 'movie:top', ic: 'film' },
    { r: rail(t('tvNewSeries', { y: localDigits(year) }), 'calendar', { kind: 'land', seeAll: () => o.browse({ type: 'series', cat: 'year', genre: year }) }), type: 'series', cat: 'year', genre: year, key: 'series:year', ic: 'calendar' },
    { r: rail(t('tvNewFilms', { y: localDigits(year) }), 'calendar', { kind: 'land', seeAll: () => o.browse({ type: 'movie', cat: 'year', genre: year }) }), type: 'movie', cat: 'year', genre: year, key: 'movie:year', ic: 'calendar' },
    { r: rail(t('tvTopSeries'), 'star', { kind: 'land', seeAll: () => o.browse({ type: 'series', cat: 'imdbRating', genre: '' }) }), type: 'series', cat: 'imdbRating', key: 'series:rated', ic: 'star' },
    { r: rail(t('tvTopFilms'), 'star', { kind: 'land', seeAll: () => o.browse({ type: 'movie', cat: 'imdbRating', genre: '' }) }), type: 'movie', cat: 'imdbRating', key: 'movie:rated', ic: 'star' },
  ];
  const genres = rail(t('dcGenres'), 'grid', { kind: 'tile' });
  // (A computer's extra: «Browse by genre» as chips that open Browse filtered. Phone and computer: «Picked for you» — from
  // the genres this profile watched and those it picked at the first start (ui/onboard.ts), among the titles the rows
  // above already hold; hidden until there is history or a pick.)
  const genreChips = h('section', { class: 'dc-rail p14-genre', 'aria-label': t('browseByGenre') }, h('div', { class: 'dc-head' }, h('span', { class: 'dc-head-ic' }, icon('grid')), h('h3', { class: 'dc-title' }, t('browseByGenre'))),
    h('div', { class: 'p14-genre-row' }, ...cm.GENRES.movie.map((g) => h('button', { type: 'button', class: 'chip', 'data-genre': g, onclick: () => o.browse({ type: browseType(), cat: 'top', genre: g }) }, tvGenreName(g)))));
  const picked = rail(t('pickedForYou'), 'star', { kind: 'land', count: 0 }); picked.el.hidden = true; /* (hidden until it has cards: no placeholders in it) */ picked.el.dataset.row = 'picked'; picked.row.classList.remove('dc-k-land'); // (a landscape row only once it holds cards: the rows above it stay the first)
  const anim = rail(t('tvAnimation'), 'playCircle', { kind: 'land', seeAll: () => o.browse({ type: 'movie', cat: 'top', genre: 'Animation' }) });
  // (The film lists shipped with the app, a tile each — views/filmLists.ts, fetched when the row is drawn.)
  const lists = rail(t('flRow'), 'list', { kind: 'tile' }); lists.row.classList.add('fl-row');
  void import('./filmLists').then((m) => { if (o.live()) lists.fill(m.listTiles()); });
  // (The first row of big tiles: the catalogues — each goes to its row —, then the genres.)
  const cats = rail(t('homeCatalogues'), 'apps', { kind: 'square', count: 6 }); cats.row.classList.add('dc-k-cat');
  const catTiles: CatTile[] = [...rows.map((x) => ({ label: x.r.el.getAttribute('aria-label') ?? '', icon: x.ic, row: x.key, onClick: () => goToRow(x.r.el) })), { label: t('tvAnimation'), icon: 'playCircle', row: 'anim', onClick: () => goToRow(anim.el) }];
  const genreTiles: CatTile[] = cm.GENRES.movie.slice(0, 8).map((g) => ({ label: tvGenreName(g), icon: 'grid', sub: t('dcGenres'), onClick: () => o.browse({ type: browseType(), cat: 'top', genre: g }) }));
  const drawCats = (more: CatTile[] = []) => cats.fill([...catTiles, ...more, ...genreTiles].map(catTile));
  drawCats();
  body.append(top, cont.el, newEps.el, picked.el, rows[0].r.el, ...(isPc() ? [cats.el, genreChips] : []), rows[1].r.el, genres.el, rows[2].r.el, rows[3].r.el, anim.el, lists.el, rows[4].r.el, rows[5].r.el);
  body.classList.add('dc-page'); body.closest('.view')?.classList.add('dc-home');
  if (isPc()) rowKeys(body); const stopScrub = scrubber(body);
  // ---- the profile's layout (a computer): the rows' order and which show, the hero, the density; its collections as rows
  // (In the page's own order: the defaults of the layout.)
  const rowOf = (i: number): HomeRow => ({ key: rows[i].key, el: rows[i].r.el, label: rows[i].r.el.getAttribute('aria-label') ?? rows[i].key });
  const homeRows: HomeRow[] = [{ key: 'cont', el: cont.el, label: t('continueWatching') }, { key: 'newEps', el: newEps.el, label: t('neTitle') }, { key: 'picked', el: picked.el, label: t('pickedForYou') }, rowOf(0), ...(isPc() ? [{ key: 'cats', el: cats.el, label: t('homeCatalogues') }, { key: 'genrechips', el: genreChips, label: t('browseByGenre') }] : []), rowOf(1), { key: 'genres', el: genres.el, label: t('dcGenres') },
    rowOf(2), rowOf(3), { key: 'anim', el: anim.el, label: t('tvAnimation') }, { key: 'lists', el: lists.el, label: t('flRow') }, rowOf(4), rowOf(5)];
  let heroPick: TvMeta[] = []; let heroSpot = layout().spotlight; const heroKnown = new Map<string, TvMeta>();
  // (The rows of titles: each asks its catalogue; the profile can give each the Top-10 numerals and choose which feed the hero.)
  type TitleRow = { key: string; r: ReturnType<typeof rail>; ask: () => Promise<{ metas: TvMeta[] }>; ranked: boolean };
  const titleRows: TitleRow[] = [...rows.map((x) => ({ key: x.key, r: x.r, ask: () => titlesOf(x.type, x.cat, x.genre), ranked: !!x.rank })), { key: 'anim', r: anim, ask: () => titlesOf('movie', 'top', 'Animation'), ranked: false }];
  const rankedOf = (x: TitleRow) => isRanked('tv', x.key, x.ranked);
  const chosen = heroRowsOf('tv', titleRows.map((x) => x.key)); const heroKeys = chosen.length ? chosen : [rows[0].key, rows[1].key];
  let heroCats: { key: string; items: TvMeta[] }[] = []; let heroIds = new Set<string>();
  const pickHero = () => {
    heroPick = pickHeroItems(heroCats.map((c) => ({ key: c.key, items: tvKept(withoutAnime(c.items)).filter((m) => !done(m)) })), { id: (x) => x.id, art: (x) => !!x.background, unreleased, ...(chosen.length ? { source: chosen } : {}) });
    heroIds = new Set(layout().hero ? (layout().spotlight ? heroPick : heroPick.slice(0, 1)).map((x) => x.id) : []);
  };
  // (The spotlight on: the hero turns through the titles and follows the rows; off: the first title alone.)
  const renderHero = () => {
    const items = layout().spotlight ? heroPick : heroPick.slice(0, 1);
    const el = hero(items.map(heroItem), { itemFor: (k) => { const x = heroKnown.get(k); return x ? heroItem(x) : null; } });
    heroBox.replaceChildren(el); if (!items.length) heroBox.replaceChildren();
    const api = heroApi(el); if (api && layout().spotlight) for (const k of heroKeys) { const x = titleRows.find((y) => y.key === k); if (x) api.follow(x.r.row); }
  };
  // ---- the rows without repeats (ui/rowDedupe.ts): in the page's order each row claims its titles, the hero's stay out
  // of the rows below it; a ranked row keeps its whole list. Drawn again as each catalogue comes.
  const known = new Map<string, TvMeta>(); const got = new Map<string, TvMeta[]>();
  const drawRows = () => {
    if (!o.live()) return;
    const order = arrange('tv', homeRows.map((r) => r.key), 'cont');
    const list = titleRows.filter((x) => got.has(x.key)).sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
    const ded = dedupeRows(list.filter((x) => !(isPc() && isHidden('tv', x.key))).map((x) => ({ key: x.key, items: left(got.get(x.key)!), keep: rankedOf(x) })), (m) => m.id, heroIds);
    let face = false;
    for (const x of list) {
      const ms = (ded.get(x.key) ?? left(got.get(x.key)!)).slice(0, 24); const rk = rankedOf(x); const at = placesOf(visible(got.get(x.key)!)); x.r.el.classList.toggle('dc-ranked', rk); face ||= rk;
      x.r.fill(ms.map((m) => { const i = at.get(m.id) ?? 0; return card(m, rk ? `#${localDigits(i + 1)}` : undefined, rk && i < 3); }));
    }
    // (Harbor's movie and series Top 10: the rank numbers in its rank face, --font-rank — fetched once, the app's font meanwhile.)
    if (face) void import('../theme/displayFaces').then((m) => m.ensureFace('rank'));
  };
  // (Rows moved, hidden or shown: the rows claim their titles again in the new order — a hidden row claims none.)
  let rowsSig = '';
  const layoutNow = () => {
    applyHomeLayout(body, 'tv', heroBox, homeRows, 'cont'); const rs = JSON.stringify([arrange('tv', homeRows.map((r) => r.key), 'cont'), layout().hidden.tv ?? []]); const had = rowsSig; rowsSig = rs;
    if (layout().spotlight !== heroSpot) { heroSpot = layout().spotlight; if (heroPick.length) { renderHero(); pickHero(); drawRows(); } } else if (had && had !== rs && got.size) drawRows();
  };
  layoutNow();
  // (The profile's Trakt and Simkl rows — views/trackRails.ts —, only when a service's application values are here.)
  if (hasTrackers()) void import('./trackRails').then((x) => { const tr = x.trackRows(o.live, (m) => done(m)); if (!o.live() || !tr.length) return; const at = homeRows.findIndex((r) => r.key === 'cont') + 1; homeRows.splice(at, 0, ...tr); [...tr].reverse().forEach((r) => cont.el.after(r.el)); layoutNow(); });
  void collectionRows().then((cr) => { if (!o.live() || !cr.length) return; const at = homeRows.findIndex((r) => r.key === 'cont') + 1; homeRows.splice(at, 0, ...cr); cr.forEach((r) => cont.el.after(r.el)); layoutNow(); });

  const drawPicked = () => {
    if (!o.live()) return;
    const log = genreLog(); const watchedIds = new Set([...Object.keys(seen()).map((k) => k.split(':')[0]), ...watchlist().map((w) => w.id)]);
    const taste = Object.entries(log).filter(([id]) => watchedIds.has(id)).map(([, genres]) => ({ genres }));
    const list = pickedForYou(taste, visible([...known.values()]), watchedIds, 20, tastePicks());
    if (list.length) { picked.row.classList.add('dc-k-land'); picked.fill(list.map((m) => card(m))); } else { picked.row.classList.remove('dc-k-land'); picked.el.hidden = true; }
  };
  // (Keeping anime out: an animated title that does not say where it is from has its page asked; the rows drawn again
  // when one turns out to be anime — tv/animeHide.ts.)
  const findAnime = (ms: TvMeta[]) => void detectAnime(ms, (type, id) => cm.meta(type, id, { keep: false }), () => { if (!o.live()) return; pickHero(); if (heroPick.length) renderHero(); drawRows(); drawPicked(); });
  // ---- the hero: from the rows the profile chose to feed it (by default the popular series and films), following them
  let heroAsked = false;
  void Promise.all(heroKeys.map((k) => titleRows.find((x) => x.key === k)!.ask().then((r) => ({ key: k, items: r.metas }), () => null))).then((all) => {
    // (Of what came: one catalogue failing does not take the hero away from the other.)
    if (!o.live()) return; heroAsked = true; const cats = all.filter((x): x is { key: string; items: TvMeta[] } => !!x); for (const c of cats) for (const x of c.items) { known.set(x.id, x); heroKnown.set(x.id, x); }
    // (The hero already there from the kept rows, and nothing new in it: left as it is.)
    const was = heroPick.map((x) => x.id).join(); heroCats = cats; pickHero(); const same = !!was && was === heroPick.map((x) => x.id).join() && heroSpot === layout().spotlight;
    heroSpot = layout().spotlight; if (!same) renderHero(); drawPicked(); drawRows();
  }).catch(() => { if (o.live()) heroBox.replaceChildren(); });
  // (Each row asks for itself, and asks again — «Retry», or the connection coming back — through its own `reload`.)
  const came = (x: TitleRow, r: { metas: TvMeta[] }): void => {
    if (!o.live()) return; for (const m of r.metas) known.set(m.id, m); got.set(x.key, r.metas);
    // (A row of the hero's that failed before and came now: its titles in the hero too.)
    if (heroAsked && heroKeys.includes(x.key) && !heroCats.some((c) => c.key === x.key)) { for (const m of r.metas) heroKnown.set(m.id, m); heroCats = [...heroCats, { key: x.key, items: r.metas }]; pickHero(); renderHero(); }
    drawPicked(); drawRows(); findAnime(r.metas);
  };
  for (const x of titleRows) {
    if (rankedOf(x)) x.r.el.classList.add('dc-ranked');
    const ask = () => void x.ask().then((r) => came(x, r))
      .catch((e) => { if (!o.live()) return; if (x.key === 'anim') x.r.el.hidden = true; else x.r.fail(netReason(e), e); });
    x.r.reload = ask; ask();
    // (The row as it was last time, at once — after a restart and with no connection too —, until its catalogue answers.)
    const from = rows.find((r) => r.key === x.key) ?? { type: 'movie' as const, cat: 'top' as const, genre: 'Animation' };
    void cm.keptCatalog(from.type, from.cat, from.genre).then((ms) => { if (!ms?.length || !o.live() || got.has(x.key)) return; got.set(x.key, ms); for (const m of ms) known.set(m.id, m);
      if (!heroAsked && heroKeys.includes(x.key)) { for (const m of ms) heroKnown.set(m.id, m); heroCats = [...heroCats, { key: x.key, items: ms }]; if (heroCats.length === heroKeys.length) { pickHero(); renderHero(); } }
      drawPicked(); drawRows(); });
  }
  // (Come back to with one of its titles finished meanwhile: the rows filled again in place, the hero only when its own
  // titles change — else it keeps the slide it is on —; a row left short has more asked for, and stays when none comes.)
  const stopBack = whenBack('tv', body, () => {
    if (!o.live()) return; done = leftOut('tv'); const was = heroPick.map((m) => m.id).join(); pickHero(); if (heroAsked && heroPick.map((m) => m.id).join() !== was) renderHero(); drawPicked(); drawRows();
    if (hideSeenOn()) for (const x of titleRows) if (got.has(x.key) && left(got.get(x.key)!).length < MIN_LEFT) void x.ask().then((r) => came(x, r)).catch(() => undefined);
  });
  // ---- «Surprise me» (views/surprise.ts): a title picked at random among the popular ones the profile has not got yet
  const surprise = h('div', { class: 'dc-surprise-box' }); void import('./surprise').then((m) => { if (o.live()) surprise.replaceChildren(m.tvSurprise({ hide: (ms) => visible(ms) })); });
  rows[1].r.el.after(surprise); homeRows.splice(homeRows.findIndex((r) => r.key === rows[1].key) + 1, 0, { key: 'surprise', el: surprise, label: t('hlSurprise') }); layoutNow();
  // («How long do you have?», views/tonight.ts: once the page has settled.)
  const hands = handsOn(); setTimeout(() => { if (!o.live()) { hands(); return; } void import('./tonight').then((m) => m.tonightRow('tv', o)).then((r) => { const used = hands(); if (!r || !o.live()) return; slipIn(cont.el, r.el, used, o.live, () => { homeRows.splice(homeRows.findIndex((x) => x.key === 'cont') + 1, 0, r); layoutNow(); }); }).catch(() => { hands(); }); }, 1500);
  // ---- with the reader's own database key: the discovery queue, trending, the day's moods, their genres and languages (views/tvFeed.ts)
  if (getSettings().pluginTmdbKey) void import('./tvBrowseBy').then((B) => { if (!o.live()) return; const el = B.servicesRow(o.live); genres.el.before(el); homeRows.splice(homeRows.findIndex((r) => r.key === 'genres'), 0, { key: 'services', el, label: t('byServices') }); layoutNow(); }).catch(() => undefined);
  if (getSettings().pluginTmdbKey) void import('./tvFeed').then((F) => { if (!o.live()) return; const el = F.feedRows(o.live, (m) => done(m)); rows[0].r.el.after(el); homeRows.splice(homeRows.findIndex((r) => r.key === rows[0].key) + 1, 0, { key: 'tmdb', el, label: t('tmForYou') }); layoutNow(); }).catch(() => undefined);

  // ---- continue watching (the profile's choices: on or off, the share watched, «Next episode up», what was taken off):
  // what the player left part-watched, the next episode after one finished, then the next episode of the series being
  // watched by their seen marks — newest first, one card a show; each card's menu can take it off (Undo).
  void (async () => {
    const { history, getPrefs } = await import('../player/prefs'); if (!o.live()) return;
    // (When each series was last watched: its seen marks and the player's memory.)
    const hist = history(); const last = new Map<string, number>(); const bump = (id: string, at: number) => last.set(id, Math.max(last.get(id) ?? 0, at));
    for (const [k, at] of Object.entries(seen())) if (k.includes(':')) bump(k.split(':')[0], at);
    for (const m of hist) if (m.imdbId && m.season !== undefined) bump(m.imdbId, m.at);
    const page = (id: string) => cm.meta('series', id).then((m) => noteSeries(m)); // (its episodes all seen: noted — library/hideSeen.ts)
    // ---- «New episodes»: what came out since each series being watched was last watched (cwMore.ts)
    const series = [...new Set([...watchingIds().slice(0, 20), ...hist.filter((m) => m.imdbId && m.season !== undefined).map((m) => m.imdbId!)])].slice(0, 24);
    void Promise.all(series.map((id) => newEpisodesFor(id, last.get(id) ?? Date.now(), page, isSeen).catch(() => [] as NewEp[]))).then((lists) => { if (o.live()) newEps.show(lists.flat()); });
    if (!cwPrefs().on) return;
    type Slot = { at: number; show: string; make: () => Promise<HTMLElement | null> };
    const slots: Slot[] = []; const had = new Set<string>();
    const menu = (show: string, item: { id: string; type: TvKind; name: string; poster?: string }): MenuRow[] => [{ icon: 'eyeOff', label: t('cwRemove'), danger: true, run: () => { const was = removeFromCw(show); drawCont(); undoOffer(t('cwRemoved', { name: `\u2068${item.name}\u2069` }), () => { setCw(was); drawCont(); }); } }];
    // (A card taken off comes back once the next episode has come out since: the taking off is let go.)
    const removedNow = cwPrefs().removed; const putBack = (show: string) => { const r = { ...cwPrefs().removed }; delete r[show]; setCw({ removed: r }); };
    const badge = (x: TvMeta, id: string) => { const n = newSince(x, last.get(id) ?? Date.now()).filter((v) => !isSeen(`${id}:${v.season}:${v.episode}`)).length; return n ? newBadge(n) : undefined; };
    // (The next episode: out — «Next up», with how many came out since —, or on a known day — the time until it airs.)
    const nextCard = (x: TvMeta, id: string, show: string, nx: NonNullable<ReturnType<typeof nextOf>>) => { const v = nx.v; return withMenu(continueCard({ image: v.thumbnail, fallbacks: [customCover(id), x.background, x.poster], title: x.name, line: `S${localDigits(v.season)} E${localDigits(v.episode)}${v.name ? ` · ${v.name}` : ''}`, chip: nx.aired ? t('dcNextUp') : t('dcAirsIn', { t: untilText((Date.parse(v.released ?? '') - Date.now()) / 1000) }), count: nx.aired ? badge(x, id) : undefined, onClick: () => navigate(`/tv/series/${id}?s=${v.season}`) }), { kind: 'tv', id, type: 'series', name: x.name, poster: x.poster }, () => menu(show, { id, type: 'series', name: x.name })); };
    const entries = cwEntries(hist, { watchedPct: getPrefs().watchedAt || 90, prefs: { ...cwPrefs(), removed: {} } }).filter((x) => x.show.startsWith('tv:'));
    const frames = await framesFor(entries.filter((e) => e.kind === 'part').map((e) => e.m.key)); if (!o.live()) return;
    for (const e of entries) {
      const m = e.m; const id = m.imdbId!; had.add(id); const type: TvKind = m.season !== undefined ? 'series' : 'movie'; const off = removedNow[e.show]; const isOff = !!off && off >= m.at;
      if (e.kind === 'part') { if (!isOff) slots.push({ at: m.at, show: e.show, make: async () => withMenu(continueCard({ image: frames.get(m.key) ?? customCover(id) ?? m.cover, title: m.show ?? '', line: m.season !== undefined && m.episode !== undefined ? `S${localDigits(m.season)} E${localDigits(m.episode)}` : undefined, chip: t('timeLeft', { t: countMinutes(Math.max(1, Math.round((m.duration - m.pos) / 60))) }), progress: m.pos / m.duration, onClick: () => navigate(`/tv/${type}/${id}`) }), { kind: 'tv', id, type, name: m.show ?? id }, () => [...streamLinkRow(m.key), ...menu(e.show, { id, type, name: m.show ?? id })]) }); }
      else slots.push({ at: m.at, show: e.show, make: async () => { const x = await page(id); const nx = nextOf(x, m.season ?? 0, m.episode ?? 0); if (!nx) return null; if (isOff) { if (!resurfaces(nx, off)) return null; putBack(e.show); } return nextCard(x, id, e.show, nx); } });
    }
    if (cwPrefs().nextUp) {
      for (const id of watchingIds().slice(0, 12)) {
        if (had.has(id)) continue; const at = last.get(id) ?? 0; const show = `tv:${id}`; const off = removedNow[show]; const isOff = !!off && off >= at;
        slots.push({ at, show, make: async () => { const m = await page(id); const ls = lastSeen(m); const nx = ls ? nextOf(m, ls.season, ls.episode) : nextOf(m, 0, 0); if (!nx) return null; if (isOff) { if (!resurfaces(nx, off)) return null; putBack(show); } return nextCard(m, id, show, nx); } });
      }
    }
    slots.sort((a, b) => b.at - a.at);
    const made = new Map<string, HTMLElement | null>();
    // (Drawn again when a card is taken off or put back: the cards already made are kept.)
    drawCont = () => { if (!o.live()) return; const off = cwPrefs().removed; const cards = slots.filter((x) => !(off[x.show] && off[x.show] >= x.at)).map((x) => made.get(x.show)).filter((c): c is HTMLElement => !!c); if (cards.length) cont.fill(cards); else cont.el.hidden = true; };
    // (Four at a time, each card as it comes: a series whose catalogue hangs holds up none of the others.)
    await few(slots, 4, async (x) => { if (!o.live()) return; try { made.set(x.show, await x.make()); } catch { made.set(x.show, null); } drawCont(); });
  })();

  // ---- genres: each tile with the wide picture of its most popular film, found as the tile comes into view (kept three days)
  let art: { at: number; v: Record<string, string> } = { at: 0, v: {} }; try { art = JSON.parse(localStorage.getItem(ART_KEY) ?? 'null') ?? art; } catch { /* first time */ }
  if (Date.now() - art.at > 3 * 86400e3) art = { at: Date.now(), v: {} };
  const tiles = cm.GENRES.movie.map((g) => { const el = tile({ image: art.v[g], label: tvGenreName(g), sub: tvGenreName(g) !== g ? g : undefined, color: hueOf(g), onClick: () => o.browse({ type: browseType(), cat: 'top', genre: g }) }); el.dataset.genre = g; return el; });
  genres.fill(tiles);
  const io = 'IntersectionObserver' in window ? new IntersectionObserver((es) => { for (const e of es) { if (!e.isIntersecting) continue; const el = e.target as HTMLElement; io!.unobserve(el); const g = el.dataset.genre!; if (art.v[g]) continue;
    void cm.catalog('movie', 'top', g).then((r) => { const pic = r.metas.find((m) => m.background)?.background; if (!pic || !o.live()) return; art.v[g] = pic; try { localStorage.setItem(ART_KEY, JSON.stringify(art)); } catch { /* full */ } el.prepend(h('img', { class: 'dc-tile-img', src: pic, alt: '', loading: 'lazy' })); }).catch(() => undefined); } }, { rootMargin: '200px' }) : null;
  if (io) tiles.forEach((el) => io.observe(el));

  // ---- the manifest add-ons' own catalogues: a row each after the built-in ones (the add-on's name under its title),
  // loaded as it comes near, «more» paging; each row can be hidden (Settings → Anime shows them again)
  const addonBox = h('div', { class: 'dc-addon-rows', 'aria-label': t('homeAddonRows') }); body.append(addonBox);
  homeRows.push({ key: 'addons', el: addonBox, label: t('homeAddonRows') }); layoutNow();
  if (isPc()) body.append(customizeButton(() => homeLayoutSheet('tv', homeRows.map((r) => { const x = titleRows.find((y) => y.key === r.key); return { key: r.key, label: r.label, ...(x ? { titles: { ranked: x.ranked } } : {}) }; }), 'cont', layoutNow)));
  let aio: IntersectionObserver | null = null;
  void import('../tv/addonCatalog').then(async (A) => {
    const s = getSettings(); const defs = await A.catalogRows(s.tvHiddenRows ?? [], !!s.animeAdult); if (!o.live() || !defs.length) return;
    const addonTiles: CatTile[] = [];
    const loaders = new Map<Element, () => void>();
    aio = 'IntersectionObserver' in window ? new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { aio!.unobserve(e.target); loaders.get(e.target)?.(); } }, { rootMargin: '300px' }) : null;
    for (const d of defs) {
      const kind = d.cat.type === 'movie' ? t('tvFilmsPl') : d.cat.type === 'series' ? t('tvSeriesPl') : d.cat.type;
      const r = rail(`${d.cat.name || d.cat.id} · ${kind}`, 'apps', { kind: 'land' }); r.el.classList.add('dc-addon-rail'); r.el.dataset.row = d.key;
      const head = r.el.querySelector('.dc-head');
      head?.querySelector('.dc-title')?.after(h('small', { class: 'dc-caption', dir: 'auto' }, d.addon.name));
      const hide = (on: boolean) => { const cur = new Set(getSettings().tvHiddenRows ?? []); if (on) cur.add(d.key); else cur.delete(d.key); updateSettings({ tvHiddenRows: [...cur] }); r.el.hidden = on; };
      head?.append(iconButton('eyeOff', t('addonRowHide'), () => { hide(true); offerUndo(t('addonRowHidden'), () => hide(false), () => hide(true)); }));
      // (18 shown at first; «more» shows what the page held beyond them, then asks the next page.)
      const pg = A.pager(d.addon, d.cat); const cards: HTMLElement[] = []; let shown = 0;
      const more = h('button', { type: 'button', class: 'dc-more' }, icon('plus'), h('span', null, t('loadMore'))) as HTMLButtonElement;
      const load = async () => {
        more.disabled = true;
        try {
          if (shown >= cards.length) { const got = await enough(await pg.next(), left, () => pg.next()); if (!o.live()) return; cards.push(...left(got).map((m) => card(m))); }
          if (!cards.length) { r.el.hidden = true; return; }
          shown = Math.min(cards.length, shown + 18); r.fill(pg.done && shown >= cards.length ? cards : [...cards.slice(0, shown), more]);
        }
        catch (e) { if (o.live() && !cards.length) r.fail(`${d.addon.name}: ${netReason(e)}`, e); }
        finally { more.disabled = false; }
      };
      more.addEventListener('click', () => void load());
      r.reload = () => void load();
      addonBox.append(r.el); loaders.set(r.el, () => void load());
      addonTiles.push({ label: d.cat.name || d.cat.id, sub: d.addon.name, icon: d.cat.type === 'movie' ? 'film' : d.cat.type === 'series' ? 'tv' : 'apps', onClick: () => { goToRow(r.el); void load(); } });
      if (aio) aio.observe(r.el); else void load();
    }
    drawCats(addonTiles);
  }).catch(() => undefined);
  return () => { io?.disconnect(); aio?.disconnect(); stopScrub(); stopBack(); };
}
const browseType = (): TvKind => { try { return (JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') as { type?: TvKind }).type ?? 'series'; } catch { return 'series'; } };
