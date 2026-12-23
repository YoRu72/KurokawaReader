// The parts of a work that came out piece by piece: fans' series (one booklet for every fair), stories of a magazine that a
// book gathered later. A catalogue has one entry for the whole and lists the parts in its text («2. Her Name in English /
// Romaji (日本語); Magazine 2023-04»); an extension has every part as an entry of its own, each with a «chapter 1». So the
// name of a part is not another name of the whole: it says which place in it the entry has. Pure; works.ts and the pages
// use it.
import { normTitle, readTitle, sameAuthors, scriptOf } from './titles';
import type { Synopsis, Work } from './types';

/** One part as its catalogue lists it. `names`: in every script it is given in, the first one first. */
export interface Part { n: number; /** Which book, when the numbers begin again. */ book?: number; names: string[]; by?: string[]; /** The magazine or fair, and when. */ out?: string }

/* ---------- a list in a catalogue's text ---------- */
const ITEM = /^[^\p{L}\p{N}]*(?:(?:ch(?:apter)?|part|story|ep(?:isode)?)\.?\s*)?(\d{1,3})\s*[.):：]\)?\s*(\S.*)$/iu;
const BOOK = /^[^\p{L}\p{N}]*(?:vol(?:ume)?|book)\.?\s*(\d{1,2})\s*:?$/iu;
/** Where it came out, after the names: «; COMIC X-Eros #27», «; Comic Gaira Vol.09», «; Kakioroshi». */
const OUT = /;\s*([^;]{2,60})$/;
const BY = /\s+by\s+([^/|]{2,60})$/i, BY_BRACKET = /\s*\[([^\][]{2,60})\]\s*$/;
const TAIL = /\s*[(（]((?:[^()（）]|[(（][^()（）]*[)）])*)[)）][\s.]*$/;
const lettered = (s: string): boolean => /[\p{L}\p{N}]/u.test(s);
/** «Name / Its Romaji (日本語, Another)» as its names. */
function names(raw: string): string[] {
  const out: string[] = []; const add = (s: string): void => { const t = s.replace(/^[\s"“”'`*]+|[\s"“”'`*,.;]+$/g, '').trim(); if (lettered(t) && !out.some((x) => normTitle(x) === normTitle(t))) out.push(t); };
  let s = raw.trim(); const m = TAIL.exec(s);
  // (The bracket holds the name in another script or in words; a comma parts two of them only where the script changes.)
  if (m && m.index > 0) s = s.slice(0, m.index); else if (m) s = m[1];
  for (const p of s.split(/\s+[/|]\s+/)) add(p);
  if (m && m.index > 0) { const bits = m[1].split(/\s*[,、|]\s*/); let run = ''; for (const b of bits) { if (run && scriptOf(run) !== scriptOf(b)) { add(run); run = b; } else run = run ? `${run}, ${b}` : b; } add(run); }
  return out;
}
/** A line that tells what happens is no name. */
const tells = (s: string): boolean => (/[.!?…]$/.test(s) && s.split(/\s+/).length > 14) || s.length > 220;
/** The parts a text lists, in order; none when it lists none. Numbers have to run from 1. */
export function partsIn(text: string): Part[] {
  const out: Part[] = []; let book = 1, books = false, said = 0;
  for (const line of text.split('\n')) {
    const b = BOOK.exec(line); if (b) { book = Number(b[1]); books = true; continue; }
    const m = ITEM.exec(line); if (!m) continue; const n = Number(m[1]); const prev = out[out.length - 1];
    if (!prev ? n !== 1 : n !== prev.n + 1) { if (prev && n === 1 && out.length > 1) { if (!books || book === (prev.book ?? 1)) book = (prev.book ?? 1) + 1; } else if (!prev || n <= prev.n || n > prev.n + 6) continue; }
    let rest = m[2].trim(); if (tells(rest)) said++;
    const o = OUT.exec(rest); if (o) rest = rest.slice(0, o.index); const by = BY.exec(rest) ?? BY_BRACKET.exec(rest); if (by && by.index > 0) rest = rest.slice(0, by.index);
    const ns = names(rest); if (!ns.length) { out.push({ n, ...(book > 1 ? { book } : {}), names: [] }); continue; }
    out.push({ n, ...(book > 1 ? { book } : {}), names: ns, ...(by ? { by: by[1].split(/\s*[&,]\s*/) } : {}), ...(o ? { out: o[1].trim() } : {}) });
  }
  // (A story told in numbered lines, or one line that happens to begin with «1.»)
  return out.length < 2 || said * 2 >= out.length ? [] : out;
}
/** The text without its list of parts (and the line that announces it), for a page that shows the parts themselves. */
export function withoutParts(text: string): string {
  if (!partsIn(text).length) return text; const out: string[] = []; let cut = false;
  for (const line of text.split('\n')) {
    if (ITEM.test(line) || BOOK.test(line)) { if (!cut) { while (out.length && !lettered(out[out.length - 1])) out.pop(); if (/[:：]\W*$/u.test(out[out.length - 1] ?? '')) out.pop(); } cut = true; continue; }
    out.push(line);
  }
  return out.join('\n').replace(/\n\s*\n(?:\s*\n)+/g, '\n\n').trim();
}
/** The fullest list among a work's texts. */
export const partsOf = (synopses: readonly Pick<Synopsis, 'text'>[]): Part[] => synopses.map((s) => partsIn(s.text)).sort((a, b) => b.length - a.length)[0] ?? [];
export const partKey = (name: string): string => normTitle(readTitle(name).base);
const key = partKey;
/** Which part a name is; null when none, or when it is the whole's own name as well (a first part often has it). */
export function partNamed(parts: readonly Part[], name: string, whole: readonly string[] = []): Part | null { const k = key(name); if (!k || whole.some((w) => key(w) === k)) return null; const hits = parts.filter((p) => p.names.some((x) => key(x) === k)); return hits.length === 1 ? hits[0] : null; }

/* ---------- an entry that is one chapter ---------- */
const DAI = ['', 'ichi', 'ni', 'san', 'yon', 'go', 'roku', 'nana', 'hachi', 'kyuu', 'juu'], HAN = '〇一二三四五六七八九十';
/** «Name Ch. 5», «Name [cap 5]», «Name 第5話», «이름 제5화», «Name Dai Go Wa», «الاسم الفصل 5»: at the end of a name, not a run of them («Ch. 1-5»). */
const ONE = /[\s:：,–—-]*[[(（【]?\s*(?:(?<![\p{L}\p{N}])(?:ch(?:ap(?:ter|itre)?)?|cap(?:[ií]tulo)?|kapitel|bab|глава|الفصل)\.?\s*#?(\d{1,4})|第\s*(\d{1,4}|[一二三四五六七八九十])\s*[話话回章]|제\s*(\d{1,4})\s*[화회장]|(?<![\p{L}\p{N}])dai[ -]?(\d{1,4}|ichi|ni|san|yon|go|roku|nana|hachi|kyuu|juu)[ -]?wa(?![\p{L}\p{N}]))\s*[\])）】]?(?=\s*(?:$|[|[(（【]))/giu;
const OUTLET = /\s*[(（][^()（）]{2,40}(?:\bvol\.?|#|\bno\.?|第)\s*\d+\s*(?:号|號|巻|卷)?\s*[)）]/giu;
/** Still numbers of books or chapters in it («ch. 1 + ch. 2», «Vol. 2 Ch. 3»): not one chapter of the whole that can be told. */
const MORE = /(?<![\p{L}\p{N}])(?:ch(?:ap(?:ter)?)?|cap|vol(?:ume)?)\.?\s*\d|第\s*\d+\s*[話话回章巻卷]/iu;
/** A site for fans' work lists every chapter as an entry of its own: which one it is, and the title without it. */
export function oneChapter(title: string): { n: number; title: string } | null {
  let n = 0, two = false; const rest = title.replace(ONE, (_, ...g: (string | undefined)[]) => {
    const w = (g[0] ?? g[1] ?? g[2] ?? g[3] ?? '').toLowerCase(), x = /^\d/.test(w) ? Number(w) : DAI.includes(w) ? DAI.indexOf(w) : Math.max(0, HAN.indexOf(w)); if (n && x !== n) two = true; n = x; return ' ';
  });
  // («… Ch. 2 (Isekai Rakuten Vol. 18)»: the magazine it came out in.)
  const bare = rest.replace(OUTLET, ' ').replace(/\s+/g, ' ').trim(); return n > 0 && !two && !MORE.test(bare) && normTitle(readTitle(bare).base).length > 2 ? { n, title: bare } : null;
}

/* ---------- «Name», «Name 2», «Name 総集編» ---------- */
const CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩', HALVES: Record<string, number> = { 前編: 1, 前篇: 1, 上: 1, zenpen: 1, 中編: 2, 中: 2, chuuhen: 2, 後編: 9, 后篇: 9, 後篇: 9, 下: 9, kouhen: 9 };
const NUMBER = /^(.*?[^\s\d.,:~〜～–—-])[\s:：,–—-]*(?:(?:#|no\.?|vol(?:ume)?\.?|part|ch(?:apter)?\.?|sono|その|第)\s*)?(\d{1,2}|[①-⑩]|前[編篇]|中[編篇]?|[後后][編篇]|上|下|zenpen|chuuhen|kouhen)(?:\s*(?:話|巻|卷|編|部))?\s*(?:[~〜～:：-]\s*.+)?$/iu;
const GATHERED = /[\s:：,/–—~〜～-]*(?:sou ?shuu?[ -]?hen(?: ?bon)?|総集[編篇]本?|总集[編编篇]|總集[編篇]|合集|omnibus|compilation|complete collection)\s*[~〜～!！]*$/iu;
export interface InSeries { /** The series' name as compared, and as written. */ key: string; name: string; /** Which part. */ n?: number; /** Several parts in one book. */ gathered?: boolean }
/** Which series a title says it is part of. */
export function inSeries(title: string): InSeries | null {
  const t = readTitle(title).base.normalize('NFKC'); const g = GATHERED.exec(t);
  if (g && g.index > 1) { const name = t.slice(0, g.index).trim(); return { key: normTitle(name), name, gathered: true }; }
  const m = NUMBER.exec(t); if (!m) return null; const w = m[2]; const n = /^\d/.test(w) ? Number(w) : CIRCLED.includes(w) ? CIRCLED.indexOf(w) + 1 : HALVES[w.toLowerCase()] ?? 0;
  const name = m[1].trim(); return n > 0 && normTitle(name).length > 2 ? { key: normTitle(name), name, n } : null;
}

/** Works shown as one card, each still a work of its own (its chapters, its place read, its tracking). */
export interface Shelf { key: string; name: string; parts: { n: number; works: Work[] }[]; gathered: Work[]; /** The entry that is the whole of it, when a catalogue has one. */ whole?: Work }
const short = (w: Work): boolean => w.format === 'oneshot' || (w.format !== 'novel' && (w.doujinshi === true || w.adult) && (w.chapters ?? 1) <= 2);
/** The series among these works: the same people, the same name, numbers. A long running manga and its sequel are none. */
export function shelve(works: readonly Work[]): Shelf[] {
  const by = new Map<string, { w: Work; s: InSeries | null; name: string }[]>(); const put = (k: string, x: { w: Work; s: InSeries | null; name: string }): void => { const l = by.get(k); if (!l) by.set(k, [x]); else if (!l.some((y) => y.w === x.w)) l.push(x); };
  for (const w of works) { if (w.format === 'novel') continue; for (const t of w.titles) { const s = inSeries(t.text); if (s && (s.gathered || short(w))) put(s.key, { w, s, name: s.name }); } }
  for (const w of works) if (w.format !== 'novel') for (const t of w.titles) { const k = key(t.text); if (by.has(k)) put(k, { w, s: null, name: t.text }); }
  const out: Shelf[] = [], used = new Set<Work>();
  for (const [k, l] of [...by].sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1))) {
    const mine = l.filter((x) => !used.has(x.w)); const seed = mine.find((x) => x.s) ?? mine[0]; if (!seed) continue;
    const us = mine.filter((x) => x === seed || sameAuthors(x.w.authors, seed.w.authors) === 'same'); if (us.length < 2) continue;
    const parts = new Map<number, Work[]>(); const gathered: Work[] = []; let whole: Work | undefined;
    for (const x of us) { if (x.s?.gathered) gathered.push(x.w); else if (x.s?.n) { const p = parts.get(x.s.n); if (p) p.push(x.w); else parts.set(x.s.n, [x.w]); } else if (short(x.w) && !parts.has(1)) parts.set(1, [x.w]); else whole ??= x.w; }
    if (parts.size + gathered.length + Number(!!whole) < 2) continue; for (const x of us) used.add(x.w);
    out.push({ key: k, name: seed.name, parts: [...parts].sort((a, b) => a[0] - b[0]).map(([n, works]) => ({ n, works })), gathered, ...(whole ? { whole } : {}) });
  }
  return out;
}
/** For every part of a book of stories, the work that is that story on its own: same name, same people. */
export function tieParts(whole: Work, works: readonly Work[]): { part: Part; work?: Work }[] {
  const parts = partsOf(whole.synopses), mains = whole.titles.filter((t) => t.kind === 'main').map((t) => t.text);
  return parts.map((part) => { const who = part.by ?? whole.authors; const hit = works.filter((w) => w !== whole && w.key !== whole.key && w.format !== 'novel' && (w.chapters ?? 1) <= 2 && sameAuthors(w.authors, who) === 'same' && w.titles.some((t) => t.kind === 'main' && partNamed([part], t.text, mains) !== null)); return hit.length === 1 ? { part, work: hit[0] } : { part }; });
}
