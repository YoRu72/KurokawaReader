// How one extension is asked for the works of a person, a circle, a translators' group, a magazine, a publisher, a parody
// or a character. No extension is known here by its name: what it can do is read off its own filters, whose names come in
// some twenty languages, and off the notes it writes over them. Names chosen from a list are surest, then its field for
// them, then its «search by», then words with a prefix that it explains itself; the plain search comes last, and what it
// finds counts only when the work is known to be theirs. (In the largest repository 420 of 1,743 extensions have such a
// filter: 387 for people, and 340 of these list works without saying whose they are.)
import { EngineError, type EngineField, type EngineManga, type EngineSource, type MangaEngine } from './engine';
import type { NameSort } from './nameLearn';
import { sameAuthors, splitNames } from './titles';
import { fold as folded } from '../util/arNorm';

export type { NameSort };
export type Role = 'any' | 'author' | 'artist';
/** (Turkish «ı» and Vietnamese «đ» are letters of their own, but sites write their names with and without them. The words
 *  below are held folded, Cyrillic «й» as «и». A name in plain letters has nothing to fold: lists hold thousands.) */
const fold = (s: string): string => (/^[\x20-\x7e]*$/.test(s) ? s.toLowerCase().replace(/ +/g, ' ').trim() : folded(s).replace(/ı/g, 'i').replace(/đ/g, 'd'));
/** Whom to ask for: the spellings, likeliest first. */
export interface Whom { sort: NameSort; spellings: readonly string[]; /** Of a person. */ role?: Role }
/** Where in a filter list, and what is set there. */
export type Put = readonly [path: readonly number[], state: unknown];
/** One request: words for its search, and what to set in its filters. */
export interface NameAsk { text: string; puts: readonly Put[]; /** What this field credits them with; `none`: a circle's or a magazine's, and the work's author may be somebody else. */ as: Exclude<Role, 'any'> | 'both' | 'none' }
export interface Way {
  how: 'list' | 'text' | 'by' | 'prefix' | 'plain';
  spelling: string;
  /** Together they are the answer: an author's field and an artist's are two requests, for both at once would ask for works
   *  that are all their own. */
  asks: readonly NameAsk[];
  /** By its own filter, so its word is taken (`askName` still looks whether it listened). */
  own: boolean;
  /** What comes is theirs in the role that was asked for; not so when only its author's field could be asked for an artist. */
  sure: boolean;
  /** Which fields these are: the same for every name. */
  at: string;
}

/* ---------- what a field's name says ---------- */
type Kind = 'author' | 'artist' | 'model' | 'circle' | 'team' | 'group' | 'magazine' | 'publisher' | 'parody' | 'series' | 'character' | 'title';
// («team»: Group, which is a circle beside parodies and characters and a translators' group beside authors. «series»: a
// parody there, and nothing here.)
const WORDS: Record<Kind, string> = {
  author: 'author|authors|writer|writers|creator|creators|staff|mangaka|autor|autores|autora|escritor|guionista|roteirista|criador|creador|auteur|auteurs|scénariste|autore|autori|autoren|yazar|yazarlar|penulis|pengarang|tác giả|автор|авторы|автори|сценарист|作者|作者名|作家|作家名|著者|著者名|原作者|작가|작가명|글작가|저자|ผู้แต่ง|ผู้เขียน|นักเขียน|المؤلف|المؤلفون|مؤلف|الكاتب|كاتب',
  artist: 'artist|artists|illustrator|illustrators|penciller|inker|colorist|colourist|cover artist|artista|artistas|ilustrador|dibujante|desenhista|artiste|artistes|dessinateur|illustrateur|disegnatore|zeichner|künstler|rysownik|çizer|çizerler|sanatçı|seniman|ilustrator|họa sĩ|hoạ sĩ|художник|художники|иллюстратор|作画|作画者|画家|画师|畫師|绘师|繪師|絵師|イラストレーター|アーティスト|그림|그림작가|화가|아티스트|ผู้วาด|นักวาด|ศิลปิน|الرسام|رسام|الفنان',
  model: 'model|models|cosplayer|cosplayers|モデル|模特',
  circle: 'circle|circles|サークル|サークル名|社团|社團|서클|círculo|círculos|cercle|кружок',
  team: 'group|groups|group name|grupo|grupos|groupe|groupes|gruppe|gruppen|gruppo|gruppi|grup|grupy|группа|группы|група|групи|グループ|그룹|nhóm|กลุ่ม',
  group: 'scanlator|scanlators|scanlation|scanlation group|scanlation groups|scanlator group|scan group|scantrad|translator|translators|translation group|translation team|team|teams|équipe|traductor|traductores|tradutor|tradutores|traducteur|çevirmen|çeviri grubu|nhóm dịch|dịch giả|команда|команда перекладу|команда перевода|переводчик|переводчики|перекладач|перекладачі|汉化组|漢化組|翻訳グループ|번역|번역팀|번역그룹|กลุ่มแปล|ทีมแปล|ผู้แปล|المترجم|المترجمون|فريق الترجمة|فريق العمل',
  magazine: 'magazine|magazines|serialization|serialisation|label|labels|imprint|revista|revistas|rivista|magazin|majalah|dergi|tạp chí|журнал|журналы|журнали|雑誌|雑誌名|掲載誌|掲載雑誌|連載誌|レーベル|杂志|雜誌|连载杂志|잡지|연재처|연재지|นิตยสาร|المجلة|مجلة',
  publisher: 'publisher|publishers|studio|studios|company|brand|editorial|editoriales|editora|editoras|compañía|empresa|éditeur|éditeurs|editore|verlag|wydawca|penerbit|yayıncı|yayınevi|nhà xuất bản|издатель|издатели|издательство|издательства|видавець|видавництво|видавництва|出版社|出版社名|出版商|品牌|출판사|สำนักพิมพ์|الناشر|دار النشر',
  parody: 'parody|parodies|franchise|franchises|parodia|parodias|parodie|parodi|пародия|пародии|пародія|パロディ|パロディー|패러디|ล้อเลียน|محاكاة',
  series: 'series|serie|séries|seri|serien|серия|серії|シリーズ|시리즈|السلسلة|سلسلة',
  character: 'character|characters|personaje|personajes|personagem|personagens|personnage|personnages|personaggio|personaggi|charakter|charaktere|figuren|karakter|karakterler|tokoh|nhân vật|персонаж|персонажи|персонажі|キャラ|キャラクター|登場人物|登场人物|角色|人物|캐릭터|등장인물|ตัวละคร|الشخصية|الشخصيات|شخصية|شخصيات',
  // (What stands beside them in a «search by».)
  title: 'title|titles|title only|name|manga|comic|everything|all|any|default|tag|tags|genre|genres|description|synopsis|keyword|content|alternative title|alternative titles|título|títulos|nombre|nome|todo|todos|tudo|descripción|descrição|sinopsis|sinopse|etiqueta|titre|nom|tous|titolo|titel|judul|semua|başlık|hepsi|tên|tên truyện|tên khác|tiêu đề|tất cả|mô tả|thể loại|название|назва|все|описание|теги|тег|标题|標題|默认|預設|综合|综合搜索|全部|标签|標籤|站内搜索|作品|名称|作品名|タイトル|すべて|全て|タグ|キーワード|제목|전체|태그|내용|제목+내용|ชื่อ|ชื่อเรื่อง|ทั้งหมด|العنوان|الاسم|الكل|الوصف|الوسوم',
};
const KINDS = new Map<string, Set<Kind>>(); for (const k of Object.keys(WORDS) as Kind[]) for (const w of WORDS[k].split('|')) { const f = fold(w); (KINDS.get(f) ?? KINDS.set(f, new Set()).get(f)!).add(k); }
/** What a label is a word for. The whole label must be one («Artist CG», «Author order», «ID Tác giả» are something
 *  else), save for what only surrounds it: «Lọc theo tác giả», «Artist (e.g. …)», «Comic Characters», «Character tags». */
function kindsOf(label: string): Set<Kind> {
  const bare = fold(label).replace(/\((?!s\)|es\)).*$|\[.*$/g, '').replace(/\((?:s|es)\)/g, '').replace(/[,:].*$/, '').replace(/^(?:filter|search|find|loc|tim(?: kiem)?|buscar|filtrar|pesquisar|rechercher|cari|искать|поиск) (?:by|for|theo|por|par|berdasarkan|по) |^(?:select|choose|by) /, '').replace(/^(?:comics?|manga|picture|gallery|doujin) (?=\S)/, '').replace(/ (?:filter|names?|tags|list)$/, '').trim();
  const whole = KINDS.get(bare) ?? KINDS.get(bare.replace(/^(?:nombre|nome|nom|ten|nama|isim|اسم) (?:de |del |do |du |della |de l['’])?/, '')) ?? KINDS.get(bare.replace(/^(?:ابحث|(?:ال)?بحث) (?:عن|حسب) /, '')); if (whole) return whole; const out = new Set<Kind>(), parts = bare.split(/\s*[/|&・·、+]\s*|\s+(?:or|and|y|o|ou|und|oder|e|et|dan|và|или|и)\s+/); if (parts.length > 1 && parts.length < 4) for (const p of parts) for (const k of KINDS.get(p) ?? []) if (k !== 'title') out.add(k);
  return out;
}
const isNameWord = /^(?:the )?(?:name|names|value|text|term|keyword|query|nama|nombre|nome|nom|ten|isim|ad|valor|имя|название|名前|名称|名字|关键词|이름|검색어|ชื่อ|الاسم)$/;
const SORT = /sort|order|ordena|\borden\b|\bordem\b|trier|\btri\b|urut|sirala|sap xep|เรียง|排序|並び|順|정렬|순서|ترتيب|رتب|сортир|порядок|сортув/;
const BY = /\b(?:search|find|look)\b.*\b(?:by|in|for|type|mode|field|on|target)\b|\b(?:buscar|busca|busqueda|pesquisar|pesquisa) (?:por|en|em)\b|recherch\S* (?:par|dans)|cerca (?:per|in)|suche? (?:nach|in)|cari (?:berdasarkan|di)|tim (?:kiem )?(?:theo|trong)|(?:искать|поиск|пошук|шукати) (?:по|в|за)|検索(?:対象|方法|項目|範囲)|검색 ?(?:대상|기준|옵션|유형)|搜[索尋寻](?:范围|範圍|类型|類型|方式|对象|字段)|ค้นหา(?:ตาม|จาก|โดย)|(?:ال)?بحث (?:في|حسب|عن|ب)/;
const NONE = /^(?:all|any|none|yes|no|true|false|only|both|show|hide|todos?|todas?|tous|toutes|semua|tidak ada|tumu|hepsi|tat ca|ทั้งหมด|全部|不限|すべて|全て|指定なし|전체|모두|الكل|все|усі|any .+|all .+|select .+|-*)$/;
const HOLDS = /contain|includ|contien|contem|berisi|icer|chua|包含|含む|部分|포함|يحتوي|содерж/, METHOD = /^(?:(?:is |does )?(?:contains?|contain|includes?|begins?(?: with)?|starts?(?: with)?|ends?(?: with)?|equals?|exact(?:ly)?|exact match|is)|contiene|empieza con|termina con|contem|comeca com|termina com|chua|bat dau bang|ket thuc bang|包含|开头|结尾|含む|前方一致|後方一致|完全一致|部分一致)$/;

/* ---------- where a name can go ---------- */
interface Spot { how: Way['how']; kinds: Set<Kind>; path: readonly number[]; /** Its options as they are written, and what choosing one sets. */ names?: readonly string[]; pick?(at: number): Put[]; /** Leaving one out. */ drop?(at: number): Put[]; tell?(name: string): { text: string; puts: Put[] }; label?: string; commas?: boolean; dash?: boolean; /** Capitals count. */ caps?: boolean }
interface Seen { spots: Spot[]; doujin: boolean }
const COMMAS = /comma|\bcomas?\b|virgul|dau phay|逗号|逗號|カンマ|コンマ|쉼표|запят|\bkoma\b|فاصل|\(,\)/, DASH = /dash|minus|\(-\)|(?:^|[\s,;])-(?:tag|[a-z]+:)|(?:with )?- (?:in front|before|to exclude|to leave out)|leading -|\bguion\b|hifen/;
/** Notes that speak of one field only: «Author / Artist — comma separated», «Themes and tags: …», «[ Only for 'Tags' ]». */
function speaksOf(note: string, kinds: Set<Kind>): boolean {
  const only = /only for ['"«]?([^'"»\]]+)/.exec(note)?.[1] ?? /^([^:—]{3,40}?)\s*(?::(?=\s)|—)/.exec(note)?.[1]; if (!only || /^(?:note|hint|nota|tip|catatan|luu y|注|提示|ملاحظه)$/.test(only)) return true; return [...kindsOf(only)].some((k) => kinds.has(k));
}
const cache = new WeakMap<readonly EngineField[], Seen>();
function look(fields: readonly EngineField[]): Seen {
  const was = cache.get(fields); if (was) return was; const spots: Spot[] = [], notes: string[] = [], tells = new Map<string, boolean>(); const tagLines: { path: readonly number[]; dash: boolean }[] = []; let dashPrefix = false;
  const walk = (list: readonly EngineField[], base: readonly number[], of: Set<Kind>): void => list.forEach((f, i) => {
    const path = [...base, i], prev = list[i - 1], next = list[i + 1];
    if (f.kind === 'header') {
      const n = fold(f.name); notes.push(n);
      // («group:foo», «parody:"foo bar"», «-male:yaoi»: a word with its colon and no space behind it.)
      for (const m of n.matchAll(/(?:^|[\s,(«"'`•])(-?)([a-z]{3,10}):(["“]?)(?=[^\s/:{])/g)) { if (m[1]) dashPrefix = true; tells.set(m[2], !!m[3] || !!tells.get(m[2])); }
      if (tells.size && COMMAS.test(n) && next?.kind === 'text') tagLines.push({ path: [...base, i + 1], dash: DASH.test(n) });
    } else if (f.kind === 'group') {
      const kinds = kindsOf(f.name), boxes = f.fields.every((x) => x.kind === 'check' || x.kind === 'tri') ? f.fields : null, kinded = boxes && boxes.length < 13 ? boxes.map((x) => kindsOf(x.name)) : [];
      if (boxes?.length && kinds.size && !kinds.has('title')) spots.push({ how: 'list', kinds, path, names: boxes.map((x) => x.name), pick: (at) => (boxes[at].kind === 'tri' ? [[[...path, at], 1]] : boxes.flatMap((x, n): Put[] => (n === at ? [[[...path, n], true]] : x.kind === 'check' && x.state ? [[[...path, n], false]] : []))), ...(boxes.every((x) => x.kind === 'tri') ? { drop: (at: number): Put[] => [[[...path, at], 2]] } : {}) });
      // (Boxes that say where to search: the others are cleared.)
      else if (boxes?.every((x) => x.kind === 'check') && BY.test(fold(f.name))) kinded.forEach((k, at) => { if (k.size && !k.has('title')) spots.push({ how: 'by', kinds: k, path: [...path, at], tell: (name) => ({ text: name, puts: boxes.map((_, n): Put => [[...path, n], n === at]) }) }); });
      else walk(f.fields, path, kinds);
    } else if (f.kind === 'text') {
      const own = kindsOf(f.name), kinds = own.size && !own.has('title') ? own : isNameWord.test(fold(f.name)) || !f.name ? of : new Set<Kind>(); if (!kinds.size || kinds.has('title')) return;
      // («Contains», «begins with»: a list of its own beside the field.)
      const puts: Put[] = []; list.forEach((x, n) => { if (x.kind !== 'select' || x.values.length > 8 || (Math.abs(n - i) > 1 && !of.size) || x.values.filter((v) => METHOD.test(fold(v))).length < 2) return; const l = fold(x.name).split(/[^\p{L}\p{M}]+/u); if (!of.size && !l.some((w) => [...KINDS.get(w) ?? []].some((k) => kinds.has(k)))) return; const at = x.values.findIndex((v) => HOLDS.test(fold(v))); if (at >= 0) puts.push([[...base, n], at]); });
      spots.push({ how: 'text', kinds, path, label: fold(f.name), caps: /case.?sensitive|mayusculas|maiusculas/.test(fold(f.name)), tell: (name) => ({ text: '', puts: [...puts, [path, name]] }) });
    } else if (f.kind === 'select') {
      const label = fold(f.name), kinds = kindsOf(f.name); if (SORT.test(label) || (f.values.length < 9 && f.values.filter((v) => METHOD.test(fold(v))).length > 1)) return;
      if (kinds.size && !kinds.has('title')) { if (f.values.some((v) => !NONE.test(fold(v)) && !kindsOf(v.replace(/^(?:no|has|with|without) /i, '')).size)) spots.push({ how: 'list', kinds, path, names: f.values, pick: (at) => [[path, at]] }); return; }
      if (f.values.length > 12) return; const ks = f.values.map(kindsOf), named = ks.filter((k) => k.size && !k.has('title')).length; if (!named) return;
      // (What it is, and beside it the name: «Tipe: Penulis», «Nama: …».)
      const line = next?.kind === 'text' && isNameWord.test(fold(next.name)) ? [...base, i + 1] : prev?.kind === 'text' && isNameWord.test(fold(prev.name)) && named > 1 ? [...base, i - 1] : null;
      if (line || BY.test(label) || ks.every((k, n) => k.size || NONE.test(fold(f.values[n])))) ks.forEach((k, at) => { if (k.size && !k.has('title')) spots.push({ how: 'by', kinds: k, path: [...path, at], tell: (name) => (line ? { text: '', puts: [[path, at], [line, name]] } : { text: name, puts: [[path, at]] }) }); });
    }
  });
  walk(fields, [], new Set());
  const doujin = spots.some((s) => s.kinds.has('parody') || s.kinds.has('character') || s.kinds.has('circle') || s.kinds.has('model')) || [...tells.keys()].some((w) => /^(?:parody|character|female|male)$/.test(w));
  // One word explained is enough for its family: a site that knows «group:» and «parody:» knows «artist:» as well.
  const FAMILY = { artist: ['artist'], group: ['team', 'circle'], parody: ['parody'], character: ['character'] } as const, family = ['artist', 'group', 'parody', 'character', 'female', 'male'].some((w) => tells.has(w)), low = ['female', 'male', 'language'].some((w) => tells.has(w));
  const line = tagLines[0];
  const say = (word: string, kinds: Set<Kind>): void => {
    const quoted = [...tells.values()].some(Boolean), one = (name: string): string => `${word}:${line ? name : quoted || /\s/.test(name) ? `"${name.replace(/"/g, '')}"` : name}`, spell = (name: string): string => one(low ? name.toLowerCase() : name);
    spots.push({ how: 'prefix', kinds, path: line ? line.path : [-1], commas: !!line, dash: line ? line.dash : dashPrefix, tell: (name) => { const said = name.startsWith('-') ? `-${spell(name.slice(1))}` : spell(name); return line ? { text: '', puts: [[line.path, said]] } : { text: said, puts: [] }; } });
  };
  if (family) for (const [w, k] of Object.entries(FAMILY)) say(w, new Set(k)); for (const w of tells.keys()) if (!family || !(w in FAMILY)) { const k = KINDS.get(w); if (k && !k.has('title') && !k.has('series')) say(w, k); }
  for (const s of spots) {
    const k = new Set(s.kinds); if (k.has('team')) { k.delete('team'); k.add(doujin ? 'circle' : 'group'); } if (k.has('series')) { k.delete('series'); if (doujin || (s.how === 'list' && s.names!.length > 8)) k.add('parody'); } s.kinds = k;
    // (Sites with parodies and characters take several names in a field, most without saying so.)
    if (s.how === 'text') { const mine = notes.filter((n) => speaksOf(n, k)), told = COMMAS.test(s.label ?? '') || mine.some((n) => COMMAS.test(n)); s.dash = told && mine.some((n) => DASH.test(n)); s.commas = told || doujin; }
  }
  const seen = { spots: spots.filter((s) => s.kinds.size), doujin }; cache.set(fields, seen); return seen;
}

/* ---------- the ways ---------- */
const TRIES = 3, AT_ONCE = 3;
/** A name as compared. («△○□×» has no letters: it is compared as it stands.) */
const lettersOf = (f: string): string => f.replace(/[^\p{L}\p{N}\p{M}]+/gu, '') || f.replace(/\s+/g, ''), letters = (s: string): string => lettersOf(fold(s));
/** What to look for of each sort: every line is one that the answer needs, its choices the best first. */
function lines(w: Whom): Kind[][] {
  if (w.sort === 'person') return w.role === 'artist' ? [['artist', 'author']] : w.role === 'author' ? [['author', 'artist']] : [['author', 'model'], ['artist', 'model']];
  // (A circle has a field of its own on few sites; elsewhere it stands where the author does.)
  return w.sort === 'circle' ? [['circle', 'author', 'artist']] : [[w.sort]];
}
const roleOf = (k: Set<Kind>): NameAsk['as'] => (k.has('author') ? (k.has('artist') ? 'both' : 'author') : k.has('artist') ? 'artist' : 'none');
const RANK: Record<Way['how'], number> = { list: 0, text: 1, by: 2, prefix: 3, plain: 4 };
/** A name as a field takes it. In a list told apart by commas «Oda, Eiichiro» would be two, and «-…» would leave out. */
function asTyped(name: string, s: Spot): string {
  let n = name.replace(/\s+/g, ' ').trim().replace(/^-+\s*/, ''); if (s.commas) { const m = /^([^,]+),\s*([^,]+)$/.exec(n); n = m ? `${m[2]} ${m[1]}` : n.replace(/\s*,\s*/g, ' '); }
  return s.caps && /[a-z]/i.test(n) && (n === n.toLowerCase() || n === n.toUpperCase()) ? n.toLowerCase().replace(/(?<![\p{L}'’])\p{L}/gu, (c) => c.toUpperCase()) : n;
}
// (Of a name that is folded already.)
const turnedOf = (f: string): string => f.split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean).sort().join(' ');
/** «Kouhei», «Kohei», «Ohba», «Ooba»: long vowels aside. */
const looseOf = (f: string): string => turnedOf(f.replace(/oh(?![aeiou])|ou|oo/g, 'o').replace(/uu/g, 'u'));
interface Index { exact: Map<string, number>; counted: Map<string, number>; turned: Map<string, number>; /** -1: two of them sound alike, and which one it is cannot be told. */ loose: Map<string, number> }
const indexes = new WeakMap<readonly string[], Index>();
/** (Some lists hold thousands of names, and each is looked through for every person that is asked for.) */
function indexOf(names: readonly string[]): Index {
  const was = indexes.get(names); if (was) return was; const x: Index = { exact: new Map(), counted: new Map(), turned: new Map(), loose: new Map() }, add = (m: Map<string, number>, k: string, at: number): void => { if (k && !m.has(k)) m.set(k, at); };
  names.forEach((n, at) => { const f = fold(n), said = f.replace(/\s*[([]\s*[\d.,]+k?\s*[)\]]$/, ''), l = looseOf(said); add(x.exact, lettersOf(f), at); if (said !== f) add(x.counted, lettersOf(said), at); add(x.turned, turnedOf(said), at); if (l) x.loose.set(l, x.loose.has(l) ? -1 : at); });
  indexes.set(names, x); return x;
}
/** Which entry of a list is one of these names: what is counted behind it aside, a person's words in any order, and at the
 *  last their long vowels. */
function entry(names: readonly string[], w: Whom): number {
  const x = indexOf(names), find = (m: Map<string, number>, key: (folded: string) => string): number => { for (const s of w.spellings) { const at = m.get(key(fold(s))); if (at !== undefined && at >= 0) return at; } return -1; };
  const same = find(x.exact, lettersOf), at = same >= 0 ? same : find(x.counted, lettersOf); if (at >= 0 || (w.sort !== 'person' && w.sort !== 'circle')) return at;
  const turned = find(x.turned, turnedOf); return turned >= 0 ? turned : find(x.loose, looseOf);
}
const unlike = (list: readonly string[]): string[] => { const seen = new Set<string>(); return list.filter((s) => { const k = s.trim().toLowerCase().replace(/\s+/g, ' '); return k && !seen.has(k) && !!seen.add(k); }); };
/** «ONE», «Oh»: words found in every other title. */
const tellsSome = (s: string): boolean => { const n = letters(s); return /^[a-z0-9]*$/.test(n) ? n.length > 4 || (n.length > 3 && /\s/.test(s.trim())) : n.length > 1; };
/** How a source can be asked, the best first: at most three spellings of a name by its own filters, then as many by its
 *  plain search (left out with `plain: false`). None: it cannot be asked. */
export function waysFor(fields: readonly EngineField[], want: Whom & { plain?: boolean }): Way[] {
  const { spots } = look(fields), out: Way[] = [], names = unlike(want.spellings); if (!names.length) return out;
  let sure = true; const listed: NameAsk[] = [], typed: Spot[] = [], lists: Spot[] = [];
  for (const line of lines(want)) for (const [n, kind] of line.entries()) {
    const mine = spots.filter((s) => s.kinds.has(kind)), held = mine.filter((s) => s.how === 'list').flatMap((s) => { const at = entry(s.names!, want); return at < 0 ? [] : [[s, s.pick!(at)] as const]; }), best = Math.min(...mine.filter((s) => s.how !== 'list').map((s) => RANK[s.how]));
    const lines2 = held.length ? [] : mine.filter((s) => RANK[s.how] === best); if (!held.length && !lines2.length) continue;
    for (const [s, puts] of held) if (!lists.includes(s)) { lists.push(s); listed.push({ text: '', puts, as: roleOf(s.kinds) }); } for (const s of lines2) if (!typed.includes(s)) typed.push(s);
    if (n && want.sort === 'person' && kind !== 'model') sure = false; break;
  }
  const at = [...lists, ...typed].map((s) => s.path.join('.')).join('+'), how = (typed[0] ?? lists[0])?.how;
  if (!typed.length && listed.length) out.push({ how: 'list', spelling: names[0], asks: listed.slice(0, AT_ONCE), own: true, sure, at });
  if (typed.length) { const done = new Set<string>(); for (const name of names) { if (out.length === TRIES) break; const asks = [...listed, ...typed.map((s): NameAsk => ({ ...s.tell!(asTyped(name, s)), as: roleOf(s.kinds) }))].slice(0, AT_ONCE), k = JSON.stringify(asks); if (done.has(k)) continue; done.add(k); out.push({ how, spelling: name, asks, own: true, sure, at }); } }
  if (want.plain !== false && ['person', 'circle', 'parody'].includes(want.sort)) for (const name of names.filter(tellsSome).slice(0, TRIES)) out.push({ how: 'plain', spelling: name, asks: [{ text: name.replace(/\s*,\s*/g, ' '), puts: [], as: 'both' }], own: false, sure: false, at: '' });
  return out;
}
/** Whether it has a filter of its own for such names: «312 of 640 sources can search by artist». */
export const canAsk = (fields: readonly EngineField[], sort: NameSort, role?: Role): boolean => { const kinds = lines({ sort, spellings: [], ...(role ? { role } : {}) }).flat(); return look(fields).spots.some((s) => kinds.some((k) => s.kinds.has(k))); };
/** How a source itself leaves a name out; null: it cannot, and it is done on what it answers. */
export function leaveOut(fields: readonly EngineField[], who: Whom): { text: string; puts: Put[] } | null {
  const { spots } = look(fields), kinds = lines(who).flat(), name = who.spellings[0]; if (!name) return null; const mine = spots.filter((s) => kinds.some((k) => s.kinds.has(k)) && (who.sort !== 'circle' || s.kinds.has('circle')));
  const boxes = mine.filter((s) => s.drop).flatMap((s) => { const at = entry(s.names!, who); return at < 0 ? [] : s.drop!(at); }); if (boxes.length) return { text: '', puts: boxes };
  const line = mine.filter((s) => s.dash && s.tell), best = line.filter((s) => s.how === line[0]?.how).map((s) => s.tell!(`-${asTyped(name, s)}`)); return best.length ? { text: best.map((x) => x.text).filter(Boolean).join(' '), puts: best.flatMap((x) => x.puts) } : null;
}
/** Two things typed into one field (one name, and one left out) stand there side by side. */
export function join(a: readonly Put[], b: readonly Put[]): Put[] { const out = [...a]; for (const [path, state] of b) { const at = out.findIndex(([p]) => p.join('.') === path.join('.')); if (at < 0) out.push([path, state]); else if (typeof out[at][1] === 'string' && typeof state === 'string') out[at] = [path, `${out[at][1] as string}, ${state}`]; } return out; }
/** The whole filter list with these set in it, as the engine wants it back. */
export function fill(fields: readonly EngineField[], puts: readonly Put[]): EngineField[] {
  const set = (list: readonly EngineField[], [i, ...rest]: readonly number[], state: unknown): EngineField[] => list.map((f, n) => (n !== i ? f : rest.length ? { ...f, fields: set((f as { fields: EngineField[] }).fields, rest, state) } : { ...f, state }) as EngineField);
  return puts.reduce<EngineField[]>((l, [path, state]) => set(l, path, state), [...fields]);
}

/* ---------- the spellings a site is likely to use ---------- */
/** Spellings in the order to try them on a site of this language: its own script first on a Japanese, Korean or Chinese
 *  one, Latin letters elsewhere; and a person's two words turned round, for half of the sites write the family first. */
export function likely(spellings: readonly string[], lang: string, sort: NameSort = 'person'): string[] {
  const l = lang.toLowerCase().split('-')[0], own = l === 'ja' ? /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u : l === 'ko' ? /\p{Script=Hangul}/u : l === 'zh' ? /\p{Script=Han}/u : null, latin = (s: string): boolean => !/[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(s) && /\p{L}/u.test(s), all = unlike(spellings);
  const first = own ? all.filter((s) => own.test(s)) : [], west = all.filter(latin), turned = sort === 'person' ? west.slice(0, 1).flatMap((s) => { const w = s.trim().split(/\s+/); return w.length === 2 && w.every((x) => /^[\p{L}'’.-]+$/u.test(x)) ? [`${w[1]} ${w[0]}`] : []; }) : [];
  return unlike([...first.slice(0, 1), ...west.slice(0, 1), ...turned, ...first.slice(1), ...west.slice(1), ...all]);
}

/* ---------- asking ---------- */
export interface NameTools {
  /** Whether one of these written names is them (nameBook.ts); undefined: it cannot be told. By default: by spelling. */
  is?(names: readonly string[]): boolean | undefined;
  /** Whether a title is a work that is known to be theirs. */
  known?(title: string): boolean;
  /** How this source writes them, as learned from it: before the likely spellings. */
  spellingsAt?(sourceId: string): readonly string[];
  /** Whose works are not wanted. */
  without?: readonly Whom[];
  /** How many works of a plain search may be opened to see whose they are. */
  open?: number;
}
export interface NamePage { items: EngineManga[]; more: boolean; /** `none`: it was asked and has nothing; `cannot`: it was not asked. */ how: Way['how'] | 'none' | 'cannot'; spelling?: string; sure?: boolean }
/** What a source says when it looks a name up first and does not know it: nothing was found, nothing is broken. */
const UNKNOWN_NAME = /not found|no such|unknown (?:author|artist|group|circle|character|parody|series|publisher|tag|scanlator)|\bno (?:author|artist|group|circle|character|parody|tag|result|match|creator|publisher)s?\b|(?:gagal|tidak) (?:menemukan|ditemukan)|no se encontr|no encontrad|nao encontrad|nenhum|ningun|introuvable|aucun|nicht gefunden|non trovat|bulunamadi|khong tim thay|не на[ий]ден|не зна[ий]ден|見つかりません|未找到|找不到|[没沒]有找到|不存在|찾을 수 없|ไม่พบ|لم يتم العثور|غير موجود/;
const nothing = (e: unknown): boolean => e instanceof EngineError && (e.kind === 'gone' || ((e.kind === 'source-error' || e.kind === 'crashed') && UNKNOWN_NAME.test(fold(e.message))));
// What was seen of a field: `yes`, it gave whom it was asked for; `deaf`, it gave two people the same works, and neither
// theirs (it wants an id and says so nowhere, or is not heeded at all): it is left alone until the app is closed. One that
// gave somebody else is not deaf: sources that look a name up first take the nearest one they know.
interface Heard { yes: boolean; deaf: boolean; gave: { names: ReadonlySet<string>; urls: readonly string[] }[] }
const seenOf = new Map<string, Heard>();
/** The works a source gives when it is asked for nothing (by its number and version): what it also gives when it does not
 *  listen. Asked for only where nothing else tells. */
export const shelfOf = new Map<string, readonly string[]>();
export const forgetHeard = (): void => { seenOf.clear(); shelfOf.clear(); };
/** Two first pages that are the same catalogue. (Its order may have moved a little in between.) */
const alike = (a: readonly string[], b: readonly string[], least = 1): boolean => { const n = Math.min(a.length, b.length), has = new Set(a); return n >= least && b.filter((u) => has.has(u)).length >= n * 0.7; };
/** Whether what a source gave is what it gives when it is asked for nothing: it did not understand the question. */
export async function itsShelf(engine: Pick<MangaEngine, 'search'>, src: Pick<EngineSource, 'id' | 'version'>, urls: readonly string[], signal?: AbortSignal): Promise<boolean> {
  if (urls.length < 8) return false; const k = `${src.id}@${src.version}`; let l = shelfOf.get(k); if (!l) { try { l = (await engine.search(src.id, '', 1, undefined, signal)).items.slice(0, 30).map((m) => m.url); } catch (e) { if (signal?.aborted) throw e; l = []; } shelfOf.set(k, l); }
  return alike(l, urls.slice(0, 30), 8);
}
type Engine = Pick<MangaEngine, 'search' | 'filters' | 'details'>;
/** A work, and what the field that gave it credits the name with. */
interface Got { m: EngineManga; as: NameAsk['as'] }
const spelledIs = (who: Whom) => (names: readonly string[]): boolean | undefined => { const s = sameAuthors([...who.spellings], [...names]); return s === 'same' ? true : s === 'other' ? false : undefined; };
/** The people a doujinshi's title names in front: «(C99) [Circle (Artist)] …», and the parody behind it. */
function inTitle(title: string, sort: NameSort): string[] {
  if (sort === 'parody') return [...title.matchAll(/[(（]([^()（）]+)[)）]/g)].filter((m) => m.index > 0).map((m) => m[1]); const m = /^\s*(?:[(（][^()（）]*[)）]\s*)?\[([^\][]+)\]\s*\S/.exec(title)?.[1]; if (!m) return []; const x = splitNames(m); return [...x.names, ...x.alt.flatMap((a) => splitNames(a).names)];
}
/** Asks one source for a name's works, page after page. Three spellings at most; what its own filter gives is taken once it
 *  is seen that the filter listened; what its plain search gives, only where the work is theirs. Faults of the site go to the
 *  caller as they are. */
export function askName(engine: Engine, src: Pick<EngineSource, 'id' | 'version' | 'lang' | 'filters' | 'warning'>, who: Whom, o: NameTools = {}): { next(signal?: AbortSignal): Promise<NamePage> } {
  const is = o.is ?? spelledIs(who), person = who.sort === 'person' || who.sort === 'circle', out = (o.without ?? []).map((w) => ({ w, is: spelledIs(w) })), listens = (w: Way): string => `${src.id}@${src.version}:${w.at}`;
  let fields: readonly EngineField[] = [], way: Way | null = null, page = 0, open: number[] = [], over: NamePage | null = null, met: Set<string>[] = []; const shown = new Set<string>(), read = new Map<string, EngineManga>(), us = new Set(who.spellings.map(letters));
  const names = (m: EngineManga, role: Role): string[] => { const a = [m.author], b = [m.artist]; return (role === 'any' ? [...a, ...b] : role === 'author' ? (m.author ? a : b) : m.artist ? b : a).flatMap((s) => { const x = splitNames(s); return [...x.names, ...x.alt]; }); };
  const tags = (m: EngineManga, w: Whom): boolean | undefined => { const want = new Set(w.spellings.map(letters)); return (m.genres ?? []).some((g) => want.has(letters(g.replace(/^[^:]{2,20}:\s*/, '')))) || undefined; };
  /** Whether a work is theirs, by what is said of it here. */
  const theirs = (m: EngineManga, role: Role): boolean | undefined => { if (!person) return tags(m, who) ?? (who.sort === 'parody' && inTitle(m.title, 'parody').some((x) => who.spellings.some((s) => letters(s) === letters(x))) ? true : undefined); const n = names(m, role); const said = n.length ? is(n) : undefined; return said || is(inTitle(m.title, who.sort)) || said; };
  const wanted = (m: EngineManga): boolean => !shown.has(m.url) && !out.some(({ w, is: them }) => (w.sort === 'person' || w.sort === 'circle' ? them(names(m, w.role ?? 'any')) === true : tags(m, w) === true));
  /** The same of a work that a field gave. That it names somebody else says nothing when it does not name whom the field is
   *  about: a circle's works carry their artist's name, and many lists tell the writer only. */
  const saidOf = ({ m, as }: Got): boolean | undefined => { const x = theirs(m, 'any'); return x !== false || (as !== 'none' && (as === 'artist' ? m.artist : m.author)) ? x : undefined; };
  // Whether its lists name them, spelled in a way that is known. Then who else is named there is surely somebody else: a
  // field for «ONE» gives Stone as well.
  let told = false;
  const strange = (g: Got): boolean => told && g.as !== 'none' && !!(g.as === 'author' ? g.m.author : g.as === 'artist' ? g.m.artist : g.m.author && g.m.artist) && saidOf(g) === false;
  // (Each work is opened once, whichever spelling brings it.)
  const details = async (m: EngineManga, signal?: AbortSignal): Promise<EngineManga | null> => { const was = read.get(m.url); if (was) return was; try { const d = { ...m, ...await engine.details(src.id, m.url, signal) }; read.set(m.url, d); return d; } catch (e) { if (signal?.aborted) throw e; return null; } };
  /** One page of a way: all its requests, each as long as it has more. */
  const get = async (w: Way, n: number, still: number[], signal?: AbortSignal): Promise<{ items: Got[]; open: number[] }> => {
    const lists = await Promise.all(still.map(async (i): Promise<{ items: EngineManga[]; more: boolean; bad?: unknown }> => {
      const a = w.asks[i]; let { text, puts } = a; if (w.own) for (const x of out) { const no = leaveOut(fields, x.w); if (no && (!no.text || text)) { puts = join(puts, no.puts); text = [text, no.text].filter(Boolean).join(' '); } }
      try { return await engine.search(src.id, text, n, puts.length ? fill(fields, puts) : undefined, signal); } catch (e) { if (signal?.aborted) throw e; if (nothing(e)) return { items: [], more: false }; if (e instanceof EngineError && e.kind === 'source-error') return { items: [], more: false, bad: e }; throw e; }
    }));
    // (An artist's field that breaks does not take away what the author's gave.)
    const bad = lists.find((l) => l.bad); if (bad && !lists.some((l) => l.items.length)) throw bad.bad;
    // (Some sites give their last page again for every page after it, and say each time that there is more.)
    if (n === 1) met = w.asks.map(() => new Set()); const on = still.filter((i, k) => lists[k].more && lists[k].items.some((m) => !met[i].has(m.url))); still.forEach((i, k) => { for (const m of lists[k].items) met[i].add(m.url); });
    const seen = new Set<string>(); return { items: lists.flatMap((l, k) => l.items.map((m): Got => ({ m, as: w.asks[still[k]].as }))).filter(({ m }) => !seen.has(m.url) && !!seen.add(m.url)), open: on };
  };
  // First pages that were not theirs, under another spelling.
  const refused: string[][] = [];
  /** Whether its filter listened: the list says so, or else one of two works that are opened. A field that wants something
   *  else gives its whole catalogue, and a source that looks a name up may take the nearest one: so it is looked at each
   *  time, though one work is enough where it has listened before. */
  const heard = async (w: Way, items: Got[], signal?: AbortSignal): Promise<boolean> => {
    const said = items.map(saidOf), urls = items.slice(0, 30).map((x) => x.m.url), key = listens(w), was: Heard = seenOf.get(key) ?? { yes: false, deaf: false, gave: [] }; seenOf.set(key, was);
    if (said.includes(true)) return told = was.yes = true; if (refused.some((u) => alike(u, urls))) return false;
    let other = said.includes(false); const near = person ? items.filter((x) => x.as !== 'none').slice(0, 2) : [], ask = async (some: Got[]): Promise<boolean> => { const xs = await Promise.all(some.map(async (g) => { const m = await details(g.m, signal); return m ? saidOf({ m, as: g.as }) : undefined; })); other ||= xs.includes(false); return xs.includes(true); };
    if (was.yes ? await ask(near.slice(0, 1)) || (other && await ask(near.slice(1))) : await ask(near)) return was.yes = true;
    const again = was.gave.some((g) => ![...us].some((n) => g.names.has(n)) && alike(g.urls, urls, 5)); was.gave = [...was.gave.slice(-3), { names: us, urls }]; if (again && !was.yes) was.deaf = true;
    // (Nobody is named anywhere, not on the works' own pages either.)
    if (!other && !again && !was.yes && await itsShelf(engine, src, urls, signal)) { was.deaf = true; refused.push(urls); return false; }
    if (other || again) { refused.push(urls); return false; } return true;
  };
  /** What of a plain search is theirs. Where the list does not say, some are opened, three at a time. */
  const sift = async (items: EngineManga[], signal?: AbortSignal): Promise<EngineManga[]> => {
    const said = items.map((m) => theirs(m, who.role ?? 'any') || o.known?.(m.title) || (who.role === 'artist' && !m.artist ? undefined : names(m, 'any').length || (!person && src.warning === 'safe') ? false : undefined)); const ask = items.flatMap((_, i) => (said[i] === undefined ? [i] : [])).slice(0, o.open ?? 6);
    for (let i = 0; i < ask.length; i += AT_ONCE) { await Promise.all(ask.slice(i, i + AT_ONCE).map(async (n) => { const m = await details(items[n], signal); said[n] = m ? theirs(m, who.role ?? 'any') === true : false; })); if (!said.includes(true)) break; }
    return items.filter((_, i) => said[i] === true);
  };
  const start = async (signal?: AbortSignal): Promise<EngineManga[]> => {
    fields = src.filters ? await engine.filters(src.id) : []; const spellings = unlike([...o.spellingsAt?.(src.id) ?? [], ...likely(who.spellings, src.lang, who.sort)]);
    const ways = waysFor(fields, { ...who, spellings, plain: who.sort !== 'parody' || src.warning !== 'safe' }), deaf = (w: Way): boolean => !!seenOf.get(listens(w))?.deaf; if (!ways.length) { over = { items: [], more: false, how: canAsk(fields, who.sort, who.role) ? 'none' : 'cannot' }; return []; }
    let own = false; for (const w of ways) {
      if (w.own ? deaf(w) : own) continue; const got = await get(w, 1, w.asks.map((_, i) => i), signal); if (!got.items.length) { own ||= w.own; continue; }
      if (w.own) { if (!await heard(w, got.items, signal)) continue; own = true; way = w; open = got.open; return got.items.filter((g) => !strange(g)).map((g) => g.m); }
      const mine = await sift(got.items.map((g) => g.m), signal); if (mine.length) { way = w; open = got.open; return mine; }
    }
    over = { items: [], more: false, how: 'none' }; return [];
  };
  return { async next(signal) {
    if (over) return over; let items: EngineManga[]; if (!way) items = await start(signal); else { const got = await get(way, page + 1, open, signal); open = got.open; items = way.own ? got.items.filter((g) => !strange(g)).map((g) => g.m) : await sift(got.items.map((g) => g.m), signal); } if (!way) return over!;
    page++; const fresh = items.filter(wanted); for (const m of fresh) shown.add(m.url); const res: NamePage = { items: fresh, more: open.length > 0, how: way.how, spelling: way.spelling, sure: way.sure }; if (!res.more) over = { ...res, items: [] }; return res;
  } };
}
