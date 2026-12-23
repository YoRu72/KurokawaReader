// What may prove, or speak against, that two entries are one work, beside an id and an equal title: the names and the
// catalogues' links that extensions write below the story, the story itself (sites copy each other's), a name that can
// only be one work's, names written by ear, who made it whatever the script, and the marks that set a sequel, a second half
// or a one-shot apart from the work it belongs to. Pure: works.ts weighs them. None of it is a proof alone where a sequel or
// another printing would say the same.
import { fold } from '../util/arNorm';
import type { WorkFacts } from './types';

/** What was worked out of a text, kept: the same names come by with every answer. */
function keep<T>(make: (s: string) => T, max = 20_000): (s: string) => T { const had = new Map<string, T>(); return (s) => { let v = had.get(s); if (v === undefined) { if (had.size >= max) had.clear(); had.set(s, (v = make(s))); } return v; }; }

/* ---------- what an extension writes below the story ---------- */
/** «Alternative Names: A / B», «**Associated Name(s):**» with a list under it, in the languages of the extensions. */
const WHAT = '(?:titles?|names?|titulos?|titres?|titol[io]|titel|nombres?|nomes?|noms?|nom[io]|tytul\\S*|nazw\\S*|isim\\S*|adlar\\S*|basli\\S*|judul|nama)', WHICH = '(?:alternat\\S*|associated|alt\\.?|other|additional|otros|outros|autres|altri|diger|lain\\S*|inne)', PL = '(?: ?\\(s\\))?';
const NAMES_HEAD = new RegExp(`^(?:(?:official )?${WHICH}${PL} ${WHAT}${PL}|${WHAT}${PL} ${WHICH}${PL}|alternat\\S*(?= ?[:：])|synonyms?|also known as|a\\.?k\\.?a\\.?|ten (?:goi )?khac|альтернатив\\S+ назв\\S+|другие назв\\S+|(?:ال)?اسماء (?:ال)?(?:اخري|بديله|ثانويه)|(?:ال)?اسم (?:ال)?(?:اخر|بديل)|(?:ال)?مسمي?ات (?:ال)?(?:اخري|بديله)|作品别名|别名|別名|又名|別タイトル|다른 (?:이름|제목)|ชื่ออื่น)(?: ?[:：].*)?$`, 'iu');
/** The names of the catalogues whose links tell which entry of theirs it is. */
const CATALOGUES: [keyof WorkFacts['ids'], RegExp, RegExp][] = [
  ['al', /^(?:ani ?list|al)$/, /anilist\.co\/manga\/(\d+)/i], ['mal', /^(?:my ?anime ?list|mal)$/, /myanimelist\.net\/manga\/(\d+)/i], ['md', /^(?:manga ?dex|md)$/, /mangadex\.org\/(?:title|manga)\/([0-9a-f]{8}-[0-9a-f-]{27})/i],
  ['mb', /^(?:manga ?baka|mb)$/, /mangabaka\.(?:org|dev)\/(?:series\/)?(\d+)/i], ['mu', /^(?:(?:manga|baka) ?-?updates|mu)$/, /mangaupdates\.com\/series\/([0-9a-z]{5,9})(?![0-9a-z])/i],
];
const LINK = /\[([^\]\n]{1,80})\]\((https?:\/\/[^)\s]+)\)/g;
/** A line that only states a thing of the copy or the work («Pages: 24», «**Year:** 2026 · **Language:** KO», «★★★★☆ 8.5»). */
const FACT_LINE = /^(?:[^\p{L}\p{N}]*[★☆]|(?:pages?|posted|uploaded|uploader|released?|release|rating|views?|status|type|category|categories|parod(?:y|ies)|characters?|groups?|circles?|artists?|authors?|language|year|publisher|final chapter|favou?rites|tags?|event|magazine|size|content rating|rank|serialization|صفحات|الصفحات)\s*:)/iu;
/** What is no name: an address, a remark. */
const NO_NAME = /https?:|^\(?(?:official|english|raw|n\/?a|none|unknown|-+)\)?$/i;
/** The line without its marks: «**Alternative Names:**» → «Alternative Names:», «\[x\]» → «[x]». */
const bare = (l: string): string => l.replace(/\\([[\]()*_~])/g, '$1').replace(/ᗏ/g, ':').replace(/\*\*|__|^[\s>#]+|^:(?=\S)|\s*•\s*$/g, '').replace(/\s+/g, ' ').trim();
const lettered = (s: string): boolean => /[\p{L}\p{N}]/u.test(s);
/** (Two names of two scripts with a comma between them, in what should be the line of one.) */
const MIXED = /[\p{Script=Han}\p{Script=Hangul}\p{Script=Kana}][^\p{L}]*[,،、]\s*\p{Script=Latin}|\p{Script=Latin}[^\p{L}]*[,،、]\s*[\p{Script=Han}\p{Script=Hangul}\p{Script=Kana}]/u;
/** Several names in one line, by the mark this line uses; a comma only between names of several scripts or many of them, as
 *  names hold commas too. */
function namesIn(line: string): string[] {
  const by = (re: RegExp): string[] | null => { const x = line.split(re).map((s) => s.trim()).filter(lettered); return x.length > 1 ? x : null; };
  const x = by(/\s*[;；]\s*|\s+\|\s+|\s+•\s+/) ?? by(/\s+\/\s+/) ?? (/\p{Script=Latin}/u.test(line) && /[\p{Script=Han}\p{Script=Hangul}\p{Script=Kana}]\/|\/[\p{Script=Han}\p{Script=Hangul}\p{Script=Kana}]/u.test(line) ? by(/\//) : null); if (x) return x;
  const parts = by(/\s*[,،、]\s*/); if (!parts) return [line];
  // («I'm the Demon King, but There Are Too Many Heroes» is one name.)
  const out: string[] = []; for (const p of parts) if (out.length && (/^\p{Ll}/u.test(p) || (/^\p{L}\S*$/u.test(p) && /\p{Script=Latin}/u.test(p)))) out[out.length - 1] += `, ${p}`; else out.push(p);
  return out.length > 1 ? [line, ...out] : [line];
}
export interface Aside {
  /** The text without the lists, links and facts below or above it. */
  story: string;
  /** The other names it lists. */
  names: string[];
  /** The stories in it, when its text numbers them («3. Its name / Its other name (その名); Magazine 2021-05»). */
  contents: string[];
  /** What it links to in the catalogues, each only when it names one entry there. */
  ids: WorkFacts['ids'];
  /** «Final chapter: Vol.4 Ch.32». */
  chapters?: number; volumes?: number;
}
/** A line of a book's contents, and the names in it. */
const CONTENT = /^\s*(?:[-*•·]\s*)?(?:\d{1,2}(?:\.\d)?|ch(?:apter)?\.? ?\d{1,2})\s*[.):-]\s*(\S.{2,200})$/i;
function namesOfContent(line: string): string[] {
  const m = CONTENT.exec(line); if (!m) return []; const text = m[1].replace(/\[([^\]]*)\]\([^)]*\)/g, '$1'), head = text.split(/\s*[;；]\s*/)[0]; const out: string[] = []; let rest = head;
  const inner = /\(([^()]*(?:\([^()]*\)[^()]*)*)\)\s*$/.exec(head); if (inner) { out.push(inner[1]); rest = head.slice(0, inner.index); }
  return [...rest.split(/\s+\/\s+|\s+\|\s+/), ...out.flatMap((x) => (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(x) ? x.split(/\s*[、，]\s*|,\s+|\s+\/\s+/) : [x]))].map((x) => x.trim()).filter((x) => lettered(x) && x.length < 120);
}
/** «Stories:», «Contains the following one-shots:»: what comes after it is said of the pieces of a book. */
const BOOK_HEAD = /^(?:.{0,60}\b)?(?:stories|contents|chapters|one-?shots|titles|works|includes|contains)(?: (?:included|collected|in this (?:book|volume)|are|include))?\s*[:：]$|^(?:収録作品|収録内容|目次|收录作品|수록작)\s*[:：]?$/iu;
/** The names of the pieces a text lists, and the line the list begins at: numbered ones, or bold ones under such a head. */
function piecesOf(lines: readonly string[]): { names: string[]; from: number } {
  const names: string[] = []; let from = -1, n = 0, head = -1, bold = 0; const under: string[] = [];
  lines.forEach((line, i) => {
    if (!line.trim()) return; const b = bare(line), inside = namesOfContent(b); if (inside.length) { if (from < 0) from = i; n++; names.push(...inside); return; }
    if (head < 0) { if (b.length < 90 && BOOK_HEAD.test(b)) head = i; return; }
    const m = /^\s*(?:[-*•·]\s*)?(?:\*\*|__)(.{2,120}?)(?:\*\*|__)\s*(\(.{1,120}\))?\s*$/.exec(line) ?? /^\s*[-*•·]\s+()(.{2,120})$/.exec(line); if (m && !LINK.test(line)) { bold++; under.push(...namesOfContent(`1. ${bare(`${m[1]} ${m[2] ?? ''}`)}`)); } LINK.lastIndex = 0;
  });
  if (n > 2) return { names: [...new Set(names)], from: head >= 0 && head < from ? head : from }; return bold > 2 ? { names: [...new Set(under)], from: head } : { names: [], from: -1 };
}
/** The story a text tells, without what is said of a book's pieces one by one, lists of links and where it was taken from:
 *  what two texts are compared by. */
export function taleOf(text: string): string {
  if (!/[\n[]/.test(text)) return text; const lines = text.split('\n'), { from } = piecesOf(lines); const out: string[] = []; let list = false; const item = /^\s*(?:[-*•·–]|\d{1,2}[.)])\s/;
  for (const [i, line] of (from < 0 ? lines : lines.slice(0, from)).entries()) {
    if (!line.trim()) continue; if (list && item.test(line)) continue; list = false;
    if (/[:：]\s*$/.test(bare(line))) { let k = i + 1; while (k < lines.length && !lines[k].trim()) k++; if (k < lines.length && item.test(lines[k])) { list = true; continue; } }
    if (/\]\(https?:/.test(line) || /^\W*(?:source|from|note)\s*:/i.test(line)) continue; out.push(line);
  }
  return out.join('\n');
}
/** An extension's description, taken apart. */
export function readAside(raw: string | null | undefined): Aside {
  const names: string[] = [], story: string[] = []; const ids: WorkFacts['ids'] = {}; const text = (raw ?? '').replace(/\r/g, '').replace(/<br\s*\/?>/gi, '\n'); if (!text.trim()) return { story: '', names, contents: [], ids };
  if (text.includes('](')) {
    const seen = new Map<string, Set<string>>();
    for (const [, label, url] of text.matchAll(LINK)) for (const [k, name, address] of CATALOGUES) { if (!name.test(fold(label).replace(/ (?:page|entry|link)$/, ''))) continue; const id = address.exec(url)?.[1]?.toLowerCase(); if (id) { const s = seen.get(k); if (s) s.add(id); else seen.set(k, new Set([id])); } }
    for (const [k, s] of seen) if (s.size === 1) { const [v] = s; if (k === 'md') ids.md = [v]; else if (k === 'mu') ids.mu = v; else ids[k as 'al' | 'mal' | 'mb'] = Number(v); }
  }
  let list = false, begun = false, both = 0; const last = /final chapter:?\**:? *(?:vol\.? ?(\d+))? *(?:ch\.? ?(\d+))?/i.exec(text); // (Within a list of names; one of them has been read.)
  const add = (s: string): void => { const n = s.replace(/[,;]\s*$/, '').trim(); if (n && lettered(n) && n.length <= 300 && !NO_NAME.test(n) && names.length < 80) names.push(n); };
  for (const line of text.split('\n')) {
    const b = bare(line); if (/^full english and japanese titles:$/i.test(b)) { both = 2; continue; } if (both) { both--; if (b) { add(b); continue; } } const colon = b.search(/[:：]/); const h = colon >= 0 ? colon < 45 && NAMES_HEAD.exec(fold(b.slice(0, colon + 1))) : b.length < 40 && NAMES_HEAD.exec(fold(b));
    if (h) { const rest = colon >= 0 ? b.slice(colon + 1).replace(/^\s*alternative\s*:\s*/i, '').trim() : ''; list = !rest; begun = false; for (const n of rest ? namesIn(rest) : []) add(n); continue; }
    if (list) {
      if (!b) { if (begun) list = false; continue; }
      const item = /^\s*(?:[-*•·–]|\d{1,2}[.)])\s+(.+)$/.exec(line); if (item && !LINK.test(item[1])) { LINK.lastIndex = 0; const one = bare(item[1]); for (const n of MIXED.test(one) ? namesIn(one) : [one]) add(n); begun = true; continue; }
      LINK.lastIndex = 0; if (!item && b.length < 160 && !/[.!?。]\s+\S/.test(b) && !/:$/.test(b)) { for (const n of namesIn(b)) add(n); begun = true; continue; }
      list = false;
    }
    if (b && (FACT_LINE.test(b) || (b.length < 60 && /^[\p{L}() ]{3,30}[:：]$/u.test(b)) || /^\s*(?:[-*•]\s*)?(?:\[[^\]]*\]\([^)]*\)[\s,|·•]*)+$/.test(line) || /^(?:https?:\S+|note:.*https?:\S+)$/i.test(b))) continue;
    story.push(line);
  }
  return { story: story.join('\n').replace(/\n{3,}/g, '\n\n').trim(), names: [...new Set(names)], contents: piecesOf(story).names, ids, ...(last?.[2] ? { chapters: Number(last[2]) } : {}), ...(last?.[1] ? { volumes: Number(last[1]) } : {}) };
}
/** A catalogue's entry named by the address of its picture, which many sites show as it is. */
export function idsInCover(url: string | undefined): WorkFacts['ids'] {
  const al = /anilist(?:cdn)?\/[^?]*media\/manga\/cover\/\w+\/(?:[a-z]+)?(\d+)/i.exec(url ?? '')?.[1], md = /mangadex\.org\/covers\/([0-9a-f]{8}-[0-9a-f-]{27})\//i.exec(url ?? '')?.[1];
  return { ...(al ? { al: Number(al) } : {}), ...(md ? { md: [md.toLowerCase()] } : {}) };
}

/* ---------- the same story ---------- */
/** A text as the runs of five words in it (of eight letters where words are not set apart), each as a number. */
export type Print = ReadonlySet<number>;
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
/** (Fewer say nothing: a remark of the extension's, a line for every entry. Sixteen words.) */
export const LEAST = 12;
const EMPTY: Print = new Set();
export function printOf(text: string): Print {
  const words = text.replace(/https?:\S+/g, ' ').normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu) ?? []; if (!words.length) return EMPTY;
  const tight = words.reduce((n, w) => n + (UNSPACED.test(w) ? w.length : 0), 0) * 2 > words.reduce((n, w) => n + w.length, 0); const units = tight ? [...words.join('')] : words, run = tight ? 8 : 5; const out = new Set<number>();
  const codes = units.map((u) => { let h = 0x811c9dc5; for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u.charCodeAt(i), 0x01000193); return h; });
  for (let i = 0; i + run <= codes.length; i++) { let h = 17; for (let j = 0; j < run; j++) h = (Math.imul(h, 31) + codes[i + j]) | 0; out.add(h); }
  return out.size >= LEAST ? out : EMPTY;
}
/** How much of the shorter text stands in the other, 0 to 1. */
export function sameText(a: Print, b: Print): number {
  const [s, l] = a.size <= b.size ? [a, b] : [b, a]; if (s.size < LEAST) return 0; let n = 0; for (const h of s) if (l.has(h)) n++; return n / s.size;
}
/** The texts without what a source writes under many of its entries («Read … online at …», «No description»), which says
 *  nothing of a work. */
export function ownWords(texts: readonly { from: string; print: Print }[], many = 4): Print[] {
  const by = new Map<string, Map<number, number>>(); for (const { from, print } of texts) { let m = by.get(from); if (!m) by.set(from, (m = new Map())); for (const h of print) m.set(h, (m.get(h) ?? 0) + 1); }
  return texts.map(({ from, print }) => { const m = by.get(from)!; let common = false; for (const h of print) if (m.get(h)! >= many) { common = true; break; } if (!common) return print; const own = new Set([...print].filter((h) => m.get(h)! < many)); return own.size >= LEAST ? own : EMPTY; });
}

/* ---------- names ---------- */
/** Marks at the end that set a work apart from the one whose name it bears. Each stands for what it means, so that «Part 2»,
 *  «II» and «Kouhen» compare across languages. */
const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii', 'xiii', 'xiv', 'xv'];
const NUMBERS: Record<string, string> = { first: '1', second: '2', third: '3', fourth: '4', fifth: '5', one: '1', two: '2', three: '3', four: '4', ichi: '1', ni: '2', san: '3', yon: '4', 一: '1', 二: '2', 三: '3', 四: '4', 五: '5', الاول: '1', الثاني: '2', الثالث: '3', الرابع: '4', الخامس: '5' };
const MARKS: [RegExp, string][] = [
  [/\b(?:zenpen|zenhen)\b|前[編篇]|(?:first|former) (?:half|part)|상편/u, '1/2'], [/\b(?:kouhen|kohen)\b|後[編篇]|后篇|(?:second|latter|last) (?:half|part)|하편/u, '2/2'], [/\b(?:chuuhen|chuhen)\b|中[編篇]|중편/u, '½'],
  [/\b(?:one ?shot|yomikiri)\b|読み?切|读切|讀切|단편|ون ?شوت/u, 'oneshot'], [/\b(?:pilot|pre ?serialization|prototype)\b/u, 'pilot'],
  [/\b(?:after|after story|sono ?go|epilogue|kounichi ?dan|gojitsu ?dan|aftermath)\b|その後|後日談|アフター|에필로그|후일담/u, 'after'], [/\b(?:prologue|prequel|before|episode ?(?:0|zero)|zero)\b|プロローグ|前日譚|프롤로그/u, 'before'], [/\b(?:sequel|zoku|continuation)\b|続編|続・|속편|续集/u, 'next'],
  [/\b(?:side ?stor(?:y|ies)|gaiden|spin ?off|bangai ?hen|betsu ?hen|another story|extras?|omake|bonus|special|tokubetsu ?hen|ss|another|alternative|if)\b|外伝|番外|別[編篇]|おまけ|特別[編篇]|외전|번외|특별편|قصه جانبيه/u, 'side'],
  [/\b(?:remake|reboot|kai|shin|neo|new season|reborn|re)\b|リメイク|新章|리메이크/u, 'new'], [/\b(?:anthology|ansorojii)\b|アンソロジー|앤솔/u, 'anthology'], [/\b(?:short stor(?:y|ies)|tanpen ?shuu?|collection|illustrations?|art ?book|fan ?book|guide ?book)\b|短[編篇]集|画集/u, 'book'],
  [/\bnovels?\b|小説|소설|روايه/u, 'novel'], [/(?:[+＋]|\bplus)$|(?:[+＋]|\bplus)(?= ?[-–—~〜～:：(])/u, 'plus'],
];
const HEAD_END = /\s*(?:[~〜～―—–]|(?<!\S)-|-(?!\S)|[:：|(（[［「『“"]|, )/u;
/** The first part of a name, before its subtitle: a number stands at the end of it or of the whole. */
const heads = (s: string): string[] => { const x = s.replace(/[~〜～―—\s!?.♡♥☆★]+$/u, ''); const m = HEAD_END.exec(x); return m && m.index > 1 ? [x, x.slice(0, m.index)] : [x]; };
/** What a name says of which part, version or side of a work it is; empty for the work itself (its first part included). */
export const partMarks: (title: string) => ReadonlySet<string> = keep((title) => {
  const out = new Set<string>(); const s = fold(title).replace(/(?<=\p{L})['’](?=\p{L})/gu, '');
  // (Only at the end of the name or of its first half, or in brackets: «After the Rain», «If I Were You» are names.)
  const ends = heads(s); const inner = [...[...s.matchAll(/[([（［~〜～—–-]\s*([^)\]）］~〜～]{2,40})[)\]）］~〜～]?/gu)].map((m) => m[1].trim()), /[:：]\s*([^:：]{2,40})$/u.exec(s)?.[1].trim() ?? ''].filter(Boolean);
  for (const [re, what] of MARKS) for (const x of [...ends, ...inner]) { const m = re.exec(x); if (m && (m.index + m[0].length >= x.length - 1 || (inner.includes(x) && m.index === 0))) { out.add(what); break; } }
  const num = (w: string): string | null => (/^\d{1,3}(?:\.\d)?$/.test(w) ? String(Number(w)) : ROMAN.includes(w) && w !== 'i' ? String(ROMAN.indexOf(w) + 1) : NUMBERS[w] ?? null);
  for (const x of ends) {
    const m = /(?:^|[^\p{L}\p{N}])(?:(?:part|season|series|vol(?:ume)?|book|act|arc|chapter|ch|ep(?:isode)?|dai|no|s|v|الجزء|الموسم|جزء|موسم|part\.)[ .:#-]*)?([\p{L}\p{N}.]+)$/u.exec(x), k = m && m.index > 0 ? m[1] : null;
    const worded = m && /(?:part|season|series|vol(?:ume)?|book|act|arc|dai|الجزء|الموسم|جزء|موسم)[ .:#-]*[\p{L}\p{N}.]+$/u.test(m[0]); const n = k && (/^\d|^[ivx]+$/.test(k) || worded) ? num(k) : null; if (n && n !== '1' && n !== '0') out.add(`n${n}`); else if (n === '0') out.add('before');
    const o = /\b(\d+)(?:st|nd|rd|th) (?:season|part|stage|series)\b|(?:第 ?(\d+|[一二三四五]) ?[部季期]|시즌 ?(\d+)|(\d+) ?(?:기|부))$/u.exec(x); const v = o && (o[1] ?? o[2] ?? o[3] ?? o[4]); const w = v ? NUMBERS[v] ?? v : null; if (w && w !== '1') out.add(`n${w}`);
    const joined = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Arabic}](\d{1,2}(?:\.\d)?)$/u.exec(x); if (joined && joined[1] !== '1' && !/^0/.test(joined[1])) out.add(`n${Number(joined[1])}`);
  }
  return out;
});
const digitsIn = (names: readonly string[]): Set<string> => new Set(names.flatMap((n) => fold(n).match(/\d+(?:\.\d+)?/g) ?? []).map((n) => String(Number(n))));
/** Whether the names of two entries differ by such a mark: then a story they share, or makers, prove nothing. (A number that
 *  stands in both, wherever, is a part of the name: «No. 8», «8-gou».) */
export function marksDiffer(a: readonly string[], b: readonly string[]): boolean {
  const x = new Set(a.flatMap((n) => [...partMarks(n)])), y = new Set(b.flatMap((n) => [...partMarks(n)])); if (!x.size && !y.size) return false; const da = digitsIn(a), db = digitsIn(b);
  const lone = (p: Set<string>, q: Set<string>, has: Set<string>): boolean => [...p].some((m) => !q.has(m) && !(m[0] === 'n' && has.has(m.slice(1)))); return lone(x, y, db) || lone(y, x, da);
}
/** Whether the one is another part than the other by its number: «Diary 2», «Diary 4», «Diary». */
export function otherPart(a: readonly string[], b: readonly string[]): boolean {
  const of = (l: readonly string[]): Set<string> => new Set(l.flatMap((n) => [...partMarks(n)]).filter((m) => m[0] === 'n' && /\d/.test(m))); const x = of(a), y = of(b); if (!x.size && !y.size) return false; const da = digitsIn(a), db = digitsIn(b);
  return x.size && y.size ? ![...x].some((m) => y.has(m)) : ![...x].some((m) => db.has(m.slice(1))) && ![...y].some((m) => da.has(m.slice(1)));
}
/** Romanised Japanese however it was written down: long vowels, doubled letters, si/shi, tu/tsu, wo/o, «Geemu» for «Game». */
const LOANS: Record<string, string> = Object.fromEntries('game:gemu,geemu,gamu|skill:sukiru,sukil|harem:haremu,haaremu|cheat:chito,chiito|level:reberu,rebel|party:pati,paati,paatii|dungeon:danjon,danjion|elf:erufu,eruf|slime:suraimu|class:kurasu|black:burakku,buraku|white:howaito|life:raifu|slow:suro,suroo|story:sutori,sutoorii|love:rabu|online:onrain|academy:akademi,akademii|drama:dorama|heroine:hiroin|master:masuta,masutaa|quest:kuesuto|magic:majikku,majiku|boss:bosu|mob:mobu|rank:ranku|tamer:teima,teimaa|summoner:samona|hunter:hanta,hantaa|stream:sutorimu|lady:redi,redii|gal:gyaru,gyal|otaku:wotaku|healer:hira,hiiraa|knight:naito'.split('|').flatMap((x) => { const [to, from] = x.split(':'); return from.split(',').map((f) => [f, to]); }));
const heard: (w: string) => string = keep((w) => (LOANS[w] ?? w).replace(/tch/g, 'ch').replace(/ou|oh(?![aeiou])/g, 'o').replace(/(.)\1+/g, '$1').replace(/ei/g, 'e').replace(/sy(?=[auo])/g, 'sh').replace(/ty(?=[auo])/g, 'ch').replace(/[zdj]y(?=[auo])/g, 'j').replace(/tu/g, 'tsu').replace(/t(?=i)/g, 'ch').replace(/s(?=i)/g, 'sh').replace(/[zd](?=i)/g, 'j').replace(/hu/g, 'fu').replace(/w(?=[io])/g, '').replace(/m(?=[bp])/g, 'n').replace(/l/g, 'r').replace(/v/g, 'b').replace(/dz/g, 'z'));
const LITTLE = new Set(['the', 'a', 'an']);
/** A name by ear: how two hands write down one name, with what is only the copy's left out («… Raw», «… Uncensored»), the
 *  articles, a plural's s, «+» for «Plus». Equal ones are one name only when something else says so. */
export const earTitle: (title: string) => string = keep((title) => {
  const f = fold(title).replace(/['’`´]/g, '').replace(/&/g, ' and ').replace(/[+＋](?=\s*(?:$|[-–—~〜～:：(]))/g, ' plus '); let ws = f.split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean);
  while (ws.length > 1 && /^(?:raws?|uncensored|decensored|censored|uncut|official|unofficial)$/.test(ws[ws.length - 1])) ws = ws.slice(0, -1);
  if (ws.length > 1) ws = ws.filter((w) => !LITTLE.has(w));
  return ws.map((w) => (/^[a-z]+$/.test(w) ? (w === 'ha' ? 'wa' : w === 'he' ? 'e' : heard(w.length > 3 && /[^sui]s$/.test(w) ? w.slice(0, -1) : w)) : w)).join('');
});
/** Words so common in titles that they tell no work apart, though they are long: romanised Japanese ones. */
const COMMON = new Set('monogatari tomodachi yakusoku hatsukoi onnanoko otokonoko itadakimasu arigatou sayonara ohayou oyasumi osananajimi houkago isekai seikatsu nichijou koibito imouto otouto oneesan oniisan oneesama oniisama okaasan otousan obasan ojisan hitozuma himegoto kamisama ousama oujisama ohimesama ojousama ojosama yuuwaku ryoujoku saimin densetsu boukensha bouken doukyuusei senpai kouhai yuusha akuyaku reijou akuma tenshi onegai omoide hajimete futarikiri hitorijime tonari natsuyasumi fuyuyasumi aishiteru daisuki suki kataomoi ryouomoi himitsu kekkon shinkon rikon furin uwaki haitoku shitsuji joshikousei danshikousei joshidaisei sensei okusan okusama shoujo shounen tantei satsujin sekai tasogare yuugure hanayome hanamuko otomodachi watashi watashitachi bokutachi oretachi anata minna kazoku kyoudai shimai futago ookami usagi neko inu sakura hanabi tsukiyo mangetsu mikazuki hoshizora aozora umibe maid gakuen koukousei chuugakusei amayadori kagerou yumemiru yurikago omocha okinawa hokkaido toukyou tokyo osaka kyoto nagasaki hiroshima yokohama kitakubu seitokai akogare komorebi hatsujou choukyou monzetsu mesuochi kakurenbo onigokko mayonaka yoake asagao himawari ajisai tanpopo kingyo kitsune hitsuji amanojaku hanafuda tsubasa kagami inazuma shinigami nekomata kamikakushi orihime tanabata omikuji mizutama konpeitou shabondama kuchinashi higanbana hoozuki yozakura shiosai hidamari yakimochi wagamama namida kokoro shiawase okaeri tadaima itazura mabataki kuchizuke kuchibiru yubisaki kutsushita megane manatsu mafuyu hatsuyuki harukaze akizora hoshikuzu nagareboshi hitomebore kurayami tokimeki yuuutsu tameiki hitorigoto tsumibito uragiri kodomo otona ningyou ningyo inochi kioku mahoutsukai majutsushi kyuuketsuki kaibutsu bakemono youkai doubutsu suizokukan toshokan bijutsukan hoshigaki amedama tamagoyaki hanazono hikari tsukikage hanakotoba mitsuami sentaku kaidan hyakumonogatari akaito arekore tokubetsu nakayoshi nakanaori jikoshoukai shoutaijou yubikiri tegami okurimono takaramono kisetsu harumachi yukidaruma nettaiya hanamizuki yasashisa tenkousei kateikyoushi ryokan onsen mizugi seifuku kanojo kareshi goshujinsama meido okuchi oppai oshiri oyako musume chichioya hahaoya obaachan ojiichan'.split(' ').map(heard));
/** Four beats or more, written in romanised Japanese: «Sakamoto», «Kagurabachi». */
const BEATS = /^(?:(?:[kgsztdnhbpmyrwfj]|ch|sh|ts|[kgnhbpmr]y)?[aeiou]|n(?![aeiouy])){4,}$/;
const BEATS_ALONE = /^(?:(?:[kgsztdnhbpmyrwfj]|ch|sh|ts|[kgnhbpmr]y)?[aeiou]|n(?![aeiouy])){5,}$/;
/** Whether an equal name can hardly be another work's: four words or more, eight letters where words are not set apart, or a
 *  name that is no common word («Kagurabachi», «Sakamoto Days»; not «Kakurenbo»). */
export function telling(title: string): boolean {
  const f = fold(title); const tight = (f.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/gu) ?? []).length; if (tight * 2 > f.replace(/[^\p{L}\p{N}]/gu, '').length) return tight >= 8;
  const ws = [...new Set(f.replace(/(?<=\p{L})['’](?=\p{L})/gu, '').split(/[^\p{L}\p{N}\p{M}]+/u))].filter(Boolean); if (ws.length > 3) return ws.join('').length > 11;
  return ws.some((w) => { const h = heard(w); return (ws.length > 1 ? BEATS : BEATS_ALONE).test(h) && !COMMON.has(h) && !COMMON.has(h.replace(/(?:san|chan|kun|sama)$/, '')); });
}
const STOP = new Set('the and but for with from that this into about when who his her him she you your they their its was are have has had been will not all out only just over after before no ni wa ga wo to de mo ka na kara made shita suru sareta shite node kedo dake datta desu'.split(' '));
/** The words of a name by ear, those of three letters marked: they tell two names apart («Cat Diary», «Dog Diary»), but do
 *  not make them one. */
const longWords: (t: string) => ReadonlySet<string> = keep((t) => new Set(fold(t).replace(/['’]/g, '').split(/[^\p{L}\p{N}\p{M}]+/u).filter((w) => (w.length > 2 || /^[\db-ce-hj-lp-rv-z]\d*$/.test(w)) && !STOP.has(w)).map((w) => (w.length < 4 && !/^\d/.test(w) ? `·${w}` : /^[a-z]+$/.test(w) ? heard(/[^sui]s$/.test(w) ? w.slice(0, -1) : w) : w))));
/** How far two names say the same in nearly the same words: the long words they share out of all of the longer one's; 0 with
 *  fewer than three. */
export function sameWords(a: string, b: string): { part: number; shared: number } {
  const x = longWords(a), y = longWords(b); let n = 0, long = 0; for (const w of x) if (y.has(w)) { n++; if (w[0] !== '·') long++; } return { part: long < 3 ? 0 : n / Math.max(x.size, y.size), shared: long };
}

/* ---------- who made it ---------- */
/** Sites for comics and houses that stand where the artist should: nobody made a work because of them. */
const HOUSES = new RegExp('^(?:top ?toon|toomics|lezhin(?: comics)?|bomtoon|tappytoon|tapas|(?:line |naver )?webtoons?|naver(?: webtoon)?|kakao ?(?:page|webtoon|entertainment)?|daum(?: webtoon)?|ridi(?:books)?|manta(?: comics)?|pocket ?comics|comico|piccoma|kuaikan(?: manhua| comics)?|bili ?bili(?: comics| manga)?|tencent(?: comics| animation(?: and comics)?)?|ac ?qq|ink ?r|mangatoon|webcomics|red ?ice(?: studio)?|redice studio|contents ?lab\\.? ?blue|ylab|copin(?: comics)?|mr\\.? ?blue|peanu ?toon|anytoon|shueisha|kodansha|kadokawa|shogakukan|square enix|탑툰|투믹스|레진(?:코믹스)?|네이버(?: ?웹툰)?|카카오(?:페이지|웹툰)?|레드아이스(?: ?스튜디오)?|봄툰|리디|腾讯动漫|騰訊動漫|快看漫画|哔哩哔哩漫画)$', 'u');
/** A name that stands on every such upload, and nobody's. */
const NOBODYS = /^(?:(?:pixiv )?fan ?box|fantia|patreon|fansly|only ?fans|pixiv|various|artist ?cg|fakku|irodori comics)$/;
export const isHouse = (name: string): boolean => { const n = fold(name).replace(/[.,]/g, '').trim(); return HOUSES.test(n) || NOBODYS.test(n); };
/** More people than make one story: a book by many, of which one in common says nothing. */
export const CROWD = 6;

const KANA: Record<string, string> = {}; const row = (kana: string, c: string): void => { [...kana].forEach((k, i) => { if (k !== '　') KANA[k] = `${c}${'aiueo'[i]}`; }); };
for (const [kana, c] of [['あいうえお', ''], ['かきくけこ', 'k'], ['がぎぐげご', 'g'], ['さしすせそ', 's'], ['ざじずぜぞ', 'z'], ['たちつてと', 't'], ['だぢづでど', 'd'], ['なにぬねの', 'n'], ['はひふへほ', 'h'], ['ばびぶべぼ', 'b'], ['ぱぴぷぺぽ', 'p'], ['まみむめも', 'm'], ['や　ゆ　よ', 'y'], ['らりるれろ', 'r'], ['わ　　　を', 'w'], ['ぁぃぅぇぉ', '']] as const) row(kana, c);
Object.assign(KANA, { ん: 'n', ゔ: 'bu', ゎ: 'wa' });
/** Kana as it is read out; null when something else stands in the name. */
export function kanaSound(s: string): string | null {
  const h = [...s.normalize('NFKC').replace(/[\s・･=＝\-.]/g, '')].map((c) => (c >= 'ァ' && c <= 'ヶ' ? String.fromCharCode(c.charCodeAt(0) - 0x60) : c)); if (!h.length || !h.every((c) => c in KANA || 'ゃゅょっー'.includes(c))) return null;
  let out = ''; h.forEach((c) => { if ('ゃゅょ'.includes(c)) out = `${out.replace(/i$/, '')}y${{ ゃ: 'a', ゅ: 'u', ょ: 'o' }[c as 'ゃ']}`; else if (c !== 'っ' && c !== 'ー') out += KANA[c]; }); return out;
}
/** A person's name as heard, its parts in no order; also Korean ones, romanised by three customs. */
const korean = (w: string): string => w.replace(/yeo|yu(?=n)/g, 'yo').replace(/eo|oe/g, 'o').replace(/eu|oo|woo/g, 'u').replace(/ae/g, 'e').replace(/ee/g, 'i');
function voices(name: string): { parts: string[]; korean: string[] } {
  const k = kanaSound(name); const ps = k ? [k] : fold(name).replace(/(?<=\p{L})['’`-](?=\p{L})/gu, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean); if (!ps.every((p) => /^[a-z0-9]+$/.test(p))) return { parts: [], korean: [] };
  return { parts: ps.map(heard), korean: ps.map((p) => heard(korean(p))) };
}
const rounds = (ps: string[]): string[] => (ps.length < 5 ? ps.map((_, i) => [...ps.slice(i), ...ps.slice(0, i)].join('')) : [ps.join('')]);
/** The ways a name sounds: two people who share one may be one, written down by two customs («Kusinada Wirue», «KUSHINADA
 *  Irue»; «にこぴん», «Nikopin»). Enough only on a work that is one for another reason. */
export const soundsOf: (name: string) => readonly string[] = keep((name) => { const v = voices(name); return v.parts.length ? [...new Set([[...v.parts].sort().join(''), ...rounds(v.parts), ...rounds(v.korean)])].filter((x) => x.length > 2) : []; });
const letters = (a: string, b: string, most: number): boolean => { if (Math.abs(a.length - b.length) > most) return false; let prev = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const r = [i]; for (let j = 1; j <= b.length; j++) r[j] = Math.min(prev[j] + 1, r[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = r; } return prev[b.length] <= most; };
/** Whether two names sound like one person: equal by ear, a letter or so apart in a long one, or one half of the other
 *  («Saburouta», «Saburouta Uta»). */
export const soundAlike = (a: string, b: string): boolean => {
  const x = soundsOf(a), y = soundsOf(b); if (x.some((p) => y.some((q) => p === q || (Math.min(p.length, q.length) > 6 && letters(p, q, Math.min(p.length, q.length) > 11 ? 2 : 1))))) return true;
  const p = voices(a).parts, q = voices(b).parts, [s, l] = p.length < q.length ? [p, q] : [q, p]; return s.length === 1 && l.length > 1 && s[0].length > 4 && l.includes(s[0]);
};
/** Two lists of who made a work: how many they share (`by ear` counts those that only sound alike), whether one side is
 *  whole in the other, and whether each names somebody the other does not. */
export function makersOf(a: readonly string[], b: readonly string[], keysOf: (name: string) => readonly string[]): { shared: number; whole: boolean; split: boolean; ear: boolean } {
  const hit = (p: string, q: string): 0 | 1 | 2 => (keysOf(p).some((k) => keysOf(q).includes(k)) ? 2 : soundAlike(p, q) ? 1 : 0); let ear = false; const lone = (x: readonly string[], y: readonly string[]): number => x.filter((p) => { let best = 0; for (const q of y) best = Math.max(best, hit(p, q)); if (best === 1) ear = true; return !best; }).length;
  const la = lone(a, b), lb = lone(b, a); return { shared: Math.min(a.length - la, b.length - lb), whole: a.length > 0 && b.length > 0 && (!la || !lb), split: la > 0 && lb > 0, ear };
}

/* ---------- which entries are worth weighing, though they share no name ---------- */
export interface Traits { /** One of each text it has. */ prints: readonly Print[]; /** Its titles, then its other names. */ names: readonly string[]; titles: number; /** Keys of who made it. */ who: readonly string[] }
export interface Likeness { /** sameText. */ text: number; /** A title of one is a name of the other by ear. */ ear: boolean; /** sameWords of a title of one and a name of the other. */ words: number }
const NONE: Likeness = { text: 0, ear: false, words: 0 };
/** For each entry the others that are like it. */
export function likenesses(list: readonly Traits[]): Map<number, Likeness>[] {
  const out = list.map(() => new Map<number, Likeness>()); const put = (i: number, j: number, x: Partial<Likeness>): void => { const v = { ...(out[i].get(j) ?? NONE), ...x }; out[i].set(j, v); out[j].set(i, v); };
  // The same story: counted once for all, over the runs of words that few entries share.
  const texts = list.flatMap((e, i) => e.prints.filter((p) => p.size >= LEAST).map((p) => ({ i, p }))); const at = new Map<number, number[]>(); texts.forEach(({ p }, i) => { for (const h of p) { const l = at.get(h); if (l) l.push(i); else at.set(h, [i]); } });
  const n = new Map<number, number>(); for (const l of at.values()) if (l.length > 1 && l.length < 60) for (let a = 1; a < l.length; a++) for (let b = 0; b < a; b++) if (texts[l[a]].i !== texts[l[b]].i) { const k = l[b] * texts.length + l[a]; n.set(k, (n.get(k) ?? 0) + 1); }
  for (const [k, c] of n) { const x = texts[Math.floor(k / texts.length)], y = texts[k % texts.length], t = c / Math.min(x.p.size, y.p.size); if (t >= 0.3 && t > (out[x.i].get(y.i)?.text ?? 0)) put(x.i, y.i, { text: t }); }
  // A title by ear.
  const ears = new Map<string, Map<number, boolean>>(); list.forEach((e, i) => e.names.forEach((name, k) => { const x = earTitle(name); if (x.length < 5) return; let m = ears.get(x); if (!m) ears.set(x, (m = new Map())); if (k < e.titles || !m.has(i)) m.set(i, k < e.titles || !!m.get(i)); }));
  for (const m of ears.values()) if (m.size > 1 && m.size < 60) { const l = [...m]; for (let a = 1; a < l.length; a++) for (let b = 0; b < a; b++) if (l[a][1] || l[b][1]) put(l[a][0], l[b][0], { ear: true }); }
  // The same people, nearly the same words.
  const by = new Map<string, number[]>(); list.forEach((e, i) => { for (const k of new Set(e.who)) { const l = by.get(k); if (l) l.push(i); else by.set(k, [i]); } });
  const all = new Map<number, Set<string>>(); const wordsOf = (i: number): Set<string> => { let s = all.get(i); if (!s) { s = new Set(); for (const x of list[i].names) for (const w of longWords(x)) if (w[0] !== '·') s.add(w); all.set(i, s); } return s; }; const done = new Set<number>();
  for (const l of by.values()) for (let a = 1; a < l.length; a++) for (let b = 0; b < a; b++) {
    const i = l[b], j = l[a], k = i * list.length + j; if (done.has(k)) continue; done.add(k); const x = wordsOf(i), y = wordsOf(j); let c = 0; for (const w of x.size < y.size ? x : y) if ((x.size < y.size ? y : x).has(w) && ++c > 2) break; if (c < 3) continue;
    let best = 0; list[i].names.forEach((p, m) => list[j].names.forEach((q, o) => { if ((m < list[i].titles || o < list[j].titles) && best < 1) best = Math.max(best, sameWords(p, q).part); })); if (best >= 0.5) put(i, j, { words: best });
  }
  return out;
}
