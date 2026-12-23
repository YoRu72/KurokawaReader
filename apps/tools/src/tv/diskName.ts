// What a video file on the disk is, from its own name and its folders' names: the title, the year, the season and
// episode, the ids other apps write into names («{tmdb-603}», «tt0133093»), an extra left out. Pure: no disk is read.
// The rules follow what the common library layouts write («Film (1999)/Film (1999) 2160p.mkv», «Show/Season 2/05 -
// Name.mkv», «Show.S02E05E06.1080p.mkv»), each folder standing in for what the file's name lacks.
export interface DiskName { title: string; year?: number; season?: number; episode?: number; episodeEnd?: number; /** A film cut in discs: which one. */ part?: number; imdb?: string; tmdb?: number; tvdb?: number; /** A fansub's name, no season nor year in it: the anime library's own. */ fansub: boolean }

const QUALITY = /\b(?:2160p|1440p|1080[pi]|720p|576p|480p|4k|uhd|web-?dl|webrip|web|bluray|blu-ray|bdrip|bdremux|brrip|hdtv|hdrip|dvdrip|dvd|remux|x264|x265|h ?26[45]|hevc|av1|xvid|divx|10bit|hdr10?|dovi|dts|ddp?5|aac|ac3|proper|repack|internal|multi|dual audio|extended|unrated|remastered|directors cut|theatrical|imax|criterion|complete)\b/i;
const SEASON_DIR = /^(?:season|series|saison|staffel|temporada|stagione|sezon|s|الموسم|موسم|シーズン|시즌|第)\s*0*(\d{1,2})(?:\s*(?:季|期|シーズン|시즌))?$/iu;
const SPECIALS_DIR = /^(?:specials?|season\s*0+|s0+|حلقات خاصة|スペシャル|스페셜|特别篇|特別篇)$/iu;
const JUNK_DIR = /^(?:cd|dvd|disc|disk)\s*\d$|^(?:video_?ts|bdmv|stream|videos?|movies?|films?|tv(?: ?shows?)?|series|downloads?|media|new folder)$/i;
const EXTRA_DIR = /^(?:extras?|featurettes?|behind the scenes|deleted scenes|interviews?|trailers?|samples?|scenes|shorts|bonus|other)$/i;
const EXTRA_NAME = /(?:^|[\s._-])(?:sample|trailer|teaser|featurette|behindthescenes|deleted(?:scene)?|interview)\d*$|^(?:sample|trailer|teaser)\b/i;
const words = (s: string): string => s.replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();

/** An extra (a trailer, a sample, a scene cut out): not the film nor an episode. */
export const isExtra = (rel: string[]): boolean => { const stem = (rel[rel.length - 1] ?? '').replace(/\.[^.]+$/, ''); return EXTRA_NAME.test(stem) || rel.slice(0, -1).some((d) => EXTRA_DIR.test(words(d))); };

export function idsIn(s: string): { imdb?: string; tmdb?: number; tvdb?: number } {
  const im = /(?:^|[^a-z0-9])(tt\d{7,10})(?!\d)/i.exec(s); const tm = /\btmdb(?:id)?[-=:_ ]?(\d{1,9})\b/i.exec(s); const tv = /\btvdb(?:id)?[-=:_ ]?(\d{1,9})\b/i.exec(s);
  return { ...(im ? { imdb: im[1].toLowerCase() } : {}), ...(tm ? { tmdb: Number(tm[1]) } : {}), ...(tv ? { tvdb: Number(tv[1]) } : {}) };
}
const noIds = (s: string): string => s.replace(/[[{(][^\]})]*(?:tt\d{7,10}|t[mv]db(?:id)?[-=:_ ]?\d+)[^\]})]*[\]})]/gi, ' ').replace(/\b(?:imdb(?:id)?[-=:_ ]?)?tt\d{7,10}\b/gi, ' ');

/** The year a name gives: one in brackets first, else the last before the quality («Wonder Woman 1984 2020»); never
 *  one still to come («Blade Runner 2049») nor the name's first word («2012», «1917»). */
export function yearIn(s: string, now = new Date().getFullYear()): { year: number; at: number } | null {
  const all: { year: number; at: number; br: boolean }[] = [];
  for (const m of s.matchAll(/(^|[\s([])((?:19|20)\d{2})(?=[\s)\]]|$)/g)) { const y = Number(m[2]); const at = m.index + m[1].length; if (y >= 1900 && y <= now + 1 && at > 0 && s.slice(0, at).replace(/[^\p{L}\p{N}]+/gu, '')) all.push({ year: y, at, br: m[1] === '(' || m[1] === '[' }); }
  const q = QUALITY.exec(s)?.index ?? Infinity; const pool = all.filter((x) => x.at < q || x.br); const hit = pool.filter((x) => x.br).pop() ?? pool.pop();
  return hit ? { year: hit.year, at: hit.at } : null;
}
const trim = (s: string): string => s.replace(/^[\s\-–_.,)\]]+|[\s\-–_.,(\[{]+$/g, '').replace(/\s+/g, ' ').trim();
/** The words before the year, the episode mark or the quality. */
function titleIn(s: string, cuts: (number | undefined)[]): string {
  const q = QUALITY.exec(s)?.index; const at = Math.min(...[...cuts, q].filter((x): x is number => x !== undefined && x > 0), s.length);
  return trim(s.slice(0, at).replace(/^\[[^\]]{1,30}\]\s*/, ''));
}
interface Ep { season?: number; episode?: number; episodeEnd?: number; at: number }
function episodeIn(s: string): Ep | null {
  let m = /\bS(\d{1,4})\s?[-.]?\s?E(\d{1,4})(?:\s?-?\s?E(\d{1,4})|-(\d{1,3})(?=\s|$))?/i.exec(s);
  if (m) { const end = Number(m[3] ?? m[4] ?? 0); return { season: Number(m[1]), episode: Number(m[2]), ...(end > Number(m[2]) ? { episodeEnd: end } : {}), at: m.index }; }
  m = /\b(\d{1,2})x(\d{2,3})\b/i.exec(s); if (m) return { season: Number(m[1]), episode: Number(m[2]), at: m.index };
  m = /\bseason\s?(\d{1,2})\W{0,4}(?:episode|ep)\s?(\d{1,4})\b/i.exec(s); if (m) return { season: Number(m[1]), episode: Number(m[2]), at: m.index };
  m = /(?:^|[\s\-–([])(?:episode|ep|e|الحلقة|حلقة|第)\s?(\d{1,4})(?:話|话|集|화)?(?=[\s\-–)\]]|$)/iu.exec(s); if (m) return { episode: Number(m[1]), at: m.index };
  return null;
}

/** A file's name read, with its folders' (`rel`: the folders under the chosen one, then the file; `root`: the chosen
 *  folder's own name, asked last — a show's folder may be the one chosen). */
export function readName(rel: string[], root = '', now = new Date().getFullYear()): DiskName {
  const file = rel[rel.length - 1] ?? ''; const stem0 = file.replace(/\.[^.\s]{2,5}$/, ''); const dirs = rel.slice(0, -1);
  const stem = words(noIds(stem0)); const near = [...dirs].reverse(); let season: number | undefined; let inSeason = false;
  // (The show's folder is the first one up that is not a season's nor a holder's.)
  const named: string[] = [];
  for (const d of [...near, root]) {
    const w = words(noIds(d)); if (!w) continue; const s = SEASON_DIR.exec(w);
    if (s || SPECIALS_DIR.test(w)) { if (!inSeason) { season = s ? Number(s[1]) : 0; inSeason = true; } continue; }
    if (JUNK_DIR.test(w)) continue; named.push(w);
    // («Show Season 2», «Show S02»: the season at the end of the show's own folder.)
    const tail = /^(.{2,}?)\s+(?:season\s?|s)(\d{1,2})\b/i.exec(w); if (tail && !inSeason) { season = Number(tail[2]); inSeason = true; named[named.length - 1] = tail[1]; }
  }
  const ids = [stem0, ...near].reduce<ReturnType<typeof idsIn>>((o, s) => ({ ...idsIn(s), ...o }), {});
  let ep = episodeIn(stem);
  // (In a season's folder the number at the front, or the whole name, is the episode: «05 - Name», «105» is not.)
  if (!ep && inSeason) { const m = /^(\d{1,3})(?=\s|$|\s?[-–])/.exec(stem) ?? /(?:^|\s[-–]\s)(\d{1,3})(?=\s[-–]|\s?[[(]|$)/.exec(stem); if (m) ep = { episode: Number(m[1]), at: m.index || 0 }; }
  const yr = yearIn(stem, now); const part = /\b(?:cd|disc|disk)\s?(\d)\b/i.exec(stem);
  if (ep) {
    let title = ep.at > 0 ? titleIn(stem, [ep.at, yr?.at]) : ''; let year = yr && yr.at < ep.at ? yr.year : undefined;
    const from = named[0];
    if (title.replace(/[^\p{L}\p{N}]+/gu, '').length < 2 || (inSeason && ep.season === undefined)) title = '';
    if (from) { const fy = yearIn(from, now); if (!title) title = titleIn(from, [fy?.at]); year ??= fy && dirs.some((d) => words(noIds(d)) === from) ? fy.year : undefined; }
    return { title, year, season: ep.season ?? season ?? 1, episode: ep.episode, ...(ep.episodeEnd ? { episodeEnd: ep.episodeEnd } : {}), ...ids, fansub: /^\s*[[【]/.test(stem0) && ep.season === undefined && !inSeason && !year };
  }
  const fansub = /^\s*[[【]/.test(stem0) && !yr && /\s[-–]\s\d{1,4}(?:v\d)?\s*(?:[[(]|$)/.test(stem);
  let title = titleIn(stem, [yr?.at, part?.index]); let year = yr?.year;
  // (A film's folder says more than a scrambled file name: «Film (1999)/abc-film.mkv»; not the chosen folder itself.)
  const own = dirs.length ? named[0] : undefined; const fy = own && words(noIds(dirs[dirs.length - 1])) !== '' ? yearIn(own, now) : null;
  if (!year && fy && !/\d{4}\s?[-–]\s?\d{4}/.test(own!)) { title = titleIn(own!, [fy.at]); year = fy.year; }
  if (title.length < 2 && own) title = titleIn(own, [fy?.at]);
  return { title: title || trim(stem) || stem0, ...(year ? { year } : {}), ...(part ? { part: Number(part[1]) } : {}), ...ids, fansub };
}
/** A key putting together the files of one title. */
export const titleKey = (n: Pick<DiskName, 'title' | 'year' | 'episode' | 'imdb'>): string => `${n.episode !== undefined ? 'series' : 'movie'}|${n.imdb ?? `${n.title.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()}|${n.year ?? ''}`}`;
