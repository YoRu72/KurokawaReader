// The searches' extras: the «Top match» — the first result made large over its own wide picture, with what it is, its
// year and rating, two lines of its story, «Open» and the watchlist —; under an anime's top match its «Sequels &
// prequels» (anime/franchise.ts); and the empty TV search's «Try a genre» chips and «Surprise me».
import { h, icon } from '../ui/dom';
import { titleMenu, animeItem } from '../ui/titleMenu';
import { inLibrary } from '../anime/myLibrary';
import { t, localDigits } from '../i18n';
import { yearsOf } from '../ui/cards';
import { oneLine } from '../ui/phoneHeader';
import { navigate } from '../router';
import * as cm from '../tv/cinemeta';
import type { TvMeta } from '../tv/cinemeta';
import { watchlist, toggleWatchlist } from '../tv/library';
import type { Anime } from '../anilist';
import { withMenu } from './libraryUi';

const story = (s?: string): string => (s ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 320);
const dot = () => h('span', { class: 'tm-dot', 'aria-hidden': 'true' });
function topCard(o: { key: string; backdrop?: string; poster?: string; name: string; facts: string[]; rating?: string; text?: string; open: () => void; list?: { on: boolean; toggle: () => boolean; /** Told when it changes by other means. */ watch?: (set: (on: boolean) => void) => void } }): HTMLElement {
  const facts: Node[] = []; for (const f of o.facts.filter(Boolean)) { if (facts.length) facts.push(dot()); facts.push(h('span', null, f)); }
  if (o.rating) { if (facts.length) facts.push(dot()); facts.push(h('span', { class: 'tm-rating' }, icon('star'), localDigits(o.rating))); }
  const listBtn = o.list ? h('button', { type: 'button', class: 'btn tonal tm-list', 'aria-pressed': String(o.list.on), onclick: (e: Event) => { e.stopPropagation(); setList(o.list!.toggle()); } }, icon(o.list.on ? 'check' : 'bookmarkAdd'), h('span', null, o.list.on ? t('heroInList') : t('heroAddList'))) : null;
  function setList(on: boolean): void { listBtn!.setAttribute('aria-pressed', String(on)); listBtn!.replaceChildren(icon(on ? 'check' : 'bookmarkAdd'), h('span', null, on ? t('heroInList') : t('heroAddList'))); }
  o.list?.watch?.(setList);
  return h('section', { class: 'tm-card', 'data-key': o.key, 'aria-label': t('hlTopMatch') },
    o.backdrop ? h('img', { class: 'tm-bg', src: o.backdrop, alt: '', loading: 'lazy', decoding: 'async', onerror: (e: Event) => (e.target as HTMLElement).remove() }) : null, h('span', { class: 'tm-veil' }),
    h('button', { type: 'button', class: 'tm-poster', 'aria-label': t('hlOpenName', { name: `⁨${o.name}⁩` }), onclick: o.open }, o.poster ? h('img', { src: o.poster, alt: '', loading: 'lazy', onerror: (e: Event) => (e.target as HTMLElement).replaceWith(icon('film')) }) : icon('film')),
    h('div', { class: 'tm-text' },
      h('span', { class: 'tm-label' }, t('hlTopMatch')),
      h('h2', { class: 'tm-name', dir: 'auto' }, o.name),
      h('div', { class: 'tm-facts' }, ...facts),
      o.text ? h('p', { class: 'tm-story', dir: 'auto' }, o.text) : null,
      h('div', { class: 'tm-acts' }, h('button', { type: 'button', class: 'btn primary tm-open', onclick: o.open }, icon('play'), h('span', null, t('libOpen'))), listBtn)));
}

/** TV & Movies: the first result large. */
export function tvTopMatch(m: TvMeta): HTMLElement {
  const year = yearsOf(m);
  const card = topCard({ key: m.id, backdrop: m.background, poster: m.poster, name: m.name, facts: [m.type === 'movie' ? t('tvFilm') : t('tvSeries'), year], rating: m.imdbRating, text: story(m.description), open: () => navigate(cm.titleHref(m)),
    list: { on: watchlist().some((w) => w.id === m.id), toggle: () => toggleWatchlist(m) } });
  return withMenu(card, { kind: 'tv', id: m.id, type: m.type, name: m.name, poster: m.poster, year: m.releaseInfo ?? m.year, rating: m.imdbRating });
}

/** Anime: the first result large, its sequels and prequels under it once AniList has told them (none: nothing shown). */
export function animeTopMatch(a: Anime, o: { name: (a: Anime) => string; format: (f: string) => string; signal?: AbortSignal }): HTMLElement {
  const name = o.name(a);
  const card = topCard({ key: String(a.id), backdrop: a.banner, poster: a.cover, name, facts: [a.format ? o.format(a.format) : '', a.seasonYear ? localDigits(a.seasonYear) : ''], rating: a.score ? (a.score / 10).toFixed(1) : undefined, text: story(a.description), open: () => navigate(`/anime/${a.id}`),
    list: { on: !!a.entry || inLibrary(a.id),
      // (Taking out may ask first — from here only, or from the account's list too —: the button follows the library.)
      toggle: () => { const on = !!a.entry || inLibrary(a.id); void import('./libActions').then((m) => { const it = animeItem({ id: a.id, title: name, cover: a.cover, year: a.seasonYear }); void (on ? m.removeAnime(it) : m.addAnime(it)); }); return true; },
      watch: (set) => { const f = (e: Event) => { if (o.signal?.aborted) { window.removeEventListener('kt-anime-library', f); return; } if ((e as CustomEvent<{ ids: number[] }>).detail?.ids.includes(a.id)) { if (!inLibrary(a.id)) a.entry = undefined; set(inLibrary(a.id)); } }; window.addEventListener('kt-anime-library', f); } } });
  const rel = h('div', { class: 'tm-rel', hidden: true });
  // (Asked once the search has stood for a moment: while a word is still being typed every new best match would cost one.)
  void import('../anime/franchise').then((F) => F.animeRelations(a.id, o.signal, () => rel.isConnected)).then((list) => {
    if (!list.length || o.signal?.aborted) return;
    rel.hidden = false;
    rel.replaceChildren(h('h3', { class: 'tm-rel-title' }, icon('flash'), t('hlRelations')), h('div', { class: 'tm-rel-row' }, ...list.map((r) => titleMenu(h('button', { type: 'button', class: 'tm-rel-card', 'data-id': String(r.id), onclick: () => navigate(`/anime/${r.id}`) },
      h('span', { class: 'tm-rel-pic' }, r.cover ? h('img', { src: r.cover, alt: '', loading: 'lazy' }) : icon('film'), h('span', { class: 'tm-rel-kind' + (r.kind === 'prequel' ? ' pre' : '') }, r.kind === 'prequel' ? t('hlPrequel') : t('hlSequel'))),
      h('span', { class: 'tm-rel-name', dir: 'auto' }, r.name),
      h('small', { class: 'tm-rel-sub' }, [r.format ? o.format(r.format) : '', r.upcoming ? t('hlUpcoming') : r.year ? localDigits(r.year) : ''].filter(Boolean).join(' · '))), animeItem({ id: r.id, title: r.name, cover: r.cover, year: r.year })))));
  }).catch(() => undefined);
  return h('div', { class: 'tm-wrap' }, withMenu(card, { kind: 'anime', id: String(a.id), name, poster: a.cover, year: a.seasonYear ? String(a.seasonYear) : undefined }), rel);
}

/** A genre's name in the app's language (the catalogue's own name otherwise). */
const genreName = (g: string): string => { const k = `tvGenre_${g.replace(/[^a-zA-Z]/g, '')}`; const v = t(k as 'tvFilm'); return v && v !== k ? v : g; };
/** The empty TV search: «Try a genre» (each opens Browse on it) and «Surprise me». */
export async function tvSearchEmpty(o: { genre: (g: string) => void; hide?: (ms: TvMeta[]) => TvMeta[] }): Promise<HTMLElement> {
  const { tvSurprise } = await import('./surprise');
  const all = [...new Set([...cm.GENRES.series, ...cm.GENRES.movie])];
  return h('div', { class: 'tv-search-empty' },
    h('section', { class: 'tse-genres', 'aria-label': t('hlTryGenre') }, h('h3', { class: 'tse-title' }, t('hlTryGenre')),
      oneLine(h('div', { class: 'chip-row wrap tse-chips' }, ...all.map((g) => h('button', { type: 'button', class: 'chip tse-chip', 'data-genre': g, onclick: () => o.genre(g) }, genreName(g)))))),
    tvSurprise({ hide: o.hide }));
}
