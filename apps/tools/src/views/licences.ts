// Settings → About → Open-source licences: the notices of what the app carries from others (the themes' for now),
// shown in full as their licences ask.
import { h, openSheet } from '../ui/dom';
import { t } from '../i18n';
import { THEMES } from '../theme/themes';
import { themeName } from '../theme/gallery';
// (The palette themes, with the notices of those whose colours came from others.)
import '../theme/palettes';

const TOOLS_NOTICE = `Kurokawa Tools — Copyright (C) 2026 Kurokawa contributors.

This program is free software: you can redistribute it and/or modify it under the terms of the GNU General Public
License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later
version. This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the
implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public License for more
details: <https://www.gnu.org/licenses/>.

Device battery is derived from Wireless Device Battery Monitor by krisgfx9 and its contributors (GPL-3.0-or-later):
https://github.com/krisgfx9/Wireless-Device-Battery-Monitor (commit 285d64254216857e94ca3ea3e1deb536f863e282).
The source of Kurokawa Tools, with the changes made, is at https://github.com/YoRu72/KurokawaReader.

Anime catalogue data: AniList (https://anilist.co) and, as its mirror, MyAnimeList's public data read through Jikan
(https://jikan.moe), an unofficial MyAnimeList API. Episodes' titles, summaries, dates and ratings: AniDB
(https://anidb.net); a show's posters and wide pictures and the episodes' pictures: TheTVDB (https://thetvdb.com); both
read through ani.zip (https://ani.zip). The ids of one show on the different sites: arm (https://arm.haglund.dev).
Openings and endings: AnimeThemes (https://animethemes.moe). Recommended releases: SeaDex (https://seadex.moe). Episodes
where the others have none, and a second score: Kitsu (https://kitsu.app). Arabic titles: Wikidata
(https://www.wikidata.org), CC0. With a TMDB key of your own: this product uses the TMDB API but is not endorsed or certified by TMDB (https://www.themoviedb.org).

Manga catalogue data, read from these while the app is used, shortened, and none of it shipped with the app:
MangaBaka (https://mangabaka.org): which work a name means, its numbers elsewhere, names, texts, tags and covers. Its own
data: CC BY-NC-SA 4.0 (https://creativecommons.org/licenses/by-nc-sa/4.0/). What it gathers from others is theirs:
AniList, Anime News Network (https://www.animenewsnetwork.com), Anime-Planet (https://www.anime-planet.com), Kitsu,
MangaUpdates, MyAnimeList (https://myanimelist.net) and Shikimori (https://shikimori.one).
AniList (https://anilist.co). MangaDex (https://mangadex.org). MangaUpdates (https://www.mangaupdates.com).
Kitsu (https://kitsu.app). Wikidata (https://www.wikidata.org), CC0.
About people also: MyAnimeList's public data read through Jikan (https://jikan.moe), and Wikipedia
(https://www.wikipedia.org), its text by its authors, CC BY-SA 4.0.
Bangumi (https://bgm.tv): texts and data by its readers, CC BY-SA.
Media Arts Database of Japan's Agency for Cultural Affairs (https://mediaarts-db.artmuseums.go.jp), shortened to the
volumes, days and book numbers of one work.`;

// (Tools 0.24: the High-quality GIF add-on — a separate program from its own pack, run by the app, never part of it —
// credited by name with its source, as its licence asks; shown where this build can have it.)
const GIF_ADDON_NOTICE = (c: { name: string; source: string; licence: string; tag?: string; commit?: string }) => `${c.name} — the High-quality GIF add-on (an optional, separate program).

Licensed under the GNU Affero General Public License, version 3 or (at your option) any later version
(${c.licence}). It is not part of Kurokawa Tools: the app runs it as a program of its own when the add-on is
installed. Its complete source: ${c.source}${c.tag ? ` (tag ${c.tag}${c.commit ? `, commit ${c.commit}` : ''})` : ''}.
The pack carries its LICENSE and a SOURCE.txt naming the exact version it was built from; the licence's full
text: <https://www.gnu.org/licenses/agpl-3.0.html>.`;

export function licencesSheet(): void {
  const { body } = openSheet(t('licenses'), t('close'));
  const seen = new Map<string, string[]>();
  for (const d of THEMES) if (d.notice) seen.set(d.notice, [...(seen.get(d.notice) ?? []), themeName(d, (k) => t(k as 'appearance'))]);
  body.append(h('p', { class: 'hint' }, t('licensesHint')),
    // (0.21: Tools itself, GPL-3.0-or-later, and the work its device battery is derived from — apps/tools/NOTICE.md.)
    h('section', { class: 'licence' }, h('h4', null, t('batLicenceHead')), h('p', { class: 'hint' }, t('aboutLicence')), h('pre', { class: 'licence-text', dir: 'ltr' }, TOOLS_NOTICE)),
    ...[...seen].map(([notice, names]) => h('section', { class: 'licence' }, h('h4', null, names.join(', ')), h('pre', { class: 'licence-text', dir: 'ltr' }, notice))));
  void import('../packs').then(async (m) => {
    if (!m.packsHere() || !m.packNames().includes('gif')) return;
    const pre = h('pre', { class: 'licence-text', dir: 'ltr' }, GIF_ADDON_NOTICE(m.GIF_ADDON_CREDIT));
    body.append(h('section', { class: 'licence', dataset: { licence: 'gif' } }, h('h4', null, t('packGif')), pre));
    const c = await m.gifCredit(); pre.textContent = GIF_ADDON_NOTICE(c);
  }).catch(() => undefined);
}
