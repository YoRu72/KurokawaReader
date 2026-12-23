// The query as MangaDex understands it, and its answers as voices (fits.ts). Read only; in the catalogue's one queue.
// What its list really does (GET /manga, plain requests, 2026-12-23):
//   · includedTags[] AND unless includedTagsMode says OR; excludedTags[] OR — any of them drops the work — and with AND only
//     a work that has them all goes. (Fantasy 21,941 works; + Adventure 7,043; Fantasy or Adventure 26,378; Fantasy without
//     Action and Romance 5,995 by OR, 19,994 by AND.)
//   · originalLanguage[] any of them, excludedOriginalLanguage[] none of them; zh and zh-hk are two languages there.
//   · publicationDemographic[] (with «none»), status[], contentRating[], availableTranslatedLanguage[]: any of them. year:
//     one year only, so a range is a request for each. authors[], artists[], authorOrArtist, group take ids, found by
//     /author?name= (either order of a Latin name; not the Japanese spelling) and /group?name=.
//   · offset + limit up to 10,000. No filter for the score or the number of chapters; /statistics/manga gives the score.
import type { Net } from '../anilist';
import { fold } from '../util/arNorm';
import type { Answer } from './askAniList';
import type { Params } from './catalogue';
import { mdFacts, type MdManga } from './facts';
import { isBy, personId, type Voice } from './fits';
import { HOMES, langsOf } from './kinds';
import { langTag } from './lang';
import { mdGet } from './mangadex';
import { AUDIENCES, RATINGS, type Audience, type Held, type QueryPerson, type Rating, type Sort } from './query';
import { TAGS, tagById, tagByMd } from './tags';
import type { Lang } from './types';

const RATE: Record<Rating, string> = { safe: 'safe', suggestive: 'suggestive', erotica: 'erotica', explicit: 'pornographic' };
const STRIP = TAGS.find((t) => t.id === 'long-strip')!.md!, NEVER = TAGS.filter((t) => t.young === 'never' && t.md).map((t) => t.md!);
/** A language of ours as its own codes. */
const code = (l: Lang): string[] => { const k = langTag(l); return k === 'es-419' ? ['es-la'] : k === 'zh-Hant' ? ['zh-hk'] : k === 'zh-Hans' ? ['zh'] : k === 'zh' ? ['zh', 'zh-hk'] : [k.toLowerCase()]; };
/** The original languages of a type of comic, in its codes. */
const ofType = (t: string): string[] => langsOf(t).flatMap(code);
/** To read in: Spanish and Portuguese in either of their two kinds. */
const readCode = (l: Lang): string[] => { const k = langTag(l), b = k.split('-')[0]; return k === 'es' || k === 'pt' ? [b, b === 'es' ? 'es-la' : 'pt-br'] : code(l); };

type Tagged = { id?: string; attributes: { name: Record<string, string>; group?: string } };
export function mdVoice(m: MdManga, rank: number, met?: ReadonlySet<string>, score?: number): Voice {
  const f = mdFacts(m); delete f.relations; const a = m.attributes as MdManga['attributes'] & { publicationDemographic?: string | null; availableTranslatedLanguages?: (string | null)[] | null }; const tags = (a.tags ?? []) as Tagged[]; const who = a.publicationDemographic as Audience | null | undefined;
  const has = [...tags.map((t) => (t.id ? tagByMd(t.id)?.id : undefined)), who && AUDIENCES.includes(who) ? who : who === null ? 'none' : undefined].filter((x): x is string => !!x); const rating = RATINGS.find((r) => RATE[r] === a.contentRating);
  const makers = (type: string): string[] => (m.relationships ?? []).filter((r) => r.type === type).map((r) => r.attributes?.name).filter((x): x is string => !!x);
  return {
    facts: f, rank, has, tells: (id) => (!!tagById(id)?.md && tags.length > 0) || (!!who && AUDIENCES.includes(id as Audience)) || id === 'novel', ...(rating ? { ratings: [rating] } : {}),
    readIn: (a.availableTranslatedLanguages ?? []).filter((l): l is string => !!l).map(langTag), writers: makers('author'), artists: makers('artist'), ...(score ? { score } : {}), ...(met ? { met } : {}),
  };
}

const ORDER: Record<Sort, string> = { match: 'relevance', follows: 'followedCount', score: 'rating', latest: 'latestUploadedChapter', added: 'createdAt', title: 'title', year: 'year', views7: 'followedCount', views30: 'followedCount', views90: 'followedCount', viewsAll: 'followedCount' };
export interface MdPlan {
  /** One request each, on every page. */
  lists: Params[]; met: ReadonlySet<string>; person?: QueryPerson; group?: string; order: readonly [string, string];
  /** The score is asked for beside it. */
  scores: boolean;
  /** Conditions it was not told: its count is then not the count of what fits. */
  untold: number;
}
export function planMangaDex(h: Held, ratings: readonly Rating[]): MdPlan | null {
  const q = h.query, met = new Set<string>(), base: [string, string | number][] = []; let cannot = false, untold = 0; if (!ratings.length) return null;
  const text = q.text.trim(); if (text) { base.push(['title', text]); met.add('text'); }
  const wanted = Object.keys(q.tags).filter((id) => q.tags[id] === 1).sort(), out = Object.keys(q.tags).filter((id) => q.tags[id] === -1).sort(); let rated = [...ratings];
  // (Ecchi, Smut, Adult, Hentai are no tags there: the works of that age rating are the nearest it has.)
  const byRating = wanted.filter((id) => !tagById(id)?.md && tagById(id)?.rating && ['ecchi', 'smut', 'adult', 'hentai'].includes(id)), uuid = wanted.filter((id) => tagById(id)?.md), any = q.yesMode === 'any' && wanted.length > 1;
  if (!any && byRating.length) { rated = rated.filter((r) => byRating.every((id) => RATINGS.indexOf(r) >= RATINGS.indexOf(tagById(id)!.rating!))); if (!rated.length) return null; for (const id of byRating) met.add(`+tag:${id}`); }
  if (uuid.length) { for (const id of uuid) base.push(['includedTags[]', tagById(id)!.md!]); if (any) base.push(['includedTagsMode', 'OR']); if (any) met.add('+tags'); else for (const id of uuid) met.add(`+tag:${id}`); }
  if (any ? !uuid.length : uuid.length + byRating.length < wanted.length) cannot = true;
  for (const r of rated) base.push(['contentRating[]', RATE[r]]); if (q.ratings.length) met.add('rating');

  // (With works for adults among the results, those with characters who are children are never even asked for.)
  const grown = rated.some((r) => r === 'erotica' || r === 'explicit'), all = q.noMode === 'all' && out.length > 1, drop = out.filter((id) => tagById(id)?.md); const tellAll = all && !grown && drop.length === out.length;
  const without = new Set([...(all && !tellAll ? [] : drop.map((id) => tagById(id)!.md!)), ...(grown ? NEVER : [])]); for (const id of without) base.push(['excludedTags[]', id]); if (tellAll) { base.push(['excludedTagsMode', 'AND']); met.add('-tags'); }
  untold += all && !tellAll ? 1 : out.length - drop.length;

  const yes = Object.keys(q.types).filter((t) => q.types[t as keyof typeof q.types] === 1), notFrom = [...Object.keys(q.types).filter((t) => q.types[t as keyof typeof q.types] === -1).flatMap(ofType), ...Object.keys(q.origin).filter((l) => q.origin[l] === -1).flatMap(code)], from = Object.keys(q.origin).filter((l) => q.origin[l] === 1).flatMap(code);
  for (const l of new Set(notFrom)) base.push(['excludedOriginalLanguage[]', l]); if (q.types.rest === -1) untold++;
  let lists: [string, string | number][][] = [base];
  if (yes.length) {
    // (A webtoon is a form there, not a country: a list of its own beside the countries'.)
    const langs = yes.flatMap(ofType), kinds: [string, string | number][][] = [];
    // (From anywhere else: all but the types nobody asked for.)
    if (yes.includes('rest')) kinds.push([...HOMES.filter((t) => !yes.includes(t)).flatMap(ofType).filter((l) => !notFrom.includes(l)).map((l): [string, string] => ['excludedOriginalLanguage[]', l]), ...from.map((l): [string, string] => ['originalLanguage[]', l])]);
    else if (langs.length) { const both = from.length ? langs.filter((l) => from.includes(l)) : langs; if (both.length) kinds.push(both.map((l) => ['originalLanguage[]', l])); }
    if (yes.includes('webtoon') && !(any && uuid.length)) kinds.push([['includedTags[]', STRIP], ...from.map((l): [string, string] => ['originalLanguage[]', l])]); else if (yes.includes('webtoon')) untold++;
    if (!kinds.length) return null; lists = kinds.map((k) => [...base, ...k]); met.add('+type');
  } else for (const l of from) base.push(['originalLanguage[]', l]);

  const who = Object.keys(q.audience) as Audience[], whom = who.filter((a) => q.audience[a] === 1 && a !== 'kids'), notWho = who.filter((a) => q.audience[a] === -1 && a !== 'kids'); const add = (x: [string, string | number]): void => { for (const l of new Set(lists)) l.push(x); };
  if (who.some((a) => q.audience[a] === 1)) { if (whom.length) { for (const a of whom) add(['publicationDemographic[]', a]); if (q.audience.kids !== 1) met.add('+audience'); } else cannot = true; }
  else if (notWho.length) for (const a of AUDIENCES) if (a !== 'kids' && !notWho.includes(a)) add(['publicationDemographic[]', a]);
  const status = q.status.filter((s) => s !== 'upcoming'); if (q.status.length && !status.length) cannot = true; else if (q.status.length < 5) for (const s of status) add(['status[]', s === 'finished' ? 'completed' : s]);
  for (const l of new Set(q.readIn.flatMap(readCode))) add(['availableTranslatedLanguage[]', l]);
  if (q.years) { const [a, b] = [q.years[0] ?? NaN, q.years[1] ?? NaN]; if (b - a >= 0 && (b - a + 1) * lists.length <= 6) lists = lists.flatMap((l) => Array.from({ length: b - a + 1 }, (_, i) => [...l, ['year', a + i] as [string, number]])); else untold++; }
  // (By the hour: the same question within it is the same request.)
  if (q.added) { add(['createdAtSince', `${new Date(Date.now() - q.added * 864e5).toISOString().slice(0, 13)}:00:00`]); met.add('added'); }
  untold += (q.score ? 1 : 0) + (q.chapters ? 1 : 0) + q.people.length + Object.keys(q.magazines).length + Object.keys(q.groups).length + (q.inLibrary ? 1 : 0);
  const person = q.people.find((p) => p.want === 1 && p.key?.startsWith('md:')) ?? q.people.find((p) => p.want === 1), group = Object.keys(q.groups).find((g) => q.groups[g] === 1); if (Object.values(q.magazines).includes(1)) cannot = true;
  if (cannot && !text && !person && !group) return null;
  const by = q.sort === 'match' && !text ? 'followedCount' : ORDER[q.sort];
  return { lists, met, ...(person ? { person } : {}), ...(group ? { group } : {}), order: [`order[${by}]`, (q.ascending ?? q.sort === 'title') ? 'asc' : 'desc'], scores: !!q.score, untold: untold + (cannot ? 1 : 0) };
}

interface List { data?: MdManga[] | null; total?: number }
const WITH: Params = ['author', 'artist', 'cover_art'].map((i) => ['includes[]', i] as const); const PER = 50, DEEP = 10_000;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** The people and the group of the plan as its ids; null: it knows no such one. */
async function named(p: MdPlan, net?: Net): Promise<Params | null> {
  const out: [string, string][] = [];
  if (p.person) {
    const own = /^md:(.+)$/.exec(p.person.key ?? '')?.[1]; let ids = own && UUID.test(own) ? [own] : [];
    if (!ids.length) { const r = await mdGet<{ data?: { id: string; attributes?: { name?: string } }[] }>('/author', [['name', p.person.name], ['limit', 20]], net); ids = (r?.data ?? []).filter((a) => a.attributes?.name && isBy([a.attributes.name], p.person!) === true).map((a) => a.id); }
    // (Two ids at once would be works by both.)
    if (!ids.length) return null; out.push([p.person.role === 'author' ? 'authors[]' : p.person.role === 'artist' ? 'artists[]' : 'authorOrArtist', ids[0]]);
  }
  if (p.group) { const r = await mdGet<{ data?: { id: string; attributes?: { name?: string } }[] }>('/group', [['name', p.group], ['limit', 20]], net); const k = fold(p.group), name = (g: { attributes?: { name?: string } }): string => fold(g.attributes?.name ?? ''), id = ((r?.data ?? []).find((g) => name(g) === k) ?? (r?.data ?? []).find((g) => name(g).includes(k)))?.id; if (!id) return null; out.push(['group', id]); }
  return out;
}
export async function askMangaDex(p: MdPlan, page: number, net?: Net, per = PER): Promise<Answer> {
  if (page * per > DEEP) return { voices: [], more: false }; const who = await named(p, net); if (!who) return { voices: [], more: false };
  const met = new Set(p.met); if (p.person) met.add(personId(p.person)); if (p.group) met.add(`+group:${fold(p.group)}`);
  const got = await Promise.all(p.lists.map((l) => mdGet<List>('/manga', [...l, ...who, p.order, ['limit', per], ['offset', (page - 1) * per], ...WITH], net))); const found = new Map<string, { m: MdManga; rank: number }>(); let total = 0, more = false;
  for (const r of got) { total += r?.total ?? 0; more ||= (r?.total ?? 0) > page * per; (r?.data ?? []).forEach((m, i) => { if (m?.id && m.attributes?.title && !found.has(m.id)) found.set(m.id, { m, rank: (page - 1) * per + i }); }); }
  const score = new Map<string, number>();
  if (p.scores && found.size) { const s = await mdGet<{ statistics?: Record<string, { rating?: { bayesian?: number | null } | null }> }>('/statistics/manga', [...found.keys()].slice(0, 100).map((id) => ['manga[]', id] as const), net).catch(() => null); for (const [id, x] of Object.entries(s?.statistics ?? {})) if (x.rating?.bayesian) score.set(id, Math.round(x.rating.bayesian * 10)); }
  return { voices: [...found.values()].map(({ m, rank }) => mdVoice(m, rank, met, score.get(m.id))), more: more && (page + 1) * per <= DEEP, ...(p.untold ? {} : { total }) };
}
/** The entries with these ids: they are asked for when they would settle whether two cards are one work. */
export async function mdVoicesOf(ids: readonly string[], net?: Net): Promise<Voice[]> {
  const want = ids.slice(0, 100); if (!want.length) return [];
  const r = await mdGet<List>('/manga', [...want.map((x) => ['ids[]', x] as const), ['limit', 100], ...WITH, ...RATINGS.map((x) => ['contentRating[]', RATE[x]] as const)], net); return (r?.data ?? []).flatMap((m) => (m?.id && m.attributes?.title ? [mdVoice(m, Infinity)] : []));
}
/** How many works fit, for the filter panel's button: null when it was not told everything. */
export async function countMangaDex(p: MdPlan, net?: Net): Promise<number | null> {
  if (p.untold) return null; const got = await Promise.all(p.lists.map((l) => mdGet<List>('/manga', [...l, ['limit', 1]], net))); return got.reduce((n, r) => n + (r?.total ?? 0), 0);
}
