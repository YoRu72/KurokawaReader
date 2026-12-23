// The chapters of one work, out of every source's own list: one row per chapter, the uploads of it inside, the parts some
// groups cut it into under it. Names are read by chapterNumber.ts after what they say in other languages is put into the
// words it knows. When it is not certain that something is a part, it keeps its own row: two rows for one chapter are a
// nuisance, one row for two chapters hides one of them.
import { fold } from '../util/arNorm';
import { parseChapterNumbers, parseName, toDouble, bonus, prologue, type ChapterNumbering } from './chapterNumber';
import type { EngineChapter } from './engine';
import { langMatch, langTag, UNKNOWN } from './lang';
import { groupKey, joinReleases, splitGroups } from './releases';
import { readTitle } from './titles';
import type { ChapterKey, ChapterRow, EditionId, Lang, Release } from './types';

/** One source's list for the work (or one edition of it). */
export interface SourceList { sourceId: string; lang?: Lang; edition?: EditionId; /** The manga's name there: taken out of the chapters' names. */ title?: string; chapters: readonly EngineChapter[] }
/** Which chapters each volume holds, as a catalogue knows it ('none' for those in no volume yet). */
export type Outline = { volume: string; chapters: string[] }[];
export interface ChaptersIn {
  lists: readonly SourceList[];
  outline?: Outline;
  /** The catalogue says the numbers start again in every volume. */
  resets?: boolean;
  /** Languages in which a chapter's name is preferred. */
  languages?: readonly Lang[];
  /** Show the outline's chapters nobody offers too. */
  skeleton?: boolean;
}
export interface ChapterTable { /** In reading order. */ rows: ChapterRow[]; /** Whole volumes offered as one, in order. */ volumes: ChapterRow[]; resets: boolean }

/* ---------- the words of other languages ---------- */
const KANJI: Record<string, number> = { 〇: 0, 零: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 百: 100, 千: 1000 };
function kanji(s: string): string {
  if (![...s].some((c) => KANJI[c] >= 10)) return [...s].map((c) => KANJI[c]).join('');
  let total = 0, n = 0; for (const c of s) { const v = KANJI[c]; if (v >= 10) { total += (n || 1) * v; n = 0; } else n = v; } return String(total + n);
}
/** A word before a number, whatever stands between («الفصل رقم: 12»). */
const before = (words: string): RegExp => new RegExp(`(?<![\\p{L}\\p{M}])(?:${words})(?![\\p{L}\\p{M}])\\.?[ _-]*(?:رقم|no\\.?|n°|№|#|:)?[ :]*(?=\\d)`, 'gu');
const CH = before('الفصل|فصل|الشابتر|شابتر|تشابتر|الحلقه|حلقه|قسمت|چپتر|chapitre|capitulo|capitolo|cap|kapitel|bolum|chuong|bab|rozdział|rozdzial|kapitola|глава|главы|гл|эпизод|розділ|ตอนที่|ตอน|episodio|bolumu');
const CH_EN = /(?<![\p{L}\p{M}])(?:chapter|chap|episode|ep)(?![\p{L}\p{M}])\.?[ _-]*(?:no\.?|#|:)?[ :]*(?=\d)/u;
const VOL = before('المجلد|مجلد|tome|tomo|том|volumen|band|cilt|jilid|tap|เล่มที่|เล่ม');
const SEASON = before('الموسم|موسم|temporada|saison|stagione|staffel|sezon|сезон|시즌');
const PART = before('الجزء|جزء|القسم|parte|partie|teil|часть|частина|phan|część|czesc|bagian');
const ORD = ['الاول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن', 'التاسع', 'العاشر'];
const EN_NUM = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const EXTRA = /外伝|番外[編篇编]?|おまけ|特別[編篇]|特别篇|あとがき|외전|특별편|번외|ملحق|(?<![\p{L}])(?:فصل )?(?:خاص|اضافي|جانبي(?:ه)?)(?![\p{L}])|(?<![\p{L}])(?:hors[- ]?serie|экстра|бонус|ngoai truyen|gaiden|bangai-?hen|capitulo extra|especial)(?![\p{L}])/gu;
const AR_ORD = new RegExp(`(الجزء|الموسم|المجلد|الفصل) (${ORD.join('|')})(?![\\p{L}])`, 'gu'), EN_ORD = new RegExp(`\\bpart (${EN_NUM.join('|')})\\b`, 'g');
const VERSION = /(?<=\d[a-z]?)[ _-]*[[(]?v(?:er(?:sion)?)?\.? ?([1-9])(?![\d.])[\])]?/;

/** A chapter's name in the words the reader of numbers knows: «ch.», «vol.», «season», «part», «extra», plain digits. */
export const plainName = (name: string, title = ''): string => plain(name, fold(readTitle(title).base));
function plain(name: string, t: string): string {
  let s = fold(readTitle(name.replace(/(\d)\s?½/g, '$1.5').replace(/½/g, '0.5')).base.replace(/_/g, ' '));
  // (A title that is a number, «86», comes out only from the front, and only when a number is left.)
  if (t) { const at = s.indexOf(t); if (at >= 0 && (/\D{3}/.test(t) || (at === 0 && /\d/.test(s.slice(t.length))))) s = s.split(t).join(' ').trim(); }
  s = s.replace(/第? ?([〇零一二三四五六七八九十百千]+) ?(?=[話话回章巻卷部季])/g, (_, k: string) => `第${kanji(k)}`)
    .replace(/第? ?(\d+(?:\.\d+)?) ?(?:話|话|回(?!\d)|章)/g, ' ch.$1 ').replace(/제? ?(\d+(?:\.\d+)?) ?[화회](?![가-힣])/g, ' ch.$1 ')
    .replace(/第? ?(\d+) ?[巻卷]/g, ' vol.$1 ').replace(/제? ?(\d+) ?권/g, ' vol.$1 ').replace(/第 ?(\d+) ?[部季]/g, ' season $1 ')
    .replace(/(\d+)\.? ?(?:bolum)(?![\p{L}])/gu, ' ch.$1 ').replace(/(\d+)\. ?(?:cilt)(?![\p{L}])/gu, ' vol.$1 ').replace(/(\d+)\. ?(?:sezon)(?![\p{L}])/gu, ' season $1 ')
    .replace(AR_ORD, (_, w: string, o: string) => `${w} ${ORD.indexOf(o) + 1}`)
    .replace(EN_ORD, (_, w: string) => `part ${EN_NUM.indexOf(w) + 1}`)
    .replace(CH, 'ch.').replace(VOL, 'vol.').replace(SEASON, 'season ').replace(PART, 'part ');
  // («Chapter 1» inside a chapter's own name, «027: Part 2: Chapter 1», is not its number.)
  if (!/^[\s[(#]*\d/.test(s)) s = s.replace(CH_EN, 'ch.');
  s = s.replace(EXTRA, ' extra ').replace(/\((\d) ?\/ ?(\d)\)/g, (all, a: string, b: string) => (Number(a) <= Number(b) && a !== '0' ? ` part ${a} ` : all));
  // («الجزء الثاني الفصل 5»: a part named before the chapter is a division of the story, like a season.)
  s = s.replace(/\bpart\.? *(\d+|[ivx]+)\b(?=.*\bch\.\d)/, 'season $1');
  return s.replace(/\s+/g, ' ').trim();
}
/** 前編・中編・後編, «(上)», «(下)»: 1, 2 for the middle, 3 for the last (2 when there is no middle). */
const HALVES = /[(\s話话回章]?([前中後后])[編篇编半](?=[\s)]|$)|[(\s]([上中下])[)]?$/;
const half = (name: string): [string, string] | null => { const m = HALVES.exec(name.normalize('NFKC').trim()); if (!m) return null; const w = m[1] ?? m[2]; return ['前上'.includes(w) ? 'a' : w === '中' ? 'b' : 'c', name.normalize('NFKC').trim().replace(HALVES, '')]; };

/* ---------- a chapter's own name ---------- */
const D = '[\\d٠-٩０-９]', NUMB = `${D}+(?:[.,-]${D}+)?[a-z]?`;
const LEAD = new RegExp(`^(?:[\\s:：.,،|~–—_-]+|[\\[(（【]?\\s*(?:v(?:ol(?:ume)?)?|s(?:eason)?|tome?|tomo|volumen|cilt|jilid|том|сезон|المجلد|مجلد|الموسم|الجزء|시즌)\\.?\\s*${NUMB}\\s*[\\])）】]?|(?:ch(?:ap(?:ter|itre)?)?|ep(?:isode)?|cap(?:[ií]tulo|itolo)?|kapitel|b[oö]l[uü]m|ch[uư][oơ]ng|bab|глава|الفصل|فصل|الحلقة|ตอนที่|part|pt)\\.?\\s*[#:]?\\s*${NUMB}(?![\\p{L}])|第\\s*[\\d０-９〇零一二三四五六七八九十百]+\\s*[話话回章巻卷部季]|제?\\s*${D}+\\s*[화권회]|#?\\s*${NUMB}(?=\\s*(?:$|[\\s:：.,،|–—\\])-]))|[\\])）】])`, 'iu');
/** What the chapter is called, without its numbers; undefined when it has no name of its own. */
function ownTitle(name: string, title: string): string | undefined {
  let s = readTitle(name).base; const t = title.trim(); if (t.length > 2 && s.toLowerCase().startsWith(t.toLowerCase())) s = s.slice(t.length);
  for (let i = 0; i < 8; i++) { const m = LEAD.exec(s); if (!m) break; s = s.slice(m[0].length); }
  s = s.replace(/[\s:：–—-]*[[(]?v\d[\])]?$/i, '').replace(HALVES, '').trim().replace(/^[([「『]\s*([^()[\]「」『』]*)\s*[)\]」』]$/, '$1').trim();
  return /\p{L}/u.test(s) ? s : undefined;
}

/* ---------- one upload, read ---------- */
/** What a name says alone: the slow half of the work, done once for each upload (a table is made again whenever another
 *  source answers). */
interface NameFacts { title: string; plain: string; half: [string, string] | null; edition?: EditionId; own?: string }
const FACTS = new WeakMap<EngineChapter, NameFacts>();
function factsOf(c: EngineChapter, title: string, folded: string): NameFacts {
  const had = FACTS.get(c); if (had && had.title === title) return had;
  const own = ownTitle(c.name, title), edition = readTitle(c.name).edition;
  const f: NameFacts = { title, plain: plain(c.name, folded), half: half(c.name), ...(edition ? { edition } : {}), ...(own ? { own } : {}) }; FACTS.set(c, f); return f;
}
interface Read {
  list: number; stream: string; name: string; plain: string; slug: string; generic: boolean;
  volume?: string; /** The whole number, a tenth or letter after it (12.1, 12a), and a part said in words. */ n: number | null; d: number | null; part: number | null;
  /** The number as it stands, when it is neither (12.55). */ exact: number | null;
  from: ChapterNumbering['how']; /** Where it stands when it has no number: the chapter it follows, the exact place, the volume there. */ after: number | null; at: number; atVolume?: string;
  extra: boolean; wholeVolume: boolean; range?: [number, number]; release: Release; isPart?: boolean;
}
const GENERIC = new Set('extra|extras|special|specials|omake|bonus|side|story|stories|afterword|interlude|chapter|ch|vol|volume|notice|announcement|the|a|and|of|part|season|mini|short|القادم|تنويه|اعلان'.split('|'));
const slugOf = (s: string): string => s.replace(/[^\p{L}\p{N}\p{M}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60);
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const FILLER = /\b(?:complete|completed|full|end|fin|fixed|digital|hq|raw)\b|كامل|مكتمل|完/g;

function readList(list: SourceList, li: number): Read[] {
  const title = list.title ?? '', folded = fold(readTitle(title).base); const chapters = list.chapters;
  const facts = chapters.map((c) => factsOf(c, title, folded)); let names = facts.map((f) => f.plain);
  // 前編・後編: the last is the second part unless a middle one exists.
  const halves = facts.map((f) => f.half); const middles = new Set(halves.filter((x) => x?.[0] === 'b').map((x) => x![1]));
  names = names.map((n, i) => { const x = halves[i]; return x ? `${n} part ${x[0] === 'a' ? 1 : x[0] === 'b' ? 2 : middles.has(x[1]) ? 3 : 2}` : n; });
  // «12 v2» is a second version, unless the list writes its volumes that way.
  const tags = names.map((n) => VERSION.exec(n)); const versions = tags.filter(Boolean).length <= names.length / 2 || new Set(tags.map((m) => m?.[1])).size === 1;
  const version = tags.map((m) => (versions && m ? Number(m[1]) : undefined));
  if (versions) names = names.map((n, i) => (tags[i] ? n.replace(VERSION, ' ').trim() : n));
  // «Ch.191-200» holds them all; «1-1, 1-2» are parts.
  const dashes = names.map((n) => /(?:^|ch\.|\s)(\d+) ?[-~–] ?(\d+)(?![\d.])/.exec(n)); const firsts = new Map<string, Set<string>>();
  for (const m of dashes) if (m) firsts.set(m[1], (firsts.get(m[1]) ?? new Set()).add(m[2]));
  const ranges = dashes.map((m): [number, number] | undefined => (m && Number(m[2]) > Number(m[1]) && (firsts.get(m[1])?.size ?? 0) === 1 && !/^0/.test(m[2]) ? [Number(m[1]), Number(m[2])] : undefined));

  // The list read as the recogniser wants it, from the newest: turned round when it comes the other way.
  const raw = chapters.map((c, i) => { const p = parseName(names[i].replace(/\b(?:vol\.|season )\d+(?:\.\d+)?/g, ' ')); return typeof c.number === 'number' && c.number > -1 ? c.number : p?.value ?? null; });
  let up = 0, down = 0; for (let i = 1; i < raw.length; i++) { const a = raw[i - 1], b = raw[i]; if (a == null || b == null) continue; if (b > a) up++; else if (b < a) down++; }
  const order = chapters.map((_, i) => i); if (up > down) order.reverse();
  const read: ChapterNumbering[] = new Array(chapters.length);
  // (Each language apart: the list of one says nothing about the numbers of another.)
  const byLang = new Map<string, number[]>(); for (const i of order) { const l = langTag(chapters[i].lang ?? list.lang); const g = byLang.get(l); if (g) g.push(i); else byLang.set(l, [i]); }
  for (const idx of byLang.values()) parseChapterNumbers('', idx.map((i) => ({ name: names[i], number: chapters[i].number, volume: chapters[i].volume ? String(chapters[i].volume).trim() : null }))).forEach((r, k) => { read[idx[k]] = r; });

  const ids = new Map<string, number>(); for (const c of chapters) for (const u of c.url.match(UUID)?.slice(-1) ?? []) ids.set(u.toLowerCase(), (ids.get(u.toLowerCase()) ?? 0) + 1);
  const taken = new Set(read.filter((r, i) => r.chapter && (r.how === 'source' || r.how === 'name') && !bonus.test(names[i])).map((r) => Math.floor(toDouble(r.chapter!))));
  const out: Read[] = [];
  chapters.forEach((c, i) => {
    const r = read[i], name = names[i], lang = langTag(c.lang ?? list.lang), groups = splitGroups(c.scanlator), marked = facts[i].edition;
    const edition = list.edition && list.edition !== 'main' ? list.edition : marked === 'colour' || marked === 'fan-colour' ? marked : 'main';
    const uuid = c.url.match(UUID)?.slice(-1)[0]?.toLowerCase(); const own = facts[i].own;
    const release: Release = { id: `${list.sourceId}|${c.url}`, lang, groups, edition, access: c.access ?? 'open', places: [{ sourceId: list.sourceId, url: c.url, access: c.access ?? 'open' }], covers: 'whole',
      ...(c.pages ? { pages: c.pages } : {}), ...(c.at ? { at: c.at } : {}), ...(version[i] && version[i]! > 1 ? { version: version[i] } : {}), ...(own ? { title: own } : {}), ...(uuid && ids.get(uuid) === 1 ? { upstream: uuid } : {}) };
    const bare = slugOf(name.replace(/\b(?:vol(?:ume)?\.?|season) ?\d+(?:\.\d+)?/g, ' ').replace(/\bch\. ?\d+(?:\.\d+)?[a-z]?/g, ' '));
    const volume = r.volume ?? undefined; const base: Read = { list: li, stream: [list.sourceId, lang, groupKey(groups), edition].join('|'), name: c.name, plain: name, slug: bare, generic: bare.split('-').every((w) => GENERIC.has(w)),
      ...(volume ? { volume } : {}), n: null, d: null, part: null, exact: null, from: r.how, after: null, at: 1e6, extra: bonus.test(name), wholeVolume: false, release };
    out.push(base);
    if (ranges[i] && !(typeof c.number === 'number' && c.number % 1)) { base.range = ranges[i]; return; }
    // Nothing but the volume in the name (a source often gives such a one the volume's number as its own).
    const rest = name.replace(/\b(?:vol(?:ume)?|season)\b[^a-z0-9]? *\d+(?:\.\d+)?|\bv\.?\d+\b/g, '').replace(FILLER, '').replace(/[^\p{L}\p{N}]+/gu, '');
    if (volume && !rest && !/\bseason\b/.test(name) && (r.chapter == null || r.how === 'filled' || r.how === 'between' || r.chapter === volume)) { base.wholeVolume = true; return; }
    if (r.chapter == null) return;
    const value = toDouble(r.chapter);
    if (r.how === 'between') { base.after = Math.floor(value); base.at = value; return; }
    const letter = /[a-z]$/.exec(r.chapter)?.[0]; const num = letter ? Number(r.chapter.slice(0, -1)) : value; const whole = Math.floor(num);
    // «Side Story 3» counts its own: not chapter 3 when there is one, nor when it is far from the others.
    if (base.extra && r.how === 'name' && /(?:extra|special|omake|bonus|side ?story|interlude)s?(?: ch\.| #| no\.?)? ?\d+$/.test(name.replace(/[\s:.-]+$/, '').replace(/( ?[:–-] .*)$/, '')) && !/\d.*(?:extra|special|omake|bonus|side ?story|interlude)/.test(name) && (taken.has(whole) || !taken.has(whole - 1))) { base.slug = slugOf(name); base.generic = false; return; }
    // «12 extra»: named after chapter 12, not a number of its own.
    if (r.how === 'name' && [0.97, 0.98, 0.99].some((x) => Math.abs(num - whole - x) < 1e-6) && base.extra) { base.after = whole; base.at = whole + 0.55; return; }
    base.n = whole;
    const tenth = Math.round((num - whole) * 1000) / 100;
    if (letter) { base.d = letter.charCodeAt(0) - 96; if (tenth) { base.exact = num; base.d = null; } }
    else if (tenth && Number.isInteger(tenth)) base.d = tenth;
    else if (tenth) base.exact = num;
    // A part said in words, also beside a number the source gave (12 or 12.2 for «Chapter 12 Part 2»).
    const said = /\bpart\.? *(\d+|[ivx]+)\b/.exec(name) ? parseName(name.replace(/\b(?:vol\.|season )\d+(?:\.\d+)?/g, ' ')) : null;
    if (said?.letter && Math.floor(said.value) === whole && (r.how === 'source' || r.how === 'name')) { base.part = said.letter.charCodeAt(0) - 96; if (said.value % 1) { base.exact = said.value; } base.d = null; }
  });
  // Without a number: after the newest of the older ones (the made-up place when there is one), else before the first.
  for (const idx of byLang.values()) idx.forEach((i, k) => {
    const x = out[i]; if (x.n != null || x.range || x.wholeVolume) return;
    const near = (from: number, step: 1 | -1): Read | undefined => { for (let j = from; j >= 0 && j < idx.length; j += step) if (out[idx[j]].n != null) return out[idx[j]]; return undefined; };
    const older = near(k + 1, 1), newer = older ? undefined : near(k - 1, -1); const o = older ?? newer; if (!o) return;
    x.atVolume = o.volume; if (x.after != null) return;
    x.after = older ? o.n! : o.n! - 1; x.at = older ? o.n! + (o.d ? o.d / 10 + 0.05 : 0.55) : o.n! - 0.45;
  });
  return out;
}

/* ---------- from uploads to rows ---------- */
/** Where the longest run of numbers that never go down stands in a list. */
function longestRise(a: readonly number[]): number[] {
  const tails: number[] = [], before: number[] = [];
  a.forEach((x, i) => { let lo = 0, hi = tails.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[tails[m]] <= x) lo = m + 1; else hi = m; } before[i] = lo ? tails[lo - 1] : -1; tails[lo] = i; });
  const out: number[] = []; for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = before[i]) out.push(i); return out.reverse();
}
const volNo = (v: string | undefined): number => { const n = v == null ? NaN : parseFloat(v); return Number.isFinite(n) ? n : NaN; };
const normVol = (v: string | undefined | null): string | undefined => { const s = (v ?? '').trim().toLowerCase(); if (!s || s === 'none' || s === 'null') return undefined; return /^\d/.test(s) ? s.replace(/^0+(?=\d)/, '') : s; };
const groupBy = <T>(xs: readonly T[], k: (x: T) => string): Map<string, T[]> => { const m = new Map<string, T[]>(); for (const x of xs) { const key = k(x), g = m.get(key); if (g) g.push(x); else m.set(key, [x]); } return m; };

/** Whether this list's numbers start again in every volume: two or more of them come back under another volume. */
function restarts(reads: readonly Read[]): boolean {
  const at = new Map<number, Set<string>>(); for (const r of reads) if (r.n != null && r.d == null && r.part == null && r.volume) at.set(r.n, (at.get(r.n) ?? new Set()).add(r.volume));
  const again = [...at.values()].filter((s) => s.size > 1).length; return again >= 2 || (at.get(1)?.size ?? 0) >= 3;
}

export function buildChapters(o: ChaptersIn): ChapterTable {
  const reads = o.lists.flatMap(readList);
  for (const r of reads) r.volume = normVol(r.volume);
  let outline = (o.outline ?? []).map((v) => ({ volume: normVol(v.volume), chapters: v.chapters }));

  /* ---- do the numbers start again in every volume? ---- */
  const lists = [...groupBy(reads, (r) => `${r.list}|${r.release.lang}`).values()]; const again = lists.filter(restarts);
  const distinct = (rs: readonly Read[]): number => new Set(rs.filter((r) => r.n != null).map((r) => `${r.volume}/${r.n}`)).size;
  const running = lists.filter((l) => !again.includes(l) && l.some((r) => r.volume && r.n != null && r.n > 1) && new Set(l.map((r) => r.volume).filter(Boolean)).size > 1);
  const resets = !!o.resets || (again.length > 0 && Math.max(...again.map(distinct)) >= Math.max(0, ...running.map(distinct)));
  if (resets) {
    // The chapters in order, volume by volume: a list that counts them through («45») is put beside them by place, only
    // when both count exactly as many.
    const known = new Map<string, Set<number>>(); const put = (v: string | undefined, n: number): void => { if (v && n >= 1) known.set(v, (known.get(v) ?? new Set()).add(n)); };
    for (const r of reads) if (r.n != null && r.d == null) put(r.volume, r.n);
    for (const v of outline) for (const c of v.chapters) if (/^\d+$/.test(c)) put(v.volume, Number(c));
    const seq = [...known.entries()].sort((a, b) => volNo(a[0]) - volNo(b[0])).flatMap(([v, ns]) => [...ns].sort((a, b) => a - b).map((n) => [v, n] as const));
    for (const l of lists) {
      if (again.includes(l) || l.some((r) => r.volume)) continue; const ns = new Set(l.filter((r) => r.n != null && r.n >= 1).map((r) => r.n!)); const top = Math.max(0, ...ns);
      if (top !== seq.length || ns.size < top * 0.9) continue;
      for (const r of l) if (r.n != null && r.n >= 1) [r.volume, r.n] = seq[r.n - 1];
    }
  }
  const scope = (r: Pick<Read, 'volume'>): string => (resets && r.volume ? `v${r.volume}/` : '');

  /* ---- volumes filled in: said by most, else by the catalogue, else by both neighbours ---- */
  const volumeOf = new Map<string, string>(), odd = new Set<string>();
  if (!resets) {
    for (const [k, rs] of groupBy(reads.filter((r) => r.n != null), (r) => String(r.n))) { const n = new Map<string, number>(); for (const r of rs) if (r.volume) n.set(r.volume, (n.get(r.volume) ?? 0) + 1); const top = [...n.entries()].sort((a, b) => b[1] - a[1])[0]; if (top) volumeOf.set(k, top[0]); }
    for (const v of outline) if (v.volume) for (const c of v.chapters) { const k = String(Math.floor(Number(c))); if (k !== 'NaN' && !volumeOf.has(k)) volumeOf.set(k, v.volume); }
    // (One slip is enough to put the newest chapter in volume 1: a volume that breaks the order of the others is not
    // believed, whoever says it.)
    const said = [...volumeOf.keys()].filter((k) => !Number.isNaN(volNo(volumeOf.get(k)))).sort((a, b) => Number(a) - Number(b)); const inOrder = new Set(longestRise(said.map((k) => volNo(volumeOf.get(k)))).map((i) => said[i]));
    for (const k of said) if (!inOrder.has(k)) { volumeOf.delete(k); odd.add(k); }
    if (odd.size) outline = outline.map((v) => (v.volume ? { ...v, chapters: v.chapters.filter((c) => !odd.has(String(Math.floor(Number(c))))) } : v));
    const ns = [...new Set(reads.map((r) => r.n).filter((n): n is number => n != null))].sort((a, b) => a - b); let last: string | undefined; const gap: number[] = [];
    for (const n of ns) { const v = volumeOf.get(String(n)); if (!v) { gap.push(n); continue; } if (v === last) for (const g of gap) volumeOf.set(String(g), v); gap.length = 0; last = v; }
  }

  /* ---- 12.1 and 12.2: the parts of 12, or extras after it? ---- */
  const split = new Set<string>(); const lone: Read[] = [];
  for (const [k, rs] of groupBy(reads.filter((r) => r.n != null), (r) => `${r.stream}¦${scope(r)}n:${r.n}`)) {
    const key = k.slice(k.indexOf('¦') + 1); for (const r of rs) if (r.part != null) { r.isPart = true; split.add(key); }
    const tenths = rs.filter((r) => r.d != null && r.part == null && !r.extra); if (!tenths.length) continue;
    const ds = new Set(tenths.map((r) => r.d!)); let run = 0; while (ds.has(run + 1)) run++;
    const whole = rs.filter((r) => r.d == null && r.part == null && r.exact == null); let parts = run >= 2 && !whole.length;
    if (run >= 2 && whole.length) {
      // Whole and tenths in one list: the same pages cut up when together they are about as many, else extras.
      const first = Array.from({ length: run }, (_, i) => tenths.find((r) => r.d === i + 1)?.release.pages); const total = whole[0].release.pages;
      parts = !!total && first.every(Boolean) && Math.abs(first.reduce<number>((a, b) => a + b!, 0) - total) <= Math.max(2, total * 0.12);
    }
    if (parts) { split.add(key); for (const r of tenths) if (r.d! <= run) { r.part = r.d; r.isPart = true; } } else if (!whole.length) lone.push(...tenths);
  }
  // One part alone (the next not out yet), where others are known to cut this chapter up.
  for (const r of lone) if (r.part == null && r.d! <= 4 && split.has(`${scope(r)}n:${r.n}`)) { r.part = r.d; r.isPart = true; }

  /* ---- rows ---- */
  const rows = new Map<string, ChapterRow>(); const loose = new Map<string, Release[]>(); const add = (row: ChapterRow, rel: Release): void => { const l = loose.get(row.key); if (l) l.push(rel); else loose.set(row.key, [rel]); };
  const rowAt = (key: ChapterKey, make: () => Omit<ChapterRow, 'key' | 'releases'>): ChapterRow => { let row = rows.get(key); if (!row) { row = { key, releases: [], ...make() }; rows.set(key, row); } return row; };
  const place = (volume: string | undefined, n: number): number => (resets ? (Number.isNaN(volNo(volume)) ? 1e6 : volNo(volume)) * 1e5 : 0) + n;
  const whole = reads.filter((r) => r.wholeVolume); const numbered = reads.filter((r) => r.n != null && !r.wholeVolume);
  // Every list has one chapter and no more: a one-shot, whatever each calls it («Oneshot», «Chapter 1», its own name).
  const single = lists.length > 0 && lists.every((l) => l.length === 1) && !whole.length && numbered.every((r) => r.n! <= 1 && r.d == null && r.part == null) && !reads.some((r) => r.range);
  const sole: number | null = single && (reads.some((r) => r.n == null) || new Set(numbered.map((r) => r.n)).size > 1) ? 1 : null;
  for (const r of reads) if (sole != null) r.n = sole; else if (r.n == null && !r.wholeVolume && !r.range && prologue.test(r.plain) && lists.find((l) => l.includes(r))!.every((x) => x.n == null) && numbered.length) r.n = 0;
  for (const r of reads) {
    if (r.wholeVolume) {
      // (Beside the volume's own numbered chapters in the same list it is something else: a cover, a word from the author.)
      const beside = numbered.some((x) => x.stream === r.stream && x.volume === r.volume);
      if (beside) { r.wholeVolume = false; r.slug = `vol-${r.volume}`; r.generic = false; r.after = Math.max(...numbered.filter((x) => x.stream === r.stream && x.volume === r.volume).map((x) => x.n!)); r.at = r.after + 0.55; } else continue;
    }
    if (r.range) { const [a, b] = r.range; const row = rowAt(`x:${scope(r)}${a}-${b}`, () => ({ number: null, order: place(r.volume, a) - 0.001, spans: [a, b], ...(r.volume ? { volume: r.volume } : {}) })); add(row, r.release); continue; }
    if (r.n == null) {
      const slug = r.slug || slugOf(r.plain) || slugOf(r.name) || 'chapter'; const volume = r.volume ?? (resets ? r.atVolume : undefined);
      const key = `x:${resets && volume ? `v${volume}/` : ''}${slug}${r.generic || !r.slug ? `~${r.after ?? 'end'}` : ''}`;
      const row = rowAt(key, () => ({ number: null, order: place(volume, r.at), ...(r.volume ? { volume: r.volume } : {}), ...(r.extra ? { extra: true } : {}) }));
      add(row, r.release); continue;
    }
    const volume = resets ? r.volume : volumeOf.get(String(r.n)) ?? (odd.has(String(r.n)) ? undefined : r.volume);
    if (r.isPart) {
      const key: ChapterKey = `${scope(r)}n:${r.exact ?? r.n}`; const row = rowAt(key, () => ({ number: r.exact ?? r.n, order: place(r.volume, r.exact ?? r.n!), ...(volume ? { volume } : {}) }));
      const pk = `${key}#${r.part}`; let part = row.parts?.find((x) => x.key === pk);
      if (!part) { part = { key: pk, number: row.number, part: r.part!, order: row.order + r.part! / 1000, releases: [], ...(volume ? { volume } : {}) }; (row.parts ??= []).push(part); }
      add(part, { ...r.release, covers: 'part' }); continue;
    }
    const value = r.exact ?? (r.d != null ? Math.round((r.n + r.d / 10) * 10) / 10 : r.n);
    const row = rowAt(`${scope(r)}n:${value}`, () => ({ number: value, order: place(r.volume, value), ...(volume ? { volume } : {}) }));
    if (r.extra) row.extra = true; add(row, r.release);
  }
  if (o.skeleton) for (const v of outline) for (const c of v.chapters) {
    const n = Number(c); if (!Number.isFinite(n) || c === '') continue; const sc = resets && v.volume ? `v${v.volume}/` : ''; const at = rows.get(`${sc}n:${Math.floor(n)}`);
    if (n % 1 && at?.parts?.some((p) => p.part === Math.round((n % 1) * 10))) continue;
    rowAt(`${sc}n:${n}`, () => ({ number: n, order: place(v.volume, n), ...(v.volume ? { volume: v.volume } : {}) }));
  }

  const nameOf = (rels: readonly Release[]): string | undefined => { for (const l of o.languages ?? []) { const hit = rels.find((r) => r.title && langMatch(r.lang, l) > 0); if (hit) return hit.title; } return rels.find((r) => r.title && r.lang === 'en')?.title ?? rels.find((r) => r.title && r.lang !== UNKNOWN)?.title ?? rels.find((r) => r.title)?.title; };
  const finish = (row: ChapterRow): ChapterRow => {
    row.releases = joinReleases(loose.get(row.key) ?? []); row.parts?.sort((a, b) => a.part! - b.part!).forEach(finish);
    const title = nameOf(row.releases) ?? row.parts?.map((p) => p.title).find(Boolean); if (title) row.title = title; return row;
  };
  const list = [...rows.values()].map(finish).sort((a, b) => a.order - b.order || (a.key < b.key ? -1 : 1));

  /* ---- whole volumes ---- */
  const volumes = [...groupBy(whole.filter((r) => r.wholeVolume), (r) => r.volume!)].map(([v, rs]): ChapterRow => {
    const held = [...numbered.filter((r) => r.volume === v || volumeOf.get(String(r.n)) === v).map((r) => r.n!), ...outline.filter((x) => x.volume === v).flatMap((x) => x.chapters.map((c) => Math.floor(Number(c))))].filter((n) => Number.isFinite(n));
    const spans: [number, number] | undefined = held.length ? [Math.min(...held), Math.max(...held)] : undefined;
    const row: ChapterRow = { key: `vol:${v}`, number: null, volume: v, order: volNo(v), releases: joinReleases(rs.map((r) => r.release)), ...(spans ? { spans } : {}) };
    const title = nameOf(row.releases); if (title) row.title = title; return row;
  }).sort((a, b) => a.order - b.order);
  return { rows: list, volumes, resets };
}
/** The same in small steps, for a work with thousands of uploads: the names are read a few milliseconds at a time, so
 *  the page keeps moving. Null when `signal` was aborted. */
export async function buildChaptersLater(o: ChaptersIn, signal?: AbortSignal, pause: () => Promise<void> = () => new Promise((r) => setTimeout(r, 0))): Promise<ChapterTable | null> {
  let t = Date.now();
  for (const l of o.lists) {
    const title = l.title ?? '', folded = fold(readTitle(title).base);
    for (const c of l.chapters) { factsOf(c, title, folded); if (Date.now() - t > 8) { await pause(); if (signal?.aborted) return null; t = Date.now(); } }
  }
  return signal?.aborted ? null : buildChapters(o);
}
/** The row that holds a chapter or a part of one. */
export const rowOf = (t: Pick<ChapterTable, 'rows' | 'volumes'>, key: ChapterKey): ChapterRow | undefined => t.rows.find((r) => r.key === key || r.parts?.some((p) => p.key === key)) ?? t.volumes.find((r) => r.key === key);
