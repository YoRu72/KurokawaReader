// The openings and endings: their songs, who sings them and the episodes each plays in, as text. (The service holds the
// clips too; they are never asked for.) A show may be under its other site's number only: asked by that when the first
// finds nothing.
import type { Answer, Hint, Part, Source, Theme } from './types';
import { merged } from './merge';
import { peek } from './store';

const DAY = 86400000; const URL_ = 'https://rs.animethemes.moe/graphql';
export const QUERY = 'query($site:ResourceSite!,$ids:[Int!]!){filterAnimeByExternalSite(site:$site,id:$ids){themes{type sequence group{name slug} entries{episodes nsfw spoiler} song{title{romaji native} staff{role as relevance artist{name{main}}}}}}}';
type Raw = { type?: string; sequence?: number | null; group?: { name?: string; slug?: string } | null; entries?: ({ episodes?: string | null; nsfw?: boolean; spoiler?: boolean } | null)[]; song?: { title?: { romaji?: string | null; native?: string | null } | null; staff?: ({ role?: string; as?: string | null; relevance?: number; artist?: { name?: { main?: string } | null } | null } | null)[] } | null };

export function readThemes(body: string): Theme[] {
  const shows = (JSON.parse(body) as { data?: { filterAnimeByExternalSite?: { themes?: (Raw | null)[] }[] } | null })?.data?.filterAnimeByExternalSite; if (!Array.isArray(shows)) throw new Error('not an answer');
  const out: Theme[] = [];
  for (const x of shows.flatMap((s) => (Array.isArray(s?.themes) ? s.themes : []))) {
    if (!x || (x.type !== 'OP' && x.type !== 'ED')) continue;
    const song = (x.song?.title?.romaji || x.song?.title?.native || '').trim(); const e = (x.entries ?? []).filter((v) => !!v).map((v) => ({ r: (v!.episodes ?? '').trim(), ...(v!.spoiler ? { s: true as const } : {}), ...(v!.nsfw ? { x: true as const } : {}) }));
    if (!song || !e.length) continue;
    const by = [...new Set((x.song?.staff ?? []).filter((s) => !!s && (!s.role || /perform|sing|vocal/i.test(s.role))).map((s) => (s!.as || s!.artist?.name?.main || '').trim()).filter(Boolean))];
    out.push({ k: x.type, ...(x.sequence ? { n: x.sequence } : {}), ...(x.group?.slug ? { g: x.group.slug, gn: x.group.name || x.group.slug } : {}), song, by, e });
  }
  // (By their number: the service gives them as they were added. The stable order keeps the versions of one together.)
  return out.sort((a, b) => (a.n ?? 1e4) - (b.n ?? 1e4));
}
export const animethemes: Source = {
  id: 'themes', host: 'rs.animethemes.moe',
  url: (id) => (id > 0 ? URL_ : null), read: (b): Answer => ({ themes: readThemes(b) }),
  async load(id, get) {
    const ask = (site: string, n: number) => get(URL_, readThemes, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ query: QUERY, variables: { site, ids: [n] } }) });
    const own = await ask('ANILIST', id); const mal = own?.length ? undefined : merged(peek(id)).ids.mal;
    return { themes: (own?.length ? own : mal ? await ask('MAL', mal) : null) ?? [] };
  },
  fresh: (p: Part, now: number, h?: Hint) => { const age = now - p.at; return !p.stale && age >= 0 && age < (!p.themes?.length ? 3 : h?.airing ? 7 : 60) * DAY; },
};

/** «1-14, 16» as spans; an open end («17-») runs on; what is not a number («Movie») says nothing. */
export function spans(r: string): [number, number][] {
  return r.split(/[,&]/).map((x) => /^\s*(\d+)\s*(?:([-–~])\s*(\d+)?)?\s*$/.exec(x)).filter((m) => !!m).map((m): [number, number] => [Number(m![1]), m![2] ? (m![3] ? Number(m![3]) : Infinity) : Number(m![1])]).filter(([a, b]) => b >= a);
}
/** Several entries' spans as one list, touching ones joined. */
export function joined(rs: string[]): [number, number][] {
  const out: [number, number][] = [];
  for (const [a, b] of rs.flatMap(spans).sort((x, y) => x[0] - y[0] || x[1] - y[1])) { const l = out[out.length - 1]; if (l && a <= l[1] + 1) l[1] = Math.max(l[1], b); else out.push([a, b]); }
  return out;
}
/** A dub's version of a song (its group is a language: EN, EN4Kids, FR…), told apart from the show's own. */
export const isDub = (x: Theme): boolean => /^(?:EN|FR|DE|ES|IT|PT|KO|KR|ZH|CN|AR|LATAM)(?:$|[^a-z])/.test(x.g ?? '');
/** The songs as this reader may see them: entries for adults left out unless those are on. */
export const allowed = (xs: Theme[], adult: boolean): Theme[] => (adult ? xs : xs.map((x) => ({ ...x, e: x.e.filter((v) => !v.x) })).filter((x) => x.e.length));
/** What opens and closes episode `ep`, every version of a song looked at; `s`: that version gives the story away. */
export function themesAt(xs: Theme[], ep: number): { x: Theme; s: boolean }[] {
  const out: { x: Theme; s: boolean }[] = [];
  for (const x of xs) {
    if (isDub(x)) continue; const on = x.e.filter((v) => spans(v.r).some(([a, b]) => ep >= a && ep <= b)); if (!on.length) continue;
    if (!out.some((o) => o.x.k === x.k && o.x.song === x.song)) out.push({ x, s: on.every((v) => v.s) });
  }
  return out.sort((a, b) => (a.x.k === b.x.k ? 0 : a.x.k === 'OP' ? -1 : 1));
}
