// Bangumi, asked about one Japanese, Korean or Chinese comic by its own name: its volumes with the day each came out, their
// number in the trade and their covers, the magazine, and what readers wrote of it in Chinese. One question brings the
// series and its first volumes; a long series takes a few more, one after the other. (Texts and data there are readers'
// work, given under CC BY-SA: named in the licences.)
import type { Net } from '../anilist';
import { kept, makeCatalogue, queueOf } from './catalogue';
import { dayOf, marked } from './facts';
import { guessLang } from './lang';
import { byName, byNumber, homeMakers, homeTitle, homeTitles, nameKeysOf, sameMaker, tieOf, type Alone, type Known } from './moreTie';
import { forAdults, higher, ratingOfWords, youngOf } from './rated';
import { cleanSynopsis } from './synopsis';
import { normTitle, splitNames } from './titles';
import type { Lang, VolumeBook, WorkFacts } from './types';

const bangumi = makeCatalogue('Bangumi', 'https://api.bgm.tv', queueOf('Bangumi', 50, 2, 1)); const PAGE = 20, PAGES = 8;
interface Pair { k?: string; v?: string } interface Raw { id?: number; type?: number; platform?: string | null; series?: boolean; name?: string; name_cn?: string; date?: string | null; nsfw?: boolean; volumes?: number; eps?: number; summary?: string; images?: { large?: string; medium?: string; common?: string } | null; tags?: { name?: string; count?: number }[] | null; infobox?: { key?: string; value?: string | Pair[] }[] | null }
/** What is kept of an entry: a series, or one of its volumes. */
export interface BgEntry { id: number; name: string; cn?: string; also: string[]; book: boolean; novel: boolean; series: boolean; sold?: string; from?: string; to?: string; adult?: boolean; volumes?: number; chapters?: number; text?: string; pic?: { small: string; big: string; full: string }; tags: string[]; makers: string[]; magazines: string[]; houses: string[]; isbn?: string; /** Its editions elsewhere. */ more: { lang: Lang; day?: string; isbn?: string }[] }

const TOLD: Record<string, Lang> = { 繁体中文: 'zh-Hant', 繁體中文: 'zh-Hant', 简体中文: 'zh-Hans', 簡體中文: 'zh-Hans', 英语: 'en', 英文: 'en', 日语: 'ja', 日文: 'ja', 韩语: 'ko', 韩文: 'ko' };
const isbnOf = (s: string | undefined): string | undefined => { const x = s?.replace(/[^\dXx]/g, '').toUpperCase() ?? ''; return /^(?:97[89]\d{10}|\d{9}[\dX])$/.test(x) ? x : undefined; };
const count = (s: string | undefined): number | undefined => { const n = Number(/^\s*(?:全|共)?\s*(\d{1,4})/.exec(s ?? '')?.[1]); return n > 0 ? n : undefined; };
/** «スピリッツ増刊イッキ(→月刊IKKI)→ヒバナ→ゲッサン», «코믹GT、comico»: one after the other, or side by side. */
export const manyIn = (s: string | undefined): string[] => [...new Set((s ?? '').replace(/[（(]\s*→([^)）]*)[)）]/g, '→$1').split(/\s*(?:→|、|，|,|\/|／|;|；|\n)\s*/).map((x) => x.replace(/\s*[（(][^)）]*[)）]\s*$/, '').trim()).filter((x) => x.length > 1 && !/^\|/.test(x) && x.length < 60))];
const field = (r: Raw, ...keys: string[]): string | undefined => { for (const k of keys) { const v = r.infobox?.find((f) => f.key === k)?.value, s = typeof v === 'string' ? v : v?.map((x) => x.v ?? '').filter(Boolean).join('、'); if (s?.trim()) return s.trim(); } return undefined; };
export function bgSmall(r: Raw): BgEntry | null {
  if (!r.id || (r.type !== undefined && r.type !== 1) || !r.name?.trim()) return null; const platform = r.platform ?? '', i = r.images, full = i?.large?.replace(/^http:/, 'https:');
  const also = r.infobox?.find((f) => f.key === '别名')?.value; const day = (...k: string[]): string | undefined => dayOf(field(r, ...k));
  const more = (r.infobox ?? []).flatMap((f): BgEntry['more'] => { if (!/^版本:/.test(f.key ?? '') || !Array.isArray(f.value)) return []; const at = (k: string): string | undefined => (f.value as Pair[]).find((x) => x.k === k)?.v, lang = TOLD[at('语言')?.trim() ?? '']; const d = dayOf(at('发售日')), n = isbnOf(at('ISBN')); return lang && (d || n) ? [{ lang, ...(d ? { day: d } : {}), ...(n ? { isbn: n } : {}) }] : []; });
  const makers = [...new Set((r.infobox ?? []).filter((f) => /^(?:作者|作画|原作|漫画家|脚本|插图|人物原案)$/.test(f.key ?? '')).flatMap((f) => (typeof f.value === 'string' ? [f.value] : (f.value ?? []).map((x) => x.v ?? ''))).flatMap((v) => { const p = splitNames(v.replace(/[（(][^)）]*[)）]/g, '、')); return [...p.names, ...p.alt]; }))];
  return {
    id: r.id, name: r.name.trim(), ...(r.name_cn?.trim() ? { cn: r.name_cn.trim() } : {}), also: (typeof also === 'string' ? [also] : (also ?? []).map((x) => x.v ?? '')).map((x) => x.trim()).filter(Boolean).slice(0, 12), book: platform === '漫画', novel: /小说/.test(platform), series: !!r.series,
    ...(dayOf(r.date ?? field(r, '发售日')) ? { sold: dayOf(r.date ?? field(r, '发售日')) } : {}), ...(day('开始', '连载开始') ? { from: day('开始', '连载开始') } : {}), ...(day('结束', '连载结束') ? { to: day('结束', '连载结束') } : {}), ...(r.nsfw ? { adult: true } : {}), ...(r.volumes || count(field(r, '册数')) ? { volumes: r.volumes || count(field(r, '册数')) } : {}), ...(r.eps || count(field(r, '话数')) ? { chapters: r.eps || count(field(r, '话数')) } : {}),
    ...(r.summary?.trim() ? { text: r.summary.trim() } : {}), ...(full ? { pic: { small: (i!.common ?? full).replace(/^http:/, 'https:'), big: (i!.medium ?? full).replace(/^http:/, 'https:'), full } } : {}), tags: (r.tags ?? []).filter((t) => (t.count ?? 0) > 2).map((t) => t.name ?? '').filter(Boolean).slice(0, 20), makers, magazines: manyIn(field(r, '连载杂志')), houses: manyIn(field(r, '出版社')), ...(isbnOf(field(r, 'ISBN')) ? { isbn: isbnOf(field(r, 'ISBN')) } : {}), more,
  };
}

/** «ドロヘドロ (12)», «BLUE 12», «… 第3巻», «… XIV»: which volume of `name` an entry is; null: none of them. (Marks and a kind in
 *  brackets are written on one and left out on the other: «陽あたり良好! », «…（漫画）».) */
const bareName = (s: string): string => s.replace(/\s*[（(【][^)）】]*[)）】]\s*$/, '').trim() || s; const ROMAN = /^(?=[IVX])(X{0,3})(IX|IV|V?I{0,3})$/;
const roman = (s: string): number => { const m = ROMAN.exec(s); return m ? m[1].length * 10 + ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'].indexOf(m[2]) : 0; };
export function volumeIn(entry: string, name: string): { v: string; roman?: boolean } | null {
  const e = entry.normalize('NFKC').trim(), m = /^(.+?)(?:\s*[([]\s*(?:第|vol\.?)?\s*(\d{1,3}(?:\.\d)?)\s*(?:巻|卷|권|集)?\s*[)\]]|\s*第\s*(\d{1,3})\s*(?:巻|卷|권|集)|\s+(?:vol\.?|volume)?\s*(\d{1,3}(?:\.\d)?)\s*(?:巻|卷|권|集)?|\s+\(?([IVX]{1,6})\)?)$/i.exec(e); if (!m) return null;
  const same = normTitle(m[1]) === normTitle(bareName(name.normalize('NFKC'))), r = m[5] ? roman(m[5]) : 0; return !same || (m[5] && !r) ? null : r ? { v: String(r), roman: true } : { v: String(Number(m[2] ?? m[3] ?? m[4])) };
}
const yearOf = (d: string | undefined): number | undefined => (d ? Number(d.slice(0, 4)) : undefined);
const candidate = (e: BgEntry): Parameters<typeof byName>[1] => ({ names: [e.name, e.cn, ...e.also], makers: e.makers, year: yearOf(e.from), sold: yearOf(e.sold), novel: e.novel, fan: e.tags.some((t) => /^(?:同人|同人志|同人誌)$/.test(t)), volumes: e.volumes, chapters: e.chapters });
/** What it has of a work: its entry, and those of its volumes. */
export interface BgFound { x: BgEntry | null; books: (BgEntry & { v: string })[] }
/** The series among the entries of an answer, never one volume of it. `numbers`: Wikidata's for it, which may be its anime's
 *  or its novel's. */
export function bgPick(l: readonly BgEntry[], k: Known, numbers: readonly number[] = []): BgEntry | null {
  const may = l.filter((e) => (e.series || !/[(（\s](?:\d{1,3}|[IVX]{1,6})[)）]?$/.test(e.name) || k.w.titles.some((t) => t.text.normalize('NFKC') === e.name.normalize('NFKC'))) && (e.book || (e.novel && k.w.format === 'novel')) && (numbers.includes(e.id) ? byNumber(k, candidate(e)) : byName(k, candidate(e)))); if (!may.length) return null; const mine = nameKeysOf(k.w.titles.filter((t) => t.kind === 'main').map((t) => t.text));
  const rank = (e: BgEntry): number => (numbers.includes(e.id) ? 8 : 0) + (e.series ? 4 : 0) + ([...nameKeysOf([e.name])].some((x) => mine.has(x)) ? 2 : 0) + (e.from && yearOf(e.from) === k.w.year ? 1 : 0); const best = [...may].sort((a, b) => rank(b) - rank(a) || (b.volumes ?? 0) - (a.volumes ?? 0));
  return best[0];
}
/** (Volumes counted «I, II, III» only where there is a first one: «… II» alone is the work that came after it.) */
const volumesOf = (l: readonly BgEntry[], x: BgEntry): BgFound['books'] => { const out = new Map<string, BgEntry & { v: string }>(), at = l.map((e) => (e.id === x.id || e.series || !e.book ? null : volumeIn(e.name, x.name))), first = at.some((a) => a?.roman && a.v === '1'); for (const [i, e] of l.entries()) { const a = at[i]; if (!a || (a.roman && !first)) continue; const { v } = a; if ((x.volumes && Number(v) > x.volumes + 1) || (e.makers.length && x.makers.length && !e.makers.some((a) => x.makers.some((b) => sameMaker(a, b))))) continue; const had = out.get(v); if (!had || (!had.sold && e.sold) || (had.sold && e.sold && e.sold < had.sold)) out.set(v, { ...e, text: undefined, tags: [], also: [], v }); } return [...out.values()]; };

const search = async (word: string, page: number, net?: Net): Promise<{ l: BgEntry[]; n: number }> => { const r = await bangumi.get<{ data?: Raw[] | null; total?: number }>('/v0/search/subjects', [['limit', PAGE], ['offset', page * PAGE]], net, undefined, { keyword: word, filter: { type: [1] } }); return { l: (r?.data ?? []).map(bgSmall).filter((x): x is BgEntry => !!x), n: r?.data?.length ?? 0 }; };
/** (Two who want it at once — the page and its row of covers — are one question; it is given up when both have gone.) */
const asking = new Map<string, { p: Promise<BgFound>; stop: AbortController; n: number }>();
function joined(key: string, signal: AbortSignal | undefined, run: (signal: AbortSignal) => Promise<BgFound>): Promise<BgFound> {
  let a = asking.get(key); if (!a) { const stop = new AbortController(), mine = { stop, n: 0, p: run(stop.signal).finally(() => { if (asking.get(key) === mine) asking.delete(key); }) }; asking.set(key, (a = mine)); }
  const at = a; at.n++; signal?.addEventListener('abort', () => { if (!--at.n) { at.stop.abort(); if (asking.get(key) === at) asking.delete(key); } }, { once: true }); return at.p;
}
/** `numbers`: known only sometimes, and only then it is found though its maker's name is not known as it is written there. */
export function bgOf(k: Known, numbers: readonly number[], net?: Net): Promise<BgFound> {
  const words = homeTitles(k).slice(0, 2), key = `bg:s:${tieOf(k.w)[0]}`, maker = homeMakers(k)[0]?.replace(/\s+/g, ''); if (!words.length) return Promise.resolve({ x: null, books: [] });
  return joined(key, net?.signal, (signal) => kept<BgFound>(key, k.w.status === 'finished' ? 30 : 10, async () => {
    // (The maker's name in the question brings the volumes of «MONSTER» before everything else that is called so.)
    const mine: Net = { ...net, signal }, all: BgEntry[] = []; let x: BgEntry | null = null, books: BgFound['books'] = [];
    for (const [at, w] of words.entries()) { const word = maker ? `${w} ${maker}` : w; if (x) break; for (let page = 0; page < PAGES; page++) {
      const { l, n } = await search(word, page, mine); const before = books.length; all.push(...l); if (!page) { x = bgPick(all, k, numbers); if (!x && at === words.length - 1) { for (const id of numbers.slice(0, 2)) { const e = await bangumi.get<Raw>(`/v0/subjects/${id}`, [], mine), s = e && bgSmall(e); if (s && bgPick([s], k, numbers)) { x = s; break; } } } if (!x) break; }
      // (A series that still runs has no count there: it is read on until a page brings nothing new.)
      const most = x!.volumes ?? (k.w.status === 'finished' ? k.w.volumes : undefined); books = volumesOf(all, x!); if (n < PAGE || !x!.series || (most && books.length >= most) || (page > 0 && books.length === before)) break;
    } }
    return { x, books };
  }));
}

/** Its words in the language they are in: readers there write Chinese, and copy the Japanese or Korean of the book. */
const story = (e: BgEntry): WorkFacts['synopses'] => { const text = cleanSynopsis(e.text); return text.length < 30 ? [] : [{ lang: guessLang(text, 'zh'), text, from: 'bg' }]; };
export function bgFacts(f: BgFound, k: Known): WorkFacts | null {
  const { x } = f; if (!x) return null; const words = x.tags, level = higher(x.adult ? 'erotica' : undefined, ratingOfWords(words)), adult = !!x.adult || f.books.some((b) => b.adult) || forAdults(level); const origin = k.w.origin ?? 'ja';
  const books: VolumeBook[] = [...(f.books.length || x.series ? [] : [{ ...x, v: '1' }]), ...f.books].flatMap((b) => [{ volume: b.v, lang: origin, ...(b.sold ? { day: b.sold } : {}), ...(b.isbn ? { isbn: b.isbn } : {}), from: 'bg' }, ...b.more.map((m) => ({ volume: b.v, ...m, from: 'bg' }))]).filter((b) => b.day || b.isbn);
  const { tags: _, ...out } = marked({
    from: 'bg', at: `bg:${x.id}`, tie: tieOf(k.w), full: true, ids: {}, titles: [{ text: bareName(x.name), lang: origin, kind: 'alt' as const, from: 'bg' }, ...(x.cn ? [{ text: x.cn, lang: 'zh', kind: 'alt' as const, from: 'bg' }] : [])],
    authors: x.makers, synopses: story(x), magazines: x.magazines, publishers: x.houses, began: x.from, ended: x.to, books, volumes: x.volumes, ...(adult ? { adult: true, rating: forAdults(level) ? level : 'erotica' as const } : {}),
  }, words);
  // (Its readers' tags are too many things to be this work's own; only what they say of its age counts.)
  const young = out.young ?? youngOf(words); return { ...out, ...(young ? { young } : {}) };
}

/** What moreVoices.ts asks it for: the one door into this file. */
export const BANGUMI: Alone = {
  id: 'bg', name: 'Bangumi', does: 'mgsDataBg',
  wants: (k, l, numbers) => !!homeTitle(k) && (!!homeMakers(k).length || !!numbers.length) && (l.days || l.magazine || l.house || !!l.story.length || l.names.some((n) => /^zh/.test(n))),
  ask: async (k, numbers, net) => { const f = await bgOf(k, numbers, net); return (now) => bgFacts(f, now); },
  covers: async (k, numbers, net) => { if (!homeTitle(k) || (!homeMakers(k).length && !numbers.length)) return []; const f = await bgOf(k, numbers, net); return f.books.flatMap((b) => (b.pic ? [{ volume: b.v, lang: k.w.origin ?? 'ja', ...b.pic, ...(b.adult || f.x?.adult ? { adult: true } : {}) }] : [])); },
};
