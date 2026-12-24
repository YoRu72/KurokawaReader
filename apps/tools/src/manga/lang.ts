// Languages of titles, synopses and releases. Every catalogue writes them its own way ('es-la', 'zh-hk', 'ja-ro'): here
// they become one tag (BCP 47), so a reader's choice is compared once and the same everywhere.
import type { Lang } from './types';

/** Nobody said which language it is. */
export const UNKNOWN: Lang = 'und';
const NAMED: Record<string, Lang> = {
  'es-la': 'es-419', 'zh-hk': 'zh-Hant', 'zh-tw': 'zh-Hant', 'zh-mo': 'zh-Hant', 'zh-cn': 'zh-Hans', 'zh-sg': 'zh-Hans',
  'ja-ro': 'ja-Latn', 'ko-ro': 'ko-Latn', 'zh-ro': 'zh-Latn', jp: 'ja', kr: 'ko', cn: 'zh-Hans', tw: 'zh-Hant',
  '': UNKNOWN, all: UNKNOWN, multi: UNKNOWN, other: UNKNOWN, unknown: UNKNOWN,
};
/** A catalogue's or a source's language code as one tag. */
export function langTag(raw: string | null | undefined): Lang { const r = raw ?? ''; let t = tags.get(r); if (t === undefined) { if (tags.size > 2000) tags.clear(); tags.set(r, (t = tagOf(r))); } return t; }
const tags = new Map<string, Lang>(); // (asked for every name of every work of a list, of a few codes that come again and again)
function tagOf(raw: string): Lang {
  const k = raw.trim().replace(/_/g, '-').toLowerCase(); if (k in NAMED) return NAMED[k];
  const [base, ...rest] = k.split('-'); if (!/^[a-z]{2,3}$/.test(base)) return UNKNOWN;
  return [base, ...rest.map((p) => (p.length === 4 ? p[0].toUpperCase() + p.slice(1) : p.length === 2 ? p.toUpperCase() : p))].join('-');
}
const base = (l: Lang): string => l.split('-')[0];
const script = (l: Lang): string | undefined => l.split('-').find((p) => p.length === 4);
/** How near two languages are: 2 the same, 1 the same language written or spoken elsewhere, 0 not the same. A language in
 *  Latin letters (rōmaji) is never the language itself; Chinese in one script is still read by the other's readers. */
export function langMatch(a: Lang, b: Lang): 0 | 1 | 2 {
  const x = langTag(a), y = langTag(b);
  if (x === UNKNOWN || y === UNKNOWN) return 0;
  if (x === y) return 2;
  if (base(x) !== base(y) || (script(x) === 'Latn') !== (script(y) === 'Latn')) return 0;
  return 1;
}
/** The first of `wanted` that `have` offers: exactly, else the same language elsewhere. */
export function pickLang(have: readonly Lang[], wanted: readonly (Lang | undefined)[]): Lang | undefined {
  for (const w of wanted) { if (!w) continue; const hit = have.find((l) => langMatch(l, w) === 2) ?? have.find((l) => langMatch(l, w) === 1); if (hit) return hit; }
  return undefined;
}

const count = (s: string, re: RegExp): number => s.match(re)?.length ?? 0;
/** The common small words of the languages written in Latin letters: enough to tell them apart in a paragraph. */
const SMALL: Record<string, RegExp> = {
  en: /(?<!\p{L})(?:the|and|of|to|is|his|her|with|that|who|when|but|from)(?!\p{L})/gu,
  fr: /(?<!\p{L})(?:le|la|les|des|une|est|dans|qui|pour|avec|son|sur|mais)(?!\p{L})/gu,
  es: /(?<!\p{L})(?:el|los|las|una|que|con|por|para|pero|su|del|como)(?!\p{L})/gu,
  pt: /(?<!\p{L})(?:o|os|um|uma|que|com|não|para|mas|seu|sua|do|da|em)(?!\p{L})/gu,
  de: /(?<!\p{L})(?:der|die|das|und|ist|ein|eine|mit|von|nicht|sich|auf)(?!\p{L})/gu,
  it: /(?<!\p{L})(?:il|gli|una|che|con|per|non|suo|della|del|sono|ma)(?!\p{L})/gu,
  id: /(?<!\p{L})(?:yang|dan|di|dengan|untuk|ini|itu|dari|tidak|adalah|seorang)(?!\p{L})/gu,
  tr: /(?<!\p{L})(?:ve|bir|bu|için|ile|olan|ama|onun|daha|gibi)(?!\p{L})/gu,
  vi: /(?<!\p{L})(?:và|của|là|một|không|người|với|cho|trong|được)(?!\p{L})/gu,
  pl: /(?<!\p{L})(?:i|się|na|jest|nie|który|która|jego|że|przez)(?!\p{L})/gu,
};
/** The language a text is written in, told from its letters (a source says which language its site is in, not which one a
 *  synopsis was copied in): `hint`, the source's own, wins whenever the letters allow it. */
export function guessLang(text: string, hint?: Lang): Lang {
  const s = text.normalize('NFKC'); const h = langTag(hint);
  const arabic = count(s, /[؀-ۿ]/g), kana = count(s, /[぀-ヿ]/g), hangul = count(s, /[가-힣]/g), han = count(s, /[一-鿿]/g), cyr = count(s, /[Ѐ-ӿ]/g), thai = count(s, /[฀-๿]/g), latin = count(s, /[A-Za-zÀ-ɏḀ-ỿ]/g);
  const top = Math.max(arabic, kana + han, hangul, cyr, thai, latin); if (!top) return h;
  const own = (codes: string[], other: Lang): Lang => (codes.includes(base(h)) && script(h) !== 'Latn' ? h : other);
  if (top === arabic) return own(['ar', 'fa', 'ur', 'ckb'], /[پچژگ]/.test(s) ? 'fa' : 'ar');
  if (top === hangul) return 'ko';
  if (top === kana + han) return kana ? 'ja' : own(['zh'], 'zh');
  if (top === cyr) return own(['ru', 'uk', 'bg', 'sr', 'kk', 'mn', 'be'], /[іїєґ]/i.test(s) ? 'uk' : 'ru');
  if (top === thai) return 'th';
  const low = s.toLowerCase(); let best: Lang = UNKNOWN, n = 1;
  for (const [l, re] of Object.entries(SMALL)) { const c = count(low, re); if (c > n || (c === n && l === base(h))) { best = l; n = c; } }
  if (best !== UNKNOWN) return best === base(h) ? h : best;
  // (Too short to tell: the site's own language when it is written in Latin letters.)
  return ['ar', 'fa', 'ur', 'ja', 'ko', 'zh', 'ru', 'uk', 'th', 'bg', 'und'].includes(base(h)) ? UNKNOWN : h;
}
