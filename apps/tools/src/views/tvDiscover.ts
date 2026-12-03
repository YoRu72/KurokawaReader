// The TV & Movies tab's «Discover» page: a hero of what is popular (each title's own wide picture and logo), continue
// watching (how much of an episode or a film is left, the next episode once it is out), the popular series and films
// ranked, the best rated, what came out this year, and the genres as picture tiles that open «Browse» on them.
import { h, icon, iconButton } from '../ui/dom';
import { getSettings, updateSettings } from '../settings';
import { offerUndo } from '../ui/undo';
import { t, localDigits, countMinutes } from '../i18n';
import { navigate } from '../router';
import * as cm from '../tv/cinemeta';
import type { TvMeta, TvKind } from '../tv/cinemeta';
import { watchingIds, nextUp, isSeen, watchlist, toggleWatchlist } from '../tv/library';
import { hero, rail, poster, tile, continueCard, hueOf } from '../ui/discover';
import { heroApi, pickHeroItems, isUnreleased, hideUnreleased, type HeroItem } from '../ui/homeHero';
import { homeSearch, rowKeys, scrubber, catTile, goToRow, type CatTile } from '../ui/homeRows';

const isPc = () => document.documentElement.classList.contains('pc');
const PREF_KEY = 'kt.tv.discover'; const ART_KEY = 'kt.tv.art';
const open = (m: { type: TvKind; id: string; addon?: string; addonType?: string }) => () => navigate(cm.titleHref(m));
const kindName = (m: TvMeta) => (m.type === 'movie' ? t('tvFilm') : t('tvSeries'));
const overlayOf = (m: TvMeta) => [kindName(m), m.imdbRating ? `★ ${localDigits(m.imdbRating)}` : ''].filter(Boolean).join(' • ');
const yearOf = (m: TvMeta) => (m.releaseInfo ?? m.year ?? '').replace(/\d+/g, (d) => localDigits(d));
const card = (m: TvMeta, badge?: string, rank = false) => poster({ key: m.id, shape: 'landscape', backdrop: m.background, logo: m.logo, image: m.poster, title: m.name, sub: yearOf(m), badge, badgeKind: rank ? 'rank' : 'plain', overlay: overlayOf(m), watched: isSeen(m.id), onClick: open(m) });
const unreleased = (m: TvMeta) => isUnreleased(m.released, m.releaseInfo);
/** What a home row shows of a catalogue: «Hide unreleased» applied. */
const visible = (ms: TvMeta[]) => (hideUnreleased() ? ms.filter((m) => !unreleased(m)) : ms);
/** A title as the hero shows it. */
/** A catalogue's run time («52 min», «1h 52min») in the app's language; anything else stays as the data has it. */
export function runtimeName(r: string | undefined): string {
  if (!r) return ''; const m = /^\s*(?:(\d+)\s*h(?:ours?|r)?)?\s*(?:(\d+)\s*(?:min(?:ute)?s?|m))?\s*$/i.exec(r); if (!m || (!m[1] && !m[2])) return r;
  const mins = (m[1] ? Number(m[1]) * 60 : 0) + (m[2] ? Number(m[2]) : 0); return countMinutes(mins);
}
/** A series' status in the app's language when the app has the word; otherwise as the data has it. */
export function statusName(s: string): string {
  const k = s.trim().toLowerCase(); if (/^(continuing|returning series|ongoing|in production)$/.test(k)) return t('dcOngoing'); if (/^(ended|finished|canceled|cancelled|completed)$/.test(k)) return t('dcFinished'); return s;
}
function heroItem(m: TvMeta): HeroItem {
  const status = m.type === 'series' && m.status ? statusName(m.status) : '';
  return { key: m.id, image: m.background, logo: m.logo, title: m.name, onClick: open(m), play: { run: open(m) },
    facts: [kindName(m), ...m.genres.slice(0, 2).map(tvGenreName), runtimeName(m.runtime), yearOf(m)].filter(Boolean),
    chips: [...(status ? [{ text: status, kind: 'status' as const }] : []), ...(m.imdbRating ? [{ text: localDigits(m.imdbRating), kind: 'rating' as const }] : [])],
    text: m.description?.replace(/\s+/g, ' ').slice(0, 400),
    list: { on: watchlist().some((w) => w.id === m.id), run: () => (watchlist().some((w) => w.id === m.id) ? true : toggleWatchlist(m)) } };
}

/** The Discover page drawn into `body`; what it answers lets go of what it watches (the genre tiles' observer). */
export function tvDiscover(body: HTMLElement, o: { live: () => boolean; browse: (p: { type: TvKind; cat: cm.Catalog; genre: string }) => void }): () => void {
  const heroBox = h('div', { class: 'dc-hero-box' }, hero([]));
  // (The computer's home has the search field over the hero; the phone's is the page it always was, its search tab.)
  const top = isPc() ? h('div', { class: 'dc-top' }, homeSearch('tv'), heroBox) : heroBox;
  const cont = rail(t('continueWatching'), 'history', { kind: 'cont', count: 3 }); cont.el.hidden = true;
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
  const anim = rail(t('tvAnimation'), 'playCircle', { kind: 'land', seeAll: () => o.browse({ type: 'movie', cat: 'top', genre: 'Animation' }) });
  // (The first row of big tiles: the catalogues — each goes to its row —, then the genres.)
  const cats = rail(t('homeCatalogues'), 'apps', { kind: 'square', count: 6 }); cats.row.classList.add('dc-k-cat');
  const catTiles: CatTile[] = [...rows.map((x) => ({ label: x.r.el.getAttribute('aria-label') ?? '', icon: x.ic, onClick: () => goToRow(x.r.el) })), { label: t('tvAnimation'), icon: 'playCircle', onClick: () => goToRow(anim.el) }];
  const genreTiles: CatTile[] = cm.GENRES.movie.slice(0, 8).map((g) => ({ label: tvGenreName(g), icon: 'grid', sub: t('dcGenres'), onClick: () => o.browse({ type: browseType(), cat: 'top', genre: g }) }));
  const drawCats = (more: CatTile[] = []) => cats.fill([...catTiles, ...more, ...genreTiles].map(catTile));
  drawCats();
  body.append(top, cont.el, rows[0].r.el, ...(isPc() ? [cats.el] : []), rows[1].r.el, genres.el, rows[2].r.el, rows[3].r.el, anim.el, rows[4].r.el, rows[5].r.el);
  body.classList.add('dc-page');
  if (isPc()) rowKeys(body); const stopScrub = scrubber(body);

  // ---- the hero: from the rows chosen as its source (the popular series and films), following them
  const known = new Map<string, TvMeta>();
  void Promise.all([cm.catalog('series', 'top'), cm.catalog('movie', 'top')]).then(([s, m]) => {
    if (!o.live()) return; for (const x of [...s.metas, ...m.metas]) known.set(x.id, x);
    const pick = pickHeroItems([{ key: rows[0].key, items: s.metas }, { key: rows[1].key, items: m.metas }], { id: (x) => x.id, art: (x) => !!x.background, unreleased });
    const el = hero(pick.map(heroItem), { itemFor: (k) => { const x = known.get(k); return x ? heroItem(x) : null; } });
    heroBox.replaceChildren(el); if (!pick.length) heroBox.replaceChildren();
    const api = heroApi(el); if (api) { api.follow(rows[0].r.row); api.follow(rows[1].r.row); }
  }).catch(() => { if (o.live()) heroBox.replaceChildren(); });
  // (Each row asks for itself, and asks again — «Retry», or the connection coming back — through its own `reload`.)
  for (const row of rows) {
    const ask = () => void cm.catalog(row.type, row.cat, row.genre).then((r) => { if (!o.live()) return; for (const x of r.metas) known.set(x.id, x); row.r.fill(visible(r.metas).slice(0, 24).map((m, i) => card(m, row.rank ? `#${localDigits(i + 1)}` : undefined, row.rank && i < 3))); }).catch((e) => { if (o.live()) row.r.fail(String((e as Error)?.message ?? e), e); });
    row.r.reload = ask; ask();
  }
  void cm.catalog('movie', 'top', 'Animation').then((r) => { if (o.live()) anim.fill(visible(r.metas).slice(0, 24).map((m) => card(m))); }).catch(() => { anim.el.hidden = true; });

  // ---- continue watching: what the player left half-way, then the next episode of the series being watched
  void (async () => {
    const { history } = await import('../player/prefs'); const cards: HTMLElement[] = []; const had = new Set<string>();
    for (const m of history().filter((x) => x.imdbId && !x.watched && x.duration > 0 && x.pos > 60 && x.duration - x.pos > 60).slice(0, 10)) {
      if (had.has(m.imdbId!)) continue; had.add(m.imdbId!);
      const type: TvKind = m.season !== undefined ? 'series' : 'movie';
      cards.push(continueCard({ image: m.cover, title: m.show ?? '', line: m.season !== undefined && m.episode !== undefined ? `S${localDigits(m.season)} E${localDigits(m.episode)}` : undefined, chip: t('timeLeft', { t: countMinutes(Math.max(1, Math.round((m.duration - m.pos) / 60))) }), progress: m.pos / m.duration, onClick: () => navigate(`/tv/${type}/${m.imdbId}`) }));
    }
    if (cards.length && o.live()) cont.fill(cards);
    for (const id of watchingIds().slice(0, 12)) {
      if (had.has(id)) continue;
      try { const m = await cm.meta('series', id); if (!o.live()) return; const v = nextUp(m); if (!v) continue; cards.push(continueCard({ image: v.thumbnail ?? m.background ?? m.poster, title: m.name, line: `S${localDigits(v.season)} E${localDigits(v.episode)}${v.name ? ` · ${v.name}` : ''}`, chip: t('dcNextUp'), onClick: () => navigate(`/tv/series/${id}?s=${v.season}`) })); cont.fill(cards); } catch { /* the next */ }
    }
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
  const addonBox = h('div', { class: 'dc-addon-rows' }); body.append(addonBox);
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
          if (shown >= cards.length) { const got = await pg.next(); if (!o.live()) return; cards.push(...visible(got).map((m) => card(m))); }
          if (!cards.length) { r.el.hidden = true; return; }
          shown = Math.min(cards.length, shown + 18); r.fill(pg.done && shown >= cards.length ? cards : [...cards.slice(0, shown), more]);
        }
        catch (e) { if (o.live() && !cards.length) r.fail(`${d.addon.name}: ${String((e as Error)?.message ?? e)}`, e); }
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
  return () => { io?.disconnect(); aio?.disconnect(); stopScrub(); };
}
const browseType = (): TvKind => { try { return (JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') as { type?: TvKind }).type ?? 'series'; } catch { return 'series'; } };
/** A genre's name in the app's language (the catalogue's own names otherwise). */
export function tvGenreName(g: string): string { const k = `tvGenre_${g.replace(/[^a-zA-Z]/g, '')}`; const v = t(k as 'tvFilm'); return v && v !== k ? v : g; }
