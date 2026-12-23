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
/** The catalogues' entries for a work. */
type Ids = WorkFacts['ids'];
/** The names of the catalogues whose links tell which entry of theirs it is. */
const CATALOGUES: [keyof Ids, RegExp, RegExp][] = [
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
  // («I Lit Every Lamp, but Nobody Came Home» is one name.)
  const out: string[] = []; for (const p of parts) if (out.length && (/^\p{Ll}/u.test(p) || (/^\p{L}\S*$/u.test(p) && /\p{Script=Latin}/u.test(p)))) out[out.length - 1] += `, ${p}`; else out.push(p);
  return out.length > 1 ? [line, ...out] : [line];
}
export interface Aside {
  /** The text without the lists, links and facts below or above it. */
  story: string;
  /** The other names it lists. */
  names: string[];
  /** Of these, its own title written out whole, in two languages. */
  whole: string[];
  /** The stories in it, when its text numbers them («3. Its name / Its other name (その名); Magazine 2021-05»). */
  contents: string[];
  /** What it links to in the catalogues, each only when it names one entry there. */
  ids: Ids;
  /** «Final chapter: Vol.4 Ch.32». */
  chapters?: number; volumes?: number;
  /** «Parodies: …»: the works a fans' work is about; «Characters: …»: whom it draws. */
  parody: string[]; cast: string[];
  /** «Categories: doujinshi». */
  doujinshi?: boolean;
  /** «Pages: 24»: of a book that is there whole. */
  pages?: number;
  /** It says that it was made after a doujinshi of its people («from»), or that it is the doujinshi such a series was made
   *  after («into»): two works, mostly of one name. */
  made?: 'from' | 'into';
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
const ABOUT = /(?:^|[\n·|])[^\p{L}\n·|]*(parod(?:y|ies)|characters?)[^\p{L}\n·|]*[:：]([^\n·|]+)/giu;
/** Whose people and which of them, as sites of fans' works write it; «original» is nobody's. */
function aboutOf(text: string): { parody: string[]; cast: string[] } {
  const out = { parody: [] as string[], cast: [] as string[] };
  for (const [, what, list] of text.matchAll(ABOUT)) for (const x of list.replace(/\*\*|__/g, '').split(/\s*[,،、;]\s*/)) { const n = x.trim(); if (n && lettered(n) && n.length < 80 && !/^(?:original(?: work| character)?s?|none|n\/?a|unknown|various)$/i.test(n)) out[/^p/i.test(what) ? 'parody' : 'cast'].push(n); }
  return out;
}
const KIND = /(?:^|[\n·|])[^\p{L}\n·|]*categor(?:y|ies)[^\p{L}\n·|]*[:：][^\n·|]*\bdoujinshi\b/iu, PAGES = /(?:^|[\n·|])[^\p{L}\n·|]*pages?[^\p{L}\p{N}\n·|]*[:：]\W*(\d{1,4})(?!\d)/iu;
const DOU = '(?:(?:r-?18|h|hentai|adult|original|web|self-published)[ -]+)*(?:doujin(?:shi|s)?|dojinshi)';
const FROM_DOUJIN = new RegExp(`(?:adapt(?:ed|ation)|based|serial(?:i[sz]ed|i[sz]ation)|remade|remake|reworked|expanded|continu(?:ed|ation)|commercial version|magazine version|version)(?: \\w+){0,3}? (?:from|of|on|after) (?:(?:a|an|the|his|her|their|its|author's|artist's|same|popular|own|previous|earlier) ){0,4}${DOU}\\b|同人(?:誌|作品|漫画|志)[^。\\n]{0,20}(?:商業化|商業連載|連載化|商业化|改编)`, 'i');
const INTO_SERIES = new RegExp(`\\b${DOU}(?: (?:series|manga|version|work|books?))*,?(?: (?:that|which))?,? (?:was|were|got|has been|have been|is|later|would be)(?: \\w+){0,2}? (?:adapted|serial(?:i[sz]ed)?|remade|reworked|turned|expanded|made)\\b[^.\\n]{0,30}\\b(?:into|as|in|to)\\b`, 'i');
/** An extension's description, taken apart. */
export function readAside(raw: string | null | undefined): Aside {
  const names: string[] = [], story: string[] = []; const ids: Ids = {}; const text = (raw ?? '').replace(/\r/g, '').replace(/<br\s*\/?>/gi, '\n'); if (!text.trim()) return { story: '', names, whole: [], contents: [], ids, parody: [], cast: [] };
  if (text.includes('](')) {
    const seen = new Map<string, Set<string>>();
    for (const [, label, url] of text.matchAll(LINK)) for (const [k, name, address] of CATALOGUES) { if (!name.test(fold(label).replace(/ (?:page|entry|link)$/, ''))) continue; const id = address.exec(url)?.[1]?.toLowerCase(); if (id) { const s = seen.get(k); if (s) s.add(id); else seen.set(k, new Set([id])); } }
    for (const [k, s] of seen) if (s.size === 1) { const [v] = s; if (k === 'md') ids.md = [v]; else if (k === 'mu') ids.mu = v; else ids[k as 'al' | 'mal' | 'mb'] = Number(v); }
  }
  const whole: string[] = []; let list = false, begun = false, both = 0; const last = /final chapter:?\**:? *(?:vol\.? ?(\d+))? *(?:ch\.? ?(\d+))?/i.exec(text); // (Within a list of names; one of them has been read.)
  const add = (s: string): void => { const n = s.replace(/[,;]\s*$/, '').replace(/^[•·]\s*/, '').trim(); if (n && lettered(n) && n.length <= 300 && !NO_NAME.test(n) && names.length < 80) names.push(n); };
  for (const line of text.split('\n')) {
    const b = bare(line); if (/^full english and japanese titles:$/i.test(b)) { both = 2; continue; } if (both) { both--; if (b) { add(b); if (names.includes(b)) whole.push(b); continue; } } const colon = b.search(/[:：]/); const h = colon >= 0 ? colon < 45 && NAMES_HEAD.exec(fold(b.slice(0, colon + 1))) : b.length < 40 && NAMES_HEAD.exec(fold(b));
    if (h) { const rest = colon >= 0 ? b.slice(colon + 1).replace(/^\s*alternative\s*:\s*/i, '').trim() : ''; list = !rest; begun = false; for (const n of rest ? namesIn(rest) : []) add(n); continue; }
    if (list) {
      if (!b) { if (begun) list = false; continue; }
      const item = /^\s*(?:[-*•·–]|\d{1,2}[.)])\s+(.+)$/.exec(line); if (item && !LINK.test(item[1])) { LINK.lastIndex = 0; const one = bare(item[1]); for (const n of MIXED.test(one) ? namesIn(one) : [one]) add(n); begun = true; continue; }
      LINK.lastIndex = 0; if (!item && b.length < 160 && !/[.!?。]\s+\S/.test(b) && !/:$/.test(b)) { for (const n of namesIn(b)) add(n); begun = true; continue; }
      list = false;
    }
    if (b && (FACT_LINE.test(b) || (b.length < 60 && /^[\p{L}() ]{3,30}[:：]$/u.test(b)) || /^\s*(?:[-*•]\s*)?(?:\*\*\p{L}[\p{L} ]{2,20}:?\*\*:?\s*)?(?:\[[^\]]*\]\([^)]*\)[\s,|·•]*)+$/u.test(line) || /^(?:https?:\S+|note:.*https?:\S+)$/i.test(b))) continue;
    story.push(line);
  }
  return { story: story.join('\n').replace(/\n{3,}/g, '\n\n').trim(), names: [...new Set(names)], whole: [...new Set(whole)], contents: piecesOf(story).names, ids, ...aboutOf(text), ...(KIND.test(text) ? { doujinshi: true } : {}), ...(Number(PAGES.exec(text)?.[1]) ? { pages: Number(PAGES.exec(text)![1]) } : {}), ...(INTO_SERIES.test(text) ? { made: 'into' as const } : FROM_DOUJIN.test(text) ? { made: 'from' as const } : {}), ...(last?.[2] ? { chapters: Number(last[2]) } : {}), ...(last?.[1] ? { volumes: Number(last[1]) } : {}) };
}
/** A catalogue's entry named by the address of its picture, which many sites show as it is. */
export function idsInCover(url: string | undefined): Ids {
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

/* ---------- the same story in other words, or in another language ---------- */
/** English words that say nothing of which story it is. */
const PLAIN = new Set('the a an and or but of to in on at for with from by as is are was were be been being it its this that these those he she they them his her him their you your i me my we our us who whom which what when where why how not no so if than then there here all any some one two into out up down over under after before while during about just only even more most very much many can could will would shall should may might must do does did done have has had having get got go goes going make made take new also now still because though although however until again once ever never every each other another such own same too himself herself themselves itself don isn doesn didn wasn won story manga manhwa series chapter read life day time thing way world girl boy man woman people start find become come'.split(' '));
const ENGLISH = new Set('the a of and to is his her with in when that who he she'.split(' '));
const stem = (w: string): string => { for (const e of ['ing', 'edly', 'ed', 'es', 's', 'ly']) if (w.endsWith(e) && w.length - e.length > 3) return w.slice(0, -e.length); return w; };
/** What is left of a name when only its consonants are kept, those that Arabic and Latin letters tell apart alike: «Kitamori»
 *  and «كيتاموري» are both «ktmr». */
const AR_SOUND: Record<string, string> = Object.fromEntries('بb پb تt طt ثt جk غk قk كk گk خk چts دd ضd ذz زz ظz رr سs شs صs فf ڤf لl مm نn'.split(' ').map((x) => [x[0], x.slice(1)]));
const bones = (w: string): string => fold(w).replace(/(.)\1+/g, '$1').replace(/t?ch/g, 'ts').replace(/sh/g, 's').replace(/ph|v/g, 'f').replace(/th/g, 't').replace(/kh|gh|ck|q/g, 'k').replace(/x/g, 'ks').replace(/c(?=[eiy])/g, 's').replace(/[cgj]/g, 'k').replace(/p/g, 'b').replace(/[^bdfklmnrstz]/g, '');
const arBones = (w: string): string => [...w].map((c) => AR_SOUND[c] ?? '').join('');
/** A text as what can be compared with another telling of its story: its English words, the names in it, or, of an Arabic
 *  one, all that could be a name (its words, and two or three together, as consonants). */
export interface Tale { words: ReadonlySet<string>; cast: ReadonlyMap<string, string>; heard: ReadonlySet<string> }
export function taleWords(text: string): Tale {
  const words = new Set<string>(), cast = new Map<string, string>(), heardIn = new Set<string>(); const t = text.replace(/https?:\S+/g, ' ').normalize('NFKC');
  if ((t.match(/\p{Script=Arabic}/gu)?.length ?? 0) * 2 > (t.match(/\p{L}/gu)?.length ?? 0)) {
    const ws = fold(t).match(/\p{Script=Arabic}+/gu) ?? []; const ps = ws.map((w) => [arBones(w), arBones(w.replace(/^[وفبلك](?=\p{L}{3})|^ال/u, ''))]);
    ps.forEach(([whole, short], i) => { for (const p of new Set([whole, short])) { heardIn.add(p); for (let n = 1, join = p; n < 3 && ps[i + n]; n++) { join += ps[i + n][0]; if (join.length < 13) heardIn.add(join); } } }); return { words, cast, heard: heardIn };
  }
  const all = t.replace(/[’‘]/g, "'").match(/[\p{Script=Latin}\p{M}][\p{Script=Latin}\p{M}'-]*/gu) ?? []; if (all.length < 6) return { words, cast, heard: heardIn };
  const low = new Set(all.filter((w) => /^\p{Ll}/u.test(w))); const small = new Set([...low].map((w) => w.split("'")[0]));
  if ([...ENGLISH].filter((w) => low.has(w)).length > 3) for (const w of all) { const x = stem(w.toLowerCase().split("'")[0].replace(/-/g, '')); if (x.length > 2 && !PLAIN.has(x) && !PLAIN.has(w.toLowerCase())) words.add(x); }
  // (A capital at the head of a sentence says nothing; nor do any where every word has one.)
  if (small.size * 2 > all.length * 0.6) for (const m of t.matchAll(/(?<![.!?…:"“”«»\n-]\s*)(?<=[\p{L}\p{N},;)]\s+)(\p{Lu}[\p{L}\p{M}'’-]{2,})/gu)) { const w = m[1].replace(/['’]s$/, ''); if (small.has(w.toLowerCase())) continue; const b = bones(w.replace(/[-'’]/g, '')); if (b.length > 2) cast.set(w.toLowerCase(), b); }
  return { words, cast, heard: heardIn };
}
/** How far two texts tell one story: 'same' where a quarter of the shorter one's words stand in the other (of two stories
 *  taken by chance one pair in a hundred shares a sixth) or the names of its people do, in another script; 'other' where two
 *  long ones have next to nothing in common; null where nothing can be said. */
export function sameStory(a: readonly Tale[], b: readonly Tale[]): 'same' | 'other' | null {
  let most = -1, long = false;
  for (const x of a) for (const y of b) {
    const s = Math.min(x.words.size, y.words.size); if (s > 9) { let n = 0; for (const w of x.words) if (y.words.has(w)) n++; most = Math.max(most, n / s); long ||= s > 19; }
    for (const [p, q] of [[x, y], [y, x]]) if (p.cast.size && q.heard.size) { const met = new Set([...p.cast.values()].filter((v) => q.heard.has(v))); if ([...met].some((v) => v.length > 4) || (met.size > 1 && [...met].join('').length > 6)) return 'same'; }
  }
  return most >= 0.25 ? 'same' : long && most <= 0.06 ? 'other' : null;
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
  [/\b(?:remake|reboot|kai|shin|neo|new season|reborn|re)\b|リメイク|新章|重[制製]版|리메이크/u, 'new'], [/\b(?:final|last) (?:season|arc|stage)\b|最終章|完結[編篇]|완결편/u, 'final'], [/\b(?:anthology|ansorojii)(?: (?:comics?|manga))?\b|アンソロジー(?:コミック)?|앤솔(?:로지)?/u, 'anthology'], [/(?:\b(?:4|four|yon)[ -]?(?:koma|panels?)|[4４四]コマ|4컷|四格)(?: ?(?:comics?|manga|漫画|만화))?/u, 'koma'], [/\b(?:short stor(?:y|ies)|tanpen ?shuu?|collection|illustrations?|art ?book|fan ?book|guide ?book)\b|短[編篇]集|画集/u, 'book'],
  [/\bnovels?\b|小説|소설|روايه/u, 'novel'], [/(?:[+＋]|\bplus)$|(?:[+＋]|\bplus)(?= ?[-–—~〜～:：(])/u, 'plus'],
];
/** «Second Season», «Segunda temporada», «Deuxième partie»: the second, the third, the fourth. */
const ORDINALS = ['second segunda segundo seconda deuxieme zweite zweiter ikinci', 'third tercera terceira terza troisieme dritte dritter ucuncu', 'fourth cuarta quarta quatrieme vierte vierter dorduncu'].map((l) => l.split(' ')), SEASON = new RegExp(`(?:^|[^\\p{L}])(${ORDINALS.flat().join('|')}) (?:season|stage|series|temporada|parte|saison|partie|staffel|teil|stagione|sezon|kisim)$`, 'u');
const HEAD_END = /\s*(?:[~〜～―—–]|(?<!\S)-|-(?!\S)|[:：|(（[［「『“"]|, )/u;
/** The first part of a name, before its subtitle: a number stands at the end of it or of the whole. */
const heads = (s: string): string[] => { const x = s.replace(/[~〜～―—\s!?.♡♥☆★]+$/u, ''); const m = HEAD_END.exec(x); return m && m.index > 1 ? [x, x.slice(0, m.index)] : [x]; };
/** What a name says of which part, version or side of a work it is; empty for the work itself (its first part included). */
export const partMarks: (title: string) => ReadonlySet<string> = keep((title) => {
  const out = new Set<string>(); const s = fold(title).replace(/(?<=\p{L})['’](?=\p{L})/gu, '').replace(/(?<=\p{L})-(?=\p{L})/gu, ' ');
  // (Only at the end of the name or of its first half, or in brackets: «After the Rain», «If I Were You» are names.)
  const ends = heads(s); const inner = [...[...s.matchAll(/[([（［~〜～—–-]\s*([^)\]）］~〜～]{2,40})[)\]）］~〜～]?/gu)].map((m) => m[1].trim()), /[:：]\s*([^:：]{2,40})$/u.exec(s)?.[1].trim() ?? ''].filter(Boolean);
  for (const [re, what] of MARKS) for (const x of [...ends, ...inner]) { const m = re.exec(x); if (m && (m.index + m[0].length >= x.length - 1 || (inner.includes(x) && m.index === 0))) { out.add(what); break; } }
  const num = (w: string): string | null => (/^\d{1,3}(?:\.\d)?$/.test(w) ? String(Number(w)) : ROMAN.includes(w) && w !== 'i' ? String(ROMAN.indexOf(w) + 1) : NUMBERS[w] ?? null);
  for (const x of ends) {
    const m = /(?:^|[^\p{L}\p{N}])(?:(?:part|season|series|vol(?:ume)?|book|act|arc|chapter|ch|ep(?:isode)?|dai|no|s|v|الجزء|الموسم|جزء|موسم|part\.)[ .:#-]*)?([\p{L}\p{N}.]+)$/u.exec(x), k = m && m.index > 0 ? m[1] : null;
    const worded = m && /(?:part|season|series|vol(?:ume)?|book|act|arc|dai|الجزء|الموسم|جزء|موسم)[ .:#-]*[\p{L}\p{N}.]+$/u.test(m[0]); const n = k && (/^\d|^[ivx]+$/.test(k) || worded) ? num(k) : null; if (n && n !== '1' && n !== '0') out.add(`n${n}`); else if (n === '0') out.add('before');
    const o = /\b(\d+)(?:st|nd|rd|th) (?:season|part|stage|series)\b|(?:第 ?(\d+|[一二三四五]) ?[部季期]|시즌 ?(\d+)|(\d+) ?(?:기|부))$/u.exec(x); const v = o && (o[1] ?? o[2] ?? o[3] ?? o[4]); const w = v ? NUMBERS[v] ?? v : null; if (w && w !== '1') out.add(`n${w}`);
    const w2 = SEASON.exec(x)?.[1]; if (w2) out.add(`n${ORDINALS.findIndex((l) => l.includes(w2)) + 2}`);
    const joined = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Arabic}](\d{1,2}(?:\.\d)?)$/u.exec(x); if (joined && joined[1] !== '1' && !/^0/.test(joined[1])) out.add(`n${Number(joined[1])}`);
  }
  return out;
});
const digitsIn = (names: readonly string[]): Set<string> => new Set(names.flatMap((n) => fold(n).match(/\d+(?:\.\d+)?/g) ?? []).map((n) => String(Number(n))));
/** Whether the names of two entries differ by such a mark: then a story they share, or makers, prove nothing. (A number that
 *  stands in both, wherever, is a part of the name: «No. 8», «8-gou».) */
export const marksDiffer = (a: readonly string[], b: readonly string[]): boolean => marksBeyond(a, b) || marksBeyond(b, a);
/** … and whether it is the first that bears one the second does not. */
export function marksBeyond(a: readonly string[], b: readonly string[]): boolean {
  const x = new Set(a.flatMap((n) => [...partMarks(n)])); if (!x.size) return false; const y = new Set(b.flatMap((n) => [...partMarks(n)])), has = digitsIn(b); return [...x].some((m) => !y.has(m) && !(m[0] === 'n' && has.has(m.slice(1))));
}
const VOLUME = /^(.*\p{L}.*?)[\s:：,–—-]*(?:(?:第\s*)?(\d{1,3})\s*[巻卷권]|(?<!\p{L})v(\d{2,3})|(?<!\p{L})(vol(?:ume)?[. ]*)(\d{1,3}))$/iu;
/** Which volume of a series an upload is, when a name of it says so for certain: «… 07巻», «… V09», in a site's own category
 *  for volumes (`bound`) also «… Vol. 7». («… 2» alone is a sequel as often.) */
export function volumeOf(names: readonly string[], bound: boolean): number | null {
  const ns = new Set(names.flatMap((n) => { const m = VOLUME.exec(n.trim()); return m && (!m[4] || bound) ? [Number(m[2] ?? m[3] ?? m[5])] : []; })); return ns.size === 1 ? [...ns][0] || null : null;
}
/** A name of that upload without the volume's number: the series'. */
export const withoutVolume = (name: string, n: number): string => { const x = name.trim().replace(new RegExp(`[\\s:：,–—-]*(?:第\\s*0*${n}\\s*[巻卷권]?|(?<![\\p{L}\\p{N}])v(?:ol(?:ume)?)?[. ]*0*${n}|(?<!\\p{N})0*${n}\\s*[巻卷권]?)$`, 'iu'), '').trim(); return /\p{L}/u.test(x) ? x : name; };
/** Whether the one is another part than the other by its number: «Diary 2», «Diary 4», «Diary». */
export function otherPart(a: readonly string[], b: readonly string[]): boolean {
  const of = (l: readonly string[]): Set<string> => new Set(l.flatMap((n) => [...partMarks(n)]).filter((m) => m[0] === 'n' && /\d/.test(m))); const x = of(a), y = of(b); if (!x.size && !y.size) return false; const da = digitsIn(a), db = digitsIn(b);
  return x.size && y.size ? ![...x].some((m) => y.has(m)) : ![...x].some((m) => db.has(m.slice(1))) && ![...y].some((m) => da.has(m.slice(1)));
}
/** What is said of the copy, after a name. */
const OF_COPY = /^(?:raws?|uncensored|decensored|censored|uncut|official|unofficial)$/;
/** «Knight Next Generation», «Knight Z» beside «Knight»: a word or two more and no stroke before them, which is how a work
 *  that follows another is called as often as not. (More words, or some behind a stroke, are a line under the title.) */
const goesOn = (a: string, b: string): boolean => { if (a.length < 4 || b.length <= a.length || !b.startsWith(a)) return false; const rest = b.slice(a.length); if (/^\s*[^\s\p{L}\p{N}]/u.test(rest)) return false; const ws = rest.split(/[^\p{L}\p{N}\p{M}]+/u).filter((w) => w && !OF_COPY.test(w)); return UNSPACED.test(rest) ? rest.trim().length < 5 : /^\s/.test(rest) && ws.length > 0 && ws.length < 3; };
/** Words that name two sides of one thing: «Boys' Side», «Girls' Side». */
const SIDES = 'boy girl|boys girls|man woman|men women|male female|otoko onna|danshi joshi|older younger|elder younger|big little|ane imouto|ani otouto|brother sister|white black|shiro kuro|light dark|day night|summer winter|haru aki|natsu fuyu|east west|north south|left right|angel devil|tenshi akuma'.split('|').map((x) => x.split(' '));
const plainWords: (t: string) => ReadonlySet<string> = keep((t) => new Set(fold(t).replace(/['’]s?\b/g, '').split(/[^\p{L}\p{N}\p{M}]+/u)));
/** Whether two titles, near as they are, may well be two works': one goes on where the other ends, or they name two sides. */
export function besideEach(a: string, b: string): boolean {
  const x = fold(a).replace(/[^\p{L}\p{N}\p{M}]+$/u, ''), y = fold(b).replace(/[^\p{L}\p{N}\p{M}]+$/u, ''); if (goesOn(x, y) || goesOn(y, x)) return true;
  const p = plainWords(a), q = plainWords(b); return SIDES.some(([m, n]) => (p.has(m) && q.has(n) && !p.has(n) && !q.has(m)) || (p.has(n) && q.has(m) && !p.has(m) && !q.has(n)));
}
/** Romanised Japanese however it was written down: long vowels, doubled letters, si/shi, tu/tsu, wo/o, «Geemu» for «Game». */
const LOANS: Record<string, string> = Object.fromEntries('game:gemu,geemu,gamu|skill:sukiru,sukil|harem:haremu,haaremu|cheat:chito,chiito|level:reberu,rebel|party:pati,paati,paatii|dungeon:danjon,danjion|elf:erufu,eruf|slime:suraimu|class:kurasu|black:burakku,buraku|white:howaito|life:raifu|slow:suro,suroo|story:sutori,sutoorii|love:rabu|online:onrain|academy:akademi,akademii|drama:dorama|heroine:hiroin|master:masuta,masutaa|quest:kuesuto|magic:majikku,majiku|boss:bosu|mob:mobu|rank:ranku|tamer:teima,teimaa|summoner:samona|hunter:hanta,hantaa|stream:sutorimu|lady:redi,redii|gal:gyaru,gyal|otaku:wotaku|healer:hira,hiiraa|knight:naito'.split('|').flatMap((x) => { const [to, from] = x.split(':'); return from.split(',').map((f) => [f, to]); }));
const heard: (w: string) => string = keep((w) => (LOANS[w] ?? w).replace(/tch/g, 'ch').replace(/ou|oh(?![aeiou])/g, 'o').replace(/(.)\1+/g, '$1').replace(/ei/g, 'e').replace(/sy(?=[auo])/g, 'sh').replace(/ty(?=[auo])/g, 'ch').replace(/[zdj]y(?=[auo])/g, 'j').replace(/tu/g, 'tsu').replace(/t(?=i)/g, 'ch').replace(/s(?=i)/g, 'sh').replace(/[zd](?=i)/g, 'j').replace(/hu/g, 'fu').replace(/w(?=[io])/g, '').replace(/m(?=[bp])/g, 'n').replace(/l/g, 'r').replace(/v/g, 'b').replace(/dz/g, 'z'));
const LITTLE = new Set(['the', 'a', 'an']);
/** A name by ear: how two hands write down one name, with what is only the copy's left out («… Raw», «… Uncensored»), the
 *  articles, a plural's s, «+» for «Plus». Equal ones are one name only when something else says so. */
export const earTitle: (title: string) => string = keep((title) => {
  const f = fold(title).replace(/['’`´]/g, '').replace(/&/g, ' and ').replace(/[+＋](?=\s*(?:$|[-–—~〜～:：(]))/g, ' plus '); let ws = f.split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean);
  while (ws.length > 1 && OF_COPY.test(ws[ws.length - 1])) ws = ws.slice(0, -1);
  if (ws.length > 1) ws = ws.filter((w) => !LITTLE.has(w));
  return ws.map((w) => (/^[a-z]+$/.test(w) ? (w === 'ha' ? 'wa' : w === 'he' ? 'e' : heard(w.length > 3 && /[^sui]s$/.test(w) ? w.slice(0, -1) : w)) : w)).join('');
});
/** Words so common in titles that they tell no work apart, though they are long: romanised Japanese ones. */
const COMMON = new Set('monogatari tomodachi yakusoku hatsukoi onnanoko otokonoko itadakimasu arigatou sayonara ohayou oyasumi osananajimi houkago isekai seikatsu nichijou koibito imouto otouto oneesan oniisan oneesama oniisama okaasan otousan obasan ojisan hitozuma himegoto kamisama ousama oujisama ohimesama ojousama ojosama yuuwaku ryoujoku saimin densetsu boukensha bouken doukyuusei senpai kouhai yuusha akuyaku reijou akuma tenshi onegai omoide hajimete futarikiri hitorijime tonari natsuyasumi fuyuyasumi aishiteru daisuki suki kataomoi ryouomoi himitsu kekkon shinkon rikon furin uwaki haitoku shitsuji joshikousei danshikousei joshidaisei sensei okusan okusama shoujo shounen tantei satsujin sekai tasogare yuugure hanayome hanamuko otomodachi watashi watashitachi bokutachi oretachi anata minna kazoku kyoudai shimai futago ookami usagi neko inu sakura hanabi tsukiyo mangetsu mikazuki hoshizora aozora umibe maid gakuen koukousei chuugakusei amayadori kagerou yumemiru yurikago omocha okinawa hokkaido toukyou tokyo osaka kyoto nagasaki hiroshima yokohama kitakubu seitokai akogare komorebi hatsujou choukyou monzetsu mesuochi kakurenbo onigokko mayonaka yoake asagao himawari ajisai tanpopo kingyo kitsune hitsuji amanojaku hanafuda tsubasa kagami inazuma shinigami nekomata kamikakushi orihime tanabata omikuji mizutama konpeitou shabondama kuchinashi higanbana hoozuki yozakura shiosai hidamari yakimochi wagamama namida kokoro shiawase okaeri tadaima itazura mabataki kuchizuke kuchibiru yubisaki kutsushita megane manatsu mafuyu hatsuyuki harukaze akizora hoshikuzu nagareboshi hitomebore kurayami tokimeki yuuutsu tameiki hitorigoto tsumibito uragiri kodomo otona ningyou ningyo inochi kioku mahoutsukai majutsushi kyuuketsuki kaibutsu bakemono youkai doubutsu suizokukan toshokan bijutsukan hoshigaki amedama tamagoyaki hanazono hikari tsukikage hanakotoba mitsuami sentaku kaidan hyakumonogatari akaito arekore tokubetsu nakayoshi nakanaori jikoshoukai shoutaijou yubikiri tegami okurimono takaramono kisetsu harumachi yukidaruma nettaiya hanamizuki yasashisa tenkousei kateikyoushi ryokan onsen mizugi seifuku kanojo kareshi goshujinsama meido okuchi oppai oshiri oyako musume chichioya hahaoya obaachan ojiichan'.split(' ').map(heard));
/** Four beats or more, written in romanised Japanese: «Minamoto», «Kagedoramaru». */
const BEATS = /^(?:(?:[kgsztdnhbpmyrwfj]|ch|sh|ts|[kgnhbpmr]y)?[aeiou]|n(?![aeiouy])){4,}$/;
const BEATS_ALONE = /^(?:(?:[kgsztdnhbpmyrwfj]|ch|sh|ts|[kgnhbpmr]y)?[aeiou]|n(?![aeiouy])){5,}$/;
/** Whether an equal name can hardly be another work's: four words or more, eight letters where words are not set apart, or a
 *  name that is no common word («Kagedoramaru», «Minamoto Days»; not «Kakurenbo»). */
export function telling(title: string): boolean {
  const f = fold(title); const tight = (f.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/gu) ?? []).length; if (tight * 2 > f.replace(/[^\p{L}\p{N}]/gu, '').length) return tight >= 8;
  const ws = [...new Set(f.replace(/(?<=\p{L})['’](?=\p{L})/gu, '').split(/[^\p{L}\p{N}\p{M}]+/u))].filter(Boolean); if (ws.length > 3) return ws.join('').length > 11;
  return ws.some((w) => { const h = heard(w); return (ws.length > 1 ? BEATS : BEATS_ALONE).test(h) && !COMMON.has(h) && !COMMON.has(h.replace(/(?:san|chan|kun|sama)$/, '')); });
}
const STOP = new Set('the and but for with from that this into about when who his her him she you your they their its was are have has had been will not all out only just over after before no ni wa ga wo to de mo ka na kara made shita suru sareta shite node kedo dake datta desu'.split(' '));
/** The words of a name by ear, those of three letters marked: they tell two names apart («Cat Diary», «Dog Diary»), but do
 *  not make them one. */
export const longWords: (t: string) => ReadonlySet<string> = keep((t) => new Set(fold(t).replace(/['’]/g, '').split(/[^\p{L}\p{N}\p{M}]+/u).filter((w) => (w.length > 2 || /^[\db-ce-hj-lp-rv-z]\d*$/.test(w)) && !STOP.has(w)).map((w) => (w.length < 4 && !/^\d/.test(w) ? `·${w}` : /^[a-z]+$/.test(w) ? heard(/[^sui]s$/.test(w) ? w.slice(0, -1) : w) : w))));
/** How far two names say the same in nearly the same words: the long words they share out of all of the longer one's; 0 with
 *  fewer than three. */
export function sameWords(a: string, b: string): { part: number; shared: number } {
  const x = longWords(a), y = longWords(b); let n = 0, long = 0; for (const w of x) if (y.has(w)) { n++; if (w[0] !== '·') long++; } return { part: long < 3 ? 0 : n / Math.max(x.size, y.size), shared: long };
}
/** The words by which `sameWords` can find it, for looking only at names that may be nearly the same; none for a short name. */
export const findWords = (t: string): string[] => { const l = [...longWords(t)].filter((w) => w[0] !== '·'); return l.length < 3 ? [] : l.slice(0, 8); };

/* ---------- who made it ---------- */
/** Sites for comics and houses that stand where the artist should: nobody made a work because of them. */
const HOUSES = new RegExp('^(?:top ?toon|toomics|lezhin(?: comics)?|bomtoon|tappytoon|tapas|(?:line |naver )?webtoons?|naver(?: webtoon)?|kakao ?(?:page|webtoon|entertainment)|daum(?: webtoon)?|ridi(?:books)?|manta(?: comics)?|pocket ?comics|comico|piccoma|kuaikan(?: manhua| comics)?|bili ?bili(?: comics| manga)?|tencent(?: comics| animation(?: and comics)?)?|ac ?qq|ink ?r|mangatoon|webcomics|red ?ice(?: studio)?|redice studio|contents ?lab\\.? ?blue|ylab|copin(?: comics)?|mr\\.? ?blue|peanu ?toon|anytoon|shueisha|kodansha|kadokawa|shogakukan|square enix|탑툰|투믹스|레진(?:코믹스)?|네이버(?: ?웹툰)?|카카오(?:페이지|웹툰)|레드아이스(?: ?스튜디오)?|봄툰|리디|腾讯动漫|騰訊動漫|快看漫画|哔哩哔哩漫画)$', 'u');
/** A name that stands on every such upload, and nobody's. */
const NOBODYS = /^(?:(?:pixiv )?fan ?box|fantia|patreon|fansly|only ?fans|pixiv|various|artist ?cg|fakku|irodori comics)$/;
/** Houses whose name alone is a person's as well («kakao» draws manga): a house only beside a webtoon. */
const EITHER = /^(?:kakao|카카오)$/u;
export const isHouse = (name: string, webtoon = false): boolean => { const n = fold(name).replace(/[.,]/g, '').trim(); return HOUSES.test(n) || NOBODYS.test(n) || (webtoon && EITHER.test(n)); };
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
function voices(name: string): { parts: string[]; korean: string[]; /** … with «eo» written «u» (Seong, Sung). */ short: string[] } {
  const k = kanaSound(name); const ps = k ? [k] : fold(name).replace(/(?<=\p{L})['’`-](?=\p{L})/gu, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean); if (!ps.every((p) => /^[a-z0-9]+$/.test(p))) return { parts: [], korean: [], short: [] };
  return { parts: ps.map(heard), korean: ps.map((p) => heard(korean(p))), short: ps.map((p) => heard(korean(p.replace(/eo/g, 'u')))) };
}
const rounds = (ps: string[]): string[] => (ps.length < 5 ? ps.map((_, i) => [...ps.slice(i), ...ps.slice(0, i)].join('')) : [ps.join('')]);
/** The ways a name sounds: two people who share one may be one, written down by two customs («Kisiwada Wotome», «KISHIWADA
 *  Otome»; «ののぽん», «Nonopon»). Enough only on a work that is one for another reason. */
export const soundsOf: (name: string) => readonly string[] = keep((name) => { const v = voices(name); return v.parts.length ? [...new Set([[...v.parts].sort().join(''), ...rounds(v.parts), ...rounds(v.korean), ...rounds(v.short)])].filter((x) => x.length > 2) : []; });
/** Whether two names differ in so many letters at most. */
export function letters(a: string, b: string, most: number): boolean {
  if (Math.abs(a.length - b.length) > most) return false; let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const r = [i]; let least = i; for (let j = 1; j <= b.length; j++) { r[j] = Math.min(prev[j] + 1, r[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (r[j] < least) least = r[j]; } if (least > most) return false; prev = r; }
  return prev[b.length] <= most;
}
/** Two letters that changed places in a name of six or more («Kitnao»). */
const slipped = (a: string, b: string): boolean => { if (a.length !== b.length || a.length < 6) return false; let i = 0; while (i < a.length && a[i] === b[i]) i++; return i < a.length - 1 && a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2); };
/** Whether two names sound like one person: equal by ear, a letter or so apart in a long one, two letters changed round, or
 *  one half of the other («Tarouji», «Tarouji Uta»). */
export const soundAlike = (a: string, b: string): boolean => {
  if (slipped(fold(a).replace(/[^\p{L}\p{N}]/gu, ''), fold(b).replace(/[^\p{L}\p{N}]/gu, ''))) return true;
  const x = soundsOf(a), y = soundsOf(b); if (x.some((p) => y.some((q) => p === q || (Math.min(p.length, q.length) > 6 && letters(p, q, Math.min(p.length, q.length) > 11 ? 2 : 1))))) return true;
  const p = voices(a).parts, q = voices(b).parts, [s, l] = p.length < q.length ? [p, q] : [q, p]; return s.length === 1 && l.length > 1 && s[0].length > 4 && l.includes(s[0]);
};
/** Whether two people have a whole long name in common («Kitano Haru», «Kitano Group»): one of them read another way, perhaps. */
export const shareNamePart = (a: string, b: string): boolean => { const x = voices(a).parts, y = voices(b).parts; return x.length > 1 && y.length > 1 && x.some((p) => p.length > 4 && y.includes(p)); };
/** Two lists of who made a work: how many they share (`by ear` counts those that only sound alike), whether one side is
 *  whole in the other, and whether each names somebody the other does not. */
export function makersOf(a: readonly string[], b: readonly string[], keysOf: (name: string) => readonly string[]): { shared: number; whole: boolean; split: boolean; ear: boolean } {
  const hit = (p: string, q: string): 0 | 1 | 2 => (keysOf(p).some((k) => keysOf(q).includes(k)) ? 2 : soundAlike(p, q) ? 1 : 0); let ear = false; const lone = (x: readonly string[], y: readonly string[]): number => x.filter((p) => { let best = 0; for (const q of y) best = Math.max(best, hit(p, q)); if (best === 1) ear = true; return !best; }).length;
  const la = lone(a, b), lb = lone(b, a); return { shared: Math.min(a.length - la, b.length - lb), whole: a.length > 0 && b.length > 0 && (!la || !lb), split: la > 0 && lb > 0, ear };
}

/* ---------- which entries are worth weighing, though they share no name ---------- */
export interface Traits { /** One of each text it has. */ prints: readonly Print[]; /** Its titles, then its other names. */ names: readonly string[]; titles: number; /** Keys of who made it. */ who: readonly string[] }
export interface Likeness { /** sameText. */ text: number; /** A title of one is a name of the other by ear. */ ear: boolean; /** sameWords of a title of one and a name of the other. */ words: number; /** A long title of one is how a name of the other begins, by ear. */ head: boolean }
const NONE: Likeness = { text: 0, ear: false, words: 0, head: false };
/** (Thirty letters: eight words or so. Shorter ones are what a family of works is called.) */
const begins = (a: string, b: string): boolean => { const x = earTitle(a), y = earTitle(b), [s, l] = x.length < y.length ? [x, y] : [y, x]; return s.length > 29 && l.length > s.length + 2 && l.startsWith(s); };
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
    let best = 0, head = false; list[i].names.forEach((p, m) => list[j].names.forEach((q, o) => { if (m < list[i].titles || o < list[j].titles) { if (best < 1) best = Math.max(best, sameWords(p, q).part); head ||= begins(p, q); } })); if (best >= 0.5 || head) put(i, j, { words: best, head });
  }
  return out;
}
