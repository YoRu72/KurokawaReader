// Other names a family goes by: its name in its own script (a Japanese, Korean or Chinese face's local name — what a
// subtitle often writes), and a release's former or successor name. A source is asked by these only when the name as
// written found nothing there; the faces found are verified as that other name and kept under the name asked
// (fetcher.ts). Each pair is the same design (a renamed release, a successor that kept its letters).
import { normFamily } from './normalise';

const PAIRS: [string, string][] = [
  // renamed releases
  ['Source Sans Pro', 'Source Sans 3'], ['Source Serif Pro', 'Source Serif 4'], ['Source Code Variable', 'Source Code Pro'],
  ['Vazir', 'Vazirmatn'], ['Droid Arabic Naskh', 'Noto Naskh Arabic'], ['Droid Arabic Kufi', 'Noto Kufi Arabic'],
  ['Noto Sans CJK JP', 'Noto Sans JP'], ['Noto Sans CJK KR', 'Noto Sans KR'], ['Noto Sans CJK SC', 'Noto Sans SC'], ['Noto Sans CJK TC', 'Noto Sans TC'],
  ['Noto Serif CJK JP', 'Noto Serif JP'], ['Noto Serif CJK KR', 'Noto Serif KR'], ['Noto Serif CJK SC', 'Noto Serif SC'], ['Noto Serif CJK TC', 'Noto Serif TC'],
  ['Mplus 1p', 'M PLUS 1p'], ['Rounded Mplus 1c', 'M PLUS Rounded 1c'], ['Rounded M+ 1c', 'M PLUS Rounded 1c'], ['M+ 1p', 'M PLUS 1p'],
  ['Scheherazade', 'Scheherazade New'], ['Lateef Regular', 'Lateef'], ['Libertinus', 'Libertinus Serif'],
  // Arabic (the sites that keep these know them by their Latin names alone)
  ['الخبر', 'AF_El Khobar'], ['الطائف', 'AF_Taif'], ['نجد', 'AF_Najed'], ['عنيزة', 'AF_Unizah'], ['القصيم', 'AF_Quseem'], ['الحجاز', 'AF_Hijaz'], ['المهند', 'AL-Mohanad'],
  // Japanese
  ['源ノ角ゴシック', 'Source Han Sans'], ['源ノ明朝', 'Source Han Serif'], ['源ノ角ゴシック JP', 'Source Han Sans JP'], ['源ノ明朝 JP', 'Source Han Serif JP'],
  ['IPAexゴシック', 'IPAexGothic'], ['IPAex明朝', 'IPAexMincho'], ['IPAゴシック', 'IPAGothic'], ['IPA明朝', 'IPAMincho'], ['IPAPゴシック', 'IPAPGothic'], ['IPAP明朝', 'IPAPMincho'],
  ['けいふぉんと', 'Keifont'], ['あずきフォント', 'Azuki'], ['あずきフォントP', 'Azuki P'], ['あずきフォントL', 'Azuki L'], ['うずらフォント', 'Uzura'],
  ['源暎アンチック', 'GenEi Antique'], ['源暎ゴシック', 'GenEi Gothic'], ['源暎こぶり明朝', 'GenEi Koburi Mincho'], ['源暎ちくご明朝', 'GenEi Chikugo Mincho'],
  ['ほのか明朝', 'Honoka Mincho'], ['ほのか丸ゴシック', 'Honoka Maru Gothic'], ['刻ゴシック', 'Koku Gothic'], ['刻明朝', 'Koku Mincho'],
  ['美咲ゴシック', 'Misaki Gothic'], ['美咲明朝', 'Misaki Mincho'], ['はんなり明朝', 'Hannari'], ['こころ明朝', 'Kokoro'],
  ['たぬき油性マジック', 'TanukiMagic'], ['マメロン', 'Mamelon'], ['いろはマル', 'Irohamaru'], ['コーポレート・ロゴ', 'Corporate Logo'],
  ['小杉ゴシック', 'Kosugi'], ['小杉丸ゴシック', 'Kosugi Maru'], ['さわらび明朝', 'Sawarabi Mincho'], ['さわらびゴシック', 'Sawarabi Gothic'],
  ['VL ゴシック', 'VL Gothic'], ['VL Pゴシック', 'VL PGothic'],
  // Korean
  ['나눔고딕', 'NanumGothic'], ['나눔명조', 'NanumMyeongjo'], ['나눔바른고딕', 'NanumBarunGothic'], ['나눔스퀘어', 'NanumSquare'], ['나눔스퀘어라운드', 'NanumSquareRound'],
  ['나눔고딕코딩', 'NanumGothicCoding'], ['나눔손글씨 펜', 'Nanum Pen Script'], ['나눔손글씨 붓', 'Nanum Brush Script'], ['본고딕', 'Source Han Sans K'], ['본명조', 'Source Han Serif K'],
  ['메이플스토리', 'Maplestory'], ['서울한강', 'Seoul Hangang'], ['서울남산', 'Seoul Namsan'],
  // Chinese
  ['思源黑体', 'Source Han Sans SC'], ['思源宋体', 'Source Han Serif SC'], ['思源黑體', 'Source Han Sans TC'], ['思源宋體', 'Source Han Serif TC'],
  ['霞鹜文楷', 'LXGW WenKai'], ['霞鶩文楷', 'LXGW WenKai TC'], ['霞鹜新晰黑', 'LXGW Neo XiHei'], ['站酷快乐体', 'ZCOOL KuaiLe'], ['站酷小薇体', 'ZCOOL XiaoWei'],
  ['站酷庆科黄油体', 'ZCOOL QingKe HuangYou'], ['马善政毛笔楷书', 'Ma Shan Zheng'], ['刘建毛草', 'Liu Jian Mao Cao'], ['龙藏体', 'Long Cang'], ['志莽行书', 'Zhi Mang Xing'],
];
let map: Map<string, string[]> | null = null;
/** The other names of a family (none for most): from a local or former name to the name sources know — one way, so a
 *  name that already finds its family is never asked twice. */
export function aliasesOf(family: string): string[] {
  if (!map) { map = new Map(); for (const [a, b] of PAIRS) { const x = normFamily(a), y = normFamily(b); if (!x || !y || x === y) continue; map.set(x, [...(map.get(x) ?? []), b]); } }
  return map.get(normFamily(family)) ?? map.get(normFamily(family.replace(/^\s*(ال)?خط\s+/, ''))) ?? [];
}
let both: Map<string, string[]> | null = null;
/** Every name of the pairs a family is in, either way: what a downloaded file may call itself. */
export function namesOf(family: string): string[] {
  if (!both) { both = new Map(); const add = (k: string, n: string): void => { if (k) both!.set(k, [...(both!.get(k) ?? []), n]); }; for (const [a, b] of PAIRS) { const x = normFamily(a), y = normFamily(b); add(x, b); if (y !== x) add(y, a); } }
  return both.get(normFamily(family)) ?? [];
}
