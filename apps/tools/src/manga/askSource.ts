// The query in a source's own words. Every extension has filters of its own (engine.ts EngineField) in its own language:
// tags as boxes, as one list, as a line to type in; an order; years; a state. Here a query is said with whatever a source
// has — its words are known by name and alias (tagFind.ts) — and what could not be said is left to the works' facts
// afterwards (fits.ts). What a source is told is only believed where it is told in full: «manhwa or webtoon» through a box
// that holds one of them is two requests, and two boxes of which nobody knows whether both must hold promise nothing.
import { leaveOut, shelfOf, waysFor, type NameSort, type Role } from './askName';
import type { EngineField, EngineManga, EngineSource } from './engine';
import { sourceFacts } from './facts';
import { personId, saysText, type Condition, type Voice } from './fits';
import { fold } from '../util/arNorm';
import { langTag, UNKNOWN } from './lang';
import { HOMES, LANGS_OF, typeOfLang, type HomeType } from './kinds';
import { AUDIENCES, type Audience, type Held, type Rating, type Sort } from './query';
import { isChildWord, wordsOf, type WordId } from './tagFind';
import { tagById, tagName } from './tags';
import type { Lang, WorkFacts } from './types';

/* ---------- what a field is ---------- */
const NAMES = {
  sort: /sort|order|ordena|orden\b|ordem|trier|\btri\b|urut|sırala|sap xep|sắp xếp|เรียง|排序|並び|順番|정렬|순서|ترتيب|رتب|сортир|порядок|сортув/,
  mode: /condition|mode\b|match\b|operator|opera(?:dor|teur)|\band\s*\/\s*or\b|الشرط|شرط|условие/,
  chapters: /chap|capitulo|capítulo|bölüm|bolum|chương|chuong|จำนวนตอน|話数|话数|章节|화수|회차|عدد الفصول|فصول|глав/,
  year: /year|\baño|\bano\b|année|annee|tahun|\byıl|\byil|\bnăm\b|\bปี|年份|年代|発売年|연도|년도|سنة|السنة|\bгод|\bрік|released?\b/,
  low: /\bmin|from\b|at least|desde|\bde\b|\bdu\b|mulai|başlangıç|\btừ\b|ตั้งแต่|以上|最少|부터|من\b|\bот\b|від/, high: /\bmax|\bto\b|until|hasta|\baté\b|\bau\b|sampai|bitiş|\bđến\b|ถึง|以下|最多|까지|إلى|الى|\bдо\b/,
  grown: /adult|nsfw|mature|18|hentai|contenido|conteúdo|content|rating|yetişkin|dewasa|ผู้ใหญ่|成人|年齢|성인|للكبار|البالغين|взросл|возраст/,
  tags: /^(?:tags?|genres?|genres? ?\/ ?tags|géneros?|generos?|gêneros?|etiquetas|kata kunci|тэги|теги|жанры|ジャンル|タグ|标签|標籤|태그|장르|แท็ก|الوسوم|التصنيفات)$/,
} as const;
const is = (name: string, what: keyof typeof NAMES): boolean => NAMES[what].test(name.toLowerCase()) || NAMES[what].test(fold(name));
/** «Ignored with a text search», in the words sources say it with. («Applied together» is the contrary.) */
const NOT_WITH_TEXT = /(?:ignor|not? work|don.?t work|does(?:n.?t| not) (?:work|support)|not (?:supported|available|used)|unavailable|disabled|without effect).{0,40}(?:text|search|query|title|keyword)|(?:text|search|title|keyword|query).{0,60}(?:ignor|don.?t (?:work|support)|does(?:n.?t| not) (?:work|support(?! sort)))|ignora(?:n|do|dos|da|das)?.{0,40}(?:busc|text|pesquis|titul)|(?:recherche|texte).{0,40}ignor|ignor.{0,40}(?:recherche|texte)|arama.{0,40}(?:yok say|calismaz|çalışmaz|gecersiz|geçersiz)|diabaikan|bo qua|bỏ qua|игнорир|无效|無效|不影響按標題搜索|不影响按标题搜索|不会生效|不會生效|不使用筛选|不使用篩選|無視|優先され|필터는 무시|무시됩니다|(?:تهمل|تتجاهل|يتجاهل|تجاهل|لا تعمل).{0,60}(?:بحث|نص)/;
const ORDER_WORDS: readonly [Sort[], RegExp][] = [
  [['title'], /a\s*[-–~]\s*z|z\s*[-–~]\s*a|alphab|alfab|алфав|алфавіт|\btitle|\btitre|\btitulo|título|judul|\bname\b|nombre|\bnome\b|\bnom\b|\btên\b|ชื่อ|名前|五十音|标题|標題|字母|제목|가나다|이름|الاسم|العنوان|ابجد|أبجد|названи/],
  [['score'], /rat(?:ing|ed)|scor|valora|puntu|\bnota|\bnote\b|avalia|peringkat|puan|đánh giá|danh gia|คะแนน|评分|評分|評価|평점|별점|تقييم|рейтинг|оценк/],
  [['latest'], /updat|actuali|atuali|mis(?:e)? à jour|derni|terbaru|güncel|guncel|cập nhật|cap nhat|ล่าสุด|อัปเดต|อัพเดท|更新|업데이트|최신|تحديث|اخر|آخر|обновл|latest|recent|modif/],
  [['year'], /\byear|release date|\baño|\bano\b|année|date de sortie|tahun|\byıl|\bnăm|\bปี|年份|年代|発売|발매|سنه|سنة|\bгод|релиз/],
  [['added'], /\bnew|added|crea[dt]|nuev|novo|novidade|nouveau|ajout|\bbaru|yeni|mới|เพิ่ม|ใหม่|新着|新作|登録|最新发布|上架|신작|등록|جديد|اضيف|الاضافه|нов|добавл|дата создания/],
  [['follows', 'views7', 'views30', 'views90', 'viewsAll'], /popul|view|visto|vista|visualiz|\bvues?\b|\blus?\b|trend|\bhot|follow|bookmark|favou?r|suivi|dilihat|okun|görün|lượt|xem|นิยม|เข้าชม|人气|人氣|人気|热门|熱門|閲覧|收藏|订阅|조회|인기|즐겨|شعبي|مشاهد|رواج|популяр|просмотр|перегляд|закладк/],
  [['match'], /relevan|best match|pertinen|varsayılan|关联|관련/],
];
const sortsOf = (label: string): Sort[] => { const l = label.toLowerCase(), f = fold(label); return ORDER_WORDS.find(([, re]) => re.test(l) || re.test(f))?.[0] ?? []; };

const REGION: Record<string, WordId> = { japan: 'type:manga', japon: 'type:manga', japao: 'type:manga', jepang: 'type:manga', japonya: 'type:manga', 日本: 'type:manga', 일본: 'type:manga', اليابان: 'type:manga', япония: 'type:manga', korea: 'type:manhwa', 'south korea': 'type:manhwa', coree: 'type:manhwa', corea: 'type:manhwa', coreia: 'type:manhwa', kore: 'type:manhwa', 韩国: 'type:manhwa', 韓国: 'type:manhwa', 韓國: 'type:manhwa', 한국: 'type:manhwa', كوريا: 'type:manhwa', корея: 'type:manhwa', china: 'type:manhua', chine: 'type:manhua', cina: 'type:manhua', cin: 'type:manhua', 中国: 'type:manhua', 中國: 'type:manhua', 内地: 'type:manhua', 大陆: 'type:manhua', 국내: 'type:manhwa', 중국: 'type:manhua', الصين: 'type:manhua', китаи: 'type:manhua' };
/** A list of where works come from («Original language», «Country», «Origine»), and one of what they are translated into. */
const ORIGIN = /orig|countr|region|pa[ií]s\b|\bpays\b|nacionalidad|negara|\basal|ülke|quốc gia|ประเทศ|стран|країн|国家|國家|地区|地區|产地|産地|原语|原語|국가|지역|بلد|البلد|المنشا|المنشأ|الدوله|الدولة/, SPOKEN = /\blang|langue|idioma|bahasa|\bdil(?:i|ler|leri)?\b|язык|мова|لغه|لغة|اللغات|语言|語言|言語|언어|ngôn ngữ|ngon ngu|ภาษา/;
const LANDS: Partial<Record<HomeType, string>> = { manga: 'JP', manhwa: 'KR', manhua: 'CN TW HK', comic: 'US GB CA AU', european: 'FR BE IT ES DE PL RU UA PT NL SE DK NO FI CZ HU RO GR', latin: 'BR MX AR CL CO PE', indonesian: 'ID', thai: 'TH', vietnamese: 'VN', arabic: 'SA EG AE MA DZ TN IQ SY LB JO KW' };
let lands: Map<string, WordId> | null = null;
/** The kind of comic of a language or a country, by its name in the languages the extensions are written in. */
function land(name: string): WordId | undefined {
  if (!lands) {
    lands = new Map(); const add = (n: string | undefined, t: HomeType): void => { const k = fold(n ?? '').trim(); if (k && !lands!.has(k)) lands!.set(k, `type:${t}`); };
    for (const ui of ['en', 'es', 'pt', 'fr', 'it', 'de', 'id', 'vi', 'th', 'tr', 'ru', 'uk', 'pl', 'ar', 'zh', 'zh-Hant', 'ja', 'ko']) try { const l = new Intl.DisplayNames([ui], { type: 'language', fallback: 'none' }), r = new Intl.DisplayNames([ui], { type: 'region', fallback: 'none', style: 'short' }), whole = new Intl.DisplayNames([ui], { type: 'region', fallback: 'none' }); for (const t of HOMES) { for (const c of LANGS_OF[t]) add(l.of(c), t); for (const c of LANDS[t]!.split(' ')) { add(r.of(c), t); add(whole.of(c), t); } } } catch { /* a system without that language */ }
  }
  const k = fold(name).trim(), bare = k.replace(/\s*[([（].*$/, '').trim(); return lands.get(k) ?? (bare !== k && /\bbr|latam|latin/.test(k.slice(bare.length)) ? 'type:latin' : lands.get(bare));
}
/** What a source's word means. `list`: the list it stands in: a country under «Region», a language under «Original
 *  language» is the kind of comic made there; under «Language» it is what one reads it in. */
const words = (label: string, list = ''): readonly WordId[] => {
  const l = list.toLowerCase(), from = ORIGIN.test(l) || ORIGIN.test(fold(list)); const w = wordsOf(label);
  if (w?.length) return !from && (SPOKEN.test(l) || SPOKEN.test(fold(list))) ? w.filter((id) => !id.startsWith('type:')) : w; const r = REGION[fold(label).trim()] ?? (from ? land(label) : undefined); return r ? [r] : w ?? [];
};
const ALL_OF = /^(?:all|any|todos?|todas?|tous|toutes|semua|tümü|hepsi|tất cả|ทั้งหมด|全部|不限|すべて|全て|指定なし|전체|모두|الكل|все|усі|default|none selected|-+|)$/i;

/* ---------- every single thing that can be set ---------- */
type Path = readonly number[]; type Put = readonly [path: Path, state: unknown];
interface Choice { path: Path; how: 'select' | 'check' | 'tri'; at?: number; /** The list or group it is in, and how many of that one's words are of the same kind. */ home: string; name: string; ids: readonly WordId[] }
interface Read { choices: Choice[]; leaves: { path: Path; f: EngineField; name: string }[]; headers: string[] }
function read(fields: readonly EngineField[]): Read {
  const out: Read = { choices: [], leaves: [], headers: [] };
  const walk = (list: readonly EngineField[], base: Path, group: string): void => list.forEach((f, i) => {
    const path = [...base, i], home = base.join('.');
    if (f.kind === 'header') out.headers.push(f.name); else if (f.kind === 'group') { out.leaves.push({ path, f, name: f.name }); walk(f.fields, path, f.name); }
    else if (f.kind === 'check' || f.kind === 'tri') out.choices.push({ path, how: f.kind, home, name: group, ids: words(f.name, group) });
    else if (f.kind !== 'separator') { out.leaves.push({ path, f, name: f.name || group }); if (f.kind === 'select' && !is(f.name, 'sort')) f.values.forEach((v, at) => { if (at || !ALL_OF.test(v.trim())) out.choices.push({ path, how: 'select', at, home: path.join('.'), name: f.name, ids: words(v, f.name || group) }); }); }
  });
  walk(fields, [], ''); return out;
}
/** The tags a source has words for (tags.ts ids). */
export const vocabulary = (fields: readonly EngineField[]): Set<string> => new Set(read(fields).choices.flatMap((c) => c.ids).filter((id) => !id.includes(':')));
const put = (fields: readonly EngineField[], puts: readonly Put[]): EngineField[] => { const copy = JSON.parse(JSON.stringify(fields)) as EngineField[]; for (const [path, state] of puts) { let list = copy; path.forEach((i, d) => { const f = list[i]; if (d === path.length - 1) (f as { state: unknown }).state = state; else list = (f as { fields: EngineField[] }).fields; }); } return copy; };

export interface SourceAsk { how: 'search' | 'popular' | 'latest'; text: string; filters?: EngineField[] }
export interface SourcePlan {
  /** One request each, on every page. */
  asks: SourceAsk[];
  /** The conditions (fits.ts) that what comes back keeps. */
  met: ReadonlySet<string>;
  /** Conditions a result must be known to keep, or it goes: it was only looked for by words. */
  sure: ReadonlySet<string>;
  /** The words of the source: what it lists of a work is all it has of them. */
  vocabulary: ReadonlySet<string>;
}
const FORKS = 3;
/** «Webtoon» is the long strip (query.ts), and stands among the types as often as among the genres. */
const STRIP = 'long-strip';
const inWords = (id: string): string => tagName(id, 'en').replace(/ \(.*\)$/, '').toLowerCase();
/** The type that stands for an original language and for no other; «French» has no such word («European» is more). */
const typeWord = (l: Lang): WordId => { const t = typeOfLang(l); return t && t !== 'rest' && LANGS_OF[t].length === 1 ? `type:${t}` : `origin:${l}`; };
/** Whether a source needs its filter list at all for this query. */
export function needsFilters(h: Held, conditions: readonly Condition[], ratings: readonly Rating[], src: Pick<EngineSource, 'warning'>): boolean {
  const q = h.query; if (conditions.some((c) => !/^(?:text|novel|library|readIn)$|^-(?:by|mag|group):/.test(c.id))) return true;
  return !['match', 'follows', 'latest'].includes(q.sort) || !!q.ascending || (src.warning !== 'safe' && ratings.length > 2);
}
/** How a name may be written at this source, the likeliest first (askAll.ts asks the book of names). */
export type Spell = (sort: NameSort, name: string, key?: string) => readonly string[];
/** How to ask one source. Null: it has no way to look for what is wanted, and there are no words to look for. */
export function planSource(fields: readonly EngineField[], h: Held, conditions: readonly Condition[], ratings: readonly Rating[], src: Pick<EngineSource, 'warning' | 'latest'>, spell: Spell = (_, name) => [name]): SourcePlan | null {
  const q = h.query, text = q.text.trim(), r = read(fields), met = new Set<string>(), sure = new Set<string>(), base: Put[] = [], forks: Put[][][] = []; const used = new Set<string>(), spent = new Set<string>(); const vocab = new Set(r.choices.flatMap((c) => c.ids).filter((id) => !id.includes(':')));
  const labelAt = (path: Path): string => { let list = fields, name = ''; for (const i of path) { const f = list[i]; name = f?.name ?? ''; list = f?.kind === 'group' ? f.fields : []; } return name; };
  const plain = (): SourceAsk => ({ how: 'search', text }); if (text) met.add('text');
  // (It says itself that words and filters do not go together: the words win, and nothing is promised.)
  if (text && r.headers.some((x) => NOT_WITH_TEXT.test(x.toLowerCase()) || NOT_WITH_TEXT.test(fold(x)))) return { asks: [plain()], met, sure, vocabulary: vocab };

  const single = (id: WordId): Choice[] => r.choices.filter((c) => c.ids.length === 1 && c.ids[0] === id && !spent.has(c.path.join('.')) && !(c.how === 'select' && used.has(c.home))).sort((a, b) => rankOf(a, id) - rankOf(b, id));
  const kind = (id: WordId): string => (id.includes(':') ? id.split(':')[0] : AUDIENCES.includes(id as Audience) ? 'audience' : 'tag');
  const kin = (c: Choice, k: string): number => { const all = r.choices.filter((x) => x.home === c.home); return all.filter((x) => x.ids.some((id) => kind(id) === k)).length / all.length; };
  // (A box can stand beside others; one entry of a list keeps the list from saying anything else. «Manga» under Type
  // means more than «Manga» among the genres.)
  function rankOf(c: Choice, id: WordId): number { return (c.how === 'select' ? 1 : 0) + (kin(c, kind(id)) >= 0.5 ? 0 : 2); }
  const take = (c: Choice, state: unknown): Put => { if (c.how === 'select') used.add(c.home); else spent.add(c.path.join('.')); return [c.path, state]; };
  const on = (c: Choice): unknown => (c.how === 'select' ? c.at : c.how === 'tri' ? 1 : true);
  const room = (): number => Math.floor(FORKS / Math.max(1, forks.reduce((n, f) => n * f.length, 1)));
  const mode = (home: string, all: boolean, excluded = false): boolean => {
    // (Its own «all of them / any of them», for the wanted: the one that does not speak of leaving out.)
    for (const { path, f, name } of r.leaves) if (f.kind === 'select' && !used.has(path.join('.')) && (is(name, 'mode') || f.values.length === 2)) { const at = f.values.findIndex((v) => (all ? /\band\b|^all\b|^y$|^และ|^و$|\be\b|\bet\b|\bve\b|\bvà\b|\bи\b|且|모두/i : /\bor\b|^any\b|\bo\b|\bou\b|veya|hoặc|หรือ|^أو|\bили\b|或|하나/i).test(v)); if (at < 0 || /exclu|without|leave|no quer|исключ|除外|排除|استبعاد/i.test(name) !== excluded) continue; void home; used.add(path.join('.')); base.push([path, at]); return true; }
    return false;
  };
  /** Any of these words will do: boxes side by side when they are a set of their own, else a request for each. */
  const either = (ids: WordId[], cond: string): boolean => {
    // (One it has no word for: it is asked for the others. What comes still fits.)
    // (Several boxes may be of one type: «French» and «German» are both European.)
    const cs = ids.flatMap((id) => { const l = single(id); return l[0] && l[0].how !== 'select' && id.startsWith('type:') ? l.filter((c) => c.home === l[0].home) : l.slice(0, ids.length > 1 || id.split(':')[0] !== 'type' ? 1 : Math.min(FORKS, room())).filter((c) => c.home === l[0].home); }); if (!cs.length) return false; const boxes = cs.every((c) => c.how !== 'select' && c.home === cs[0].home);
    if (cs.length === 1) { base.push(take(cs[0], on(cs[0]))); if (cs[0].how === 'check') only(cs); } else if (boxes && kin(cs[0], kind(ids[0])) >= 0.5) { for (const c of cs) base.push(take(c, on(c))); only(cs); } else if (boxes && mode(cs[0].home, false)) for (const c of cs) base.push(take(c, on(c))); else if (cs.length <= room()) forks.push(cs.map((c) => [take(c, on(c))])); else return false;
    met.add(cond); return true;
  };
  // (Boxes that come checked: the others of the set are cleared.)
  const only = (cs: Choice[]): void => { if (cs[0].how !== 'check' || kin(cs[0], kind(cs[0].ids[0])) < 0.5) return; for (const x of r.choices) if (x.home === cs[0].home && !cs.includes(x)) base.push([x.path, false]); };
  const without = (id: WordId, cond: string): boolean => { const c = r.choices.find((x) => x.how === 'tri' && x.ids.includes(id) && x.ids.length === 1); if (!c) return false; base.push(take(c, 2)); met.add(cond); return true; };
  /** A closed set of which some are left out: the others wanted, when it cannot say «not». */
  const others = (no: WordId[], k: string, conds: string[]): void => {
    if (no.every((id, i) => without(id, conds[i]))) return; const set = r.choices.filter((c) => c.ids.length === 1 && (kind(c.ids[0]) === k || (k === 'type' && c.ids[0] === STRIP)) && kin(c, k) >= 0.5), home = set[0]?.home, mine = set.filter((c) => c.home === home); if (!mine.length || !mine.some((c) => no.includes(c.ids[0]))) return;
    const rest = mine.filter((c) => !no.includes(c.ids[0])); if (!rest.length) return;
    if (mine[0].how === 'check') { for (const c of mine) base.push(take(c, rest.includes(c))); for (const x of r.choices) if (x.home === home && !mine.includes(x) && !ALL_OF.test(labelAt(x.path)) && !isChildWord(labelAt(x.path))) base.push([x.path, true]); } else if (!text && !used.has(home!) && rest.length <= room()) forks.push(rest.map((c) => [take(c, on(c))])); else return;
    for (const c of conds) met.add(c);
  };

  const wants = conditions.filter((c) => c.narrows).map((c) => c.id); const yes = Object.keys(q.tags).filter((id) => q.tags[id] === 1).sort(), no = Object.keys(q.tags).filter((id) => q.tags[id] === -1).sort();
  // Children first: such a word is never chosen and, where a box can say «not», always left out.
  let guards = 0; for (const c of r.choices) if (c.how === 'tri' && isChildWord(labelAt(c.path))) { base.push(take(c, 2)); guards++; }
  const typed = r.leaves.find((x) => x.f.kind === 'text' && is(x.name, 'tags')), line: string[] = [], hers: string[] = [], his: string[] = []; const dash = r.headers.some((x) => /dash|minus|\(\s*-\s*\)|-tag|exclu/i.test(x));

  // (A few keep women's and men's tags in lines of their own, and answer nothing at all to a word that stands in the wrong
  // one: only the words for children are left out there, as they are written there; the rest is seen to afterwards.)
  const side = (re: RegExp): Read['leaves'][number] | undefined => r.leaves.find((x) => x.f.kind === 'text' && re.test(x.name.trim())), her = side(/^female tags?$/i), him = side(/^male tags?$/i), sided = !!her && !!him;

  // What it is about.
  const tellTags = (ids: string[]): void => {
    if (!ids.length) return;
    if (q.yesMode === 'any' && ids.length > 1) { const can = ids.filter((id) => single(id).length).slice(0, Math.max(1, room())); if (can.length) { const cs = can.map((id) => single(id)[0]); if (cs.length > 1 && cs.every((c) => c.how !== 'select' && c.home === cs[0].home) && mode(cs[0].home, false)) for (const c of cs) base.push(take(c, on(c))); else if (cs.length === 1) base.push(take(cs[0], on(cs[0]))); else forks.push(cs.map((c) => [take(c, on(c))])); met.add('+tags'); } return; }
    const boxes = new Map<string, string[]>();
    for (const id of ids) { const c = single(id)[0]; if (c) { base.push(take(c, on(c))); if (c.how === 'select') met.add(`+tag:${id}`); else boxes.set(c.home, [...(boxes.get(c.home) ?? []), id]); } else if (typed) { (sided && tagById(id)?.adult ? hers : line).push(inWords(id)); met.add(`+tag:${id}`); } }
    // (Two boxes of one set: both must hold only if it says so.)
    for (const [home, l] of boxes) if (l.length === 1 || mode(home, true)) for (const id of l) met.add(`+tag:${id}`);
  };
  tellTags(yes);
  if (q.noMode === 'any' || no.length < 2) for (const id of [...no, ...h.tags.filter((x) => !no.includes(x) && !AUDIENCES.includes(x as Audience))]) if (!without(id, `-tag:${id}`) && typed && dash && !sided) { line.push(`-${inWords(id)}`); met.add(`-tag:${id}`); }

  // What kind it is, and where it is from: the same words in nearly every source.
  const types = Object.entries(q.types), origins = Object.entries(q.origin); const type1 = types.filter((x) => x[1] === 1).map((x) => (x[0] === 'webtoon' ? STRIP : `type:${x[0]}`)), from = [...new Set(origins.filter((x) => x[1] === 1).map((x) => typeWord(x[0])))];
  if (type1.length) either(type1, '+type'); if (from.length) { if (type1.length && from.every((t) => type1.includes(t)) && type1.length === from.length) { if (met.has('+type')) met.add('+origin'); } else if (!type1.length) either(from, '+origin'); }
  if (!type1.length && !from.length) { const out = [...types.filter((x) => x[1] === -1).map((x) => [`type:${x[0]}`, `-type:${x[0]}`]), ...((q.tags[STRIP] === -1 && (q.noMode === 'any' || no.length < 2)) && !met.has(`-tag:${STRIP}`) ? [[STRIP, `-tag:${STRIP}`]] : []), ...origins.filter((x) => x[1] === -1).map((x) => [typeWord(x[0]), `-origin:${x[0]}`])]; if (out.length) others(out.map((x) => x[0]), 'type', out.map((x) => x[1])); }
  const whom = AUDIENCES.filter((a) => q.audience[a] === 1), notWhom = AUDIENCES.filter((a) => q.audience[a] === -1); if (whom.length) either(whom, '+audience'); for (const a of notWhom) without(a, `-tag:${a}`);
  if (q.status.length && q.status.length < 5) either(q.status.map((s) => `status:${s}`), 'status');

  // For whom: an age rating of its own, a box or a list for what is for adults.
  const grown = ratings.some((x) => x === 'erotica' || x === 'explicit'), tame = ratings.some((x) => x === 'safe' || x === 'suggestive');
  const rated = r.choices.filter((c) => c.ids.length === 1 && kind(c.ids[0]) === 'rating' && c.how === 'check');
  if (rated.length > 1) { const ok = rated.filter((c) => ratings.includes(c.ids[0].slice(7) as Rating)); if (ok.length) { for (const c of rated) base.push(take(c, ok.includes(c))); if (q.ratings.length && ratings.every((x) => ok.some((c) => c.ids[0] === `rating:${x}`))) met.add('rating'); } }
  else for (const { path, f, name } of r.leaves) if (f.kind === 'select' && !used.has(path.join('.')) && is(name, 'grown') && f.values.length <= 5) {
    const at = (re: RegExp, ids: WordId[]): number => f.values.findIndex((v) => re.test(v.trim()) || (words(v).length > 0 && words(v).every((w) => ids.includes(w)))); const safe = at(/^(?:none|no|non|safe(?: only)?|hide|sfw|нет|不显示|非表示|بدون)$/i, ['rating:safe', 'rating:suggestive']), adult = at(/^(?:only|yes|18\s?\+|\+\s?18|solo adultos|только)$/i, ['adult', 'hentai', 'rating:explicit', 'rating:erotica']);
    if (!grown && safe >= 0) { used.add(path.join('.')); base.push([path, safe]); guards++; if (q.ratings.length === 2) met.add('rating'); } else if (grown && !tame && adult >= 0) { used.add(path.join('.')); base.push([path, adult]); guards++; if (ratings.length === 2) met.add('rating'); }
  }
  if (!grown) for (const c of r.choices) if (c.how === 'tri' && c.ids.length === 1 && tagById(c.ids[0])?.adult && tagById(c.ids[0])?.rating !== 'suggestive' && !spent.has(c.path.join('.'))) { base.push(take(c, 2)); guards++; }
  if (typed && dash && src.warning !== 'safe' && grown) { if (sided) { hers.push('-loli'); his.push('-shota'); } else line.push('-lolicon', '-shotacon'); guards++; }

  // Numbers: years and chapters, each as two ends, as one list of years, or to type in.
  const leaf = (what: 'year' | 'chapters', end?: 'low' | 'high'): Read['leaves'][number] | undefined => r.leaves.find(({ path, f, name }) => { if ((f.kind !== 'select' && f.kind !== 'text') || used.has(path.join('.'))) return false; const years = f.kind === 'select' && f.values.filter((v) => /^(?:19|20)\d\d(?:年)?$/.test(v.trim())).length > 4; const mine = what === 'year' ? years || is(name, 'year') : is(name, 'chapters'); return mine && (end ? is(name, end) && !is(name, end === 'low' ? 'high' : 'low') : !is(name, 'low') || !is(name, 'high')); });
  const number = (l: Read['leaves'][number], n: number, end: 'low' | 'high' | null): boolean => {
    if (l.f.kind === 'text') { used.add(l.path.join('.')); base.push([l.path, String(n)]); return true; } if (l.f.kind !== 'select') return false;
    const vs = l.f.values.map((v) => Number(/\d+/.exec(v)?.[0] ?? NaN)); let at = vs.indexOf(n); const exact = at >= 0;
    if (!exact && end) vs.forEach((v, i) => { if (end === 'low' ? v < n && (at < 0 || v > vs[at]) : v > n && (at < 0 || v < vs[at])) at = i; });
    if (at < 0) return false; used.add(l.path.join('.')); base.push([l.path, at]); return exact;
  };
  const range = (what: 'year' | 'chapters', cond: string, v?: [number | null, number | null]): void => {
    if (!v || (v[0] === null && v[1] === null)) return; const low = leaf(what, 'low'), high = leaf(what, 'high');
    // (Years by one end alone may well be the one field for a year: then it is not an end.)
    if (what === 'year' ? low && high : low || high) { const a = v[0] === null || (!!low && number(low, v[0], 'low')), b = v[1] === null || (!!high && number(high, v[1], 'high')); if (a && b) met.add(cond); return; }
    const one = leaf(what); if (!one || what !== 'year' || v[0] === null || v[1] === null) return; if (v[0] === v[1]) { if (number(one, v[0], null)) met.add(cond); return; }
    if (one.f.kind === 'text' && v[1] > v[0] && v[1] - v[0] < room()) { used.add(one.path.join('.')); forks.push(Array.from({ length: v[1] - v[0] + 1 }, (_, i) => [[one.path, String(v[0]! + i)] as Put])); met.add(cond); return; }
    if (one.f.kind === 'select') { const years = Array.from({ length: Math.min(9, v[1] - v[0] + 1) }, (_, i) => v[0]! + i), at = years.map((y) => (one.f as { values: string[] }).values.findIndex((x) => Number(/\d{4}/.exec(x)?.[0]) === y)); if (v[1] - v[0] < 9 && at.every((i) => i >= 0) && at.length <= room()) { used.add(one.path.join('.')); forks.push(at.map((i) => [[one.path, i] as Put])); met.add(cond); } }
  };
  range('year', 'years', q.years); range('chapters', 'chapters', q.chapters);

  // Names: people, a magazine, a translators' group, by whatever filter it has for them (askName.ts).
  const told = new Set<string>(), nameWords: string[] = []; const at = (p: Path): string => p.join('.');
  const nameIn = (id: string, sort: NameSort, name: string, role?: Role, key?: string): void => {
    const w = waysFor(fields, { sort, spellings: spell(sort, name, key), plain: false, ...(role ? { role } : {}) }).find((x) => x.asks[0].puts.every(([p]) => (typed && at(p) === at(typed.path)) || (!used.has(at(p)) && !spent.has(at(p)))) && (x.how !== 'by' || !x.asks[0].text || (!text && !nameWords.length))); if (!w) return;
    // (An author's field and an artist's are two requests; with no room for both, the first alone: what comes is still theirs.)
    const asks = w.asks.length > 1 && w.asks.length <= room() && w.asks.every((a) => !a.text && a.puts.every(([p]) => !typed || at(p) !== at(typed.path))) ? w.asks : w.asks.slice(0, 1); for (const a of asks) for (const [p] of a.puts) { used.add(at(p)); spent.add(at(p)); }
    if (asks.length > 1) forks.push(asks.map((a) => [...a.puts])); else { if (asks[0].text) nameWords.push(asks[0].text); for (const [p, state] of asks[0].puts) if (typed && at(p) === at(typed.path)) line.push(String(state)); else base.push([p, state]); }
    told.add(id); if (w.sure) met.add(id);
  };
  const people = q.people.filter((p) => p.want === 1), names = <T>(r: Partial<Record<string, T>>, v: T): string[] => Object.keys(r).filter((n) => r[n] === v); let look = '';
  for (const p of people) nameIn(personId(p), 'person', p.name, p.role, p.key); for (const n of names(q.magazines, 1)) nameIn(`+mag:${fold(n)}`, 'magazine', n); for (const n of names(q.groups, 1)) nameIn(`+group:${fold(n)}`, 'group', n);
  // (No line for a name: the name is looked for as words, and only what is known to be theirs stays.)
  const lost = people.find((p) => !told.has(personId(p))); if (lost && !text && !nameWords.length) { look = spell('person', lost.name, lost.key)[0] ?? lost.name; for (const p of people) if (!met.has(personId(p))) sure.add(personId(p)); }
  // (Whose works are not wanted, where it can say that: else it is done on what it answers.)
  const nameOut = (id: string, sort: NameSort, name: string, role?: Role, key?: string): void => {
    const no = leaveOut(fields, { sort, spellings: spell(sort, name, key), ...(role ? { role } : {}) }); if (!no || (no.text && !text) || no.puts.some(([p]) => used.has(at(p)) || spent.has(at(p)))) return;
    if (no.text) nameWords.push(no.text); for (const [p, state] of no.puts) { if (typed && at(p) === at(typed.path)) line.push(String(state)); else { base.push([p, state]); used.add(at(p)); spent.add(at(p)); } } met.add(id);
  };
  for (const p of q.people) if (p.want === -1) nameOut(personId(p), 'person', p.name, p.role, p.key); for (const n of names(q.magazines, -1)) nameOut(`-mag:${fold(n)}`, 'magazine', n); for (const n of [...names(q.groups, -1), ...h.groups.filter((g) => q.groups[g] === undefined)]) nameOut(`-group:${fold(n)}`, 'group', n);
  const search = [text || look, ...nameWords].filter(Boolean).join(' ');
  for (const [x, l] of [[typed, line], [her, hers], [him, his]] as const) if (l.length && x) base.push([x.path, l.join(', ')]);

  // In which order.
  let ordered = false; const up = q.ascending ?? q.sort === 'title', plainSort = q.sort === 'match' && !q.ascending;
  if (!plainSort || !text) for (const { path, f, name: label } of r.leaves) {
    if (ordered || used.has(path.join('.')) || !(f.kind === 'sort' || (f.kind === 'select' && (is(label, 'sort') || f.values.filter((v) => sortsOf(v).length).length > f.values.length / 2)))) continue; const want: Sort = q.sort === 'match' ? 'follows' : q.sort;
    const vs = f.kind === 'sort' || f.kind === 'select' ? f.values : []; const fit = vs.map((v, i) => [v, i] as const).filter(([v]) => sortsOf(v).includes(want)); if (!fit.length) continue;
    // (Two of them for one order — A–Z and Z–A, most and least viewed: the one of the right direction.)
    const down = /z\s*[-–~]\s*a|desc|least|menos|oldest|antig/i; const at = (fit.find(([v]) => down.test(v) === (want === 'title' ? !up : up)) ?? fit[0])[1]; used.add(path.join('.')); base.push([path, f.kind === 'sort' ? { index: at, ascending: up } : at]); ordered = true;
  }

  const helped = told.size > 0 || wants.some((id) => met.has(id) || partly(id));
  // (Nothing of what is wanted can be said, and no words either: whatever it gave would only be its newest works.)
  if (!text && !look && wants.some((id) => id !== 'readIn') && !helped) return null;
  function partly(id: string): boolean { const t = id.startsWith('+tag:') ? id.slice(5) : ''; return !!t && r.choices.some((c) => c.ids.includes(t) && spent.has(c.path.join('.'))); }
  // (Filters are sent when they say something that was asked for, or keep something out; else the source's own list of what
  // is popular or new is the surer one.)
  const says = helped || ordered && !plainSort || [...met].some((id) => id !== 'text') || (src.warning !== 'safe' && guards > 0) || forks.length > 0;
  if (!says) return { asks: [search ? { how: 'search', text: search } : { how: q.sort === 'latest' && src.latest ? 'latest' : 'popular', text: '' }], met, sure, vocabulary: vocab };
  let sets: Put[][] = [base]; for (const f of forks) sets = sets.flatMap((s) => f.map((x) => [...s, ...x]));
  return { asks: sets.map((s) => ({ how: 'search', text: search, filters: put(fields, s) })), met, sure, vocabulary: vocab };
}

/* ---------- what it answers ---------- */
const TOONS = /manhwa|webtoon|\btoons?\b|toon/i;
/** A source's entry as a voice. Only what a list needs is kept of it: there may be thousands. */
export function sourceVoice(m: EngineManga, src: EngineSource, plan: Pick<SourcePlan, 'met' | 'vocabulary'> & { sure?: ReadonlySet<string> }, rank: number): Voice {
  // (What the synopsis says is in the facts by now.)
  const f: WorkFacts = { ...sourceFacts(m, src), synopses: [] }; const read = (m.genres ?? []).map((g) => words(g)), has = [...new Set(read.flat().filter((id) => !id.includes(':')))], listed = read.length > 1; const status = m.status ? words(m.status).find((w) => w.startsWith('status:'))?.slice(7) as Voice['status'] : undefined;
  // (It lists the genres and not this one, though it has the word: then its own filter did not hold.)
  const not = listed ? [...plan.met].filter((c) => c.startsWith('+tag:') && !has.includes(c.slice(5)) && plan.vocabulary.has(c.slice(5))) : [], met = not.length ? new Set([...plan.met].filter((c) => !not.includes(c))) : plan.met;
  const lang = langTag(src.lang), hangul = /[가-힣]/.test(m.title) && lang !== 'ko', type = read.flat().find((id) => id === 'type:manhwa' || id === 'type:manhua') ?? read.flat().find((id) => id === 'type:comic');
  const hint = type === 'type:manhwa' || f.longStrip || hangul || TOONS.test(src.name) ? 'ko' : type === 'type:manhua' || /manhua/i.test(src.name) ? 'zh' : type ? 'en' : undefined;
  return { facts: f, rank, has, ...(listed ? { tells: (id: string) => plan.vocabulary.has(id) } : {}), ...(f.adult || f.adultSite ? { ratings: ['erotica', 'explicit'] as Rating[] } : src.warning === 'safe' ? { ratings: (has.includes('ecchi') ? ['suggestive'] : ['safe', 'suggestive']) as Rating[] } : f.rating ? { ratings: [f.rating] } : {}), ...(status ? { status } : {}), ...(lang !== UNKNOWN ? { readIn: [lang] } : {}), writers: f.authors.length && m.artist && m.author ? [m.author] : [], artists: m.artist ? [m.artist] : [], ...(hint && !f.origin ? { hint } : {}), met, ...(plan.sure?.size ? { needs: plan.sure } : {}) };
}
const scriptOf = (s: string): string => (/\p{Script=Arabic}/u.test(s) ? 'ar' : /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(s) ? 'cjk' : /\p{Script=Hangul}/u.test(s) ? 'ko' : /\p{Script=Cyrillic}/u.test(s) ? 'cy' : /\p{Script=Thai}/u.test(s) ? 'th' : 'la');
/** How far each entry of an answer can be trusted to be what the words were for. Some sources do not search at all and send
 *  their usual list, many fill up with what is only a little like it. A single one is believed: it may be found by another
 *  of its names (but not when it holds only some of the words: then it was found by those); so is, in a handful, what is in another script than the words. What does not hold them there may be for
 *  them or not («open»: under «not known», until somebody says that it has such a name). In a long list that has to be
 *  confirmed by somebody who knows that other name («doubt»: not shown until then) — and where it is in another script than
 *  the words, nobody can say («open»), unless the source (`lang`) hardly knows that script. */
export function heard(list: readonly EngineManga[], text: string, long = list.length >= 8, lang = 'all'): ('yes' | 'open' | 'doubt')[] {
  const k = scriptOf(text), all = list.map((m) => saysText([m.title, ...(m.altTitles ?? [])], text)), some = (m: EngineManga): boolean => text.split(/\s+/).some((w) => w.length > 2 && saysText([m.title, ...(m.altTitles ?? [])], w));
  // (Asked in Arabic, an English source that sends a page full, and not one with the words on it, sends what it has.)
  const lost = list.length >= 8 && k !== 'la' && LATIN.test(langTag(lang)) && !all.includes(true) && list.every((m) => scriptOf(m.title) !== k);
  return list.map((m, i) => (all[i] || (!long && ((list.length === 1 && !some(m)) || scriptOf(m.title) !== k)) ? 'yes' : !lost && (!long || scriptOf(m.title) !== k) ? 'open' : 'doubt'));
}
/** Languages written in Latin letters. */
const LATIN = /^(?:en|es|pt|fr|de|it|id|ms|vi|tr|pl|nl|ro|hu|cs|sk|hr|sl|sv|da|no|nb|fi|et|lv|lt|ca|gl|eu|sq|tl|fil)(?:-|$)/i;

/* ---------- a source that does not listen to its filter ---------- */
const FIRSTS = new Map<string, { wants: readonly string[]; urls: readonly string[] }[]>(), DEAF = new Set<string>();
/** (A source that has manga only gives all it has for «manga», for «from Japan» and for «shounen» perhaps, and heeds every word.) */
const KINDS = new Set(['+type', '+origin', '+audience']);
/** Whether a source heeds its filter, as far as anybody knows: `urls` is the first page it gave for these conditions and no
 *  words. The same works for two that have nothing to do with each other, or what it gives when it is asked for nothing:
 *  it does not, and what it was asked for says nothing of what it gives. */
export function listens(src: Pick<EngineSource, 'id' | 'version'>, met: ReadonlySet<string>, urls: readonly string[]): boolean {
  const k = `${src.id}@${src.version}`, wants = [...met].filter((x) => x.startsWith('+') && !KINDS.has(x)); if (DEAF.has(k)) return false; if (!wants.length || urls.length < 8) return true;
  const first = urls.slice(0, 30), same = (l: readonly string[]): boolean => l.filter((u) => first.includes(u)).length >= Math.min(l.length, first.length) * 0.9, had = FIRSTS.get(k) ?? [];
  if (same(shelfOf.get(k) ?? ['-']) || had.some((o) => !o.wants.every((x) => wants.includes(x)) && !wants.every((x) => o.wants.includes(x)) && same(o.urls))) { DEAF.add(k); return false; }
  FIRSTS.set(k, [...had.slice(-3), { wants, urls: first }]); return true;
}
export const isDeaf = (src: Pick<EngineSource, 'id' | 'version'>): boolean => DEAF.has(`${src.id}@${src.version}`);
/** What such a source was asked for by its filters is not known of what it gives: only what somebody else says so of stays. */
export const unheeded = (p: SourcePlan): void => { p.sure = new Set([...p.sure, ...[...p.met].filter((x) => x.startsWith('+'))]); p.met = new Set([...p.met].filter((x) => x === 'text')); };
export const forgetListening = (): void => { FIRSTS.clear(); DEAF.clear(); shelfOf.clear(); };
/** Its list is not all there yet: it says itself that it has to be opened again for the genres. */
export const unripe = (fields: readonly EngineField[]): boolean => !vocabulary(fields).size && read(fields).headers.some((h) => /reset|restab|redefin|réinit|reinit|zurücks|sıfırla|atur ulang|đặt lại|сброс|重置|リセット|초기화|إعادة|รีเซ็ต|(?:press|tap|open).{0,40}(?:again|load|show)|(?:load|fetch)ing/i.test(h));
