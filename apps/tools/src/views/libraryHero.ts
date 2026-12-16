// The library's featured titles: a hero over the watchlist or the history, fed by the titles that pane is showing
// (a few picked at random, the same while the app is open: library/history.ts pickFeatured). Each title's own wide
// picture, logo and synopsis are fetched from the catalogue as it is picked (its poster meanwhile); nothing is shown
// below two titles, and nothing when the user turned it off.
import { h } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { navigate } from '../router';
import * as cm from '../tv/cinemeta';
import type { TvKind, TvMeta } from '../tv/cinemeta';
import { hero, type HeroItem } from '../ui/homeHero';
import { pickFeatured } from '../library/history';

export interface FeatSrc { kind: 'tv' | 'anime'; id: string; type: TvKind; name: string; poster?: string; year?: string; href: string; play?: () => void; playLabel?: string }
const metas = new Map<string, TvMeta | null>();
// (As tvDiscover.ts names a genre — not imported from there: that would bring the whole Discover page in with it.)
const tvGenreName = (g: string): string => { const k = `tvGenre_${g.replace(/[^a-zA-Z]/g, '')}`; const v = t(k as 'tvFilm'); return v && v !== k ? v : g; };

function itemOf(x: FeatSrc, m: TvMeta | null | undefined): HeroItem {
  const kind = x.kind === 'anime' ? t('navAnime') : x.type === 'movie' ? t('tvFilm') : t('tvSeries');
  const year = (m?.releaseInfo ?? m?.year ?? x.year ?? '').replace(/\d+/g, (d) => localDigits(d));
  const open = () => navigate(x.href);
  return { key: x.id, image: m?.background ?? x.poster, logo: m?.logo, title: m?.name || x.name, onClick: open, play: { label: x.playLabel, run: x.play ?? open },
    facts: [kind, ...(m?.genres ?? []).slice(0, 2).map(tvGenreName), year].filter(Boolean),
    chips: m?.imdbRating ? [{ text: localDigits(m.imdbRating), kind: 'rating' as const }] : [], text: m?.description?.replace(/\s+/g, ' ').slice(0, 400) };
}

/** Draws the hero for `pane` into `box` from `src` (the pane's visible titles); `live()` false: a later draw won. */
export function libraryHero(box: HTMLElement, src: FeatSrc[], pane: string, live: () => boolean): void {
  const picks = pickFeatured(src.map((x) => ({ ...x, wide: !!metas.get(x.id)?.background })), pane);
  if (picks.length < 2) { box.replaceChildren(); box.hidden = true; return; }
  box.hidden = false;
  const paint = () => box.replaceChildren(h('div', { class: 'lib-hero' }, hero(picks.map((x) => itemOf(x, metas.get(x.id))))));
  paint();
  const need = picks.filter((x) => x.kind === 'tv' && !metas.has(x.id));
  if (!need.length) return;
  void Promise.all(need.map((x) => cm.meta(x.type, x.id).then((m) => { metas.set(x.id, m); }, () => { metas.set(x.id, null); }))).then(() => { if (live()) paint(); });
}
