// A title page's extras from the film and series database (the reader's own key) and the score services (their own
// keys): the summary and the episodes' text in the app's language, the cast with their photos (each opens the
// person's page), a gallery of its pictures opened full size, where it streams in the reader's region, the rest of
// its film collection, its episode groups (arcs) offered in place of the seasons, and the critics' scores beside
// IMDb's. Nothing here is asked without a key; the page is whole without it.
import { h, icon, iconButton, toast } from '../ui/dom';
import { titleMenu } from '../ui/titleMenu';
import { pushLayer } from '../ui/backstack';
import { t, localDigits } from '../i18n';
import { navigate } from '../router';
import { getSettings } from '../settings';
import { rail, poster } from '../ui/discover';
import * as T from '../tv/tmdb';
import type { TvMeta } from '../tv/cinemeta';
import { scoresOf, rpdbPoster, band, type Scores } from '../tv/scores';
import { remember, decadeOf } from '../tv/feed';
import * as lib from '../tv/library';

export interface Extras {
  tm: T.TmdbTitle | null; scores: Scores | null; poster?: string;
  /** Episodes' names and summaries in the app's language, by «season:episode», filled a season at a time. */
  ep: Map<string, { name?: string; overview?: string; still?: string }>;
  season: (n: number) => Promise<boolean>;
}
const localize = () => getSettings().tmdbLocalize !== false;
/** Everything the keys given allow, or null when none is given. */
export async function extrasFor(mm: TvMeta): Promise<Extras | null> {
  const imdb = /^tt\d+$/.test(mm.id) ? mm.id : null; const s = getSettings();
  const hasTmdb = !!T.tmdbKey(); const hasScores = !!((s.omdbKey ?? '').trim() || (s.mdblistKey ?? '').trim()); const poster = imdb ? rpdbPoster(imdb) : undefined;
  if (!imdb || (!hasTmdb && !hasScores && !poster)) return null;
  const [id, scores] = await Promise.all([hasTmdb ? (mm.tmdb ? Promise.resolve({ kind: mm.type === 'movie' ? 'movie' as const : 'tv' as const, id: mm.tmdb }) : T.findId(imdb, mm.type === 'series')).catch(() => null) : null, hasScores ? scoresOf(imdb, mm.type === 'series').catch(() => null) : null]);
  const tm = id ? await T.title(id.kind, id.id).catch(() => null) : null;
  const ep = new Map<string, { name?: string; overview?: string; still?: string }>(); const asked = new Set<number>();
  const season = async (n: number): Promise<boolean> => {
    if (!tm || tm.kind !== 'tv' || asked.has(n) || !localize() || T.tmdbLang() === 'en-US') return false; asked.add(n);
    try { for (const [k, v] of await T.seasonText(tm.id, n)) ep.set(k, v); return true; } catch { return false; }
  };
  // (What this title is, remembered for the home rows' taste: its genres, cast, decade and language.)
  // (Watched or in the watchlist counts more than a look — also what was so before the key was given.)
  if (tm) { const meta = { genres: tm.genreIds, language: tm.language, decade: decadeOf(tm.year), cast: tm.cast.slice(0, 5).map((c) => c.id) }; const key = `${tm.kind}:${tm.id}`;
    const watched = Object.keys(lib.seen()).some((k) => k === mm.id || k.startsWith(`${mm.id}:`));
    remember({ kind: 'open', key, meta }); if (watched) remember({ kind: 'watched', key, meta }); else if (lib.inWatchlist(mm.id)) remember({ kind: 'watchlist', key, meta }); }
  return { tm, scores, ep, season, ...(poster ? { poster } : {}) };
}
/** The summary to show: the app's language's when TMDB has one and the setting allows, else the catalogue's. */
export const overviewOf = (ex: Extras | null, own?: string): string | undefined => (ex?.tm?.overview && localize() && T.tmdbLang() !== 'en-US' ? ex.tm.overview : undefined) ?? own ?? ex?.tm?.overview;

// ---- people
/** A person's card: their photo (a tint with their initial when there is none), name and part; a tap opens their page. */
export function personCard(p: { id: number; name: string; photo?: string; role?: string }): HTMLElement {
  const pic = h('span', { class: 'tm-face' }, p.photo ? h('img', { src: p.photo, alt: '', loading: 'lazy', decoding: 'async', onerror: (e: Event) => (e.target as HTMLElement).remove() }) : null, h('b', { class: 'tm-initial', 'aria-hidden': 'true' }, [...p.name][0] ?? '?'));
  return h('button', { type: 'button', class: 'tm-person', 'data-person': String(p.id), onclick: () => navigate(`/tv?tab=person&q=${p.id}`) }, pic, h('span', { class: 'tm-pname', dir: 'auto' }, p.name), p.role ? h('small', { class: 'tm-prole', dir: 'auto' }, p.role) : null);
}
export function peopleRow(title: string, people: { id: number; name: string; photo?: string; role?: string }[], cls = ''): HTMLElement | null {
  if (!people.length) return null;
  return h('section', { class: `card tm-people ${cls}` }, h('h3', null, title), h('div', { class: 'tm-people-row' }, ...people.map(personCard)));
}
/** A TMDB title opened: its IMDb id found, then its page (the app's pages, watchlist and streams go by it). */
export async function openTmdb(c: { kind: T.TmdbKind; id: number }): Promise<void> {
  const tt = await T.imdbOf(c.kind, c.id).catch(() => null);
  if (!tt) { toast(t('tmNoPage'), 'error'); return; }
  navigate(`/tv/${c.kind === 'movie' ? 'movie' : 'series'}/${tt}`);
}
export const tmdbPoster = (c: T.TmdbCard, sub?: string): HTMLElement => titleMenu(poster({ key: `${c.kind}:${c.id}`, image: c.poster, title: c.name, sub: sub ?? [c.year ? localDigits(c.year) : '', c.vote ? `★ ${localDigits(c.vote.toFixed(1))}` : ''].filter(Boolean).join(' · '), onClick: () => void openTmdb(c) }), async () => { const tt = await T.imdbOf(c.kind, c.id); return tt ? { kind: 'tv', id: tt, type: c.kind === 'movie' ? 'movie' : 'series', name: c.name, poster: c.poster, ...(c.year ? { year: String(c.year) } : {}) } : null; });

// ---- the gallery
/** Pictures full size over the page: swiped, the arrow keys or the buttons go between them; Escape or the close button leaves. */
export function lightbox(urls: string[], at = 0): void {
  let i = at; const pic = h('img', { class: 'tm-lb-img', alt: '' }) as HTMLImageElement; const count = h('span', { class: 'tm-lb-count' });
  const show = () => { pic.src = urls[i]; count.textContent = `${localDigits(i + 1)} / ${localDigits(urls.length)}`; };
  const go = (d: number) => { i = (i + d + urls.length) % urls.length; show(); };
  const rtl = () => document.documentElement.dir === 'rtl';
  const close = () => { unLayer(); el.remove(); window.removeEventListener('keydown', key, true); };
  const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } else if (e.key === 'ArrowRight') go(rtl() ? -1 : 1); else if (e.key === 'ArrowLeft') go(rtl() ? 1 : -1); };
  let x0 = 0;
  const el = h('div', { class: 'tm-lightbox', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('tmGallery'), onpointerdown: (e: PointerEvent) => { x0 = e.clientX; }, onpointerup: (e: PointerEvent) => { const dx = e.clientX - x0; if (Math.abs(dx) > 50) go((dx < 0 ? 1 : -1) * (rtl() ? -1 : 1)); } },
    pic, count,
    iconButton('close', t('close'), close),
    urls.length > 1 ? h('button', { type: 'button', class: 'icon-btn tm-lb-prev', 'aria-label': t('previous'), onclick: () => go(-1) }, icon('chevronLeft')) : null,
    urls.length > 1 ? h('button', { type: 'button', class: 'icon-btn tm-lb-next', 'aria-label': t('next'), onclick: () => go(1) }, icon('chevronRight')) : null);
  el.querySelector('.icon-btn')?.classList.add('tm-lb-close');
  const unLayer = pushLayer({ kind: 'overlay', name: 'gallery', back: () => { close(); return true; }, on: () => el.isConnected });
  show(); document.body.append(el); window.addEventListener('keydown', key, true); (el.querySelector('.tm-lb-close') as HTMLElement | null)?.focus();
}
export function gallery(paths: string[], title = t('tmGallery')): HTMLElement | null {
  if (!paths.length) return null;
  const big = paths.map((p) => T.img(p, 'w1280')!); const small = paths.map((p) => T.img(p, 'w300')!);
  return h('section', { class: 'card tm-gallery' }, h('h3', null, title), h('div', { class: 'tm-gal-row' }, ...small.map((u, i) => h('button', { type: 'button', class: 'tm-gal-pic', 'aria-label': `${title} ${localDigits(i + 1)}`, onclick: () => lightbox(big, i) }, h('img', { src: u, alt: '', loading: 'lazy', decoding: 'async' })))));
}

// ---- where to watch, the collection
const KIND_LABEL = (k: T.Provider['kind']) => (k === 'flatrate' ? t('tmStream') : k === 'free' || k === 'ads' ? t('tmFree') : k === 'rent' ? t('tmRent') : t('tmBuy'));
export function whereToWatch(tm: T.TmdbTitle): HTMLElement | null {
  const region = T.tmdbRegion();
  const body = tm.providers.length
    ? h('div', { class: 'tm-prov-row' }, ...tm.providers.map((p) => h('span', { class: 'tm-prov', title: p.name }, p.logo ? h('img', { src: p.logo, alt: '' }) : null, h('span', { class: 'tm-prov-text' }, h('b', { dir: 'auto' }, p.name), h('small', null, KIND_LABEL(p.kind))))))
    : h('p', { class: 'hint' }, t('tmNoProviders', { region }));
  return h('section', { class: 'card tm-where' }, h('div', { class: 'card-head' }, h('h3', null, t('tmWhereToWatch')), h('span', { class: 'chip small tm-region' }, icon('globe'), region)), body,
    tm.providerLink ? h('button', { type: 'button', class: 'btn text small', onclick: () => void import('../native').then((n) => n.openExternal(tm.providerLink!)) }, icon('external'), t('tmAllOffers')) : null);
}
export function collectionRow(tm: T.TmdbTitle): HTMLElement | null {
  if (!tm.collection) return null; const c = tm.collection;
  const r = rail(c.name, 'layout'); r.el.classList.add('tm-collection');
  void T.collection(c.id).then((got) => { const rest = got.parts.filter((p) => p.id !== tm.id); r.fill(rest.map((p) => tmdbPoster(p))); }).catch(() => { r.el.hidden = true; });
  return r.el;
}

// ---- scores
/** The critics' and audience scores as badges: Rotten Tomatoes (fresh or rotten), Metacritic, Letterboxd and the rest. */
export function scoreBadges(s: Scores | null): HTMLElement[] {
  if (!s) return [];
  const b = (cls: string, label: string, value: string, tone: string) => h('span', { class: `chip small tm-score ${cls} t-${tone}`, title: label }, h('b', { class: 'tm-score-src' }, label), h('span', null, value));
  const out: HTMLElement[] = [];
  if (s.rt !== undefined) out.push(b('rt', s.certifiedFresh ? t('tmCertifiedFresh') : 'RT', `${localDigits(s.rt)}%`, s.rt >= 60 ? 'good' : 'poor'));
  if (s.rtAudience !== undefined) out.push(b('rta', t('tmAudience'), `${localDigits(s.rtAudience)}%`, s.rtAudience >= 60 ? 'good' : 'poor'));
  if (s.metacritic !== undefined) out.push(b('mc', 'MC', localDigits(s.metacritic), band(s.metacritic, 61, 40)));
  if (s.letterboxd !== undefined) out.push(b('lb', 'LB', localDigits(s.letterboxd.toFixed(1)), band(s.letterboxd, 3.5, 2.5)));
  if (s.trakt !== undefined) out.push(b('tk', 'Trakt', `${localDigits(Math.round(s.trakt))}%`, band(s.trakt, 70, 50)));
  return out;
}

// ---- episode groups (arcs)
export interface Arc { id: string; name: string; parts: { name: string; eps: string[] }[] }
export async function arcOf(gid: string): Promise<Arc | null> { try { const g = await T.episodeGroup(gid); return g.parts.length ? { id: gid, name: g.name, parts: g.parts } : null; } catch { return null; } }
/** The order chips: the seasons, or each of the title's episode groups (arcs first: TMDB's type 2 is «Absolute», 6 «Story arc»). */
export function orderChips(tm: T.TmdbTitle, on: string | null, pick: (gid: string | null) => void): HTMLElement | null {
  const groups = [...tm.groups].filter((g) => g.count > 0).sort((a, b) => Number(b.type === 6) - Number(a.type === 6)).slice(0, 6);
  if (!groups.length) return null;
  const chip = (id: string | null, label: string) => h('button', { type: 'button', class: 'chip small' + (on === id ? ' on' : ''), 'aria-pressed': String(on === id), onclick: () => pick(id) }, label);
  return h('div', { class: 'chip-row wrap tm-order', role: 'group', 'aria-label': t('tmOrder') }, h('span', { class: 'label' }, t('tmOrder')), chip(null, t('tmSeasons')), ...groups.map((g) => chip(g.id, g.name)));
}
