// Series: books of one story in numbered volumes, told from their titles — "Mushoku Tensei Vol. 15",
// "الجزء الثالث", "第3巻", a bare "Name 7" — so the book page can show the other volumes and the reader can
// offer the next one when a book ends.
import type { Book } from './db';

export interface SeriesPart { key: string; name: string; index: number }

const ROMAN: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12, xiii: 13, xiv: 14, xv: 15, xvi: 16, xvii: 17, xviii: 18, xix: 19, xx: 20 };
const EN = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const AR_UNITS: [RegExp, number][] = [[/^(?:[أاإآ]ول[ىي]?|واحده?|حادي[ةه]?)$/, 1], [/^ثان(?:ي[ةه]?|ى)$/, 2], [/^ثالث[ةه]?$/, 3], [/^رابع[ةه]?$/, 4], [/^خامس[ةه]?$/, 5], [/^سادس[ةه]?$/, 6], [/^سابع[ةه]?$/, 7], [/^ثامن[ةه]?$/, 8], [/^تاسع[ةه]?$/, 9], [/^عاشر[ةه]?$/, 10]];
const AR_TENS: [RegExp, number][] = [[/^عشر(?:ون|ين)$/, 20], [/^ثلاث(?:ون|ين)$/, 30], [/^[أا]ربع(?:ون|ين)$/, 40], [/^خمس(?:ون|ين)$/, 50], [/^ست(?:ون|ين)$/, 60], [/^سبع(?:ون|ين)$/, 70], [/^ثمان(?:ون|ين)$/, 80], [/^تسع(?:ون|ين)$/, 90]];
const CJK: Record<string, number> = { 〇: 0, 零: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
/** The number a volume's mark carries — digits, Roman, English words, Arabic ordinals («الثاني عشر», «الحادي والعشرون»),
 *  Chinese numerals, 上/中/下 — or null. */
function num(s: string): number | null {
  const d = s.trim().toLowerCase();
  if (/^\d+(\.\d+)?$/.test(d)) return Number(d);
  if (d in ROMAN) return ROMAN[d];
  if (EN.includes(d)) return EN.indexOf(d);
  if (/^[上前]/.test(d)) return 1; if (/^中/.test(d)) return 1.5; if (/^[下後后]/.test(d)) return 2;
  if (/^[〇零一二三四五六七八九十百]+$/.test(d)) { let sum = 0, n = 0; for (const c of d) { if (c === '十' || c === '百') { sum += (n || 1) * (c === '十' ? 10 : 100); n = 0; } else n = n * 10 + CJK[c]; } return sum + n; }
  let sum = 0, some = false;
  for (const w of d.split(/\s+/)) {
    const bare = w.replace(/^و/, '').replace(/^ال/, '');
    const hit = [...AR_UNITS, ...AR_TENS].find(([re]) => re.test(bare)) ?? AR_UNITS.find(([re]) => re.test(w.replace(/^ال/, '')));
    if (hit) sum += hit[1]; else if (/^عشره?ة?$/.test(bare)) sum += 10; else return null;
    some = true;
  }
  return some ? sum : null;
}
const clean = (s: string) => s.replace(/[\s:：,،\-–—_|/·.#([{«]+$/u, '').replace(/^[\s:：,،\-–—_|/·.)\]}»]+/u, '').trim();
const keyOf = (s: string) => s.toLowerCase().replace(/[ً-ْٰـ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** The key two spellings of a name meet at: hamza, ى and ة, accents, a first «the». */
const foldOf = (s: string) => keyOf(s.normalize('NFKD').replace(/\p{M}+/gu, '').normalize('NFKC')).replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/^the (?=.)/, '');

const D = String.raw`\d{1,3}(?:\.\d{1,2})?(?![\d.]*\d)`;
const AR_WORD = String.raw`[أاإآ]ول[ىي]?|حادي[ةه]?|ثان(?:ي[ةه]?|ى)|ثالث[ةه]?|رابع[ةه]?|خامس[ةه]?|سادس[ةه]?|سابع[ةه]?|ثامن[ةه]?|تاسع[ةه]?|عاشر[ةه]?|(?:عشر|ثلاث|[أا]ربع|خمس|ست|سبع|ثمان|تسع)(?:ون|ين)`;
const AR_NUM = String.raw`${D}|ال(?:${AR_WORD})(?:\s+عشر[ةه]?|\s+وال(?:عشر|ثلاث|[أا]ربع|خمس|ست|سبع|ثمان|تسع)(?:ون|ين))?(?!\p{L})`;
/** What may stand before a mark, its group «before» (Safari before 16.4 cannot look behind: one such pattern among the library's own, and the app does not open there). */
const APART = String.raw`(?<before>^|[^\p{L}\p{N}])`, NO_LETTER = String.raw`(?<before>^|[^\p{L}])`;
/** A number with a word that says «volume», wherever it stands in the title. The surest first. */
const MARKED: RegExp[] = [
  new RegExp(String.raw`${APART}(?:volume|vol|tome|tomo|band|bd)\s*[.\-#:]*\s*(${D}|[ivx]+(?![\p{L}\p{N}])|(?:${EN.join('|')})(?!\p{L}))`, 'iu'),
  new RegExp(String.raw`${NO_LETTER}(?:ال)?(?:مجلد|جزء)\s*(?:رقم)?\s*[(\-:.]*\s*(${AR_NUM})`, 'u'),
  new RegExp(String.raw`${NO_LETTER}(?:مج|ج)ـ*\s*[.\-/]?\s*(${D})`, 'u'),
  /第?\s*(\d{1,3}(?:\.\d)?)\s*(?:巻|卷|권|冊|册)/u,
  /第\s*([〇零一二三四五六七八九十百]+)\s*(?:巻|卷|冊|册)/u,
  /(?<before>[\s(\p{L}])(?:([上中下])(?:巻|卷|冊|册)|([前中後后])[編篇编])/u,
  new RegExp(String.raw`${APART}[vt]\.?\s*(${D})(?!\p{L})`, 'iu'),
  new RegExp(String.raw`${APART}(?:book|part|episode|season|ep|no)\s*[.\-#:]*\s*(${D}|[ivx]+(?![\p{L}\p{N}])|(?:${EN.join('|')})(?!\p{L}))`, 'iu'),
  new RegExp(String.raw`${NO_LETTER}(?:(?:ال)?(?:حلق[ةه]|كتاب|قسم)|م\.?|ح)\s*[(\-:.]*\s*(${AR_NUM})`, 'u'),
  /第?\s*(\d{1,3})\s*(?:集|部)|第\s*([〇零一二三四五六七八九十百]+)\s*(?:集|部)/u,
  new RegExp(String.raw`#\s*(${D})`, 'u'),
];
/** A bare number at the end: "Title 7", "Title - 7", "Title (3)", "Title [03]", «上». (Not a year.) */
const ENDS: RegExp[] = [
  new RegExp(String.raw`^(.+?)\s*[(\[]\s*(${D})\s*[)\]]\s*$`, 'u'),
  new RegExp(String.raw`^(.+?)[\s\-–—:：#]+(${D})$`, 'u'),
  /^(.+?)[\s(]+([上中下])\)?$/u,
];
/** A number that is a volume's only when the library has others like it: "02. Title", "Title 2 The Second", «題2 副題». */
const LOOSE: { re: RegExp; name: number; n: number; ok?: (name: string, n: number) => boolean }[] = [
  { re: /^[([]?(\d{1,3})[)\]]?\s*[.\-–—:)\]]\s*(.{2,})$/u, name: 2, n: 1 },
  { re: /^(\d{1,2})\s+(.{2,})$/u, name: 2, n: 1, ok: (name, n) => n <= 60 && /\S\s+\S/.test(name) },
  { re: /^(.{2,}?)[\s\-–—#]+(\d{1,3}(?:\.\d)?)(?=[\s:：\-–—(\[~])/u, name: 1, n: 2, ok: (name) => name.replace(/[^\p{L}]/gu, '').length >= (/[^\u0000-\u024f]/.test(name) ? 3 : 6) },
  { re: /^(.*[\u0600-\u06ff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af])(\d{1,3})(?=$|[\s:：\-–—(\[~])/u, name: 1, n: 2, ok: (name) => name.replace(/[^\p{L}]/gu, '').length >= 3 },
];

/** Width and digits made one, a file's extension and underscores out. */
const tidy = (s: string) => s.normalize('NFKC').replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6F0))
  .replace(/\.(?:pdf|epub|cb[z7rt]|zip|docx?|txt|mobi|azw3?|fb2|html?|md)$/i, '').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim();
const part = (name: string, index: number | null): SeriesPart | null => { const n = clean(name); return index === null || index > 400 || n.length < 2 || !/\p{L}/u.test(n) ? null : { key: keyOf(n), name: n, index }; };
const memo = new Map<string, SeriesPart | null>();
/** The series and the volume a title says by itself, or null. */
export function seriesOf(title: string): SeriesPart | null {
  let r = memo.get(title); if (r !== undefined) return r;
  r = read(tidy(title)); if (memo.size > 20000) memo.clear(); memo.set(title, r);
  return r;
}
function read(tt: string): SeriesPart | null {
  for (const re of MARKED) {
    const m = re.exec(tt); if (!m) continue;
    const before = m.groups?.before, [one, two] = m.slice(before === undefined ? 1 : 2), index = num(one ?? two ?? ''); if (index === null) continue;
    // (The name before the mark; what comes after it is the volume's own. Nothing before: «المجلد الأول من …», "Vol. 1 - …".)
    const p = part(tt.slice(0, m.index + (before ?? '').length), index) ?? part(tt.slice(m.index + m[0].length).replace(/^[\s)\]\-–—:,،.]*(?:(?:من|of)\s+)?/iu, ''), index);
    if (p) return p;
  }
  // (What stands in brackets after a number is the edition's: "Title 3 [Digital]".)
  const bare = tt.replace(/(?:\s*[([][^()[\]]*\p{L}[^()[\]]*[)\]])+$/u, '');
  for (const s of bare && bare !== tt ? [tt, bare] : [tt]) for (const re of ENDS) { const m = re.exec(s); const p = m && part(m[1], num(m[2])); if (p && p.index > 0) return p; }
  return null;
}
const loose = (title: string): SeriesPart[] => { const tt = tidy(title); return LOOSE.flatMap((x) => { const m = x.re.exec(tt); const p = m && part(m[x.name], Number(m[x.n])); return p && p.index > 0 && (!x.ok || x.ok(p.name, p.index)) ? [p] : []; }); };

/** The series a book belongs to, by itself: what the reader or its source said, else what its titles say, else its file's name. */
export function partOf(book: Book): SeriesPart | null {
  // (A series kept without its volumes is the series itself, not one of its volumes; a series with no name: taken out of
  // its series by the reader.)
  if (book.format === 'series' || book.series?.name === '') return null;
  if (book.series?.name) return { key: keyOf(book.series.name), name: book.series.name, index: book.series.index ?? seriesOf(book.title)?.index ?? 0 };
  for (const x of [book.title, ...(book.titles ?? []), book.fileName ?? '']) { const p = x ? seriesOf(x) : null; if (p) return p; }
  return null;
}

/** Every book's series, told with the whole library in sight — each title alone leaves volumes out: the first one that
 *  has no number, a number in the middle or at the start, volumes under one title told apart by their files, spellings
 *  a hamza or an accent apart, and volumes the reader's (or the file's) own series name was not given to. */
export function seriesMap(all: Book[]): Map<string, SeriesPart> {
  const out = new Map<string, SeriesPart>(); const left: Book[] = [];
  for (const b of all) { const p = partOf(b); if (p) out.set(b.id, p); else if (b.format !== 'series' && b.series?.name !== '') left.push(b); }
  const byFold = <T,>(list: T[], fold: (x: T) => string): Map<string, T[]> => { const m = new Map<string, T[]>(); for (const x of list) { const k = fold(x); if (!k) continue; const l = m.get(k); if (l) l.push(x); else m.set(k, [x]); } return m; };
  const name = (b: Book) => foldOf(tidy(b.title));

  // One title, many files: the number is the file's ("Book.pdf" ×3 from "Book 1.pdf"…). Not the same file fetched twice.
  const all1 = byFold(all.filter((b) => !b.series && b.format !== 'series' && !seriesOf(b.title)), name);
  for (const l of all1.values()) {
    if (l.length < 2) continue;
    const ns = l.map((b) => { const f = tidy(b.fileName ?? ''); return seriesOf(f)?.index ?? (/^\D*(\d{1,3})\D*$/.exec(f)?.[1] ?? null); }).map((n) => (n === null ? null : Number(n)));
    if (ns.some((n) => n === null) || new Set(ns).size !== l.length || new Set(l.map((b) => b.size)).size === 1) continue;
    const p = part(l[0].title, 1); if (p) l.forEach((b, i) => out.set(b.id, { ...p, index: ns[i]! }));
  }

  // A loose number: taken when another book has the same name with another number (and not another author).
  const cands = left.filter((b) => !out.has(b.id)).flatMap((b) => [b.title, b.fileName ?? ''].flatMap((x) => (x ? loose(x) : [])).map((p) => ({ b, p })));
  const sure = byFold([...out.values()], (p) => foldOf(p.name));
  for (const [k, l] of byFold(cands, (x) => foldOf(x.p.name))) {
    const ids = new Set(l.map((x) => x.b.id)); const ns = new Set([...l.map((x) => x.p.index), ...(sure.get(k) ?? []).map((p) => p.index)]);
    const authors = new Set(l.map((x) => foldOf(x.b.author ?? '')).filter(Boolean));
    if ((ids.size < 2 && !sure.has(k)) || ns.size < 2 || (authors.size > 1 && !sure.has(k))) continue;
    for (const { b, p } of l) if (!out.has(b.id)) out.set(b.id, p);
  }

  // A name of its own given to some volumes (by the reader, a source, the file) is their unnamed sisters' too.
  const given = new Map<string, Set<string>>(); const named = new Map<string, SeriesPart>();
  for (const b of all) { const p = b.series?.name ? out.get(b.id) : undefined; const said = p && seriesOf(b.title); if (!p || !said) continue; const k = foldOf(said.name); (given.get(k) ?? given.set(k, new Set()).get(k)!).add(p.key); named.set(p.key, p); }
  for (const b of all) { if (b.series?.name) continue; const p = out.get(b.id); const g = p && given.get(foldOf(p.name)); if (p && g?.size === 1) { const to = named.get([...g][0])!; out.set(b.id, { key: to.key, name: to.name, index: p.index }); } }

  // One key for the spellings of a name: the one most volumes have.
  const groups = byFold([...out], ([, p]) => foldOf(p.name));
  for (const l of groups.values()) {
    const n = new Map<string, number>(); for (const [, p] of l) n.set(p.key, (n.get(p.key) ?? 0) + 1);
    if (n.size < 2) continue;
    const best = [...n].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0]; const to = l.find(([, p]) => p.key === best)![1];
    for (const [id, p] of l) if (p.key !== best) out.set(id, { key: best, name: to.name, index: p.index });
  }

  // The first volume, that has no number: the series' very name, when no volume 1 is there.
  for (const [k, l] of byFold(left.filter((b) => !out.has(b.id)), name)) {
    const g = groups.get(k); if (!g || l.length > 1 || g.some(([id]) => out.get(id)!.index <= 1)) continue;
    const p = out.get(g[0][0])!; out.set(l[0].id, { key: p.key, name: p.name, index: 1 });
  }
  return out;
}

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
/** The other volumes of a book's series in the library, in order (the book itself included). */
export function volumesOf(book: Book, all: Book[]): { part: SeriesPart; books: { book: Book; index: number }[] } | null {
  const map = seriesMap(all.some((b) => b.id === book.id) ? all : [...all, book]);
  const part = map.get(book.id); if (!part) return null;
  const books = all.filter((b) => map.get(b.id)?.key === part.key)
    .map((b) => ({ book: b, index: map.get(b.id)!.index })).sort((a, b) => a.index - b.index || byName.compare(a.book.title, b.book.title));
  if (books.length < 2) return null;
  return { part, books };
}

/** The volume after this one in the library, if there is one. */
export function nextVolume(book: Book, all: Book[]): Book | null {
  const v = volumesOf(book, all); if (!v) return null;
  const i = v.books.findIndex((x) => x.book.id === book.id);
  // (Not the same volume in another format.)
  return i < 0 ? null : v.books.slice(i + 1).find((x) => x.index !== v.books[i].index || x.book.format === book.format)?.book ?? null;
}

/** The volume before this one in the library, if there is one. */
export function prevVolume(book: Book, all: Book[]): Book | null {
  const v = volumesOf(book, all); if (!v) return null;
  const i = v.books.findIndex((x) => x.book.id === book.id);
  return i < 0 ? null : v.books.slice(0, i).reverse().find((x) => x.index !== v.books[i].index || x.book.format === book.format)?.book ?? null;
}
