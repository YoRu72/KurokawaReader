// Two font names compared as people write them. A subtitle says «AF_El Khobar» or «A-OTF Folk Pro-En B»; a source, or
// the font's own name table, says «Al Khobar», «الخبر» or «FolkPro-Bold». Each name is taken apart — foundry mark,
// core, the cut (Std, Pro, Pr6N…), weight and style, version —, the cores compared, and the parts that differ lower
// the score. A different width, number or foundry is another font: 0. Pure; tests/fontnetmatch.cjs has the table.
import { normFamily, baseName } from './normalise';

/** Taken as the font asked for. */
export const STRONG = 0.8;
/** Taken only with proof from the file itself: the letters of the subtitle's own (non-Latin) script. */
export const WEAK = 0.66;

/** Foundry marks put before a family's name (lower case). The Japanese ones also mean a cut (Std, Pro…) may be left out. */
const JP = new Set(['aotf', 'gotf', 'uotf', 'apotf', 'potf', 'fot', 'df', 'dfp', 'dfg', 'dfhs', 'hg', 'hgp', 'hgs', 'ar', 'arp', 'nis', 'ro', 'tb', 'iwa', 'nudmotoya', 'motoya', 'swis']);
const FOUNDRY = new Set([...JP, 'af', 'acs', 'mcs', 'skr', 'ge', 'aga', 'ae', '29lt', 'lt', 'itc', 'hy', 'hyh', 'yd', 'fz', 'svn', 'utm', 'uvn', 'uvf', 'vni', 'kfgqpc', 'adobe', 'linotype', 'monotype', 'bt', 'ef', 'urw', 'ff', 'az', 'ah', 'fs', 'sc', 'rtl', 'jf', 'b', 'w', 'a', 'm', 's', 'tt', 'mb']);
/** Those that are also ordinary words or letters: a foundry only when joined with «_» or «-». */
const JOINED_ONLY = new Set(['ar', 'ge', 'a', 'w', 'm', 's', 'sc', 'ro', 'tt', 'ff', 'fs', 'mb', 'adobe', 'ah', 'tb', 'lt']);
/** Morisawa's «A-OTF», «G-OTF», «A P-OTF»…: one word. */
const MARK = /^\s*(a[\s-]?p|[agup])[\s-]?otf[\s_-]+/i;
const CUT = /^(std|stdn|pro|pron|pr5|pr5n|pr6|pr6n|upr|upron|proe)$/;
/** Style words (as normalise.ts reads them) and the one- and two-letter weights Japanese foundries use after the cut. */
const STYLE = new Set(['regular', 'normal', 'book', 'roman', 'plain', 'bold', 'italic', 'oblique', 'slanted', 'light', 'thin', 'hairline', 'medium', 'heavy', 'black', 'semibold', 'demibold', 'extrabold', 'ultrabold', 'extralight', 'ultralight', 'semilight', 'extrablack', 'ultrablack', 'extraheavy', 'bolditalic', 'lightitalic', 'mediumitalic', 'blackitalic', 'it', 'bd', 'rg', 'ultra', 'extra', 'semi', 'demi', 'super', 'extrab', 'reg', 'med', 'ital']);
const LETTER: Record<string, number> = { el: 200, l: 300, r: 400, m: 500, db: 600, d: 600, b: 700, eb: 800, h: 800, e: 800, ub: 900, u: 900 };
/** Marks some foundries put after the name («… SIL», «… BT»); a release may drop them. */
const AFTER = new Set(['sil', 'mt', 'bt', 'lt']);
const NOISE = new Set(['font', 'fonts', 'ttf', 'otf', 'ttc', 'truetype', 'opentype', 'download', 'free', 'خط', 'خطوط']);
const ARTICLE = /^(el|al|ul|ال)(?=.{3})/;

export interface Parts {
  foundry: string; core: string[]; cut: string; weight: number | null;
  /** A cut or a foundry of the Japanese kind, or Japanese, Chinese or Korean letters. */
  cjk: boolean;
}
const ARABIC = /[\u0600-\u06ff]/;
/** Letters, digits and spaces made one way: full-width forms, Arabic marks, forms and digits, Latin accents. */
function plain(s: string): string {
  return s.trim().replace(/^@/, '').normalize('NFKC')
    .replace(/[\u064b-\u065f\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/[ىی]/g, 'ي').replace(/ک/g, 'ك').replace(/ة/g, 'ه')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
    .replace(/[\u00c0-\u024f]/g, (c) => c.normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
}
/** The words of a name: split at spaces and marks, at «aB», «ABc» and «1Ab»; a cut's «N» kept with it. */
function split(s: string): string[] {
  return s.replace(/\b(v|ver|version)[.\s]*\d+(\.\d+)*\b/gi, ' ').replace(/(^|[\s_-])\d+(\.\d+)+(?=$|[\s_-])/g, ' ')
    .replace(/(Std|Pro|Pr5|Pr6|UPr|UPro)\s?-?N(?![a-z])/g, (_m, c: string) => ` ${c}n `)
    .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2').replace(/(\d)(\p{Lu}\p{Ll})/gu, '$1 $2')
    .toLowerCase().split(/[^\p{L}\p{N}+]+/u).filter(Boolean);
}
const kept = new Map<string, Parts>();
/** A name taken apart (the last few hundred remembered: a list of thousands is compared with one name asked). */
export function partsOf(name: string): Parts {
  const had = kept.get(name); if (had) return had; const p = read(name); if (kept.size > 400) kept.clear(); kept.set(name, p); return p;
}
function read(name: string): Parts {
  let s = plain(name); let foundry = '';
  if (MARK.test(s)) { foundry = 'aotf'; s = s.replace(MARK, ''); }
  else {
    // (A short mark joined by «_»: a foundry's, known or not; one of the list by itself: only when more follows.)
    const m = /^([A-Za-z0-9]{1,6})([\s_-]+)(?=.{3})/.exec(s); const w = m?.[1].toLowerCase() ?? '';
    if (m && ((m[2].includes('_') && (FOUNDRY.has(w) || /^[A-Z0-9]{1,4}$/.test(m[1]) || w.length === 1)) || (FOUNDRY.has(w) && !JOINED_ONLY.has(w) && (w !== 'b' || /^B [A-Z]/.test(s))))) { foundry = w; s = s.slice(m[0].length); }
    else { const g = /^(DFP|DFG|DFHS|HGP|HGS|ACS|MCS|AF)(?=[A-Z][a-z])/.exec(s); if (g) { foundry = g[1].toLowerCase(); s = s.slice(g[0].length); } }
  }
  if (/^(df|hg)/.test(foundry)) foundry = foundry.slice(0, 2);
  const every = split(s); const told = every.filter((x) => !NOISE.has(x)); const w = told.length ? told : every; let cut = ''; let weight: number | null = null; let cjk = JP.has(foundry) || /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(s);
  // (From the end: style words, a weight number, then — past a cut — its subset word and the letter weights.)
  const at = w.findIndex((x, i) => i > 0 && CUT.test(x));
  if (at > 0) {
    const rest = w.slice(at + 1); const known = rest.every((x) => STYLE.has(x) || x in LETTER || /^w?\d{1,3}$/.test(x) || /^(en|jis|kana)$/.test(x));
    if (known) { cut = w[at]; for (const x of rest) weight = LETTER[x] ?? weight; w.length = at; if (/^(pr5|pr6|stdn|pron|upr)/.test(cut)) cjk = true; }
  }
  while (w.length > 1) { const x = w[w.length - 1]; if (STYLE.has(x) || /^([1-9]00|w[1-9])$/.test(x) || (cjk && foundry !== '' && x in LETTER)) { weight = LETTER[x] ?? weight; w.pop(); continue; } break; }
  if (!foundry && w.length > 1 && AFTER.has(w[w.length - 1])) foundry = w.pop()!;
  return { foundry, core: w, cut, weight, cjk };
}
/** The weight a Japanese foundry's letter asks for («…Pro B» → 700); null for none. */
export const letterWeight = (name: string): number | null => partsOf(name).weight;

/** Latin spellings of one word brought together (Arabic names have no one Latin spelling). */
const soft = (s: string): string => s.replace(ARTICLE, '').replace(/ee|ei|ey|ie/g, 'i').replace(/oo|ou/g, 'u').replace(/o/g, 'u').replace(/e/g, 'i').replace(/y(?![aiu])/g, 'i').replace(/a[h]$/, 'a').replace(/q/g, 'k').replace(/dj|g/g, 'j').replace(/th/g, 't').replace(/(.)\1+/g, '$1');
const AR_CONS: Record<string, string> = { ب: 'b', ت: 't', ث: 't', ج: 'j', ح: 'h', خ: 'x', د: 'd', ذ: 'd', ر: 'r', ز: 'z', س: 's', ش: 'c', ص: 's', ض: 'd', ط: 't', ظ: 'z', غ: 'g', ف: 'f', ق: 'k', ك: 'k', ل: 'l', م: 'm', ن: 'n', ه: 'h', پ: 'p', چ: 'c', ژ: 'z', گ: 'j' };
/** The consonants of an Arabic or a Latin-spelled Arabic name, word by word (an article alone, and an «h» or «ه» that
 *  ends a word, left out): what the two spellings share. */
const bones = (core: string[]): string => core.filter((x) => !/^(el|al|ul|ال)$/.test(x)).map(bone).join('');
function bone(s: string): string {
  const t = s.replace(ARTICLE, '');
  const c = ARABIC.test(t) ? [...t.replace(/ه$/, '')].map((x) => AR_CONS[x] ?? '').join('')
    : t.replace(/kh/g, 'x').replace(/sh|ch/g, 'c').replace(/gh/g, 'G').replace(/th/g, 't').replace(/dh/g, 'd').replace(/dj|g/g, 'j').replace(/G/g, 'g').replace(/q/g, 'k').replace(/h$/, '').replace(/[aeiouwy]/g, '');
  return c.replace(/(.)\1+/g, '$1');
}
/** Longest name old Windows programs could write (LF_FACESIZE less its end): a name of exactly this length may be cut. */
const FACE_MAX = 31;

/** While a list is only being read (tapNames): told every name compared, as it is written there. */
let tap: ((names: string[]) => void) | null = null;
/** `fn` — a source's own way of finding one font in its answer — run so that nothing is found: `on` gets instead every
 *  name it looked at. That is how one definition serves both the player (one font) and the search (all it lists). */
export function tapNames<T>(on: (names: string[]) => void, fn: () => T): T { const was = tap; tap = on; try { return fn(); } finally { tap = was; } }
/** How far `offered` is the font `asked` names: 1 the same, 0 another. */
export function matchScore(asked: string, offered: string): number {
  if (tap) { tap([offered]); return 0; }
  const na = normFamily(asked), nb = normFamily(offered); if (!na || !nb) return 0; if (na === nb) return 1;
  const a = partsOf(asked), b = partsOf(offered); const ca = a.core.join(''), cb = b.core.join(''); if (!ca || !cb) return 0;
  if (a.foundry && b.foundry && a.foundry !== b.foundry) return 0;
  let s = 0; const digits = (x: string): string => x.replace(/\D+/g, ' ').trim();
  if (ca === cb) s = 1;
  else {
    const cut = asked.trim().replace(/^@/, '').length === FACE_MAX; const fa = split(plain(asked)).join(''), fb = split(plain(offered)).join('');
    if (cut && fa.length >= 14 && fb.startsWith(fa)) return 0.9;
    if (digits(ca) !== digits(cb)) return 0;
    const arA = ARABIC.test(ca), arB = ARABIC.test(cb);
    if (ca.replace(ARTICLE, '') === cb.replace(ARTICLE, '') && ca.replace(ARTICLE, '').length >= 4) s = 0.94;
    else if (arA !== arB) { const x = bones(a.core), y = bones(b.core); s = x.length >= 3 && x === y ? 0.84 : 0; }
    // (Only for a name with a foundry's mark is another spelling the same font: «Playwrite CO» and «… CU», «Molle» and
    // «Mooli» are not. Without one the file has to prove it.)
    else if (!arA && Math.min(ca.length, cb.length) >= 5 && soft(ca).length >= 4 && soft(ca) === soft(cb)) s = a.foundry || b.foundry ? 0.85 : 0.7;
  }
  if (!s) return 0;
  if (!!a.foundry !== !!b.foundry) s *= 0.93;
  if (a.cut !== b.cut) { if (!a.cut || !b.cut) s *= a.cjk || b.cjk ? 0.84 : 0.5; else s *= 0.98; }
  return s;
}
/** What two names have in common when matchScore gives them anything (a name cut at 31 letters aside): a list of
 *  thousands is looked up by these instead of being compared name by name. */
export function matchKeys(name: string): string[] {
  const core = partsOf(name).core; const c = core.join(''); const b = bones(core); return [...new Set([`n${normFamily(name)}`, `s${soft(c)}`, ...(b.length >= 3 ? [`b${b}`] : [])])];
}
/** Whether a listed name is the font asked for, by its name alone; `weak`: also one its file must still prove. */
export const isMatch = (asked: string, offered: string, weak = false): boolean => matchScore(asked, offered) >= (weak ? WEAK : STRONG);
/** The best-named of a list, or null when none is the font asked. */
export function bestMatch<T>(asked: string, list: T[], nameOf: (x: T) => string | string[], min = WEAK): T | null {
  if (tap) { for (const x of list) { const ns = nameOf(x); tap(Array.isArray(ns) ? ns : [ns]); } return null; }
  let best: T | null = null, top = 0;
  for (const x of list) { const ns = nameOf(x); for (const n of Array.isArray(ns) ? ns : [ns]) { const s = matchScore(asked, n); if (s >= min && s > top) { top = s; best = x; if (s === 1) return x; } } }
  return best;
}

const cap = (x: string): string => (/^[a-z]/.test(x) ? x[0].toUpperCase() + x.slice(1) : x);
/** The names a source is asked by, in order, each once: as written, its family alone, then — only for a name that has
 *  such parts — without the foundry's mark, with the other article, a doubled letter written once, without the cut. A
 *  plain name («Open Sans») gives one or two; one with an article («El Marbat») is asked without it too: a site's own
 *  search may know the word alone. */
export function askNames(name: string, max = 5): string[] {
  const whole = name.trim().replace(/^@/, '').trim(); const out: string[] = []; const seen = new Set<string>();
  const add = (x: string): void => { const t = x.replace(/\s+/g, ' ').trim(); const k = t.toLowerCase(); if (t && normFamily(t) && !seen.has(k)) { seen.add(k); out.push(t); } };
  add(whole); add(baseName(whole));
  const p = partsOf(whole); const words = p.core.map(cap);
  if (p.foundry || p.cut || /_/.test(whole) || p.cjk || /^(el|al)[\s-]+\S/i.test(whole)) {
    const core = words.join(' '); if (p.cut) add(`${core} ${cap(p.cut).replace(/n$/, 'N')}`); add(core);
    const art = /^(el|al)$/i.exec(words[0] ?? ''); if (art && words.length > 1) { const rest = words.slice(1).join(' '); add(`${/^el$/i.test(art[1]) ? 'Al' : 'El'} ${rest}`); add(rest); }
    if (/[a-z]{4,}([bcdfgklmnprstvz])\1$/i.test(core)) add(core.slice(0, -1));
  }
  return out.slice(0, max);
}
