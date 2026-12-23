// The titles that are the reader's own — his AniList lists as they were last read, the TV watchlist, the collections, the
// manga library —, for whatever finds one by its name: a computer's command box (ui/cmdBox.ts) and the phone's search of
// the whole app (views/findAll.ts). All of it from the device; a section locked or not there names nothing.
import { t, localDigits } from '../i18n';
import { getSettings } from '../settings';
import { navigate } from '../router';
import { lockedPlaces } from './parentalGate';
import { activeProfile } from './profiles';
import type { CmdItem } from '../ui/cmdIndex';

const year = (y: string | number | null | undefined): string => (y ? localDigits(y) : '');
export async function keptTitles(): Promise<CmdItem[]> {
  const s = getSettings(); const locked = lockedPlaces(activeProfile().id); const out = new Map<string, CmdItem>(); const has = (sec: 'anime' | 'tv'): boolean => s.addons.includes(sec) && !locked.includes(sec);
  const add = (kind: 'tv' | 'anime', id: string, name: string, o: { type?: string; sub?: string; image?: string; words?: string }): void => {
    const key = `title:${kind}:${id}`; if (!name || out.has(key)) return;
    out.set(key, { id: key, kind: 'title', icon: kind === 'anime' ? 'tv' : 'film', label: name, sub: o.sub, image: o.image, words: o.words, run: () => navigate(kind === 'anime' ? `/anime/${id}` : `/tv/${o.type === 'movie' ? 'movie' : 'series'}/${encodeURIComponent(id)}`) });
  };
  if (has('anime')) {
    const [al, lc] = await Promise.all([import('../anilist'), import('../anime/listCache')]); await lc.ready();
    const sec = t('navAnime');
    for (const st of ['CURRENT', 'PLANNING', 'PAUSED', 'COMPLETED', 'DROPPED', 'REPEATING']) for (const a of lc.cached<import('../anilist').Anime[]>(`list:${al.user()?.id ?? 0}:${st}`)?.v ?? []) add('anime', String(a.id), a.title, { sub: [sec, year(a.seasonYear)].filter(Boolean).join(' · '), image: a.cover, words: [a.titleRomaji, a.titleEnglish, a.titleNative, ...(a.synonyms ?? [])].filter(Boolean).join(' ') });
  }
  if (has('tv')) for (const m of (await import('../tv/library')).watchlist()) add('tv', m.id, m.name, { type: m.type, sub: [t(m.type === 'movie' ? 'calFilm' : 'navTv'), year(m.year)].filter(Boolean).join(' · '), image: m.poster });
  for (const c of (await import('../library/collections')).collections()) for (const x of c.items) if (has(x.kind)) add(x.kind, x.id, x.name, { type: x.type, sub: [c.name, year(x.year)].filter(Boolean).join(' · '), image: x.poster });
  if (s.addons.includes('manga') && !locked.includes('manga')) {
    // (Only what the section itself would show now: with things for adults hidden, none of them is named here either.)
    const [L, U, P] = await Promise.all([import('../manga/library'), import('../views/manga/ui'), import('../manga/policy')]); await P.ready(); const sec = t('navManga');
    for (const e of L.mangaLibrary()) { const label = U.titleOf(e.work); if (label) out.set(`title:manga:${e.workKey}`, { id: `title:manga:${e.workKey}`, kind: 'title', icon: 'book', label, sub: [sec, year(e.work.year)].filter(Boolean).join(' · '), words: e.work.titles.map((x) => x.text).join(' '), run: () => navigate(`/manga/work/${encodeURIComponent(e.workKey)}`) }); }
  }
  return [...out.values()];
}
