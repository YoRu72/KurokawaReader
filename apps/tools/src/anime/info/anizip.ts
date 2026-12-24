// The episode-metadata host's answer (one request holds a show's titles, episodes, specials, pictures and ids), cut to
// what the app shows and put right: apostrophes it writes as back-ticks, titles that are only «Episode 12», its notes'
// «Source: …» tails, ids it gives as text.
import type { EpPart, Part, Pic, Source, Texts } from './types';

const DAY = 86400000;
type RawEp = { title?: Record<string, string | null> | null; overview?: string | null; summary?: string | null; image?: string | null; rating?: string | number | null; runtime?: number; length?: number; seasonNumber?: number; episodeNumber?: number; absoluteEpisodeNumber?: number; airDate?: string; airdate?: string; airDateUtc?: string };
type Raw = { titles?: Record<string, string | null>; episodes?: Record<string, RawEp | null>; images?: { coverType?: string; url?: string }[]; mappings?: Record<string, unknown> };

/** A positive whole number, also when it was written as text («209867»). */
export const idNum = (v: unknown): number | undefined => { const n = typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v; return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : undefined; };
const clean = (s: string | null | undefined): string => (s ?? '').replace(/`/g, '\'').replace(/\s+/g, ' ').trim();
// (A title that only says the number again tells nothing: the row already shows it.)
const EMPTY = /^(?:(?:episode|ep\.?|special)\s*[a-z]?\d+(?:\.\d+)?|[sop]\d+|tba|tbd|untitled|complete movie|part \d+ of \d+|dai\s*\d+\s*(?:wa|kai)|第?\s*[\d０-９]+\s*[話回话集]|제?\s*\d+\s*[화회]|الحلقة\s*[\d٠-٩]+)$/i;
export const realTitle = (s: string | null | undefined): string | undefined => { const c = clean(s); return c && !EMPTY.test(c) ? c : undefined; };
const LANGS: [keyof Texts, string[]][] = [['en', ['en', 'en-US', 'en-GB']], ['ar', ['ar']], ['ja', ['ja']], ['ko', ['ko']], ['zh', ['zh-Hans', 'zh', 'zh-CN']], ['zt', ['zh-Hant', 'zh-TW']], ['x', ['x-jat']]];
function texts(m: Record<string, string | null> | null | undefined, real: (s: string | null | undefined) => string | undefined): Texts | undefined {
  const o: Texts = {}; let n = 0;
  for (const [k, names] of LANGS) for (const x of names) { const v = real(m?.[x]); if (v) { o[k] = v; n++; break; } }
  return n ? o : undefined;
}
/** A summary without the site's links and its «Source: …» line. */
export const summaryText = (s: string | null | undefined): string | undefined => (s ?? '').replace(/`/g, '\'').replace(/https?:\/\/\S+\s*\[([^\]]+)\]/g, '$1').replace(/\n+\s*(?:Source|Note|Summary)\s*:[\s\S]*$/i, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim() || undefined;

function episode(e: RawEp): EpPart {
  const rate = Number(e.rating); const n = (x: unknown) => (typeof x === 'number' && x > 0 ? x : undefined);
  const o: EpPart = { t: texts(e.title, realTitle), img: /^https?:/.test(e.image ?? '') ? e.image! : undefined, ov: summaryText(e.overview) ?? summaryText(e.summary), rt: n(e.runtime) ?? n(e.length), abs: n(e.absoluteEpisodeNumber), s: n(e.seasonNumber), e: n(e.episodeNumber), air: e.airdate || e.airDate || undefined, airUtc: e.airDateUtc || undefined, rate: rate > 0 && rate <= 10 ? Math.round(rate * 10) / 10 : undefined };
  for (const k of Object.keys(o) as (keyof EpPart)[]) if (o[k] === undefined) delete o[k];
  return o;
}
const KIND: Record<string, Pic['kind']> = { Poster: 'poster', Fanart: 'wide', Banner: 'banner' };
/** The host's small copy of a picture where it has one (the television site keeps one beside each of its JPEGs). */
export const smallOf = (url: string): string | undefined => (/^https:\/\/artworks\.thetvdb\.com\/.*[^_].\.jpg$/.test(url) ? url.replace(/\.jpg$/, '_t.jpg') : undefined);

export function readAnizip(body: string): Omit<Part, 'at'> {
  const j = JSON.parse(body) as Raw; if (!j || typeof j !== 'object' || (!j.episodes && !j.titles && !j.mappings)) throw new Error('not an answer');
  const eps: Record<string, EpPart> = {}; const sp: Record<string, EpPart> = {};
  for (const [k, e] of Object.entries(j.episodes ?? {})) { if (!e) continue; if (/^\d+$/.test(k)) eps[Number(k)] = episode(e); else if (/^S\d+$/.test(k)) { const x = episode(e); if (x.t || x.img) sp[k.slice(1)] = x; } }
  const m = j.mappings ?? {};
  const pics: Pic[] = [];
  for (const p of j.images ?? []) { const kind = KIND[p?.coverType ?? '']; if (!kind || !/^https:/.test(p.url ?? '') || /\/blank\//.test(p.url!) || pics.some((x) => x.url === p.url)) continue; const small = smallOf(p.url!); pics.push({ url: p.url!, kind, ...(small ? { small } : {}) }); }
  return {
    ids: { anidb: idNum(m.anidb_id), kitsu: idNum(m.kitsu_id), mal: idNum(m.mal_id), imdb: typeof m.imdb_id === 'string' && /^tt\d+$/.test(m.imdb_id) ? m.imdb_id : undefined, tmdb: idNum(m.themoviedb_id), tvdb: idNum(m.thetvdb_id), livechart: idNum(m.livechart_id) },
    titles: texts(j.titles, (s) => clean(s) || undefined), eps, ...(Object.keys(sp).length ? { sp } : {}), ...(pics.length ? { pics } : {}),
  };
}

/** The newest episode out as the record's own dates say. */
const lastOut = (p: Part, now: number): number => { let n = 0; for (const [k, e] of Object.entries(p.eps ?? {})) if (e.air && Date.parse(e.air) <= now) n = Math.max(n, Number(k)); return n; };
export const anizip: Source = {
  id: 'anizip', host: 'api.ani.zip',
  url: (id) => (id > 0 ? `https://api.ani.zip/mappings?anilist_id=${id}` : null),
  read: readAnizip,
  fresh(p, now, h) {
    const age = now - p.at; if (p.stale || age < 0) return false; if (p.none) return age < DAY; if (age < DAY / 2) return true;
    // (The newest episode is out and still without its title or picture: asked for again twice a day, for two months.)
    const n = h?.aired || lastOut(p, now); const e = p.eps?.[n]; const out = e?.air ? now - Date.parse(e.air) : 0;
    if (n && (!e || ((!e.img || !e.t) && out < 60 * DAY))) return false;
    const running = h?.airing ?? Object.values(p.eps ?? {}).some((x) => !!x.air && Date.parse(x.air) > now - 14 * DAY);
    return age < (running ? 7 : 30) * DAY;
  },
};
