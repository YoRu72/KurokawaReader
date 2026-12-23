// What is asked of the manga sources: the query, its typed form (-manhwa, tag:"time travel", year:2015-2020), its link form,
// the saved and the last searches, and what the reader always leaves out. No screens and no network here.
// One rule is kept wherever a query is made, read or stored: tags and words for characters who are children can only be
// left out (tags.ts young), and what is asked of works for adults never asks for them in any wording (policy.ts keeps the
// same rule on results).
import type { Lang } from './types';
import { TAGS, saysChild, tagById } from './tags';
import { wordsOf, type WordId } from './tagFind';
import { fold } from '../util/arNorm';
import { activeId, keyFor } from '../library/profiles';

export type Tri = 1 | -1; // wanted | left out
export type TypeId = 'manga' | 'manhwa' | 'manhua' | 'webtoon' | 'other';
export type Audience = 'shounen' | 'shoujo' | 'seinen' | 'josei' | 'kids';
export type StatusId = 'ongoing' | 'finished' | 'hiatus' | 'cancelled' | 'upcoming';
export type Rating = 'safe' | 'suggestive' | 'erotica' | 'explicit';
export type Sort = 'match' | 'follows' | 'score' | 'latest' | 'added' | 'title' | 'year' | 'views7' | 'views30' | 'views90' | 'viewsAll';
export type Range = [number | null, number | null];
export interface MangaQuery {
  text: string;
  /** By the ids of tags.ts; the audience tags are in `audience` instead. */
  tags: Record<string, Tri>; yesMode: 'all' | 'any'; noMode: 'any' | 'all';
  types: Partial<Record<TypeId, Tri>>;
  audience: Partial<Record<Audience, Tri>>;
  status: StatusId[];
  ratings: Rating[]; // empty = whatever policy.ts allows
  chapters?: Range; years?: Range;
  /** At least this, out of 100. */
  score?: number;
  readIn: Lang[]; origin: Partial<Record<Lang, Tri>>; authors: string[]; artists: string[];
  sources: 'all' | 'pinned' | string[]; inLibrary?: Tri;
  sort: Sort; ascending?: boolean;
}
export const TYPES: readonly TypeId[] = ['manga', 'manhwa', 'manhua', 'webtoon', 'other'];
export const AUDIENCES: readonly Audience[] = ['shounen', 'shoujo', 'seinen', 'josei', 'kids'];
export const STATUSES: readonly StatusId[] = ['ongoing', 'finished', 'hiatus', 'cancelled', 'upcoming'];
export const RATINGS: readonly Rating[] = ['safe', 'suggestive', 'erotica', 'explicit'];
export const SORTS: readonly Sort[] = ['match', 'follows', 'score', 'latest', 'added', 'title', 'year', 'views7', 'views30', 'views90', 'viewsAll'];
const isIn = <T extends string>(l: readonly T[], s: string): s is T => (l as readonly string[]).includes(s);

export function emptyQuery(): MangaQuery {
  return { text: '', tags: {}, yesMode: 'all', noMode: 'any', types: {}, audience: {}, status: [], ratings: [], readIn: [], origin: {}, authors: [], artists: [], sources: 'all', sort: 'match' };
}
/** How many things are chosen besides the words: the number on the filter button. */
export function chosenCount(q: MangaQuery): number {
  const some = (r?: Range) => (r && (r[0] !== null || r[1] !== null) ? 1 : 0);
  return Object.keys(q.tags).length + Object.keys(q.types).length + Object.keys(q.audience).length + Object.keys(q.origin).length + q.status.length + q.ratings.length + q.readIn.length + q.authors.length + q.artists.length
    + some(q.chapters) + some(q.years) + (q.score ? 1 : 0) + (q.sources === 'all' ? 0 : 1) + (q.inLibrary ? 1 : 0);
}
export const isEmpty = (q: MangaQuery): boolean => !q.text.trim() && !chosenCount(q) && q.sort === 'match';

/* ---------- one thing in, out or off ---------- */
/** What a tag, a type, a state or a rating ('isekai', 'type:manhwa', 'status:finished') stands at in this query. */
export function triOf(q: MangaQuery, id: WordId): Tri | undefined {
  const [kind, v] = id.includes(':') ? id.split(':') : ['tag', id];
  if (kind === 'type') return q.types[v as TypeId];
  if (kind === 'status') return q.status.includes(v as StatusId) ? 1 : undefined;
  if (kind === 'rating') return q.ratings.includes(v as Rating) ? 1 : undefined;
  return isIn(AUDIENCES, v) ? q.audience[v] : q.tags[v];
}
function put<K extends string>(r: Partial<Record<K, Tri>>, k: K, v: Tri | undefined): Partial<Record<K, Tri>> { const o = { ...r }; if (v) o[k] = v; else delete o[k]; return o; }
const allBut = <T extends string>(all: readonly T[], have: T[], no: T): T[] => (have.length ? have : [...all]).filter((x) => x !== no);
/** The query with that thing wanted (1), left out (-1) or off. A state or a rating is left out by asking for all others.
 *  What may only be left out is never wanted: such a call gives the query back as it was. */
export function setTri(q: MangaQuery, id: WordId, v: Tri | undefined): MangaQuery {
  const [kind, x] = id.includes(':') ? id.split(':') : ['tag', id];
  if (kind === 'type') return isIn(TYPES, x) ? { ...q, types: put(q.types, x, v) } : q;
  if (kind === 'status' && isIn(STATUSES, x)) return { ...q, status: v === -1 ? allBut(STATUSES, q.status, x) : STATUSES.filter((s) => (s === x ? v === 1 : q.status.includes(s))) };
  if (kind === 'rating' && isIn(RATINGS, x)) return clean({ ...q, ratings: v === -1 ? allBut(RATINGS, q.ratings, x) : RATINGS.filter((s) => (s === x ? v === 1 : q.ratings.includes(s))) });
  if (isIn(AUDIENCES, x)) return clean({ ...q, audience: put(q.audience, x, v) });
  const tag = tagById(x); if (!tag || (v === 1 && tag.young === 'never')) return q;
  return clean({ ...q, tags: put(q.tags, x, v) as Record<string, Tri> });
}
/** What a tap does: wanted → left out → off; for what can only be left out: left out → off. */
export function nextTri(q: MangaQuery, id: WordId): MangaQuery {
  const now = triOf(q, id); const outOnly = tagById(id)?.young === 'never';
  return setTri(q, id, now === undefined ? (outOnly ? -1 : 1) : now === 1 && !/^(status|rating):/.test(id) ? -1 : undefined);
}

/** Whether the query asks for something the 18+ switch hides (never listed or run while it is off). */
export function needsAdult(q: MangaQuery): boolean {
  return q.ratings.some((r) => r === 'erotica' || r === 'explicit') || Object.keys(q.tags).some((id) => tagById(id)?.adult);
}
/** Whether it asks FOR works for adults (leaving 18+ tags out does not). */
const wantsAdult = (q: MangaQuery): boolean => q.ratings.some((r) => r === 'erotica' || r === 'explicit') || Object.entries(q.tags).some(([id, v]) => { const x = tagById(id); return v === 1 && (x?.adult || x?.rating === 'erotica' || x?.rating === 'explicit'); });
/** The rule of the file's head, on a query from anywhere: a link, a saved search, the panel. */
export function clean(q: MangaQuery): MangaQuery {
  const adult = wantsAdult(q); const out = { ...q, tags: { ...q.tags }, audience: { ...q.audience } };
  for (const [id, v] of Object.entries(out.tags)) { const x = tagById(id); if (!x || (v === 1 && (x.young === 'never' || (adult && x.young === 'cast')))) delete out.tags[id]; }
  if (adult && out.audience.kids === 1) delete out.audience.kids;
  if (saysChild(out.text, adult)) {
    // (Word by word first, so the rest of what was typed stays; what only two words say together takes all of it.)
    const left = out.text.split(/\s+/).filter((w) => !saysChild(w, adult)).join(' ');
    out.text = saysChild(left, adult) ? '' : left;
  }
  return out;
}

/* ---------- typed ---------- */
type Op = 'tag' | 'type' | 'audience' | 'author' | 'artist' | 'year' | 'lang' | 'origin' | 'chapters' | 'status' | 'rating' | 'score' | 'sort' | 'source' | 'library';
const OPS = `tag tags genre genres وسم وسوم تصنيف تصنيفات タグ ジャンル 태그 장르 标签 标籤 題材 题材
type types نوع 種類 種別 종류 유형 类型 類型
audience for demographic جمهور فئة 対象 読者 독자 대상 受众 读者
author by writer مؤلف المؤلف كاتب الكاتب 作者 原作 著者 작가 글작가
artist art رسام الرسام 作画 絵師 그림 그림작가 画师 畫師 作画者
year years سنة عام 年 発売年 연도 년도 年份
lang language in لغة اللغة 言語 언어 语言 語言
origin from original أصل المنشأ 原語 원어 原语言 原語言
chapters chapter ch فصول الفصول فصل 話数 話 화수 회차 章节 章節 话数
status state حالة الحالة 状態 상태 状态 狀態
rating age عمر العمر 年齢 年齢制限 등급 연령 分级 分級
score درجة تقييم التقييم 評価 스코어 점수 평점 评分 評分
sort order ترتيب 並び 並べ替え 정렬 排序
source src site ext مصدر المصدر ソース 출처 소스 来源 來源
library lib مكتبة المكتبة ライブラリ 라이브러리 서재 书架 書架`.split('\n');
const OP = new Map<string, Op>(OPS.flatMap((l) => { const w = l.split(' '); return w.map((x) => [fold(x), w[0] as Op] as const); }));
const SORT_WORDS: Record<string, Sort> = { best: 'match', relevance: 'match', followed: 'follows', popular: 'follows', rated: 'score', rating: 'score', update: 'latest', updated: 'latest', new: 'added', name: 'title', az: 'title', views: 'viewsAll', viewed: 'viewsAll' };
const YES = /^(yes|y|1|true|in|نعم|はい|예|네|是)$/; const NO = /^(no|n|0|false|out|لا|いいえ|아니요|아니오|否)$/;

let langNames: Map<string, Lang> | null = null;
const LANG_CODES = 'ar az be bg bn ca cs da de el en eo es es-419 et eu fa fi fil fr he hi hr hu id it ja ka kk ko lt mn ms my ne nl no pl pt pt-BR ro ru sk sl sq sr sv ta te th tr uk ur uz vi zh zh-Hans zh-Hant'.split(' ');
/** A language typed as its code or by its name in any of the app's languages; null when it is neither. */
export function langOf(s: string): Lang | null {
  const code = s.trim().replace('_', '-');
  const m = LANG_CODES.find((c) => c.toLowerCase() === code.toLowerCase()); if (m) return m;
  if (!langNames) {
    langNames = new Map();
    for (const ui of ['en', 'ar', 'ja', 'ko', 'zh']) { let d: Intl.DisplayNames; try { d = new Intl.DisplayNames([ui], { type: 'language' }); } catch { continue; } for (const c of LANG_CODES) { const n = d.of(c); if (n && n !== c) for (const k of [fold(n), fold(n).replace(/^ال/, '')]) if (!langNames.has(k)) langNames.set(k, c); } }
  }
  const f = fold(s); return langNames.get(f) ?? langNames.get(f.replace(/^ال/, '')) ?? (/^[a-z]{2,3}(-[a-z0-9]{2,8}){0,2}$/i.test(code) && code.length !== 3 ? code : null);
}
/** 2015-2020 · 2015..2020 · >50 · >=50 · 50+ · <10 · -2010 is not one; a bare number means `bare`. */
function range(s: string, bare: 'same' | 'least'): Range | null {
  const t = fold(s).replace(/[–—~〜～]|\.\.+/g, '-').replace(/\s/g, ''); let m: RegExpExecArray | null;
  if ((m = /^(\d{1,5})-(\d{1,5})$/.exec(t))) { const a = Number(m[1]), b = Number(m[2]); return a <= b ? [a, b] : [b, a]; }
  if ((m = /^(>=|≥|>|<=|≤|<)(\d{1,5})$/.exec(t))) { const n = Number(m[2]); return m[1] === '>' ? [n + 1, null] : m[1] === '<' ? [null, Math.max(0, n - 1)] : m[1] === '>=' || m[1] === '≥' ? [n, null] : [null, n]; }
  if ((m = /^(\d{1,5})(\+|-)?$/.exec(t))) { const n = Number(m[1]); return m[2] || bare === 'least' ? [n, null] : [n, n]; }
  return null;
}
/** The pieces of a typed line: words, "several words", -word, name:value, name:"several words", name:a,b. */
const PIECE = /([-−–]?)(?:([\p{L}\p{M}]+)[:：]\s?)?(?:"([^"]*)"?|“([^”]*)”?|«([^»]*)»?|「([^」]*)」?|(\S+))/gu;
export interface Typed { query: MangaQuery; /** What looked like a filter and was not understood, as typed: it is not searched for either. */ unknown: string[] }
/** A typed line as a query, with what could not be read. Plain words stay the text; -word leaves out the tag, type or
 *  audience of that name in any language, and stays text when there is none. (Other sources' words are known once
 *  tagFind.ts loadAliases has run.) */
export function parseTyped(line: string): Typed {
  let q = emptyQuery(); const text: string[] = []; const unknown: string[] = [];
  for (const m of line.normalize('NFC').matchAll(PIECE)) {
    const minus = !!m[1]; const quoted = m[3] ?? m[4] ?? m[5] ?? m[6]; const value = (quoted ?? m[7] ?? '').trim(); if (!value) continue;
    const op = m[2] ? OP.get(fold(m[2])) : undefined;
    if (!op) {
      const w = minus && !m[2] ? wordsOf(value) : null;
      if (w?.length === 1) q = setTri(q, w[0], -1); else text.push(quoted !== undefined && !m[2] && !minus ? value : m[0].trim());
      continue;
    }
    // (tag:a,b is tag:a tag:b; numbers are read whole.)
    const each = quoted === undefined && !/^(year|chapters|score)$/.test(op) ? value.split(/[,،、，]/).filter(Boolean) : [value];
    for (const one of each) { const next = apply(q, op, one, minus); if (next) q = next; else unknown.push(each.length > 1 ? `${minus ? '-' : ''}${m[2]}:${one}` : m[0].trim()); }
  }
  return { query: clean({ ...q, text: text.join(' ') }), unknown };
}
function apply(q: MangaQuery, op: Op, s: string, minus: boolean): MangaQuery | null {
  const v: Tri = minus ? -1 : 1; const f = fold(s);
  const also = (l: string[]) => [...new Set([...l, s])];
  switch (op) {
    case 'tag': case 'type': case 'audience': case 'status': case 'rating': {
      const fits = (id: string) => (op === 'tag' ? true : op === 'audience' ? isIn(AUDIENCES, id) : id.startsWith(`${op}:`) || (op === 'type' && /^(novel|doujinshi|oneshot)$/.test(id)));
      const ids = op !== 'tag' && op !== 'audience' && NAMES_OF[op].includes(f) ? [`${op}:${f}`] : (wordsOf(s) ?? []).filter(fits);
      if (!ids.length || (minus && ids.length > 1)) return null;
      const n = ids.reduce((a, id) => setTri(a, id, v), q);
      return minus || ids.some((id) => triOf(n, id) === 1) ? n : null;
    }
    case 'author': return minus ? null : { ...q, authors: also(q.authors) };
    case 'artist': return minus ? null : { ...q, artists: also(q.artists) };
    case 'year': { const r = minus ? null : range(s, 'same'); return r && { ...q, years: r }; }
    case 'chapters': { const r = minus ? null : range(s, 'least'); return r && { ...q, chapters: r }; }
    case 'score': { const r = minus ? null : range(s, 'least'); if (r?.[0] == null) return null; const n = r[0] <= 10 ? r[0] * 10 : r[0]; return n > 0 && n <= 100 ? { ...q, score: n } : null; }
    case 'lang': { const l = langOf(s); return minus || !l ? null : { ...q, readIn: [...new Set([...q.readIn, l])] }; }
    case 'origin': { const l = langOf(s); return l === null ? null : { ...q, origin: { ...q.origin, [l]: v } }; }
    case 'source': return minus ? null : f === 'all' || f === 'pinned' ? { ...q, sources: f } : { ...q, sources: also(Array.isArray(q.sources) ? q.sources : []) };
    case 'library': { const yes = YES.test(f); return yes || NO.test(f) ? { ...q, inLibrary: yes !== minus ? 1 : -1 } : null; }
    case 'sort': { const k = f.replace(/[ _-]/g, ''); const x = SORTS.find((y) => y.toLowerCase() === k) ?? SORT_WORDS[k]; return x ? { ...q, sort: x, ...(minus ? { ascending: true } : {}) } : null; }
  }
}
const NAMES_OF: Record<'type' | 'status' | 'rating', readonly string[]> = { type: TYPES, status: STATUSES, rating: RATINGS };
export function readTyped(text: string): MangaQuery { return parseTyped(text).query; }

/* ---------- a link ---------- */
// The part after «#/manga/search?»: q=frieren&tags=isekai,-harem&type=-manhwa. Short names, only what is chosen, always in
// the same order: two queries that ask the same give the same link (the saved and the last searches compare by it).
const enc = (s: string) => encodeURIComponent(s).replace(/%20/g, '+').replace(/%3A/g, ':');
const dec = (s: string): string => { try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch { return ''; } };
const triList = (r: Partial<Record<string, Tri>>): string[] => Object.keys(r).sort().map((k) => (r[k] === -1 ? `-${k}` : k));
const rangeText = (r?: Range): string => (r && (r[0] !== null || r[1] !== null) ? `${r[0] ?? ''}-${r[1] ?? ''}` : '');
export function toLink(q: MangaQuery): string {
  const out: string[] = []; const add = (k: string, v: string | string[]) => { const s = Array.isArray(v) ? v.map(enc).join(',') : enc(v); if (s) out.push(`${k}=${s}`); };
  add('q', q.text.trim().replace(/\s+/g, ' '));
  add('tags', triList(q.tags)); if (q.yesMode === 'any') out.push('yes=any'); if (q.noMode === 'all') out.push('no=all');
  add('type', triList(q.types)); add('for', triList(q.audience));
  add('status', STATUSES.filter((s) => q.status.includes(s))); add('rating', RATINGS.filter((s) => q.ratings.includes(s)));
  add('ch', rangeText(q.chapters)); add('year', rangeText(q.years)); if (q.score) add('score', String(q.score));
  add('in', [...q.readIn].sort()); add('from', triList(q.origin)); add('by', q.authors); add('art', q.artists);
  if (q.sources !== 'all') add('on', q.sources === 'pinned' ? 'pinned' : [...q.sources].sort());
  if (q.inLibrary) out.push(`lib=${q.inLibrary}`); if (q.sort !== 'match') add('sort', q.sort); if (q.ascending) out.push('asc=1');
  return out.join('&');
}
/** Reads any link, whole or only its query; what is not known (a newer version's tag) is passed over. */
export function fromLink(s: string): MangaQuery {
  const q = emptyQuery(); const at = s.indexOf('?'); const body = at >= 0 ? s.slice(at + 1) : s;
  const list = (v: string) => v.split(',').map((x) => dec(x).trim()).filter(Boolean).slice(0, 200);
  const tri = (v: string) => list(v).map((x) => (x.startsWith('-') ? [x.slice(1), -1] : [x, 1]) as [string, Tri]);
  const rng = (v: string): Range | undefined => { const m = /^(\d{0,5})-(\d{0,5})$/.exec(dec(v)); return m && (m[1] || m[2]) ? [m[1] ? Number(m[1]) : null, m[2] ? Number(m[2]) : null] : undefined; };
  for (const part of body.split('&')) {
    const i = part.indexOf('='); if (i < 1) continue; const k = part.slice(0, i); const v = part.slice(i + 1); if (!v) continue;
    switch (k) {
      case 'q': q.text = dec(v).trim().slice(0, 500); break;
      case 'tags': for (const [id, t] of tri(v)) if (tagById(id) && !isIn(AUDIENCES, id)) q.tags[id] = t; break;
      case 'yes': if (v === 'any') q.yesMode = 'any'; break;
      case 'no': if (v === 'all') q.noMode = 'all'; break;
      case 'type': for (const [id, t] of tri(v)) if (isIn(TYPES, id)) q.types[id] = t; break;
      case 'for': for (const [id, t] of tri(v)) if (isIn(AUDIENCES, id)) q.audience[id] = t; break;
      case 'status': { const l = list(v); q.status = STATUSES.filter((x) => l.includes(x)); break; }
      case 'rating': { const l = list(v); q.ratings = RATINGS.filter((x) => l.includes(x)); break; }
      case 'ch': { const r = rng(v); if (r) q.chapters = r; break; }
      case 'year': { const r = rng(v); if (r) q.years = r; break; }
      case 'score': { const n = Number(v); if (n > 0 && n <= 100) q.score = Math.round(n); break; }
      case 'in': q.readIn = [...new Set(list(v).filter(okLang))]; break;
      case 'from': for (const [l, t] of tri(v)) if (okLang(l)) q.origin[l] = t; break;
      case 'by': q.authors = [...new Set(list(v))]; break;
      case 'art': q.artists = [...new Set(list(v))]; break;
      case 'on': { const l = list(v); if (l.length) q.sources = l.length === 1 && l[0] === 'pinned' ? 'pinned' : [...new Set(l)]; break; }
      case 'lib': if (v === '1') q.inLibrary = 1; else if (v === '-1') q.inLibrary = -1; break;
      case 'sort': if (isIn(SORTS, v)) q.sort = v; break;
      case 'asc': if (v === '1') q.ascending = true; break;
    }
  }
  return clean(q);
}
const okLang = (s: string): boolean => /^[a-z]{2,3}(-[a-z0-9]{2,8}){0,2}$/i.test(s);

/* ---------- kept: saved searches, the last ten, the tags used ---------- */
// (Per profile, as profiles.ts PROFILE_KEYS says; as links, so an old one is read by the same careful reader.)
const KEYS = { saved: 'kt.manga.search.saved', recent: 'kt.manga.search.recent', used: 'kt.manga.search.tags', out: 'kt.manga.leftOut' } as const;
const load = (k: keyof typeof KEYS): unknown => { try { return JSON.parse(localStorage.getItem(keyFor(KEYS[k], activeId())) ?? 'null') as unknown; } catch { return null; } };
const store = (k: keyof typeof KEYS, v: unknown): void => { try { localStorage.setItem(keyFor(KEYS[k], activeId()), JSON.stringify(v)); } catch { /* full */ } };
const rec = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string, unknown> : {});
const strings = (x: unknown): string[] => (Array.isArray(x) ? [...new Set(x.filter((s): s is string => typeof s === 'string' && !!s))] : []);

const RECENT = 10;
/** The last ten searches, the newest first. Those that ask for something for adults are kept but only given while the
 *  switch is on. */
export function recentSearches(adult: boolean): MangaQuery[] { return strings(load('recent')).map(fromLink).filter((q) => !isEmpty(q) && (adult || !needsAdult(q))); }
/** Remember a search that was run (and which tags it used). */
export function rememberSearch(q0: MangaQuery): void {
  const q = clean(q0); if (isEmpty(q)) return; const link = toLink(q);
  store('recent', [link, ...strings(load('recent')).filter((x) => x !== link)].slice(0, RECENT));
  useTags([...Object.keys(q.tags), ...Object.keys(q.audience)]);
}
export function forgetSearch(q?: MangaQuery): void { store('recent', q ? strings(load('recent')).filter((x) => x !== toLink(q)) : []); }

export interface SavedSearch { id: string; name: string; query: MangaQuery; /** Shown as a row in Discover too. */ row: boolean }
interface Kept { id: string; name: string; q: string; row?: true }
const kept = (): Kept[] => (Array.isArray(load('saved')) ? load('saved') as unknown[] : []).map(rec).filter((x) => typeof x.id === 'string' && typeof x.name === 'string' && typeof x.q === 'string').map((x) => ({ id: x.id as string, name: x.name as string, q: x.q as string, ...(x.row === true ? { row: true as const } : {}) }));
export function savedSearches(adult: boolean): SavedSearch[] { return kept().map((x) => ({ id: x.id, name: x.name, query: fromLink(x.q), row: !!x.row })).filter((x) => adult || !needsAdult(x.query)); }
/** Save a search under a name; the same name is written over (but never one for adults by one that is not: that one may be
 *  hidden just now). Its id. */
export function saveSearch(name: string, query: MangaQuery, row = false): string {
  const list = kept(); const n = name.trim().slice(0, 80); const had = list.find((x) => fold(x.name) === fold(n) && (needsAdult(query) || !needsAdult(fromLink(x.q))));
  const id = had?.id ?? `s${Math.max(0, ...list.map((x) => Number(x.id.slice(1)) || 0)) + 1}`;
  const entry: Kept = { id, name: n, q: toLink(clean(query)), ...(row ? { row: true } : {}) };
  store('saved', had ? list.map((x) => (x.id === id ? entry : x)) : [...list, entry]); return id;
}
export function changeSaved(id: string, to: { name?: string; row?: boolean }): void {
  store('saved', kept().map((x) => { if (x.id !== id) return x; const { row, ...rest } = x; return { ...rest, ...(to.name?.trim() ? { name: to.name.trim().slice(0, 80) } : {}), ...((to.row ?? row) ? { row: true as const } : {}) }; }));
}
export function removeSaved(id: string): void { store('saved', kept().filter((x) => x.id !== id)); }
/** Put a saved search before another (null: last). */
export function moveSaved(id: string, before: string | null): void {
  const list = kept(); const it = list.find((x) => x.id === id); if (!it || id === before) return; const rest = list.filter((x) => x.id !== id);
  const at = before ? rest.findIndex((x) => x.id === before) : -1; rest.splice(at < 0 ? rest.length : at, 0, it); store('saved', rest);
}

/** id → how often, and the turn it was last used in. */
const used = (): Record<string, [number, number]> => Object.fromEntries(Object.entries(rec(load('used'))).filter(([id, v]) => tagById(id) && Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number'))) as Record<string, [number, number]>;
function useTags(ids: string[]): void {
  if (!ids.length) return; const u = used(); const turn = Math.max(0, ...Object.values(u).map((x) => x[1])) + 1;
  for (const id of ids) u[id] = [(u[id]?.[0] ?? 0) + 1, turn];
  store('used', Object.fromEntries(Object.entries(u).sort((a, b) => b[1][1] - a[1][1]).slice(0, 60)));
}
/** The tags to show first: the four used last, then the ones used most. */
export function usualTags(adult: boolean, limit = 12): string[] {
  const all = Object.entries(used()).filter(([id]) => adult || !tagById(id)?.adult);
  const last = [...all].sort((a, b) => b[1][1] - a[1][1] || b[1][0] - a[1][0]).slice(0, 4).map((x) => x[0]);
  return [...last, ...all.filter(([id]) => !last.includes(id)).sort((a, b) => b[1][0] - a[1][0] || b[1][1] - a[1][1]).map((x) => x[0])].slice(0, limit);
}

/* ---------- always left out ---------- */
export type LeftOutType = 'manhwa' | 'manhua' | 'webtoon' | 'novel' | 'doujinshi';
export const LEFT_OUT_TYPES: readonly LeftOutType[] = ['manhwa', 'manhua', 'webtoon', 'novel', 'doujinshi'];
export interface LeftOut {
  types: LeftOutType[];
  /** Ids of tags.ts, the audiences among them. */
  tags: string[];
  /** Translators' groups, by name. */
  groups: string[];
  /** Original languages. */
  langs: Lang[];
  /** Source ids. */
  sources: string[];
}
export function leftOut(): LeftOut {
  const x = rec(load('out')); const types = strings(x.types);
  return { types: LEFT_OUT_TYPES.filter((t) => types.includes(t)), tags: strings(x.tags).filter((id) => tagById(id)), groups: strings(x.groups), langs: strings(x.langs).filter(okLang), sources: strings(x.sources) };
}
const watchers = new Set<() => void>();
export function onLeftOutChange(fn: () => void): () => void { watchers.add(fn); return () => { watchers.delete(fn); }; }
export function setLeftOut(to: Partial<LeftOut>): void { store('out', { ...leftOut(), ...to }); for (const fn of [...watchers]) fn(); }

/** What holds for one search or a page of Discover, after the query lifted what it asks for itself. */
export interface Held {
  /** The query with the lasting choices in it. */
  query: MangaQuery;
  /** For the results of whoever cannot be told: a work with any of these goes. */
  tags: string[]; types: TypeId[]; langs: Lang[]; groups: string[]; sources: string[];
}
const HOME: Partial<Record<TypeId, Lang>> = { manga: 'ja', manhwa: 'ko', manhua: 'zh' };
/** Put «Always leave out» on a query. Asking for the very thing lifts it for this one search: `type:manhwa` brings manhwa
 *  back, a source that was chosen is asked. Never use it for works the reader added: their updates and their page. */
export function withLeftOut(q: MangaQuery, out: LeftOut = leftOut()): Held {
  // (Asking for manhwa is asking for Korean works, and the other way round.)
  const asked = (t: TypeId | undefined, l: Lang | undefined) => (!!t && q.types[t] === 1) || (!!l && Object.entries(q.origin).some(([o, v]) => v === 1 && o.split('-')[0] === l));
  const types = out.types.filter((t): t is LeftOutType & TypeId => isIn(TYPES, t) && !asked(t, HOME[t]));
  const tags = [...new Set([...out.tags, ...out.types.filter((t) => !isIn(TYPES, t))])].filter((id) => triOf(q, id) !== 1);
  const langs = out.langs.filter((l) => q.origin[l] !== 1 && !asked(TYPES.find((t) => HOME[t] === l.split('-')[0]), undefined));
  const chosen = Array.isArray(q.sources) ? q.sources : [];
  let query: MangaQuery = { ...q, types: { ...q.types, ...Object.fromEntries(types.map((t) => [t, -1])) }, origin: { ...q.origin, ...Object.fromEntries(langs.map((l) => [l, -1])) } };
  // («Leave out only what has all of these» would turn a lasting tag into one more condition: then it is for the results.)
  if (q.noMode === 'any' || !Object.entries(q.tags).some(([, v]) => v === -1)) for (const id of tags) query = setTri(query, id, -1);
  if (q.noMode === 'all' && query.tags !== q.tags) query = { ...query, noMode: 'any' };
  return { query, tags, types, langs, groups: out.groups, sources: out.sources.filter((s) => !chosen.includes(s)) };
}
/** The tags the reader may choose among, in the catalogue's order. */
export const listedTags = (adult: boolean): readonly (typeof TAGS)[number][] => TAGS.filter((x) => adult || !x.adult);
