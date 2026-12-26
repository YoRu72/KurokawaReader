import { fold } from '../util/arNorm';
import { chapterAt } from './chapterAddress';
import { bonus, BONUS, parseChapterNumbers, parseName, prologue, toDouble, type ChapterNumbering } from './chapterNumber';
import type { EngineChapter } from './engine';
import { langMatch, langTag, UNKNOWN } from './lang';
import { partNames, placeParts, type PartsKnown } from './partPlace';
import { readLock, readMakers, type Makers, type Mark } from './releaseMarks';
import { groupKey, joinReleases, mirrorsIn } from './releases';
import { readTitle, saysOneshot } from './titles';
import type { ChapterKey, ChapterRow, EditionId, Lang, Release, Work } from './types';

export interface SourceList { sourceId: string; url?: string; lang?: Lang; edition?: EditionId; part?: number; title?: string; marks?: readonly Mark[]; doubt?: { of: string; only?: readonly string[] }; chapters: readonly EngineChapter[] }
export type Outline = { volume: string; chapters: string[] }[];
export interface ChaptersIn {
  lists: readonly SourceList[];
  outline?: Outline;
  resets?: boolean;
  oneshot?: boolean;
  languages?: readonly Lang[];
  origin?: Lang;
  skeleton?: boolean;
  parts?: PartsKnown;
}
declare module './types' { interface ChapterRow { apart?: true } }
export const oneshot = (w: Pick<Work, 'format' | 'ids'>): boolean | undefined => (w.format === 'oneshot' ? true : w.ids.al || w.ids.md?.length || w.ids.mb ? false : undefined);
export interface ChapterTable { rows: ChapterRow[]; same?: ReadonlyMap<string, string>; volumes: ChapterRow[]; resets: boolean; parts?: number; guess?: true }


const KANJI: Record<string, number> = { 〇: 0, 零: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 百: 100, 千: 1000 };
function kanji(s: string): string {
  if (![...s].some((c) => KANJI[c] >= 10)) return [...s].map((c) => KANJI[c]).join('');
  let total = 0, n = 0; for (const c of s) { const v = KANJI[c]; if (v >= 10) { total += (n || 1) * v; n = 0; } else n = v; } return String(total + n);
}
const before = (words: string): RegExp => new RegExp(`(?<![\\p{L}\\p{M}])(?:${words})(?![\\p{L}\\p{M}])\\.?[ _-]*(?:رقم|no\\.?|n°|№|#|:)?[ :]*(?=\\d)`, 'gu');
const CH_WORDS = 'الفصل|فصل|الشابتر|شابتر|تشابتر|التشابتر|الحلقه|حلقه|قسمت|چپتر|chapitre|capitulo|capitolo|capitol|cap|kapitel|bolum|chuong|bab|rozdział|rozdzial|kapitola|fejezet|глава|главы|гл|эпизод|розділ|ตอนที่|ตอน|episodio|bolumu';
const CH = before(CH_WORDS);
const CH_EN = /(?<![\p{L}\p{M}])(?:chapter|chap|episode|ep)(?![\p{L}\p{M}])\.?[ _-]*(?:no\.?|#|:)?[ :]*(?=\d)/u;
const VOL = before('المجلد|مجلد|tome|tomo|tom|том|volumen|band|cilt|jilid|tap|quyen|svazek|เล่มที่|เล่ม');
const SEASON = before('الموسم|موسم|temporada|saison|stagione|staffel|sezon|сезон|시즌');
const PART = before('الجزء|جزء|القسم|parte|partie|teil|часть|частина|phan|część|czesc|bagian|kisim');
const NTH = '(\\d+(?:\\.\\d+)?)', END = '(?![\\p{L}\\p{M}])', AFTER = '(?:bolum|kapitola|kapitel|fejezet|rozdzial|rozdział|глава|розділ)';
const VOL_CH = new RegExp(`${NTH}\\.? ?(?:cilt|том|tom|kotet|svazek|dil)${END}[ ,.:–-]*${NTH}\\.? ?${AFTER}${END}(?! ?\\d)`, 'gu');
const DOT_CH = new RegExp(`${NTH}\\. ?${AFTER}${END}(?! ?\\d+(?!\\. ?\\p{L}))`, 'gu'), PLAIN_CH = new RegExp(`${NTH} ?bolum${END}(?! ?\\d)`, 'gu');
const EN_NUM = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const EN_ORD = new RegExp(`\\bpart (${EN_NUM.join('|')})\\b`, 'g');
const EXTRA = /外伝|番外[編篇编]?|おまけ|特別[編篇]|特别篇|あとがき|외전|특별편|번외|ملحق|(?<![\p{L}])(?:فصل )?(?:خاص|اضافي|جانبي(?:ه)?)(?![\p{L}])|(?<![\p{L}])(?:hors[- ]?serie|экстра|бонус|ngoai truyen|gaiden|bangai-?hen|capitulo extra|especial)(?![\p{L}])/gu;
const VERSION = /(?<=\d[a-z]?)[ _-]*[[(]?v(?:er(?:sion)?)?\.? ?([1-9])(?![\d.])[\])]?/;

const AR_ONE: Record<string, number> = { الواحد: 1, الواحده: 1, الحادي: 1, الحاديه: 1, الاول: 1, الاولي: 1 };
['الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن', 'التاسع', 'العاشر'].forEach((w, i) => { AR_ONE[w] = AR_ONE[`${w}ه`] = i + 2; });
const AR_TEN: Record<string, number> = { الميه: 100, المايه: 100, المءه: 100 };
['عشر', 'ثلاث', 'اربع', 'خمس', 'ست', 'سبع', 'ثمان', 'تسع'].forEach((w, i) => { AR_TEN[`ال${w}ون`] = AR_TEN[`ال${w}ين`] = (i + 2) * 10; });
const AR_WORDS = /(?<![\p{L}\p{M}])(الجزء|الموسم|المجلد|الفصل|الشابتر|التشابتر|الحلقه|القسم) (ال[ء-ي]+(?: [ء-ي]+){0,4})/gu;
function arabic(ws: readonly string[]): { n: number; used: number } | null {
  let n = AR_ONE[ws[0]], used = 1;
  if (n === undefined) {
    n = AR_TEN[ws[0]]; if (n === undefined) return null;
    if (n === 100 && ws[1]?.startsWith('و')) { const rest = arabic([ws[1].slice(1), ...ws.slice(2)].filter(Boolean)); if (rest && rest.n < 100) return { n: 100 + rest.n, used: rest.used + (ws[1] === 'و' ? 2 : 1) }; }
  }
  else if (n < 10) {
    const and = ws[1] === 'و' ? ws[2] : ws[1]?.startsWith('و') ? ws[1].slice(1) : undefined, tens = and ? AR_TEN[and] : undefined;
    if (/^عشره?$/.test(ws[1] ?? '')) { n += 10; used = 2; } else if (tens && tens < 100) { n += tens; used = ws[1] === 'و' ? 3 : 2; }
  }
  if (ws[used] === 'بعد' && AR_TEN[ws[used + 1]] === 100) { n += 100; used += 2; }
  const next = ws[used] ?? ''; return /^(?:و(?:ال(?!اخير).*)?|عشر.*)$/.test(next) || (next === 'بعد' && /^(?:ال)?(?:الف|مي|ماي|مء)/.test(ws[used + 1] ?? '')) ? null : { n, used };
}

export const plainName = (name: string, title = ''): string => plain(name, fold(readTitle(title).base));
function plain(name: string, t: string): string {
  let s = fold(readTitle(readLock(name).name.replace(/(\d)\s?½/g, '$1.5').replace(/½/g, '0.5')).base.replace(/_/g, ' '));
  if (t) { const at = s.indexOf(t); if (at >= 0 && (/\D{3}/.test(t) || (at === 0 && /\d/.test(s.slice(t.length))))) s = s.split(t).join(' ').trim(); }
  s = s.replace(/第? ?([〇零一二三四五六七八九十百千]+) ?(?=[話话回章巻卷部季])/g, (_, k: string) => `第${kanji(k)}`)
    .replace(/[第제]? ?(\d+) ?[-~〜–] ?[第제]? ?(\d+) ?(?:話|话|章|화(?![가-힣]))/g, ' ch.$1-$2 ')
    .replace(/第? ?(\d+(?:\.\d+)?) ?(?:話|话|回(?!\d)|章)/g, ' ch.$1 ').replace(/제? ?(\d+(?:\.\d+)?) ?[화회](?![가-힣])/g, ' ch.$1 ')
    .replace(/第? ?(\d+) ?[巻卷]/g, ' vol.$1 ').replace(/제? ?(\d+) ?권/g, ' vol.$1 ').replace(/第 ?(\d+) ?[部季]/g, ' season $1 ').replace(/제? ?(\d+) ?부(?![가-힣])/g, ' season $1 ')
    .replace(VOL_CH, ' vol.$1 ch.$2 ').replace(DOT_CH, ' ch.$1 ').replace(PLAIN_CH, ' ch.$1 ').replace(/(\d+)\. ?cilt(?![\p{L}])/gu, ' vol.$1 ').replace(/(\d+)\. ?(?:sezon|temporada|staffel)(?![\p{L}])/gu, ' season $1 ').replace(/(\d+)\. ?kisim(?![\p{L}])/gu, ' part $1 ')
    .replace(/\b(\d+)(?:st|nd|rd|th) season\b/g, 'season $1')
    .replace(AR_WORDS, (all, w: string, say: string) => { const ws = say.split(' '), a = arabic(ws); return a ? [w, a.n, ...ws.slice(a.used)].join(' ') : all; })
    .replace(EN_ORD, (_, w: string) => `part ${EN_NUM.indexOf(w) + 1}`)
    .replace(CH, 'ch.').replace(VOL, 'vol.').replace(SEASON, 'season ').replace(PART, 'part ');
  if (!/^[\s[(#]*\d/.test(s)) s = s.replace(CH_EN, 'ch.');
  s = s.replace(/^([\s[(]*)[st]\.? ?(\d+)(?=[\])\s:.,|–-]*ch\.)/, '$1season $2 ');
  s = s.replace(EXTRA, ' extra ').replace(/\((\d) ?\/ ?(\d)\)/g, (all, a: string, b: string) => (Number(a) <= Number(b) && a !== '0' ? ` part ${a} ` : all));
  s = s.replace(/\bpart\.? *(\d+|[ivx]+)\b(?=.*\bch\.\d)/, 'season $1');
  return s.replace(/\s+/g, ' ').trim();
}
const HALVES = /[(\s話话回章]?([前中後后])[編篇编半](?=[\s)]|$)|[(\s]([上中下])[)]?$/;
const half = (name: string): [string, string] | null => { const m = HALVES.exec(name.normalize('NFKC').trim()); if (!m) return null; const w = m[1] ?? m[2]; return ['前上'.includes(w) ? 'a' : w === '中' ? 'b' : 'c', name.normalize('NFKC').trim().replace(HALVES, '')]; };
const PIECE = /(?<=[話话章화])\s*(?:[(（]\s*([1-9１-９])\s*[)）]|([①-⑨])|[-－–]\s*([1-9１-９])(?![\d０-９]))(?=[\s:：「『]|$)/;
const piece = (name: string): { n: number; rest: string } | null => { const m = PIECE.exec(name); return m ? { n: m[2] ? m[2].codePointAt(0)! - 0x245f : Number((m[1] ?? m[3]).normalize('NFKC')), rest: name.replace(PIECE, ' ').trim() } : null; };

const D = '[\\d٠-٩۰-۹０-９]', NUMB = `${D}+(?:[.,-]${D}+)?[a-z]?`;
const SAID = 'ch(?:ap(?:ters?|itre)?|s)?|ep(?:is[oó]d(?:es?|io))?|cap(?:[ií]tulo|itolo|[ií]tol)?|kapitel|kapitola|rozdzia[łl]|fejezet|b[oöOÖ]l[uüUÜ]m|ch[uư][oơ]ng|bab|глав[аы]|гл|эпизод|розділ|الفصل|فصل|الشابتر|شابتر|تشابتر|الحلقة|چپتر|قسمت|ตอนที่|ตอน';
const SIGNS = new RegExp(`^(?:[\\s:：.,،|~–—_-]+|[(（]\\s*${D}\\s*[)）]|[①-⑨]|[\\])）】])`, 'u');
const OF_BOOK = new RegExp(`^(?:[\\[(（【]?\\s*(?:v(?:ol(?:ume)?)?|s(?:eason)?|t(?=${D})|tom[eo]?|temporada|saison|volumen|cilt|sezon|jilid|t[aậ]p|quy[eể]n|svazek|том|сезон|المجلد|مجلد|الموسم|الجزء|시즌|part|pt)\\.?\\s*${NUMB}(?![\\p{L}])\\s*[\\])）】]?|第\\s*[\\d０-９〇零一二三四五六七八九十百]+\\s*[巻卷部季]|제?\\s*${D}+\\s*[권부](?![가-힣])|${D}+\\.?\\s*(?:cilt|sezon|том)(?![\\p{L}]))`, 'iu');
const OF_CHAPTER = new RegExp(`^(?:(?:${SAID}|c(?=${D}))\\.?\\s*[#:]?\\s*${NUMB}(?![\\p{L}])|第\\s*[\\d０-９〇零一二三四五六七八九十百]+\\s*[話话回章]|제?\\s*${D}+\\s*[화회](?![가-힣])|${D}+\\.?\\s*(?:b[oöOÖ]l[uüUÜ]m|kapitola|fejezet|rozdzia[łl]|глава|розділ)(?![\\p{L}]))`, 'iu');
const OF_NUMBER = new RegExp(`^#?\\s*${NUMB}(?=\\s*(?:$|[\\s:：.,،|–—\\])-]))`, 'iu');
const AGAIN = new RegExp(`\\s*[\\[(（]\\s*(?:${SAID}|c)\\.?\\s*#?\\s*${NUMB}\\s*[\\])）]\\s*$`, 'iu'), WORD_ONLY = new RegExp(`^(?:${SAID})\\.?$`, 'iu');
function inWords(s: string): number {
  if (!/^[ء-ي]/.test(s)) return 0; const ws = [...s.slice(0, 80).matchAll(/[\p{L}\p{M}]+/gu)]; if (!/^(?:الجزء|الموسم|المجلد|الفصل|الشابتر|التشابتر|الحلقه|القسم)$/.test(fold(ws[0]?.[0] ?? ''))) return 0;
  const a = arabic(ws.slice(1).map((w) => fold(w[0]))); if (!a) return 0; const end = ws[a.used].index + ws[a.used][0].length; return /^[\p{L}\p{M}\s]*$/u.test(s.slice(0, end)) ? end : 0;
}
function ownTitle(name: string, title: string): string | undefined {
  let s = readTitle(name).base; const t = title.trim(); if (t.length > 2 && s.toLowerCase().startsWith(t.toLowerCase())) s = s.slice(t.length); s = s.replace(AGAIN, '');
  let said = false; for (let i = 0; i < 9; i++) { const m = SIGNS.exec(s) ?? OF_BOOK.exec(s), c = m ? null : OF_CHAPTER.exec(s) ?? (said ? null : OF_NUMBER.exec(s)), n = (m ?? c)?.[0].length ?? inWords(s); if (!n) break; if (c) said = true; s = s.slice(n); }
  s = s.replace(/[\s:：–—-]*[[(]?v\d[\])]?$/i, '').replace(HALVES, '').trim().replace(/^[([「『]\s*([^()[\]「」『』]*)\s*[)\]」』]$/, '$1').trim();
  return /\p{L}/u.test(s) && !WORD_ONLY.test(s) ? s : undefined;
}

interface NameFacts { title: string; plain: string; half: [string, string] | null; piece?: { n: number; of: string; plain: string }; edition?: EditionId; own?: string; sole?: boolean; marks: readonly Mark[] }
const FACTS = new WeakMap<EngineChapter, NameFacts>(), NONE: readonly Mark[] = [];
function factsOf(c: EngineChapter, title: string, folded: string): NameFacts {
  const had = FACTS.get(c); if (had && had.title === title) return had;
  const { name, paid } = readLock(c.name), t = readTitle(name), own = ownTitle(name, title), p = piece(name);
  const marks: Mark[] = [...(paid ? ['paid' as const] : []), ...(t.uncensored ? ['uncensored' as const] : []), ...(t.digital ? ['digital' as const] : []), ...(t.raw ? ['raw' as const] : [])];
  const f: NameFacts = { title, plain: plain(name, folded), half: half(name), marks: marks.length ? marks : NONE, ...(p ? { piece: { n: p.n, of: name.slice(0, name.search(PIECE)), plain: plain(p.rest, folded) } } : {}), ...(t.edition ? { edition: t.edition } : {}), ...(own ? { own } : {}), ...(saysOneshot(name) ? { sole: true } : {}) };
  FACTS.set(c, f); return f;
}
const MAKERS = new Map<string, Makers>();
function makersOf(s: string | undefined): Makers { const k = s ?? ''; let m = MAKERS.get(k); if (!m) { if (MAKERS.size > 4000) MAKERS.clear(); MAKERS.set(k, m = readMakers(k)); } return m; }

interface Read {
  list: string; stream: string; name: string; plain: string; slug: string; generic: boolean;
  volume?: string; season: boolean;
  n: number | null; d: number | null; part: number | null;
  exact: number | null;
  after: number | null; at: number; atVolume?: string;
  extra: boolean; wholeVolume: boolean; range?: [number, number]; release: Release; isPart?: boolean; sole?: boolean; apart?: boolean;
}
const GENERIC = new Set('extra|extras|special|specials|omake|bonus|side|story|stories|afterword|interlude|chapter|ch|vol|volume|notice|announcement|the|a|and|of|part|season|mini|short|القادم|تنويه|اعلان'.split('|'));
const slugOf = (s: string): string => s.replace(/[^\p{L}\p{N}\p{M}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60);
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const FILLER = /\b(?:complete|completed|full|end|fin|fixed|digital|hq|raw)\b|كامل|مكتمل|完/g;
const BOOK = /\b(?:vol(?:ume)?\.?|season) ?\d+(?:\.\d+)?/g, ONE_SHOT = /\bone[ -]?shot\b/;
const RANGE = /(?:^|ch\.|\s)(\d+)(?:[-~–]|( [-~–] ))(\d+)(?![\d.\p{L}])/u, ENDS = /^\s*(?:$|[\])(:,|]|[-–—] )/, WIDEST = 30;
const OWN = `${BONUS}|epilogues?|q ?& ?a|notices?|announcements?`;
const COUNTED = new RegExp(`(?<![\\p{L}\\p{M}])(${OWN})(?![\\p{L}\\p{M}])(?: ?ch\\.| ?#| no\\.?)? ?\\d+(?:\\.\\d+)?$`, 'u');
const AT_NUMBER = new RegExp(`\\d ?(?:${BONUS})(?![\\p{L}\\p{M}])(?=\\s*(?:$|[\\])(:,|–-]))|(?<![\\p{L}\\p{M}])(?:${BONUS}) ?(?:ch\\.|#|no\\.?)? ?\\d`, 'u');
const INTO_TITLE = new RegExp(`(\\d) ?(?=(?:${BONUS})(?![\\p{L}\\p{M}])\\s*[^\\s\\])(:,|–-])`, 'u');

const NUMBER_BEFORE = new RegExp(`(?<!\\d|\\d\\.)(\\d+) ?(?:${BONUS})(?![\\p{L}\\p{M}])`, 'u');

type Steps<T> = Generator<void, T>;
function* readList(list: SourceList, origin?: Lang): Steps<Read[]> {
  const title = list.title ?? '', folded = fold(readTitle(title).base); const chapters = list.chapters; const facts: NameFacts[] = [];
  for (const c of chapters) { facts.push(factsOf(c, title, folded)); if (!(facts.length & 7)) yield; }
  const makers = chapters.map((c) => makersOf(c.scanlator)), given = chapters.map((c) => (typeof c.number === 'number' && c.number > -1 ? c.number : null));
  const langs = chapters.map((c, i) => { const l = langTag(c.lang ?? list.lang); return l === UNKNOWN ? makers[i].lang ?? l : l; });
  const cut = new Map<string, Set<number>>(); for (const f of facts) if (f.piece) cut.set(f.piece.of, (cut.get(f.piece.of) ?? new Set()).add(f.piece.n)); const pieces = [...cut.values()].some((s) => s.size > 1);
  let names = facts.map((f) => (pieces && f.piece ? `${f.piece.plain} part ${f.piece.n}` : f.plain));
  const halves = facts.map((f) => f.half); const middles = new Set(halves.filter((x) => x?.[0] === 'b').map((x) => x![1]));
  names = names.map((n, i) => { const x = halves[i]; return x ? `${n} part ${x[0] === 'a' ? 1 : x[0] === 'b' ? 2 : middles.has(x[1]) ? 3 : 2}` : n; });
  const tags = names.map((n) => VERSION.exec(n)); const versions = tags.filter(Boolean).length <= names.length / 2 || new Set(tags.map((m) => m?.[1])).size === 1;
  const version = tags.map((m) => (versions && m ? Number(m[1]) : undefined));
  if (versions) names = names.map((n, i) => (tags[i] ? n.replace(VERSION, ' ').trim() : n));
  yield;
  const alone = names.map((n) => n.replace(/\b(?:vol\.|season )\d+(?:\.\d+)?/g, ' ')), raw = alone.map((n, i) => given[i] ?? parseName(n)?.value ?? null);
  yield;
  const dashes = names.map((n) => { const m = RANGE.exec(n); return m && !/\d/.test(n.slice(0, m.index).replace(BOOK, ' ')) && (!m[2] || ENDS.test(n.slice(m.index + m[0].length))) ? m : null; }); const firsts = new Map<string, Set<string>>();
  for (const m of dashes) if (m) firsts.set(m[1], (firsts.get(m[1]) ?? new Set()).add(m[3])); const singles = new Set(raw.filter((_, i) => !dashes[i]));
  const ranges = dashes.map((m, i): [number, number] | undefined => {
    if (!m) return undefined; const a = Number(m[1]), b = Number(m[3]); if (b <= a || b - a > WIDEST || (firsts.get(m[1])?.size ?? 0) !== 1 || /^0/.test(m[3]) || (given[i] != null && given[i] !== a)) return undefined;
    if (m[2]) for (let k = a + 1; k <= b; k++) if (singles.has(k)) return undefined;
    return [a, b];
  });
  const second: (string | undefined)[] = dashes.map((m, i) => (ranges[i] ? m![3] : undefined));
  const vols = chapters.map((c, i) => { const v = c.volume ? String(c.volume).trim() : null, m = given[i] != null ? /^(\d+) ?[-–] ?(\d+(?:\.\d+)?)(?![\d.])/.exec(names[i]) : null; if (!m || Number(m[2]) !== given[i] || Number(m[1]) === given[i]) return v; second[i] = m[2]; return v ?? m[1]; });

  const into = names.map((n) => INTO_TITLE.exec(n)), plainly = new Set(names.flatMap((_, i) => (into[i] || AT_NUMBER.test(names[i]) || raw[i] == null ? [] : [`${langs[i]}|${raw[i]}`])));
  const after = names.map((n, i): number | null => {
    const m = into[i] || AT_NUMBER.test(n) ? NUMBER_BEFORE.exec(n) : null; if (!m) return null; const at = Number(m[1]); if (given[i] != null && given[i] !== at) return null;
    return (into[i] || given[i] != null) && !plainly.has(`${langs[i]}|${at}`) ? null : at;
  });
  names = names.map((n, i) => (into[i] && after[i] == null ? n.replace(INTO_TITLE, '$1 : ') : n));
  yield;

  let up = 0, down = 0; for (let i = 1; i < raw.length; i++) { const a = raw[i - 1], b = raw[i]; if (a == null || b == null) continue; if (b > a) up++; else if (b < a) down++; }
  const order = chapters.map((_, i) => i); if (up > down) order.reverse();
  const read: ChapterNumbering[] = new Array(chapters.length);
  const byLang = new Map<string, number[]>(); for (const i of order) { const g = byLang.get(langs[i]); if (g) g.push(i); else byLang.set(langs[i], [i]); }
  for (const idx of byLang.values()) { parseChapterNumbers('', idx.map((i) => ({ name: names[i], number: given[i] ?? undefined, volume: vols[i] }))).forEach((r, k) => { read[idx[k]] = r; }); yield; }

  const ids = new Map<string, number>(); for (const c of chapters) for (const u of chapterAt(c.url).url.match(UUID)?.slice(-1) ?? []) ids.set(u.toLowerCase(), (ids.get(u.toLowerCase()) ?? 0) + 1);
  const counted = names.map((n) => { const s = n.replace(BOOK, ' ').replace(/ ?(?::| [-–]) .*$/, '').replace(/[\s:.-]+$/, '').trim(); const m = COUNTED.exec(s); return m && !/\d/.test(s.slice(0, m.index)) ? { word: m[1], slug: slugOf(s) } : null; });
  const kinds = new Map<string, number>(); counted.forEach((c, i) => { if (c) kinds.set(`${langs[i]}|${c.word}`, (kinds.get(`${langs[i]}|${c.word}`) ?? 0) + 1); });
  const taken = new Set<string>(); read.forEach((r, i) => { if (r.chapter && (r.how === 'source' || r.how === 'name') && !counted[i] && !AT_NUMBER.test(names[i])) taken.add(`${langs[i]}|${Math.floor(toDouble(r.chapter))}`); });
  const points = names.map((n, i) => { const m = /(?:ch\. *|^\D*)(\d+)\.(\d{1,2})(?![\d.])/.exec(alone[i]); return m && n ? [m[1], m[2]] as const : null; }); const tens = new Map<string, Set<string>>();
  points.forEach((p, i) => { if (p) tens.set(`${langs[i]}|${p[0]}`, (tens.get(`${langs[i]}|${p[0]}`) ?? new Set()).add(p[1])); });
  yield;

  const doubt = list.doubt, odd = new Set(doubt?.only); const out: Read[] = [], here = `${list.sourceId}|${list.title ?? ''}|${list.edition ?? ''}|`, words = new Map<string, string>(); const once = (x: string): string => words.get(x) ?? (words.set(x, x), x);
  for (let i = 0; i < chapters.length; i++) {
    if (!(i & 31)) yield;
    const c = chapters[i], r = read[i], name = names[i], lang = langs[i], groups = makers[i].groups, marked = facts[i].edition;
    const edition = list.edition && list.edition !== 'main' ? list.edition : marked === 'colour' || marked === 'fan-colour' ? marked : 'main';
    const uuid = chapterAt(c.url).url.match(UUID)?.slice(-1)[0]?.toLowerCase(); const own = facts[i].own?.replace(second[i] ? new RegExp(`^${second[i]}[\\s:.–-]*`) : /^$/, '') || undefined, access = makers[i].gone ? 'gone' : c.access ?? 'open';
    const marks = [...new Set([...facts[i].marks, ...makers[i].marks, ...(list.marks ?? NONE), ...(origin && langMatch(lang, origin) > 0 ? ['raw' as const] : NONE)])];
    const release: Release = { id: `${list.sourceId}|${c.url}`, lang, groups, edition, access, places: [{ sourceId: list.sourceId, url: c.url, access, ...(c.note ? { note: c.note } : {}), ...(doubt && (!doubt.only || odd.has(c.url)) ? { doubt: doubt.of } : {}) }], covers: 'whole',
      ...(c.pages ? { pages: c.pages } : {}), ...(c.at ? { at: c.at } : {}), ...(version[i] && version[i]! > 1 ? { version: version[i] } : {}), ...(own ? { title: own } : {}), ...(uuid && ids.get(uuid) === 1 ? { upstream: uuid } : {}),
      ...(marks.length ? { marks } : {}), ...(makers[i].uploader ? { uploader: makers[i].uploader } : {}) };
    const bare = slugOf(name.replace(BOOK, ' ').replace(/\bch\. ?\d+(?:\.\d+)?[a-z]?/g, ' ').replace(ONE_SHOT, 'oneshot'));
    const volume = normVol(r.volume), stream = once(`${list.sourceId}|${lang}|${groupKey(groups)}|${edition}`);
    const base: Read = { list: once(here + lang), stream, name: c.name, plain: name, slug: bare, generic: bare.split('-').every((w) => GENERIC.has(w)),
      ...(volume ? { volume } : {}), season: /\bseason \d/.test(name), n: null, d: null, part: null, exact: null, after: null, at: 1e6, extra: bonus.test(name), wholeVolume: false, release, ...(facts[i].sole || (!bare && !/\d/.test(name)) ? { sole: true } : {}) };
    out.push(base);
    if (ranges[i]) { base.range = ranges[i]; continue; }
    const rest = name.replace(/\b(?:vol(?:ume)?|season)\b[^a-z0-9]? *\d+(?:\.\d+)?|\bv\.?\d+\b/g, '').replace(FILLER, '').replace(/[^\p{L}\p{N}]+/gu, '');
    if (volume && !rest && !base.season && (r.chapter == null || r.how === 'filled' || r.how === 'between' || r.chapter === volume)) { base.wholeVolume = true; continue; }
    if (r.chapter == null) continue;
    const value = toDouble(r.chapter);
    if (r.how === 'between') { base.after = Math.floor(value); base.at = value; continue; }
    const letter = /[a-z]$/.exec(r.chapter)?.[0]; const num = letter ? Number(r.chapter.slice(0, -1)) : value; const whole = Math.floor(num);
    const has = (n: number): boolean => taken.has(`${lang}|${n}`), kind = counted[i];
    if (kind && (r.how === 'source' ? has(whole) : r.how === 'name' && (has(whole) || !has(whole - 1) || kinds.get(`${lang}|${kind.word}`)! > 1))) { base.slug = kind.slug; base.generic = false; continue; }
    if (!AT_NUMBER.test(name) && num === whole) base.extra = false;
    if (after[i] === whole || (r.how === 'name' && [0.97, 0.98, 0.99].some((x) => Math.abs(num - whole - x) < 1e-6) && bonus.test(name))) { base.extra = true; base.after = whole; base.at = whole + 0.55; continue; }
    base.n = whole;
    const tenth = Math.round((num - whole) * 1000) / 100, p = points[i], of = p && Number(p[0]) === whole ? tens.get(`${lang}|${p[0]}`)! : null;
    if (of && p![1].length === 2 && of.has('10') && (of.has('1') || of.has('9'))) base.d = Number(p![1]);
    else if (letter) { base.d = letter.charCodeAt(0) - 96; if (tenth) { base.exact = num; base.d = null; } }
    else if (tenth && Number.isInteger(tenth)) base.d = tenth;
    else if (tenth) base.exact = num;
    const said = /\bpart\.? *(\d+|[ivx]+)\b/.exec(name) ? parseName(name.replace(/\b(?:vol\.|season )\d+(?:\.\d+)?/g, ' ')) : null;
    if (said?.letter && Math.floor(said.value) === whole && (r.how === 'source' || r.how === 'name')) { base.part = said.letter.charCodeAt(0) - 96; if (said.value % 1) { base.exact = said.value; } base.d = null; }
  }
  for (const idx of byLang.values()) {
    let older: Read | undefined; const newer: (Read | undefined)[] = []; let last: Read | undefined; idx.forEach((i, k) => { newer[k] = last; if (out[i].n != null) last = out[i]; });
    for (let k = idx.length - 1; k >= 0; k--) {
      const x = out[idx[k]]; if (x.n != null) { older = x; continue; } if (x.range || x.wholeVolume) continue; const o = older ?? newer[k]; if (!o) continue;
      x.atVolume = o.volume; if (x.after != null) continue;
      x.after = older ? o.n! : o.n! - 1; x.at = older ? o.n! + (o.d ? Math.min(o.d, 9) / 10 + 0.05 : 0.55) : o.n! - 0.45;
    }
  }
  return out;
}

function longestRise(a: readonly number[]): number[] {
  const tails: number[] = [], before: number[] = [];
  a.forEach((x, i) => { let lo = 0, hi = tails.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[tails[m]] <= x) lo = m + 1; else hi = m; } before[i] = lo ? tails[lo - 1] : -1; tails[lo] = i; });
  const out: number[] = []; for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = before[i]) out.push(i); return out.reverse();
}
const volNo = (v: string | undefined): number => { const n = v == null ? NaN : parseFloat(v); return Number.isFinite(n) ? n : NaN; };
function normVol(v: string | undefined | null): string | undefined { const s = (v ?? '').trim().toLowerCase(); if (!s || s === 'none' || s === 'null') return undefined; return /^\d/.test(s) ? s.replace(/^0+(?=\d)/, '') : s; }
const groupBy = <T>(xs: readonly T[], k: (x: T) => string): Map<string, T[]> => { const m = new Map<string, T[]>(); for (const x of xs) { const key = k(x), g = m.get(key); if (g) g.push(x); else m.set(key, [x]); } return m; };

type Books = Map<string, Set<number>>;
const booksOf = (reads: Iterable<Pick<Read, 'volume' | 'n'>>): Books => { const m: Books = new Map(); for (const r of reads) if (r.n != null && r.volume) m.set(r.volume, (m.get(r.volume) ?? new Set()).add(r.n)); return m; };
const inOrder = (b: Books): [string, Set<number>][] => [...b.entries()].filter(([v]) => !Number.isNaN(volNo(v))).sort((x, y) => volNo(x[0]) - volNo(y[0]));
function restarts(books: Books, seasons: boolean): boolean {
  const times = new Map<number, number>(); for (const ns of books.values()) for (const n of ns) times.set(n, (times.get(n) ?? 0) + 1);
  const again = [...times.values()].filter((k) => k > 1).length, ones = times.get(1) ?? 0; if (!(again >= 2 || ones >= 3 || (seasons && ones >= 2))) return false;
  const sorted = inOrder(books); const starts = sorted.filter(([, ns]) => Math.min(...ns) <= 1).length; if (starts > sorted.length / 2) return true;
  let flat = 0; for (let i = 1; i < sorted.length; i++) if (Math.max(...sorted[i][1]) <= Math.max(...sorted[i - 1][1])) flat++; return flat > (sorted.length - 1) / 2;
}
function laidOut(books: Books): { at: { volume: string; before: number; count: number }[]; open: boolean } {
  const at: { volume: string; before: number; count: number }[] = []; let before = 0, next: number | null = null; const all = inOrder(books).map(([v, ns]) => [v, new Set([...ns].filter((n) => n >= 1))] as const).filter(([, ns]) => ns.size);
  for (const [i, [volume, ns]] of all.entries()) {
    const no = volNo(volume), top = Math.max(...ns); if (next == null ? no > 1 : no !== next) return { at, open: false };
    let count = 0; while (ns.has(count + 1)) count++; if (count !== top) { if (count) at.push({ volume, before, count }); return { at, open: false }; }
    at.push({ volume, before, count }); if (i === all.length - 1) return { at, open: true }; before += count; next = Math.floor(no) + 1;
  }
  return { at, open: false };
}

function* build(o: ChaptersIn): Steps<ChapterTable> {
  const by = (a: string | undefined, b: string | undefined): number => ((a ?? '') < (b ?? '') ? -1 : (a ?? '') > (b ?? '') ? 1 : 0);
  const given = [...o.lists].sort((a, b) => b.chapters.length - a.chapters.length || by(a.sourceId, b.sourceId) || by(a.edition, b.edition) || by(a.lang, b.lang) || by(a.title, b.title) || by(a.chapters[0]?.url, b.chapters[0]?.url));
  const reads: Read[] = [], perList: { list: SourceList; reads: Read[] }[] = []; for (const l of given) { const own = yield* readList(l, o.origin); perList.push({ list: l, reads: own }); for (const r of own) reads.push(r); yield; }
  const placed = placeParts(perList.map((x) => ({ source: x.list.sourceId, ...(x.list.part ? { part: x.list.part } : {}), ...(x.list.title ? { title: x.list.title } : {}), groups: [...groupBy(x.reads, (r) => r.list).values()] })), o.parts), parted = placed.top > 0 && !placed.seasons;
  let outline = (o.outline ?? []).map((v) => ({ volume: normVol(v.volume), chapters: v.chapters }));
  const lists = [...groupBy(reads, (r) => r.list).values()]; yield;
  function* each(f: (r: Read) => void): Steps<void> { for (let i = 0; i < reads.length; i++) { f(reads[i]); if (!(i & 511)) yield; } }

  for (const l of lists) {
    if (!l.some((r) => r.season)) continue; const bare = l.filter((r) => !r.volume && r.n != null), had = new Set(bare.map((r) => r.n!)); if (!bare.length) continue;
    const later = l.filter((r) => r.season && volNo(r.volume) >= 2 && r.n != null); const twice = new Set(later.filter((r) => had.has(r.n!)).map((r) => r.n!));
    if (twice.size >= 2 || twice.has(1)) for (const r of l) if (!r.volume) r.volume = '1';
  }

  const books = new Map<Read[], Books>(); for (const l of lists) { books.set(l, booksOf(l)); yield; }
  const again = new Set(lists.filter((l) => restarts(books.get(l)!, l.every((r) => r.season || !r.volume || r.volume === '1'))));
  const pairs = (l: Read[]): number => [...books.get(l)!.values()].reduce((k, ns) => k + ns.size, 0), numbersOf = (l: readonly Read[]): Set<number> => new Set(l.filter((r) => r.n != null).map((r) => r.n!));
  const running = lists.filter((l) => !again.has(l) && books.get(l)!.size > 1 && l.some((r) => r.volume && r.n != null && r.n > 1));
  const anew = placed.seasons || (!!o.resets && !parted), resets = anew || (again.size > 0 && Math.max(...[...again].map(pairs)) >= Math.max(0, ...running.map((l) => numbersOf(l).size)));
  yield;
  if (resets) {
    const known: Books = new Map(); const put = (v: string | undefined, n: number): void => { if (v && n >= 1) known.set(v, (known.get(v) ?? new Set()).add(n)); };
    for (const l of lists) if (again.has(l) || (anew && !again.size)) for (const r of l) if (r.n != null) put(r.volume, r.n);
    const told: Books = new Map(); for (const v of outline) if (v.volume) for (const c of v.chapters) if (/^\d+$/.test(c)) told.set(v.volume, (told.get(v.volume) ?? new Set()).add(Number(c)));
    if (restarts(told, false)) for (const [v, ns] of told) for (const n of ns) put(v, n);
    const { at, open } = laidOut(known); const end = at.at(-1), longest = Math.max(0, ...[...known.values()].map((ns) => Math.max(...ns)));
    const placeOf = (n: number): [string, number] | null => { if (!end) return null; if (n < 1) return [at[0].volume, n]; const x = at.find((v) => n <= v.before + v.count) ?? (open ? end : undefined); return x ? [x.volume, n - x.before] : null; };
    for (const l of lists) {
      if (again.has(l)) continue; const ns = [...numbersOf(l)].filter((n) => n >= 1), top = Math.max(0, ...ns), said = l.filter((r) => r.volume && r.n != null), unsaid = l.filter((r) => !r.volume && (r.n != null || r.range));
      const here = said.filter((r) => placeOf(r.n!)?.[0] === r.volume && placeOf(r.n!)![1] !== r.n).length, own = said.filter((r) => known.get(r.volume!)?.has(r.n!)).length;
      const through = top > longest && ns.length >= top * 0.9 && here >= own;
      for (const r of through ? l : unsaid) {
        if (r.range) { const a = through ? placeOf(r.range[0]) : null, b = through ? placeOf(r.range[1]) : null; if (a && b && a[0] === b[0]) { r.volume = a[0]; r.range = [a[1], b[1]]; } else { r.apart = true; delete r.volume; } continue; }
        const p = through && r.n != null ? placeOf(r.n) : null; if (p) [r.volume, r.n] = p; else if (r.n != null || !r.volume) { r.apart = true; if (through && r.n != null) delete r.volume; }
      }
    }
    for (const l of again) { const last = inOrder(books.get(l)!).at(-1), top = last ? Math.max(...last[1]) : 0; const loose = l.filter((r) => !r.volume && r.n != null); if (last && loose.length && loose.every((r) => r.n! >= top)) { for (const r of loose) if (r.n! > top) r.volume = last[0]; } if (last) for (const r of l) if (r.range && !r.volume && r.range[0] > top) r.volume = last[0]; }
  } else if (again.size) {
    const span = new Map<string, [number, number]>(); for (const l of running) for (const [v, ns] of books.get(l)!) { const s = span.get(v), lo = Math.min(...ns), hi = Math.max(...ns); span.set(v, s ? [Math.min(s[0], lo), Math.max(s[1], hi)] : [lo, hi]); }
    const lastV = [...span.keys()].sort((a, b) => volNo(b) - volNo(a))[0];
    for (const l of again) {
      const fits = [...books.get(l)!].every(([v, ns]) => { const s = span.get(v); return !!s && Math.min(...ns) >= 1 && (v === lastV || Math.max(...ns) <= s[1] - s[0] + 1); });
      for (const r of l) if (r.volume && r.range) { const s = span.get(r.volume), by = s ? s[0] - 1 : 0; if (fits && s && r.range[0] >= 1 && (r.volume === lastV || r.range[1] <= s[1] - by)) r.range = [r.range[0] + by, r.range[1] + by]; else r.apart = true; }
      for (const r of l) if (r.volume && r.n != null) { if (fits) r.n += span.get(r.volume)![0] - 1; else r.apart = true; }
    }
  }
  const scope = (r: Pick<Read, 'volume' | 'apart'>): string => ((resets || r.apart) && r.volume ? `v${r.volume}/` : '');
  yield;

  const volumeOf = new Map<string, string>(), odd = new Set<string>();
  if (!resets) {
    const votes = new Map<string, Map<string, number>>(); yield* each((r) => { if (r.n == null || !r.volume || r.apart) return; const k = String(r.n); let n = votes.get(k); if (!n) votes.set(k, n = new Map()); n.set(r.volume, (n.get(r.volume) ?? 0) + 1); });
    for (const [k, n] of votes) volumeOf.set(k, [...n.entries()].sort((a, b) => b[1] - a[1] || volNo(a[0]) - volNo(b[0]))[0][0]);
    for (const v of outline) if (v.volume) for (const c of v.chapters) { const k = String(Math.floor(Number(c))); if (k !== 'NaN' && !volumeOf.has(k)) volumeOf.set(k, v.volume); }
    const said = [...volumeOf.keys()].filter((k) => !Number.isNaN(volNo(volumeOf.get(k)))).sort((a, b) => Number(a) - Number(b)); const right = new Set(longestRise(said.map((k) => volNo(volumeOf.get(k)))).map((i) => said[i]));
    for (const k of said) if (!right.has(k)) { volumeOf.delete(k); odd.add(k); }
    if (odd.size) outline = outline.map((v) => (v.volume ? { ...v, chapters: v.chapters.filter((c) => !odd.has(String(Math.floor(Number(c))))) } : v));
    const all = new Set<number>(); yield* each((r) => { if (r.n != null && !r.apart) all.add(r.n); }); const ns = [...all].sort((a, b) => a - b); let last: string | undefined; const gap: number[] = [];
    for (const n of ns) { const v = volumeOf.get(String(n)); if (!v) { gap.push(n); continue; } if (v === last) for (const g of gap) volumeOf.set(String(g), v); gap.length = 0; last = v; }
  }
  yield;

  const split = new Set<string>(); const lone: Read[] = [];
  const cut = groupBy(reads.filter((r) => r.d != null || r.part != null), (r) => `${r.stream}¦${scope(r)}n:${r.n}`); yield;
  const wholes = new Map<string, Read>(); const some = new Set([...cut.values()].map((rs) => rs[0].n));
  if (cut.size) yield* each((r) => { if (r.d != null || r.part != null || r.exact != null || r.n == null || !some.has(r.n)) return; const k = `${r.stream}¦${scope(r)}n:${r.n}`; if (cut.has(k) && !wholes.has(k)) wholes.set(k, r); });
  for (const [k, rs] of cut) {
    const key = k.slice(k.indexOf('¦') + 1); for (const r of rs) if (r.part != null) { r.isPart = true; split.add(key); }
    const tenths = rs.filter((r) => r.d != null && r.part == null && !r.extra); if (!tenths.length) continue;
    const ds = new Set(tenths.map((r) => r.d!)); let run = 0; while (ds.has(run + 1)) run++;
    const whole = wholes.get(k); let parts = run >= 2 && !whole;
    if (run >= 2 && whole) {
      const first = Array.from({ length: run }, (_, i) => tenths.find((r) => r.d === i + 1)?.release.pages); const total = whole.release.pages;
      parts = !!total && first.every(Boolean) && Math.abs(first.reduce<number>((a, b) => a + b!, 0) - total) <= Math.max(2, total * 0.12);
    }
    if (parts) { split.add(key); for (const r of tenths) if (r.d! <= run) { r.part = r.d; r.isPart = true; } } else if (!whole) lone.push(...tenths);
  }
  for (const r of lone) if (r.part == null && r.d! <= 4 && split.has(`${scope(r)}n:${r.n}`)) { r.part = r.d; r.isPart = true; }
  yield;

  const told = o.oneshot, plainOne = (r: Read): boolean => !r.range && !r.extra && r.part == null && r.d == null && r.exact == null && (r.wholeVolume ? told === true && r.volume === '1' : r.n != null ? r.n <= 1 : !/\bprologue\b/.test(r.plain));
  const both = (l: readonly Read[]): boolean => l.some((r) => r.n === 0) && l.some((r) => r.n === 1);
  const longer = told === false || reads.some((r) => (r.n ?? 0) > 1 || r.range || (r.wholeVolume && !plainOne(r))) || lists.some(both), streams = groupBy(reads, (r) => r.stream);
  const asTold = told === true && !longer, asNamed = told === undefined && !longer && reads.some((r) => r.sole) && reads.every(plainOne) && [...streams.values()].every((l) => new Set(l.map((r) => (r.sole ? '' : `${r.n}|${r.slug}`))).size === 1);
  const oneEach = lists.length > 0 && !(told === false && reads.some((r) => r.sole)) && lists.every((l) => l.every((r) => plainOne(r) && !r.wholeVolume) && new Set(l.map((r) => r.n ?? r.slug)).size === 1);
  if (parted) { }
  else if (asNamed || (oneEach && (reads.some((r) => r.n == null) || numbersOf(reads).size > 1))) for (const r of reads) r.n = 1;
  else if (asTold) { for (const r of reads) if (plainOne(r) && (r.n != null || r.wholeVolume || r.sole || !r.generic || streams.get(r.stream)!.length === 1)) { r.n = 1; r.wholeVolume = false; } }
  else if (reads.some((r) => r.n != null && !r.wholeVolume)) for (const l of lists) if (l.every((r) => r.n == null)) for (const r of l) if (!r.wholeVolume && !r.range && prologue.test(r.plain)) r.n = 0;

  const rows = new Map<string, ChapterRow>(); const loose = new Map<string, Release[]>(), votes = new Map<string, [number, number]>(); const add = (row: ChapterRow, rel: Release): void => { const l = loose.get(row.key); if (l) l.push(rel); else loose.set(row.key, [rel]); };
  const rowAt = (key: ChapterKey, make: () => Omit<ChapterRow, 'key' | 'releases'>): ChapterRow => { let row = rows.get(key); if (!row) { row = { key, releases: [], ...make() }; rows.set(key, row); } return row; };
  const place = (volume: string | undefined, n: number, apart?: boolean): number => (apart ? 1e9 : 0) + (resets || apart ? (Number.isNaN(volNo(volume)) ? 1e6 : volNo(volume)) * 1e5 : 0) + n;
  const beside = new Map<string, number>(), shelved = new Set(reads.filter((r) => r.wholeVolume).map((r) => r.volume)); if (shelved.size) yield* each((r) => { if (r.n == null || r.wholeVolume || !shelved.has(r.volume)) return; const k = `${r.stream}¦${r.volume}`; beside.set(k, Math.max(beside.get(k) ?? 0, r.n)); });
  for (const [i, r] of reads.entries()) {
    if (!(i & 127)) yield; const apart = r.apart ? { apart: true as const } : {};
    if (r.wholeVolume) {
      const top = beside.get(`${r.stream}¦${r.volume}`); if (top == null) continue; r.wholeVolume = false; r.slug = `vol-${r.volume}`; r.generic = false; r.after = top; r.at = top + 0.55;
    }
    if (r.range) { const [a, b] = r.range; const row = rowAt(`x:${scope(r)}${a}-${b}`, () => ({ number: null, order: place(r.volume, a, r.apart) - 0.001, spans: [a, b], ...(r.volume ? { volume: r.volume } : {}), ...apart })); add(row, r.release); continue; }
    if (r.n == null) {
      const slug = r.slug || slugOf(r.plain) || slugOf(r.name) || 'chapter'; const volume = r.volume ?? (resets ? r.atVolume : undefined);
      const key = `x:${resets && volume ? `v${volume}/` : ''}${slug}${r.generic || !r.slug ? `~${r.after ?? 'end'}` : ''}`;
      const row = rowAt(key, () => ({ number: null, order: place(volume, r.at, r.apart), ...(r.volume ? { volume: r.volume } : {}), ...(r.extra ? { extra: true } : {}), ...apart }));
      add(row, r.release); continue;
    }
    const volume = resets || r.apart ? r.volume : volumeOf.get(String(r.n)) ?? (odd.has(String(r.n)) ? undefined : r.volume);
    if (r.isPart) {
      const key: ChapterKey = `${scope(r)}n:${r.exact ?? r.n}`; const row = rowAt(key, () => ({ number: r.exact ?? r.n, order: place(r.volume, r.exact ?? r.n!, r.apart), ...(volume ? { volume } : {}), ...apart }));
      const pk = `${key}#${r.part}`; let part = row.parts?.find((x) => x.key === pk);
      if (!part) { part = { key: pk, number: row.number, part: r.part!, order: row.order + r.part! / 1000, releases: [], ...(volume ? { volume } : {}) }; (row.parts ??= []).push(part); }
      add(part, { ...r.release, covers: 'part' }); continue;
    }
    if (r.d != null && r.d > 9) { const name = `${r.n}.${r.d}`, row = rowAt(`x:${scope(r)}${name}`, () => ({ number: null, order: place(r.volume, r.n! + 0.9 + r.d! / 1000, r.apart), title: name, ...(volume ? { volume } : {}), ...apart })); add(row, r.release); continue; }
    const value = r.exact ?? (r.d != null ? Math.round((r.n + r.d / 10) * 10) / 10 : r.n);
    const row = rowAt(`${scope(r)}n:${value}`, () => ({ number: value, order: place(r.volume, value, r.apart), ...(volume ? { volume } : {}), ...apart }));
    const v = votes.get(row.key) ?? [0, 0]; votes.set(row.key, [v[0] + (r.extra ? 1 : 0), v[1] + 1]); add(row, r.release);
  }
  for (const [k, [yes, all]] of votes) if (yes * 2 > all) rows.get(k)!.extra = true;
  if (o.skeleton) for (const v of outline) for (const c of v.chapters) {
    const n = Number(c); if (!Number.isFinite(n) || c === '') continue; const sc = resets && v.volume ? `v${v.volume}/` : ''; const at = rows.get(`${sc}n:${Math.floor(n)}`);
    if (n % 1 && at?.parts?.some((p) => p.part === Math.round((n % 1) * 10))) continue;
    rowAt(`${sc}n:${n}`, () => ({ number: n, order: place(v.volume, n), ...(v.volume ? { volume: v.volume } : {}) }));
  }
  yield;

  const nameOf = (rels: readonly Release[]): string | undefined => { for (const l of o.languages ?? []) { const hit = rels.find((r) => r.title && langMatch(r.lang, l) > 0); if (hit) return hit.title; } return rels.find((r) => r.title && r.lang === 'en')?.title ?? rels.find((r) => r.title && r.lang !== UNKNOWN)?.title ?? rels.find((r) => r.title)?.title; };
  const same = yield* mirrorsIn(loose.values());
  const finish = (row: ChapterRow): ChapterRow => {
    row.releases = joinReleases(loose.get(row.key) ?? [], same); row.parts?.sort((a, b) => a.part! - b.part!).forEach(finish);
    const title = nameOf(row.releases) ?? row.parts?.map((p) => p.title).find(Boolean); if (title) row.title = title; return row;
  };
  const named = new Map(parted ? (o.parts?.parts ?? []).map((p) => [p.n, partNames(p, o.languages)]) : []);
  const list: ChapterRow[] = []; for (const row of rows.values()) { list.push(finish(row)); if (!(list.length & 7)) yield; }
  list.sort((a, b) => a.order - b.order || (a.key < b.key ? -1 : 1)); yield;
  if (parted) for (const row of list) if (row.spans) row.piece = true; else if (row.number !== null && row.key === `n:${row.number}`) { row.piece = true; const is = named.get(row.number); if (is?.title) { row.title = is.title; if (is.sub) row.sub = is.sub; } }

  const inside = new Map<string, Set<number>>(); const hold = (v: string | undefined, n: number): void => { if (v && Number.isFinite(n)) inside.set(v, (inside.get(v) ?? new Set()).add(n)); };
  if (reads.some((r) => r.wholeVolume)) yield* each((r) => { if (r.n != null && !r.wholeVolume && !r.apart) { hold(r.volume, r.n); hold(volumeOf.get(String(r.n)), r.n); } });
  for (const v of outline) for (const c of v.chapters) hold(v.volume, Math.floor(Number(c)));
  const volumes = [...groupBy(reads.filter((r) => r.wholeVolume), (r) => r.volume!)].map(([v, rs]): ChapterRow => {
    const held = [...(inside.get(v) ?? [])]; const spans: [number, number] | undefined = held.length ? [Math.min(...held), Math.max(...held)] : undefined;
    const row: ChapterRow = { key: `vol:${v}`, number: null, volume: v, order: volNo(v), releases: joinReleases(rs.map((r) => r.release), same), ...(spans ? { spans } : {}) };
    const title = nameOf(row.releases); if (title) row.title = title; return row;
  }).sort((a, b) => a.order - b.order);
  return { rows: list, volumes, resets, ...(same.size ? { same } : {}), ...(parted && placed.top > 1 ? { parts: placed.top } : {}) };
}
export function buildChapters(o: ChaptersIn): ChapterTable { const g = build(o); for (;;) { const x = g.next(); if (x.done) return x.value; } }
export async function buildChaptersLater(o: ChaptersIn, signal?: AbortSignal, pause: () => Promise<void> = () => new Promise((r) => setTimeout(r, 0))): Promise<ChapterTable | null> {
  if (signal?.aborted) return null; const g = build(o); let t = performance.now();
  for (;;) { const x = g.next(); if (x.done) return x.value; if (performance.now() - t > 6) { await pause(); if (signal?.aborted) return null; t = performance.now(); } }
}
export const rowOf = (t: Pick<ChapterTable, 'rows' | 'volumes'>, key: ChapterKey): ChapterRow | undefined => t.rows.find((r) => r.key === key || r.parts?.some((p) => p.key === key)) ?? t.volumes.find((r) => r.key === key);
