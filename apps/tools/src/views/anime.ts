// The Anime tab (shown once the Anime add-on is installed): searching AniList, the season chart with countdowns,
// the week's airing schedule, and the user's own watching list — each card
// leading to the show's page, where episodes are found as torrents and progress is tracked.
import { markDub } from './dubMark';
import { h, icon, iconButton, openSheet, toast, debounce, fadeIn } from '../ui/dom';
import { titleMenu, animeItem, type TitleItem } from '../ui/titleMenu';
import { tagPart, genrePart } from '../anime/tagFilter';
import { genreName } from '../anime/genres';
import { historyChips, remember as rememberSearch } from '../ui/searchHistory';
import { wholeApp } from '../ui/wholeApp';
import { t, localDigits, countEpisodes, dateLocale, getLang, countDays, countHours, countMinutes } from '../i18n';
import { lastMove, navigate } from '../router';
import { emptyPlace } from '../ui/emptyPlace';
import { getSettings } from '../settings';
import { nativePlatform } from '../native';
import * as al from '../anilist';
import * as guide from '../anime/guide';
import * as L from '../anime/myLibrary';
import { tastePicks } from '../tv/tastePicks';
import type { Anime, Season, AlStatus } from '../anilist';
import { pullToRefresh } from '../ui/gestures';
import { coverOf } from '../anime/covers';
import { dotted, markWatched, progressBar, skeletonGrid, skeletonRows } from '../ui/cards';
import { linkGo, toolbarSearch } from '../ui/homeRows';
import { onBackOnline } from '../ui/offline';
import { netLoad, scope, reasonOf, failBlock, notice, restFor, refreshedOk, reaskIn, moreWaits, slowFault, SLOW_MS } from './animeNet';
import { tabLine, oneLine, searchButton } from '../ui/phoneHeader';
import { cached, keep, warmed, ready, stale } from '../anime/listCache';
import { vgrid, whenNearEnd, type VGridEl } from '../ui/vgrid';
import { hoverWarm } from '../anime/hoverWarm';
import { putPlate } from '../ui/discover';
import { idleWarm } from '../anime/idleWarm';
import { animeKept, heldOut, setOut } from '../library/tagsOut';
import { offerUndo } from '../ui/undo';
import { diaryMonth } from '../anime/diaryMonth';
import { myAnimeIds, isMyAnime } from '../tv/calendarMine';

export type AnimeTab = 'discover' | 'search' | 'season' | 'schedule' | 'list' | 'mal' | 'library' | 'downloads' | 'diary';
/** (H18) Signed in to MyAnimeList (its token kept by anime/mal.ts, read here without loading it). */
export const malOn = (): boolean => { try { return !!localStorage.getItem('kt.mal.token'); } catch { return false; } };
const TAB_KEY = 'kt.anime.tab';
/** The tab last on the screen, however it was opened — tapped, a link, the held menu, a kept page come back to —: what the search covers, and goes back to. */
let lastTab: AnimeTab | null = null;
const underSearch = (): AnimeTab => { const from = lastTab ?? (localStorage.getItem(TAB_KEY) as AnimeTab | null); return from && from !== 'search' ? from : 'discover'; };

export const seasonName = (s: Season): string => t(({ WINTER: 'seasonWinter', SPRING: 'seasonSpring', SUMMER: 'seasonSummer', FALL: 'seasonFall' } as const)[s]);
export const fmtUntil = (secs: number, card = false): string => {
  if (secs <= 0) return t('animeAiredNow');
  const d = Math.floor(secs / 86400), hh = Math.floor((secs % 86400) / 3600), m = Math.max(1, Math.floor((secs % 3600) / 60));
  // Arabic counts its nouns: «يومان و٣ ساعات», «ساعة واحدة و٢٠ دقيقةً».
  if (card && getLang() === 'ar') return d ? countDays(Math.round(secs / 86400)) : hh ? countHours(Math.round(secs / 3600)) : countMinutes(m);   // (A card's line has room for one unit.)
  if (getLang() === 'ar') return d ? `${countDays(d)}${hh ? ` و${countHours(hh)}` : ''}` : hh ? `${countHours(hh)}${m ? ` و${countMinutes(m)}` : ''}` : countMinutes(m);
  return d ? (hh ? t('untilDays', { d, h: hh }) : t('untilDaysOnly', { d })) : hh ? t('untilHours', { h: hh, m }) : t('untilMinutes', { m });
};
/** Countdowns on the page kept current: every element with data-at (seconds) shows the time left. */
export function tickCountdowns(root: HTMLElement): number {
  return window.setInterval(() => { const n = Date.now() / 1000; root.querySelectorAll<HTMLElement>('[data-at]').forEach((el) => { const at = Number(el.dataset.at); const ep = el.dataset.ep; const txt = ep ? t('animeNextEp', { n: Number(ep), t: fmtUntil(at - n) }) : fmtUntil(at - n); const target = el.querySelector('.until') ?? el; if (target.textContent !== txt) target.textContent = txt; }); }, 30000);
}
export const titleOf = (a: Anime): string => { const p = getSettings().animeTitleLang; return (p === 'romaji' ? a.titleRomaji : p === 'english' ? a.titleEnglish : p === 'native' ? a.titleNative : a.title) || a.title; };

/** The show as its menu knows it (ui/titleMenu.ts). */
export const itemOf = (a: Anime): TitleItem => ({ ...animeItem({ id: a.id, title: titleOf(a), cover: a.cover, year: a.seasonYear }), ...(a.score ? { rating: (a.score / 10).toFixed(1) } : {}) });
/** A show's card: cover, title, a line of facts, the next episode's countdown when airing. */
export function animeCard(a: Anime, extra?: HTMLElement | null): HTMLElement {
  // (An episode just watched, or a change still to be sent, is on its card everywhere at once: a kept list knows it later.)
  const mine = L.entry(a.id); if (mine && mine.src !== 'files' && (!a.entry || L.dirty(mine) || mine.progress > a.entry.progress)) a = { ...a, entry: { ...(a.entry ?? { score: mine.score ?? 0 }), status: mine.status, progress: mine.progress } };
  const facts = [a.format ? fmtFormat(a.format) : '', a.seasonYear ? localDigits(a.seasonYear) : '', a.episodes ? countEpisodes(a.episodes) : '', a.score ? `★\u00a0${localDigits(a.score)}%` : ''].filter(Boolean).join(' · ');
  const next = a.nextAiring ? h('span', { class: 'anime-next', dataset: { at: String(a.nextAiring.airingAt), ep: String(a.nextAiring.episode) } }, icon('clock'), h('span', { class: 'until' }, t('animeNextEp', { n: a.nextAiring.episode, t: fmtUntil(a.nextAiring.airingAt - Date.now() / 1000) }))) : null;
  const prog = a.entry ? h('span', { dir: 'ltr', class: `anime-badge s-${String(a.entry.status ?? '').toLowerCase()}` }, `${localDigits(a.entry.progress)}${a.episodes ? ` / ${localDigits(a.episodes)}` : ''}`) : null;
  const done = a.entry?.status === 'COMPLETED'; const part = !done && a.entry?.status === 'CURRENT' && a.episodes && a.entry.progress > 0 ? Math.min(1, a.entry.progress / a.episodes) : undefined;
  const card = h('button', { type: 'button', class: 'anime-card kc kc-poster', 'data-key': String(a.id), onclick: () => navigate(`/anime/${a.id}`), style: a.color ? { '--cover-color': a.color } : undefined },
    h('span', { class: 'anime-cover kc-pic' }, coverOf(a) ? h('img', { class: 'fade', src: coverOf(a), alt: '', loading: 'lazy', onload: fadeIn, onerror: (e: Event) => { const im = e.target as HTMLElement; const box = im.parentElement; im.remove(); if (box) putPlate(box, String(a.id)); } }) : icon('film'), done ? null : prog, part !== undefined ? progressBar(part) : null),
    h('span', { class: 'anime-text' }, h('span', { class: 'anime-title', dir: 'auto' }, titleOf(a)), h('span', { class: 'anime-facts dots' }, ...dotted(facts)), next, extra ?? null));
  if (!coverOf(a) || !a.color) putPlate(card.querySelector<HTMLElement>('.anime-cover')!, String(a.id));
  if (done) markWatched(card, card.querySelector('.anime-cover'));
  return titleMenu(markDub(card, a.id), itemOf(a));
}
export const fmtFormat = (f: string): string => ({ TV: 'TV', TV_SHORT: t('formatShort'), MOVIE: t('formatMovie'), SPECIAL: t('formatSpecial'), OVA: 'OVA', ONA: 'ONA', MUSIC: t('formatMusic') } as Record<string, string>)[f] ?? f;

/** Season pages fetched ahead (idle): used once, within ten minutes. */
const aheadPages = new Map<string, { at: number; v: { media: Anime[]; hasNext: boolean } }>();
const aheadPage = (k: string): { media: Anime[]; hasNext: boolean } | undefined => { const e = aheadPages.get(k); if (!e) return undefined; if (Date.now() - e.at > 10 * 60000) { aheadPages.delete(k); return undefined; } return e.v; };

/** (AniList profiles) A page drawn by views/aniProfile.ts once it is here. */
function profileHost(tab: string, q?: string): HTMLElement & { dispose?: () => void } {
  const v = h('div', { class: 'view' }) as HTMLElement & { dispose?: () => void }; let inner: (HTMLElement & { dispose?: () => void }) | null = null; let gone = false;
  v.dispose = () => { gone = true; inner?.dispose?.(); };
  void import('./aniProfile').then((m) => { if (gone) return; inner = m.profileRoute(tab, q); v.append(inner); });
  return v;
}
/** The AniList avatar at the end of the top bar, filled by views/aniProfile.ts. */
const avatarSlot = (): HTMLElement => { const b = h('button', { type: 'button', class: 'al-ava-btn' }) as HTMLButtonElement; void import('./aniProfile').then((m) => m.mountAvatar(b)); return b; };
const PROFILE_TABS = ['user', 'notifs', 'finduser', 'compare'];
export function animeView(tab?: AnimeTab, q?: string, preset?: Partial<al.SearchFilters>): HTMLElement & { dispose?: () => void } {
  if (tab && PROFILE_TABS.includes(tab)) return profileHost(tab, q);
  // (A computer has one search field, in the tab row; a phone opens the search page from its bar's search button.)
  const pc = document.documentElement.classList.contains('pc'); const bar = pc ? toolbarSearch('anime') : null;
  const stored = localStorage.getItem(TAB_KEY) as AnimeTab | null;
  let current: AnimeTab = tab ?? (stored === 'search' || (stored === 'mal' && !malOn()) ? null : stored) ?? 'discover';
  const body = h('div', { class: 'body anime-body' });
  const chips = tabLine(h('div', { class: 'chips filter-chips' }), body);
  const go = (k: AnimeTab) => { if (k === 'search' && current !== k) lastTab = current; current = k; if (k !== 'search') localStorage.setItem(TAB_KEY, k); navigate(`/anime?tab=${k}`, true); draw(); };
  const find = pc ? null : searchButton(() => current === 'search', (on, over) => go(on ? 'search' : (over as AnimeTab | undefined) ?? underSearch()), true);
  const root = h('div', { class: 'view anime-view' }, h('header', { class: 'topbar' }, h('div', { class: 'title' }, h('span', null, t('navAnime'))), h('div', { class: 'topbar-actions' }, find?.el ?? null, iconButton(pc ? 'puzzle' : 'settings', t('animeProviders'), () => navigate('/settings/anime')), avatarSlot())), chips, body) as HTMLElement & { dispose?: () => void };
  const TABS: [AnimeTab, string, string][] = [['discover', t('tvDiscover'), 'star'], ...(pc ? [] : [['search', t('search'), 'search'] as [AnimeTab, string, string]]), ['season', t('animeSeason'), 'calendar'], ['schedule', t('animeSchedule'), 'clock'], ['list', t('animeMyList'), 'bookmark'], ...(malOn() ? [['mal', 'MyAnimeList', 'bookmarkAdd'] as [AnimeTab, string, string]] : []), ['library', t('animeLibrary'), 'library'], ...(nativePlatform() === 'android' || nativePlatform() === 'desktop' ? [['downloads', t('navDownloads'), 'download'] as [AnimeTab, string, string]] : []), ...(al.linked() ? [['diary', t('animeDiary'), 'chart'] as [AnimeTab, string, string]] : [])];
  let timer = 0; let token = 0; let stopStages: (() => void) | null = null;
  const drawChips = () => { find?.draw(); chips.replaceChildren(...TABS.filter(([k]) => k !== 'search').map(([k, label, ic]) => h('button', { type: 'button', class: 'chip' + (current === k ? ' on' : ''), 'aria-pressed': String(current === k), onclick: () => go(k) }, icon(ic), label)), ...(bar ? [bar.el] : [])); };
  // (Only the rows near the screen are drawn: ui/vgrid.ts. One show that cannot be drawn — a missing title, cover or
  // date, a helper that throws — is left out; the rest stay.)
  const grid = (items: Anime[], extra?: (a: Anime) => HTMLElement | null) => vgrid(items, { cls: 'anime-grid kc-grid', card: (a) => animeCard(a, extra?.(a)) });
  /** The grid put in the box: the one there already given the new list (its cards on screen kept as they are), else a new one. */
  const putGrid = (box: HTMLElement, items: Anime[], extra: ((a: Anime) => HTMLElement | null) | undefined, empty: () => HTMLElement) => {
    if (!items.length) { box.replaceChildren(empty()); return; }
    const was = box.firstElementChild as VGridEl<Anime> | null;
    if (was?.vg && box.childElementCount === 1) was.vg.set(items, (a) => animeCard(a, extra?.(a))); else box.replaceChildren(grid(items, extra));
  };
  const spinner = () => skeletonGrid();
  const fail = (e: unknown) => h('p', { class: 'empty small' }, reasonOf(e));
  const sc = scope(); let topCtl: AbortController | null = null; // (the search's large first card, while it stands)
  /** A tab drawn by a module of its own: one that cannot be loaded says so, with «Try again», instead of an empty page. */
  const part = <M>(m: Promise<M>, my: number, show: (m: M) => void): void => void m.then((x) => { if (my === token) show(x); }).catch((e) => { console.error(e); if (my === token) body.replaceChildren(failBlock(Object.assign(new Error(), { kind: 'cut' }), () => draw())); });
  // (A show's card pointed at warms its page; what the next screens need fetched when idle — anime/idleWarm.ts.)
  const offHover = hoverWarm(root); let idleCtl = new AbortController();

  /** «+ Plan» on a card of a show not on the list (the Season Guide's quick add). */
  const planBtn = (a: Anime): HTMLElement | null => (!al.linked() || a.entry ? null : h('span', { class: 'plan-chip', role: 'button', tabindex: '0', onclick: async (e: Event) => { e.stopPropagation(); const el = e.currentTarget as HTMLElement; el.classList.add('busy'); try { const r = await al.planIfNew(a.id); a.entry = r.entry; el.replaceWith(h('span', { class: 'plan-chip done' }, icon('check'), statusName(r.entry.status))); } catch (er) { toast(String((er as Error).message ?? er), 'error'); el.classList.remove('busy'); } } }, icon('plus'), t('plan')));
  const draw = () => {
    if (current !== 'search') lastTab = current;
    drawChips(); if (bar) { bar.hooks.submit = undefined; bar.hooks.input = undefined; bar.hooks.change = undefined; bar.hooks.esc = undefined; if (current !== 'search') bar.input.value = ''; } window.clearInterval(timer); sc.stop(); topCtl?.abort(); topCtl = null; stopStages?.(); stopStages = null; const my = ++token; body.replaceChildren(); body.classList.remove('dc-page'); root.classList.remove('dc-home');
    root.classList.toggle('dc-on', current === 'discover');
    idleCtl.abort(); idleCtl = new AbortController(); const ahead: (() => unknown)[] = [() => import('./animeEntry')];
    if (current !== 'discover') ahead.push(() => import('./animeDiscover').then((m) => m.prefetchDiscover()));
    idleWarm(root, ahead, idleCtl.signal);
    if (current === 'discover') {
      part(import('./animeDiscover'), my, (m) => m.animeDiscover(body, { live: () => my === token, signal: sc.next(), retry: () => draw(), goTab: (k) => { current = k; localStorage.setItem(TAB_KEY, k); navigate(`/anime?tab=${k}`, true); draw(); body.scrollTop = 0; } }));
    } else if (current === 'search') {
      // Words, and AniList's filters (genres, tags, format, status, season, year, sort): any alone browses by it.
      // (Opened on a genre, a tag or a title from elsewhere: by that alone. A studio, a decade or an order left from an
      // earlier search narrowed it before, and most of a tag's shows were missing with nothing to say why.)
      // (The address names one genre or tag; what was added to it since is in the kept filters. The page drawn anew at that
      // place — Back to it, a genre left out for good from it — goes on with those, not with the bare genre again.)
      const f = searchFilters(), sig = preset ? JSON.stringify(preset) : ''; if (!preset) { if (q !== undefined) Object.assign(f, noFilters(), { q }); } else if (sig !== taken || (lastMove() === 'push' && visit !== takenAt)) Object.assign(f, noFilters(), preset);
      taken = sig; takenAt = visit; preset = undefined; q = undefined;
      const input = bar ? bar.input : h('input', { type: 'search', class: 'search-input', placeholder: t('animeSearchHint'), value: f.q ?? '', enterkeyhint: 'search' }) as HTMLInputElement; if (bar) input.value = f.q ?? '';
      const results = h('div'); const sNote = notice(); const active = h('div', { class: 'chip-row wrap anime-active' });
      // (Something to watch, picked at random among the 600 best known — a nudge when nothing comes to mind.)
      const lucky = h('button', { type: 'button', class: 'btn tonal small', title: t('animeLucky'), onclick: async () => { try { const r = await al.searchBy({ sort: 'POPULARITY_DESC', adult: getSettings().animeAdult }, 1 + Math.floor(Math.random() * 20)); const a = r.media[Math.floor(Math.random() * r.media.length)]; if (a) navigate(`/anime/${a.id}`); } catch (e) { toast(reasonOf(e), 'error'); } } }, icon('star'), t('animeLucky'));
      const fbadge = h('span', { class: 'af-badge', hidden: true }); const fbtn = h('button', { type: 'button', class: 'btn tonal small anime-filter-btn', onclick: () => filterSheet(f, () => { saveFilters(f); drawActive(); void run(); }) }, icon('filter'), t('animeFilters'), fbadge) as HTMLButtonElement;
      let runs = 0; let waits = false; let all: Anime[] = []; let rank = 0; /* how far down the list we are: AniList's pages hold 50 shows, the mirror's 25 */ let lost = false; /* nothing, or an old copy, on screen: asked again once back online */ const studioBox = h('div', { class: 'studio-box' });
      // (A search by words: its first show is the «Top match», large, with its sequels and prequels — views/searchTop.ts —;
      // the grid holds the rest.)
      const topBox = h('div', { class: 'top-box' }); let topN = 0;
      const drawTop = (words: boolean) => {
        const a = words ? all[0] : undefined; topN = a ? 1 : 0; if (a && topBox.dataset.id === String(a.id)) return;
        topCtl?.abort(); topCtl = null; topBox.replaceChildren(); topBox.dataset.id = a ? String(a.id) : ''; if (!a) return;
        const ctl = new AbortController(); topCtl = ctl;
        void import('./searchTop').then((m) => { if (!ctl.signal.aborted) topBox.replaceChildren(m.animeTopMatch(a, { name: titleOf, format: fmtFormat, signal: ctl.signal })); }).catch(() => undefined);
      };
      const drawActive = () => {
        const n = filterCount(f); fbadge.hidden = !n; fbadge.textContent = localDigits(n);
        const x = (label: string, rm: () => void, cls = '') => h('button', { type: 'button', class: 'chip small on ' + cls, onclick: () => { rm(); saveFilters(f); drawActive(); void run(); } }, h('span', { dir: 'auto' }, label), icon('close'));
        active.replaceChildren(...(f.studios ?? []).map((s) => x(s.name, () => { f.studios = f.studios!.filter((y) => y.id !== s.id); }, 'studio')), ...(f.genres ?? []).map((g) => x(genreName(g), () => { f.genres = f.genres!.filter((y) => y !== g); })), ...(f.tags ?? []).map((g) => x(`#${g}`, () => { f.tags = f.tags!.filter((y) => y !== g); })), ...(f.notTags ?? []).map((g) => x(`−${g}`, () => { f.notTags = f.notTags!.filter((y) => y !== g); }, 'not')),
          ...(f.formats ?? []).map((g) => x(fmtFormat(g), () => { f.formats = f.formats!.filter((y) => y !== g); })), ...(f.status ? [x(t(STATUS_LABEL[f.status] as 'animeAired'), () => { f.status = undefined; })] : []),
          ...(f.season ? [x(seasonName(f.season), () => { f.season = undefined; })] : []), ...(f.year ? [x(localDigits(f.year), () => { f.year = undefined; })] : []), ...(f.minScore ? [x(`≥ ${localDigits(f.minScore)}%`, () => { f.minScore = undefined; })] : []), ...(f.from ? [x(f.to && f.to - f.from === 9 && f.from % 10 === 0 ? t('dcDecade', { y: localDigits(f.from), z: localDigits(f.from + 9) }) : `${localDigits(f.from)}–${localDigits(f.to ?? '')}`, () => { f.from = undefined; f.to = undefined; })] : []),
          ...(n ? [h('button', { type: 'button', class: 'chip small text', onclick: () => { Object.assign(f, noFilters(), { q: f.q }); saveFilters(f); drawActive(); void run(); } }, t('clearAll'))] : []));
      };
      const more = h('button', { type: 'button', class: 'btn tonal small anime-more', hidden: true, onclick: () => void run(true) }, t('loadMore')) as HTMLButtonElement; const mw = moreWaits(more);
      // (Nothing asked for: what was searched before, the genres in one line, and what is trending now, as long as it is scrolled.)
      const genreRow = oneLine(h('div', { class: 'chip-row genre-start' })); const homeHead = (): HTMLElement[] => { if (!genreRow.childElementCount) void tagSuggestions(genreRow, (g) => { f.genres = [g]; saveFilters(f); drawActive(); body.scrollTop = 0; void run(); }); return [historyChips('anime', (w) => { input.value = w; void run(); }), wholeApp(() => input.value), genreRow, h('h3', { class: 'lib-h' }, t('dcTrendingToday'))].filter((x): x is HTMLElement => !!x); };
      // (The next page asked as the list's foot is scrolled near; the button stays for the keyboard and after a failure.)
      const nearEnd = whenNearEnd(more, () => void run(true));
      let used: string | undefined; let paintedAs: string | undefined;
      const run = async (next = false, tries = 0, t0 = Date.now()) => {
        f.q = input.value.trim(); saveFilters(f); const mine = ++runs;
        const any = f.q || f.genres?.length || f.tags?.length || f.notTags?.length || f.formats?.length || f.status || f.season || f.year || f.minScore || f.from || f.sort;
        const by: al.SearchFilters = any ? f : { sort: 'TRENDING_DESC' }; const adult = getSettings().animeAdult; const lead = any ? [] : next ? [] : homeHead();
        // (A search by filters alone — a genre, a season, a decade — has its last good answer kept: painted at once with the
        // quiet mark, so a busy catalogue never leaves it empty. Searches by words are not kept on the device.)
        const skey = !any ? `searchhome:${adult ? 1 : 0}:${al.user()?.id ?? 0}` : !f.q ? `search:${JSON.stringify({ ...f, q: undefined, adult, u: al.user()?.id ?? 0, ...(heldOut('anime').length || heldOut('tags').length ? { out: [heldOut('anime', f.genres), heldOut('tags', f.tags)] } : {}) })}` : '';
        // (The first time, Discover's own trending row stands in for the first page while it is asked for.)
        const dc = !any && !next ? cached<al.DiscoverData>(`discover:v2:${adult ? 1 : 0}`)?.v : undefined;
        const kept = next || !skey ? null : cached<{ media: Anime[]; hasNext: boolean }>(skey) ?? (dc?.trending?.length && dc.u === (al.user()?.id ?? 0) ? { at: 0, v: { media: animeKept(dc.trending), hasNext: false } } : null);
        const paint = (r: { media: Anime[]; hasNext: boolean }, same = next) => { const seen = new Set(all.map((a) => a.id)); all = all.concat(r.media.filter((a) => !seen.has(a.id))); results.classList.remove('refreshing'); mw.off(); const vg = results.querySelector<VGridEl<Anime>>(':scope > .vgrid')?.vg; if (same && vg && all.length && used === paintedAs) { drawTop(!!f.q); vg.set(all.slice(topN)); } else { paintedAs = used; drawTop(!!f.q); results.replaceChildren(...lead, ...(used && all.length ? [h('p', { class: 'hint small' }, t('searchShowingFor', { q: used }))] : []), studioBox, topBox, all.length ? grid(all.slice(topN)) : h('p', { class: 'empty small' }, t('noResults')), more); } more.hidden = !r.hasNext; nearEnd.again(); };
        lost = !next;
        if (!next) { rank = 0; all = []; more.hidden = true; mw.off(); used = undefined; sNote.clear(); if (kept && restFor(skey)) { paint(kept.v); return; } if (kept) { paint(kept.v); sNote.refreshing(); } else if (any && results.querySelector('.vgrid, .anime-grid, .grid, .empty:not(.net-fail)')) results.classList.add('refreshing'); else results.replaceChildren(...lead, spinner()); } else mw.on();
        // (Still nothing after a while — AniList held for a minute, an answer that never comes —: said, with «Try again»; what comes later still takes its place.)
        if (!next && !kept) window.setTimeout(() => { if (my !== token || mine !== runs || all.length || !(results.querySelector('.kc-grid-skel') || results.classList.contains('refreshing'))) return; results.classList.remove('refreshing'); results.replaceChildren(...lead, failBlock(slowFault(waits), () => void run())); }, Math.max(al.scaled(300), al.scaled(SLOW_MS) - (Date.now() - t0)));
        const shown = () => !!kept || !!results.querySelector('.vgrid, .anime-grid, .grid');
        let partly = false; let from = 'anilist'; const had = all; const old = kept ? [] : had;
        const net: al.HybridNet = { signal: sc.next(), have: !!kept, onSource: (x) => { from = x; },
          // (The first shows there are — the mirror's while AniList is slow, AniList's own while more are looked for —, at once.)
          part: (r: al.SearchPage) => { if (my !== token || mine !== runs || kept || !r.media.length) return; partly = true; used = next ? used : r.used; all = old; paint({ ...r, hasNext: false }, next); }, onWait: (n) => { if (my !== token || mine !== runs) return; waits = n > 0; if (n > 0 && shown()) sNote.refreshing(); } };
        try {
          const r = await al.searchBy({ ...by, adult }, Math.floor(rank / 50) + 1, net, Math.floor(rank / 25) + 1); if (my !== token || mine !== runs) return; sNote.clear(); lost = false;
          rank = from === 'mirror' ? (Math.floor(rank / 25) + 1) * 25 : (Math.floor(rank / 50) + 1) * 50;
          if (!next) used = r.used; all = next ? had : []; paint(r, next || partly);
          if (!next && skey && r.media.length && !r.media.some((x) => x.mirror)) keep(skey, { media: r.media, hasNext: r.hasNext });
          if (!next && skey) refreshedOk(skey);
          // (Studios whose name matches the words: a row of them above the shows, each opening its works. Asked for only when
          // the words look like a studio's name, or found no show: it is a request of AniList's thirty a minute.)
          if (!next && f.q && f.q.length >= 2) { const words = f.q; void import('../anime/studioWords').then((w) => (mine === runs && (!r.media.length || w.looksLikeStudio(words, al.studioNames())) ? al.searchStudios(words, { signal: net.signal }) : [])).then(async (ss) => { if (mine !== runs || my !== token || !ss.length) return; const { rail, tile, hueOf } = await import('../ui/discover'); const { studioPath } = await import('./animeDiscover'); const r2 = rail(t('dcStudios'), 'apps', { kind: 'square' }); r2.fill(ss.slice(0, 10).map((s) => tile({ image: s.image, label: s.name, sub: s.count ? countWorks(s.count) : undefined, color: s.color ?? hueOf(s.name), onClick: () => navigate(studioPath(s.id, s.name)) }, true))); studioBox.replaceChildren(r2.el); }).catch(() => undefined); }
        } catch (e) {
          if (mine !== runs || my !== token || al.faultKind(e) === 'cancelled') return;
          const busy = al.faultKind(e) === 'busy' || al.isLimited(e);
          const again = (ms: number, n: number) => { window.setTimeout(() => { if (my === token && mine === runs) void run(false, n, t0); }, ms); };
          if (next) { if (partly) { all = had; results.querySelector<VGridEl<Anime>>(':scope > .vgrid')?.vg?.set(all.slice(topN)); more.hidden = false; } mw.failed(e, tries, () => { if (my === token && mine === runs) void run(true, tries + 1); }); return; }
          // (The kept answer on screen and AniList only asked to slow down: nothing said; asked again after the pause.)
          if (kept && busy) { sNote.refreshing(); again(Math.max(al.scaled(1500), al.heldFor(e) + 400), tries); return; }
          if (kept) { sNote.failed(e, false, () => void run(), skey); return; }
          // (A first part on screen — some shows found before it failed —: kept, the failure said above it.)
          if (partly) { sNote.failed(e, true, () => void run(), ''); return; }
          // (Nothing to show: asked again by itself at 5 s — nothing said before — and at 15 s, the failure said meanwhile.)
          const wait = reaskIn(tries, t0, e); if (wait !== null && tries === 0) { again(wait, 1); return; }
          sNote.clear(); results.classList.remove('refreshing'); all = []; results.replaceChildren(...lead, failBlock(e, () => void run()));
          if (wait !== null) again(wait, tries + 1);
        }
      };
      // (The connection back: what it kept from us is asked for again by itself.)
      onBackOnline(results, () => { if (my === token && lost) void run(); });
      const submit = () => { if (linkGo('anime', input.value)) return; void run(); };
      const typed = debounce(() => void run(), 300);
      if (bar) {
        bar.hooks.submit = submit; bar.hooks.input = typed; bar.hooks.change = () => rememberSearch('anime', input.value);
        // (Esc in the field: back to the tab the search was opened from.)
        bar.hooks.esc = () => { current = underSearch(); navigate(`/anime?tab=${current}`, true); draw(); };
      } else { input.addEventListener('input', typed); input.addEventListener('change', () => rememberSearch('anime', input.value)); }
      body.append(h('form', { class: 'search-form row' + (bar ? ' pc-filters' : ''), onsubmit: (e: Event) => { e.preventDefault(); submit(); } }, ...(bar ? [] : [input]), fbtn, lucky), active, sNote.el, results);
      // (On the phone the box is not entered by itself: the keyboard would cover what is there to browse.)
      drawActive(); void run(); if (pc) setTimeout(() => input.focus(), 50);
    } else if (current === 'season') {
      let at = al.seasonOf(); let adult = getSettings().animeAdult; let leftovers = false; let sort = 'POPULARITY_DESC';
      const head = h('div', { class: 'season-head' }); const list = h('div');
      let loads = 0; let partialTries = 0;
      // (The pages already fetched in this load and its retries: a retry after a pause asks only for the missing ones.)
      let got = new Map<string, { media: Anime[]; hasNext: boolean }>();
      type Chart = { r: Anime[]; fits?: Record<number, number>; partial?: boolean };
      // (The header is built once; a load only updates its words, so the button just pressed keeps the focus.)
      const title = h('h2'); const leftChip = h('button', { type: 'button', class: 'chip', onclick: () => { leftovers = !leftovers; load(); } }, t('animeLeftovers'));
      const sortText = h('span'); const sortChip = h('button', { type: 'button', class: 'chip', onclick: () => { const order = ['POPULARITY_DESC', 'SCORE_DESC', 'START_DATE', ...(al.linked() || tastePicks().length ? ['FOR_YOU'] : [])] /* (signed out: by the genres picked at the first start, anime/guide.ts) */; sort = order[(order.indexOf(sort) + 1) % order.length]; load(); } }, icon('sort'), sortText);
      head.append(iconButton('chevronLeft', t('back'), () => { at = al.seasonShift(at, -1); load(); }), title, iconButton('chevronRight', t('next'), () => { at = al.seasonShift(at, 1); load(); }), h('div', { class: 'grow' }), leftChip, sortChip);
      // (The next season's first page asked ahead when idle: going on to it paints at once.)
      const idleSig = idleCtl.signal;
      ahead.push(() => {
        if (leftovers) return; const w = al.seasonShift(at, 1); const so = sort === 'FOR_YOU' ? 'POPULARITY_DESC' : sort; const ak = `${w.season}${w.year}:${so}:${adult ? 1 : 0}:1:${al.user()?.id ?? 0}`;
        if (aheadPage(ak)) return;
        return al.warmAhead((net) => al.seasonChart(w.season, w.year, { adult, sort: so, page: 1, net: { ...net, have: true } }).then((c) => { if (!c.media.some((x) => x.mirror)) { aheadPages.set(ak, { at: Date.now(), v: c }); if (aheadPages.size > 6) aheadPages.delete(aheadPages.keys().next().value!); } }), idleSig);
      });
      const load = (auto = false) => {
        if (!auto) { partialTries = 0; got = new Map(); } const mine = ++loads; const sig = sc.next(); const lo = leftovers; const by = sort; const when = at;
        title.textContent = `${seasonName(at.season)} ${localDigits(at.year)}`; leftChip.classList.toggle('on', leftovers);
        sortText.textContent = t(sort === 'POPULARITY_DESC' ? 'sortPopular' : sort === 'SCORE_DESC' ? 'sortScore' : sort === 'FOR_YOU' ? 'sortForYou' : 'sortDate');
        // «For you»: the season in the order of your taste, each card with how well it fits. (The cards already on screen
        // are kept — the same nodes, their covers not loaded again — and the new ones added in order.)
        const render = (c: Chart, box: HTMLElement) => {
          const { fits } = c, r = animeKept(c.r);
          putGrid(box, r, fits ? (a) => { const f = fits[a.id] ?? 0; const pl = planBtn(a); return h('span', { class: 'anime-fit' }, h('b', null, `${localDigits(f)}%`), ' ', t('fitForYou'), pl); } : planBtn, () => h('p', { class: 'empty small' }, t('noResults')));
        };
        const ck = `season:${when.season}${when.year}:${lo ? 'left' : by}:${adult ? 1 : 0}:${al.user()?.id ?? 0}`;
        netLoad<Chart>({
          host: list, signal: sig, live: () => my === token && mine === loads, key: ck, empty: (c) => !c.r.length || !!c.partial, show: render,
          ask: async (net, part) => {
            if (lo) { const p = al.seasonShift(when, -1); return { r: await al.leftovers(p.season, p.year, adult, net) }; }
            const r: Anime[] = []; const seen = new Set<number>(); const so = by === 'FOR_YOU' ? 'POPULARITY_DESC' : by;
            // (The four pages are asked together, through the one queue (two at a time), and painted in order: the first as
            // soon as it comes. Pages 2 and on are asked without waiting on a pause: AniList held or failing, the pages
            // already there are the answer for now — shown, not kept — and only the missing pages are asked again by
            // themselves after the pause. A page past the last is not sent: it is dropped from the queue once an earlier
            // page says there is no next one.)
            let partial = false; const rest = new AbortController(); const stopRest = () => rest.abort(); net.signal?.addEventListener('abort', stopRest, { once: true });
            const pk = (page: number) => `${when.season}${when.year}:${so}:${adult ? 1 : 0}:${page}`;
            // (How many pages the chart had the last time: those are asked at once; with nothing kept, the first alone,
            // then all the others together once it says there are more — never a page past the last.)
            const known = cached<Chart>(ck)?.v.r.length ?? 0; const first = Math.min(4, Math.max(1, Math.ceil(known / 50)));
            const start = (page: number) => {
              const had = got.get(pk(page)) ?? aheadPage(`${pk(page)}:${al.user()?.id ?? 0}`); if (had) return Promise.resolve(had);
              const p = page === 1 ? al.seasonChart(when.season, when.year, { adult, sort: so, page, net: by !== 'FOR_YOU' ? { ...net, part: (x: { media: Anime[] }) => part({ r: x.media }) } as al.HybridNet : net })
                : al.seasonChart(when.season, when.year, { adult, sort: so, page, net: { ...net, signal: rest.signal, quick: true } });
              p.then((c) => { if (!c.media.some((x) => x.mirror)) got.set(pk(page), c); }, () => undefined);
              return p;
            };
            const pages: Promise<{ media: Anime[]; hasNext: boolean }>[] = []; for (let page = 1; page <= first; page++) pages.push(start(page));
            try {
              for (let i = 0; i < 4; i++) {
                if (i === 1) for (let page = pages.length + 1; page <= 4; page++) pages.push(start(page));
                let c: { media: Anime[]; hasNext: boolean };
                if (i === 0) c = await pages[0];
                else { try { c = await pages[i]; } catch (e) { if (al.faultKind(e) === 'cancelled' || al.faultKind(e) === 'bad') throw e; partial = true; break; } }
                for (const x of c.media) if (!seen.has(x.id)) { seen.add(x.id); r.push(x); } if (by !== 'FOR_YOU') part({ r: [...r] }); if (!c.hasNext) break;
              }
            // (A page that failed leaves the later ones running: what they bring is kept for the retry.)
            } finally { if (!partial) { stopRest(); net.signal?.removeEventListener('abort', stopRest); } }
            if (partial && partialTries++ < 3) { const again = mine; window.setTimeout(() => { if (my === token && again === loads) load(true); }, Math.max(al.scaled(3000), al.heldFor() + 600)); }
            if (by !== 'FOR_YOU') return { r, partial };
            const w = await guide.taste(net).catch((e) => { if (al.faultKind(e) === 'cancelled') throw e; return new Map<string, number>(); });
            const fits: Record<number, number> = {}; for (const a of r) { try { fits[a.id] = guide.fit(a, w); } catch { fits[a.id] = 0; } }
            return { r: [...r].sort((x, y) => fits[y.id] - fits[x.id]), fits };
          },
        });
      };
      body.append(head, list); load();
      timer = tickCountdowns(list);
    } else if (current === 'schedule' && localStorage.getItem('kt.cal.view') === 'month') {
      // (The month calendar, TV and anime together: views/releaseCal.ts; its «Week» comes back here.)
      part(import('./releaseCal'), my, (m) => m.releaseCal(body, { from: 'anime', live: () => my === token, week: () => draw() }));
    } else if (current === 'schedule') {
      const list = h('div'); const mineRow = h('div', { class: 'chip-row wrap tv-sched-head joined' }); let onlyMine = localStorage.getItem('kt.anime.schedMine') === '1'; const mineIds = myAnimeIds();
      const views = h('div', { class: 'chip-row wrap rc-views' }, h('button', { type: 'button', class: 'chip small on', 'aria-pressed': 'true' }, t('calWeek')), h('button', { type: 'button', class: 'chip small', 'aria-pressed': 'false', onclick: () => { try { localStorage.setItem('kt.cal.view', 'month'); } catch { /* full */ } draw(); } }, t('calMonth')));
      body.append(h('div', { class: 'sched-bar' }, views, mineRow), list);
      const showSched = (all: al.AiringItem[], box: HTMLElement): void => {
        // («Yours»: the shows on your list — not dropped or finished —, with an alert on, or in your files.)
        const isMine = (it: al.AiringItem) => isMyAnime(mineIds, it.media.id, it.media.entry?.status); const mineN = all.filter(isMine).length;
        const chip = (on: boolean, label: string, v: boolean) => h('button', { type: 'button', class: 'chip small' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: () => { onlyMine = v; try { localStorage.setItem('kt.anime.schedMine', v ? '1' : '0'); } catch { /* full */ } showSched(all, box); } }, label);
        mineRow.replaceChildren(chip(!onlyMine, t('tvAll'), false), chip(onlyMine, mineN ? `${t('tvSchedMine')} · ${localDigits(mineN)}` : t('tvSchedMine'), true));
        const items = onlyMine ? all.filter(isMine) : all;
        const now = Math.floor(Date.now() / 1000);
        const days = new Map<string, HTMLElement[]>(); const shown: al.AiringItem[] = [];
        let df: Intl.DateTimeFormat, tf: Intl.DateTimeFormat;
        try { df = new Intl.DateTimeFormat(dateLocale('prose'), { weekday: 'long', day: 'numeric', month: 'long' }); tf = new Intl.DateTimeFormat(dateLocale('data'), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); } catch { df = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' }); tf = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); }
        // (A row that cannot be drawn is left out; the day and the rest stay.)
        for (const it of items) {
          try {
            const row = titleMenu(h('button', { type: 'button', class: 'sched-row' + (it.airingAt <= now ? ' aired' : ''), onclick: () => navigate(`/anime/${it.media.id}`) },
              h('span', { class: 'sched-time', dir: 'ltr' }, tf.format(new Date(it.airingAt * 1000))), coverOf(it.media) ? h('img', { src: coverOf(it.media), alt: '', loading: 'lazy' }) : h('span', { class: 'sched-noimg' }),
              h('span', { class: 'grow' }, h('span', { class: 'anime-title', dir: 'auto' }, titleOf(it.media)), h('small', { class: 'src' }, `${t('episodeN', { n: it.episode })}${it.media.episodes ? ` / ${localDigits(it.media.episodes, 'prose')}` : ''}${it.media.entry?.status ? ` · ${statusName(it.media.entry.status)}` : ''}`)),
              h('span', { class: 'sched-until' }, it.airingAt <= now ? t('animeAiredNow') : fmtUntil(it.airingAt - now))), itemOf(it.media));
            const k = df.format(new Date(it.airingAt * 1000)); (days.get(k) ?? days.set(k, []).get(k)!).push(row); shown.push(it);
          } catch { /* left out */ }
        }
        box.replaceChildren(...[...days].map(([day, rows]) => h('section', { class: 'sched-day' }, h('h3', null, day), ...rows)));
        if (!days.size) box.replaceChildren(onlyMine ? emptyPlace('clock', t('tvSchedMine'), t('tvSchedMineNone'), ['star', t('tvDiscover'), () => navigate('/anime?tab=discover')]) : emptyPlace('clock', t('animeSchedule'), t('calWeekNone')));
        window.clearInterval(timer);
        timer = window.setInterval(() => { const n = Math.floor(Date.now() / 1000); box.querySelectorAll<HTMLElement>('.sched-row').forEach((row, i) => { const it = shown[i]; if (!it) return; const u = row.querySelector('.sched-until'); if (!u) return; u.textContent = it.airingAt <= n ? t('animeAiredNow') : fmtUntil(it.airingAt - n); row.classList.toggle('aired', it.airingAt <= n); }); }, 30000);
      };
      netLoad<al.AiringItem[]>({
        host: list, signal: sc.next(), live: () => my === token, key: `schedule:${getSettings().animeAdult ? 1 : 0}:${al.user()?.id ?? 0}`, empty: (x) => !x.length,
        ask: async (net, part) => { const now = Math.floor(Date.now() / 1000); const keep = (xs: al.AiringItem[]) => xs.filter((x) => getSettings().animeAdult || !x.media.isAdult); return keep(await al.airing(now - 6 * 3600, now + 7 * 86400, { ...net, part: (x: al.AiringItem[]) => part(keep(x)) } as al.HybridNet, getSettings().animeAdult)); },
        show: showSched,
      });
    } else if (current === 'mal') {
      part(import('./animeMal'), my, (m) => m.malTab(body, { live: () => my === token, redraw: () => draw() }));
    } else if (current === 'library') {
      part(import('./animeLibrary'), my, (m) => m.libraryTab(body, () => my === token));
    } else if (current === 'downloads') {
      part(import('./stages'), my, (m) => { stopStages = m.renderStages(body, 'anime', q); });
    } else if (current === 'diary') {
      const sub = oneLine(h('div', { class: 'chip-row wrap list-status' })); const out = h('div'); body.append(sub, out); let which = localStorage.getItem('kt.anime.diary') ?? 'calendar';
      const drawSub = () => sub.replaceChildren(...([['calendar', t('diaryCalendar')], ['unfinished', t('diaryUnfinished')], ['year', t('diaryYear')]] as const).map(([k, l]) => h('button', { type: 'button', class: 'chip small' + (which === k ? ' on' : ''), onclick: () => { which = k; try { localStorage.setItem('kt.anime.diary', k); } catch { /* none */ } drawSub(); show(); } }, l)));
      let acts: Awaited<ReturnType<typeof guide.activities>> | null = null;
      let shows = 0;
      type Diary = { u?: Awaited<ReturnType<typeof guide.unfinished>>; acts?: Awaited<ReturnType<typeof guide.activities>> };
      const show = () => {
        const mine = ++shows; const w = which;
        netLoad<Diary>({
          // (Kept, so it is there at once the next time; its newest days first, the older ones as their pages come.)
          host: out, signal: sc.next(), live: () => my === token && mine === shows, key: `diary:${w === 'unfinished' ? 'u' : 'acts'}:${al.user()?.id ?? 0}`, empty: (d) => !(d.u ?? d.acts)?.length,
          ask: async (net, part) => { if (w === 'unfinished') return { u: await guide.unfinished(net) }; let first = !(net as al.HybridNet).have; acts ??= await guide.activities(12, net, (v) => { if (first) part({ acts: v }); first = false; }); return { acts }; },
          show: (d, box) => {
            if (d.u) { const u = d.u; box.replaceChildren(u.length ? grid(u.map((x) => x.a), (a) => { const x = u.find((y) => y.a.id === a.id)!; return h('span', { class: 'anime-facts' }, [x.behind ? t('diaryBehind', { n: countEpisodes(x.behind) }) : '', new Intl.DateTimeFormat(dateLocale('prose'), { day: 'numeric', month: 'short' }).format(new Date(x.updatedAt * 1000))].filter(Boolean).join(' · ')); }) : h('p', { class: 'empty small' }, t('animeListEmpty'))); return; }
            if (w === 'calendar') box.replaceChildren(diaryCalendar(guide.diaryDays(d.acts!))); else box.replaceChildren(diaryYear(d.acts!));
          },
        });
      };
      drawSub(); show();
    } else {
      if (!al.linked()) { body.append(h('div', { class: 'empty' }, h('div', { class: 'glyph' }, icon('user')), h('h2', null, t('animeMyList')), h('p', null, t('anilistLinkFirst')), h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn primary', onclick: () => void import('./anilistLink').then((m) => m.anilistSignIn(() => draw())) }, icon('user'), t('anilistSignInWith'))))); return; }
      const stats: (AlStatus | 'ALL' | 'SEQUELS')[] = ['CURRENT', 'PLANNING', 'PAUSED', 'COMPLETED', 'DROPPED', 'REPEATING', 'SEQUELS'];
      let which = (localStorage.getItem('kt.anime.listStatus') as AlStatus | 'SEQUELS' | null) ?? 'CURRENT';
      const sChips = oneLine(h('div', { class: 'chip-row wrap list-status' }));
      const drawS = () => sChips.replaceChildren(...stats.map((st) => h('button', { type: 'button', class: 'chip small' + (which === st ? ' on' : ''), onclick: () => { which = st as AlStatus; try { localStorage.setItem('kt.anime.listStatus', which); } catch { /* none */ } drawS(); loadList(); } }, st === 'SEQUELS' ? t('missedSequels') : statusName(st as AlStatus))));
      drawS();
      const list = h('div'); body.append(sChips, list);
      let loadsL = 0;
      const loadList = () => {
        const mine = ++loadsL; const st = which; const base = { host: list, signal: sc.next(), live: () => my === token && mine === loadsL, key: `list:${al.user()?.id ?? 0}:${st}` };
        // The missed sequels: the shows you finished whose sequel you have not started.
        if (st === 'SEQUELS') { netLoad<Awaited<ReturnType<typeof al.missedSequels>>>({ ...base, empty: (x) => !x.length, ask: (net) => al.missedSequels(net), show: (ms, box) => { box.replaceChildren(ms.length ? h('div', { class: 'sequel-list' }, ...ms.map((m) => titleMenu(h('button', { type: 'button', class: 'result-row', onclick: () => navigate(`/anime/${m.sequel.id}`) }, icon('chevronRight'), h('span', { class: 'grow' }, h('span', { class: 'result-title', dir: 'auto' }, m.sequel.title), h('small', { class: 'src', dir: 'auto' }, t('sequelOf', { title: titleOf(m.from) })))), animeItem(m.sequel)))) : h('p', { class: 'empty small' }, t('noSequels'))); } }); return; }
        netLoad<Anime[]>({
          ...base, empty: (x) => !x.length,
          ask: async (net) => { const r = await al.myList(st as AlStatus, net); r.sort((a, b) => { const an = a.nextAiring ? 1 : 0, bn = b.nextAiring ? 1 : 0; const ar = a.entry && (a.nextAiring ? a.nextAiring.episode - 1 : a.episodes ?? 0) > a.entry.progress ? 1 : 0, br = b.entry && (b.nextAiring ? b.nextAiring.episode - 1 : b.episodes ?? 0) > b.entry.progress ? 1 : 0; return br - ar || bn - an; }); return r; },
          show: (r, box) => { putGrid(box, r, (a) => { const ready = a.entry && (st === 'CURRENT' || st === 'REPEATING') ? (a.nextAiring ? a.nextAiring.episode - 1 : a.episodes ?? 0) - a.entry.progress : 0; return ready > 0 ? h('span', { class: 'anime-ready' }, icon('download'), readyText(ready)) : null; }, () => emptyPlace('bookmark', statusName(st as AlStatus), t('animeListEmpty'), ['star', t('tvDiscover'), () => navigate('/anime?tab=discover')])); },
        });
      };
      loadList(); timer = tickCountdowns(list);
    }
  };
  // (The kept lists read into memory first — a moment, once a session —, so the tab is painted from them in one go.)
  if (warmed()) draw(); else { const was = token; drawChips(); body.replaceChildren(spinner()); void ready().then(() => { if (token === was) draw(); }); }
  // (Pulled down at the top: the open tab read again.)
  const unPull = pullToRefresh(root, () => { const y = body.scrollTop; stale(`${current}:`); aheadPages.clear(); if (current === 'discover') stale('list:'); draw(); body.scrollTop = y; }, { scroller: () => body });
  root.dispose = () => { window.clearInterval(timer); stopStages?.(); token++; sc.stop(); topCtl?.abort(); unPull(); offHover(); idleCtl.abort(); find?.dispose(); };
  return root;
}
/** «٣ حلقات للمشاهدة» — the count with its noun in Arabic and English; CJK strings carry their own counter. */
const readyText = (n: number): string => (getLang() === 'ar' || getLang() === 'en' ? t('animeEpisodesReady', { n: countEpisodes(n) }) : t('animeEpisodesReady', { n }));
export const statusName = (s: al.AlStatus): string => t(({ CURRENT: 'statusWatching', PLANNING: 'statusPlanning', COMPLETED: 'statusCompleted', PAUSED: 'statusPaused', DROPPED: 'statusDropped', REPEATING: 'statusRepeating' } as const)[s]);

/** The year as a heatmap of episodes watched (each day a square, darker for more), and the days listed below; on a phone
 *  one month at a time instead (the year's squares would be 12 px there). */
function diaryCalendar(days: Map<string, guide.DiaryDay>): HTMLElement {
  const year = new Date().getFullYear(); let shownYear = year;
  const box = h('div', { class: 'diary' }); const detail = h('div', { class: 'diary-day' });
  const draw = () => {
    const start = new Date(shownYear, 0, 1); const cells: HTMLElement[] = []; const lead = start.getDay();
    for (let i = 0; i < lead; i++) cells.push(h('i', { class: 'hm empty' }));
    for (let d = new Date(start); d.getFullYear() === shownYear; d.setDate(d.getDate() + 1)) {
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; const day = days.get(key);
      const n = day ? day.items.reduce((s, x) => s + Math.max(1, x.episodes.length), 0) : 0; const lvl = n === 0 ? 0 : n < 2 ? 1 : n < 4 ? 2 : n < 8 ? 3 : 4;
      const cell = h('button', { type: 'button', class: `hm l${lvl}`, title: key, onclick: () => showDay(key) }); cells.push(cell);
    }
    box.replaceChildren(h('div', { class: 'season-head' }, iconButton('chevronLeft', t('back'), () => { shownYear--; draw(); }), h('h2', null, localDigits(shownYear, 'prose')), iconButton('chevronRight', t('next'), () => { if (shownYear < year) { shownYear++; draw(); } })), h('div', { class: 'heatmap' }, ...cells), detail);
    const recent = [...days.keys()].filter((k) => k.startsWith(String(shownYear))).sort().pop(); if (recent) showDay(recent); else detail.replaceChildren();
    // (Today's end of the year in view.)
    requestAnimationFrame(() => { const hm = box.querySelector<HTMLElement>('.heatmap'); if (hm) hm.scrollLeft = hm.scrollWidth; });
  };
  const showDay = (key: string) => { const d = days.get(key); const df = new Intl.DateTimeFormat(dateLocale('prose'), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); detail.replaceChildren(h('h3', null, df.format(new Date(`${key}T12:00:00`))), ...(d ? d.items.map((it) => titleMenu(h('button', { type: 'button', class: 'sched-row', onclick: () => navigate(`/anime/${it.id}`) }, it.cover ? h('img', { src: it.cover, alt: '', loading: 'lazy' }) : h('span', { class: 'sched-noimg' }), h('span', { class: 'grow' }, h('span', { class: 'anime-title', dir: 'auto' }, it.title), h('small', { class: 'src' }, it.episodes.length ? t('diaryEpisodes', { n: [...new Set(it.episodes)].sort((a, b) => a - b).map((x) => localDigits(x, 'prose')).join('، ') }) : statusText(it.status)))), animeItem(it))) : [h('p', { class: 'empty small' }, t('diaryNothing'))])); };
  if (matchMedia('(max-width: 599px)').matches) { box.replaceChildren(diaryMonth(days, showDay), detail); return box; }
  draw(); return box;
}
const statusText = (s: string) => (/completed/.test(s) ? t('statusCompleted') : /dropped/.test(s) ? t('statusDropped') : /paused/.test(s) ? t('statusPaused') : /plans/.test(s) ? t('statusPlanning') : s);
/** The year in review: episodes, hours, shows, the longest streak, the busiest day, months, top shows, genres, studios. */
function diaryYear(acts: Awaited<ReturnType<typeof guide.activities>>): HTMLElement {
  let y = new Date().getFullYear(); const box = h('div', { class: 'diary' });
  const draw = () => {
    const r = guide.yearReview(acts, y); const max = Math.max(1, ...r.months);
    const stat = (v: string, l: string) => h('div', { class: 'stat' }, h('b', null, v), h('small', null, l));
    const bars = (rows: [string, number][]) => h('div', { class: 'bars' }, ...rows.map(([k, v]) => h('div', { class: 'bar-row' }, h('span', { class: 'grow', dir: 'auto' }, k), h('i', { style: { inlineSize: `${(v / Math.max(1, rows[0]?.[1] ?? 1)) * 60}%` } }), h('small', null, localDigits(v, 'prose')))));
    const mf = new Intl.DateTimeFormat(dateLocale('prose'), { month: 'short' });
    box.replaceChildren(h('div', { class: 'season-head' }, iconButton('chevronLeft', t('back'), () => { y--; draw(); }), h('h2', null, localDigits(y, 'prose')), iconButton('chevronRight', t('next'), () => { if (y < new Date().getFullYear()) { y++; draw(); } })),
      h('div', { class: 'stats' }, stat(localDigits(r.episodes, 'prose'), t('diaryStatEpisodes')), stat(localDigits(Math.round(r.minutes / 60), 'prose'), t('diaryStatHours')), stat(localDigits(r.shows, 'prose'), t('diaryStatShows')), stat(localDigits(r.completed, 'prose'), t('statusCompleted')), stat(localDigits(r.longestStreak, 'prose'), t('diaryStatStreak'))),
      ...(r.busiest ? [h('p', { class: 'src' }, t('diaryBusiest', { date: new Intl.DateTimeFormat(dateLocale('prose'), { day: 'numeric', month: 'long' }).format(new Date(`${r.busiest.date}T12:00:00`)), n: countEpisodes(r.busiest.episodes) }))] : []),
      h('div', { class: 'months' }, ...r.months.map((v, i) => h('div', { class: 'month' }, h('i', { style: { blockSize: `${(v / max) * 100}%` } }), h('small', null, mf.format(new Date(y, i, 1)))))),
      ...(r.top.length ? [h('h3', null, t('diaryTopShows')), bars(r.top)] : []), ...(r.genres.length ? [h('h3', null, t('diaryTopGenres')), bars(r.genres)] : []), ...(r.studios.length ? [h('h3', null, t('diaryTopStudios')), bars(r.studios)] : []),
      // (Films and series too, as cards to save or share: views/wrapped.ts.)
      h('button', { type: 'button', class: 'btn tonal small wrap-open', onclick: () => void import('./wrapped').then((m) => m.wrappedSheet()) }, icon('calendar'), t('wrapEverything')));
  };
  draw(); return box;
}

/* ---------- the search's filters ---------- */
const FKEY = 'kt.anime.search';
/** The genre or tag of the address the kept filters started from; none once they are another search's. */
let taken = ''; let takenAt = -1;
/** Which visit this is: the same one while a page is only drawn anew in place. */
let visit = 0; window.addEventListener('hashchange', () => { visit++; }, true); // (Told first, before the page is drawn.)
/** The next search opened on a genre or a tag is that one alone, also at the place it was opened at before. */
export const searchAnew = (): void => { taken = ''; };
/** Every filter off (the words kept apart): one list, so a filter added later is cleared with the rest. */
const noFilters = (): al.SearchFilters => ({ studios: [], genres: [], tags: [], notTags: [], formats: [], status: undefined, season: undefined, year: undefined, minScore: undefined, from: undefined, to: undefined, sort: undefined, minTagRank: undefined });
export function searchFilters(): al.SearchFilters { try { return { ...noFilters(), ...(JSON.parse(localStorage.getItem(FKEY) ?? '{}') as al.SearchFilters) }; } catch { return { genres: [], tags: [], notTags: [], formats: [] }; } }
function saveFilters(f: al.SearchFilters): void { try { localStorage.setItem(FKEY, JSON.stringify(f)); } catch { /* full */ } }
/** The search opened on these filters alone (a tile of the Discover page: a genre, a season, a decade, the best rated). */
export function presetSearch(f: Partial<al.SearchFilters>): void { taken = ''; saveFilters({ ...noFilters(), q: '', ...f }); }
const countWorks = (n: number): string => t('dcWorks', { n: localDigits(n) });
const STATUS_LABEL: Record<string, string> = { RELEASING: 'animeStatusReleasing', FINISHED: 'animeStatusFinished', NOT_YET_RELEASED: 'animeNotYet', HIATUS: 'animeStatusHiatus' };
const SORTS: [string, string][] = [['POPULARITY_DESC', 'sortPopular'], ['SCORE_DESC', 'sortScore'], ['TRENDING_DESC', 'sortTrending'], ['START_DATE_DESC', 'sortNewest'], ['FAVOURITES_DESC', 'sortFavourites'], ['TITLE_ROMAJI', 'sortTitle']];
/** Genres to start from when nothing is asked yet. */
async function tagSuggestions(out: HTMLElement, pick: (g: string) => void): Promise<void> {
  try { const { genres } = await al.genresAndTags(); out.replaceChildren(...genres.map((g) => h('button', { type: 'button', class: 'chip', onclick: () => pick(g) }, genreName(g)))); } catch { /* offline */ }
}
/** How many filters are on (the sheet's summary, the button's badge, the chosen chips' «Clear all»). The tag options are not filters. */
export function filterCount(f: al.SearchFilters): number {
  return (f.studios?.length ?? 0) + (f.genres?.length ?? 0) + (f.tags?.length ?? 0) + (f.notTags?.length ?? 0) + (f.formats?.length ?? 0) + (f.status ? 1 : 0) + (f.season ? 1 : 0) + (f.year ? 1 : 0) + (f.minScore ? 1 : 0) + (f.from ? 1 : 0);
}
/** The filters sheet: sort, format, status, season and year, genres, tags (by category, searchable; a tap requires, a second
 *  leaves out, a third clears), studios, lowest score. It works on a copy: «Show results» applies it, closing drops it. */
function filterSheet(f: al.SearchFilters, done: () => void, start?: al.SearchFilters): void {
  const d: al.SearchFilters = start ?? JSON.parse(JSON.stringify(f));
  const sh = openSheet(t('animeFilters'), t('close')); sh.el.classList.add('anime-filters');
  const summary = h('div', { class: 'af-summary', hidden: true }, h('span', null), h('button', { type: 'button', class: 'btn text small', onclick: () => reset() }, t('animeResetAll')));
  sh.el.insertBefore(summary, sh.body);
  const touch = () => { const n = filterCount(d); summary.hidden = !n; summary.firstElementChild!.textContent = t('animeFiltersOn', { n }); };
  const reset = () => { Object.assign(d, noFilters()); sh.close(); filterSheet(f, done, d); };
  const apply = () => { for (const k of new Set([...Object.keys(f), ...Object.keys(d)])) (f as Record<string, unknown>)[k] = (d as Record<string, unknown>)[k]; sh.close(); done(); };
  const sec = (title: string, ...kids: Node[]) => h('section', { class: 'af-sec' }, h('h4', null, title), ...kids);
  // (A choice: filled with a check when on — never the colour alone.)
  const mark = (b: HTMLElement, on: boolean, label: string) => { b.className = 'chip tf-chip' + (on ? ' on' : ''); b.setAttribute('aria-pressed', String(on)); b.replaceChildren(...(on ? [icon('check')] : []), h('span', { class: 'tf-name' }, label)); };
  const toggle = (v: string, label: string) => { const b = h('button', { type: 'button', onclick: () => { const l = new Set(d.formats ?? []); if (l.has(v)) l.delete(v); else l.add(v); d.formats = [...l]; mark(b, l.has(v), label); touch(); } }); mark(b, !!d.formats?.includes(v), label); return b; };
  const gp = genrePart(d, touch); const tp = tagPart(d, getSettings().animeAdult, touch);
  // (Not there after eight seconds, or refused: why, with «Try again» — once for the two lists, which come together —; what comes later still takes its place.)
  let asks = 0; let bad = false; const loadTags = () => {
    const mine = ++asks; bad = false; gp.wait(); tp.wait(); const say = (e: unknown) => { if (mine !== asks) return; bad = true; gp.fail(reasonOf(e), loadTags); tp.fail(); };
    const tm = window.setTimeout(() => say(slowFault()), al.scaled(8000));
    void al.genresAndTags().then(({ genres: gs, tags: ts }) => { if (mine === asks) { bad = false; gp.load(gs); tp.load(ts); } }, say).finally(() => window.clearTimeout(tm));
  };
  loadTags(); onBackOnline(gp.el, () => { if (bad) loadTags(); });
  // (Studios: the ones chosen, each taken off by a tap, and the list to choose from.)
  const studioRow = h('div', { class: 'chip-row wrap' });
  const drawStudios = () => studioRow.replaceChildren(...(d.studios ?? []).map((s) => h('button', { type: 'button', class: 'chip small on', onclick: () => { d.studios = (d.studios ?? []).filter((c) => c.id !== s.id); drawStudios(); touch(); } }, h('span', { dir: 'auto' }, s.name), icon('close'))),
    h('button', { type: 'button', class: 'chip small', onclick: () => void import('./studioPicker').then((m) => m.studioPicker(d.studios ?? [], (v) => { d.studios = v; drawStudios(); touch(); })) }, icon('plus'), d.studios?.length ? t('spChange') : t('spChoose')));
  drawStudios();
  const formats = h('div', { class: 'chip-row wrap' }, ...['TV', 'TV_SHORT', 'MOVIE', 'OVA', 'ONA', 'SPECIAL'].map((x) => toggle(x, fmtFormat(x))));
  const one = <K extends 'status' | 'season' | 'sort'>(k: K, opts: [string, string][]) => { const row = h('div', { class: 'chip-row wrap' }); const draw = () => row.replaceChildren(...opts.map(([v, l]) => { const b = h('button', { type: 'button', onclick: () => { (d as Record<string, unknown>)[k] = (d[k] ?? '') === v && k !== 'sort' ? undefined : v || undefined; draw(); touch(); } }); mark(b, (d[k] ?? '') === v, l); return b; })); draw(); return row; };
  // (The year: a stepper with its value written out — not a number box —; a span of years from a Discover tile shown beside it.)
  const top = new Date().getFullYear() + 2; const yearOut = h('output', { class: 'af-val' });
  const step = (by: number) => { const cur = d.year ?? (by > 0 ? 1939 : top + 1); const n = cur + by; d.year = n > top ? top : n < 1940 ? 1940 : n; showYear(); touch(); };
  const yearClear = iconButton('close', t('clearAll'), () => { d.year = undefined; showYear(); touch(); });
  const showYear = () => { yearOut.textContent = d.year ? localDigits(d.year) : t('animeAny'); yearClear.hidden = !d.year; };
  const span = h('div', { class: 'chip-row wrap' }); const showSpan = () => span.replaceChildren(...(d.from ? [h('button', { type: 'button', class: 'chip small on', onclick: () => { d.from = undefined; d.to = undefined; showSpan(); touch(); } }, h('span', { dir: 'ltr' }, `${localDigits(d.from)} – ${localDigits(d.to ?? '')}`), icon('close'))] : []));
  const yearRow = h('div', { class: 'af-step' }, h('div', { class: 'progress-ctl' }, iconButton('minus', `${t('animeYear')} −`, () => step(-1)), yearOut, iconButton('plus', `${t('animeYear')} +`, () => step(1))), yearClear); showYear(); showSpan();   // (the stepper primitive: − value + in one pill)
  const score = h('input', { type: 'range', min: '0', max: '90', step: '5', value: String(d.minScore ?? 0), 'aria-label': t('animeMinScore') }) as HTMLInputElement; const scoreOut = h('output', { class: 'af-val' }, d.minScore ? `≥ ${localDigits(d.minScore)}%` : t('animeAny'));
  score.style.setProperty('--p', `${((d.minScore ?? 0) / 90) * 100}%`);
  score.addEventListener('input', () => { const v = Number(score.value); score.style.setProperty('--p', `${(v / 90) * 100}%`); d.minScore = v || undefined; scoreOut.textContent = v ? `≥ ${localDigits(v)}%` : t('animeAny'); touch(); });
  // (What is always left out, in every search: each taken back with a tap, and the page behind asked again at once — it is
  // not part of this search.)
  const outSec = (): HTMLElement[] => {
    const all = [...heldOut('anime').map((g) => ['anime', g, genreName(g)] as const), ...heldOut('tags').map((g) => ['tags', g, g] as const)]; if (!all.length) return [];
    const row = h('div', { class: 'chip-row wrap af-out' }, ...all.map(([k, g, label]) => { const b = h('button', { type: 'button', class: 'chip small tf-chip not', 'aria-label': `${t('tgBack')}: ${label}`, onclick: () => { setOut(k, g, false); done(); b.remove(); if (!row.childElementCount) el.remove(); offerUndo(t('tgBackDone', { name: `⁨${label}⁩` }), () => { setOut(k, g, true); done(); }); } }, icon('minus'), h('span', { class: 'tf-name', dir: 'auto' }, label), icon('close')); return b; }));
    const el = sec(t('mfAlways'), row); return [el];
  };
  sh.body.append(
    h('div', { class: 'af-col' }, sec(t('animeSort'), one('sort', SORTS.map(([v, l]) => [v, t(l as 'sortPopular')]))), sec(t('animeFormat'), formats), sec(t('animeStatus'), one('status', Object.entries(STATUS_LABEL).map(([v, l]) => [v, t(l as 'animeAired')]))),
      sec(t('animeSeasonYear'), one('season', al.SEASONS.map((x) => [x, seasonName(x)])), yearRow, span)),
    h('div', { class: 'af-col' }, sec(t('animeGenres'), gp.el), sec(t('animeTags'), h('p', { class: 'hint' }, t('animeTagsHint')), tp.el), sec(t('dcStudios'), studioRow), sec(t('animeMinScore'), h('div', { class: 'score-row' }, score, scoreOut)), ...outSec()));
  sh.actions.classList.add('af-actions');
  sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: reset }, t('animeFiltersClear')), h('button', { type: 'button', class: 'btn primary', onclick: apply }, icon('search'), t('animeShowResults')));
  sh.el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !(e.target as HTMLElement).closest('button, summary, label, textarea')) { e.preventDefault(); apply(); } });
  touch();
}

/** A file on the disk played, the show and episode remembered (progress tracked on AniList as from the downloads). */
export async function playLocal(a: Anime, ep: number, path: string, name: string): Promise<void> {
  const { localFileUrl } = await import('../player/files'); const u = await localFileUrl(path); if (!u) { toast(t('playerCantPlay'), 'error'); return; }
  const { openPlayer } = await import('./player'); await openPlayer(u, name, { localPath: path, meta: { anilistId: a.id, episode: ep, title: titleOf(a), cover: a.cover } as never });
}
