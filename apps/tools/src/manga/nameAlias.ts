// Whose name is it, however it is spelled. A name becomes a key that capitals, accents, the order of its words, spaces,
// dots and long vowels do not change («Fujimoto Tatsuki», «TATSUKI Fujimoto», «Eiichirou Oda» and «Oda Eiichirō»), a line
// it is searched in, and a sound, by which it is compared across alphabets. And the rule for several spellings: which
// evidence makes two of them one name, and what forbids it. All of it pure: the names themselves are kept in nameBook.ts.
import { fold } from '../util/arNorm';

/* ---------- one name ---------- */
export interface Spelled { /** As it is written, tidied. */ text: string; /** The same for every way of writing it. */ key: string; /** Its words as they are searched, one space between. */ line: string }
type Script = 'latin' | 'han' | 'kana' | 'hangul' | 'arabic' | 'cyrillic' | 'thai' | 'other';
export function scriptOf(s: string): Script {
  if (/^[\x20-\x7e]*$/.test(s)) return 'latin';
  return /\p{Script=Han}/u.test(s) ? 'han' : /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(s) ? 'kana' : /\p{Script=Hangul}/u.test(s) ? 'hangul' : /\p{Script=Arabic}/u.test(s) ? 'arabic' : /\p{Script=Cyrillic}/u.test(s) ? 'cyrillic' : /\p{Script=Thai}/u.test(s) ? 'thai' : /\p{Script=Latin}/u.test(s) ? 'latin' : 'other';
}
// (One character written three ways: the Japanese, simplified and traditional forms met in names. Never two characters
// that make two different families: 斎 and 斉, 島 and 嶋 stay apart.)
const FORMS = '荣榮栄 龙龍竜 张張 陈陳 叶葉 国國 泽澤沢 岛島 高髙 崎﨑 斋齋斎 齐齊斉 边邊邉辺 广廣広 滨濱浜 真眞 樱櫻桜 黑黒 冈岡 宫宮 风風 飞飛 马馬 鸟鳥 鱼魚 东東 丽麗 万萬 与與 实實実 关關関 泷瀧滝 铃鈴 铁鐵鉄 银銀 长長 门門 绘繪絵 会會 学學 梦夢 战戰戦 灵靈霊 宝寶 优優 爱愛 乐樂楽 华華 义義 伟偉 刘劉 吴吳呉 赵趙 杨楊 孙孫 郑鄭 贺賀 亚亞亜 圆圓円 圣聖 寿壽 惠恵 德徳 晓曉暁 权權権 条條 来來 步歩 气氣気 渊淵 涩澀渋 献獻 画畫 丝絲 织織 纯純 经經経 绫綾 绪緖緒 续續続 绿綠緑 罗羅 聪聰聡 蓝藍 见見 觉覺覚 贤賢 车車 轩軒 轮輪 辉輝 达達 远遠 铭銘 阳陽 阴陰 隐隱隠 难難 雾霧 静靜 韩韓 顺順 须須 饭飯 鸣鳴 鹤鶴 麦麥 黄黃 龟龜亀 数數 应應応 县縣県 卫衛 尽盡 变變変 声聲 点點 团團団 图圖図 场場 师師 纪紀 绀紺 结結 缘緣縁 翔翔 苍蒼 莲蓮 萤螢蛍 贵貴 赖賴頼 进進 选選 邦邦 释釋釈 锅鍋 锦錦 闲閑 间間 阪阪 雏雛 颜顏顔 饱飽 骑騎 鸭鴨 鹰鷹 齿齒歯 弹彈弾 强強 归歸帰 当當 恋戀 恼惱悩 恶惡悪 恒恆 户戶戸 拟擬 桥橋 沟溝 泪淚涙 温溫 满滿満 炎炎 猫貓 猎獵猟 现現 畅暢 祢禰 稻稲 箫簫 红紅 细細 羽羽 舰艦 药藥薬 视視 誉譽 讯訊 诚誠 谷穀 辅輔 迟遲遅 钟鐘 锐銳鋭 顿頓 馆館 鲜鮮';
const form = new Map<string, string>(); for (const g of FORMS.split(' ')) for (const c of g) form.set(c, g[0]);
/** Characters in one form, whichever country wrote them. */
const oneForm = (s: string): string => s.replace(/[㐀-鿿豈-﫿]/g, (c) => form.get(c) ?? c);

/** Long vowels of romanised Japanese, written the ways they are: ou, oo, oh, ō and o; uu, ū and u. */
const loosen = (w: string): string => (/o[ouh]|uu/.test(w) ? w.replace(/oh(?![aeiou])/g, 'o').replace(/ou|oo/g, 'o').replace(/uu/g, 'u') : w);
const ROMAN = ['', 'i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'];
const PLACE = 'japanese|korean|chinese|taiwanese|thai|vietnamese|indonesian|american|french';
/** «Morikawa (II)», «Lantern (Japanese)»: a site's way of keeping two people of one name apart. It stays part of the name. */
const MARKED = new RegExp(`\\s*[（(\\[]\\s*(?:([ivx]{1,4})|(\\d{1,2})|(${PLACE}))\\s*[)）\\]]\\s*$`, 'i');
const isMark = new RegExp(`^(?:${ROMAN.slice(1).join('|')}|\\d{1,2}|${PLACE})$`, 'i');
export const tellsApart = (inner: string): boolean => isMark.test(inner.trim());

const WORDS = /[^\p{L}\p{N}\p{M}]+/u, ASCII = /^[\x20-\x7e]*$/;
/** A name read; null when it holds no letter and no sign. */
export function spelled(raw: string): Spelled | null {
  const text = raw.normalize('NFC').replace(/\s+/g, ' ').replace(/^[\s"“”'‘’,;:|/&]+|[\s"“”,;:|/&]+$/g, ''); if (!text) return null;
  let body = text, mark = ''; const m = /[)）\]]$/.test(body) ? MARKED.exec(body) : null;
  if (m && m.index > 0 && (!m[1] || ROMAN.includes(m[1].toLowerCase()))) { mark = `#${m[1] ? ROMAN.indexOf(m[1].toLowerCase()) : (m[2] ?? m[3]).toLowerCase()}`; body = body.slice(0, m.index); }
  const ascii = ASCII.test(body); let f = (ascii ? body.toLowerCase() : oneForm(fold(body))).replace(/['’`´ʼ]/g, '');
  // (A hyphen inside a name of several words joins: Jang Sung-rak. Alone it parts them: Mugi-Dou.)
  if (f.includes('-') && f.trim().includes(' ')) f = f.replace(/(?<=[^\s-])-(?=[^\s-])/g, '');
  const parts = f.split(ascii ? /[^a-z0-9]+/ : WORDS).filter(Boolean);
  if (!parts.length) { const sign = f.replace(/\s+/g, ''); return sign ? { text, key: `!${sign}${mark}`, line: sign } : null; }
  const words = parts.map(loosen), line = words.join(' '); const s = ascii ? 'latin' : scriptOf(f); let key: string;
  if (s === 'han' || s === 'kana') key = parts.join('');
  // (Korean names stand family first, with or without the space; only a longer, foreign one is met turned round.)
  else if (s === 'hangul') key = parts.length > 1 && parts.every((x) => x.length > 1) && parts.join('').length > 4 ? words.sort().join(' ') : parts.join('');
  // (Alone and short, «Heo» and «Heou» are two people: only longer ones are loosened.)
  else key = words.length > 1 ? words.sort().join(' ') : `=${words[0].length > 4 ? words[0] : parts[0]}`;
  return { text, key: key + mark, line };
}
/** The key without what tells two of one name apart. */
export const bareKey = (key: string): string => key.replace(/(?!^)#[a-z0-9]+$/, '');
/** Exactly this way of writing it, capitals and spaces aside: for two spellings the reader told apart. */
export const exactly = (text: string): string => text.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
/** The keys of the same letters in the same order with the spaces elsewhere («Han Seo Yun» and «Han Seoyun»,
 *  «AkaiTanuki» and «Akai Tanuki»). Only one space more or less, and only names too long for that to be chance: «Rei Tamura»
 *  is not «Reita Mura». */
export function gluedKeys(x: Spelled): string[] {
  if (x.key.includes('#') || x.key[0] === '!') return []; const s = scriptOf(x.line); if (s === 'han' || s === 'kana') return []; const w = x.line.split(' '), n = w.join('').length, out = new Set<string>(); if (n < (s === 'hangul' ? 5 : 8) || w.length > 5) return [];
  const put = (ws: string[]): void => { out.add(ws.length > 1 ? [...ws].sort().join(' ') : s === 'hangul' ? ws[0] : `=${ws[0]}`); };
  if (w.length === 1) { for (let i = 2; i < w[0].length - 1; i++) put([w[0].slice(0, i), w[0].slice(i)]); return [...out]; }
  if (w.length === 2) { put([w[0] + w[1]]); put([w[1] + w[0]]); }
  else for (let i = 0; i + 1 < w.length; i++) put([...w.slice(0, i), w[i] + w[i + 1], ...w.slice(i + 2)]);
  if (w.length === 3) put([w.join('')]);
  return [...out];
}

/* ---------- nobody ---------- */
const NOBODY = new Set(`unknown|unknown author|unknown artist|author unknown|artist unknown|not known|n a|na|none|no|null|undefined|nil|nan|not available|not found|unavailable|tba|tbd|pending|updating|update|updated|coming soon|various|various artists|various authors|various artist|various author|multiple|multiple artists|multiple authors|several|others|other|et al|anthology|collection|collections|compilation|anonymous|anonymity|anon|author|authors|artist|artists|author s|artist s|mangaka|staff|original|original work|admin|administrator|user|guest|test|manga|manhwa|manhua|webtoon|comic|comics|official|no author|no artist|no group|no publisher|inconnu|auteur inconnu|desconocido|autor desconocido|anonimo|varios|varios autores|variados|desconhecido|sconosciuto|vari|unbekannt|verschiedene|bilinmiyor|bilinmeyen|belirtilmemis|yok|anonim|guncelleniyor|tidak diketahui|tidak ada|dang cap nhat|đang cap nhat|dang cap nhap|đang cap nhap|khong ro|chua ro|nhieu tac gia|neizvestno|неизвестно|неизвестен|неизвестный|неизвестный автор|разные|различные авторы|нет|невідомо|невідомий|ไม่ทราบ|ไม่ระบุ|غير معروف|غير معروفه|مجهول|غير محدد|لا يوجد|متنوع|مجموعه مولفين|عده مولفين|قيد التحديث|不明|作者不明|不详|佚名|未知|无名氏|暂无|未定|群像|アンソロジー|よみ人知らず|オムニバス|合同|多人|多作者|미상|작자미상|작가미상|알 수 없음|없음|미정|여러 작가|앤솔로지`.split('|').map((x) => oneForm(fold(x)).replace(/[^\p{L}\p{N}\p{M}]+/gu, '')));
/** «Unknown», «Various», «N/A», «Updating»… and what is no name at all (an address, a number alone, a sentence). */
export function nobody(name: string): boolean {
  const s = name.trim(); if (/^[a-z]+(?: [a-z]+){1,2}$/i.test(s) && !NOBODY.has(s.toLowerCase().replace(/ /g, ''))) return false; if (!s || s.length > 90 || /https?:|www\.|[<>{}]|@.*\.\w/i.test(s)) return true;
  const bare = oneForm(fold(s)).replace(/[^\p{L}\p{N}\p{M}]+/gu, ''); return !bare ? !/^[^\s\w]{1,6}$/u.test(s) || /^[-–—_.?!*#·・]+$/.test(s) : NOBODY.has(bare) || /^\d{1,3}$/.test(bare) || s.split(/\s+/).length > 8;
}
/** Shops and houses met in the artist's field: names of publishers, not of people. */
const HOUSES = new Set('toptoon|toomics|lezhin|lezhin comics|lezhin entertainment|tappytoon|naver|naver webtoon|line webtoon|kakaopage|kakao page|kakao webtoon|kakao entertainment|daum webtoon|bomtoon|ridibooks|ridi books|mr blue|mrblue|anytoon|bilibili comics|bilibili manhua|kuaikan|kuaikan manhua|tencent comics|ac qq|tapas|tapas media|pocket comics|manta comics|webnovel|shueisha|kodansha|shogakukan|kadokawa|kadokawa shoten|hakusensha|square enix|akita shoten|futabasha|houbunsha|ichijinsha|shounen gahousha|탑툰|투믹스|레진코믹스|레진|봄툰|리디북스|카카오페이지|네이버웹툰|미스터블루|哔哩哔哩漫画|快看漫画|腾讯动漫|集英社|講談社|小学館|白泉社|双葉社|秋田書店|芳文社|一迅社|少年画報社'.split('|').map((x) => spelled(x)?.key ?? ''));
export const isHouse = (key: string): boolean => HOUSES.has(key);
/** A circle, a studio, a team: said by its last word. */
const MANY = /(?:工房|[製制]作[所室]|サークル|スタジオ|工場|工厂|[倶俱]楽部|クラブ|商会|本舗|書房|书房|出版|社団|社团|社團|[屋堂亭組团団社会會庵]|研究所|製作委員会|工作室|스튜디오|제작소|공방|컴퍼니|프로덕션|ستوديو|استوديو)$|\b(?:studios?|circle|club|works|factory|company|productions?|project|team|house|entertainment|ent|inc|corp|anime|animation|comics|art room|workshop)\b\.?/i;
export const soundsMany = (name: string): boolean => MANY.test(name.trim());

/* ---------- the sound ---------- */
const KANA: Record<string, string> = {}; {
  const rows: [string, string][] = [['アイウエオ', 'a i u e o'], ['カキクケコ', 'ka ki ku ke ko'], ['ガギグゲゴ', 'ga gi gu ge go'], ['サシスセソ', 'sa si su se so'], ['ザジズゼゾ', 'za zi zu ze zo'], ['タチツテト', 'ta ti tu te to'], ['ダヂヅデド', 'da zi zu de do'], ['ナニヌネノ', 'na ni nu ne no'], ['ハヒフヘホ', 'ha hi hu he ho'], ['バビブベボ', 'ba bi bu be bo'], ['パピプペポ', 'pa pi pu pe po'], ['マミムメモ', 'ma mi mu me mo'], ['ヤユヨ', 'ya yu yo'], ['ラリルレロ', 'ra ri ru re ro'], ['ワヲン', 'wa o n'], ['ヴ', 'bu'], ['ヰヱ', 'i e'], ['ァィゥェォ', 'a i u e o'], ['ャュョ', 'ya yu yo']];
  for (const [k, r] of rows) r.split(' ').forEach((x, i) => { KANA[[...k][i]] = x; });
}
function romaji(s: string): string {
  let out = ''; for (const c0 of s) {
    const c = c0 >= 'ぁ' && c0 <= 'ゖ' ? String.fromCharCode(c0.charCodeAt(0) + 0x60) : c0;
    if (c === 'ー' || c === 'ッ') continue; const r = KANA[c]; if (r === undefined) { out += c; continue; }
    // (キョ is one sound: kyo; シャ sya.)
    if ('ャュョ'.includes(c) && /i$/.test(out)) out = out.slice(0, -1) + r; else if ('ァィゥェォ'.includes(c) && /[aiueo]$/.test(out)) out = out.slice(0, -1) + r; else out += r;
  } return out;
}
const LEAD = 'g kk n d tt r m b pp s ss  j jj ch k t p h'.split(' '), VOWEL = 'a ae ya yae eo e yeo ye o wa wae oe yo u wo we wi yu eu ui i'.split(' '), TAIL = ' k k k n n n t l k m l l l p l m p p t t ng t t k t p h'.split(' ');
const korean = (s: string): string => { let out = ''; for (const c of s) { const n = c.charCodeAt(0) - 0xac00; out += n >= 0 && n < 11172 ? LEAD[Math.floor(n / 588)] + VOWEL[Math.floor((n % 588) / 28)] + TAIL[n % 28] : c; } return out; };
const CYR: Record<string, string> = { а: 'a', б: 'b', в: 'b', г: 'g', д: 'd', е: 'e', ж: 'z', з: 'z', и: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'h', х: 'h', ц: 'tu', ч: 't', ш: 's', щ: 's', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya', і: 'i', ї: 'i', є: 'e', ґ: 'g' };
/** Families of Korea that are written several ways. */
const FAMILY: Record<string, string> = {}; for (const g of 'i lee yi rhee ree ri|pak park bak bahk|kim gim ghim|choi choe choy|jung jeong chung cheong joung|jo cho joe|kang gang|yu yoo you ryu ryoo|no noh roh|kwon gwon|u woo wu|im lim rim yim|o oh|jang chang|jeon jun chun jeun|seo suh|paek baek paik baik|kwak gwak|ko go koh goh|ku koo gu goo|mun moon|sin shin|han hahn|an ahn|son sohn'.split('|')) { const [to, ...from] = g.split(' '); for (const x of from) FAMILY[x] = to; }
/** A Latin word as it sounds, whoever romanised it: tsu and tu, shi and si, l and r, seong and sung. */
const sound = (w: string): string => (FAMILY[w] ?? w).replace(/ch|tch|cch/g, 't').replace(/sh/g, 's').replace(/ts/g, 't').replace(/dz|dj|j/g, 'z').replace(/ph|f/g, 'h').replace(/ck|c|q|g/g, 'k').replace(/x/g, 'ks').replace(/d/g, 't').replace(/[bv]/g, 'p').replace(/l/g, 'r').replace(/zy?/g, 't').replace(/m(?=[pkt])/g, 'n').replace(/eo|oe|ou|oo|oh(?![aeiou])/g, 'o').replace(/eu|uu|woo|wu/g, 'u').replace(/ae|ei|ee|ye/g, 'e').replace(/iy|ii|yi/g, 'i').replace(/aa/g, 'a').replace(/(?<=t)[y](?=[aou])|(?<=s)y/g, '').replace(/wo/g, 'o').replace(/(.)\1/g, '$1');
function sounds(name: string): string[] | null {
  const f = fold(name).replace(/['’`-]/g, ''); const s = scriptOf(f); if (s === 'han' || s === 'other' || s === 'thai' || s === 'arabic') return null;
  const ws = f.split(WORDS).filter(Boolean); return ws.map((w) => sound(s === 'kana' ? romaji(w) : s === 'hangul' ? korean(w) : s === 'cyrillic' ? [...w].map((c) => CYR[c] ?? c).join('') : w)).filter(Boolean);
}
/** The consonants of an Arabic spelling: vowels are written or left out at will, and each hand has its own letter for a
 *  sound Arabic lacks (g: غ ج ق ك). The same of a Latin one, to compare with it (c is s before e, i and y: Piece). */
export const bones = (s: string): string => fold(s).replace(/(^| )ال/g, '$1').replace(/[اويهءعىحخ]|[^\p{L} ]/gu, '').replace(/[غقكجگچ]/g, 'k').replace(/[تطدض]/g, 't').replace(/[سصشزذظث]/g, 's').replace(/[بپ]/g, 'b').replace(/[فڤ]/g, 'f').replace(/[رل]/g, 'r').replace(/م/g, 'm').replace(/ن/g, 'n').replace(/(.)\1+/g, '$1');
export const latinBones = (s: string): string => fold(s).replace(/['’`-]/g, '').replace(/[^a-z ]/g, '').replace(/c(?=[eiy])/g, 's').replace(/sh/g, 's').replace(/t?ch/g, 'ts').replace(/th/g, 's').replace(/ph|v/g, 'f').replace(/[aeiouhwy]/g, '').replace(/[gkqcj]/g, 'k').replace(/d/g, 't').replace(/[zx]/g, 's').replace(/p/g, 'b').replace(/l/g, 'r').replace(/(.)\1+/g, '$1');
function arabicAlike(x: string, y: string): boolean | null {
  const a = x.split(' ').filter(Boolean), b = y.split(' ').filter(Boolean).join(''), n = Math.min(a.join('').length, b.length); if (n < 3) return null; let best = 99;
  for (let i = 0; i < Math.max(1, a.length); i++) { const t = [...a.slice(i), ...a.slice(0, i)].join(''); for (let m = 0; m < best && m < 5; m++) if (!apart(t, b, m)) best = m; } return best <= (n > 5 ? 1 : 0) ? true : best > n / 2 ? false : null;
}
function apart(a: string, b: string, most: number): boolean {
  if (Math.abs(a.length - b.length) > most) return true; let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const row = [i]; let low = i; for (let j = 1; j <= b.length; j++) { row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); low = Math.min(low, row[j]); } if (low > most) return true; prev = row; }
  return prev[b.length] > most;
}
/** Whether two spellings are one name by ear, in any order of their words; null when that cannot be told (Chinese
 *  characters say no sound here). */
export function soundsAlike(a: string, b: string): boolean | null {
  const sa = scriptOf(a), sb = scriptOf(b); if (sa === 'arabic' || sb === 'arabic') { if ((sa !== 'arabic' && sa !== 'latin') || (sb !== 'arabic' && sb !== 'latin')) return null; return arabicAlike(sa === 'arabic' ? bones(a) : latinBones(a), sb === 'arabic' ? bones(b) : latinBones(b)); }
  const x = sounds(a), y = sounds(b); if (!x?.length || !y?.length) return null;
  const whole = y.join(''), most = (n: number): number => (n < 5 ? 0 : n < 9 ? 1 : 2);
  for (let i = 0; i < x.length; i++) { const t = [...x.slice(i), ...x.slice(0, i)].join(''); if (t[0] === whole[0] ? !apart(t, whole, most(Math.min(t.length, whole.length))) : !apart(t, whole, Math.min(1, most(Math.min(t.length, whole.length))))) return true; }
  return false;
}

/* ---------- several spellings, one name ---------- */
export type Proof = 'you' | 'catalogue' | 'glued' | 'together' | 'works';
const STRENGTH: Record<Proof, number> = { you: 0, catalogue: 1, glued: 2, together: 3, works: 4 };
/** What says that two spellings are one: `n` sites, or works in common; `weak`: only asked about, never joined by it. */
export interface Tie<N> { a: N; b: N; by: Proof; n: number; weak?: boolean }
export interface Rules<N> {
  /** Every way this one is written. */ texts(n: N): readonly string[];
  key(n: N): string;
  /** The catalogue's person it is: «al:119917». */ id(n: N): string | undefined;
  /** Credited beside each other on one work. */ beside(a: N, b: N): boolean;
  /** Told apart by the reader. */ apart(a: N, b: N): boolean;
}
const some = <N>(a: readonly N[], b: readonly N[], f: (x: N, y: N) => boolean): boolean => a.some((x) => b.some((y) => f(x, y)));
/** Whether the spellings of two names can be those of one person: in every script both are written in, two of them are
 *  the same or sound the same. («里見友生» and «里見勇気», both «Satomi Yuuki», cannot.) */
export function canBeOne(a: readonly string[], b: readonly string[]): boolean {
  const by = (l: readonly string[]): Map<Script, string[]> => { const m = new Map<Script, string[]>(); for (const t of l) { const s = scriptOf(t); (m.get(s) ?? m.set(s, []).get(s)!).push(t); } return m; }; const x = by(a), y = by(b);
  for (const [s, l] of x) { const o = y.get(s); if (o && !some(l, o, (p, q) => bareKey(spelled(p)?.key ?? '') === bareKey(spelled(q)?.key ?? '') || soundsAlike(p, q) === true)) return false; }
  return true;
}
/** Whether one name written «Satomi (さとみ)» here and «Satomi (里見)» there is two people: a site writes the name in its own
 *  letters beside it to tell them apart. */
export function twoPeople(name: string, a: readonly string[], b: readonly string[]): boolean {
  const ja = (l: readonly string[], s: Script): boolean => l.some((t) => scriptOf(t) === s) && !l.some((t) => scriptOf(t) === (s === 'han' ? 'kana' : 'han')); return !canBeOne(a, b) || (!name.trim().includes(' ') && ((ja(a, 'han') && ja(b, 'kana')) || (ja(a, 'kana') && ja(b, 'han'))));
}
/** Whether the works two names have in common are enough: one, when they sound the same; two, when their scripts do not let
 *  it be heard; never when it can be heard that they differ (a story's writer here, its artist there). */
export function worksSay(a: readonly string[], b: readonly string[], n: number): boolean {
  if (some(a, b, (x, y) => soundsAlike(x, y) === true)) return n >= 1;
  return n >= 2 && !some(a, b, (x, y) => soundsAlike(x, y) === false);
}
/** The names that a set of ties makes: strongest proof first, each join weighed against all that is already in both. The
 *  same ties give the same names, whatever order they were learned in. */
export function together<N>(nodes: readonly N[], ties: readonly Tie<N>[], r: Rules<N>): N[][] {
  const of = new Map<N, N[]>(nodes.map((n) => [n, [n]]));
  const order = (t: Tie<N>): string => { const x = [r.key(t.a), r.key(t.b)].sort(); return x.join('¦'); };
  const sorted = ties.filter((t) => !t.weak && of.has(t.a) && of.has(t.b)).map((t) => ({ t, k: order(t) })).sort((x, y) => STRENGTH[x.t.by] - STRENGTH[y.t.by] || y.t.n - x.t.n || (x.k < y.k ? -1 : x.k > y.k ? 1 : 0));
  // (One name that shares works with several who are not each other is a shop's or an uploader's, not a person's.)
  const shared = new Map<N, Tie<N>[]>(); for (const { t } of sorted) if (t.by === 'works') for (const n of [t.a, t.b]) (shared.get(n) ?? shared.set(n, []).get(n)!).push(t);
  const faithful = (t: Tie<N>): boolean => [t.a, t.b].every((n) => { const other = t.a === n ? t.b : t.a; return (shared.get(n) ?? []).every((o) => { if (o === t) return true; const third = o.a === n ? o.b : o.a; return of.get(third) === of.get(other) || o.n * 3 <= t.n || canBeOne(r.texts(third), r.texts(other)); }); });
  for (const { t } of sorted) {
    const A = of.get(t.a)!, B = of.get(t.b)!; if (A === B || some(A, B, r.apart)) continue;
    if (t.by !== 'you') {
      if (some(A, B, (x, y) => { const p = r.id(x), q = r.id(y); return !!p && !!q && p !== q && p.slice(0, 2) === q.slice(0, 2); })) continue;
      if (some(A, B, (x, y) => { const p = r.key(x), q = r.key(y); return p !== q && bareKey(p) === bareKey(q) && (p !== bareKey(p) || q !== bareKey(q)); })) continue;
      if (t.by === 'together' || t.by === 'works') {
        const x = A.flatMap((n) => [...r.texts(n)]), y = B.flatMap((n) => [...r.texts(n)]);
        if (some(A, B, r.beside) || !canBeOne(x, y) || (t.by === 'works' && (!worksSay(x, y, t.n) || !faithful(t)))) continue;
      }
    }
    const all = [...A, ...B]; for (const n of all) of.set(n, all);
  }
  return [...new Set(of.values())];
}
