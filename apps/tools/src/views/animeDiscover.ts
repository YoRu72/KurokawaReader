// The Anime tab's «Discover» page: a hero of what is trending now; continue watching (how much of an episode is left,
// the next one when it is out, when it airs if it is not); what is trending today, ranked; what is airing — new
// episodes, new series, new seasons marked —; this season; the studios (each a page of its works); the genres, the
// seasons and the decades as picture tiles that open the search on them; the best rated; the popular films.
import { handsOn, slipIn } from '../ui/slipIn';
import { markDub } from './dubMark';
import { SOURCES as AWARD_SOURCES, type AwardSource } from '../anime/awardSources';
import { h } from '../ui/dom';
import { t, localDigits, countMinutes, countEpisodes, getLang } from '../i18n';
import { navigate } from '../router';
import { getSettings } from '../settings';
import * as al from '../anilist';
import type { Anime } from '../anilist';
import { hero, rail, poster, tile, continueCard, hueOf, type PosterItem } from '../ui/discover';
import { heroApi, pickHeroItems, hideUnreleased, type HeroItem } from '../ui/homeHero';
import { rowKeys, scrubber, catTile, goToRow, type CatTile } from '../ui/homeRows';
import { inLibrary } from '../anime/myLibrary';
import { itemOf, titleOf, fmtFormat, fmtUntil, seasonName, presetSearch, malOn, type AnimeTab } from './anime';
import { coverOf, coverFor, customCover, coversReady } from '../anime/covers';
import { cached, keep, ready } from '../anime/listCache';
import { notice, restFor, refreshedOk, failBlock, reaskIn, slowFault, reasonOf, SLOW_MS } from './animeNet';
import { streamLinkRow } from './cardActions';
import { withMenu, applyHomeLayout, collectionRows, customizeButton, homeLayoutSheet, type HomeRow, type MenuRow } from './libraryUi';
import { cwEntries, removeFromCw, setCw, cwPrefs } from '../library/continueWatching';
import { offerUndo } from '../ui/undo';
import { animeKept } from '../library/tagsOut';
import { isRanked, heroRowsOf, arrange, isHidden, layout } from '../library/homeLayout';
import { dedupeRows } from '../ui/rowDedupe';
import { dedupeFranchises, franchiseKey } from '../anime/franchise';
import { leftOut, whenBack } from '../library/hideSeen';
import { homeMore } from '../anime/homeMore';
import { newBadge, animeNewEps, animeResurfaces } from '../library/cwMore';
import { framesFor } from '../library/cwFrames';
import { newEpisodesRow } from './newEpisodes';

const GENRES = ['Action', 'Adventure', 'Comedy', 'Drama', 'Fantasy', 'Romance', 'Slice of Life', 'Sci-Fi', 'Mystery', 'Horror', 'Psychological', 'Thriller', 'Sports', 'Supernatural', 'Mecha', 'Music', 'Mahou Shoujo', 'Ecchi'];
const DECADES = [2020, 2010, 2000, 1990, 1980, 1970, 1960];
const score10 = (a: Anime) => (a.score ? `★ ${localDigits((a.score / 10).toFixed(1))}` : '');
const overlayOf = (a: Anime) => [a.format ? fmtFormat(a.format) : '', score10(a)].filter(Boolean).join(' • ');
const yearsOf = (a: Anime) => { const s = a.startDate?.year ?? a.seasonYear; if (!s) return ''; const e = a.endDate?.year; const rtl = getLang() === 'ar' ? '\u200f' : '';   // (An open or a closed span reads right to left, on a card as in the row.)
  return a.status === 'RELEASING' ? `${rtl}${localDigits(s)}–` : e && e !== s ? `${rtl}${localDigits(s)}–${localDigits(e)}` : localDigits(s); };
const open = (a: { id: number }) => () => navigate(`/anime/${a.id}`);
/** What the user's list says of a show: seen to the end (the «Watched» mark) or part-way (the bar). */
const seenOf = (a: Anime): { watched?: boolean; progress?: number } => { const e = a.entry; if (!e) return {}; if (e.status === 'COMPLETED') return { watched: true }; return e.status === 'CURRENT' && a.episodes && e.progress > 0 ? { progress: Math.min(1, e.progress / a.episodes) } : {}; };
// (Whether «Continue watching» had cards the last time: its placeholders are then laid out at once, so the page does not
// move when the cards come.)
const CW_SEEN = 'kt.anime.cwSeen';
const contSeen = (): boolean => { try { return localStorage.getItem(CW_SEEN) === '1'; } catch { return false; } };
const markContSeen = (on: boolean): void => { try { localStorage.setItem(CW_SEEN, on ? '1' : '0'); } catch { /* private mode */ } };
export const studioPath = (id: number, name?: string): string => `/anime/studio/${id}${name ? `?name=${encodeURIComponent(name)}` : ''}`;

/** The badge of a show that is airing: a new episode out these two days, a new series or season starting, else none. */
function airingBadge(a: Anime & { sequel?: boolean }): { text: string; kind: 'new' | 'live' | 'soon' } | null {
  const n = a.nextAiring; if (!n) return null; const now = Date.now() / 1000;
  if (n.episode > 1 && n.airingAt - 7 * 86400 > now - 2 * 86400) return { text: t('dcNewEpisode'), kind: 'new' };
  if (n.episode <= 3) return { text: a.sequel ? t('dcNewSeason') : t('dcNewSeries'), kind: 'live' };
  return null;
}

/** The home rows' card of a show: 16:9, its banner (its cover, cropped, when it has none), its name over it. */
// (A computer's card menu can make the show's banner the app's background: views/cardBackdrop.ts.)
const backdropRow = (a: Anime): MenuRow[] => (isPc() && a.banner ? [{ icon: 'images', label: t('hlSetBackdrop'), run: () => void import('./cardBackdrop').then((x) => x.useAsBackdrop(a.banner!, titleOf(a))) }] : []);
const dub = (el: HTMLElement, id: number): HTMLElement => { el.dataset.dub = String(id); return markDub(el, id); };
const land = (a: Anime, p: Omit<PosterItem, 'shape' | 'key' | 'backdrop' | 'image' | 'title' | 'onClick'>): HTMLElement => withMenu(dub(poster({ ...p, key: String(a.id), shape: 'landscape', backdrop: customCover(a.id) ? undefined : a.banner, image: coverOf(a), title: titleOf(a), onClick: open(a) }), a.id), { kind: 'anime', id: String(a.id), name: titleOf(a), poster: a.cover, year: a.seasonYear ? String(a.seasonYear) : undefined, rating: a.score ? (a.score / 10).toFixed(1) : undefined }, () => backdropRow(a));
const notOut = (a: Anime) => a.status === 'NOT_YET_RELEASED';
/** «Hide unreleased» applied to a row. */
const out = (xs: Anime[]) => (hideUnreleased() ? xs.filter((a) => !notOut(a)) : xs);
/** A row's items made into cards: one that cannot be made (an odd show) is left out, the row stays. */
const isPc = () => document.documentElement.classList.contains('pc');
const each = <X, Y>(xs: X[], f: (x: X, i: number) => Y): Y[] => xs.flatMap((x, i) => { try { return [f(x, i)]; } catch { return []; } });

/** The kept Discover page's name: its format's version in it, so a build that keeps it differently drops the old one. */
const discoverKey = (adult: boolean): string => `discover:v2:${adult ? 1 : 0}`;
const uid = (): number => al.user()?.id ?? 0;
const noMarks = <A extends Anime>(xs: A[]): A[] => xs.map((a) => (a.entry ? { ...a, entry: undefined } : a));
/** The kept page; kept for another account (or before signing out), its list marks taken off — the public rows stay. */
function keptDiscover(adult: boolean): { v: al.DiscoverData; own: boolean } | null {
  const e = cached<al.DiscoverData>(discoverKey(adult)); if (!e?.v?.trending) return null;
  const own = (e.v.u ?? -1) === uid(); const d = e.v;
  return { own, v: own ? d : { trending: noMarks(d.trending), airing: noMarks(d.airing), season: noMarks(d.season), top: noMarks(d.top), movies: noMarks(d.movies) } };
}
let warming: Promise<void> | null = null;
/** Discover's rows fetched ahead (the app idle after its start, the Anime tab pointed at on a computer), so the first
 *  open paints them at once: only when nothing new enough is kept, online, AniList not holding requests — in the
 *  background (behind anything a screen asks), never the mirror; the hero's picture and the first row's covers put in
 *  the picture cache too. */
export function prefetchDiscover(): Promise<void> { return ready().then(warmDiscover); }
function warmDiscover(): Promise<void> {
  const adult = getSettings().animeAdult; const key = discoverKey(adult); const had = keptDiscover(adult);
  if ((had?.own && restFor(key)) || navigator.onLine === false || al.heldFor() > 0) return Promise.resolve();
  warming ??= al.discover(adult, { prio: 2, quick: true, have: true }).then((d) => {
    if (d.trending.some((x) => x.mirror) || d.season.some((x) => x.mirror)) return;
    keep(key, { ...d, u: uid() });
    const pics = [d.trending.find((a) => a.banner)?.banner, ...d.trending.slice(0, 6).map(coverOf)];
    for (const src of pics) if (src) { const im = new Image(); im.decoding = 'async'; im.src = src; }
  }).catch(() => undefined).finally(() => { warming = null; });
  return warming;
}

export function animeDiscover(body: HTMLElement, o: { live: () => boolean; signal: AbortSignal; retry: () => void; goTab: (tab: AnimeTab) => void }): void {
  const adult = getSettings().animeAdult;
  const heroBox = h('div', { class: 'dc-hero-box' }, hero([]));
  const top = heroBox;
  const cont = rail(t('continueWatching'), 'history', { kind: 'cont', count: 3 }); cont.el.hidden = !(cwPrefs().on && contSeen()); let cwCardOf: ((id: number, name: string, card: HTMLElement) => HTMLElement) | null = null;
  const newEps = newEpisodesRow(true);
  const trending = rail(t('dcTrendingToday'), 'flash', { kind: 'land' });
  const airing = rail(t('dcAiringNow'), 'tv', { kind: 'land', seeAll: () => o.goTab('schedule') });
  const season = rail(`${seasonName(al.seasonOf().season)} ${localDigits(al.seasonOf().year)}`, 'calendar', { kind: 'land', seeAll: () => o.goTab('season') });
  const studios = rail(t('dcStudios'), 'apps', { kind: 'square', seeAll: () => { presetSearch({}); o.goTab('search'); } });
  const genres = rail(t('dcGenres'), 'grid', { kind: 'tile' });
  const seasons = rail(t('dcSeasons'), 'calendar', { kind: 'tile', count: 4 });
  const decades = rail(t('dcDecades'), 'clock', { kind: 'tile' });
  // (The anime awards, one tile each: its winners year by year — views/awardsUi.ts.)
  const awards = rail(t('awardsRow'), 'star', { kind: 'tile' }); awards.row.classList.add('dc-awards');
  awards.fill((Object.keys(AWARD_SOURCES) as AwardSource[]).map((s) => tile({ key: `award:${s}`, label: AWARD_SOURCES[s].name, sub: t('awardsWinners'), color: hueOf(s), onClick: () => void import('./awardsUi').then((m) => m.awardSheet(s)) })));
  const top10 = rail(t('dcTopRated'), 'star', { kind: 'land', seeAll: () => { presetSearch({ sort: 'SCORE_DESC' }); o.goTab('search'); } });
  const movies = rail(t('dcMovies'), 'film', { kind: 'land', seeAll: () => { presetSearch({ formats: ['MOVIE'] }); o.goTab('search'); } });
  // (The first row of big tiles: the page's own rows — each goes to it —, the schedule and the list, then the genres.)
  const cats = rail(t('homeCatalogues'), 'apps', { kind: 'square', count: 6 }); cats.row.classList.add('dc-k-cat');
  const toRow = (r: { el: HTMLElement }, ic: string, row: string): CatTile => ({ label: r.el.getAttribute('aria-label') ?? '', icon: ic, row, onClick: () => goToRow(r.el) });
  cats.fill([toRow(trending, 'flash', 'trending'), toRow(airing, 'tv', 'airing'), toRow(season, 'calendar', 'season'), toRow(top10, 'star', 'top'), toRow(movies, 'film', 'movies'), toRow(studios, 'apps', 'studios'),
    { label: t('animeSchedule'), icon: 'clock', onClick: () => o.goTab('schedule') }, ...(al.linked() ? [{ label: t('animeMyList'), icon: 'bookmark', onClick: () => o.goTab('list') }] : []),
    ...GENRES.slice(0, 8).map((g) => ({ label: genreName(g), icon: 'grid', sub: t('dcGenres'), onClick: () => { presetSearch({ genres: [g] }); o.goTab('search'); } }))].map(catTile));
  body.append(top, cont.el, newEps.el, trending.el, ...(isPc() ? [cats.el] : []), airing.el, season.el, studios.el, genres.el, seasons.el, decades.el, awards.el, top10.el, movies.el);
  body.classList.add('dc-page'); body.closest('.view')?.classList.add('dc-home');
  if (isPc()) rowKeys(body); const stopScrub = scrubber(body); o.signal.addEventListener('abort', stopScrub, { once: true });
  // ---- the profile's layout (a computer): order, rows shown, hero, density; its collections as rows
  const homeRows: HomeRow[] = ([['cont', cont], ['newEps', newEps], ['trending', trending], ...(isPc() ? [['cats', cats] as const] : []), ['airing', airing], ['season', season], ['studios', studios], ['genres', genres], ['seasons', seasons], ['decades', decades], ['awards', awards], ['top', top10], ['movies', movies]] as const).map(([key, r]) => ({ key, el: r.el, label: r.el.getAttribute('aria-label') ?? key }));
  // («Surprise me», views/surprise.ts: a trending show at random, one not on the list.)
  const surprise = h('div', { class: 'dc-surprise-box' }); season.el.after(surprise); homeRows.splice(homeRows.findIndex((r) => r.key === 'season') + 1, 0, { key: 'surprise', el: surprise, label: t('hlSurprise') });
  let pagePool: Anime[] = []; let surpriseEl: import('./surprise').SurpriseEl | null = null;
  void import('./surprise').then((m) => { if (!o.live()) return; surpriseEl = m.animeSurprise(adult, () => pagePool); surprise.replaceChildren(surpriseEl); });
  // (Rows moved, hidden or shown: the rows claim their shows again in the new order — a hidden row claims none.)
  let rowsSig = ''; let lastData: al.DiscoverData | null = null;
  const layoutNow = () => {
    applyHomeLayout(body, 'anime', heroBox, homeRows, 'cont'); const rs = JSON.stringify([arrange('anime', homeRows.map((r) => r.key), 'cont'), layout().hidden.anime ?? []]); const had = rowsSig; rowsSig = rs;
    if (had && had !== rs && lastData) try { fillFrom(lastData); } catch { /* drawn as it was */ }
  };

  // ---- the rows from AniList, in one request
  const heroOf = (a: Anime): HeroItem => ({
    key: String(a.id), image: a.banner ?? a.cover, fallbacks: [a.cover], title: titleOf(a), color: a.color, onClick: open(a),
    play: { label: a.entry?.status === 'CURRENT' ? t('heroPlay') : undefined, run: open(a) },
    facts: [a.format ? fmtFormat(a.format) : '', ...a.genres.slice(0, 2).map(genreName), a.duration ? countMinutes(a.duration) : '', yearsOf(a)].filter(Boolean),
    chips: [...(a.status === 'RELEASING' ? [{ text: t('dcOngoing'), kind: 'status' as const }] : a.status === 'FINISHED' ? [{ text: t('dcFinished'), kind: 'status' as const }] : []), ...(a.score ? [{ text: `${localDigits(a.score)}%`, kind: 'score' as const }] : []), ...(a.studio ? [a.studio] : [])],
    text: a.description?.replace(/\s+/g, ' ').slice(0, 400),
    list: { on: !!a.entry || inLibrary(a.id), run: async () => { void (await import('./libActions')).addAnime(itemOf(a), 'PLANNING', true); return true; } },
  });
  let heroSig = '';
  // (The rows of shows: each can have the Top-10 numerals — the trending row and the best rated by default — and feed
  // the hero — the trending row by default; one show a franchise in each, no show twice down the page.)
  const titleRows = [{ key: 'trending', r: trending, ranked: true }, { key: 'airing', r: airing, ranked: false }, { key: 'season', r: season, ranked: false }, { key: 'top', r: top10, ranked: true }, { key: 'movies', r: movies, ranked: false }] as const;
  type RowKey = typeof titleRows[number]['key'];
  const chosen = heroRowsOf('anime', titleRows.map((x) => x.key)) as RowKey[];
  const rankedOf = (k: RowKey) => isRanked('anime', k, titleRows.find((x) => x.key === k)!.ranked);
  // («Hide what I have watched»: what this drawing of the page leaves out — library/hideSeen.ts —, before a franchise is
  // made one, so its next season stands for it; a row left short has more of its list asked for — anime/homeMore.ts —;
  // a ranked row's numbers are the places in the whole list.)
  type Show = Anime & { sequel?: boolean }; let places: Partial<Record<RowKey, Map<string, number>>> = {};
  let done = leftOut('anime'); const unseen = (xs: Show[]) => xs.filter((a) => !done(a));
  const oneEach = (k: RowKey, xs: Show[]) => dedupeFranchises(xs, k === 'trending' || k === 'airing');
  const more = homeMore({ adult, signal: o.signal, left: (k, xs) => out(oneEach(k, unseen(animeKept(xs)))), drawn: () => { if (lastData && o.live()) try { fillFrom(lastData); } catch { /* drawn as it was */ } } });
  /** A card's corner: its place when the row shows the numerals (each row's own look), else what the row says of it. */
  const badgeOf = (k: RowKey, n: number, a: Anime & { sequel?: boolean }): Pick<PosterItem, 'badge' | 'badgeKind'> => {
    const i = places[k]?.get(franchiseKey(a)) ?? n;
    if (rankedOf(k)) return k === 'trending' ? { badge: t('dcRank', { n: localDigits(i + 1) }), badgeKind: i < 3 ? 'rank' : 'plain' } : k === 'top' ? { badge: `#${localDigits(i + 1)}`, badgeKind: 'top' } : { badge: `#${localDigits(i + 1)}`, badgeKind: i < 3 ? 'rank' : 'plain' };
    if (k === 'airing') { const b = airingBadge(a); return { badge: b?.text, badgeKind: b?.kind }; }
    return {};
  };
  /** The hero's placeholder out of the way while the first row says why nothing came: a grey block that waits for nothing
   *  pushed the reason off the screen. (Offline the reason stands in that room itself — heroSays —: the page fills by
   *  itself when the connection is back, and nothing moves then.) */
  const heroAway = (on: boolean) => { heroBox.classList.toggle('away', on && !!heroBox.querySelector('.dc-hero.skeleton')); heroBox.classList.remove('says'); heroBox.querySelector(':scope > .net-fail')?.remove(); };
  const heroSays = (why: HTMLElement): boolean => { if (!heroBox.offsetHeight || !heroBox.querySelector('.dc-hero.skeleton')) return false; heroAway(false); heroBox.classList.add('says'); heroBox.append(why); return true; };
  const fillFrom = (all: al.DiscoverData) => {
    lastData = all; heroAway(false);
    // (The mirror has no banners: its covers stand in, so the hero is never an empty card.)
    more.check(all); const f = more.with(all); const d: al.DiscoverData = { ...f, trending: animeKept(f.trending), airing: animeKept(f.airing), season: animeKept(f.season), top: animeKept(f.top), movies: animeKept(f.movies) };
    const byId = new Map<string, Anime>(); for (const a of [...d.trending, ...d.airing]) byId.set(String(a.id), a);
    const rowsOf = (f: (k: RowKey) => Show[]) => Object.fromEntries(titleRows.map((x) => [x.key, f(x.key)])) as Record<RowKey, Show[]>;
    const lists = rowsOf((k) => oneEach(k, unseen(d[k]))); places = Object.fromEntries(titleRows.map((x) => [x.key, new Map(out(oneEach(x.key, d[x.key])).map((a, i) => [franchiseKey(a), i]))]));
    const heroFrom = (k: RowKey) => { const xs = unseen(d[k]); const withBanner = xs.filter((a) => a.banner); return { key: k, items: withBanner.length ? withBanner : xs.filter((a) => a.cover) }; };
    const heroes = pickHeroItems((chosen.length ? chosen : ['trending' as const]).map(heroFrom), { id: (a) => String(a.id), art: (a) => !!(a.banner ?? a.cover), unreleased: notOut, ...(chosen.length ? { source: chosen } : {}) });
    for (const a of heroes) byId.set(String(a.id), a);
    // (The hero is drawn again only when its slides change: a refresh with the same shows keeps it — its pictures, the
    // slide it is on.)
    const items = each(heroes, heroOf); const sig = JSON.stringify(items.map((x) => [x.key, x.image, x.title, x.facts, x.chips, x.list?.on]));
    if (sig !== heroSig || !heroBox.querySelector('.dc-hero:not(.skeleton)')) { heroSig = sig; const el = hero(items, { itemFor: (k) => { const a = byId.get(k); return a ? heroOf(a) : null; } }); heroBox.replaceChildren(el); const api = heroApi(el); for (const k of chosen.length ? chosen : ['trending' as const]) api?.follow(titleRows.find((x) => x.key === k)!.r.row); }
    const order = arrange('anime', homeRows.map((r) => r.key), 'cont');
    const ded = dedupeRows([...titleRows].filter((x) => !(isPc() && isHidden('anime', x.key))).sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key)).map((x) => ({ key: x.key, items: out(lists[x.key]), keep: rankedOf(x.key) })), (a) => String(a.id), heroes.map((a) => String(a.id)));
    const rowOf = (k: RowKey) => ded.get(k) ?? out(lists[k]);
    trending.fill(each(rowOf('trending'), (a, i) => land(a, { ...seenOf(a), sub: yearsOf(a), color: a.color, ...badgeOf('trending', i, a), overlay: overlayOf(a) })));
    // (The first row's covers asked for at once, ahead of the rest; the others wait to be scrolled near.)
    trending.row.querySelectorAll<HTMLImageElement>('img').forEach((im, i) => { if (i < 6 && im.loading !== 'eager') { im.loading = 'eager'; im.setAttribute('fetchpriority', 'high'); } });
    airing.fill(each(rowOf('airing'), (a, i) => land(a, { ...seenOf(a), sub: a.nextAiring ? t('animeNextEp', { n: a.nextAiring.episode, t: fmtUntil(a.nextAiring.airingAt - Date.now() / 1000, true) }) : yearsOf(a), color: a.color, ...badgeOf('airing', i, a), overlay: overlayOf(a) })));
    season.fill(each(rowOf('season'), (a, i) => land(a, { ...seenOf(a), sub: a.episodes ? countEpisodes(a.episodes) : yearsOf(a), color: a.color, ...badgeOf('season', i, a), overlay: overlayOf(a) })));
    // (Harbor's anime Top 10: the rank numerals in its display face, --font-anime — fetched once, the app's font meanwhile.)
    top10.fill(each(rowOf('top'), (a, i) => land(a, { ...seenOf(a), sub: yearsOf(a), color: a.color, ...badgeOf('top', i, a), overlay: overlayOf(a) })));
    if (d.top.length) void import('../theme/displayFaces').then((m) => m.ensureFace('anime'));
    pagePool = [...d.trending, ...d.season, ...d.top, ...d.movies, ...d.airing]; surpriseEl?.refresh();
    movies.fill(each(rowOf('movies'), (a, i) => land(a, { ...seenOf(a), sub: yearsOf(a), color: a.color, ...badgeOf('movies', i, a), overlay: score10(a) })));
    // (Nothing left of a row and more of it on the way: its placeholders, not a row that goes and comes back.)
    for (const x of titleRows) if (more.waits(x.key) && !rowOf(x.key).length) { x.r.el.hidden = false; x.r.loading(); }
  };
  // (Come back to with one of its shows finished meanwhile: the hero and the rows filled again, in place.)
  o.signal.addEventListener('abort', whenBack('anime', body, () => { if (!lastData || !o.live()) return; done = leftOut('anime'); try { fillFrom(lastData); } catch { /* as it was */ } }), { once: true });
  // (The rows placed once the page's rows and fillFrom exist: a layout change can draw them again at once.)
  layoutNow();
  // (H18d) The MyAnimeList list's rows, under Continue watching, when signed in there (views/animeMal.ts).
  if (malOn()) void import('./animeMal').then((m) => { if (o.signal.aborted) return; const mr = m.malRails({ live: o.live, signal: o.signal, goTab: o.goTab }); if (!mr.length) return; homeRows.splice(1, 0, ...mr); let at: HTMLElement = cont.el; for (const r of mr) { at.after(r.el); at = r.el; } layoutNow(); });
  void collectionRows().then((cr) => { if (o.signal.aborted || !cr.length) return; homeRows.splice(1, 0, ...cr); cr.forEach((r) => cont.el.after(r.el)); layoutNow(); });
  // (Signed in: «Recommended for you», from the list's shows — a module of its own, after the page. The list is asked
  // for once, for this row and for «Continue watching», and kept like the user's other lists: the page opened again a
  // short while later does not ask, unless something was saved to the list since.)
  const contKey = `list:${uid()}:cont`;
  let listP: Promise<Anime[]> | null = null; const myShows = (): Promise<Anime[]> => (listP ??= (restFor(contKey) ? Promise.resolve(cached<Anime[]>(contKey)!.v)
    : al.myList(undefined, { signal: o.signal }).then((xs) => { keep(contKey, xs); return xs; })).catch((e) => { listP = null; throw e; }));
  if (al.linked()) void import('./animeForYou').then((m) => m.forYouRow(body, o.signal, myShows, (r) => { homeRows.splice(1, 0, r); cont.el.after(r.el); layoutNow(); })).catch(() => undefined);
  // («How long do you have?», views/tonight.ts: once the page has settled.)
  const hands = handsOn(); setTimeout(() => { if (!o.live()) { hands(); return; } void import('./tonight').then((m) => m.tonightRow('anime', o)).then((r) => { const used = hands(); if (!r || !o.live()) return; slipIn(cont.el, r.el, used, o.live, () => { homeRows.splice(1, 0, r); layoutNow(); }); }).catch(() => { hands(); }); }, 1500);
  if (isPc()) body.append(customizeButton(() => homeLayoutSheet('anime', homeRows.map((r) => { const x = titleRows.find((y) => y.key === r.key); return { key: r.key, label: r.label, ...(x ? { titles: { ranked: x.ranked } } : {}) }; }), 'cont', layoutNow)));
  // (The page's own request: the last good page painted at once with the quiet «refreshing» mark; AniList asked without
  // waiting on a pause, the mirror beside it only when AniList is held, failed or slow (anilist.ts hybrid). A rate
  // limit says nothing while the page shows something: it is asked again by itself once the pause is over. With nothing
  // to show, a failure is tried again once by itself before it is said, with «Try again».)
  const note = notice(); body.prepend(note.el);
  const key = discoverKey(adult); const had = keptDiscover(adult); let painted = false; let kept = false;
  // (Painted in the first frame; asked again only when old or another account's — the quiet mark only then.)
  const rest = !!had?.own && restFor(key);
  if (had) { try { fillFrom(had.v); painted = true; kept = true; if (!rest) note.refreshing(); } catch { /* asked for below */ } }
  const later = (ms: number, f: () => void) => { const tm = window.setTimeout(() => { if (o.live()) f(); }, ms); o.signal.addEventListener('abort', () => window.clearTimeout(tm), { once: true }); };
  /** Why nothing came, in the first of the rows that is shown (a computer's layout can hide or move any of them). */
  const sayFail = (e: unknown, retry: () => void): void => {
    for (const r of dataRails) { r.fail('', e); r.row.replaceChildren(); }
    if (al.faultKind(e) === 'offline' && heroSays(failBlock(e, retry))) return;
    heroAway(true);
    const seen = dataRails.filter((r) => !r.el.classList.contains('dc-row-off')).sort((a, b) => (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    (seen[0] ?? trending).row.replaceChildren(failBlock(e, retry));
  };
  const ask = (mirrorSeed?: al.DiscoverData, tries = 0, t0 = Date.now()): void => {
    const ctl = new AbortController(); let ended = false; let waits = false; let src: 'anilist' | 'mirror' = 'anilist';
    const stop = () => { if (ended) return; ended = true; asking = false; o.signal.removeEventListener('abort', onAbort); };
    const onAbort = () => ctl.abort(); o.signal.addEventListener('abort', onAbort);
    // (Still nothing after a while — AniList held for a minute —: said in place, with «Try again»; the request goes on.)
    if (!painted) later(Math.max(al.scaled(300), al.scaled(SLOW_MS) - (Date.now() - t0)), () => { if (ended || painted || heroBox.querySelector('.net-fail') || dataRails.some((r) => r.row.querySelector('.net-fail'))) return; sayFail(slowFault(waits), () => { ctl.abort(); stop(); reask(); }); });
    asking = true; al.discover(adult, { signal: ctl.signal, have: kept && !mirrorSeed, mirrorSeed, onSource: (s) => { src = s; }, part: ((d: al.DiscoverData) => { if (!ended && o.live()) { try { fillFrom(d); painted = true; note.mirror(); } catch { /* the full answer follows */ } } }) as never,
      onWait: (n) => { waits = n > 0; if (!ended && o.live() && painted && n > 0) note.refreshing(); } }).then((d) => {
      stop(); if (!o.live()) return;
      try { fillFrom(d); painted = true; } catch (e) { note.plain(e, o.retry); return; }
      if (src === 'mirror') { note.mirror(); later(al.heldFor() > 0 ? al.heldFor() + 400 : 30000, () => ask(d)); return; }
      keep(key, { ...d, u: uid() }); kept = true; refreshedOk(key); note.clear();
    }).catch((e) => {
      stop(); if (!o.live() || al.faultKind(e) === 'cancelled') return;
      const busy = al.faultKind(e) === 'busy' || al.isLimited(e);
      if (painted && busy) { note.refreshing(); later(Math.max(al.scaled(1500), al.heldFor(e) + 400), () => ask(mirrorSeed)); return; }
      if (painted) { note.failed(e, false, () => ask(mirrorSeed), key); return; }
      // (Nothing to show: asked again by itself at 5 s — nothing said before — and at 15 s. The failure is said once, in
      // place — offline in the hero's room, else in the first row —, with «Try again» — the placeholders' room kept so nothing moves, the rows under it left
      // blank —, while the last re-ask is waited for. The rows ask again by themselves when the connection comes back.)
      const wait = reaskIn(tries, t0, e);
      if (wait !== null && tries === 0) { later(wait, () => ask(mirrorSeed, 1, t0)); return; }
      sayFail(e, reask);
      if (wait !== null) later(wait, () => { if (asking) return; heroAway(false); for (const r of dataRails) r.loading(); ask(mirrorSeed, tries + 1, t0); });
    });
  };
  const dataRails = [trending, airing, season, top10, movies];
  let asking = false;
  const reask = () => { if (asking || !o.live()) return; asking = true; for (const r of dataRails) if (r.el.dataset.state !== 'loading') r.loading(); heroAway(false); ask(); };
  for (const r of dataRails) r.reload = reask;
  // (Opened again a short while after it was fetched: shown as it is, nothing asked.)
  if (!(painted && rest)) ask();

  // ---- continue watching: what the player left half-way, then the list's next episodes
  void (async () => {
    if (!cwPrefs().on) return;
    const { history, getPrefs } = await import('../player/prefs'); await coversReady();
    // (The profile's choices: the share watched, «Next episode up», what was taken off — each card's menu, with Undo.)
    const entries = cwEntries(history(), { watchedPct: getPrefs().watchedAt || 90 }).filter((x) => x.show.startsWith('anime:'));
    const removed = cwPrefs().removed; const gone = new Set<number>(); const lastAt = new Map<number, number>();
    for (const m of history()) if (m.anilistId) lastAt.set(m.anilistId, Math.max(lastAt.get(m.anilistId) ?? 0, m.at));
    for (const [k, at] of Object.entries(removed)) if (k.startsWith('anime:') && !history().some((m) => m.anilistId === Number(k.slice(6)) && m.at > at)) gone.add(Number(k.slice(6)));
    const cwCard = (id: number, name: string, card: HTMLElement, memKey?: string): HTMLElement => withMenu(card, { kind: 'anime', id: String(id), name }, (): MenuRow[] => [...streamLinkRow(memKey), { icon: 'eyeOff', label: t('cwRemove'), danger: true, run: () => {
      const was = removeFromCw(`anime:${id}`); card.hidden = true; if (![...cont.row.children].some((c) => !(c as HTMLElement).hidden)) cont.el.hidden = true;
      offerUndo(t('cwRemoved', { name: `\u2068${name}\u2069` }), () => { setCw(was); card.hidden = false; cont.el.hidden = false; });
    } }]);
    cwCardOf = cwCard;
    const half = entries.filter((x) => x.kind === 'part').map((x) => x.m);
    const frames = await framesFor(half.map((m) => m.key));
    const cards: HTMLElement[] = []; const had = new Set<number>(gone);
    // (A finished episode's next one comes from the list, which knows how many there are.)
    for (const x of entries) if (x.kind === 'part') had.add(x.m.anilistId!);
    for (const m of half) { cards.push(cwCard(m.anilistId!, m.show ?? '', continueCard({ key: `p${m.anilistId}`, image: frames.get(m.key) ?? coverFor(m.anilistId, m.cover), title: m.show ?? '', line: m.episode ? t('episodeN', { n: m.episode }) : undefined, chip: t('timeLeft', { t: countMinutes(Math.max(1, Math.round((m.duration - m.pos) / 60))) }), progress: m.pos / m.duration, onClick: () => navigate(`/anime/${m.anilistId}`) }), m.key)); }
    if (cards.length && o.live()) cont.fill(cards);
    let shown = cards.length;
    if (!al.linked()) { if (o.live()) { cont.fill(cards); markContSeen(shown > 0); } return; }
    const keptList = cached<Anime[]>(contKey)?.v;
    const fill = (items: Anime[]) => { const out = [...cards]; fillCont(items, out, had, gone, removed); shown = out.length; if (o.live()) cont.fill(out);
      // («New episodes»: from the list, the episodes aired past its progress since the show was last played here.)
      if (o.live()) newEps.show(items.filter((a) => a.entry?.status === 'CURRENT' || a.entry?.status === 'REPEATING').flatMap((a) => animeNewEps({ id: a.id, title: titleOf(a), image: customCover(a.id) ?? a.banner ?? a.cover, progress: a.entry!.progress, next: a.nextAiring ?? undefined }, lastAt.get(a.id) ?? 0))); };
    if (keptList?.length) fill(keptList);
    // (The list can wait a minute behind a busy AniList: the row's placeholders do not stay for it.)
    else if (!cards.length) window.setTimeout(() => { if (o.live() && cont.el.dataset.state === 'loading') cont.fill([]); }, al.scaled(SLOW_MS));
    const list = await myShows().catch(() => null); if (!o.live()) return;
    if (!list) { if (!shown) cont.fill([]); return; }
    if (list !== keptList || !list.length) fill(list); markContSeen(shown > 0);
  })().catch(() => { if (o.live() && cont.el.dataset.state === 'loading') cont.el.hidden = true; });
  function fillCont(list: Anime[], cards: HTMLElement[], had: Set<number>, gone = new Set<number>(), removed: Record<string, number> = {}): void {
    if (!cwPrefs().nextUp) return;
    const now = Date.now() / 1000;
    for (const a of list) {
      const e = a.entry; if (!e || cards.length >= 16) continue;
      // (Taken off: back once a new episode has aired since — the taking off let go.)
      const back = gone.has(a.id) && animeResurfaces({ progress: e.progress, next: a.nextAiring ?? undefined }, removed[`anime:${a.id}`] ?? 0);
      if (had.has(a.id) && !back) continue; if (back) { const r = { ...cwPrefs().removed }; delete r[`anime:${a.id}`]; setCw({ removed: r }); gone.delete(a.id); }
      const next = e.progress + 1;
      if (a.episodes && next > a.episodes) continue;
      const aired = a.nextAiring ? a.nextAiring.episode - 1 : a.status === 'FINISHED' ? a.episodes ?? next : next;
      const chip = next <= aired ? t('dcNextUp') : a.nextAiring ? t('dcAirsIn', { t: fmtUntil(a.nextAiring.airingAt - now) }) : '';
      if (!chip) continue;
      const c = continueCard({ key: `n${a.id}`, image: customCover(a.id) ?? a.banner ?? a.cover, fallbacks: [a.banner, a.cover], title: titleOf(a), line: t('episodeN', { n: next }), chip, count: a.nextAiring && next <= aired ? newBadge(aired - e.progress) : undefined, progress: a.episodes ? e.progress / a.episodes : undefined, onClick: open(a) });
      cards.push(cwCardOf ? cwCardOf(a.id, titleOf(a), c) : c);
    }
  }

  // ---- the rows below the first screen: what is kept drawn at once; what must be asked for asked only when the row is
  // scrolled near (the visible rows' requests go first, and a page left at the top costs nothing more).
  const whenNear = (el: HTMLElement, f: () => void): void => {
    if (typeof IntersectionObserver !== 'function') { f(); return; }
    // (The margin counts against the scrolling box the page sits in — found once the page is on screen —, so «near» is
    // near on the phone and the computer.)
    requestAnimationFrame(() => {
      if (!o.live()) return;
      let root: HTMLElement | null = body; while (root && !/(auto|scroll)/.test(getComputedStyle(root).overflowY)) root = root.parentElement;
      const io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) { io.disconnect(); if (o.live()) f(); } }, { root, rootMargin: '500px 0px' });
      io.observe(el); o.signal.addEventListener('abort', () => io.disconnect(), { once: true });
    });
  };
  // ---- the studios, each with the picture of its best known show
  const askStudios = () => void al.famousStudios({ signal: o.signal }).then((ss) => { if (o.live()) studios.fill(ss.map((s) => tile({ image: s.image, label: s.name, color: s.color ?? hueOf(s.name), onClick: () => navigate(studioPath(s.id, s.name)) }, true))); }).catch((e) => { if (o.live() && al.faultKind(e) !== 'cancelled') studios.fail(reasonOf(e), e); });
  // (Asked again by «Try again» — and said to be late when nothing has come in a while, its answer still taken.)
  studios.reload = () => { askStudios(); window.setTimeout(() => { if (o.live() && studios.el.dataset.state === 'loading') studios.fail(reasonOf(slowFault())); }, al.scaled(SLOW_MS)); };
  if (al.studiosKept()) askStudios(); else whenNear(studios.el, () => studios.reload!());

  // ---- genres, seasons, decades: picture tiles that open the search on them
  const now = al.seasonOf(); const lastFour = [-3, -2, -1, 0].map((k) => al.seasonShift(now, k)).reverse();
  const want = [
    ...GENRES.map((g) => ({ key: `g:${g}`, filter: `genre: ${JSON.stringify(g)}` })),
    ...lastFour.map((s) => ({ key: `s:${s.season}${s.year}`, filter: `season: ${s.season}, seasonYear: ${s.year}` })),
    ...DECADES.map((y) => ({ key: `d:${y}`, filter: `startDate_greater: ${y * 10000}, startDate_lesser: ${(y + 10) * 10000}` })),
  ];
  const draw = (art: Record<string, al.Art>) => {
    if (!o.live()) return;
    genres.fill(GENRES.map((g) => tile({ image: art[`g:${g}`]?.image, label: genreName(g), sub: genreName(g) !== g ? g : undefined, color: art[`g:${g}`]?.color ?? hueOf(g), onClick: () => { presetSearch({ genres: [g] }); o.goTab('search'); } })));
    seasons.fill(lastFour.map((s) => tile({ image: art[`s:${s.season}${s.year}`]?.image, label: seasonName(s.season), sub: localDigits(s.year), color: hueOf(s.season), onClick: () => { presetSearch({ season: s.season, year: s.year }); o.goTab('search'); } })));
    decades.fill(DECADES.map((y) => tile({ image: art[`d:${y}`]?.image, label: t('dcDecade', { y: localDigits(y), z: localDigits(y + 9) }), color: hueOf(String(y)), onClick: () => { presetSearch({ from: y, to: y + 9 }); o.goTab('search'); } })));
  };
  const kArt = al.tileArtKept(want); draw(kArt ?? {});
  if (!kArt) whenNear(genres.el, () => void al.tileArt(want, { signal: o.signal }, pagePool).then(draw).catch(() => undefined));
}

import { genreName } from '../anime/genres';
export { genreName };
