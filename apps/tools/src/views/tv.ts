// The TV & Movies tab (the add-on of that name): Discover — the catalogue's popular, new and best-rated films and
// series, by genre —, Search, the Watchlist, and «Continue watching» (the next episode of what you are in). Each
// card leads to the title's page, where episodes and films are watched now or downloaded from the stream service.
import { customCover, ownLater } from '../anime/covers';
import { myRateMark } from '../ratings/peek';
import { h, icon, iconButton, debounce, toast } from '../ui/dom';
import { getSettings } from '../settings';
import { nativePlatform } from '../native';
import { t, localDigits } from '../i18n';
import { navigate, back } from '../router';
import * as cm from '../tv/cinemeta';
import type { TvMeta, TvKind } from '../tv/cinemeta';
import { watchlist, watchingIds, nextUp, isSeen } from '../tv/library';
import { dotted, markWatched, skeletonGrid, withRating, yearsOf } from '../ui/cards';
import { linkGo, toolbarSearch } from '../ui/homeRows';
import { tabLine, oneLine, searchButton } from '../ui/phoneHeader';
import { historyChips, remember as rememberSearch } from '../ui/searchHistory';
import { wholeApp } from '../ui/wholeApp';
import { withMenu } from './libraryUi';
import { onTag, type TvBrowse } from './tagTap';
import { tvGenre, tvGenreName } from '../tv/genres';
import { isOut, tvKept } from '../library/tagsOut';
import { netReason } from '../ui/netReason';
import { ktPlugin } from '../native';
import { netFail, pagedGrid } from '../ui/pagedGrid';
import { panelLoad, few } from '../ui/panelLoad';

export type TvTab = 'discover' | 'browse' | 'schedule' | 'search' | 'watchlist' | 'downloads' | 'disk';
const TAB_KEY = 'kt.tv.tab'; const PREF_KEY = 'kt.tv.discover';
/** The tab last on the screen, however it was opened: what the search covers, and goes back to (as views/anime.ts). */
let lastTab: TvTab | null = null;
const underSearch = (): TvTab => { const from = lastTab ?? (localStorage.getItem(TAB_KEY) as TvTab | null); return from && from !== 'search' ? from : 'discover'; };
export function tvCard(m: { id: string; type: TvKind; name: string; poster?: string; year?: string; releaseInfo?: string; imdbRating?: string; addon?: string; addonType?: string }, extra?: HTMLElement | null): HTMLElement {
  const facts = [m.type === 'movie' ? t('tvFilm') : t('tvSeries'), yearsOf(m), m.imdbRating ? `★\u00a0${localDigits(m.imdbRating)}` : ''].filter(Boolean).join(' · ');
  // (In the watchlist, or being watched: marked on the card.)
  const own = customCover(m.id); const listed = watchlist().some((w) => w.id === m.id), watching = m.type === 'series' && watchingIds().includes(m.id);
  const card = h('button', { type: 'button', class: 'anime-card kc kc-poster tv-card' + (listed ? ' listed' : ''), onclick: () => navigate(cm.titleHref(m)) }, listed || watching ? h('span', { class: 'tv-mark', title: watching ? t('tvWatching') : t('tvInWatchlist') }, icon(watching ? 'play' : 'bookmark')) : null,
    h('span', { class: 'anime-cover kc-pic' }, own ?? m.poster ? h('img', { src: own ?? m.poster, alt: '', loading: 'lazy', onerror: (e: Event) => { (e.target as HTMLElement).replaceWith(icon('film')); } }) : icon('film'), myRateMark(m.id)),
    h('span', { class: 'anime-text' }, h('span', { class: 'anime-title', dir: 'auto' }, m.name), h('span', { class: 'anime-facts dots' }, ...dotted(facts, withRating)), extra ?? null));
  if (!own) ownLater(m.id, card.querySelector('.anime-cover'));
  if (isSeen(m.id)) markWatched(card, card.querySelector('.anime-cover'));
  // (Its menu: open, add to a collection.)
  return withMenu(card, { kind: 'tv', id: m.id, type: m.type, name: m.name, poster: m.poster, year: m.releaseInfo ?? m.year, rating: m.imdbRating });
}
/** A genre's chip over the results: its hold is every genre's (views/tagTap.ts), struck through while it is always left out. */
const genreChip = (b: HTMLElement, g: string, type?: TvKind): HTMLElement => { if (!b.classList.contains('on') && isOut('tv', tvGenre(g))) b.classList.add('not'); return onTag(b, { s: 'tv', name: g, type }); };
/** A person's page, an episode's page, the discovery queue (views/tvPerson.ts, tvEpisode.ts, tvQueue.ts): pages of
 *  their own under the tab, back to it. */
function subPage(kind: 'person' | 'episode' | 'queue' | 'by', q: string): HTMLElement & { dispose?: () => void } {
  const body = h('div', { class: 'body tm-page' }); const title = h('span', null, kind === 'queue' ? t('tmQueue') : '');
  const root = h('div', { class: `view tm-view tm-${kind}-view` }, h('header', { class: 'topbar' }, iconButton('back', t('back'), () => back('/tv')), h('div', { class: 'title' }, title)), body) as HTMLElement & { dispose?: () => void };
  let gone = false; let stop: (() => void) | void; root.dispose = () => { gone = true; stop?.(); };
  const o = { body, title, q, live: () => !gone };
  // (A page that failed once stayed on a line of text until it was opened again; one that hung, on its spinner.)
  let n = 0; const page = (): Promise<(() => void) | void> => { const mine = ++n; const a = { ...o, live: () => !gone && mine === n }; return kind === 'person' ? import('./tvPerson').then((m) => m.personPage(a)) : kind === 'episode' ? import('./tvEpisode').then((m) => m.episodePage(a)) : kind === 'by' ? import('./tvBrowseBy').then((m) => m.byPage(a)) : import('./tvQueue').then((m) => m.queuePage(a)); };
  panelLoad<(() => void) | void>({ box: body, live: o.live, wait: () => h('div', { class: 'center' }, h('div', { class: 'spinner' })), ask: page, show: (s) => { stop?.(); stop = s; } });
  return root;
}
export function tvView(tab?: TvTab | 'person' | 'episode' | 'queue' | 'by', q?: string): HTMLElement & { dispose?: () => void } {
  if (tab === 'person' || tab === 'episode' || tab === 'queue' || tab === 'by') return subPage(tab, q ?? '');
  // (A computer has one search field, in the tab row; a phone opens the search page from its bar's search button.)
  const pc = document.documentElement.classList.contains('pc'); const bar = pc ? toolbarSearch('tv') : null;
  const stored = localStorage.getItem(TAB_KEY) as TvTab | null;
  let current: TvTab = tab ?? ((stored === 'search' ? null : stored) ?? 'discover');
  const body = h('div', { class: 'body anime-body tv-body' }); const chips = tabLine(h('div', { class: 'chips filter-chips' }), body);
  const go = (k: TvTab) => { if (k === 'search' && current !== k) lastTab = current; current = k; try { if (k !== 'search') localStorage.setItem(TAB_KEY, k); } catch { /* none */ } navigate(`/tv?tab=${k}`, true); draw(); };
  const find = pc ? null : searchButton(() => current === 'search', (on, over) => go(on ? 'search' : (over as TvTab | undefined) ?? underSearch()), true);
  const root = h('div', { class: 'view tv-view' }, h('header', { class: 'topbar' }, h('div', { class: 'title' }, h('span', null, t('navTv'))), h('div', { class: 'topbar-actions' }, find?.el ?? null, iconButton('settings', t('settings'), () => navigate('/settings/tv')))), chips, body) as HTMLElement & { dispose?: () => void };
  let token = 0;
  const TABS: [TvTab, string, string][] = [['discover', t('tvDiscover'), 'star'], ['browse', t('tvBrowse'), 'grid'], ['schedule', t('animeSchedule'), 'clock'], ...(pc ? [] : [['search', t('search'), 'search'] as [TvTab, string, string]]), ['watchlist', t('tvWatchlist'), 'bookmark'], ...(window.kurokawaTools || ktPlugin() ? [['disk', t('dskTab'), 'storage'] as [TvTab, string, string]] : []), ...(nativePlatform() === 'android' || nativePlatform() === 'desktop' ? [['downloads', t('navDownloads'), 'download'] as [TvTab, string, string]] : [])];
  const spinner = () => skeletonGrid();
  /** A tab drawn by a module of its own: one that cannot be loaded says so, with «Try again», instead of an empty page. */
  const part = <M>(m: Promise<M>, my: number, show: (m: M) => void): void => void m.then((x) => { if (my === token) show(x); }).catch((e) => { console.error(e); if (my === token) body.replaceChildren(netFail(e, () => draw())); });
  const grid = (ms: { id: string; type: TvKind; name: string; poster?: string; year?: string; releaseInfo?: string; imdbRating?: string }[]) => h('div', { class: 'anime-grid kc-grid' }, ...ms.map((m) => tvCard(m)));
  const drawChips = () => { find?.draw(); chips.replaceChildren(...TABS.filter(([k]) => k !== 'search').map(([k, label, ic]) => h('button', { type: 'button', class: 'chip' + (current === k ? ' on' : ''), onclick: () => go(k) }, icon(ic), label)), ...(bar ? [bar.el] : [])); };
  /** «Continue watching»: the series you are in whose next episode is out. */
  const continueRow = async (out: HTMLElement, my: number) => {
    const ids = watchingIds().slice(0, 12);
    // (What was left half-way on the user's own Plex or media server, first — src/media/titleCard.ts.)
    // (Four titles asked at a time, each card put in its place as it comes: one that hangs holds up none of the others.)
    const slots: (HTMLElement | null)[] = ids.map(() => null); let own: HTMLElement[] = []; const row = h('div', { class: 'cont-row' }); const head = h('h3', { class: 'lib-h' }, t('continueWatching'));
    const paint = () => { const items = [...own, ...slots.filter((x): x is HTMLElement => !!x)]; if (my !== token || !items.length) return; row.replaceChildren(...items); if (!row.parentElement) out.prepend(head, row); };
    if ((getSettings().mediaServers ?? []).some((x) => x.type !== 'webdav')) void import('../media/titleCard').then((C) => C.continueCards()).then((c) => { own = c; paint(); }).catch(() => undefined);
    await few(ids, 4, async (id, i) => { try { const m = await cm.meta('series', id); const v = nextUp(m); if (!v) return; slots[i] = h('button', { type: 'button', class: 'cont-card', onclick: () => navigate(`/tv/series/${id}?s=${v.season}`) }, customCover(id) ?? m.poster ? h('img', { src: customCover(id) ?? m.poster, alt: '', loading: 'lazy' }) : h('span', { class: 'sched-noimg' }), h('span', { class: 'grow' }, h('span', { class: 'anime-title', dir: 'auto' }, m.name), h('small', { class: 'src' }, `S${localDigits(v.season)} · E${localDigits(v.episode)}${v.name ? ` · ${v.name}` : ''}`)), icon('play')); paint(); } catch { /* skip */ } });
  };
  let stopSched: (() => void) | null = null;
  const draw = () => {
    stopSched?.(); stopSched = null; if (current !== 'search') lastTab = current;
    drawChips(); if (bar) { bar.hooks.submit = undefined; bar.hooks.input = undefined; bar.hooks.change = undefined; bar.hooks.esc = undefined; if (current !== 'search') bar.input.value = ''; } const my = ++token; body.replaceChildren(); body.classList.remove('dc-page'); root.classList.remove('dc-home'); root.classList.toggle('dc-on', current === 'discover');
    if (current === 'discover') {
      part(import('./tvDiscover'), my, (m) => { stopSched = m.tvDiscover(body, { live: () => my === token, browse: (p) => { try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch { /* full */ } current = 'browse'; try { localStorage.setItem(TAB_KEY, 'browse'); } catch { /* none */ } navigate('/tv?tab=browse', true); draw(); body.scrollTop = 0; } }); });
    } else if (current === 'disk') {
      // (The films and series on the disk: views/tvDisk.ts.)
      part(import('./tvDisk'), my, (m) => { stopSched = m.diskTab(body, () => my === token); });
    } else if (current === 'schedule') {
      part(import('./tvSchedule'), my, (m) => { stopSched = m.tvSchedule(body, () => my === token); });
    } else if (current === 'downloads') {
      part(import('./stages'), my, (m) => { stopSched = m.renderStages(body, 'tv', q); });
    } else if (current === 'search') {
      const input = bar ? bar.input : h('input', { type: 'search', class: 'search-input', placeholder: t('tvSearchHint'), value: q ?? '', enterkeyhint: 'search' }) as HTMLInputElement; if (bar) input.value = q ?? ''; const results = h('div');
      let runs = 0;
      // (Tags and filters over the results: films or series, genres — a tap keeps only those with it —, a lowest rating,
      // and the order; the genres and ratings filled in from each title's page as they come.)
      type SF = { type: '' | TvKind; genres: string[]; min: number; sort: 'match' | 'rating' | 'new' | 'old' | 'title' };
      let sf: SF = { type: '', genres: [], min: 0, sort: 'match' };
      try { sf = { ...sf, ...(JSON.parse(localStorage.getItem('kt.tv.sf') ?? '{}') as Partial<SF>), genres: [] }; } catch { /* first time */ }
      const saveSf = () => { try { localStorage.setItem('kt.tv.sf', JSON.stringify({ ...sf, genres: [] })); } catch { /* full */ } };
      let found: TvMeta[] = []; let note = '';
      // (The top match and the empty search's genres and «Surprise me»: views/searchTop.ts, loaded beside the search.)
      let ST: typeof import('./searchTop') | null = null; void import('./searchTop').then((m) => { ST = m; if (my === token && found.length) drawGrid(); }).catch(() => undefined);
      const goGenre = (g: string) => { let type: TvKind = 'series'; try { const was = (JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') as { type?: TvKind }).type; if (was && cm.GENRES[was]?.includes(g)) type = was; localStorage.setItem(PREF_KEY, JSON.stringify({ type, cat: 'top', genre: g })); localStorage.setItem(TAB_KEY, 'browse'); } catch { /* full */ } current = 'browse'; navigate('/tv?tab=browse', true); draw(); body.scrollTop = 0; };
      // (Then what is popular now, going on as it is scrolled: views/tvPopular.ts.)
      const emptyExtras = () => { const mine = runs; const on = () => my === token && mine === runs && !found.length && !input.value.trim(); const ex = h('div'); const pop = h('div'); gridBox.append(ex, pop);
        void import('./searchTop').then((m) => m.tvSearchEmpty({ genre: goGenre })).then((el) => { if (on()) ex.replaceChildren(el); }).catch(() => undefined);
        void import('./tvPopular').then((m) => { if (on()) pop.replaceChildren(m.tvPopular({ live: on, card: tvCard })); }).catch((e) => { if (on()) pop.replaceChildren(netFail(e, () => void run())); }); };
      const fbar = h('div', { class: 'tv-filters' }); const gridBox = h('div'); const peopleBox = h('div', { class: 'tm-search-people' });
      const yearOf = (m: TvMeta) => Number((m.releaseInfo ?? m.year ?? '').slice(0, 4)) || 0;
      const shown = () => {
        let r = tvKept(found, sf.genres).filter((m) => (!sf.type || m.type === sf.type) && (!sf.min || Number(m.imdbRating ?? 0) >= sf.min) && sf.genres.every((g) => m.genres.includes(g)));
        const by: Record<SF['sort'], ((a: TvMeta, b: TvMeta) => number) | null> = { match: null, rating: (a, b) => Number(b.imdbRating ?? 0) - Number(a.imdbRating ?? 0), new: (a, b) => yearOf(b) - yearOf(a), old: (a, b) => (yearOf(a) || 9999) - (yearOf(b) || 9999), title: (a, b) => a.name.localeCompare(b.name) };
        const f = by[sf.sort]; if (f) r = [...r].sort(f); return r;
      };
      const chip = (on: boolean, label: string, fn: () => void) => h('button', { type: 'button', class: 'chip small' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: () => { fn(); saveSf(); drawBar(); drawGrid(); } }, label);
      const drawBar = () => {
        if (!found.length) { fbar.replaceChildren(); return; }
        const counts = new Map<string, number>(); for (const m of found) for (const g of m.genres) counts.set(g, (counts.get(g) ?? 0) + 1);
        const tags = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([g]) => g);
        fbar.replaceChildren(
          ...(note ? [h('p', { class: 'hint small' }, note)] : []),
          oneLine(h('div', { class: 'chip-row wrap' }, chip(!sf.type, t('tvAll'), () => { sf.type = ''; }), chip(sf.type === 'series', t('tvSeriesPl'), () => { sf.type = 'series'; }), chip(sf.type === 'movie', t('tvFilmsPl'), () => { sf.type = 'movie'; }),
            h('span', { class: 'chip-sep' }), ...([0, 6, 7, 8] as const).map((n) => chip(sf.min === n, n ? `★ ${localDigits(n)}+` : t('tvAnyRating'), () => { sf.min = n; })))),
          oneLine(h('div', { class: 'chip-row wrap' }, ...([['match', t('tvRelevance')], ['rating', t('tvSortRating')], ['new', t('sortNewest')], ['old', t('tvSortOldest')], ['title', t('sortTitle')]] as const).map(([k, l]) => chip(sf.sort === k, l, () => { sf.sort = k; })))),
          ...(tags.length ? [oneLine(h('div', { class: 'chip-row wrap tv-genres' }, ...tags.slice(0, 18).map((g) => genreChip(chip(sf.genres.includes(g), tvGenreName(g), () => { sf.genres = sf.genres.includes(g) ? sf.genres.filter((x) => x !== g) : [...sf.genres, g]; }), g, sf.type || undefined))))] : []));
      };
      // (In the catalogue's order, the first result is the «Top match»: large, over its own picture; the grid holds the rest.)
      const drawGrid = () => { const r = shown(); const top = ST && sf.sort === 'match' && r.length ? r[0] : null; const rest = top ? r.slice(1) : r; gridBox.replaceChildren(...(top ? [ST!.tvTopMatch(top)] : []), ...(rest.length ? [grid(rest)] : top ? [] : [h('p', { class: 'empty small' }, found.length ? t('tvNoMatchFilters') : t('noResults'))])); };
      // («Ask AI»: what was typed described in words, answered by the reader's own AI key — views/tvAi.ts, loaded with the tab.)
      const aiBox = h('div', { class: 'tv-ai-box' }); let aiReset: (() => void) | null = null;
      void import('./tvAi').then((m) => { if (my !== token) return; const p = m.aiSearchPanel(() => input.value); aiReset = p.reset; aiBox.replaceChildren(p.el); }).catch(() => undefined);
      const run = async () => {
        const s = input.value.trim(); const mine = ++runs; aiReset?.(); if (!s) { found = []; note = ''; peopleBox.replaceChildren(); drawBar(); gridBox.replaceChildren(...[historyChips('tv', (q) => { input.value = q; void run(); }), wholeApp(() => input.value)].filter((x): x is HTMLElement => !!x)); emptyExtras(); return; }
        fbar.replaceChildren(); peopleBox.replaceChildren();
        // (People by that name — the reader's own database key: views/tvTmdb.ts —, a row of their photos above the titles.)
        if (getSettings().pluginTmdbKey) void Promise.all([import('../tv/tmdb'), import('./tvTmdb')]).then(([T, V]) => T.searchPeople(s).then((ps) => { if (mine !== runs || my !== token) return; const row = V.peopleRow(t('tmPeople'), ps.map((p) => ({ id: p.id, name: p.name, photo: p.photo, role: p.knownFor.join(' · ') })), 'tm-people-search'); peopleBox.replaceChildren(...(row ? [row] : [])); })).catch(() => undefined);
        // (Films and series are two lists: the first to come is shown, the other joins it.)
        panelLoad<Awaited<ReturnType<typeof cm.searchSmart>>>({ box: gridBox, live: () => mine === runs && my === token, wait: spinner, ask: (part) => cm.searchSmart(s, part), show: (r, whole) => {
          // (An tt-id link or id pasted: its page at once.)
          if (r.imdb && r.metas.length === 1) { navigate(`/tv/${r.metas[0].type}/${r.metas[0].id}`); return; }
          found = r.metas; note = r.used.toLowerCase() !== s.toLowerCase() && found.length ? t('searchShowingFor', { q: r.used + (r.year ? ` (${localDigits(r.year)})` : '') }) : '';
          drawBar(); drawGrid(); if (!whole) return;
          // (The manifest add-ons' catalogues that take a search: their titles after the built-in ones, without repeats.)
          void import('../tv/addonCatalog').then((A) => A.searchAddons(r.used || s)).then((more) => { if (mine !== runs || my !== token) return; const have = new Set(found.map((m) => m.id)); const add = more.filter((m) => !have.has(m.id)); if (add.length) { found = [...found, ...add]; drawBar(); drawGrid(); } }).catch(() => undefined);
          let pending = 0; void cm.fillIn(found, () => { if (mine !== runs || my !== token) return; if (pending++ % 6 === 5 || pending >= Math.min(found.length, 40)) { drawBar(); drawGrid(); } }).then(() => { if (mine === runs && my === token) { drawBar(); drawGrid(); } });
        } });
      };
      results.append(aiBox, fbar, peopleBox, gridBox); if (!q) { const hc = historyChips('tv', (x) => { input.value = x; void run(); }); const wa = wholeApp(() => input.value); if (hc) gridBox.append(hc); if (wa) gridBox.append(wa); emptyExtras(); }
      const submit = () => { if (!/imdb\.com|^\s*tt\d/i.test(input.value) && linkGo('tv', input.value)) return; void run(); };
      const typed = debounce(() => void run(), 400);
      // (Kept once it is meant — Enter, or the box left —, not each word as it is typed.)
      if (bar) {
        bar.hooks.submit = submit; bar.hooks.input = typed; bar.hooks.change = () => rememberSearch('tv', input.value);
        // (Esc in the field: back to the tab the search was opened from.)
        bar.hooks.esc = () => { current = underSearch(); navigate(`/tv?tab=${current}`, true); draw(); };
        body.append(results);
      } else {
        input.addEventListener('input', typed); input.addEventListener('change', () => rememberSearch('tv', input.value));
        body.append(h('form', { class: 'search-form', onsubmit: (e: Event) => { e.preventDefault(); submit(); } }, input), results);
      }
      // (On the phone the box is not entered by itself: the keyboard would cover what is there to browse.)
      if (q) void run(); if (pc) setTimeout(() => input.focus(), 50);
    } else if (current === 'watchlist') {
      // (The library: its order and filters per profile, the collections; on a computer the toolbar's one field filters it.)
      part(import('./libraryTab'), my, (m) => { stopSched = m.libraryTab(body, { live: () => my === token, bar, card: tvCard }); void continueRow(body, my); });
    } else {
      let p: TvBrowse = { type: 'series', cat: 'top', genre: '' };
      try { p = { ...p, ...(JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') as Partial<typeof p>) }; } catch { /* first time */ }
      const head = oneLine(h('div', { class: 'chip-row wrap tv-head' })); const genres = oneLine(h('div', { class: 'chip-row tv-genres' })); let skip = 0;
      // (Genres added to the one the catalogue was asked for — views/tagTap.ts «Add to the current filter» —: the titles
      // that have them all.)
      const fits = (m: TvMeta): boolean => (!p.min || Number(m.imdbRating ?? 0) >= p.min) && (p.also ?? []).every((g) => m.genres.some((x) => tvGenre(x) === g)) && tvKept([m], [p.genre, ...(p.also ?? [])]).length > 0;
      // (A lowest rating chosen: only the titles at or above it. The next page comes as the foot is scrolled near, to the catalogue's end.)
      const pg = pagedGrid<TvMeta>({ live: () => my === token, id: (m) => m.id, card: (m) => tvCard(m), cls: 'anime-grid kc-grid', keep: fits, none: (any) => h('p', { class: 'empty small' }, any ? t('tvNoMatchFilters') : t('noResults')),
        ask: async (first) => { if (first) skip = 0; const r = await cm.catalog(p.type, p.cat, p.genre || undefined, skip); skip += r.got; return { items: r.metas, more: r.more }; } });
      const load = pg.load;
      const save = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch { /* full */ } };
      const drawHead = () => {
        const c = (on: boolean, label: string, fn: () => void) => h('button', { type: 'button', class: 'chip small' + (on ? ' on' : ''), onclick: fn }, label);
        const opts = p.cat === 'year' ? Array.from({ length: 30 }, (_, i) => String(new Date().getFullYear() - i)) : cm.GENRES[p.type];
        // (An added genre: its own chip among the others is on too, and takes it off again; one with no chip there stands above.)
        const added = (g: string) => { const b = c(true, tvGenreName(g), () => { p.also = p.also!.filter((x) => x !== g); save(); drawHead(); load(); }); b.classList.add('tv-also'); b.append(icon('close')); return b; };
        head.replaceChildren(c(p.type === 'series', t('tvSeriesPl'), () => { p.type = 'series'; p.also = []; p.genre = p.cat === 'year' ? (p.genre || String(new Date().getFullYear())) : ''; save(); drawHead(); load(); }), c(p.type === 'movie', t('tvFilmsPl'), () => { p.type = 'movie'; p.also = []; p.genre = p.cat === 'year' ? (p.genre || String(new Date().getFullYear())) : ''; save(); drawHead(); load(); }), h('span', { class: 'chip-sep' }),
          c(p.cat === 'top', t('sortPopular'), () => { p.cat = 'top'; p.also = []; p.genre = ''; save(); drawHead(); load(); }), c(p.cat === 'year', t('sortNewest'), () => { p.cat = 'year'; p.also = []; p.genre = String(new Date().getFullYear()); save(); drawHead(); load(); }), c(p.cat === 'imdbRating', t('sortScore'), () => { p.cat = 'imdbRating'; p.also = []; p.genre = ''; save(); drawHead(); load(); }));
        head.append(h('span', { class: 'chip-sep' }), ...([0, 6, 7, 8] as const).map((n) => c(Number(p.min ?? 0) === n, n ? `★ ${localDigits(n)}+` : t('tvAnyRating'), () => { p.min = n; save(); drawHead(); pg.redraw(); })),
          ...(p.also ?? []).filter((g) => !opts.includes(g)).map(added));
        genres.replaceChildren(...(p.cat === 'year' ? [] : [c(!p.genre && !p.also?.length, t('filterAll'), () => { p.genre = ''; p.also = []; save(); drawHead(); load(); })]), ...opts.map((g) => { if (p.also?.includes(g)) return genreChip(added(g), g, p.type); const b = c(p.genre === g, p.cat === 'year' ? localDigits(g) : tvGenreName(g), () => { p.genre = g; p.also = []; save(); drawHead(); load(); }); return p.cat === 'year' ? b : genreChip(b, g, p.type); }));
      };
      // (The other ways to browse — a service, a studio, a channel, a country, a year: views/tvBrowseBy.ts.)
      const doors = h('div'); void import('./tvBrowseBy').then((m) => { if (my === token) doors.replaceChildren(m.byChips()); });
      const cont = h('div'); body.append(cont, doors, head, genres, pg.el); drawHead(); load(); void continueRow(cont, my);
    }
  };
  draw();
  root.dispose = () => { token++; stopSched?.(); find?.dispose(); };
  return root;
}
