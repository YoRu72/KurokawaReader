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

/** The installed sites that serve a title's page, in the catalogue's order. */
export async function titleSites(): Promise<AddonEntry[]> {
  const A = await import('../addons'); const ix = await A.loadIndex().catch(() => null); if (!ix) return [];
  return ix.addons.filter((a) => a.kind === 'torrent-search' && a.streams === true && !!a.module && A.installed(a.id) && !A.needsApp(a));
}
/** What a site is told of the title; null when it has neither a name nor an IMDb id to be asked by. */
export function titleCtx(t: TitleTarget): TitleCtx | null {
  const imdb = /^tt\d+$/.test(t.metaId) ? t.metaId : undefined; const name = t.name?.trim();
  if (!imdb && !name) return null;
  return { kind: t.type, title: name ?? '', titles: name ? [name] : [], ...(t.year ? { year: t.year } : {}), ...(imdb ? { imdb } : {}), ...(t.season !== undefined ? { season: t.season } : {}), ...(t.episode !== undefined ? { episode: t.episode } : {}) };
}

// («1x02» read as S01E02.)
const read = (name: string) => parseFilename(name.replace(/\b(\d{1,2})x(\d{2,3})\b/i, (_, s: string, e: string) => `S${s.padStart(2, '0')}E${e}`));
const flat = (s: string) => s.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/** Whether a release named so is the title asked: 'one' (the film, the episode), 'pack' (a pack holding the episode),
 *  or null (another work, season or episode). `sure`: the site matched the work itself (by its id), only the episode
 *  is checked. */
export function fits(name: string, t: TitleTarget, sure = false): 'one' | 'pack' | null {
  // (A year the name reader took for an episode number is no episode.)
  const p = read(name);
  if (p.episode !== undefined && p.episode === p.year) { p.episode = undefined; p.episodeEnd = undefined; }
  if (!sure && t.name) {
    // (The name before the season or year, as the release spells it: the title's own, or the title's and more — «Show
    // US», «Show 2019» —; a name that only contains it, «Other Show S01E01 Show», is another work.)
    const want = flat(t.name); const got = flat(p.title || name);
    if (!want || !(got.startsWith(want) || (got.length >= 4 && want.startsWith(got) && got.length >= want.length * 0.8))) return null;
  }
  if (t.type === 'movie') {
    if (p.episode !== undefined && p.season !== undefined) return null;
    if (!sure && t.year && p.year && !p.yearEnd && Math.abs(p.year - t.year) > 1) return null;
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
/** One site's row as a stream (null: not this title, or nothing a player can take — a torrent only as a file address). */
export function asStream(r: SearchResult, t: TitleTarget, src: { id: string; name: string; kind: SourceKind }): StreamItem | null {
  const m = (r.meta ?? {}) as { exact?: 'episode' | 'title'; file?: string; fileIdx?: number; site?: string; direct?: boolean };
  const hash = /btih:([a-f0-9]{40})(?![a-z0-9])/i.exec(r.magnet ?? '')?.[1]?.toLowerCase();
  const direct = !hash && m.direct && r.url && /^https?:/i.test(r.url) ? r.url : undefined;
  if (!hash && !direct) return null;
  // (A site sure of the episode is believed, but not against the file's own name: TorrentsDB also answers with a big
  // pack's extras and other seasons' «02» — «S05 02.mkv», «S02 Extra» — for S01E02.)
  if (m.exact === 'episode' && m.file && t.type === 'series' && t.season !== undefined) { const p = read(m.file); if (p.season !== undefined && (p.season > t.season || (p.seasonEnd ?? p.season) < t.season)) return null; }
  const fit = m.exact === 'episode' ? 'one' : fits(r.title, t, m.exact === 'title') ?? (m.file ? fits(m.file, t, m.exact === 'title') : null);
  if (!fit) return null;
  const res = (r.quality ?? RES.exec(`${r.title} ${m.file ?? ''}`)?.[1] ?? '').toLowerCase().replace('4k', '2160p') || undefined;
  const rel: TorrentResult & { file?: string } = { title: r.title, file: m.file, link: hash ? r.magnet! : direct!, hash: hash ?? '', size: Math.max(0, Number(r.size) || 0), seeders: Math.max(0, Number(r.seeds) || 0), leechers: Math.max(0, Number(r.peers) || 0), downloads: 0,
    accuracy: m.exact ? 'high' : 'medium', provider: m.site || src.name, resolution: res, ...(typeof m.fileIdx === 'number' ? { fileIdx: m.fileIdx } : {}), ...(direct ? { url: direct } : {}),
    ...(fit === 'pack' ? { type: 'batch' as const } : {}), ...(t.episode !== undefined && t.type === 'series' ? { episode: t.episode } : {}) };
  return fromRelease(rel, src);
}
/** One site asked for a title: its rows that are this title, as streams. */
export async function askSite(a: AddonEntry, t: TitleTarget, src: { id: string; name: string; kind: SourceKind }): Promise<StreamItem[]> {
  const ctx = titleCtx(t); if (!ctx) return [];
  const S = await import('../addons/search');
  const rows = await S.askSource(a, ctx.title || ctx.imdb || '', ctx);
  return rows.flatMap((r) => { const s = asStream(r, t, src); return s ? [s] : []; });
}
