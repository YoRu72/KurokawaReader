// «Can't decide? Surprise me»: a wide button over a strip of the pool's covers that opens one title picked at random
// (tv/surprise.ts: nothing the profile already has, nothing picked these 14 days). TV & Movies: the popular series and
// films; anime: what is trending on AniList. The covers shuffle on each press.
import { h, icon, toast } from '../ui/dom';
import { t } from '../i18n';
import { navigate } from '../router';
import { pick, shuffle } from '../tv/surprise';
import { seen, watchlist } from '../tv/library';
import { withoutAnime } from '../tv/animeHide';
import type { TvMeta } from '../tv/cinemeta';
import type { Anime } from '../anilist';

interface Pool<T> { load: () => Promise<T[]>; ready?: () => boolean; id: (x: T) => string; cover: (x: T) => string | undefined; owned: (pool: T[]) => Set<string>; go: (x: T) => void }
export type SurpriseEl = HTMLElement & { /** the pool read again (the page's rows came) */ refresh: () => void };
function surpriseCard<T>(p: Pool<T>): SurpriseEl {
  let pool: T[] | null = null; let loading: Promise<T[]> | null = null;
  const strip = h('span', { class: 'dc-surprise-strip', 'aria-hidden': 'true' });
  const drawStrip = () => { const pics = shuffle((pool ?? []).map(p.cover).filter((x): x is string => !!x)).slice(0, 18); strip.replaceChildren(...pics.map((src) => h('img', { src, alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' }))); };
  const get = (): Promise<T[]> => (pool ? Promise.resolve(pool) : (loading ??= p.load().then((xs) => { pool = xs; drawStrip(); return xs; }).finally(() => { loading = null; })));
  const sub = h('small', { class: 'dc-surprise-sub' }, t('hlSurpriseSub'));
  const btn = h('button', { type: 'button', class: 'dc-surprise', onclick: async () => {
    if (btn.getAttribute('aria-busy') === 'true') return; btn.setAttribute('aria-busy', 'true'); sub.textContent = t('hlSurprisePicking');
    try { const xs = await get(); const x = pick(xs, p.id, p.owned(xs)); if (!x) { toast(t('hlSurpriseNone')); return; } drawStrip(); p.go(x); }
    catch { toast(t('hlSurpriseNone'), 'error'); }
    finally { btn.removeAttribute('aria-busy'); sub.textContent = t('hlSurpriseSub'); }
  } }, strip, h('span', { class: 'dc-surprise-veil' }), h('span', { class: 'dc-surprise-text' }, h('span', { class: 'dc-surprise-ic' }, icon('shuffle')), h('span', { class: 'dc-surprise-words' }, h('b', null, t('hlSurprise')), sub))) as HTMLButtonElement;
  // (The pool read at once only when the page has it ready; else on the first press.)
  if (p.ready?.() !== false) void get().catch(() => undefined);
  const el = h('section', { class: 'dc-surprise-sec', 'aria-label': t('hlSurpriseAsk') }, h('h3', { class: 'dc-surprise-q' }, t('hlSurpriseAsk')), btn) as SurpriseEl;
  el.refresh = () => { pool = null; void get().catch(() => undefined); };
  return el;
}

/** TV & Movies: the popular series and films (`hide` the rows' own filters: unreleased, anime kept out). */
export function tvSurprise(o: { hide?: (ms: TvMeta[]) => TvMeta[] } = {}): SurpriseEl {
  return surpriseCard({
    load: async () => { const cm = await import('../tv/cinemeta'); const [s, m] = await Promise.all([cm.catalog('series', 'top').catch(() => ({ metas: [] })), cm.catalog('movie', 'top').catch(() => ({ metas: [] }))]); const all = [...s.metas, ...m.metas]; if (!all.length) throw new Error('empty'); return o.hide ? o.hide(all) : withoutAnime(all); },
    id: (m) => m.id, cover: (m) => m.poster,
    owned: () => new Set([...Object.keys(seen()).map((k) => k.split(':')[0]), ...watchlist().map((w) => w.id)]),
    go: (m) => void import('../tv/cinemeta').then((cm) => navigate(cm.titleHref(m))),
  });
}
/** Anime: the shows the home's rows hold (`page`), else what is trending (a page of the first three at random); the
 *  shows on the user's list (an entry) left out. */
export function animeSurprise(adult: boolean, page: () => Anime[]): SurpriseEl {
  return surpriseCard({
    load: async () => { const had = page(); if (had.length) return had; const al = await import('../anilist'); const r = await al.searchBy({ sort: 'TRENDING_DESC', adult }, 1 + Math.floor(Math.random() * 3), { prio: 2 }); return r.media; },
    ready: () => page().length > 0, id: (a) => String(a.id), cover: (a) => a.cover,
    owned: (xs) => new Set(xs.filter((a) => a.entry).map((a) => String(a.id))), go: (a) => navigate(`/anime/${a.id}`),
  });
}
