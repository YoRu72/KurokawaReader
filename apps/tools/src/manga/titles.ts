// A manga's title, read: what is its name, and what is only said about this copy of it (coloured, a book version, the
// language, the group, a one-shot, «Ch. 1-3», «(C102) [Circle (Artist)] … (Parent) [English]»). What is read off is kept as
// fields. A mark that could as well be part of the name («Manga …», an unknown bracket) stays in it, and the name without it
// is given as a doubt: works.ts believes one only with more proof. Two titles are the same when their names fold to the same
// letters, in any script. An equal title alone never joins two works: parts of a series, a pilot and the series, a novel and
// its comic often share one.
import { fold } from '../util/arNorm';
import { foldHan } from './han';
import { langMatch, UNKNOWN } from './lang';
import type { EditionId, Lang, Work, WorkTitle } from './types';

const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii'];
/** What was worked out of a text, kept: a screen of works is put together again with every answer that comes in. */
function keep<T>(make: (s: string) => T, max = 20_000): (s: string) => T { const had = new Map<string, T>(); return (s) => { let v = had.get(s); if (v === undefined) { if (had.size >= max) had.clear(); had.set(s, (v = make(s))); } return v; }; }
/** A name as it is put to a catalogue or a source: with the plain signs of a keyboard. (Asked for «Hell’s Paradise», AniList
 *  brings other works than for «Hell's Paradise»; sources and phones write the first.) */
export const askable = (s: string): string => s.replace(/[’‘ʼ´`＇]/g, "'").replace(/[“”„＂]/g, '"').replace(/[‐‑‒–—―]/g, '-').replace(/\s+/g, ' ').trim();
/* ---------- the same name, however it is written ---------- */
/** Long vowels of romanised Japanese written the three ways they are (Shounen, Shōnen, Shonen). */
const longVowels = (s: string): string => s.replace(/ou|oo/g, 'o').replace(/uu/g, 'u');
/** A title's name as compared: no case, accents, spaces or punctuation; every script kept; «wo» and «o», «gyaru» and
 *  «gal» are one word romanised two ways. */
export const normTitle: (title: string) => string = keep((title) => {
  // («HUNTER×HUNTER», «OPM × Dangan Tenshi»: most sites write the sign as an x.)
  const f = foldHan(fold(title).replace(/(?<=[\p{L}\p{N}] ?)×(?= ?[\p{L}\p{N}])/gu, 'x')).replace(/&/g, ' and ').replace(/[+＋](?=\s*(?:$|[-–—~〜～:：(]))/g, ' plus ').replace(/\bwo\b/g, 'o').replace(/\bgyaru\b/g, 'gal').replace(/\b(part|season|vol|volume|book|act) ([ivx]+)\b/g, (all, w: string, r: string) => (ROMAN.includes(r) ? `${w} ${ROMAN.indexOf(r) + 1}` : all));
  const bare = longVowels(f.replace(/[^\p{L}\p{N}\p{M}]+/gu, ''));
  // (A title made only of signs — «×××», «!?» — is compared as it stands.)
  return bare || f.replace(/\s+/g, '');
});
export type Script = 'latin' | 'arabic' | 'hangul' | 'cjk' | 'cyrillic' | 'other';
export const scriptOf = (s: string): Script => (/\p{Script=Latin}/u.test(s) ? 'latin' : /\p{Script=Arabic}/u.test(s) ? 'arabic' : /\p{Script=Hangul}/u.test(s) ? 'hangul' : /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(s) ? 'cjk' : /\p{Script=Cyrillic}/u.test(s) ? 'cyrillic' : 'other');

/* ---------- what a title says besides the name ---------- */
const words = (s: string): Set<string> => new Set(s.split('|').map((w) => fold(w)));
const COLOUR = words('color|colour|cor|cores|colored|coloured|colorized|colourized|colorised|colourised|colors|colours|couleur|couleurs|colorido|colorida|coloreado|coloreada|colori|farbe|farbig|renkli|berwarna|цветная|цветной|цвете|ملون|ملونة|بالألوان|カラー|カラー版|フルカラー|フルカラー版|彩色|彩色版|全彩|全彩版|컬러|컬러판|풀컬러');
const FAN = words('fan|fans|fanmade|amateur|unofficial|неофициальный|неофициальная|المعجبين');
/** Words that may stand beside a colour or edition word without changing what it says. */
const FILLER = words('official|officiel|officielle|oficial|ufficiale|offizielle|full|complete|digital|version|ver|edition|edicion|edicao|volume|volumes|vol|comics|comic|webtoon|release|a|em|en|in|the|todo|versao|версия|издание|в|公式|版|رسمي|رسمية|نسخة|النسخة|الرسمية');
/** «… version», «… edition» of the same pages: a book of a web comic, a new printing. */
const EDITION = words('book|print|printed|remastered|remaster|uncensored|censored|deluxe|omnibus|collected|collectors|collector|bunko|revised|new|reprint|perfect|premium|hd|hq|kanzenban|tankobon|tankoubon|wide|digital|complete|full|definitive|black|anniversary|master|masters|ultimate|library|eternal|colossal|hardcover|vizbig|signature|box|set|boxset|all in one');
/** … and those that say it alone, in a bracket. (Folded text.) */
const BOOKS = /^(?:kanzen|bunko|shin ?sou?|ai ?zou?|wide)[ -]?ban$|^(?:tank(?:ou?|ō)bon|omnibus|deluxe|vizbig|remaster(?:ed)?|volumes?(?: (?:version|ver|edition))?|box ?set|\d in \d(?: \S+)?|all in one(?: edition)?)$/;
const EDITION_HEAD = words('version|ver|edition|edicion|edicao|версия|издание|版');
/** Said of the copy, never part of the name (a bracket holding only these is dropped). */
const COPY = words('scan|scans|scanlation|scanlated|official|manga|manhwa|manhua|comic|comics|webtoon|ongoing|hiatus|hq|hd|translated|translation|translate|sub|subbed|version|ver|مترجم|مترجمة|مترجمه|مستمرة|مانجا|مانغا|مانهوا|مانها|رسمي|漫画|漫画版|マンガ|コミック|コミック版|コミックス|コミカライズ|만화|単行本|单行本|単話|単話版|分冊版|合本版|通常版|限定版|連載中|連載|连载中|连载|進行中|进行中|연재|연재중|翻訳|翻译|번역');
const RAW = words('raw|raws|生肉|خام');
const DONE = words('completed|complete|finished|finish|end|fin|完|完結|完结|완결|완|مكتملة|مكتمل|منتهية|منتهي|завершено|completo|terminado');
const DIGITAL = words('digital|dl|dl版|ebook|電子版|电子版|デジタル版|디지털');
const LANGS = new Map<string, Lang>(Object.entries({
  en: 'english|eng|en|英訳|英語|英文|영문|영어|الإنجليزية|إنجليزي', ar: 'arabic|ar|عربي|عربية|العربية|بالعربية|بالعربي', ja: 'japanese|jpn|ja|jp|日本語|일본어', ko: 'korean|kor|ko|kr|한글|한국어|한글판|韓国語|韓国翻訳|韩文', zh: 'chinese|chi|zh|cn|中文|中国語|中国翻訳|中國翻譯|中国翻译|汉化|漢化|简体|簡體|简体中文|繁体|繁體|繁体中文|繁體中文|중국어',
  fr: 'french|fr|francais|française|vf|vostfr|fra', es: 'spanish|es|esp|espanol|castellano|spa', 'es-419': 'latino', de: 'german|deutsch|ger', it: 'italian|italiano|ita', pt: 'portuguese|portugues|pt|por', 'pt-BR': 'br|ptbr', id: 'indonesian|indonesia|indo|id|bahasa', tr: 'turkish|turkce|türkçe|tr', ru: 'russian|ru|rus|русский|на русском', vi: 'vietnamese|vi|vn|tiếng việt', th: 'thai|ไทย|แปลไทย|ภาษาไทย', pl: 'polish|polski',
}).flatMap(([l, w]) => w.split('|').map((x) => [fold(x), l] as const)));
const NOVEL = /^(?:light |web )?novels?$|^(?:ln|wn)$|^رواي[هة]$|^(?:ライト)?ノベル$|^小説$|^소설$|^라이트 ?노벨$|^轻小说$|^輕小說$/;
const ONESHOT = /^(?:one ?shot|ワンショット|読み?切り?|读切|讀切|단편|단편만화|短篇|短編|ваншот|و?ا?ن ?شوت|فصل واحد|tek bolum)$/;
/** The story that came before the series of its name, or its advance chapter. */
const PILOT = /^(?:pilot(?: version| chapter)?|pre ?seriali[sz]ation|promo(?:tional)?(?: (?:one ?shot|chapter))?|сингл|пролог|連載前|파일럿)$/;
const DOUJIN = /\bdoujin(?:shi)?\b|\bdj\b ?-|同人|동인지|دوجينشي/;
const DOUJIN_ONLY = /^(?:doujin(?:shi)?|dj|同人誌?|同人志|동인지|دوجينشي)$/;
const UNCENSORED = /^(?:de ?censored|un ?censored|uncen|無修正|无修正|無碼|无码|무수정|노모|sin censura|sem censura|non censure|без цензуры|(?:غير|بدون) (?:محجوبه?|مراقبه?|حجب|رقابه))(?: (?:version|ver|edition|版))?$/;
const CENSORED = /^(?:censored|有碼|有码|修正版?|محجوبه?)$/;
const ADULT = /^(?:r ?-?18 ?[+g]?|18 ?\+|\+ ?18|19 ?\+|nsfw|adults?(?: only| version)?|成人向け?|成年コミック|19금|성인|للكبار(?: فقط)?)$/;
const GROUP = /(?:^|[ _])(?:scans?|scanlations?|scantrad|translations?|translators?|tl|fansubs?|subs|team|group|project)(?:$|[ _])|[汉漢]化|字幕|翻[訳译譯]|번역|(?:^| )(?:فريق|ترجمه)(?:$| )/;
const EVENT = /^(?:c ?\d{2,3}|(?:コミケ|コミックマーケット|comic ?market|comiket|comitia|コミティア|例大祭|reitaisai|サンクリ|サンシャインクリエイション|sunshine creation|comic1|紅楼夢|歌姫庭園|ぷにケット|こみトレ|comitre|エアコミケ|air comiket|ac|sc|超同人祭|砲雷撃戦|みみけっと|mimiket).{0,24}\d.{0,12}|エアコミケ|サークル.+)$/;
const MAGAZINE = /(?:19|20)\d\d ?(?:[-/.]|年) ?\d{1,2}(?: ?月号?)?$|^(?:comic|コミック|週刊|月刊|weekly|monthly) .*\d/;
/** A bracket that names another work beside the one whose name it follows: never read as a mere remark. */
const ANOTHER = /\d|\b(?:remake|reboot|after|sequel|prequel|extra|side|spin|season|part|special|gaiden|another|zero|next|final|anthology|bonus|new|ex|alternative|if|i{1,3}|iv|v|ss)\b|続|续|外伝|番外|特別|リメイク|後日談|アンソロジー|その後|외전|특별|리메이크|시즌|الجزء|الموسم|قصه جانبيه/;
const BRACKET = /[([{｛【（［「『〈《〔]([^()[\]{}｛｝【】（）［］「」『』〈〉《》〔〕]*)[)\]}｝】）］」』〉》〕]/g;
const tokens = (s: string): string[] => fold(s).split(/[^\p{L}\p{N}\p{M}+]+/u).filter(Boolean);
const lettered = (s: string): boolean => /[\p{L}\p{N}]/u.test(s);

/** What a title says of the copy, beside its edition. */
export interface TitleMarks {
  edition?: EditionId; label?: string;
  format?: Work['format'];
  /** «Pre-Serialization», «Pilot», «Promo»: a series of the same name came of it, and is another work. */
  pilot?: boolean;
  doujinshi?: boolean;
  /** For adults, as against a version for everybody. */
  adult?: boolean;
  lang?: Lang; group?: string;
  circle?: string; artists?: string[]; parent?: string; event?: string; magazine?: string; year?: number;
  /** The chapters or volumes this copy holds. */
  chapters?: [number, number]; volumes?: [number, number];
  complete?: boolean; raw?: boolean; digital?: boolean; uncensored?: boolean;
}
/** The name if something that may be part of it is a remark after all. */
export interface TitleDoubt {
  name: string;
  /** That something, when it could be who made it: certain once one of them is known to be the author. */
  who?: string[];
  /** … when it could be the name again in other words: certain once the work is known by both. */
  or?: string;
  /** Nothing more than possible. */
  weak?: boolean;
  /** That something is what this copy has beside the work: «… + Omake». */
  bonus?: boolean;
}
export interface TitleRead extends TitleMarks {
  /** The name without what is only said about the copy. */
  base: string;
  /** Second names given in the same line («Title | Its name in English»). */
  others?: string[];
  doubts?: TitleDoubt[];
}
type Marks = TitleMarks;
const nums = (a: string, b?: string): [number, number] | null => { const x = Number(a), y = b === undefined ? x : Number(b); return Number.isFinite(x) && Number.isFinite(y) && y >= x ? [x, y] : null; };
const span = (kind: 'chapters' | 'volumes', a: string, b?: string): Marks | null => { const r = nums(a, b); return r && { [kind]: r }; };
const DASH = '[-–—~〜～－]';
const CHAPTERS: [RegExp, 'chapters' | 'volumes'][] = [
  [new RegExp(`(?:^|[\\s,:;–—-])(?:ch(?:ap(?:ter|itre)?)?s?|chapters|cap(?:itulo|ítulo)?s?|fasl)[.:]?\\s*(\\d+(?:\\.\\d+)?)(?:\\s*(?:${DASH}|&|\\+|to)\\s*(\\d+(?:\\.\\d+)?))?$`, 'iu'), 'chapters'],
  [new RegExp(`(?:^|\\s)(?:第\\s*)?(\\d+)\\s*(?:${DASH}\\s*(?:第\\s*)?(\\d+))?\\s*(?:話|话|화|回)$`, 'u'), 'chapters'], [new RegExp(`(?:^|\\s)(\\d+)\\s*화?\\s*${DASH}\\s*(\\d+)\\s*화$`, 'u'), 'chapters'],
  [new RegExp(`(?:^|\\s)(?:الفصل|الفصول|فصل|فصول)\\s*(?:من\\s*)?(\\d+)(?:\\s*(?:${DASH}|الى|إلى|حتى)\\s*(\\d+))?$`, 'u'), 'chapters'],
  // (One volume is as often a book of its own, «… Vol. 2»: only a run of them is the copy's.)
  [new RegExp(`(?:^|[\\s,:;–—-])(?:vol(?:ume)?s?|v)[.:]?\\s*(\\d+)\\s*${DASH}\\s*(\\d+)$`, 'iu'), 'volumes'], [new RegExp(`(?:^|\\s)(?:第\\s*)?(\\d+)\\s*${DASH}\\s*(?:第\\s*)?(\\d+)\\s*(?:巻|卷|권)$`, 'u'), 'volumes'],
  [/(?:^|\s)全\s*(\d+)\s*(?:話|话|화|回)$/u, 'chapters'], [/(?:^|\s)全\s*(\d+)\s*(?:巻|卷|권)$/u, 'volumes'],
];
/** Digits of every kind as 0-9, one for one, so that places in the text stay the same. */
const digits = (s: string): string => s.replace(/[٠-٩۰-۹０-９]/g, (d) => String(d.charCodeAt(0) & 0xf));
function chapterSpan(s: string): { at: number; m: Marks } | null {
  const t = digits(s); if (!/\d/.test(t.slice(-6))) return null;
  for (const [re, kind] of CHAPTERS) { const x = re.exec(t); if (!x) continue; const whole = /^\s*全/.test(x[0]); const m = whole ? span(kind, '1', x[1]) : span(kind, x[1], x[2]); if (m) return { at: x.index, m: whole ? { ...m, complete: true } : m }; }
  return null;
}
/** Nothing but numbers of chapters, volumes and parts, as a chapter's own name begins («Vol. 2 Ch. 5», «الفصل 5»). */
const NUMBERED = /^[\p{P}\p{S}\s]*(?:(?:vol(?:ume)?|v|ch(?:ap(?:ter|itre)?)?|ep(?:isode)?|season|s|part|tome|cap(?:itulo|ítulo)?|الفصل|فصل|المجلد|مجلد|الجزء|الموسم|الحلقة|第|제|#)?[.:\s#]*\d+(?:[\d.–~〜-]*\d)?\s*(?:話|话|화|回|巻|卷|권|章)?[\p{P}\p{S}\s]*)+$/iu;
const numbered = (s: string): boolean => /\d/.test(digits(s)) && NUMBERED.test(digits(s));
/** What a bracket's words say, when they say nothing but that. */
const mark: (inner: string) => Marks | null = keep((inner) => {
  const phrase = tokens(inner).join(' '); if (!phrase) return {};
  if (NOVEL.test(phrase)) return { format: 'novel' };
  if (PILOT.test(phrase)) return { format: 'oneshot', pilot: true };
  if (ONESHOT.test(phrase)) return { format: 'oneshot' };
  if (DOUJIN_ONLY.test(phrase)) return { doujinshi: true };
  if (UNCENSORED.test(phrase)) return { uncensored: true, edition: 'other', label: inner.trim() };
  if (CENSORED.test(phrase)) return {};
  if (ADULT.test(phrase)) return { adult: true };
  if (/^(?:19|20)\d\d$/.test(phrase)) return { year: Number(phrase) };
  const run = chapterSpan(inner.trim()); if (run && run.at === 0) return run.m;
  if (BOOKS.test(phrase)) return { edition: 'other', label: inner.trim() };
  const ws = phrase.split(' ').filter((w) => !/^\d+(?:st|nd|rd|th)?$/.test(w)); if (!ws.length) return null;
  const colour = ws.some((w) => COLOUR.has(w)), fan = ws.some((w) => FAN.has(w));
  if (colour && ws.every((w) => COLOUR.has(w) || FAN.has(w) || FILLER.has(w))) return { edition: fan ? 'fan-colour' : 'colour', label: inner.trim() };
  const lang = [...ws].reverse().map((w) => LANGS.get(w)).find(Boolean);
  const plain = (w: string): boolean => LANGS.has(w) || COPY.has(w) || RAW.has(w) || DONE.has(w) || DIGITAL.has(w) || FAN.has(w);
  if (ws.every(plain)) return { ...(lang ? { lang } : {}), ...(ws.some((w) => RAW.has(w)) ? { raw: true } : {}), ...(ws.some((w) => DONE.has(w)) ? { complete: true } : {}), ...(ws.some((w) => DIGITAL.has(w)) ? { digital: true } : {}) };
  if (ws.some((w) => EDITION_HEAD.has(w)) && ws.some((w) => EDITION.has(w)) && ws.every((w) => EDITION_HEAD.has(w) || EDITION.has(w) || FILLER.has(w))) return { edition: 'other', label: inner.trim() };
  return null;
});
/** The same said without brackets, at the end: «… Color-ban», «… Digital Colored Comics», «… カラー版», «… Kanzenban». */
const TAIL_COLOUR = /[\s:,–—-]*(?:(?:\s(?:full[ -])?colou?r(?:ed)?[ -]?(?:ban|edition|version))|(?:\s(?:official|fully|digital(?:ly)?) (?:(?:official|full|digital) )*colou?red(?: comics?| edition| version)?)|(?:[:–—-]\s*(?:official |full |digital )*colou?red(?: comics?| edition| version)?)|(?:[:–—-]\s*colou?r digital)|(?:\sfull[ -]colou?r(?:ed)?)|(?:(?:フル)?カラー版)|(?:全?彩色?版)|(?:\s?(?:풀 ?)?컬러판)|(?:\s(?:بالألوان|بالالوان|(?:ال)?نسخ[ةه] (?:ال)?ملون[ةه]|الملون[ةه]?)))\s*$/iu;
const TAIL_OTHER = /[\s:,–—-]+(?:(?:kanzen|bunko|shinsou?|shinsō|aizou?|aizō|wide)[ -]?ban|完全版|文庫版|新装(?:再編)?版|愛蔵版|ワイド版|豪華版|(?:完全)?復刻版|典藏版|珍藏版|爱藏版|愛藏版|文库版|(?:완전|애장|신장|개정)판)\s*$/iu;
/** … «: The Perfect Edition», «… Deluxe Edition», «… 3-in-1», «… Omnibus». (Not «Special», «Limited», «Short Story»: those are stories of their own.) */
const TAIL_PRINT = /[\s:,–—-]+(?:(?:the )?(?:(?:perfect|deluxe|complete|definitive|ultimate|collector['’]?s?|master['’]?s?|black|library|eternal|colossal|fullmetal|hardcover|vizbig|signature|premium|revised|remastered|omnibus|\d+(?:st|nd|rd|th) anniversary|anniversary|\d[- ]in[- ]\d|all[- ]in[- ]one) )+edition|omnibus|vizbig|\d[- ]in[- ]\d)\s*$/iu;
/** Words at the end that are the copy's: never after a word they belong to («In the Raw», «Special One-Shot»). */
const TAIL_WORDS: [RegExp, Marks][] = [
  [/(?<!\b(?:the|in|a|an|of|so|and|or))[\s:,–—-]+raws?$/iu, { raw: true }], [/\s+(?:生肉|خام)$/u, { raw: true }],
  [/(?<!\b(?:special|the|a|an|my|first|last|bonus|another|and|of|manga|new))[\s:,–—-]+one[ -]?shot$/iu, { format: 'oneshot' }], [/[\s:–—-]+(?:読み?切り?|读切|讀切|단편|و?ا?ن[ -]?شوت)$/u, { format: 'oneshot' }],
  [/\s*[:–—-]\s*pilot(?: chapter| version)?$|\s+pilot chapter$|[\s:–—-]+pre-?seriali[sz]ation$/iu, { format: 'oneshot', pilot: true }],
  [/\s*[@＠]\s*comics?$/iu, {}], [/\s+(?:مترجمة?|مترجمه|بالعربية?|بالعربي|كاملة?|كامله)$/u, { lang: 'ar' }], [/\s+(?:المانجا|مانجا|مانغا|مانهوا|مانها)$/u, {}],
  [/\s+(?:Scan(?:s|trad)?\s+)?(?:VF|VOSTFR)$/u, { lang: 'fr' }], [/\s+en español$/iu, { lang: 'es' }], [/\s+완결$/u, { complete: true }],
];
const HEAD_WORDS = /^(?:مانجا|مانغا|مانجة|مانهوا|مانها|المانجا|المانهوا)\s+(?=\S)/u;
/** «Manga …», «… Manga»: as often the name itself. */
const MAYBE_WORDS = /^(?:manga|manhwa|manhua|webtoon|漫画|マンガ|만화|رواية)[\s:]+(?=\S)|[\s:–—-]+(?:manga|manhwa|manhua|webtoon|漫画|만화|english|raw scans?|colou?red|pilot|colorido|a color|en couleurs?|ملون[ةه]?)$/iu;
/** «… + Omake»: the work, and something more in the same upload. */
const BONUS = /^(.+?)\s*[+＋]\s*(?:omake|bonus|extras?|おまけ|オマケ|付録|特典|부록)(?!\p{L}).*$/iu;
const LAST = /\s*(?:\(([^()]*)\)|（([^（）]*)）|\[([^[\]]*)\]|［([^［］]*)］|【([^【】]*)】|\{([^{}]*)\})\s*$/u;
const FIRST = /^(?:\[([^[\]]+)\]|【([^【】]+)】|［([^［］]+)］)\s*/u;
const CIRCLE = /^(.+?)\s*[(（]([^()（）]+)[)）]$/u;
const quick = /[+＋([{｛【（［「『〈《〔|｜@＠/／ー版切ا-ي완편권화話话回巻卷]|colou?r|raws?$|shot$|ban$|edition$|omnibus$|vizbig$|pilot|seriali|colorido$|couleurs?$|판$|manga|manhwa|manhua|webtoon|漫画|만화|\d$|VF$|VOSTFR$| (?:-|–|—|by) |english$|español$|生肉$/iu;

function read(title: string, whole: boolean): TitleRead {
  const raw = title.normalize('NFC').replace(/\s+/g, ' ').trim(); if (!quick.test(raw) && !DOUJIN.test(fold(raw))) return { base: raw };
  const out: TitleRead = { base: raw }; const doubts: TitleDoubt[] = []; if (DOUJIN.test(fold(raw))) out.doujinshi = true;
  const take = (m: Marks): void => { const { edition, label, ...rest } = m; if (edition && (!out.edition || (out.edition === 'other' && edition !== 'other'))) { out.edition = edition; out.label = label ?? out.label; } for (const [k, v] of Object.entries(rest)) if (k === 'format' || (out as unknown as Record<string, unknown>)[k] === undefined) (out as unknown as Record<string, unknown>)[k] = v; };
  // («[Circle (Artist) Its name [English]»: the bracket was forgotten.)
  let s = raw.replace(/^\[([^[\]()]{1,60} \([^()]{1,60}\)) +(?=[^\]]*(?:\[|$))/u, '[$1] ');
  // «(C102) [Circle (Artist)] …»: a bracket before a square one, or one that names such an event.
  const ev = /^[(（]([^()（）]{1,40})[)）]\s*(?=\S)/u.exec(s); if (ev && lettered(s.slice(ev[0].length)) && (EVENT.test(fold(ev[1])) || (/^[[【［]/.test(s.slice(ev[0].length)) && !mark(ev[1])))) { out.event = ev[1].trim(); s = s.slice(ev[0].length); }
  // Marks at the front and in the middle.
  s = s.replace(BRACKET, (all, inner: string) => { const m = mark(inner); if (!m || (!lettered(inner) && inner)) return all; take(m); return ' '; }).replace(/\s+/g, ' ').trim();
  // From the end, one remark after another: brackets nobody can read are put aside, and judged when all is seen.
  const strange: { open: '(' | '['; text: string; as: string }[] = [];
  for (let again = true; again && s;) {
    again = false;
    const b = LAST.exec(s); if (b && b.index > 0 && lettered(s.slice(0, b.index))) { const inner = (b[1] ?? b[2] ?? b[3] ?? b[4] ?? b[5] ?? b[6] ?? '').trim(); const round = b[1] !== undefined || b[2] !== undefined; if (strange.length < 5 && !(FIRST.test(s) && !lettered(s.slice(0, b.index).replace(FIRST, '')))) { strange.unshift({ open: round ? '(' : '[', text: inner, as: b[0] }); s = s.slice(0, b.index).trim(); again = true; continue; } }
    // (A word after an unread bracket belongs to what that bracket is part of: only ends are cut.)
    const cut = (at: number, m: Marks): void => { if (at > 0 && lettered(s.slice(0, at)) && !/^(?:the|an?|my|our|your)$/i.test(s.slice(0, at)) && !numbered(s.slice(0, at))) { take(m); s = s.slice(0, at).replace(/[\s:,–—-]+$/, '').trim(); again = true; } };
    const c = TAIL_COLOUR.exec(s); if (c && c.index > 0 && !/\bin$/i.test(s.slice(0, c.index))) { cut(c.index, { edition: 'colour', label: c[0].replace(/^[\s:,–—-]+/, '').trim() }); continue; }
    const o = TAIL_OTHER.exec(s) ?? TAIL_PRINT.exec(s); if (o && o.index > 0) { cut(o.index, { edition: 'other', label: o[0].replace(/^[\s:,–—-]+/, '').trim() }); continue; }
    const run = chapterSpan(s);
    if (run && run.at > 0 && lettered(s.slice(0, run.at)) && !numbered(s.slice(0, run.at))) {
      // (One chapter, «Ch. 5», is less sure than «Ch. 1-3» or «全3話»; and where it may be a chapter's own name, none is cut.)
      const name = s.slice(0, run.at).replace(/[\s:,–—-]+$/, '').trim(), [a, b] = run.m.chapters ?? run.m.volumes!; if (whole && (a !== b || run.m.complete)) { cut(run.at, run.m); continue; }
      take(run.m); doubts.push({ name }); break;
    }
    for (const [re, m] of TAIL_WORDS) { const x = re.exec(s); if (x && x.index > 0) { cut(x.index, m); break; } }
  }
  const h = HEAD_WORDS.exec(s); if (h) s = s.slice(h[0].length);
  // «[Circle (Artist)] …», «[Artist] … [English]»: who made it — as long as the bracket is not the name itself (【推しの子】).
  const f = FIRST.exec(s); let maker = '';
  if (f) {
    const inner = (f[1] ?? f[2] ?? f[3]).trim(), rest = s.slice(f[0].length); const c = CIRCLE.exec(inner);
    if (lettered(rest) && !/^[\s:：,!?~～-]/.test(rest) && !numbered(inner)) {
      const sure = !!c || !!out.event || !!out.doujinshi || !!out.uncensored || !!out.digital || (!!out.lang && f[1] !== undefined) || strange.some((x) => MAGAZINE.test(fold(x.text)));
      if (sure) { maker = inner; if (c) { out.circle = c[1].trim(); const n = splitNames(c[2]).names; out.artists = n.length ? n : [c[2].trim()]; } else out.artists = [inner]; s = rest; } else doubts.push({ name: rest, who: [inner] });
    }
  }
  const fans = !!maker || !!out.event || !!out.doujinshi; let left = '';
  for (const x of strange) {
    const p = fold(x.text); const m = mark(x.text); if (m) { take(m); continue; }
    if (MAGAZINE.test(p)) out.magazine ??= x.text; else if (x.open === '[' && GROUP.test(p)) { out.group ??= x.text; if (/[汉漢]化|中[国國]翻/.test(p)) out.lang ??= 'zh'; }
    else if (x.open === '(' && fans && !out.parent && !ANOTHER.test(p)) out.parent = x.text;
    else if (!out.group && (x.open === '[' ? fans || out.lang : fans && out.lang) && !ANOTHER.test(p)) out.group = x.text;
    else { if (!ANOTHER.test(p) && lettered(x.text)) { doubts.push({ name: s, who: [x.text], or: x.text, weak: true }, { name: x.text, or: s, weak: true }); } left += x.as.replace(/\s+$/, ''); }
  }
  s = `${s}${left}`.replace(/\s+/g, ' ').replace(/\s+([,;:.!?])/g, '$1').replace(/[\s:,–—-]+$/, '').trim();
  // (Nothing left: «(Color)» or «カラー版» is the whole name of the work, not a mark on it.)
  if (!lettered(s)) return lettered(raw) || !s ? { base: raw, ...(out.doujinshi ? { doujinshi: true } : {}) } : { ...out, base: s };
  // «Title | Its other name»; with a stroke only between two scripts or two whole phrases («Fate/Zero», «Love / Hate»).
  const bars = s.split(/\s*[|｜]\s*/).filter(lettered); if (bars.length > 1 && !(!whole && (numbered(bars[0]) || chapterSpan(bars[0])))) { s = bars[0]; out.others = bars.slice(1); }
  else { const halves = s.split(/\s+[/／]\s+|／/).filter(lettered); if (halves.length === 2 && !numbered(halves[0]) && !chapterSpan(halves[0]) && (scriptOf(halves[0]) !== scriptOf(halves[1]) || halves.every((x) => x.split(' ').length > 1))) { s = halves[0]; out.others = [halves[1]]; } }
  // «Title - Its Author», «Title by Its Author»: another part of the name just as often.
  const by = /^(.+?)(?:\s+[-–—]\s+|\s+by\s+)([^-–—]+)$/iu.exec(s); if (by && lettered(by[1]) && lettered(by[2])) doubts.push({ name: by[1].trim(), who: [by[2].trim()], ...(scriptOf(by[1]) !== scriptOf(by[2]) && !ANOTHER.test(fold(by[2])) ? { or: by[2].trim(), weak: true } : {}) });
  const first = /^([^-–—]+?)\s+[-–—]\s+(.+)$/u.exec(s); if (first && lettered(first[1])) doubts.push({ name: first[2].trim(), who: [first[1].trim()] });
  const more = BONUS.exec(s); if (more && lettered(more[1])) doubts.push({ name: more[1].trim(), bonus: true });
  const word = MAYBE_WORDS.exec(s); if (word) { const name = s.replace(MAYBE_WORDS, '').trim(); if (lettered(name)) doubts.push({ name }); }
  out.base = s; if (doubts.length) out.doubts = doubts; return out;
}
const readAny = keep((t) => read(t, false)), readWork = keep((t) => read(t, true));
/** A title read apart: its name, and what it says of the copy. With `authors` given (none known: an empty list) it is a
 *  work's title for certain, not a chapter's name: the chapters it holds («Ch. 1-3») are read off as well, and a name of
 *  theirs before or behind it. */
export function readTitle(title: string, o: { authors?: readonly string[] } = {}): TitleRead {
  const r = o.authors ? readWork(title) : readAny(title); if (!o.authors?.length) return r;
  const theirs = r.doubts?.find((d) => d.who && lettered(d.name) && sameAuthors(d.who.flatMap((w) => splitNames(w).names), o.authors!) === 'same');
  if (theirs) { const { doubts, ...rest } = r; const left = doubts!.filter((d) => d !== theirs && d.name !== theirs.who![0]); return { ...rest, base: theirs.name, artists: r.artists ?? theirs.who, ...(left.length ? { doubts: left } : {}) }; }
  // («Tatsuki Fujimoto Short Stories»: with or without the name it is the same book, if it is his.)
  const bare = withoutName(r.base, o.authors); return bare ? { ...r, doubts: [...(r.doubts ?? []), { name: bare }] } : r;
}

/** A chapter's name that says no more than that it is all there is: «Oneshot», «ون شوت», «読み切り», «Pilot». */
export const saysOneshot = (name: string): boolean => { const p = tokens(name).join(' '); return ONESHOT.test(p) || PILOT.test(p) || readTitle(name).format === 'oneshot'; };

/* ---------- parts and seasons ---------- */
const DAI = ['', 'ichi', 'ni', 'san', 'yon', 'go', 'roku', 'nana', 'hachi', 'kyuu', 'juu'];
const AR_ORD = ['', 'الاول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن', 'التاسع', 'العاشر'];
const CJK = '一二三四五六七八九十';
const PARTS: RegExp[] = [
  /\b(?:part|season|parte|partie|teil|saison|temporada|kisim|sezon|phan) ?(\d+|[ivx]+)\b/, /\b(\d+)(?:st|nd|rd|th) season\b/, /\bdai[ -]?(\d+|[a-z]+)[ -]?bu\b/,
  /第 ?(\d+|[一二三四五六七八九十]) ?[部季]/, /(?:الجزء|الموسم) ?(\d+|[ء-ي]+)/, /시즌 ?(\d+)/, /(\d+) ?부(?![가-힣])/, /(?:часть|сезон) ?(\d+)/,
];
/** Which part or season a title names, and the series' name before it. */
export function partOf(title: string): { n: number; series: string } | null {
  const s = fold(title).replace(/\./g, ' ').replace(/\s+/g, ' ');
  for (const re of PARTS) {
    const m = re.exec(s); if (!m) continue; const w = m[1];
    const n = /^\d+$/.test(w) ? Number(w) : ROMAN.includes(w) ? ROMAN.indexOf(w) + 1 : DAI.includes(w) ? DAI.indexOf(w) : w === 'ku' ? 9 : AR_ORD.includes(w) ? AR_ORD.indexOf(w) : CJK.includes(w) ? CJK.indexOf(w) + 1 : 0;
    if (n > 0) return { n, series: normTitle(s.slice(0, m.index)) };
  }
  return null;
}

/* ---------- authors ---------- */
const NOBODY = new Set(['', 'unknown', 'n/a', 'na', 'none', 'updating', 'various', 'various authors', 'various artists', 'multiple authors', 'author', 'artist', 'anonymous', 'anthology', 'pending', 'tba', 'tbd', 'not available', 'et al', 'et al.', 'غير معروف', 'مجهول', 'غير محدد', 'متعدد', 'لا يوجد', '不明', '未知', '未詳', '佚名', '作者不詳', 'アンソロジー', '작자미상', '미상', '여러 작가'].map(normTitle));
/** What somebody did, as pages of every language write it: beside a name, never one. */
const ROLES = 'story|stories|art|arts|artwork|artist|author|writer|mangaka|original story|original work|original creator|original author|original concept|original|creator|illustrator|illustration|illustrations|drawings?|pencill?er|script|scenario|composition|character designs?|character designer|storyboards?|layout|adaptation|adapted|colou?rs?|colou?rist|lineart|assistant|assistance|editor|translator|letterer'
  + '|historia|guion|dibujo|arte|autor|autora|artista|roteiro|desenho|scenario|scénario|dessin|dessinateur|auteur|автор|художник|сценарий|рисунок'
  + '|原作|原著|原案|漫画|作画|著|著者|作者|作|画|絵|キャラクター原案|キャラクターデザイン|キャラ原案|構成|脚本|编剧|編劇|绘|繪|绘画|绘者|作者名|글|그림|작가|원작|각색|스토리|작화|만화|원안|채색'
  + '|تأليف|تاليف|المؤلف|المؤلفة|مؤلف|الكاتب|الكاتبة|كاتب|كتابة|قصة|قصه|القصة|سيناريو|رسم|رسوم|الرسام|الرسامة|رسام|المانجاكا|مانجاكا|العمل الأصلي';
const roleOf = new Set(ROLES.split('|').flatMap((r) => (r.includes('?') ? [r.replace(/.\?/g, ''), r.replace(/\?/g, '')] : [r])).map((r) => fold(r)));
const isRole = (s: string): boolean => { const ps = fold(s).split(/\s*(?:[,/&+、・،]|\band\b|\bby\b| و)\s*/).filter(Boolean); return !!ps.length && ps.every((p) => roleOf.has(p)); };
const R = [...ROLES.split('|')].sort((a, b) => b.length - a.length).join('|'); const EDGE = '(?<![\\p{L}\\p{N}])';
/** «Story by …», «原作：…», «تأليف: …», «Written by …». */
const ROLE_HEAD = new RegExp(`${EDGE}(?:${R})(?:\\s*(?:[,/&+、・،]|\\band\\b|و)\\s*(?:${R}))*\\s*(?:\\bby\\b|[:：])\\s*|${EDGE}(?:(?:and|&) )?(?:written|illustrated|created|drawn|told)(?: (?:and|&) (?:written|illustrated|drawn))? by\\s+|(?:^|(?<=[,;/|、،\\n]))\\s*by\\s+`, 'giu');
/** … and with nothing after the word, as Japanese, Korean, Chinese and Arabic pages do: «글 홍길동», «رسم فلان». */
const OWN = [...ROLES.split('|')].filter((r) => /^[^a-zа-я]/iu.test(r)).sort((a, b) => b.length - a.length).join('|');
const ROLE_BARE = new RegExp(`(?:^|(?<=[,;/|、،\\n]))\\s*(?:${OWN})(?:(?:\\s*[/・&、]\\s*|\\s+و\\s*)(?:${OWN}))*[\\s／]+(?=\\S)`, 'gu');
const KINDS = /^(?:circle|studio|group|team|company|publisher|pseud\.?|pen ?name|real name|サークル|スタジオ|스튜디오|استوديو)$/i;
const NAME = "\\p{L}[\\p{L}\\p{M}'’.-]*"; const TURNED = new RegExp(`^\\s*(${NAME}(?: ${NAME})?)\\s*,\\s*(${NAME})\\s*$`, 'u'); const TWO = new RegExp(`^\\s*(${NAME})\\s*,\\s*(${NAME})\\s*$`, 'u');
/** The parts of a list, never cut inside a bracket. */
function pieces(s: string): string[] {
  const out: string[] = []; let depth = 0, from = 0; const re = /[([]|[)\]]|[,;/|、،\n]|\s(?:&|\+|and|x|×|with|و)\s/giu; let m: RegExpExecArray | null;
  while ((m = re.exec(s))) { if (/^[([]$/.test(m[0])) depth++; else if (/^[)\]]$/.test(m[0])) depth = Math.max(0, depth - 1); else if (!depth) { out.push(s.slice(from, m.index)); from = m.index + m[0].length; re.lastIndex = from; } }
  out.push(s.slice(from)); return out.map((x) => x.trim()).filter(Boolean);
}
/** One written name as the people it names: «A, B», «Chugong (추공)» — the second in both spellings —, «Last, First
 *  (Story & Art)», «Story by A, Art by B», «原作：A／作画：B». */
export function splitNames(s: string | undefined): { names: string[]; alt: string[] } {
  // («yorozu・ハヤシ» are two: a dot stands within a name of one script only.)
  const names: string[] = [], alt: string[] = []; const text = (s ?? '').replace(/(?<=\p{Script=Latin})\s*・\s*(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])|(?<=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])\s*・\s*(?=\p{Script=Latin})/gu, ', ').replace(/（/g, '(').replace(/）/g, ')').replace(/，/g, ',').replace(/；/g, ';').replace(/[ \t]+/g, ' ').replace(/[\s,]+et al\.?$/i, '').trim(); if (NOBODY.has(normTitle(text))) return { names, alt };
  const add = (part: string): void => {
    const inner = /[([]([^()[\]]*)[)\]]\s*$/.exec(part)?.[1]?.trim(); const name = part.replace(/\s*[([][^()[\]]*[)\]]\s*$/, '').replace(/^[\s.:-]+|[\s:]+$/g, '').trim(); if (NOBODY.has(normTitle(name)) || isRole(name)) return;
    names.push(name); if (inner && !KINDS.test(inner) && !isRole(inner)) alt.push(...pieces(inner).filter((x) => !NOBODY.has(normTitle(x))));
  };
  // («Araki, Hirohiko» may be one person as well as two.)
  const turned = TWO.exec(text); if (turned) alt.push(`${turned[1]} ${turned[2]}`);
  // (A comma between two Japanese halves is one name: «藤本,タツキ».)
  const halves = /^([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]{1,3}),([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]{1,4})$/u.exec(text); if (halves) return { names: [halves[1] + halves[2]], alt: [halves[1], halves[2]] };
  // A bracket with what they did closes a person: a comma before it stands within the name.
  const said = text.replace(ROLE_HEAD, '\n').replace(ROLE_BARE, '\n').replace(/\s*[([]([^()[\]]*)[)\]]/g, (all, inner: string) => (isRole(inner) ? '\u0001' : all));
  for (const line of said.split('\n')) { const xs = line.split('\u0001'); xs.forEach((x, i) => { const one = x.replace(/^[\s,;/|&、،+]+|[\s,;/|&、،+]+$/g, '').trim(); if (!one) return; const t = i < xs.length - 1 ? TURNED.exec(one) : null; if (t) add(`${t[2]} ${t[1]}`); else for (const p of pieces(one)) add(p); }); }
  return { names: [...new Set(names)], alt: [...new Set(alt)] };
}
const latin = (s: string): boolean => /[a-z]/.test(s);
interface Person { keys: string[]; parts: string[] }
/** A person's name as compared: its parts in no order (Araki Hirohiko, Hirohiko Araki; Jang Sung-Rak, Sung Rak Jang),
 *  long vowels folded (Ohba, Ooba). */
const person: (name: string) => Person = keep((name) => {
  const f = fold(name).replace(/(?<=\p{L}{3,}) (?:studio|studios|スタジオ|스튜디오)$|^(?:studio|スタジオ|스튜디오) (?=\p{L}{3,})/gu, ''); if (!latin(f)) { const k = f.replace(/[^\p{L}\p{N}\p{M}]+/gu, ''); return { keys: k ? [k] : [], parts: [] }; }
  const parts = f.replace(/(?<=\p{L})['’`´-](?=\p{L})/gu, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean).map((p) => longVowels(p.replace(/oh(?![aeiou])/g, 'o')));
  const turns = parts.length < 5 ? parts.map((_, i) => [...parts.slice(i), ...parts.slice(0, i)].join('')) : [parts.join('')];
  return { keys: [...new Set([[...parts].sort().join(''), ...turns])].filter(Boolean), parts };
}, 8000);
function near(a: string, b: string): boolean { return Math.abs(a.length - b.length) <= 3 && apartBy(a, b) <= Math.max(1, Math.floor(Math.min(a.length, b.length) / 4)); }
/** How many letters two words differ in. */
export function apartBy(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const row = [i]; for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = row; }
  return prev[b.length];
}
/** The spellings a name is found by: two people who share one are the same. */
export const nameKeys = (name: string): readonly string[] => person(name).keys;
/** Whether two lists of authors share someone. 'unknown' when a side names nobody, when they are written in different
 *  scripts, when one gives half a name (Fujimoto), or when two names are only alike (Jang Sung-Rak, Seong-Rak Jang): that
 *  is neither a proof nor an objection. */
export function sameAuthors(a: readonly string[], b: readonly string[]): 'same' | 'other' | 'unknown' {
  const x = a.map(person), y = b.map(person); const kx = x.flatMap((p) => p.keys), ky = y.flatMap((p) => p.keys); if (!kx.length || !ky.length) return 'unknown';
  const have = new Set(ky); if (kx.some((k) => have.has(k))) return 'same';
  const comparable = (kx.some(latin) && ky.some(latin)) || (kx.some((k) => !latin(k)) && ky.some((k) => !latin(k)));
  if (!comparable) return 'unknown';
  const half = (p: Person, q: Person): boolean => p.parts.length > 0 && q.parts.length > p.parts.length && p.parts.every((w) => w.length > 2 && q.parts.includes(w));
  if (x.some((p) => y.some((q) => half(p, q) || half(q, p)))) return 'unknown';
  return x.some((p) => y.some((q) => p.keys.some((k) => latin(k) && q.keys.some((l) => latin(l) && near(k, l))))) ? 'unknown' : 'other';
}
/** Whether they share somebody written with the very same letters, whichever name stands first. The keys above take the
 *  spellings of one name for one («Ootomo», «Otomo»), and with them, now and then, two people's («Soo-young», «Soo-yong»). */
export function sameLetters(a: readonly string[], b: readonly string[]): boolean {
  const turns = (name: string): string[] => { const l = fold(name).replace(/[^\p{L}\p{N}\s]/gu, '').split(/\s+/).filter(Boolean); return l.map((_, i) => [...l.slice(i), ...l.slice(0, i)].join('')); }; const have = new Set(b.flatMap(turns)); return a.some((n) => turns(n).some((k) => have.has(k)));
}
/** A title without the author's own name before or behind it, when something is left. */
function withoutName(title: string, authors: readonly string[]): string | null {
  // (Looked at closely only where the first or last word begins as one of the name's does.)
  const ws = title.split(/\s+/), initial = (w: string): string => /[\p{L}\p{N}]/u.exec(w)?.[0].normalize('NFD')[0].toLowerCase() ?? '', at = [initial(ws[0]), initial(ws[ws.length - 1])];
  for (const a of authors) {
    const p = person(a);
    if (!p.parts.length) { const k = p.keys[0]; if (!k || k.length < 3) continue; const t = title.replace(/\s+/g, ''); const rest = t.startsWith(k) ? t.slice(k.length) : t.endsWith(k) ? t.slice(0, -k.length) : ''; if (rest.replace(/[^\p{L}\p{N}]/gu, '').length > 1) return rest.replace(/^の/, ''); continue; }
    const n = p.parts.length; if (n < 2 || ws.length <= n || !p.parts.some((x) => at.includes(x[0]))) continue; const is = (xs: string[]): boolean => person(xs.join(' ').replace(/['’]s\b/g, '')).keys.some((k) => p.keys.includes(k));
    const rest = is(ws.slice(0, n)) ? ws.slice(n) : is(ws.slice(-n)) ? ws.slice(0, -n) : null; const name = rest?.join(' ').replace(/^[\s:–—-]+|[\s:–—-]+$/g, ''); if (name && name.replace(/[^\p{L}\p{N}]/gu, '').length > 2) return name;
  }
  return null;
}

/* ---------- the title shown ---------- */
/** The title to show: in the reader's language when the work has one there (a main title before another name), else as
 *  `prefer` says, else the first. */
export function shownTitle(w: Pick<Work, 'titles'>, o: { lang?: Lang; prefer?: 'lang' | 'romaji' | 'english' | 'native'; origin?: string } = {}): string {
  const main = w.titles.filter((x) => x.kind === 'main'); const all = [...main, ...w.titles.filter((x) => x.kind !== 'main')];
  const is = (k: Lang | undefined, l: Lang, n: 1 | 2): boolean => langMatch(k ?? UNKNOWN, l) === n; const best = (xs: WorkTitle[], l: Lang): WorkTitle | undefined => xs.find((x) => is(x.lang, l, 2)) ?? xs.find((x) => x.also?.some((k) => is(k, l, 2)));
  const find = (xs: WorkTitle[], l: Lang | undefined): string | undefined => (l ? (best(xs.filter((x) => x.kind === 'main'), l) ?? best(xs, l) ?? xs.find((x) => is(x.lang, l, 1)))?.text : undefined);
  const romaji = all.find((x) => /-Latn$/.test(x.lang ?? ''))?.text; const english = find(main, 'en') ?? find(all, 'en'); const native = find(main, o.origin) ?? find(all, o.origin);
  const mine = find(all, o.lang);
  const order = o.prefer === 'romaji' ? [romaji, english] : o.prefer === 'english' ? [english, romaji] : o.prefer === 'native' ? [native, romaji] : [mine, english, romaji];
  return order.find(Boolean) ?? all[0]?.text ?? '';
}
