// The torrent sites of the Torrent search add-on that also serve a film's or an episode's page (entries marked
// `streams` in the catalogue): each asked as the Search page asks it, with the title's name, year, IMDb id, season and
// episode; what it answers kept only when it is that film, or holds that episode (its own file, or its season's pack),
// and turned into streams. A site that answered by the exact id says so (`meta.exact`), and is believed.
import { parseFilename } from '../anime/anitomy';
import { fromRelease, type StreamItem, type SourceKind } from './parse';
import type { TorrentResult } from '../anime/providers';
import type { AddonEntry } from '../addons';
import type { SearchResult, TitleCtx } from '../addons/search';
import type { TitleTarget } from './gather';

/** The installed sites that serve a title's page, in the catalogue's order; given a kind, only those serving it (a
 *  site of films only is not shown, empty, on an episode's page). */
export async function titleSites(kind?: TitleTarget['type']): Promise<AddonEntry[]> {
  const A = await import('../addons'); const ix = await A.loadIndex().catch(() => null); if (!ix) return [];
  return ix.addons.filter((a) => a.kind === 'torrent-search' && a.streams === true && !!a.module && A.installed(a.id) && !A.needsApp(a) && (!kind || !a.serves || a.serves.includes(kind)));
}
/** What a site is told of the title; null when it has neither a name nor an IMDb id to be asked by. */
export function titleCtx(t: TitleTarget): TitleCtx | null {
  const imdb = /^tt\d+$/.test(t.metaId) ? t.metaId : undefined; const name = t.name?.trim();
  if (!imdb && !name) return null;
  return { kind: t.type, title: name ?? '', titles: name ? [name] : [], ...(t.year ? { year: t.year } : {}), ...(imdb ? { imdb } : {}), ...(t.season !== undefined ? { season: t.season } : {}), ...(t.episode !== undefined ? { episode: t.episode } : {}) };
}

// («1x02» read as S01E02; «Season 1-3» as S01-S03, not as episodes 1 to 3.)
const read = (name: string) => parseFilename(name.replace(/\b(\d{1,2})x(\d{2,3})\b/i, (_, s: string, e: string) => `S${s.padStart(2, '0')}E${e}`)
  .replace(/\bseasons?[\s._-]*(\d{1,2})[\s._]*[-–~][\s._]*(\d{1,2})\b/i, (_, a: string, b: string) => `S${a.padStart(2, '0')}-S${b.padStart(2, '0')}`));
const flat = (s: string) => s.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/** What may follow the title's own name in a release's (flattened): a country, a year, a season word. */
const TAIL = /^(?:us|uk|gb|au|nz|ca|ie|(?:19|20)\d{2}|s\d{1,2}|seasons?\d{0,2}|saison|temporada|staffel|complete)*$/;
/** Whether a release named so is the title asked: 'one' (the film, the episode), 'pack' (a pack holding the episode),
 *  or null (another work, season or episode). `sure`: the site matched the work itself (by its id), only the episode
 *  is checked. */
export function fits(name: string, t: TitleTarget, sure = false): 'one' | 'pack' | null {
  // (A year the name reader took for an episode number is no episode.)
  const p = read(name);
  if (p.episode !== undefined && p.episode === p.year) { p.episode = undefined; p.episodeEnd = undefined; }
  if (!sure && t.name) {
    // (The name before the season or year, as the release spells it: the title's own, or the title's with a country, a
    // year or a season word — «Show US», «Show 2019», «Show S01» —; one with other words after it, «House of the
    // Dragon» for «House», «Rocky II» for «Rocky», is another work (the title again in another script, «Show 灯塔港», is
    // not), and so is one that only contains it, «Other Show S01E01 Show». The name reader may take a number of the
    // title's own for the year: «Blade Runner» + 2049.)
    const want = flat(t.name); const got = flat(p.title || name); const rest = want && got.startsWith(want) ? got.slice(want.length) : null;
    const ate = want.startsWith(got) ? want.slice(got.length) : '';
    if (!want || !((rest !== null && (TAIL.test(rest) || /^[^\x00-\x7f]+$/.test(rest))) || (got.length >= 4 && want.startsWith(got) && (got.length >= want.length * 0.8 || (/^\d+$/.test(ate) && (Number(ate) === p.year || Number(ate) === p.episode)))))) return null;
  }
  if (t.type === 'movie') {
    if (p.episode !== undefined && p.season !== undefined) return null;
    // (The years the name gives, the title's own words left out — «Blade Runner 2049 2017», «Wonder Woman 1984 2020» —,
    // the name reader's own guess not trusted: it reads «Rocky II 1979» as a title and «Alien 1979» as an episode.)
    const years = (without(name, t.name).match(/(?<!\d)(?:19|20)\d{2}(?!\d)/g) ?? []).map(Number);
    if (!sure && t.year && years.length && !years.some((y) => Math.abs(y - t.year!) <= 1)) return null;
    return 'one';
  }
  if (t.season === undefined || t.episode === undefined) return 'one';
  if (p.episode !== undefined) {
    const end = p.episodeEnd ?? p.episode;
    if ((p.season ?? 1) !== t.season && !(p.season === undefined && sure)) return null;
    if (t.episode < p.episode || t.episode > end) return null;
    return end > p.episode ? 'pack' : 'one';
  }
  if (p.season !== undefined) return p.season <= t.season && (p.seasonEnd ?? p.season) >= t.season ? 'pack' : null;
  return /\b(complete|season|saison|temporada|staffel)\b/i.test(name) ? 'pack' : null;
}

const RES = /\b(2160p|4k|1440p|1080p|720p|576p|480p)\b/i;
const hashOf = (r: SearchResult) => /btih:([a-f0-9]{40})(?![a-z0-9])/i.exec(r.magnet ?? '')?.[1]?.toLowerCase();
// (A title's own words blanked, so a work named «Extras» or «The Collection» is not taken for an extra or a pack.)
const without = (s: string, name = '') => name.split(/[^\p{L}\p{N}]+/u).filter(Boolean).reduce((x, w) => x.replace(new RegExp(`(?<![\\p{L}\\p{N}])${w}(?![\\p{L}\\p{N}])`, 'giu'), ' '), s);
/** A folder of a pack's extras, by its first word («Featurettes/…/Podcast 02.mkv», «Season 00»), not its episodes (a
 *  pack's own folder, «Show Complete + Extras», does not start so). */
const EXTRAS = /^[^\p{L}\p{N}]*(?:featurettes?|extras?|bonus(?:es)?|specials?|special[\s._-]?features|behind[\s._-]?the[\s._-]?scenes|deleted[\s._-]?scenes|interviews?|podcasts?|trailers?|samples?|commentar(?:y|ies)|minisodes?|webisodes?|season[\s._-]?0+|s00)(?![a-z0-9])/iu;
/** A film's release that holds several films: a range of years or numbers, «Pack», «Collection», «Trilogy»… */
const FILM_PACK = /(?<![a-z0-9])(?:pack|collection|trilogy|duology|tetralogy|quadrilogy|pentalogy|hexalogy|anthology|saga|box[\s._-]?set|complete)(?![a-z0-9])|(?<!\d)(?:19|20)\d{2}\s*[-–~]\s*(?:19|20)\d{2}(?!\d)|(?<![\d.])\d\s*[-–~]\s*\d(?![\d.])/i;
/** One site's row as a stream (null: not this title, or nothing a player can take — a torrent only as a file address).
 *  `rows`: the site's whole answer, to weigh a pack's file against the same pack's other files. */
export function asStream(r: SearchResult, t: TitleTarget, src: { id: string; name: string; kind: SourceKind }, rows: SearchResult[] = []): StreamItem | null {
  const m = (r.meta ?? {}) as { exact?: 'episode' | 'title'; file?: string; path?: string; fileIdx?: number; site?: string; direct?: boolean };
  const hash = hashOf(r);
  const direct = !hash && m.direct && r.url && /^https?:/i.test(r.url) ? r.url : undefined;
  if (!hash && !direct) return null;
  // (A site sure of the episode is believed, but not against the file itself: TorrentsDB also answers with a big
  // pack's extras, other seasons' «02» — «S05 02.mkv», «S02 Extra» —, the other show's S01E02 in a two-show pack.)
  let loose = false;
  if (m.exact === 'episode' && m.file && t.type === 'series' && t.season !== undefined) {
    const p = read(m.file); if (p.season !== undefined && (p.season > t.season || (p.seasonEnd ?? p.season) < t.season)) return null;
    // (In a folder of extras.)
    if (m.path && m.path.split('/').slice(0, -1).some((d) => EXTRAS.test(without(d, t.name).trim()))) return null;
    // (The same pack's other files: one naming the show and the episode, this one not — or far smaller — is not it.)
    const named = (f?: string) => !!f && !!t.name && fits(f, t) === 'one';
    const sibs = rows.filter((x) => x !== r && hash && hashOf(x) === hash && named((x.meta as { file?: string } | undefined)?.file));
    const big = Math.max(0, ...sibs.map((x) => Number(x.size) || 0));
    if (sibs.length && (!named(m.file) || (Number(r.size) > 0 && Number(r.size) < big / 4))) return null;
    // (Alone, a file naming neither the show nor a season — «Podcast 02.mkv» — is listed, never picked by itself.)
    loose = !named(m.file) && p.season === undefined && !/(?<![a-z0-9])(?:s\d{1,2}[\s._-]?e\d|\d{1,2}x\d{2}(?!\d)|season|saison|temporada|staffel)/i.test(m.file);
  }
  let fit = m.exact === 'episode' ? 'one' : fits(r.title, t, m.exact === 'title') ?? (m.file ? fits(m.file, t, m.exact === 'title') : null);
  if (!fit) return null;
  // (A film's release holding several films, even one a site matched by the film's id, is a pack: listed, not picked.)
  if (t.type === 'movie' && FILM_PACK.test(without(r.title, t.name))) { fit = 'pack'; loose = true; }
  const res = (r.quality ?? RES.exec(`${r.title} ${m.file ?? ''}`)?.[1] ?? '').toLowerCase().replace('4k', '2160p') || undefined;
  const rel: TorrentResult & { file?: string } = { title: r.title, file: m.file, link: hash ? r.magnet! : direct!, hash: hash ?? '', size: Math.max(0, Number(r.size) || 0), seeders: Math.max(0, Number(r.seeds) || 0), leechers: Math.max(0, Number(r.peers) || 0), downloads: 0,
    accuracy: m.exact && !loose ? 'high' : 'medium', provider: m.site || src.name, resolution: res, ...(typeof m.fileIdx === 'number' ? { fileIdx: m.fileIdx } : {}), ...(direct ? { url: direct } : {}),
    ...(fit === 'pack' ? { type: 'batch' as const } : {}), ...(t.episode !== undefined && t.type === 'series' ? { episode: t.episode } : {}) };
  const s = fromRelease(rel, src); if (loose) s.loose = true;
  return s;
}
/** One site asked for a title: its rows that are this title, as streams. */
export async function askSite(a: AddonEntry, t: TitleTarget, src: { id: string; name: string; kind: SourceKind }): Promise<StreamItem[]> {
  const ctx = titleCtx(t); if (!ctx) return [];
  const S = await import('../addons/search');
  const rows = await S.askSource(a, ctx.title || ctx.imdb || '', ctx);
  return rows.flatMap((r) => { const s = asStream(r, t, src, rows); return s ? [s] : []; });
}
