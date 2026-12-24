// The small text file a library app leaves beside a video (.nfo): the ids of the film or of the show, its title and
// year; an episode's own file gives its season and episode only (the ids in it are the episode's, not the show's).
// Pure: read with plain expressions, the files being half XML and half a pasted link.
export interface Nfo { of: 'movie' | 'tvshow' | 'episode' | 'link'; imdb?: string; tmdb?: number; tvdb?: number; title?: string; year?: number; season?: number; episode?: number }

const decode = (s: string): string => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&(amp|lt|gt|quot|apos|#(\d+)|#x([0-9a-f]+));/gi, (_, n: string, d?: string, x?: string) => (d ? String.fromCodePoint(Number(d)) : x ? String.fromCodePoint(parseInt(x, 16)) : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[n.toLowerCase()] ?? '')).trim();
export function parseNfo(raw: string): Nfo | null {
  const s = raw.slice(0, 400_000).replace(/<!--[\s\S]*?-->/g, '');
  // (The parts that name other things — actors, a film's collection, the file's streams — hold ids and titles of their own.)
  const own = s.replace(/<(actor|set|fileinfo|streamdetails|director|credits|producer|art|fanart|ratings)\b[\s\S]*?<\/\1>/gi, '');
  const tag = (n: string): string | undefined => { const m = new RegExp(`<${n}(?:\\s[^>]*)?>([\\s\\S]*?)</${n}>`, 'i').exec(own); const v = m ? decode(m[1]) : ''; return v || undefined; };
  const num = (v: string | undefined): number | undefined => { const n = Number(/\d+/.exec(v ?? '')?.[0]); return Number.isFinite(n) ? n : undefined; };
  if (/<episodedetails\b/i.test(s)) { const season = num(tag('season')); const episode = num(tag('episode')); return { of: 'episode', ...(season !== undefined ? { season } : {}), ...(episode !== undefined ? { episode } : {}), ...(tag('showtitle') ? { title: tag('showtitle') } : {}) }; }
  const uid = (type: string): string | undefined => { for (const m of own.matchAll(/<uniqueid\b([^>]*)>([\s\S]*?)<\/uniqueid>/gi)) if (new RegExp(`type\\s*=\\s*["']${type}["']`, 'i').test(m[1])) return decode(m[2]); return undefined; };
  const tt = [uid('imdb'), tag('imdbid'), tag('imdb_id'), tag('imdb'), tag('id')].map((v) => /tt\d{7,10}/i.exec(v ?? '')?.[0]).find(Boolean) ?? /imdb\.com\/title\/(tt\d{7,10})/i.exec(own)?.[1];
  const tmdb = num(uid('tmdb')) ?? num(tag('tmdbid')) ?? num(/themoviedb\.org\/(?:movie|tv)\/(\d+)/i.exec(own)?.[1]); const tvdb = num(uid('tvdb')) ?? num(tag('tvdbid')) ?? num(/thetvdb\.com\/[^\s<]*?[?&]id=(\d+)/i.exec(own)?.[1]);
  const of = /<tvshow\b/i.test(s) ? 'tvshow' : /<movie\b/i.test(s) ? 'movie' : 'link'; const title = of === 'link' ? undefined : tag('title') ?? tag('originaltitle');
  const year = num(tag('year')?.slice(0, 4)) || num((tag('premiered') ?? tag('releasedate'))?.slice(0, 4));
  if (!tt && !tmdb && !tvdb && !title) return null;
  return { of, ...(tt ? { imdb: tt.toLowerCase() } : {}), ...(tmdb ? { tmdb } : {}), ...(tvdb ? { tvdb } : {}), ...(title ? { title } : {}), ...(year ? { year } : {}) };
}
