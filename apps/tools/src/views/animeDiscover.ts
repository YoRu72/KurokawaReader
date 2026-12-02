// The Anime tab's «Discover» page: a hero of what is trending now; continue watching (how much of an episode is left,
// the next one when it is out, when it airs if it is not); what is trending today, ranked; what is airing — new
// episodes, new series, new seasons marked —; this season; the studios (each a page of its works); the genres, the
// seasons and the decades as picture tiles that open the search on them; the best rated; the popular films.
import { h } from '../ui/dom';
import { t, localDigits, countMinutes, countEpisodes } from '../i18n';
import { navigate } from '../router';
import { getSettings } from '../settings';
import * as al from '../anilist';
import type { Anime } from '../anilist';
import { hero, rail, poster, tile, continueCard, hueOf } from '../ui/discover';
import { titleOf, fmtFormat, fmtUntil, seasonName, presetSearch, type AnimeTab } from './anime';
import { coverOf, coverFor, customCover, coversReady } from '../anime/covers';
import { cached, keep } from '../anime/listCache';
import { notice } from './animeNet';

const GENRES = ['Action', 'Adventure', 'Comedy', 'Drama', 'Fantasy', 'Romance', 'Slice of Life', 'Sci-Fi', 'Mystery', 'Horror', 'Psychological', 'Thriller', 'Sports', 'Supernatural', 'Mecha', 'Music', 'Mahou Shoujo', 'Ecchi'];
const DECADES = [2020, 2010, 2000, 1990, 1980, 1970, 1960];
const score10 = (a: Anime) => (a.score ? `★ ${localDigits((a.score / 10).toFixed(1))}` : '');
const overlayOf = (a: Anime) => [a.format ? fmtFormat(a.format) : '', score10(a)].filter(Boolean).join(' • ');
const yearsOf = (a: Anime) => { const s = a.startDate?.year ?? a.seasonYear; if (!s) return ''; const e = a.endDate?.year; return a.status === 'RELEASING' ? `${localDigits(s)}–` : e && e !== s ? `${localDigits(s)}–${localDigits(e)}` : localDigits(s); };
const open = (a: { id: number }) => () => navigate(`/anime/${a.id}`);
/** What the user's list says of a show: seen to the end (the «Watched» mark) or part-way (the bar). */
const seenOf = (a: Anime): { watched?: boolean; progress?: number } => { const e = a.entry; if (!e) return {}; if (e.status === 'COMPLETED') return { watched: true }; return e.status === 'CURRENT' && a.episodes && e.progress > 0 ? { progress: Math.min(1, e.progress / a.episodes) } : {}; };
export const studioPath = (id: number, name?: string): string => `/anime/studio/${id}${name ? `?name=${encodeURIComponent(name)}` : ''}`;

/** The badge of a show that is airing: a new episode out these two days, a new series or season starting, else none. */
function airingBadge(a: Anime & { sequel?: boolean }): { text: string; kind: 'new' | 'live' | 'soon' } | null {
  const n = a.nextAiring; if (!n) return null; const now = Date.now() / 1000;
  if (n.episode > 1 && n.airingAt - 7 * 86400 > now - 2 * 86400) return { text: t('dcNewEpisode'), kind: 'new' };
  if (n.episode <= 3) return { text: a.sequel ? t('dcNewSeason') : t('dcNewSeries'), kind: 'live' };
  return null;
}

/** A row's items made into cards: one that cannot be made (an odd show) is left out, the row stays. */
const each = <X, Y>(xs: X[], f: (x: X, i: number) => Y): Y[] => xs.flatMap((x, i) => { try { return [f(x, i)]; } catch { return []; } });

export function animeDiscover(body: HTMLElement, o: { live: () => boolean; signal: AbortSignal; retry: () => void; goTab: (tab: AnimeTab) => void }): void {
  const adult = getSettings().animeAdult;
  const heroBox = h('div', { class: 'dc-hero-box' }, hero([]));
  const cont = rail(t('continueWatching'), 'history', { kind: 'cont', count: 3 }); cont.el.hidden = true;
  const trending = rail(t('dcTrendingToday'), 'flash');
  const airing = rail(t('dcAiringNow'), 'tv', { seeAll: () => o.goTab('schedule') });
  const season = rail(`${seasonName(al.seasonOf().season)} ${localDigits(al.seasonOf().year)}`, 'calendar', { seeAll: () => o.goTab('season') });
  const studios = rail(t('dcStudios'), 'apps', { kind: 'square', seeAll: () => { presetSearch({}); o.goTab('search'); } });
  const genres = rail(t('dcGenres'), 'grid', { kind: 'tile' });
  const seasons = rail(t('dcSeasons'), 'calendar', { kind: 'tile', count: 4 });
  const decades = rail(t('dcDecades'), 'clock', { kind: 'tile' });
  const top = rail(t('dcTopRated'), 'star', { seeAll: () => { presetSearch({ sort: 'SCORE_DESC' }); o.goTab('search'); } });
  const movies = rail(t('dcMovies'), 'film', { seeAll: () => { presetSearch({ formats: ['MOVIE'] }); o.goTab('search'); } });
  body.append(heroBox, cont.el, trending.el, airing.el, season.el, studios.el, genres.el, seasons.el, decades.el, top.el, movies.el);
  body.classList.add('dc-page');

  // ---- the rows from AniList, in one request
  const fillFrom = (d: al.DiscoverData) => {
    // (The mirror has no banners: its covers stand in, so the hero is never an empty card.)
    const withBanner = d.trending.filter((a) => a.banner); const heroes = (withBanner.length ? withBanner : d.trending.filter((a) => a.cover)).slice(0, 8);
    heroBox.replaceChildren(hero(each(heroes, (a) => ({
      image: a.banner ?? a.cover, title: titleOf(a), color: a.color, onClick: open(a),
      facts: [a.format ? fmtFormat(a.format) : '', ...a.genres.slice(0, 2).map(genreName), a.duration ? countMinutes(a.duration) : '', yearsOf(a)].filter(Boolean),
      chips: [a.status === 'RELEASING' ? t('dcOngoing') : a.status === 'FINISHED' ? t('dcFinished') : '', a.score ? `${localDigits(a.score)}%` : '', a.studio ?? ''].filter(Boolean),
      text: a.description?.replace(/\s+/g, ' ').slice(0, 260),
    }))));
    trending.fill(each(d.trending, (a, i) => poster({ image: coverOf(a), title: titleOf(a), ...seenOf(a), sub: yearsOf(a), color: a.color, badge: t('dcRank', { n: localDigits(i + 1) }), badgeKind: i < 3 ? 'rank' : 'plain', overlay: overlayOf(a), onClick: open(a) })));
    airing.fill(each(d.airing, (a) => { const b = airingBadge(a); return poster({ image: coverOf(a), title: titleOf(a), ...seenOf(a), sub: a.nextAiring ? t('animeNextEp', { n: a.nextAiring.episode, t: fmtUntil(a.nextAiring.airingAt - Date.now() / 1000) }) : yearsOf(a), color: a.color, badge: b?.text, badgeKind: b?.kind, overlay: overlayOf(a), onClick: open(a) }); }));
    season.fill(each(d.season, (a) => poster({ image: coverOf(a), title: titleOf(a), ...seenOf(a), sub: a.episodes ? countEpisodes(a.episodes) : yearsOf(a), color: a.color, overlay: overlayOf(a), onClick: open(a) })));
    top.fill(each(d.top, (a, i) => poster({ image: coverOf(a), title: titleOf(a), ...seenOf(a), sub: yearsOf(a), color: a.color, badge: `#${localDigits(i + 1)}`, badgeKind: 'plain', overlay: overlayOf(a), onClick: open(a) })));
    movies.fill(each(d.movies, (a) => poster({ image: coverOf(a), title: titleOf(a), ...seenOf(a), sub: yearsOf(a), color: a.color, overlay: score10(a), onClick: open(a) })));
  };
  // (The page's own request: the last good page painted at once with the quiet «refreshing» mark; AniList asked without
  // waiting on a pause, the mirror beside it only when AniList is held, failed or slow (anilist.ts hybrid). A rate
  // limit says nothing while the page shows something: it is asked again by itself once the pause is over. With nothing
  // to show, a failure is tried again once by itself before it is said, with «Try again».)
  const note = notice(); body.prepend(note.el);
  const key = `discover:${adult ? 1 : 0}`; const had = cached<al.DiscoverData>(key); let painted = false; let kept = false;
  if (had) { try { fillFrom(had.v); painted = true; kept = true; note.refreshing(); } catch { /* asked for below */ } }
  const later = (ms: number, f: () => void) => { const tm = window.setTimeout(() => { if (o.live()) f(); }, ms); o.signal.addEventListener('abort', () => window.clearTimeout(tm), { once: true }); };
  const run = (mirrorSeed?: al.DiscoverData, retried = false): void => {
    const ctl = new AbortController(); let ended = false; let src: 'anilist' | 'mirror' = 'anilist';
    const stop = () => { ended = true; o.signal.removeEventListener('abort', onAbort); };
    const onAbort = () => ctl.abort(); o.signal.addEventListener('abort', onAbort);
    al.discover(adult, { signal: ctl.signal, have: kept && !mirrorSeed, mirrorSeed, onSource: (s) => { src = s; }, part: ((d: al.DiscoverData) => { if (!ended && o.live()) { try { fillFrom(d); painted = true; note.mirror(); } catch { /* the full answer follows */ } } }) as never,
      onWait: (n) => { if (!ended && o.live() && painted && n > 0) note.refreshing(); } }).then((d) => {
      stop(); if (!o.live()) return;
      try { fillFrom(d); painted = true; } catch (e) { note.plain(e, o.retry); return; }
      if (src === 'mirror') { note.mirror(); later(al.alQueue.paused() > 0 ? al.alQueue.paused() + 400 : 30000, () => run(d)); return; }
      keep(key, d); kept = true; note.clear();
    }).catch((e) => {
      stop(); if (!o.live() || al.faultKind(e) === 'cancelled') return;
      const busy = al.faultKind(e) === 'busy' || al.isLimited(e);
      if (painted && busy) { note.refreshing(); later(Math.max(al.scaled(1500), al.alQueue.paused() + 400), () => run(mirrorSeed)); return; }
      if (painted) { note.failed(e, false, () => run(mirrorSeed)); return; }
      if (!retried && al.faultKind(e) !== 'offline' && al.faultKind(e) !== 'bad') { later(busy ? Math.max(al.scaled(1500), al.alQueue.paused() + 400) : al.scaled(1500), () => run(mirrorSeed, true)); return; }
      heroBox.replaceChildren(); for (const r of [trending, airing, season, top, movies]) r.el.hidden = true; note.plain(e, o.retry);
    });
  };
  run();

  // ---- continue watching: what the player left half-way, then the list's next episodes
  void (async () => {
    const { history } = await import('../player/prefs'); await coversReady();
    const half = history().filter((m) => m.anilistId && !m.watched && m.duration > 0 && m.pos > 60 && m.duration - m.pos > 60).slice(0, 10);
    const cards: HTMLElement[] = []; const had = new Set<number>();
    for (const m of half) { if (had.has(m.anilistId!)) continue; had.add(m.anilistId!); cards.push(continueCard({ image: coverFor(m.anilistId, m.cover), title: m.show ?? '', line: m.episode ? t('episodeN', { n: m.episode }) : undefined, chip: t('timeLeft', { t: countMinutes(Math.max(1, Math.round((m.duration - m.pos) / 60))) }), progress: m.pos / m.duration, onClick: () => navigate(`/anime/${m.anilistId}`) })); }
    if (cards.length && o.live()) cont.fill(cards);
    if (!al.linked()) return;
    const ck = `cont:${al.user()?.id ?? 0}`; const keptList = cached<Anime[]>(ck)?.v;
    const fill = (items: Anime[]) => { const out = [...cards]; fillCont(items, out, had); if (o.live()) cont.fill(out); };
    if (keptList?.length) fill(keptList);
    const list = await al.myList(undefined, { signal: o.signal }).catch(() => null); if (!o.live() || !list) return; keep(ck, list); fill(list);
  })();
  function fillCont(list: Anime[], cards: HTMLElement[], had: Set<number>): void {
    const now = Date.now() / 1000;
    for (const a of list) {
      if (had.has(a.id) || cards.length >= 16) continue; const e = a.entry; if (!e) continue; const next = e.progress + 1;
      if (a.episodes && next > a.episodes) continue;
      const aired = a.nextAiring ? a.nextAiring.episode - 1 : a.status === 'FINISHED' ? a.episodes ?? next : next;
      const chip = next <= aired ? t('dcNextUp') : a.nextAiring ? t('dcAirsIn', { t: fmtUntil(a.nextAiring.airingAt - now) }) : '';
      if (!chip) continue;
      cards.push(continueCard({ image: customCover(a.id) ?? a.banner ?? a.cover, title: titleOf(a), line: t('episodeN', { n: next }), chip, progress: a.episodes ? e.progress / a.episodes : undefined, onClick: open(a) }));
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
      const io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) { io.disconnect(); if (o.live()) f(); } }, { root, rootMargin: '600px 0px' });
      io.observe(el); o.signal.addEventListener('abort', () => io.disconnect(), { once: true });
    });
  };
  // ---- the studios, each with the picture of its best known show
  const askStudios = () => void al.famousStudios({ signal: o.signal }).then((ss) => { if (o.live()) studios.fill(ss.map((s) => tile({ image: s.image, label: s.name, color: s.color ?? hueOf(s.name), onClick: () => navigate(studioPath(s.id, s.name)) }, true))); }).catch(() => { if (o.live()) studios.el.hidden = true; });
  if (al.studiosKept()) askStudios(); else whenNear(studios.el, askStudios);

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
  if (!kArt) whenNear(genres.el, () => void al.tileArt(want, { signal: o.signal }).then(draw).catch(() => undefined));
}

/** A genre's name in the app's language (AniList's own names otherwise). */
export function genreName(g: string): string {
  const k = `genre_${g.replace(/[^a-zA-Z]/g, '')}`; const v = t(k as 'dcStudios'); return v && v !== k ? v : g;
}
