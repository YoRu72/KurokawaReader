// A manga's title, read: what is its name, and what is only said about this copy of it (coloured, a book version, the
// language, a one-shot). Two titles are the same when their names fold to the same letters, in any script. An equal title
// alone never joins two works (works.ts asks for more): parts of a series, a pilot and the series, a novel and its comic
// often share one.
import { fold } from '../util/arNorm';
import { langMatch, UNKNOWN } from './lang';
import type { EditionId, Lang, Work, WorkTitle } from './types';

const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii'];
/* ---------- the same name, however it is written ---------- */
/** Long vowels of romanised Japanese written the three ways they are (Shounen, Shōnen, Shonen). */
const longVowels = (s: string): string => s.replace(/ou|oo/g, 'o').replace(/uu/g, 'u');
/** A title's name as compared: no case, accents, spaces or punctuation; every script kept. */
export function normTitle(title: string): string {
  const f = fold(title).replace(/&/g, ' and ').replace(/\b(part|season|vol|volume|book|act) ([ivx]+)\b/g, (all, w: string, r: string) => (ROMAN.includes(r) ? `${w} ${ROMAN.indexOf(r) + 1}` : all));
  const bare = longVowels(f.replace(/[^\p{L}\p{N}\p{M}]+/gu, ''));
  // (A title made only of signs — «×××», «!?» — is compared as it stands.)
  return bare || f.replace(/\s+/g, '');
}

/* ---------- what a title says besides the name ---------- */
const words = (s: string): Set<string> => new Set(s.split('|'));
const COLOUR = words('color|colour|colored|coloured|colorized|colourized|colorised|colourised|colors|colours|couleur|couleurs|colorido|colorida|coloreado|coloreada|colori|farbe|farbig|renkli|berwarna|цветная|цветной|цвете|ملون|ملونه|ملونة|بالالوان|カラー|カラー版|フルカラー|フルカラー版|彩色|彩色版|全彩|全彩版|컬러|컬러판|풀컬러');
const FAN = words('fan|fans|fanmade|amateur|unofficial|неофициальный|неофициальная|المعجبين');
/** Words that may stand beside a colour or edition word without changing what it says. */
const FILLER = words('official|officiel|officielle|oficial|ufficiale|offizielle|full|complete|digital|version|ver|edition|edicion|edicao|volume|volumes|vol|comics|comic|webtoon|release|a|en|in|the|в|公式|版|رسمي|رسميه|رسمية|نسخه|نسخة|النسخه|النسخة|الرسميه|الرسمية');
/** «… version», «… edition» of the same pages: a book of a web comic, a new printing. */
const EDITION = words('book|print|printed|remastered|remaster|uncensored|censored|deluxe|omnibus|collected|collectors|collector|bunko|revised|new|reprint|perfect|premium|hd|hq|kanzenban|tankobon|tankoubon|wide|digital|complete|full|definitive');
const EDITION_HEAD = words('version|ver|edition|edicion|edicao|版');
/** Said of the copy, never part of the name (a bracket holding only these is dropped). */
const COPY = words('english|arabic|japanese|korean|chinese|french|spanish|german|italian|portuguese|indonesian|turkish|russian|vietnamese|thai|raw|raws|scan|scans|scanlation|official|manga|manhwa|manhua|comic|comics|webtoon|ongoing|completed|complete|finished|hiatus|end|hq|hd|en|ar|ja|jp|ko|kr|zh|cn|fr|es|pt|br|id|tr|ru|vi|عربي|عربيه|العربيه|بالعربيه|مترجم|مترجمه|مكتمله|مكتمل|مستمره|مانجا|مانهوا|مانها|رسمي');
const NOVEL = /^(?:light |web )?novels?$|^(?:ln|wn)$|^رواي[هة]$|^(?:ライト)?ノベル$|^小説$|^소설$|^라이트 ?노벨$|^轻小说$|^輕小說$/;
const ONESHOT = /^one ?shot$|^pilot(?: version)?$|^読み?切り?$|^读切$|^讀切$|^단편$|^وانشوت$/;
const DOUJIN = /\bdoujin(?:shi)?\b|\bdj\b ?-|同人/;
const BRACKET = /[([{｛【（［「『〈《〔]([^()[\]{}｛｝【】（）［］「」『』〈〉《》〔〕]*)[)\]}｝】）］」』〉》〕]/g;
const tokens = (s: string): string[] => fold(s).split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean);

export interface TitleRead {
  /** The name without what is only said about the copy. */
  base: string;
  edition?: EditionId; label?: string;
  format?: Work['format'];
  doujinshi?: boolean;
}
/** What a bracket's words say, when they say nothing but that. */
function mark(inner: string): Omit<TitleRead, 'base'> | null {
  const phrase = tokens(inner).join(' '); if (!phrase) return {};
  if (NOVEL.test(phrase)) return { format: 'novel' };
  if (ONESHOT.test(phrase)) return { format: 'oneshot' };
  const ws = phrase.split(' ').filter((w) => !/^\d+$/.test(w));
  const colour = ws.some((w) => COLOUR.has(w)), fan = ws.some((w) => FAN.has(w));
  if (colour && ws.every((w) => COLOUR.has(w) || FAN.has(w) || FILLER.has(w))) return { edition: fan ? 'fan-colour' : 'colour', label: inner.trim() };
  if (ws.length && ws.every((w) => COPY.has(w))) return {};
  if (ws.some((w) => EDITION_HEAD.has(w)) && ws.some((w) => EDITION.has(w)) && ws.every((w) => EDITION_HEAD.has(w) || EDITION.has(w) || FILLER.has(w))) return { edition: 'other', label: inner.trim() };
  return null;
}
/** The same said without brackets, at the end: «… Color-ban», «… - Digital Colored Comics», «… カラー版», «… Kanzenban». */
const TAIL_COLOUR = /[\s:,–—-]*(?:(?:\s(?:full[ -])?colou?r[ -]?(?:ban|edition|version))|(?:[:–—-]\s*(?:official |full |digital )*colou?red(?: comics?| edition| version)?)|(?:[:–—-]\s*colou?r digital)|(?:(?:フル)?カラー版)|(?:全?彩色?版)|(?:\s?컬러판))\s*$/iu;
const TAIL_OTHER = /[\s:,–—-]+(?:(?:kanzen|bunko|shinsou|shinsō|aizou|aizō|wide)[ -]?ban|完全版|文庫版|新装版|愛蔵版|ワイド版)\s*$/iu;

/** A title read apart: its name, and what it says of the edition, the format and whether it is a fan's own work. */
export function readTitle(title: string): TitleRead {
  const raw = title.normalize('NFC').replace(/\s+/g, ' ').trim(); const out: TitleRead = { base: raw };
  if (DOUJIN.test(fold(raw))) out.doujinshi = true;
  const take = (m: Omit<TitleRead, 'base'>): void => { if (m.edition && !out.edition) { out.edition = m.edition; out.label = m.label; } if (m.format) out.format = m.format; };
  let base = raw.replace(BRACKET, (all, inner: string) => { const m = mark(inner); if (!m) return all; take(m); return ' '; });
  const c = TAIL_COLOUR.exec(base);
  if (c && c.index > 0) { take({ edition: 'colour', label: c[0].replace(/^[\s:,–—-]+/, '').trim() }); base = base.slice(0, c.index); }
  const o = TAIL_OTHER.exec(base);
  if (o && o.index > 0) { take({ edition: 'other', label: o[0].replace(/^[\s:,–—-]+/, '').trim() }); base = base.slice(0, o.index); }
  base = base.replace(/\s+/g, ' ').replace(/\s+([,;:.!?])/g, '$1').replace(/[\s:,–—-]+$/, '').trim();
  // (Nothing left: «(Color)» or «カラー版» is the whole name of the work, not a mark on it.)
  if (!base) return { base: raw, ...(out.doujinshi ? { doujinshi: true } : {}) };
  out.base = base; return out;
}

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
const NOBODY = new Set(['', 'unknown', 'n/a', 'none', 'updating', 'various', 'author', 'artist', 'anonymous', 'غير معروف', 'مجهول', 'pending', 'tba', '不明', '未知', '작자미상'].map(normTitle));
/** One written name as the people it names: «A, B», «Chugong (추공)» — the second in both spellings. */
export function splitNames(s: string | undefined): { names: string[]; alt: string[] } {
  const names: string[] = [], alt: string[] = []; const turned = /^\s*(\p{L}[\p{L}'’-]*)\s*,\s*(\p{L}[\p{L}'’-]*)\s*$/u.exec(s ?? '');
  // («Araki, Hirohiko» may be one person as well as two.)
  if (turned) alt.push(`${turned[1]} ${turned[2]}`);
  // (A comma between two Japanese halves is one name: «藤本,タツキ».)
  const whole = /^[^\x00-\x7f]{1,6},[^\x00-\x7f]{1,8}$/u.test((s ?? '').trim()) ? [(s ?? '').replace(',', '')] : (s ?? '').split(/\s*(?:[,;/|、،]|\s&\s|\sand\s|\sx\s|\sو\s)\s*/i);
  for (const part of whole) {
    const inner = /\(([^)]*)\)\s*$/.exec(part)?.[1]?.trim(); const name = part.replace(/\s*\([^)]*\)\s*$/, '').trim();
    if (!NOBODY.has(normTitle(name))) names.push(name); else continue;
    if (inner && !/^circle$/i.test(inner)) alt.push(inner);
  }
  return { names: [...new Set(names)], alt: [...new Set(alt)] };
}
const latin = (s: string): boolean => /[a-z]/.test(s);
/** A person's name as compared: its parts in no order (Araki Hirohiko, Hirohiko Araki), long vowels folded (Ohba, Ooba). */
const keysMade = new Map<string, string[]>();
function nameKeys(name: string): string[] { let k = keysMade.get(name); if (!k) { if (keysMade.size > 5000) keysMade.clear(); keysMade.set(name, (k = makeKeys(name))); } return k; }
function makeKeys(name: string): string[] {
  const f = fold(name); if (!latin(f)) return [f.replace(/[^\p{L}\p{N}\p{M}]+/gu, '')].filter(Boolean);
  const ps = f.split(/[^\p{L}\p{N}]+/u).filter(Boolean).map((p) => longVowels(p.replace(/oh(?![aeiou])/g, 'o')));
  return [...new Set([[...ps].sort().join(''), ps.join('')])].filter(Boolean);
}
function near(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 3) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const row = [i]; for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = row; }
  return prev[b.length] <= Math.max(1, Math.floor(Math.min(a.length, b.length) / 4));
}
/** Whether two lists of authors share someone. 'unknown' when a side names nobody, when they are written in different
 *  scripts, or when two names are only alike (Jang Sung-Rak, Seong-Rak Jang): that is neither a proof nor an objection. */
export function sameAuthors(a: readonly string[], b: readonly string[]): 'same' | 'other' | 'unknown' {
  const x = a.flatMap(nameKeys), y = b.flatMap(nameKeys); if (!x.length || !y.length) return 'unknown';
  if (x.some((k) => y.includes(k))) return 'same';
  const comparable = (x.some(latin) && y.some(latin)) || (x.some((k) => !latin(k)) && y.some((k) => !latin(k)));
  if (!comparable) return 'unknown';
  return x.some((k) => latin(k) && y.some((q) => latin(q) && near(k, q))) ? 'unknown' : 'other';
}

/* ---------- the title shown ---------- */
/** The title to show: in the reader's language when the work has one there (a main title before another name), else as
 *  `prefer` says, else the first. */
export function shownTitle(w: Pick<Work, 'titles'>, o: { lang?: Lang; prefer?: 'lang' | 'romaji' | 'english' | 'native'; origin?: string } = {}): string {
  const main = w.titles.filter((x) => x.kind === 'main'); const all = [...main, ...w.titles.filter((x) => x.kind !== 'main')];
  const find = (xs: WorkTitle[], l: Lang | undefined): string | undefined => (l ? (xs.find((x) => langMatch(x.lang ?? UNKNOWN, l) === 2) ?? xs.find((x) => langMatch(x.lang ?? UNKNOWN, l) === 1))?.text : undefined);
  const romaji = all.find((x) => /-Latn$/.test(x.lang ?? ''))?.text; const english = find(main, 'en') ?? find(all, 'en'); const native = find(main, o.origin) ?? find(all, o.origin);
  const mine = find(all, o.lang);
  const order = o.prefer === 'romaji' ? [romaji, english] : o.prefer === 'english' ? [english, romaji] : o.prefer === 'native' ? [native, romaji] : [mine, english, romaji];
  return order.find(Boolean) ?? all[0]?.text ?? '';
}
