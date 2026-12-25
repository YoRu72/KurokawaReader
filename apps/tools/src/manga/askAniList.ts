// The query as AniList understands it, and its answers as voices (fits.ts). Read only.
// What its filters really do — seen with plain requests on 2026-12-23, not what its schema says:
//   · genre_in, tag_in and both together: the work has ALL of them. genre_not_in, tag_not_in: any of them drops it. There is
//     no «any of these wanted» (one aliased Page per tag here) and no «leave out only what has all» (sorted out afterwards).
//   · a tag counts from rank 18 or so, wanted or left out; minimumTagRank moves both, so it is left alone.
//   · a name it does not know in tag_in, a genre in tag_in, or an empty list: nothing is found, and nothing is said.
//   · countryOfOrigin_in and _not_in take lists (JP, KR, CN, TW; there is nothing else in it), and so does status_in; but
//     `status` answers RELEASING for a work on hiatus: status(version: 2) says it.
//   · chapters_greater/_lesser are strict and drop, without a word, every work whose chapters it does not know — all running
//     ones: those are asked for beside it and shown last. averageScore_greater is «at least». startDate drops the undated.
//   · 5,000 works deep at most; pageInfo.total is 5,000 whenever there is a next page, and right when there is none.
//   · Media has no filter for people: their works are under staff { staffMedia }. Only what is «adult» is told, not how much.
import { gql, type Net } from '../anilist';
import { alFacts, type AlMedia } from './facts';
import { isBy, personId, saysText, type Voice } from './fits';
import type { Held, MangaQuery, QueryPerson, Rating, Sort } from './query';
import { langsOf } from './kinds';
import { TAGS, tagById } from './tags';
import { langTag } from './lang';
import { askable, normTitle, readTitle } from './titles';
import type { Work } from './types';

const RANK = 18;
const BY_GENRE = new Map(TAGS.filter((t) => t.genre).map((t) => [t.genre!, t.id])), BY_TAG = new Map(TAGS.filter((t) => t.al).map((t) => [t.al!, t.id]));
const STATUS: Record<NonNullable<Work['status']>, string> = { ongoing: 'RELEASING', finished: 'FINISHED', hiatus: 'HIATUS', cancelled: 'CANCELLED', upcoming: 'NOT_YET_RELEASED' };
const COUNTRY: Record<string, string[]> = { ja: ['JP'], ko: ['KR'], zh: ['CN', 'TW'] };
export const CARD = `fragment C on Media { id idMal title { romaji english native } synonyms coverImage { large extraLarge } bannerImage format status: status(version: 2) chapters volumes countryOfOrigin startDate { year } genres averageScore popularity isAdult tags { name rank } staff(perPage: 10) { edges { role node { name { full native alternative } } } } description(asHtml: false) }`;
const WRITES = /story|original|writ|script/i, DRAWS = /\bart\b|illustrat/i, HELPS = /translat|letter|assist|edit|touch|design/i;

const known = (l: (string | undefined)[]): string[] => [...new Set(l.filter((x): x is string => !!x))];
export function alVoice(m: AlMedia, rank: number, met?: ReadonlySet<string>): Voice {
  const f = alFacts(m); delete f.relations; const tags = (m.tags ?? []).filter((t) => t && (t.rank ?? 0) >= RANK).map((t) => BY_TAG.get(t!.name)); const makers = (re: RegExp): string[] => known((m.staff?.edges ?? []).filter((e) => re.test(e.role ?? '') && !HELPS.test(e.role ?? '')).flatMap((e) => [e.node?.name?.full, e.node?.name?.native, ...(e.node?.name?.alternative ?? [])].map((x) => x ?? undefined)));
  const has = known([...(m.genres ?? []).map((g) => BY_GENRE.get(g)), ...tags, m.format === 'ONE_SHOT' ? 'oneshot' : undefined, m.format === 'NOVEL' ? 'novel' : undefined]);
  const genres = !!m.genres?.length, tagged = !!m.tags?.length;
  return {
    facts: f, rank, has, tells: (id) => { const t = tagById(id); return (!!t?.genre && genres) || (!!t?.al && tagged) || id === 'oneshot' || id === 'novel'; },
    ...(typeof m.isAdult === 'boolean' ? { ratings: (m.isAdult ? ['erotica', 'explicit'] : m.genres?.includes('Ecchi') ? ['suggestive'] : ['safe', 'suggestive']) as Rating[] } : {}), writers: makers(WRITES), artists: makers(DRAWS), ...(met ? { met } : {}),
  };
}

type Args = Record<string, [type: string, value: unknown]>;
/** Null: it has no words for what is wanted (or nothing it has could fit), and is not asked. */
export interface AlPlan { pages: Args[]; met: ReadonlySet<string>; person?: QueryPerson; sort: string[]; text: string }
const ORDER: Record<Exclude<Sort, 'match'>, string> = { follows: 'POPULARITY', score: 'SCORE', latest: 'UPDATED_AT', added: 'ID', title: 'TITLE_ROMAJI', year: 'START_DATE', views7: 'TRENDING', views30: 'TRENDING', views90: 'POPULARITY', viewsAll: 'POPULARITY' };
export function alOrder(q: MangaQuery): string[] {
  if (q.sort === 'match') return q.text.trim() ? ['SEARCH_MATCH'] : ['TRENDING_DESC', 'POPULARITY_DESC'];
  const up = q.ascending ?? q.sort === 'title', o = ORDER[q.sort]; return [up ? o : `${o}_DESC`, ...(o === 'POPULARITY' ? [] : ['POPULARITY_DESC'])];
}
/** `ratings`: those that may come at all (what was asked for, within what is switched on). */
export function planAniList(h: Held, ratings: readonly Rating[]): AlPlan | null {
  const q = h.query, met = new Set<string>(), a: Args = {}; const text = q.text.trim(); let cannot = false; // (something wanted it has no words for)
  const adult = ratings.some((r) => r === 'erotica' || r === 'explicit'), plain = ratings.some((r) => r === 'safe' || r === 'suggestive'); if (!adult && !plain) return null;
  if (!adult || !plain) a.isAdult = ['Boolean', adult];
  const wanted = Object.entries({ ...q.tags, ...q.audience }).filter((x) => x[1] === 1).map((x) => x[0]).sort(), out = Object.entries({ ...q.tags, ...q.audience }).filter((x) => x[1] === -1).map((x) => x[0]).sort();
  const audience = Object.keys(q.audience); const list = (k: string, t: string, v: string[]): void => { if (v.length) a[k] = [t, [...((a[k]?.[1] as string[] | undefined) ?? []), ...v]]; };
  const formats = new Set<string>(); const say = (id: string): [string, string] | null => { const t = tagById(id); return t?.genre ? ['genre_in', t.genre] : t?.al ? ['tag_in', t.al] : null; };

  // Who made it: a road of its own, the rest is sorted out afterwards.
  const person = q.people.find((p) => p.want === 1 && p.key?.startsWith('al:')) ?? q.people.find((p) => p.want === 1);
  if (Object.values(q.magazines).includes(1) || Object.values(q.groups).includes(1)) cannot = true;

  const tags = wanted.filter((id) => !audience.includes(id)), whom = wanted.filter((id) => audience.includes(id) && id !== 'none'); const forks: Args[] = [];
  for (const id of ['oneshot', 'novel']) if (tags.includes(id) && (q.yesMode === 'all' || tags.length === 1)) { formats.add(id === 'novel' ? 'NOVEL' : 'ONE_SHOT'); met.add(`+tag:${id}`); }
  const rest = tags.filter((id) => !met.has(`+tag:${id}`)), sayable = rest.filter(say);
  if (q.yesMode === 'any' && tags.length > 1) { for (const id of sayable.slice(0, 5)) { const [k, v] = say(id)!; forks.push({ [k]: ['[String]', [v]] }); } if (forks.length) met.add('+tags'); else cannot = true; } else { for (const id of sayable) { const [k, v] = say(id)!; list(k, '[String]', [v]); met.add(`+tag:${id}`); } if (sayable.length < rest.length) cannot = true; }
  // (That nobody has said for whom it is, and since when it has it, it cannot tell.)
  if (q.added || (q.audience.none === 1 && !whom.length)) cannot = true;
  // (One audience is a tag like any other; of several, any will do: a page for each, unless the tags have theirs.)
  if (whom.length === 1) { list('tag_in', '[String]', [tagById(whom[0])!.al!]); met.add('+audience'); } else if (whom.length && !forks.length) { for (const id of whom) forks.push({ tag_in: ['[String]', [tagById(id)!.al!]] }); met.add('+audience'); }
  if (q.noMode === 'any' || out.length < 2) for (const id of out) { const t = say(id); if (t) list(t[0] === 'genre_in' ? 'genre_not_in' : 'tag_not_in', '[String]', [t[1]]); }
  if (adult && !plain) list('tag_not_in', '[String]', TAGS.filter((t) => t.young && t.al).map((t) => t.al!).filter((n) => !(a.tag_not_in?.[1] as string[] | undefined)?.includes(n)));
  if (!formats.has('NOVEL') && !(q.tags.novel === 1)) a.format_not_in = ['[MediaFormat]', ['NOVEL']];
  if (q.tags.oneshot === -1 && (q.noMode === 'any' || out.length < 2)) a.format_not_in = ['[MediaFormat]', [...((a.format_not_in?.[1] as string[] | undefined) ?? []), 'ONE_SHOT']];
  if (formats.size) { a.format_in = ['[MediaFormat]', [...formats]]; if (formats.has('NOVEL')) delete a.format_not_in; }

  const types = Object.entries(q.types), yes = types.filter((x) => x[1] === 1).map((x) => x[0]), codes = (ls: (string | undefined)[]): string[] => known(ls.flatMap((l) => (l ? COUNTRY[langTag(l).split('-')[0]] ?? [] : [])));
  const origins = Object.entries(q.origin); let from: string[] | null = null; const both = (l: string[]): void => { from = from ? from.filter((x) => l.includes(x)) : l; };
  // (It has comics from these countries only: with none of them wanted it is not asked.)
  if (yes.length && !yes.includes('webtoon')) both(codes(yes.flatMap(langsOf)));
  if (origins.some((x) => x[1] === 1)) both(codes(origins.filter((x) => x[1] === 1).map((x) => x[0])));
  const notFrom = codes([...types.filter((x) => x[1] === -1).flatMap((x) => langsOf(x[0])), ...origins.filter((x) => x[1] === -1).map((x) => x[0])]);
  if (from) { const left: string[] = (from as string[]).filter((c) => !notFrom.includes(c)); if (!left.length) return null; a.countryOfOrigin_in = ['[CountryCode]', left]; } else if (notFrom.length) a.countryOfOrigin_not_in = ['[CountryCode]', notFrom];

  if (q.status.length && q.status.length < 5) a.status_in = ['[MediaStatus]', q.status.map((s) => STATUS[s])];
  if (q.years?.[0]) a.startDate_greater = ['FuzzyDateInt', q.years[0] * 10000 - 1]; if (q.years?.[1]) a.startDate_lesser = ['FuzzyDateInt', (q.years[1] + 1) * 10000];
  if (q.score) a.averageScore_greater = ['Int', q.score];
  if (text) { a.search = ['String', text]; met.add('text'); } else if (cannot && !person) return null;
  let pages: Args[] = (forks.length ? forks : [{}]).map((f) => ({ ...a, ...Object.fromEntries(Object.entries(f).map(([k, [t, v]]) => [k, [t, [...((a[k]?.[1] as string[] | undefined) ?? []), ...(v as string[])]]])) } as Args));
  const [low, high] = q.chapters ?? [null, null];
  // (Whose chapters it does not know: running ones, never the finished.)
  if (low !== null || high !== null) { const sure = pages.map((p) => ({ ...p, ...(low !== null ? { chapters_greater: ['Int', low - 1] as [string, unknown] } : {}), ...(high !== null ? { chapters_lesser: ['Int', high + 1] as [string, unknown] } : {}) })); pages = [...sure, ...(q.status.length && q.status.every((s) => s === 'finished' || s === 'cancelled') ? [] : pages.map((p) => (p.status_in ? p : { ...p, status_not_in: ['[MediaStatus]', ['FINISHED', 'CANCELLED']] as [string, unknown] })))].slice(0, 6); }
  return { pages, met, ...(person ? { person } : {}), sort: alOrder(q), text };
}

export interface Answer { voices: Voice[]; more: boolean; /** How many there are in all, when it said so and was told everything. */ total?: number }
interface PageOf { pageInfo?: { hasNextPage?: boolean; total?: number } | null; media?: (AlMedia | null)[] | null }
export interface StaffOf { id: number; name?: { full?: string | null; native?: string | null; alternative?: (string | null)[] | null } | null; staffMedia?: { pageInfo?: { hasNextPage?: boolean } | null; edges?: ({ staffRole?: string | null; node?: AlMedia | null } | null)[] | null } | null }
const DEEP = 5000;
export async function askAniList(p: AlPlan, page: number, net?: Net): Promise<Answer> {
  if (p.person) return byPerson(p, p.person, page, net);
  const n = p.pages.length, per = n === 1 ? 50 : 30; if (page * per > DEEP) return { voices: [], more: false };
  const vars: Record<string, unknown> = { page, per, sort: p.sort }, types: string[] = ['$page: Int', '$per: Int', '$sort: [MediaSort]'];
  const parts = p.pages.map((args, i) => `p${i}: Page(page: $page, perPage: $per) { pageInfo { hasNextPage total } media(type: MANGA, sort: $sort${Object.entries(args).map(([k, [t, v]]) => { const name = `${k}${i}`; vars[name] = v; types.push(`$${name}: ${t}`); return `, ${k}: $${name}`; }).join('')}) { ...C } }`);
  const d = await gql<Record<string, PageOf | null>>(`query (${types.join(', ')}) { ${parts.join(' ')} } ${CARD}`, vars, false, false, net);
  const voices: Voice[] = [], seen = new Set<number>(); let more = false; const at = (page - 1) * per;
  for (let i = 0; i < n; i++) { const got = d[`p${i}`]; more ||= !!got?.pageInfo?.hasNextPage; (got?.media ?? []).forEach((m, k) => { if (m?.id && m.title && !seen.has(m.id)) { seen.add(m.id); voices.push(alVoice(m, at + k, p.met)); } }); }
  const total = n === 1 && !more && page === 1 ? d.p0?.pageInfo?.total ?? voices.length : undefined;
  return { voices, more: more && (page + 1) * per <= DEEP, ...(total !== undefined ? { total } : {}) };
}
/** Who that is there: by his id, else everybody whose name is that one. */
async function staffIds(p: QueryPerson, net?: Net): Promise<number[]> {
  const id = /^al:(\d+)$/.exec(p.key ?? '')?.[1]; if (id) return [Number(id)];
  const d = await gql<{ Page: { staff?: (StaffOf | null)[] | null } | null }>('query ($s: String) { Page(perPage: 10) { staff(search: $s) { id name { full native alternative } staffMedia(type: MANGA, perPage: 1) { edges { staffRole } } } } }', { s: p.name }, false, false, net);
  return (d.Page?.staff ?? []).filter((s): s is StaffOf => !!s?.id && !!s.staffMedia?.edges?.length && isBy(known([s.name?.full ?? undefined, s.name?.native ?? undefined, ...(s.name?.alternative ?? []).map((x) => x ?? undefined)]), p) === true).slice(0, 3).map((s) => s.id);
}
async function byPerson(p: AlPlan, who: QueryPerson, page: number, net?: Net): Promise<Answer> {
  const ids = await staffIds(who, net); if (!ids.length) return { voices: [], more: false }; const met = new Set([personId(who)]);
  const d = await gql<Record<string, StaffOf | null>>(`query ($page: Int, $sort: [MediaSort], ${ids.map((_, i) => `$i${i}: Int`).join(', ')}) { ${ids.map((_, i) => `p${i}: Staff(id: $i${i}) { id staffMedia(type: MANGA, page: $page, perPage: 25, sort: $sort) { pageInfo { hasNextPage } edges { staffRole node { ...C } } } }`).join(' ')} } ${CARD}`, { page, sort: p.sort[0] === 'SEARCH_MATCH' ? ['POPULARITY_DESC'] : p.sort, ...Object.fromEntries(ids.map((id, i) => [`i${i}`, id])) }, false, false, net);
  const voices: Voice[] = [], seen = new Set<number>(); let more = false;
  ids.forEach((_, i) => {
    const list = d[`p${i}`]?.staffMedia; more ||= !!list?.pageInfo?.hasNextPage;
    (list?.edges ?? []).forEach((e, k) => {
      const m = e?.node, role = e?.staffRole ?? ''; if (!m?.id || !m.title || seen.has(m.id) || HELPS.test(role)) return; const wrote = WRITES.test(role), drew = DRAWS.test(role); if ((who.role === 'author' && !wrote && drew) || (who.role === 'artist' && !drew && wrote)) return;
      const v = alVoice(m, (page - 1) * 25 + k, met); if (p.text && !saysText(v.facts.titles.map((t) => t.text), p.text)) return; seen.add(m.id); voices.push(v);
    });
  });
  return { voices, more };
}

/** What it has under these titles, several in one request: to learn where a work that only a source has is from, and what
 *  it is about. Only entries that carry the very title come back. */
export const TITLES_AT_ONCE = 10;
export async function alByTitles(titles: readonly string[], net?: Net): Promise<Voice[]> {
  const want = titles.slice(0, TITLES_AT_ONCE); if (!want.length) return [];
  const d = await gql<Record<string, PageOf | null>>(`query (${want.map((_, i) => `$s${i}: String`).join(', ')}) { ${want.map((_, i) => `p${i}: Page(perPage: 4) { media(type: MANGA, search: $s${i}) { ...C } }`).join(' ')} } ${CARD}`, Object.fromEntries(want.map((t, i) => [`s${i}`, askable(t)])), false, false, net);
  const out = new Map<string, Voice>(); const key = (t: string): string => normTitle(readTitle(t).base);
  want.forEach((t, i) => { for (const m of d[`p${i}`]?.media ?? []) if (m?.id && m.title) { const v = alVoice(m, Infinity); if (v.facts.titles.some((x) => key(x.text) === key(t))) out.set(v.facts.at, v); } });
  return [...out.values()];
}
/** The entries with these numbers: what says whether a one-shot with its series' number is that series or not. */
export async function alByIds(ids: readonly number[], net?: Net): Promise<Voice[]> {
  const want = ids.slice(0, 50); if (!want.length) return [];
  const d = await gql<{ p0: PageOf | null }>(`query ($i: [Int]) { p0: Page(perPage: 50) { media(type: MANGA, id_in: $i) { ...C } } } ${CARD}`, { i: want }, false, false, net); return (d.p0?.media ?? []).flatMap((m) => (m?.id && m.title ? [alVoice(m, Infinity)] : []));
}
