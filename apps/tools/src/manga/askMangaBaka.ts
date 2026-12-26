import type { Net } from '../anilist';
import { fold } from '../util/arNorm';
import type { Answer } from './askAniList';
import type { Params } from './catalogue';
import { mbFacts, type MbSeries } from './facts';
import { isBy, personId, type Voice } from './fits';
import { HOMES, langsOf } from './kinds';
import { langTag } from './lang';
import { mbFind } from './mangabaka';
import { RATINGS, type Held, type QueryPerson, type Rating, type Sort, type Tri } from './query';

const GENRES: Record<string, string> = {
  action: 'action', adult: 'adult', adventure: 'adventure', 'avant-garde': 'avant_garde', 'award-winning': 'award_winning', 'boys-love': 'boys_love', comedy: 'comedy', doujinshi: 'doujinshi', drama: 'drama', ecchi: 'ecchi', fantasy: 'fantasy', genderswap: 'gender_bender', 'girls-love': 'girls_love', cooking: 'gourmet', harem: 'harem', hentai: 'hentai', historical: 'historical', horror: 'horror', josei: 'josei', loli: 'lolicon', 'magical-girls': 'mahou_shoujo', 'martial-arts': 'martial_arts', mature: 'mature', mecha: 'mecha', music: 'music', mystery: 'mystery', psychological: 'psychological', romance: 'romance', 'school-life': 'school_life', 'sci-fi': 'sci-fi', seinen: 'seinen', shota: 'shotacon', shoujo: 'shoujo', shounen: 'shounen', 'slice-of-life': 'slice_of_life', smut: 'smut', sports: 'sports', supernatural: 'supernatural', suspense: 'suspense', thriller: 'thriller', tragedy: 'tragedy',
};
const OURS = new Map([...Object.entries(GENRES).map(([id, g]) => [g, id] as const), ['yaoi', 'boys-love'], ['shounen_ai', 'boys-love'], ['yuri', 'girls-love'], ['shoujo_ai', 'girls-love']]);
const RATE: Record<Rating, string> = { safe: 'safe', suggestive: 'suggestive', erotica: 'erotica', explicit: 'pornographic' }; 
const TYPED = ['manga', 'manhwa', 'manhua'];
const code = (l: string): string => { const k = langTag(l); return k === 'es-419' ? 'es-la' : k === 'pt-BR' ? 'pt-br' : k.split('-')[0]; };
const MOST = 25, NONE_THERE = new Set('it pl uk nl sv da fi cs sk hu ro el bg sr hr sl lt lv et ca eu'.split(' '));
const few = (l: readonly string[]): string[] => { const all = [...new Set(l)]; return all.length <= MOST ? all : [...all.filter((x) => !NONE_THERE.has(x)), ...all.filter((x) => NONE_THERE.has(x))].slice(0, MOST); };
export function mbVoice(s: MbSeries & { rating?: number | null; publishers?: ({ name?: string | null } | null)[] | null }, rank: number, met?: ReadonlySet<string>): Voice {
  const f = mbFacts(s), has = [...new Set((s.genres ?? []).map((g) => OURS.get(g)).filter((x): x is string => !!x))], rating = RATINGS.find((r) => RATE[r] === s.content_rating);
  return { facts: f, rank, has: f.format === 'novel' ? [...has, 'novel'] : has, tells: (id) => (id in GENRES && !!s.genres?.length) || id === 'novel', ...(rating ? { ratings: [rating] } : {}), writers: s.authors ?? [], artists: s.artists ?? [], magazines: (s.publishers ?? []).map((p) => p?.name).filter((x): x is string => !!x), ...(s.rating ? { score: Math.round(s.rating) } : {}), ...(met ? { met } : {}) };
}
const ORDER: Record<Sort, string> = { match: 'relevance', follows: 'popularity', score: 'score', latest: 'latest', added: 'latest', title: 'name', year: 'published_start_date', views7: 'trending_7d', views30: 'trending_30d', views90: 'popularity', viewsAll: 'popularity' };
export interface MbPlan { params: Params; met: ReadonlySet<string>; person?: QueryPerson; untold: number }
export function planMangaBaka(h: Held, ratings: readonly Rating[]): MbPlan | null {
  const q = h.query, p: [string, string | number][] = [], met = new Set<string>(); let cannot = false, untold = 0; const text = q.text.trim(); if (!ratings.length) return null;
  if (text) { p.push(['q', text]); met.add('text'); }
  const tags: Record<string, Tri | undefined> = { ...q.tags, ...q.audience }, wanted = Object.keys(tags).filter((id) => tags[id] === 1).sort(), out = Object.keys(tags).filter((id) => tags[id] === -1).sort();
  const any = (q.yesMode === 'any' && Object.values(q.tags).filter((v) => v === 1).length > 1) || Object.values(q.audience).filter((v) => v === 1).length > 1;
  const said = any ? [] : wanted.filter((id) => GENRES[id]); if (said.length < wanted.filter((id) => id !== 'novel' && (any || id !== 'long-strip')).length) cannot = true; for (const id of said) { p.push(['genre', GENRES[id]]); met.add(id in q.audience ? '+audience' : `+tag:${id}`); }
  const all = q.noMode === 'all' && out.length > 1, grown = ratings.some((r) => r === 'erotica' || r === 'explicit'); const drop = all ? [] : out.filter((id) => GENRES[id]); for (const g of new Set([...drop.map((id) => GENRES[id]), ...(grown ? TASTE_TAGS.map((id) => GENRES[id]) : [])])) p.push(['genre_not', g]); untold += out.length - drop.length;
  for (const r of ratings) p.push(['content_rating', RATE[r]]); if (q.ratings.length) met.add('rating');
  const kinds = Object.entries(q.types), yes = kinds.filter((x) => x[1] === 1).map((x) => x[0]), out1 = kinds.filter((x) => x[1] === -1).map((x) => x[0]); const push = (k: string, l: Iterable<string>): void => { for (const x of new Set(l)) p.push([k, x]); };
  const from = Object.entries(q.origin).filter((x) => x[1] === 1).map((x) => code(x[0])), notFrom = [...out1.filter((t) => !TYPED.includes(t)).flatMap(langsOf), ...Object.keys(q.origin).filter((l) => q.origin[l] === -1)].map(code); let langs = from;
  const novel = q.tags.novel === 1, strip = q.tags['long-strip'] === 1 && !any;
  if (yes.includes('webtoon')) untold++; else if (yes.length && yes.every((t) => TYPED.includes(t))) { push('type', yes); met.add('+type'); }
  else if (strip && !yes.length) p.push(['type', 'manhwa']);
  else {
    if (yes.includes('rest')) { notFrom.push(...HOMES.filter((t) => !yes.includes(t)).flatMap(langsOf).map(code)); met.add('+type'); }
    else if (yes.length) { const l = yes.flatMap(langsOf).map(code); langs = from.length ? l.filter((x) => from.includes(x)) : l; if (!langs.length) return null; met.add('+type'); }
    if (novel && !any) { p.push(['type', 'novel']); met.add('+tag:novel'); } else push('type_not', [...out1.filter((t) => TYPED.includes(t)), ...(novel ? [] : ['novel'])]);
  }
  push('original_language', few(langs)); push('original_language_not', few(notFrom)); untold += (out1.includes('rest') ? 1 : 0) + (strip ? 1 : 0);
  const STATE = { ongoing: 'releasing', finished: 'completed', hiatus: 'hiatus', cancelled: 'cancelled', upcoming: 'upcoming' } as const; if (q.status.length < 5) for (const s of q.status) p.push(['status', STATE[s]]);
  if (q.chapters?.[0]) p.push(['chapters_lower', q.chapters[0]]); if (q.chapters?.[1]) p.push(['chapters_upper', q.chapters[1]]); if (q.score) p.push(['rating_lower', q.score]);
  if (q.years?.[0]) p.push(['published_start_date_lower', `${q.years[0]}-01-01`]); if (q.years?.[1]) p.push(['published_start_date_upper', `${q.years[1]}-12-31`]);
  const person = q.people.find((x) => x.want === 1), mag = Object.keys(q.magazines).find((m) => q.magazines[m] === 1); if (person) p.push(['staff', person.name]); if (mag) { p.push(['publisher', mag]); met.add(`+mag:${fold(mag)}`); }
  if (q.added || Object.values(q.groups).includes(1)) cannot = true; untold += q.people.length + Object.keys(q.magazines).length + q.readIn.length + (q.inLibrary ? 1 : 0);
  if (cannot && !text && !person && !mag) return null;
  const up = q.ascending ?? q.sort === 'title', by = q.sort === 'match' && !text ? 'popularity' : ORDER[q.sort]; p.push(['sort_by', by === 'latest' ? 'latest' : by.startsWith('trending') ? by : `${by}_${(by === 'popularity' ? !(q.ascending ?? false) : up) ? 'asc' : 'desc'}`]);
  return { params: p, met, ...(person ? { person } : {}), untold: untold + (cannot ? 1 : 0) };
}
const NAMELESS = /^\s*unknown title\b/i, named = (s: MbSeries): MbSeries => (NAMELESS.test(s.title ?? '') ? { ...s, title: null } : s);
const PER = 50; const live = (s: MbSeries | null | undefined): s is MbSeries => !!s?.id && s.state !== 'deleted' && s.state !== 'merged' && !s.merged_with;
export async function askMangaBaka(p: MbPlan, page: number, net?: Net): Promise<Answer> {
  const r = await mbFind([...p.params, ['limit', PER], ['page', page]], net); let list = (r?.data ?? []).filter(live).map((s, i) => mbVoice(named(s), (page - 1) * PER + i, p.met)).filter((v) => v.facts.titles.length > 0);
  if (p.person) list = list.filter((v) => isBy([...v.facts.authors, ...(v.facts.authorsAlt ?? [])], p.person!) !== false).map((v) => ({ ...v, met: new Set([...p.met, ...(isBy(v.facts.authors, p.person!) ? [personId(p.person!)] : [])]) }));
  return { voices: list, more: !!r?.pagination?.next, ...(p.untold ? {} : { total: r?.pagination?.count ?? 0 }) };
}
