// How the three searches — across books, in the open book, in a PDF — find words: one set of rules, giving where each
// match begins and how long it is (it may be longer than what was typed).
//  - Words are compared by their search form (formats/types.ts searchFormOf: harakat, tatweel, letter variants aside).
//  - Between two words may stand any run of spaces and punctuation and a footnote's number — «قال الشيخ كلمة» finds
//    «قال الشيخ(١): كلمة» — but never '\n', which the open book's text has between two blocks.
//  - A query with ء ؤ ئ is looked for as it is written first, whatever the letter that carries the hamza: the search form
//    drops a lone hamza, and «ماء» was found in every «ما». Only when that finds nothing at all is it looked for loosely
//    (books printed without hamza), and last as the Quran's script writes it (waysOf: whoever searches goes through them).
//  - A whole word is one also with an Arabic particle or pronoun joined to it (src/clitics.ts).
import { searchFormOf } from './formats/types';
import { joinsWord } from './clitics';

export type Way = 'hamza' | 'plain' | 'quran';
export interface Rules { exact?: boolean; wholeWord?: boolean; way?: Way }
/** One thing to look for. `raw`: in the text as written (its white space as single characters, see `flat`), else in its
 *  search form. `next`: the first match at or after `from` — where it begins, and its length. */
export interface Term { raw: boolean; next(text: string, from: number): [number, number] | null }

/** The text as written, every white space a plain space (one for one, so places stay): a '\n' in it would be a block's end. */
export const flat = (s: string): string => s.replace(/[^\S ]/g, ' ');
/** Too short to be searched for: one letter — unless it is a word by itself (漢). */
export const tooShort = (q: string): boolean => q.length < 2 && !/\p{Script=Han}/u.test(q);

/** The ways to look for `query`, one after the other until one finds something in all that is searched. */
export function waysOf(query: string, exact = false): Way[] {
  if (exact) return ['plain'];
  const form = searchFormOf(query);
  return [...(/[ءؤئ]/.test(query) ? ['hamza' as const] : []), 'plain', ...(/[ء-ي]ا[ء-ي]|(?:^|[ وف])[يه]ا /.test(form) ? ['quran' as const] : [])];
}

const L = '\\p{L}\\p{M}\\p{N}';
const SIGN = `[^${L}\\n]`;
const CALL = `[(\\[](?=[^()\\[\\]\\n]*\\p{N})[^()\\[\\]\\n]{1,8}[)\\]]`; // «(١)», «[٤٦/ب]»
/** Between two words (the number: a footnote's, against the word or the punctuation after it — not after a number). */
const gap = (afterNumber: boolean): string => (afterNumber ? `(?=${SIGN})(?:${SIGN}*${CALL})?${SIGN}*`
  : `(?=\\p{N}{0,3}${SIGN})(?:\\p{N}{1,3}(?=${SIGN}))?(?:${SIGN}*${CALL}|${SIGN}*[^\\s${L}]\\p{N}{1,3}(?=${SIGN}))?${SIGN}*`);
const escaped = (s: string): string => s.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');

// ---- the text as written: a pattern of letter classes
const MARK = '\\u0300-\\u036f\\u0591-\\u05c7\\u0640\\u064b-\\u065f\\u0670\\u06d6-\\u06ed\\u00ad\\u200b-\\u200f\\u202a-\\u202e\\u2066-\\u2069\\ufe00-\\ufe0f\\ufeff';
const HAMZA = '(?:[ءؤئأ\\ufe80\\ufe83-\\ufe86\\ufe89-\\ufe8c]|[اويىـ]\\u0654)';
// (The end of «شيء»: a hamza by itself or on a yeh after the yeh, or on the yeh alone — «شئ» —, never on an alef or a waw: «شأن».)
const AFTER_YEH = '(?:[ءئ\\ufe80\\ufe89-\\ufe8c]|[يىـ]\\u0654)', ON_YEH = '(?:[ئ\\ufe89-\\ufe8c]|[يى]\\u0654)';
let alike: Map<string, string> | null = null;
/** A letter of the search form as a class of the letters it stands for. */
function classOf(c: string): string {
  if (!alike) {
    alike = new Map();
    for (const [from, to] of [[0x21, 0x6ff], [0x1e00, 0x1eff], [0xfb50, 0xffee]]) for (let i = from; i <= to; i++) {
      const x = String.fromCharCode(i), f = searchFormOf(x);
      if (f.length === 1 && f !== x) alike.set(f, (alike.get(f) ?? '') + x);
    }
  }
  const more = alike.get(c);
  return more ? `[${(c + more).replace(/[\\\]^-]/g, '\\$&')}]` : escaped(c);
}
function writtenPattern(word: string, way: Way): string {
  const strict = way === 'hamza', skip = strict ? `[${MARK}]*` : `[${MARK}ء]*`;
  let letters = [...word].filter((c) => /[ءؤئ]/.test(c) || searchFormOf(c)), tail = '';
  // («شئ» and «شيء» are one word: a last hamza on a yeh, or after it. For «شيء» the hamza on the yeh ends the word, but for
  // an alef or a pronoun: «شئت» and «سئل» are others.)
  if (strict && /[يىی]ء$|ئ$/.test(letters.join(''))) {
    const short = letters[letters.length - 1] === 'ئ'; letters = letters.slice(0, short ? -1 : -2);
    tail = `(?:${classOf('ي')}${skip}${AFTER_YEH}|${ON_YEH}${short ? '' : `(?=${skip}(?:[اهك]|[^\\p{L}\\p{M}]|$))`})${skip}`;
  }
  // (The Quran's script writes ءا for the آ a word begins with.)
  return (way === 'quran' && letters[0] === 'آ' ? `(?:ء[${MARK}]*)?` : '') + letters.map((c, i) => {
    if (/[ءؤئ]/.test(c)) return strict ? HAMZA + skip : way === 'quran' ? `(?:${HAMZA}|[اويى])?${skip}` : [...searchFormOf(c)].map((x) => classOf(x) + skip).join('');
    if (c === 'ة' && i === letters.length - 1) return `[${classOf('ه').slice(1, -1)}ت]${skip}`; // («مدرسة» in «مدرسته»: see whole)
    return [...searchFormOf(c)].map((x) => (x === 'ا' && way === 'quran' && i && i < letters.length - 1 ? `(?:${classOf(x)}|و?\\u0670)` : classOf(x)) + skip).join('');
  }).join('') + tail;
}

const WORD = /[\p{L}\p{M}\p{N}]/u;
/** The match as a whole word — with what Arabic joins to it, when the query is Arabic there —, or null. */
function whole(text: string, at: number, len: number, arabic: boolean, feminine: boolean, exact: boolean): [number, number] | null {
  if (exact && /\p{M}/u.test(text[at + len] ?? '')) return null; // (letters exactly: «كتابٌ» is not «كتاب»)
  let s = at, e = at + len;
  while (s > 0 && at - s <= 12 && WORD.test(text[s - 1])) s--;
  while (e < text.length && e - at - len <= 12 && WORD.test(text[e])) e++;
  if (!arabic) return s === at && e === at + len ? [at, len] : null;
  const after = text.slice(at + len, e).replace(/\p{N}+$/u, ''); // (a footnote's number against the word is no part of it)
  const word = text.slice(at, at + len);
  // (ة is ت before a pronoun, and ت alone is another word: «مدرسة» is in «مدرستهم», not in «مدرست».)
  if (feminine && /ت[\u064b-\u065f\u0670\u0640]*$/.test(word) && !after) return null;
  return joinsWord(text.slice(s, at), word, after) ? [s, at + len + after.length - s] : null;
}

/** What to look for: the query as one phrase, or (`each`) every word of it, once each. */
export function compile(query: string, o: Rules = {}, each = false): Term[] {
  const way = o.way ?? 'plain', arabic = /[ء-ي]/.test(query);
  const raw = !!o.exact || (arabic && (!!o.wholeWord || way !== 'plain'));
  const all = (raw ? query : searchFormOf(query)).trim().split(/\s+/).filter((w) => w && (o.exact || /[ءؤئ]/.test(w) || searchFormOf(w)));
  if (!all.length) return [];
  const trim = (w: string, start: boolean, end: boolean) => { let x = w; if (start) x = x.replace(new RegExp(`^${SIGN}+`, 'u'), ''); if (end) x = x.replace(new RegExp(`${SIGN}+$`, 'u'), ''); return x; };
  let words = o.exact ? all : all.map((w, i) => trim(w, each || i > 0, each || i < all.length - 1)).filter(Boolean);
  if (!words.length) words = all;
  if (each) words = words.filter((w, i) => words.indexOf(w) === i);
  const term = (list: string[]): Term => {
    const pattern = (w: string) => (o.exact || !raw ? escaped(w) : writtenPattern(w, way));
    const literal = list.length === 1 && (o.exact || !raw) ? list[0] : '';
    const between = (w: string) => (o.exact ? '\\s+' : gap(/\p{N}$/u.test(w)));
    // (There «يا» and «ها» are one with the next word, their alef a small one: «يَٰٓأَيُّهَا».)
    const joined = (w: string) => (way === 'quran' && /^[وف]?[يه]ا$/.test(w) ? `(?:${pattern(w)}${between(w)}|${writtenPattern(w.slice(0, -1), way)}\\u0670[${MARK}]*)` : pattern(w) + between(w));
    const re = literal ? null : new RegExp(list.map((w, i) => (i === list.length - 1 ? pattern(w) : joined(w))).join(''), raw ? 'gu' : 'guy');
    // (The Quran's script is known by its small alef: a text without one was looked through already.)
    const known = way === 'quran' ? ['\u0670'] : raw ? [] : list;
    const joins = arabic && /^[^\p{L}]*[ء-ي]/u.test(list[0]) && /[ء-ي][^\p{L}\p{N}]*$/u.test(list[list.length - 1]), feminine = /ة$/.test(list[list.length - 1]);
    const core = (text: string, from: number): [number, number] | null => {
      if (!re) { const i = text.indexOf(literal, from); return i < 0 ? null : [i, literal.length]; }
      if (from === 0 && known.some((w) => !text.includes(w))) return null;
      if (raw) { re.lastIndex = from; const m = re.exec(text); return m && m[0] ? [m.index, m[0].length] : null; }
      // (A phrase, only where its first word stands: a pattern over the whole text is ten times slower.)
      for (let i = text.indexOf(list[0], from); i >= 0; i = text.indexOf(list[0], i + 1)) { re.lastIndex = i; const m = re.exec(text); if (m) return [i, m[0].length]; }
      return null;
    };
    if (!o.wholeWord) return { raw, next: core };
    return { raw, next: (text, from) => {
      for (let m = core(text, from); m; m = core(text, m[0] + 1)) { const w = whole(text, m[0], m[1], joins, feminine && !o.exact, !!o.exact); if (w) return w; }
      return null;
    } };
  };
  return each ? words.map((w) => term([w])) : [term(words)];
}

/** A phrase looked for in a whole book (`run`: once through it) one way after the other, until something is found. */
export async function eachWay<T>(query: string, run: (term: Term) => Promise<T[]>, live?: () => boolean, o: Rules = {}): Promise<T[]> {
  for (const way of waysOf(query, o.exact)) {
    const [term] = compile(query, { ...o, way }); if (!term) break;
    const hits = await run(term); if (hits.length || (live && !live())) return hits;
  }
  return [];
}

/** What a result was found by, carried to the reader: the words as written, those on both sides of them, and how far into
 *  the chapter or page they stood (0 to 1). */
export interface Place { match: string; before: string; after: string; at: number }
const lettersOf = (form: string): string => form.replace(/[^\p{L}\p{N}]+/gu, '');
/** Those very words in a text (its search form): of the places that have them — over a line's or a block's end too —, the
 *  one whose surroundings agree best; null when none does. */
export function locate(form: string, p: Place): [number, number] | null {
  const words = searchFormOf(p.match).split(/\s+/).filter(Boolean); if (!words.length) return null;
  const REACH = 25, b = lettersOf(searchFormOf(p.before)).slice(-REACH), a = lettersOf(searchFormOf(p.after)).slice(0, REACH);
  const re = new RegExp(words.map(escaped).join('\\s*'), 'gu');
  let best: [number, number] | null = null, most = Math.min(4, a.length + b.length), far = Infinity;
  for (let m = re.exec(form); m; m = re.exec(form)) {
    const end = m.index + m[0].length;
    const left = lettersOf(form.slice(Math.max(0, m.index - 60), m.index)), right = lettersOf(form.slice(end, end + 60));
    let n = 0; while (n < b.length && n < left.length && b[b.length - 1 - n] === left[left.length - 1 - n]) n++;
    let k = 0; while (k < a.length && k < right.length && a[k] === right[k]) k++;
    // (Words repeated with the same words round them: the one nearest to where it stood.)
    const off = Math.abs(m.index / form.length - p.at);
    if (n + k > most || (n + k === most && off < far)) { best = [m.index, m[0].length]; most = n + k; far = off; }
  }
  return best;
}
