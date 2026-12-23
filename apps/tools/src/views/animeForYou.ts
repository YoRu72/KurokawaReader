// Anime home: «Recommended for you» — AniList's recommendations beside the shows on the signed-in user's list, weighed
// together (anime/alDetail.ts forYou). Its own module, loaded after the page; no row when signed out or nothing found.
// Kept for a day (anime/listCache.ts) and drawn at once from there; asked for only when the page has been looked at for
// a while: opening Anime asks AniList for the page, the list and the studios, and this row waits its turn.
import { titleMenu, animeItem } from '../ui/titleMenu';
import { t, localDigits } from '../i18n';
import { navigate } from '../router';
import { getSettings } from '../settings';
import { rail, poster } from '../ui/discover';
import { fmtFormat } from './anime';
import { forYou, type Rec } from '../anime/alDetail';
import { cached, fresh, keep, ready } from '../anime/listCache';
import { whenShown } from '../anime/idleWarm';
import { inLibrary } from '../anime/myLibrary';
import { scaled, user, type Anime } from '../anilist';
import { animeKept } from '../library/tagsOut';
import type { HomeRow } from './libraryUi';

const LATER_MS = 5000;
/** `place` puts the row on the page, once there is something in it. */
export async function forYouRow(page: Element, signal: AbortSignal, list: () => Promise<Anime[]>, place: (r: HomeRow) => void): Promise<void> {
  await ready(); if (signal.aborted) return;
  const adult = !!getSettings().animeAdult; const uid = user()?.id ?? 0; const key = `foryou:${uid}:${adult ? 1 : 0}`;
  let row: ReturnType<typeof rail> | null = null;
  const draw = (all: Rec[]): void => {
    const recs = animeKept(all).filter((x) => !inLibrary(x.id)); if (!recs.length && !row) return; const had = !!row; const r = (row ??= rail(t('alForYou'), 'star', { kind: 'land' }));
    r.fill(recs.map((x) => titleMenu(poster({ key: `fy:${x.id}`, shape: 'landscape', image: x.cover, backdrop: x.banner, color: x.color, title: x.title,
      sub: [x.format ? fmtFormat(x.format) : '', x.year ? localDigits(x.year) : ''].filter(Boolean).join(' · '), onClick: () => navigate(`/anime/${x.id}`) }), animeItem(x))));
    if (!had) { r.el.classList.add('al-foryou-rail'); place({ key: 'foryou', el: r.el, label: t('alForYou') }); }
  };
  const had = cached<Rec[]>(key)?.v; if (had?.length) draw(had);
  if (fresh(key)) return;
  whenShown(page, scaled(LATER_MS), signal, () => void list().then((xs) => forYou(adult, xs)).then((recs) => {
    if (user()?.id !== uid || !recs.length) return; keep(key, recs); if (!signal.aborted) draw(recs);
  }).catch(() => undefined));
}
