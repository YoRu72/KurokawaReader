// Anime home: «Recommended for you» — AniList's recommendations beside the shows on the signed-in user's list, weighed
// together (anime/alDetail.ts forYou). Its own module, loaded after the page; no row when signed out or nothing found.
import { titleMenu, animeItem } from '../ui/titleMenu';
import { t, localDigits } from '../i18n';
import { navigate } from '../router';
import { getSettings } from '../settings';
import { rail, poster } from '../ui/discover';
import { fmtFormat } from './anime';
import { forYou } from '../anime/alDetail';
import type { Anime } from '../anilist';
import type { HomeRow } from './libraryUi';

export async function forYouRow(signal: AbortSignal, list?: () => Promise<Anime[]>): Promise<HomeRow | null> {
  const recs = await forYou(!!getSettings().animeAdult, list); if (signal.aborted || !recs.length) return null;
  const r = rail(t('alForYou'), 'star', { kind: 'land' });
  r.fill(recs.map((x) => titleMenu(poster({ key: `fy:${x.id}`, shape: 'landscape', image: x.cover, backdrop: x.banner, color: x.color, title: x.title,
    sub: [x.format ? fmtFormat(x.format) : '', x.year ? localDigits(x.year) : ''].filter(Boolean).join(' · '), onClick: () => navigate(`/anime/${x.id}`) }), animeItem(x))));
  r.el.classList.add('al-foryou-rail');
  return { key: 'foryou', el: r.el, label: t('alForYou') };
}
