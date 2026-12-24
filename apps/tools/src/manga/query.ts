// What is asked of the manga sources: the query, its typed form (tag:"time travel", year:2015-2020), its link form,
// the saved and the last searches, and what the reader always leaves out. No screens and no network here.
// One rule is kept wherever a query is made, read or stored: tags and words for characters who are children can only be
// left out (tags.ts young), and what is asked of works for adults never asks for them in any wording (policy.ts keeps the
// same rule on results).
import type { Lang, Rating } from './types';
import { OLD_OTHER, TYPES, typeOfLang, type TypeId } from './kinds';
import { TAGS, mayName, plain, saysChild, tagById } from './tags';
import { wordsOf, type WordId } from './tagFind';
import { adultGenres, adultWord, forAdults } from './rated';
import { fold } from '../util/arNorm';
import { sameAuthors } from './titles';
import { activeId, keyFor } from '../library/profiles';

export type Tri = 1 | -1; // wanted | left out
export { TYPES, type TypeId };
/** `none`: nobody has said for whom it is. */
export type Audience = 'shounen' | 'shoujo' | 'seinen' | 'josei' | 'kids' | 'none';
export type StatusId = 'ongoing' | 'finished' | 'hiatus' | 'cancelled' | 'upcoming';
export type { Rating };
export type Sort = 'match' | 'follows' | 'score' | 'latest' | 'added' | 'title' | 'year' | 'views7' | 'views30' | 'views90' | 'viewsAll';
export type Range = [number | null, number | null];
export type PersonRole = 'any' | 'author' | 'artist';
/** Somebody whose works are wanted or left out. `key`: which of the people of that name (people.ts Person.key), when known. */
export interface PersonAsked { name: string; key?: string; role: PersonRole; want: Tri }
export type QueryPerson = PersonAsked;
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
  score?: number; added?: Added;
  readIn: Lang[]; origin: Partial<Record<Lang, Tri>>;
  people: PersonAsked[];
  /** Magazines and publishers, and translators' groups, by name. */
  magazines: Record<string, Tri>; groups: Record<string, Tri>;
  sources: 'all' | 'pinned' | string[]; inLibrary?: Tri;
  sort: Sort; ascending?: boolean;
}
export const AUDIENCES: readonly Audience[] = ['shounen', 'shoujo', 'seinen', 'josei', 'kids', 'none'];
/** An audience as triOf, setTri and tagName take it. */
export const audienceId = (a: Audience): WordId => (a === 'none' ? 'audience:none' : a);
/** Put into the catalogue within so many days. */
export const ADDED = [1, 7, 30, 365] as const; export type Added = (typeof ADDED)[number];
export const STATUSES: readonly StatusId[] = ['ongoing', 'finished', 'hiatus', 'cancelled', 'upcoming'];
export const RATINGS: readonly Rating[] = ['safe', 'suggestive', 'erotica', 'explicit'];
export const ROLES: readonly PersonRole[] = ['any', 'author', 'artist'];
export const SORTS: readonly Sort[] = ['match', 'follows', 'score', 'latest', 'added', 'title', 'year', 'views7', 'views30', 'views90', 'viewsAll'];
const isIn = <T extends string>(l: readonly T[], s: string): s is T => (l as readonly string[]).includes(s);

export function emptyQuery(): MangaQuery {
  return { text: '', tags: {}, yesMode: 'all', noMode: 'any', types: {}, audience: {}, status: [], ratings: [], readIn: [], origin: {}, people: [], magazines: {}, groups: {}, sources: 'all', sort: 'match' };
}
/** How many things are chosen besides the words: the number on the filter button. */
export function chosenCount(q: MangaQuery): number {
  const some = (r?: Range) => (r && (r[0] !== null || r[1] !== null) ? 1 : 0);
  return Object.keys(q.tags).length + Object.keys(q.types).length + Object.keys(q.audience).length + Object.keys(q.origin).length + q.status.length + q.ratings.length + q.readIn.length + q.people.length + Object.keys(q.magazines).length + Object.keys(q.groups).length
    + some(q.chapters) + some(q.years) + (q.score ? 1 : 0) + (q.added ? 1 : 0) + (q.sources === 'all' ? 0 : 1) + (q.inLibrary ? 1 : 0);
}
export const isEmpty = (q: MangaQuery): boolean => !q.text.trim() && !chosenCount(q) && q.sort === 'match';

/* ---------- one thing in, out or off ---------- */
/** A webtoon is a long strip, whichever word it is asked by: one thing, kept in one place. */
const STRIP = 'long-strip';
/** The id a tag goes by now: a learned one (tagLearn.ts) may have been united with another since it was written down. */
const oneId = (id: string): string => (id.startsWith('~') ? tagById(id)?.id ?? id : id);
/** What a tag, a type, a state or a rating ('isekai', 'type:manhwa', 'status:finished') stands at in this query. */
export function triOf(q: MangaQuery, id: WordId): Tri | undefined {
  const [kind, v] = id.includes(':') ? id.split(':') : ['tag', oneId(id)];
  if (v === STRIP || id === 'type:webtoon') return q.tags[STRIP] ?? q.types.webtoon;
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
  const [kind, x] = id.includes(':') ? id.split(':') : ['tag', oneId(id)];
  if (x === STRIP || id === 'type:webtoon') return clean({ ...q, tags: put(q.tags, STRIP, v) as Record<string, Tri>, types: put(q.types, 'webtoon', undefined) });
  if (kind === 'type') return isIn(TYPES, x) ? clean({ ...q, types: put(q.types, x, v) }) : q;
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

/** A name as it is compared: letter case, accents and spaces aside, its signs kept («Shonen Jump+» is not «Shonen Jump»). */
export const nameKey = (s: string): string => fold(s).replace(/\s+/g, ' ').trim();
/** Whether two people asked for are the same choice: one role, and one key or, when either has none, one name. */
const samePick = (a: Pick<PersonAsked, 'name' | 'key' | 'role'>, b: Pick<PersonAsked, 'name' | 'key' | 'role'>): boolean => a.role === b.role && (a.key && b.key ? a.key === b.key : nameKey(a.name) === nameKey(b.name));
/** What a person stands at in one role. */
export const personTri = (q: MangaQuery, p: Pick<PersonAsked, 'name' | 'key' | 'role'>): Tri | undefined => q.people.find((x) => samePick(x, p))?.want;
/** The query with that person wanted, left out or off, each once, where they stood. */
export function setPerson(q: MangaQuery, p: Pick<PersonAsked, 'name' | 'key' | 'role'>, v: Tri | undefined): MangaQuery {
  const name = p.name.trim().replace(/\s+/g, ' '); if (!name) return q;
  const at = q.people.findIndex((x) => samePick(x, p)); const people = [...q.people];
  if (!v) { if (at >= 0) people.splice(at, 1); } else people.splice(at < 0 ? people.length : at, at < 0 ? 0 : 1, { name, ...(p.key ? { key: p.key } : {}), role: p.role, want: v });
  return clean({ ...q, people });
}
/** The same for a magazine or publisher, and for a translators' group. */
export function setNamed(q: MangaQuery, kind: 'magazines' | 'groups', name: string, v: Tri | undefined): MangaQuery {
  const n = name.trim().replace(/\s+/g, ' '); if (!n) return q; const had = namedKey(q[kind], n);
  return clean({ ...q, [kind]: put(q[kind], had ?? n, v) as Record<string, Tri> });
}
/** The name as the query already writes it («weekly shonen jump» is «Weekly Shonen Jump»). */
const namedKey = (r: Record<string, Tri>, n: string): string | undefined => Object.keys(r).find((x) => nameKey(x) === nameKey(n));
export const namedTri = (q: MangaQuery, kind: 'magazines' | 'groups', name: string): Tri | undefined => q[kind][namedKey(q[kind], name) ?? ''];

/** Whether the query asks only for what the 18+ switch hides (never listed or run while it is off). Leaving something for
 *  adults out, or ratings for everybody among those chosen, does not: mild() is that query then. */
export function needsAdult(q: MangaQuery): boolean {
  return (q.ratings.length > 0 && q.ratings.every(forAdults)) || Object.entries(q.tags).some(([id, v]) => v === 1 && tagById(id)?.adult);
}
/** The query without what the switch hides and what need not be said while it is off: tags for adults that are left out,
 *  and their ratings. */
export function mild(q: MangaQuery): MangaQuery {
  const out = Object.keys(q.tags).filter((id) => tagById(id)?.adult); if (!out.length && !q.ratings.some(forAdults)) return q;
  const tags = { ...q.tags }; for (const id of out) delete tags[id]; return { ...q, tags, ratings: q.ratings.filter((r) => !forAdults(r)) };
}
/** Whether works for adults may answer it because it says so (leaving 18+ tags out does not). */
const wantsAdult = (q: MangaQuery): boolean => q.ratings.some(forAdults) || Object.entries(q.tags).some(([id, v]) => { const x = tagById(id); return v === 1 && (x?.adult || x?.rating === 'erotica' || x?.rating === 'explicit'); });
/** A person's name says it when it is that word, or two that make it. «Shota» beside a family name is a given name. */
const nameSaysChild = (n: string, adult: boolean): boolean => {
  const w = plain(n).split(' '); if (w.length > 1 && saysChild(w.filter((x) => /^[a-z]+$/.test(x)).join(''))) return true;
  const rest = n.trim().split(/\s+/).filter((x) => w.length < 2 || !/^(shota|شوتا|쇼타|正太)$/i.test(x)).join(' ').replace(/(?<=[㐀-鿿])正太$/, '');
  return saysChild(rest, adult);
};
/** Typed words: two or three of which one is «Shota» are somebody's name («Shota Kikuchi», «菊池正太») unless another of them is
 *  a word for a kind of manga. */
const textSaysChild = (s: string, adult: boolean): boolean => {
  if (adult || !saysChild(s)) return saysChild(s, adult); const w = s.trim().split(/\s+/); const kanji = /^([㐀-鿿]{1,3})正太$/.exec(s.trim())?.[1];
  const other = w.filter((x) => !/^(shota|شوتا|쇼타|正太)$/i.test(x)); const plainName = kanji ? !wordsOf(kanji) : w.length < 4 && other.length === w.length - 1 && other.length > 0 && other.every((x) => /^\p{L}{2,}$/u.test(x) && !wordsOf(x) && !adultWord(x));
  return !plainName || nameSaysChild(s, false);
};
/** The rule of the file's head, on a query from anywhere: a link, a saved search, the panel. */
export function clean(q: MangaQuery): MangaQuery {
  const adult = wantsAdult(q); const out = { ...q, tags: { ...q.tags }, audience: { ...q.audience } };
  for (const [id, v] of Object.entries(out.tags)) {
    const x = tagById(id); if (!x || (v === 1 && (x.young === 'never' || (adult && x.young === 'cast')))) delete out.tags[id];
    else if (x.id !== id) {
      // (A learned tag that has since been united with another one, tagLearn.ts.)
      delete out.tags[id]; if (isIn(AUDIENCES, x.id)) out.audience[x.id] ??= v; else out.tags[x.id] ??= v;
    }
  }
  // (Only «manga or a webtoon» keeps it among the types, where any one will do.)
  const strip = out.types.webtoon; if (strip && (strip === -1 || !TYPES.some((t) => out.types[t] === 1))) { out.tags[STRIP] ??= strip; out.types = put(out.types, 'webtoon', undefined); }
  if (adult && out.audience.kids === 1) delete out.audience.kids;
  // (Names too: a source that knows no people is asked for them as words.)
  out.people = out.people.filter((p) => p.want === -1 || !nameSaysChild(p.name, adult));
  for (const k of ['magazines', 'groups'] as const) { const bad = Object.entries(out[k]).filter(([n, v]) => v === 1 && saysChild(n, adult)); if (bad.length) { out[k] = { ...out[k] }; for (const [n] of bad) delete out[k][n]; } }
  if (textSaysChild(out.text, adult)) {
    // (Word by word first, so the rest of what was typed stays; what only two words say together takes all of it.)
    const left = out.text.split(/\s+/).filter((w) => !saysChild(w, adult)).join(' ');
    out.text = saysChild(left, adult) ? '' : left;
  }
  return out;
}

/* ---------- typed ---------- */
type Op = 'tag' | 'type' | 'audience' | 'by' | 'author' | 'artist' | 'magazine' | 'group' | 'year' | 'lang' | 'origin' | 'chapters' | 'status' | 'rating' | 'score' | 'sort' | 'source' | 'library';
const OPS = `tag tags genre genres وسم وسوم تصنيف تصنيفات タグ ジャンル 태그 장르 标签 标籤 題材 题材
type types نوع 種類 種別 종류 유형 类型 類型
audience for demographic جمهور فئة 対象 読者 독자 대상 受众 读者
by person people creator بقلم صاحب عمل 作者 作家 작가 창작자 创作者 創作者
author writer story مؤلف المؤلف كاتب الكاتب 原作 著者 원작 글작가 스토리 原著 编剧 編劇
artist art رسام الرسام 作画 絵師 그림 그림작가 画师 畫師 作画者
magazine mag publisher serialization مجلة المجلة ناشر الناشر 雑誌 掲載誌 出版社 잡지 연재처 출판사 杂志 雜誌
group scanlator team translator فريق الفريق مترجم المترجم グループ 翻訳グループ 翻訳 그룹 번역그룹 번역 汉化 漢化 汉化组 漢化組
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
/** (Countries typed for their language. Some are codes of languages hardly anybody means: Kanuri, Twi, Breton.) */
const COUNTRY: Record<string, Lang> = { jp: 'ja', kr: 'ko', cn: 'zh', tw: 'zh-Hant', hk: 'zh-Hant', vn: 'vi', ua: 'uk', br: 'pt-BR', mx: 'es-419', cz: 'cs', gr: 'el', dk: 'da', ir: 'fa', gb: 'en', us: 'en' };
let english: Intl.DisplayNames | null = null; const isLang = (code: string): boolean => { try { return !!(english ??= new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' })).of(code); } catch { return false; } };
/** A language typed as its code or by its name in any of the app's languages; null when it is neither. */
export function langOf(s: string): Lang | null {
  const typed = s.trim().replace('_', '-'), code = COUNTRY[typed.toLowerCase()] ?? typed;
  const m = LANG_CODES.find((c) => c.toLowerCase() === code.toLowerCase()); if (m) return m;
  if (!langNames) {
    langNames = new Map();
    for (const ui of ['en', 'ar', 'ja', 'ko', 'zh']) { let d: Intl.DisplayNames; try { d = new Intl.DisplayNames([ui], { type: 'language' }); } catch { continue; } for (const c of LANG_CODES) { const n = d.of(c); if (n && n !== c) for (const k of [fold(n), fold(n).replace(/^ال/, '')]) if (!langNames.has(k)) langNames.set(k, c); } }
  }
  const f = fold(s); return langNames.get(f) ?? langNames.get(f.replace(/^ال/, '')) ?? (/^[a-z]{2}(-[a-z0-9]{2,8}){0,2}$/i.test(code) && isLang(code) ? code : null);
}
/** 2015-2020 · 2015..2020 · >50 · >=50 · 50+ · <10 · -2010 is not one; a bare number means `bare`. */
function range(s: string, bare: 'same' | 'least'): Range | null {
  const t = fold(s).replace(/[–—~〜～]|\.\.+/g, '-').replace(/\s/g, ''); let m: RegExpExecArray | null;
  if ((m = /^(\d{1,5})-(\d{1,5})$/.exec(t))) { const a = Number(m[1]), b = Number(m[2]); return a <= b ? [a, b] : [b, a]; }
  if ((m = /^(>=|≥|>|<=|≤|<)(\d{1,5})$/.exec(t))) { const n = Number(m[2]); return m[1] === '>' ? [n + 1, null] : m[1] === '<' ? [null, Math.max(0, n - 1)] : m[1] === '>=' || m[1] === '≥' ? [n, null] : [null, n]; }
  if ((m = /^(\d{1,5})(\+|-)?$/.exec(t))) { const n = Number(m[1]); return m[2] || bare === 'least' ? [n, null] : [n, n]; }
  return null;
}
/** The pieces of a typed line: words, "several words", name:value, name:"several words", name:a,b. A minus is a letter like
 *  any other («Re-Main», «one-shot», «-Name-»): leaving out is the filter panel's (views/manga/filterPanel.ts). */
const PIECE = /(?:([\p{L}\p{M}]+)[:：](\s?))?(?:"([^"]*)"?|“([^”]*)”?|«([^»]*)»?|「([^」]*)」?|(\S+))/gu;
export interface Typed { query: MangaQuery; /** What looked like a filter and was not understood, as typed: it is not searched for either. */ unknown: string[] }
/** A typed line as a query, with what could not be read. Plain words stay the text. (Other sources' words are known once
 *  tagFind.ts loadAliases has run.) */
export function parseTyped(line: string): Typed {
  let q = emptyQuery(); const text: string[] = []; const unknown: string[] = [];
  const all = [...line.normalize('NFC').matchAll(PIECE)].map((m): Piece => { const quoted = m[3] ?? m[4] ?? m[5] ?? m[6]; const name = m[1] as string | undefined; return { raw: m[0].trim(), name, op: name ? OP.get(fold(name)) : undefined, spaced: !!m[2], quoted: quoted !== undefined, value: (quoted ?? m[7] ?? '').trim() }; }).filter((p) => p.value);
  for (let i = 0; i < all.length; i++) {
    const p = all[i];
    if (!p.op) { text.push(p.quoted && !p.name ? p.value : p.raw); continue; }
    // («Tales of Art: Blue», «Fate/Grand Order: Epic of Remnant»: a colon and a space in the middle of a title. What takes
    // any name is a filter there only when it is not written like a title; the others when their value is known.)
    const title = p.spaced && !p.quoted && /^\p{Script=Latin}+$/u.test(p.name!);
    if (title && ANY.has(p.op) && i > 0 && !all[i - 1].op && /^\p{Lu}/u.test(p.name!)) { text.push(p.raw); continue; }
    if (p.quoted || ONE.has(p.op)) { const n = apply(q, p.op, p.value); if (n) q = n; else (title ? text : unknown).push(p.raw); continue; }
    // (tag:a,b is tag:a tag:b; and a value goes on over the next words as long as they are one: «tag:love triangle»,
    // «by:Eiichiro Oda».)
    const atoms: { s: string; end: boolean; at: number }[] = []; for (let j = i; j < all.length && j < i + 24 && (j === i || (!all[j].op && !all[j].name && !DASH.test(all[j].value) && !all[j].quoted)); j++) { const l = all[j].value.split(/[,،、，]/); l.forEach((x, k) => { if (x || k < l.length - 1) atoms.push({ s: x, end: k < l.length - 1, at: j }); }); }
    let k = 0, last = i;
    while (k < atoms.length) {
      if (!atoms[k].s) { last = atoms[k].at; k++; continue; }
      let run = 1; while (run < 4 && k + run < atoms.length && atoms[k + run - 1].end === false && atoms[k + run].s) run++;
      let n: MangaQuery | null = null, used = 0;
      for (let len = run; len > 0 && !n; len--) {
        const words = atoms.slice(k, k + len).map((x) => x.s); if (len > 1 && ANY.has(p.op) && !words.every((w) => /^\p{Lu}/u.test(w))) continue;
        n = apply(q, p.op, words.join(' ')); used = len;
      }
      if (!n && atoms[k].at !== i) break; // (Words of the text after a comma: «tag:isekai, sword».)
      if (n) q = n; else if (title) text.push(p.raw); else unknown.push(atoms[k].end || k ? `${p.name}:${atoms[k].s}` : p.raw);
      k += n ? used : 1; last = atoms[k - 1].at; if (!atoms[k - 1].end) break; if (!n && title) break;
    }
    i = last;
  }
  return { query: clean({ ...q, text: text.join(' ') }), unknown };
}
interface Piece { raw: string; name?: string; op?: Op; /** A space after the colon. */ spaced: boolean; quoted: boolean; value: string }
const DASH = /^[-−–]./;
/** What takes any name, known or not; and what is read whole, commas and all. */
const ANY = new Set<Op>(['by', 'author', 'artist', 'magazine', 'group', 'source']), ONE = new Set<Op>(['year', 'chapters', 'score']);
function apply(q: MangaQuery, op: Op, s: string): MangaQuery | null {
  // (No tag, language or state begins with a dash: «tag:-harem» is not «tag:harem».)
  if (!ANY.has(op) && DASH.test(s)) return null; const f = fold(s);
  const also = (l: string[]) => [...new Set([...l, s])];
  switch (op) {
    case 'tag': case 'type': case 'audience': case 'status': case 'rating': {
      const fits = (id: string) => (op === 'tag' ? true : op === 'audience' ? isIn(AUDIENCES, id) || id === 'audience:none' : id.startsWith(`${op}:`) || (op === 'type' && /^(novel|doujinshi|oneshot|long-strip)$/.test(id)));
      const ids = op !== 'tag' && op !== 'audience' && NAMES_OF[op].includes(f) ? [`${op}:${f}`] : (wordsOf(s) ?? []).filter(fits); if (!ids.length) return null;
      if (op === 'type' && ids[0] === STRIP) return { ...q, types: put(q.types, 'webtoon', 1) };
      const n = ids.reduce((a, id) => setTri(a, id, 1), q); return ids.some((id) => triOf(n, id) === 1) ? n : null;
    }
    case 'by': case 'author': case 'artist': { const role = op === 'by' ? 'any' : op; const n = setPerson(q, { name: s, role }, 1); return personTri(n, { name: s, role }) === 1 ? n : null; }
    case 'magazine': case 'group': { const k = op === 'group' ? 'groups' : 'magazines'; const n = setNamed(q, k, s, 1); return namedTri(n, k, s) === 1 ? n : null; }
    case 'year': { const r = range(s, 'same'); return r && { ...q, years: r }; }
    case 'chapters': { const r = range(s, 'least'); return r && { ...q, chapters: r }; }
    case 'score': {
      // (Out of ten or of a hundred: 8.5 is 85, «>8» is 81 and more.)
      const m = /^(>=|≥|>)?(\d{1,3}(?:[.,]\d+)?)(?:\+|-\d{0,3}(?:[.,]\d+)?)?$/.exec(f.replace(/\s/g, '')); if (!m) return null;
      const x = Number(m[2].replace(',', '.')), n = Math.round(x <= 10 ? x * 10 : x) + (m[1] === '>' ? 1 : 0); return n > 0 && n <= 100 ? { ...q, score: n } : null;
    }
    case 'lang': { const l = langOf(s); return !l ? null : { ...q, readIn: [...new Set([...q.readIn, l])] }; }
    case 'origin': { const l = langOf(s); return !l ? null : { ...q, origin: { ...q.origin, [l]: 1 } }; }
    case 'source': return f === 'all' || f === 'pinned' ? { ...q, sources: f } : { ...q, sources: also(Array.isArray(q.sources) ? q.sources : []) };
    case 'library': return YES.test(f) || NO.test(f) ? { ...q, inLibrary: YES.test(f) ? 1 : -1 } : null;
    case 'sort': { const k = f.replace(/[ _-]/g, ''); const x = SORTS.find((y) => y.toLowerCase() === k) ?? SORT_WORDS[k]; return x ? { ...q, sort: x } : null; }
  }
}
const NAMES_OF: Record<'type' | 'status' | 'rating', readonly string[]> = { type: TYPES, status: STATUSES, rating: RATINGS };
export function readTyped(text: string): MangaQuery { return parseTyped(text).query; }

/* ---------- a link ---------- */
// The part after «#/manga/search?»: q=frieren&tags=isekai,-harem&type=-manhwa. Short names, only what is chosen, always in
// the same order: two queries that ask the same give the same link (the saved and the last searches compare by it).
const enc = (s: string) => encodeURIComponent(s).replace(/%20/g, '+').replace(/%3A/g, ':');
const dec = (s: string): string => { try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch { return ''; } };
// (Names: «-» left out, «~key» which of that name; a name's own leading «-» and «~» are written as %2D and %7E.)
const encName = (s: string): string => enc(s).replace(/~/g, '%7E').replace(/^-/, '%2D');
const nameList = (r: Record<string, Tri>): string => Object.keys(r).sort().map((k) => (r[k] === -1 ? '-' : '') + encName(k)).join(',');
const peopleList = (l: PersonAsked[], role: PersonRole): string => l.filter((p) => p.role === role).map((p) => `${p.want === -1 ? '-' : ''}${encName(p.name)}${p.key ? `~${encName(p.key)}` : ''}`).sort().join(',');
const readNames = (v: string): { name: string; key?: string; want: Tri }[] => v.split(',').slice(0, 200).map((x) => { const [n, k] = x.replace(/^-/, '').split('~'); return { name: dec(n).trim().slice(0, 200), ...(k ? { key: dec(k) } : {}), want: (x.startsWith('-') ? -1 : 1) as Tri }; }).filter((x) => x.name);
const triList = (r: Partial<Record<string, Tri>>): string[] => Object.keys(r).sort().map((k) => (r[k] === -1 ? `-${k}` : k));
const rangeText = (r?: Range): string => (r && (r[0] !== null || r[1] !== null) ? `${r[0] ?? ''}-${r[1] ?? ''}` : '');
export function toLink(q: MangaQuery): string {
  const out: string[] = []; const add = (k: string, v: string | string[]) => { const s = Array.isArray(v) ? v.map(enc).join(',') : enc(v); if (s) out.push(`${k}=${s}`); };
  add('q', q.text.trim().replace(/\s+/g, ' '));
  add('tags', triList(q.tags)); if (q.yesMode === 'any') out.push('yes=any'); if (q.noMode === 'all') out.push('no=all');
  add('type', triList(q.types)); add('for', triList(q.audience));
  add('status', STATUSES.filter((s) => q.status.includes(s))); add('rating', RATINGS.filter((s) => q.ratings.includes(s)));
  add('ch', rangeText(q.chapters)); add('year', rangeText(q.years)); if (q.score) add('score', String(q.score)); if (q.added) add('added', String(q.added));
  add('in', [...q.readIn].sort()); add('from', triList(q.origin));
  for (const [k, l] of [['by', peopleList(q.people, 'any')], ['author', peopleList(q.people, 'author')], ['art', peopleList(q.people, 'artist')], ['mag', nameList(q.magazines)], ['group', nameList(q.groups)]]) if (l) out.push(`${k}=${l}`);
  if (q.sources !== 'all') add('on', q.sources === 'pinned' ? 'pinned' : [...q.sources].sort());
  if (q.inLibrary) out.push(`lib=${q.inLibrary}`); if (q.sort !== 'match') add('sort', q.sort); if (q.ascending) out.push('asc=1');
  return out.join('&');
}
/** Reads any link, whole or only its query; what is not known (a newer version's tag) is passed over. */
export function fromLink(s: string): MangaQuery {
  const q = emptyQuery(); const at = s.indexOf('?'); const body = at >= 0 ? s.slice(at + 1) : s;
  const list = (v: string, most = 200) => v.split(',').map((x) => dec(x).trim()).filter(Boolean).slice(0, most);
  const tri = (v: string) => list(v).map((x) => (x.startsWith('-') ? [x.slice(1), -1] : [x, 1]) as [string, Tri]);
  const rng = (v: string): Range | undefined => { const m = /^(\d{0,5})-(\d{0,5})$/.exec(dec(v)); return m && (m[1] || m[2]) ? [m[1] ? Number(m[1]) : null, m[2] ? Number(m[2]) : null] : undefined; };
  for (const part of body.split('&')) {
    const i = part.indexOf('='); if (i < 1) continue; const k = part.slice(0, i); const v = part.slice(i + 1); if (!v) continue;
    switch (k) {
      case 'q': q.text = dec(v).trim().slice(0, 500); break;
      case 'tags': for (const [id, t] of tri(v)) if (tagById(id) && !isIn(AUDIENCES, id)) q.tags[id] = t; break;
      case 'yes': if (v === 'any') q.yesMode = 'any'; break;
      case 'no': if (v === 'all') q.noMode = 'all'; break;
      // («other» in an old link: whatever is not from Japan, Korea or China.)
      case 'type': for (const [id, t] of tri(v)) if (id === 'other') for (const x of OLD_OTHER) q.types[x] ??= t; else if (id === 'webtoon' || isIn(TYPES, id)) q.types[id] = t; break;
      case 'for': for (const [id, t] of tri(v)) if (isIn(AUDIENCES, id)) q.audience[id] = t; break;
      case 'status': { const l = list(v); q.status = STATUSES.filter((x) => l.includes(x)); break; }
      case 'rating': { const l = list(v); q.ratings = RATINGS.filter((x) => l.includes(x)); break; }
      case 'ch': { const r = rng(v); if (r) q.chapters = r; break; }
      case 'year': { const r = rng(v); if (r) q.years = r; break; }
      case 'added': { const n = ADDED.find((x) => String(x) === v); if (n) q.added = n; break; }
      case 'score': { const n = Number(v); if (n > 0 && n <= 100) q.score = Math.round(n); break; }
      case 'in': q.readIn = [...new Set(list(v).filter(okLang))]; break;
      case 'from': for (const [l, t] of tri(v)) if (okLang(l)) q.origin[l] = t; break;
      case 'by': case 'author': case 'art': case 'artist': { const role = k === 'by' ? 'any' : k === 'author' ? 'author' : 'artist'; for (const { want, ...p } of readNames(v)) if (!q.people.some((x) => samePick(x, { ...p, role }))) q.people.push({ ...p, role, want }); break; }
      case 'mag': case 'group': { const o = k === 'mag' ? q.magazines : q.groups; for (const x of readNames(v)) if (!namedKey(o, x.name)) o[x.name] = x.want; break; }
      case 'on': { const l = list(v, 5000); if (l.length) q.sources = l.length === 1 && l[0] === 'pinned' ? 'pinned' : [...new Set(l)]; break; }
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
const KEYS = { saved: 'kt.manga.search.saved', recent: 'kt.manga.search.recent', used: 'kt.manga.search.tags', names: 'kt.manga.search.names', out: 'kt.manga.leftOut' } as const;
const load = (k: keyof typeof KEYS): unknown => { try { return JSON.parse(localStorage.getItem(keyFor(KEYS[k], activeId())) ?? 'null') as unknown; } catch { return null; } };
const store = (k: keyof typeof KEYS, v: unknown): void => { try { localStorage.setItem(keyFor(KEYS[k], activeId()), JSON.stringify(v)); } catch { /* full */ } };
const rec = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string, unknown> : {});
const strings = (x: unknown): string[] => (Array.isArray(x) ? [...new Set(x.filter((s): s is string => typeof s === 'string' && !!s))] : []);

const RECENT = 10;
/** (Behind a link kept here: it brought works for adults. fromLink passes over it.) */
const MARK = '&x=1'; const bare = (l: string): string => l.replace(MARK, '');
/** Whether the words themselves ask for works for adults: they are a tag for them, or hold a plain word for it («hentai»;
 *  not every word that some site uses so: «Lemon» is a name, and so may «adult» be in a longer one). */
const adultText = (s: string): boolean => adultGenres([s]) || (wordsOf(s) ?? []).some((id) => tagById(id)?.adult) || s.split(/\s+/).some((w) => adultWord(w) && !/^adults?$/i.test(w));
/** The last ten searches, the newest first. Those that ask for something for adults, or brought it, are kept but only given
 *  while the switch is on. */
export function recentSearches(adult: boolean): MangaQuery[] { return strings(load('recent')).filter((l) => adult || !(l.endsWith(MARK) || lost(l))).map(fromLink).filter((q) => adult || !(needsAdult(q) || adultText(q.text))).map((q) => (adult ? q : mild(q))).filter((q) => !isEmpty(q)); }
/** Whether a link asks for a learned tag that nobody here has a word for now (its extension is gone, or tagLearn.ts has not
 *  been read yet): it may have been one for adults, so it counts as one while they are off. */
const lost = (link: string): boolean => (/(?:^|[?&])tags=([^&]*)/.exec(link)?.[1] ?? '').split(',').some((x) => { const id = dec(x).replace(/^-/, ''); return id.startsWith('~') && !tagById(id); });
/** The same search, though a tag in it goes by another id since it was written down. */
const sameLink = (kept: string, link: string): boolean => { const l = bare(kept); return l === link || (l.includes('~') && !lost(l) && toLink(fromLink(l)) === link); };
/** Remember a search that was run (and which tags and names it used). `adult`: it brought works for adults. */
export function rememberSearch(q0: MangaQuery, adult = false): void {
  const q = clean(q0); if (isEmpty(q)) return; const link = toLink(q);
  store('recent', [adult ? link + MARK : link, ...strings(load('recent')).filter((x) => !sameLink(x, link))].slice(0, RECENT));
  useTags([...Object.keys(q.tags), ...Object.keys(q.audience)]); useNames(q);
}
/** What a search that is kept has brought, where that was not known yet when it was run. (It stays in its place, and one
 *  that was taken away meanwhile is not put back.) */
export function markSearch(q: MangaQuery, adult: boolean): void {
  const link = toLink(clean(q)), had = strings(load('recent')), to = had.map((x) => (sameLink(x, link) ? (adult ? link + MARK : link) : x)); if (to.some((x, i) => x !== had[i])) store('recent', to);
}
export function forgetSearch(q?: MangaQuery): void { store('recent', q ? strings(load('recent')).filter((x) => !sameLink(x, toLink(q))) : []); }

export interface SavedSearch { id: string; name: string; query: MangaQuery; /** Shown as a row in Discover too. */ row: boolean; /** It brought works for adults when it was saved. */ adult?: true }
interface Kept { id: string; name: string; q: string; row?: true; /** Saved from a search that brought works for adults. */ x?: true }
const kept = (): Kept[] => (Array.isArray(load('saved')) ? load('saved') as unknown[] : []).map(rec).filter((x) => typeof x.id === 'string' && typeof x.name === 'string' && typeof x.q === 'string').map((x) => ({ id: x.id as string, name: x.name as string, q: x.q as string, ...(x.row === true ? { row: true as const } : {}), ...(x.x === true ? { x: true as const } : {}) }));
const forSwitch = (x: Pick<Kept, 'name' | 'q' | 'x'>): boolean => { const q = fromLink(x.q); return !!x.x || lost(x.q) || needsAdult(q) || adultText(q.text) || adultText(x.name); };
export function savedSearches(adult: boolean): SavedSearch[] { return kept().filter((x) => adult || !forSwitch(x)).map((x) => ({ id: x.id, name: x.name, query: adult ? fromLink(x.q) : mild(fromLink(x.q)), row: !!x.row, ...(x.x ? { adult: true as const } : {}) })); }
/** Save a search under a name; the same name is written over (but never one for adults by one that is not: that one may be
 *  hidden just now). `adult`: it brought works for adults. Its id. */
export function saveSearch(name: string, query: MangaQuery, row = false, adult = false): string {
  const list = kept(); const n = name.trim().slice(0, 80), link = toLink(clean(query)), x18 = adult ? { x: true as const } : {}; const had = list.find((x) => fold(x.name) === fold(n) && (forSwitch({ name: n, q: link, ...x18 }) || !forSwitch(x)));
  const id = had?.id ?? `s${Math.max(0, ...list.map((x) => Number(x.id.slice(1)) || 0)) + 1}`;
  const entry: Kept = { id, name: n, q: link, ...(row ? { row: true } : {}), ...x18 };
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
function used(): Record<string, [number, number]> {
  const out: Record<string, [number, number]> = {};
  for (const [id0, v] of Object.entries(rec(load('used')))) {
    const id = oneId(id0); if ((!tagById(id) && !id.startsWith('~')) || !Array.isArray(v) || v.length !== 2 || !v.every((n) => typeof n === 'number')) continue;
    const had = out[id]; out[id] = had ? [had[0] + v[0], Math.max(had[1], v[1])] : [v[0], v[1]];
  }
  return out;
}
function useTags(ids: string[]): void {
  if (!ids.length) return; const u = used(); const turn = Math.max(0, ...Object.values(u).map((x) => x[1])) + 1;
  for (const id of ids) u[id] = [(u[id]?.[0] ?? 0) + 1, turn];
  store('used', Object.fromEntries(Object.entries(u).sort((a, b) => b[1][1] - a[1][1]).slice(0, 60)));
}
/** The tags to show first: the four used last, then the ones used most. */
export function usualTags(adult: boolean, limit = 12): string[] {
  const all = Object.entries(used()).filter(([id]) => { const x = tagById(id); return x && (adult || !x.adult); });
  const last = [...all].sort((a, b) => b[1][1] - a[1][1] || b[1][0] - a[1][0]).slice(0, 4).map((x) => x[0]);
  return [...last, ...all.filter(([id]) => !last.includes(id)).sort((a, b) => b[1][0] - a[1][0] || b[1][1] - a[1][1]).map((x) => x[0])].slice(0, limit);
}

/** The people, magazines and groups asked for last, the newest first: offered before anything is typed. Those of a search
 *  for adults only with the switch on. */
export type NameKind = 'people' | 'magazines' | 'groups';
export interface UsedName { name: string; key?: string }
const NAMES_KEPT = 20;
const names = (k: NameKind): (UsedName & { adult?: true })[] => (Array.isArray(rec(load('names'))[k]) ? rec(load('names'))[k] as unknown[] : []).map(rec).filter((x) => typeof x.name === 'string' && !!x.name).map((x) => ({ name: x.name as string, ...(typeof x.key === 'string' ? { key: x.key } : {}), ...(x.adult === true ? { adult: true as const } : {}) }));
export const usedNames = (k: NameKind, adult: boolean): UsedName[] => names(k).filter((x) => adult || !x.adult).map(({ name, key }) => ({ name, ...(key ? { key } : {}) }));
function useNames(q: MangaQuery): void {
  const now: Record<NameKind, UsedName[]> = { people: q.people, magazines: Object.keys(q.magazines).map((name) => ({ name })), groups: Object.keys(q.groups).map((name) => ({ name })) };
  const kinds = (Object.keys(now) as NameKind[]).filter((k) => now[k].length); if (!kinds.length) return;
  const adult = needsAdult(q); const all = rec(load('names'));
  for (const k of kinds) {
    const had = names(k); const same = (a: UsedName, b: UsedName) => (a.key && b.key ? a.key === b.key : nameKey(a.name) === nameKey(b.name));
    const add = now[k].filter((x, i, l) => l.findIndex((y) => same(x, y)) === i).map(({ name, key }) => { const old = had.find((x) => same(x, { name, key })); return { name, ...(key ?? old?.key ? { key: key ?? old?.key } : {}), ...(adult && (!old || old.adult) ? { adult: true } : {}) }; });
    all[k] = [...add, ...had.filter((x) => !add.some((y) => same(x, y)))].slice(0, NAMES_KEPT);
  }
  store('names', all);
}

/* ---------- always left out ---------- */
export type LeftOutType = Exclude<TypeId, 'manga'> | 'novel' | 'doujinshi';
/** The types, and the forms that are kept beside them (tags in a search). */
export const LEFT_OUT_TYPES: readonly LeftOutType[] = ['manhwa', 'manhua', 'webtoon', 'novel', 'doujinshi', ...(OLD_OTHER as LeftOutType[])];
/** Where a tag or a type is written down when it is left out for good, and under which name. Null: it cannot be. */
export function lastingOf(id: WordId): [list: 'types' | 'tags', name: string] | null {
  const v = id === STRIP ? 'webtoon' : id.replace(/^type:/, ''); if ((LEFT_OUT_TYPES as readonly string[]).includes(v)) return ['types', v];
  const tag = id.includes(':') ? undefined : tagById(id); return tag ? ['tags', tag.id] : null;
}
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
  /** Authors and artists, by name. */
  people?: string[];
}
export function leftOut(): LeftOut {
  const x = rec(load('out')); const types = strings(x.types);
  return { types: LEFT_OUT_TYPES.filter((t) => types.includes(t)), tags: [...new Set(strings(x.tags).map(oneId))].filter((id) => tagById(id)), groups: strings(x.groups), langs: strings(x.langs).filter(okLang), sources: strings(x.sources), ...(strings(x.people).length ? { people: strings(x.people) } : {}) };
}
const watchers = new Set<() => void>();
export function onLeftOutChange(fn: () => void): () => void { watchers.add(fn); return () => { watchers.delete(fn); }; }
export function setLeftOut(to: Partial<LeftOut>): void {
  // (A learned tag nobody has a word for just now stays written down: its extension may come back.)
  const away = strings(rec(load('out')).tags).filter((id) => id.startsWith('~') && !tagById(id)); const next = { ...leftOut(), ...to };
  store('out', { ...next, tags: [...new Set([...next.tags, ...away])] }); for (const fn of [...watchers]) fn();
}

/** What holds for one search or a page of Discover, after the query lifted what it asks for itself. */
export interface Held {
  /** The query with the lasting choices in it. */
  query: MangaQuery;
  /** For the results of whoever cannot be told: a work with any of these goes. */
  tags: string[]; types: TypeId[]; langs: Lang[]; groups: string[]; sources: string[]; people?: string[];
}
/** Put «Always leave out» on a query. Asking for the very thing lifts it for this one search: `type:manhwa` brings manhwa
 *  back, a source that was chosen is asked. Never use it for works the reader added: their updates and their page. */
export function withLeftOut(q: MangaQuery, out: LeftOut = leftOut()): Held {
  // (Asking for manhwa is asking for Korean works, and the other way round; and nearly all of those are long strips.)
  const asked = (t: TypeId): boolean => q.types[t] === 1 || Object.entries(q.origin).some(([l, v]) => v === 1 && typeOfLang(l) === t), strips = triOf(q, STRIP) === undefined && (asked('manhwa') || asked('manhua'));
  const types = out.types.filter((t): t is LeftOutType & TypeId => isIn(TYPES, t) && !asked(t));
  const tags = [...new Set([...out.tags, ...out.types.filter((t) => !isIn(TYPES, t)).map((t) => ((t as string) === 'webtoon' ? STRIP : t))])].filter((id) => triOf(q, id) !== 1 && !(id === STRIP && strips));
  const langs = out.langs.filter((l) => { const t = typeOfLang(l); return q.origin[l] !== 1 && !(t && q.types[t] === 1); });
  const chosen = Array.isArray(q.sources) ? q.sources : [];
  let query: MangaQuery = { ...q, types: { ...q.types, ...Object.fromEntries(types.map((t) => [t, -1])) }, origin: { ...q.origin, ...Object.fromEntries(langs.map((l) => [l, -1])) } };
  // («Leave out only what has all of these» would turn a lasting tag into one more condition: then it is for the results.)
  if (q.noMode === 'any' || !Object.entries(q.tags).some(([, v]) => v === -1)) for (const id of tags) query = setTri(query, id, -1);
  if (q.noMode === 'all' && query.tags !== q.tags) query = { ...query, noMode: 'any' };
  const people = (out.people ?? []).filter((n) => !q.people.some((p) => p.want === 1 && sameAuthors([p.name], [n]) === 'same')); if (people.length) query = { ...query, people: [...query.people, ...people.map((name): PersonAsked => ({ name, role: 'any', want: -1 }))] };
  return { query, tags, types, langs, ...(people.length ? { people } : {}), groups: out.groups.filter((g) => namedTri(q, 'groups', g) !== 1), sources: out.sources.filter((s) => !chosen.includes(s)) };
}
/** The tags the reader may choose among, in the catalogue's order. */
export const listedTags = (adult: boolean): readonly (typeof TAGS)[number][] => TAGS.filter((x) => mayName(x, adult));
