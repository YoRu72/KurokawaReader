// The page of a manga on AniList, MyAnimeList, MangaDex or MangaBaka, opened or shared from outside: its page in the
// Manga section, with the add-on offered first when it is not there.
import { getSettings } from '../settings';
import { navigate } from '../router';
import { t } from '../i18n';
import { toast } from '../ui/dom';

/** The work's key such a link names: known at once, or ('mal:…') to be asked for. */
export function keyOfLink(u: string): string | null {
  const al = /anilist\.co\/manga\/(\d+)/i.exec(u); if (al) return `al:${Number(al[1])}`; const md = /mangadex\.org\/title\/([0-9a-f]{8}-[0-9a-f-]{27})/i.exec(u); if (md) return `md:${md[1].toLowerCase()}`;
  const mb = /mangabaka\.(?:org|dev)\/(\d+)/i.exec(u); if (mb) return `mb:${Number(mb[1])}`; const mal = /myanimelist\.net\/manga\/(\d+)/i.exec(u); return mal ? `mal:${Number(mal[1])}` : null;
}
/** «Add a repository» for a repository's own link, which looks first and asks. */
export async function openRepoLink(u: string): Promise<void> {
  if (!getSettings().addons.includes('manga')) { const { needAddon } = await import('../addons/need'); if (!(await needAddon('manga', t('mgsWhyRepo')))) return; }
  (await import('../views/manga/addRepo')).addRepoSheet(u);
}
export async function openMangaLink(u: string): Promise<void> {
  let key = keyOfLink(u); if (!key) { toast(t('mgsNoWork'), 'error'); return; }
  if (!getSettings().addons.includes('manga')) { const { needAddon } = await import('../addons/need'); if (!(await needAddon('manga', t('mgsWhy')))) return; }
  if (key.startsWith('mal:')) {
    const { mangaByIds } = await import('./alManga'); try { const x = (await mangaByIds([Number(key.slice(4))], undefined, 'mal'))[0]; if (!x) { toast(t('mgsNoWork'), 'error'); return; } key = `al:${x.id}`; } catch (e) { const { reasonOf } = await import('../views/animeNet'); toast(reasonOf(e), 'error'); return; }
  }
  navigate(`/manga/work/${encodeURIComponent(key)}`);
}
