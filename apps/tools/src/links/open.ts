// What a link handed to the app opens — from another app, a notification, a search field, the widget —: a show's page,
// an add-on's or a repository's sheet, the browser, or the Add sheet. Its own module: nothing of it is at the start.
import { isRepoLink } from '../manga/repoLink';
import { getSettings } from '../settings';
import { navigate } from '../router';
import { t } from '../i18n';
import { toast } from '../ui/dom';

const add = (u: string): void => { setTimeout(() => void import('../views/add').then((m) => m.addSheet(u)), 50); };
/** An AniList / MyAnimeList show: its page in the Anime tab — the add-on offered first when it is missing —; not found
 *  there: the Add sheet. */
async function openShow(u: string, alId: number, mal: number): Promise<void> {
  if (!getSettings().addons.includes('anime')) { const { needAddon } = await import('../addons/need'); if (!(await needAddon('anime', t('addonWhyAnime')))) return; }
  let id = alId;
  if (!id && mal) { const { gql } = await import('../anilist'); const d = await gql<{ Media: { id: number } | null }>('query ($mal: Int) { Media(idMal: $mal, type: ANIME) { id } }', { mal }, false).catch(() => null); id = d?.Media?.id ?? 0; }
  if (id) navigate(`/anime/${id}`); else add(u);
}
/** A .torrent handed over as data: shown as the file it is — its name, its files — not as its bytes; and a file that is
 *  not a torrent at all said so. */
async function openTorrent(u: string): Promise<void> {
  const { torrentB64Ok } = await import('../engine'); const b64 = u.split(',')[1] ?? '';
  if (!torrentB64Ok(b64)) { toast(t('notATorrent'), 'error', 6000); return; }
  const bin = atob(b64); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  (await import('../views/add')).addSheet('', { torrent: new File([bytes], 'download.torrent', { type: 'application/x-bittorrent' }) });
}
export function openHanded(u: string): void {
  // (Shared to «Open in the browser» — MainActivity, the alias .KtBrowserShare —: the link in the text, or the words searched for.)
  if (u.startsWith('browse:')) return void import('../views/browse').then((m) => m.browseText(u.slice(7)));
  // (The «Continue» tile's: the widget, the icon's newest titles, the taskbar's menu.)
  if (/^kurokawatools:\/\/go\//i.test(u)) return void import('../home/go').then((m) => m.openGo(u));
  // (A shared title link, kurokawatools://title/<kind>/<id>: the title's page — library/titleLink.ts.)
  if (/^kurokawatools:\/\/title\//i.test(u)) return void import('../library/titleLink').then((m) => m.openTitleLink(u));
  // (A link that adds a manifest add-on: a sheet that shows its host and asks first — never installed by itself.)
  if (/^(kurokawatools:\/\/addon\b|stremio:\/\/)/i.test(u)) return void import('../views/addonLink').then((m) => m.addonLinkSheet(u));
  // (A repository of manga extensions — its own link or its list —: «Add a repository», which looks first and asks.)
  if (isRepoLink(u)) return void import('../manga/openLink').then((m) => m.openRepoLink(u));
  const al = /anilist\.co\/anime\/(\d+)/i.exec(u); const mal = /myanimelist\.net\/anime\/(\d+)/i.exec(u);
  if (al || mal) return void openShow(u, Number(al?.[1] ?? 0), Number(mal?.[1] ?? 0));
  if (/anilist\.co\/manga\/\d|myanimelist\.net\/manga\/\d|mangadex\.org\/title\/[0-9a-f]{8}-|mangabaka\.(?:org|dev)\/\d/i.test(u)) return void import('../manga/openLink').then((m) => m.openMangaLink(u));
  if (/^data:application\/x-bittorrent;base64,/i.test(u)) return void openTorrent(u);
  add(u);
}
