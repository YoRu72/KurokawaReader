// What an answer says of names. The author's and artist's fields as sites write them («Fujimoto Tatsuki, X (Circle)»,
// «mitsuki hareta | mituki hareta», «Story by A, Art by B»), tags with a kind in front («artist:…»), the brackets of a
// doujinshi's title, and the lists of names in a source's own filters. Pure: read here, kept by nameBook.ts.
import { fold } from '../util/arNorm';
import type { EngineField, EngineManga } from './engine';
import { isHouse, nobody, scriptOf, soundsAlike, soundsMany, spelled, tellsApart } from './nameAlias';
import { adultGenres, never } from './rated';
import { normTitle, readTitle, splitNames } from './titles';

export type NameSort = 'person' | 'circle' | 'group' | 'magazine' | 'publisher' | 'parody' | 'character';
export const SORTS: readonly NameSort[] = ['person', 'circle', 'group', 'magazine', 'publisher', 'parody', 'character'];
/** One credited name; `also`: other names written beside it as its own; `of`: the circle written in its brackets. */
export interface Credit { name: string; sort: NameSort; role?: 'story' | 'art'; also?: string[]; maybe?: string[]; of?: string }

/* ---------- the kinds of name, in the words sites use ---------- */
const w = (s: string): string[] => s.split('|').map((x) => fold(x));
const KINDS: [NameSort, 'story' | 'art' | undefined, Set<string>][] = [
  ['person', 'art', new Set(w('artist|artists|art by|drawn by|artista|artistas|artiste|artistes|dessinateur|dessinateurs|dessinatrice|illustrator|illustrators|illustrateur|ilustrador|ilustradores|ilustrator|penggambar|zeichner|disegnatore|disegnatori|rysownik|çizer|çizerler|çizen|художник|художники|художниця|họa sĩ|hoạ sĩ|hoa si|画师|畫師|絵師|繪師|绘师|作画|画家|漫画家|绘画|그림|그림 작가|그림작가|작화|작화가|الرسام|رسام|الرسامون|رسم|dibujante|dibujantes|desenhista|desenhistas|ศิลปิน|ผู้วาด|นักวาด'))],
  ['person', 'story', new Set(w('author|authors|author name|writer|writers|written by|story by|creator|creators|mangaka|autor|autores|autora|autor a|auteur|auteurs|scenariste|scénariste|scénaristes|escritor|escritores|guionista|guionistas|roteirista|penulis|pengarang|yazar|yazarlar|автор|авторы|автори|tác giả|tac gia|作者|作家|作家名|作者名|著者|原作者|作家・作者|المؤلف|مؤلف|المؤلفون|الكاتب|كاتب|تأليف|ผู้แต่ง|ผู้เขียน|นักเขียน|autoři|autore|autori|tekijä|작가|작가명|글작가|저자|글 작가'))],
  ['circle', undefined, new Set(w('circle|circles|サークル|サークル名|社团|社團|círculo|círculos|cercle|cercles|서클'))],
  ['group', undefined, new Set(w('group|groups|scanlation group|scanlation groups|scanlation|scanlations|scanlator|scanlators|scanlator group|scanlator groups|translator|translators|translation group|translation groups|translated by|grup|gruplar|grupo|grupos|groupe|groupes|équipe|équipes|team|teams|nhóm|nhóm dịch|nhom dich|nhóm dịch / dịch giả|dịch giả|tradutor|tradutores|traductor|traductores|traducteur|traducteurs|çevirmen|çevirmenler|çeviri grubu|команда|команды|команда перекладу|переводчик|переводчики|перекладач|汉化组|漢化組|汉化|漢化|翻訳グループ|翻译组|번역|번역팀|번역 그룹|المترجم|المترجمون|فريق الترجمة|الفريق|الفرق|فريق العمل|fansub|fansubs|scan|scans|scantrad|กลุ่มแปล|ทีมแปล|ผู้แปล|penerjemah|tim penerjemah'))],
  ['magazine', undefined, new Set(w('magazine|magazines|serialization|serialisation|serialized in|雑誌|雑誌・レーベル|雑誌名|雜誌|杂志|掲載誌|掲載雑誌|連載誌|revista|revistas|magazin|잡지|연재처|연재지|المجلة|مجلة|المجلات|журнал|журналы|นิตยสาร|dergi|dergiler|majalah|tạp chí|rivista|riviste'))],
  ['publisher', undefined, new Set(w('publisher|publishers|original publisher|english publisher|publisher all series|editora|editoras|editorial|editoriales|éditeur|éditeurs|verlag|verlage|editore|editori|penerbit|yayıncı|yayıncılar|yayınevi|yayınevleri|издатель|издатели|издательство|издательства|видавництво|видавництва|nhà xuất bản|出版社|出版|出版商|출판사|الناشر|دار النشر|دور النشر|สำนักพิมพ์|studio|studios|imprint|imprints|label|labels|レーベル|wydawca|wydawnictwo'))],
  ['parody', undefined, new Set(w('parody|parodies|paródia|paródias|parodia|parodias|parodie|パロディ|パロディー|元ネタ|原作|пародия|пародии|패러디|parodi|parodiler|series'))],
  ['character', undefined, new Set(w('character|characters|personaje|personajes|personagem|personagens|personnage|personnages|personaggio|personaggi|персонаж|персонажи|персонажі|角色|人物|キャラ|キャラクター|登場人物|nhân vật|캐릭터|등장인물|الشخصيات|الشخصية|شخصيات|karakter|karakterler|charakter'))],
];
const bareWord = (s: string): string => fold(s.replace(/[([（【].*$/u, '').replace(/(?:\.id|\[\])$/, '')).replace(/[*:：]+\s*$/, '').split(/\s*(?:[,，、;—–]|\s-\s)\s*/)[0].replace(/^(?:search |filter |browse |select |choose )?(?:by |the )?|\s*(?:filter|name|names|list)$/g, '').trim();
/** What sort of names a field, or the word before a tag's colon, is about; null for anything else. */
export function kindOf(word: string): { sort: NameSort; role?: 'story' | 'art' } | null {
  const s = bareWord(word); if (!s || s.length > 32) return null; const hit = (x: string): { sort: NameSort; role?: 'story' | 'art' } | null => { for (const [sort, role, set] of KINDS) if (set.has(x)) return { sort, ...(role ? { role } : {}) }; return null; };
  const whole = hit(s); if (whole) return whole;
  // («Author / Artist», «Authors and artists», «المؤلف والرسام»: whoever made it.)
  const parts = s.split(/\s*(?:[/|&+・]|\band\b|\by\b|\be\b|\bet\b|\bve\b|\sو)\s*/).filter(Boolean); if (parts.length < 2 || parts.length > 3) return null;
  const all = parts.map(hit); return all.every((x) => x && x.sort === all[0]!.sort) ? { sort: all[0]!.sort } : null;
}

/* ---------- a line of credits ---------- */
const ROLE_ART = /^(?:art|artist|artwork|illustrat(?:ion|ions|or)|illust|drawing|sketch|colou?r(?:s|ist)?|作画|漫画|画|绘|繪|イラスト|그림|작화|رسم|رسوم|الرسام|رسام)$/i, ROLE_STORY = /^(?:story|author|writer|original|original (?:story|work|creator|author)|story ?& ?art|story and art|art ?& ?story|script|text|scenario|原作|原案|著|文|脚本|시나리오|글|원작|글\/그림|글 ?& ?그림|قصة|تأليف|المؤلف|مؤلف|الكاتب|قصة ورسم|قصة و رسم)$/i;
const LEAD = /^(?:(story ?(?:&|and) ?art|original (?:story|work)|story|written|author|writer|script|原作|原案|著者?|文|脚本|글|원작|قصة|تأليف|المؤلف|الكاتب)|(art|illustrat(?:ion|ions|ed|or)|drawn|artist|作画|漫画|画|绘|イラスト|그림|작화|رسم|رسوم|الرسام))(?:\s*[:：]\s*|\s+by\s*[:：]?\s+)/i;
const CIRCLE = /^(?:circle|サークル|社团|社團|서클|دائرة)$/i;
const BRACKET = /\s*[（(［[【]([^()（）[\]［］【】]*)[)）\]］】]/g;
const MARK = '\ue000', SLASH = '\ue001', PIPE = '\ue002', STORY = '\ue003', ART = '\ue004';
// (Marked before the line is cut: whoever cuts it drops the words.)
const LEADS = new RegExp(`(^|[,;、，/&\ue002]\\s*)${LEAD.source.slice(1)}`, 'gi');
/** Who a line of credits names. `grown`: from a site for adults, whose «a | b» is one name written two ways. */
export function readCredits(raw: string | undefined | null, o: { grown?: boolean; known?: (name: string) => boolean } = {}): Credit[] {
  if (!raw) return []; const k = `${o.grown ? 1 : 0}${raw}`; let had = lines.get(k); if (!had) { had = read(raw, o); if (lines.size > 600) lines.clear(); if (!had.unsure) lines.set(k, had); } return had.credits.map((c) => ({ ...c }));
}
const lines = new Map<string, { credits: Credit[]; unsure?: boolean }>();
function read(raw: string, o: { grown?: boolean; known?: (name: string) => boolean }): { credits: Credit[]; unsure?: boolean } {
  const s = (raw ?? '').normalize('NFC').replace(/\s+/g, ' ').trim(); if (!s || s.length > 4000 || (nobody(s) && !/[,;/|&、]/.test(s))) return { credits: [] };
  // The brackets are set aside, so that what they hold is not cut apart with the rest.
  const held: string[] = []; const masked = s.replace(BRACKET, (all, inner: string, at: number) => {
    // («Kita(G)ori» is a name.)
    if (/^[\p{L}\p{N}]/u.test(s.slice(at + all.length)) && inner.length < 4 && !/^\s/.test(all)) return all; held.push(inner.trim()); return `${MARK}${held.length - 1}${MARK}`;
  }).replace(/\//g, (c, i: number, all: string) => {
    // («90mm/s» is one name; «A/ B» and «Aa/Bb» are two.)
    const left = all.slice(0, i).replace(/\ue000\d+\ue000$/, ''), right = all.slice(i + 1); return /\s$|^$/.test(left) || /^\s|^$/.test(right) || (/\p{L}{2}$/u.test(left) && /^\p{L}{2}/u.test(right)) ? c : SLASH;
  }).replace(/\|/g, PIPE).replace(LEADS, (_, sep: string, story?: string) => sep + (story ? STORY : ART));
  let role: Credit['role']; const out: Credit[] = [];
  // («Araki, Hirohiko» is two people unless that person is known.)
  const comma = /^\s*(\p{L}[\p{L}'’-]*)\s*,\s*(\p{L}[\p{L}'’-]*)\s*$/u.exec(masked); if (comma && o.known?.(`${comma[1]} ${comma[2]}`) && !(o.known(comma[1]) && o.known(comma[2]))) return { credits: [{ name: `${comma[1]} ${comma[2]}`, sort: 'person' }], unsure: true };
  const bare = (x: string): string => x.replace(/\ue000\d+\ue000/g, '').replaceAll(SLASH, '/').replaceAll(PIPE, '|').trim();
  const one = (part: string): Credit | null => {
    let name = part.trim(); if (name[0] === STORY || name[0] === ART) { role = name[0] === STORY ? 'story' : 'art'; name = name.slice(1).trim(); } else if (/^[^:：]{3,30}[:：]\s/.test(name) && !/^\S{1,3}[:：]/.test(name)) name = name.replace(/^[^:：]+[:：]\s+/, '');
    const c: Credit = { name: '', sort: 'person', ...(role ? { role } : {}) }; const inner = [...name.matchAll(/\ue000(\d+)\ue000/g)].map((m) => held[Number(m[1])]); name = bare(name); let num = '';
    for (const x of inner) {
      if (!x) continue; if (tellsApart(x)) { num = ` (${x.trim()})`; continue; }
      const roles = x.split(/\s*(?:[,/&]|\band\b)\s*/i); if (roles.every((r) => ROLE_ART.test(r) || ROLE_STORY.test(r)) || ROLE_STORY.test(x)) { c.role = roles.some((r) => ROLE_STORY.test(r)) ? 'story' : 'art'; continue; }
      if (nobody(x)) continue;
      if (CIRCLE.test(x)) { c.sort = 'circle'; continue; } if (/^\d{3,}$|^[주株有유]$|^株式会社$|^(?:rip|retired|deceased|pseud(?:onym)?|pen name|assistant|former|ex)\b/i.test(x)) continue;
      const second = x.replace(/^(?:작가|著者?|a\.?k\.?a\.?|aka|作者)\s+/i, ''); if (/[,、;/]/.test(second)) { (c.also ??= []).push(`${MARK}${second}`); continue; }
      const alike = soundsAlike(name, second); if (scriptOf(name) !== scriptOf(second) ? !(soundsMany(second) && !soundsMany(name)) : alike === true || spelled(name)?.key === spelled(second)?.key) (c.also ??= []).push(second); else c.of = second;
    }
    c.name = name + num; const k = spelled(c.name); if (!k || nobody(name)) return null; if (c.sort === 'person' && isHouse(k.key)) c.sort = 'publisher'; return c;
  };
  for (const part of splitNames(masked).names) {
    const pipes = part.split(PIPE).map((x) => x.trim()).filter(Boolean); if (pipes.length !== 2) { for (const p of pipes) { const c = one(p); if (c) out.push(c); } continue; }
    const a = one(pipes[0]), b = one(pipes[1]); if (!a || !b) { const c = a ?? b; if (c) out.push(c); continue; }
    const alike = soundsAlike(a.name, b.name); if (a.sort !== b.sort || pipes[1][0] === STORY || pipes[1][0] === ART || /[:：]/.test(pipes[1])) out.push(a, b);
    else if (scriptOf(a.name) !== scriptOf(b.name) || alike) { (a.also ??= []).push(b.name, ...(b.also ?? [])); out.push(a); }
    // (Dissimilar: one tag's two names on a gallery site, two people elsewhere. Asked about, never decided.)
    else { if (o.grown) (a.maybe ??= []).push(b.name); out.push(a, b); }
  }
  // «A / B (甲 / 乙)»: the names in the last brackets are each one's own, when there are as many.
  for (const c of out) { const several = c.also?.find((x) => x.startsWith(MARK)); if (!several) continue; c.also = c.also!.filter((x) => x !== several); const inner = several.slice(1).split(/\s*[,、;/]\s*/).filter((x) => x && !nobody(x)); const at = out.indexOf(c), from = at - inner.length + 1; if (from >= 0) inner.forEach((x, i) => { const to = out[from + i]; if (scriptOf(to.name) !== scriptOf(x)) (to.also ??= []).push(x); }); if (!c.also.length) delete c.also; }
  // Said twice in one line: once.
  const seen = new Map<string, Credit>(); for (const c of out) { const k = `${c.sort}:${spelled(c.name)!.key}`, had = seen.get(k); if (!had) seen.set(k, c); else { if (c.also) had.also = [...new Set([...(had.also ?? []), ...c.also])]; had.of ??= c.of; } }
  return { credits: [...seen.values()], ...(comma ? { unsure: true } : {}) };
}

/* ---------- a doujinshi's title ---------- */
const NOT_NAME = /^(?:(?:english|arabic|japanese|korean|chinese|french|spanish|german|italian|portuguese|portuguese-br|brazilian|indonesian|turkish|russian|vietnamese|thai|polish|raw|raws|eng|jpn|chi|kor|esp|español|français|deutsch|italiano|português|русский|العربية|中文|中国語|中国翻訳|中國翻訳|英訳|英語|韓国翻訳|한국어|韓国語|无修正|無修正|無修|decensored|uncensored|censored|digital|dl版|dl|incomplete|complete|completed|ongoing|full ?colou?r(?:ed)?|colou?red|colou?ri[sz]ed|フルカラー|カラー版|textless|no text|rewrite|sample|hd|hq|\d+p|\d+|ch(?:apter)?s?\.? ?[\d.–-]+|vol(?:ume)?\.? ?\d+|v\d+|web ?comic|artbook|oneshot|one-shot|doujinshi|manga|manhwa|webtoon|official|unofficial|translated|tl|mtl|ai|ai generated)(?: |$))+$/i;
export interface DoujinTitle { circle?: string; makers: string[]; title: string; parody?: string; magazine?: string; groups: string[] }
/** «(C102) [Circle (Artist)] Title (Parody) [English] [Group]»; null when a title is not written so. */
export function readDoujin(raw: string): DoujinTitle | null {
  const m = /^\s*(?:[（(][^)）]{1,40}[)）]\s*)?[[【]([^\]】]{1,120})[\]】]\s*([^[【].*)$/su.exec(raw.normalize('NFC')); if (!m || NOT_NAME.test(m[1].trim())) return null;
  const out: DoujinTitle = { makers: [], title: '', groups: [] }; const head = /^(.+?)\s*[（(]([^()（）]+)[)）]\s*$/.exec(m[1]);
  if (head) { out.circle = head[1].trim(); out.makers = head[2].split(/\s*[,、，&×]\s*/).filter((x) => x && !nobody(x)); } else out.makers = m[1].split(/\s*[,、，]\s*/).filter((x) => x && !nobody(x));
  let rest = m[2]; for (let t; (t = /\s*(?:[[【]([^\]】]*)[\]】]|[{｛]([^}｝]*)[}｝])\s*$/u.exec(rest)); rest = rest.slice(0, t.index)) { const x = (t[1] ?? t[2]).trim(); if (x && !NOT_NAME.test(x) && !nobody(x) && x.length < 60) out.groups.unshift(x); }
  const last = /^(.*\S)\s*[（(]([^()（）]+)[)）]\s*$/su.exec(rest); if (last && !NOT_NAME.test(last[2].trim())) {
    const x = last[2].trim(); const mag = /^(.*?\p{L}.*?)\s*(?:(?:vol(?:ume)?|no|#)\.? ?\d+|\d{4}\s*[-./年]\s*\d{1,2}|\d{4})\b.*$/iu.exec(x);
    if (mag) out.magazine = mag[1].replace(/[\s,]+$/, ''); else if (!/^(?:original|オリジナル|orijinal|various|よろず)$/i.test(x)) out.parody = x; rest = last[1];
  }
  out.title = rest.trim(); return out.title && (out.circle || out.makers.length) ? out : null;
}

/* ---------- one work of an answer ---------- */
export interface NamedIn { sort: NameSort; name: string }
export interface WorkSaid {
  /** The work, however a source titles it. */ work: number; /** Its other titles that tell it from others. */ also: number[]; /** Its title tells it from others: names may be proved by it. */ telling: boolean; adult: boolean;
  names: NamedIn[]; /** Written as one person's by the site itself. */ same: [NameSort, string, string][]; maybe: [NameSort, string, string][]; /** Circle, its artist. */ tied: [string, string][];
  /** Its one writer and its one artist (one name alone made both); nothing when several share a part. */ story?: string; art?: string; makers: number; /** Credited beside each other, when they are few. */ people: string[];
}
export const hash = (s: string): number => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); return (h ^ (h >>> 15)) >>> 3; };
/** (A name many works carry proves nothing.) */
const PLAIN_TITLE = /^(?:oneshot|untitled|prologue|extra|special|anthology|short stories|tanpenshuu|collection|test|sample|artbook)$/;
const telling = (base: string): boolean => !PLAIN_TITLE.test(base) && (scriptOf(base) === 'latin' ? base.length > 7 : base.length > 3);
/** The number a title goes by in the book. */
export const workOf = (title: string): number => hash(normTitle(readTitle(title).base));
/** What a source's entry says of names; null when it teaches nothing (a work that is never shown, no title). */
export function readWork(m: Pick<EngineManga, 'title' | 'author' | 'artist' | 'genres' | 'altTitles'>, o: { adult: boolean; mixed?: boolean; known?: (name: string) => boolean }): WorkSaid | null {
  if (!m.title?.trim()) return null; const genres = Array.isArray(m.genres) ? m.genres.filter((g) => typeof g === 'string') : []; const kinds = genres.map((g) => { const x = /^([^:：]{2,24})[:：]\s*(\S.*)$/u.exec(g.trim()); const k = x && kindOf(x[1]); return k ? { ...k, name: x![2].trim() } : null; });
  const bare = genres.filter((_, i) => !kinds[i]), adult = o.adult || adultGenres(bare); if (never({ title: m.title, titles: [...(m.altTitles ?? []), ...kinds.flatMap((k) => (k?.sort === 'parody' || k?.sort === 'character' ? [k.name] : []))].map((text) => ({ text })), genres: bare, adult, ...(o.mixed ? { mixed: true } : {}) })) return null;
  const read = readTitle(m.title), dj = readDoujin(m.title); const doujin = adult || !!read.doujinshi || genres.some((g) => /^doujin(?:shi)?$|^同人誌?$|^دوجينشي$/i.test(fold(g))) || kinds.some((k) => k?.sort === 'parody' || k?.sort === 'circle');
  const out: WorkSaid = { work: 0, also: [], telling: false, adult, names: [], same: [], maybe: [], tied: [], makers: 0, people: [] }; const has = new Set<string>();
  const add = (sort: NameSort, name: string): void => { const k = `${sort}:${name}`; if (!has.has(k) && !nobody(name)) { has.add(k); out.names.push({ sort, name }); } };
  const told: Credit[] = []; const by = { story: [] as Credit[], art: [] as Credit[] };
  const credit = (c: Credit): void => {
    told.push(c); add(c.sort, c.name); for (const x of c.also ?? []) if (!nobody(x)) { add(c.sort, x); out.same.push([c.sort, c.name, x]); } for (const x of c.maybe ?? []) out.maybe.push([c.sort, c.name, x]);
    if (c.of && !nobody(c.of)) { add('circle', c.of); out.tied.push([c.of, c.name]); }
  };
  const lines: ['story' | 'art', string | undefined][] = [['story', m.author], ['art', m.artist]];
  for (const [role, line] of lines) for (const c of readCredits(line, { grown: o.adult, known: o.known })) { credit(c); if (c.sort === 'person') by[c.role ?? role].push(c); }
  kinds.forEach((k) => { if (!k) return; if (k.sort === 'person') for (const c of readCredits(k.name, { grown: o.adult, known: o.known })) { credit(c); by[k.role ?? 'story'].push(c); } else if (k.sort === 'group' && doujin && kinds.some((x) => x?.sort === 'parody' || x?.sort === 'character' || x?.sort === 'person')) add('circle', k.name.replace(/\s*\|.*$/, '')); else { const [a, b] = k.name.split(/\s*\|\s*/); add(k.sort, a); if (b && !nobody(b)) { add(k.sort, b); out.same.push([k.sort, a, b]); } } });
  if (dj && (dj.circle || doujin)) {
    if (dj.circle) { add('circle', dj.circle); for (const p of dj.makers) { add('person', p); out.tied.push([dj.circle, p]); } }
    // («[X] Title»: an artist, a circle or whoever put it up. Only believed when the entry names X itself.)
    else for (const p of dj.makers) { const k = spelled(p)?.key; if (told.some((c) => spelled(c.name)?.key === k)) add('person', p); }
    if (doujin) { if (dj.parody) add('parody', dj.parody); if (dj.magazine) add('magazine', dj.magazine); for (const g of dj.groups) add('group', g); }
  }
  // The circle and the people of one line belong together: «Blue Kettle (Circle), Hayase Rin».
  const circles = told.filter((c) => c.sort === 'circle'), people = told.filter((c) => c.sort === 'person'); if (circles.length === 1 && people.length && people.length < 5) for (const p of people) out.tied.push([circles[0].name, p.name]);
  const base = normTitle(dj ? readTitle(dj.title).base : read.base); out.work = hash(base); out.telling = telling(base); for (const x of (m.altTitles ?? []).slice(0, 12)) { const b = normTitle(readTitle(x).base), h = hash(b); if (telling(b) && h !== out.work && !out.also.includes(h)) out.also.push(h); }
  const each = new Map(told.filter((c) => c.sort === 'person').map((c) => [spelled(c.name)!.key, c.name])); if (each.size > 1 && each.size < 7) out.people = [...each.values()];
  const names = (l: Credit[]): string[] => [...new Map(l.map((c) => [spelled(c.name)!.key, c.name])).values()]; const s = names(by.story), a = names(by.art); out.makers = new Set([...s, ...a].map((x) => spelled(x)!.key)).size;
  if (out.makers && out.makers < 7) { if (s.length === 1) out.story = s[0]; if (a.length === 1) out.art = a[0]; if (!a.length && s.length === 1) out.art = s[0]; if (!s.length && a.length === 1) out.story = a[0]; }
  return out;
}

/* ---------- the lists of a source's filters ---------- */
const NO_CHOICE = new Set('all|any|none|select|choose|no filter|default|disabled|todo|todos|toda|todas|tous|toutes|tout|aucun|aucune|alle|keine|tutti|tutte|nessuno|semua|tidak ada|hepsi|tümü|seçiniz|hiçbiri|tất cả|không|ทั้งหมด|全部|不限|すべて|全て|指定なし|なし|選択|选择|전체|모두|선택|없음|الكل|اختر|لا شيء|все|всі|любой|любая|усі|не выбрано'.split('|').map(fold));
const noChoice = (n: string): boolean => { const x = fold(n).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''); return !x || NO_CHOICE.has(x) || /^(?:all|any|select|choose|filter by|pick)(?: (?:an?|the|by|your))? (?:authors?|artists?|groups?|circles?|magazines?|publishers?|parod(?:y|ies)|characters?|creators?|scanlators?|teams?|options?)$/.test(x); };
export interface FieldNames { sort: NameSort; names: string[] }
/** One list of names among a source's filters. `clean`: a line of it as a name, null for «Any», «--», a line twice. */
export interface FieldList { sort: NameSort; lines: readonly string[]; clean: (line: string) => string | null }
const COUNT = /\s*[([]\s*\d[\d.,]*k?\s*[)\]]\s*$/i;
/** The lists a source's own filters offer under a field that is about people, circles, magazines… Fields to type in teach
 *  nothing. `grown`: a site for adults, where a «group» beside a «parody» is a circle. (Only looked at here: a list can
 *  hold a hundred thousand lines, and is read a few at a time.) */
export function listsIn(fields: readonly EngineField[], o: { grown?: boolean } = {}): FieldList[] {
  const found: { sort: NameSort; word: string; names: readonly string[] }[] = []; const kinds = new Set<string>();
  const walk = (list: readonly EngineField[]): void => { for (const f of list) {
    if (f.kind === 'header' || f.kind === 'separator' || f.kind === 'sort' || f.kind === 'check' || f.kind === 'tri') continue; const k = kindOf(f.name); if (k) kinds.add(k.sort);
    if (f.kind === 'group') { if (k && f.fields.some((x) => x.kind === 'check' || x.kind === 'tri')) found.push({ sort: k.sort, word: fold(f.name), names: f.fields.flatMap((x) => (x.kind === 'check' || x.kind === 'tri' ? [x.name] : [])) }); else walk(f.fields); }
    else if (k && f.kind === 'select') found.push({ sort: k.sort, word: fold(f.name), names: f.values });
  } }; walk(fields);
  const doujin = kinds.has('character') || kinds.has('circle') || (kinds.has('parody') && kinds.has('person') && !!o.grown);
  return found.flatMap(({ sort, word, names }) => {
    if (word === 'series' && !doujin) return []; const as: NameSort = sort === 'group' && doujin && !kinds.has('circle') ? 'circle' : sort; const some = names.length > 400 ? names.filter((_, i) => i % Math.ceil(names.length / 400) === 0) : names;
    // («name (352)»: how many works it has there, when most of the list says so; else a number that tells two people apart.)
    const counted = some.filter((n) => COUNT.test(n)).length > some.length * 0.3; const seen = new Set<string>();
    const clean = (line: string): string | null => { const n = (counted ? line.replace(COUNT, '') : line).trim(); if (!n || n.length > 80 || seen.has(n) || noChoice(n) || nobody(n)) return null; seen.add(n); return n; };
    // (Letters to choose from are no names.)
    return some.filter((n) => [...n.trim()].length === 1).length > some.length * 0.5 ? [] : [{ sort: as, lines: names, clean }];
  });
}
/** The same, read to the end. */
export const readFields = (fields: readonly EngineField[], o: { grown?: boolean } = {}): FieldNames[] => listsIn(fields, o).map((l) => ({ sort: l.sort, names: l.lines.map(l.clean).filter((n): n is string => n !== null) }));
