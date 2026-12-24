// What an upload says of itself beside its chapter: that it may have to be paid for (a lock before its name), that it is
// an official translation or a machine's, who put it up, and which «groups» are no group at all («No group», «Sin grupo»,
// «Uploaded by …»). Read off words only: nothing is asked for it, and nothing is guessed from the pictures.
import { fold } from '../util/arNorm';
import { langTag, UNKNOWN } from './lang';
import { normTitle } from './titles';
import type { Lang, Release } from './types';

/** `paid`: it may have to be unlocked at its site. `official`: an official translation, wherever it is shown;
 *  `publisher`: at the publisher's own. `uncensored` is shown only while the 18+ switch is on, and so is `censored`; `volume`: scanned from the
 *  book. (The last two are read off an entry's name: verTags.ts.) */
export type Mark = 'paid' | 'official' | 'publisher' | 'machine' | 'uncensored' | 'digital' | 'raw' | 'censored' | 'volume';
declare module './types' {
  interface Release { marks?: readonly Mark[]; /** Joined out of several places: the extensions where it may have to be paid for, while it is free at another. */ paidAt?: readonly string[]; /** Who put it up, when no group is named. */ uploader?: string }
}
export const marked = (r: Pick<Release, 'marks'>, m: Mark): boolean => !!r.marks?.includes(m);

/* ---------- a chapter's name ---------- */
// (An open lock says that it is free by now: taken off, and no mark.)
const LOCK = /[\u{1F512}\u{1F510}\u{1F50F}]/u, LOCKS = /[\u{1F512}\u{1F510}\u{1F50F}\u{1F513}]\uFE0F?/gu, COIN = /^\s*[\u{1F4B0}\u{1FA99}\u{1F4B2}\u{1F48E}\u{1F511}]\uFE0F?\s*/u;
const PAID = /\s*[[(（【]\s*(?:locked|premium|paid|vip(?: de pago)?|vip only|coins?(?: only)?|early access|de pago|pago|payant|bloqueado|gesperrt|kilitli|платно|платный|платная глава|مدفوع|مدفوعه|مدفوعة|مقفل|有料|유료|付费|付費|收费|收費)\s*[\])）】]/giu;
/** A chapter's name without its lock, and whether it had one. */
export function readLock(name: string): { name: string; paid: boolean } {
  const s = name.replace(LOCKS, ' ').replace(COIN, '').replace(PAID, ' '); if (s === name) return { name, paid: false };
  return { name: s.replace(/\s+/g, ' ').trim(), paid: LOCK.test(name) || COIN.test(name) || name.search(PAID) >= 0 };
}

/* ---------- who made it ---------- */
const words = (s: string): Set<string> => new Set(s.split('|').map(fold));
const NOBODY = words('no group|no groups|no group scan|no group scans|unknown|unknown group|none|n/a|anonymous|null|undefined|sin grupo|sin scan|desconocido|sem grupo|sem scan|desconhecido|нет группы|без группы|неизвестно|немає групи|без групи|aucun groupe|sans groupe|pas de groupe|inconnu|keine gruppe|ohne gruppe|unbekannt|nessun gruppo|senza gruppo|sconosciuto|brak grupy|bez grupy|grup yok|grupsuz|bilinmiyor|tanpa grup|tidak ada grup|tidak diketahui|tiada kumpulan|không có nhóm|không nhóm|ไม่มีกลุ่ม|بدون مجموعة|بلا مجموعة|لا توجد مجموعة|لا يوجد فريق|بدون فريق|بلا فريق|غير معروف|مجهول|بی‌گروه|グループなし|グループ無し|グループ不明|不明|なし|그룹 없음|그룹없음|알 수 없음|无|無|无组|無組|无汉化组|無漢化組|未知|佚名');
const OFFICIAL = words('official|officials|official translation|official translations|official release|official english|official english translation|official publisher|publisher|the publisher|oficial|traducción oficial|traduccion oficial|editorial oficial|tradução oficial|officiel|officielle|traduction officielle|éditeur|offiziell|offizielle übersetzung|ufficiale|traduzione ufficiale|официальный|официальный перевод|официально|офіційний переклад|oficjalne|oficjalne tłumaczenie|resmi|resmi çeviri|resmî çeviri|terjemahan resmi|rasmi|chính thức|bản quyền|แปลอย่างเป็นทางการ|ลิขสิทธิ์|رسمي|رسمية|ترجمة رسمية|الترجمة الرسمية|النسخة الرسمية|الناشر|公式|公式翻訳|公式翻訳版|出版社|공식|공식 번역|정식|정식 번역|정발|官方|官方翻译|官方翻譯|正版');
/** Publishers that put up their own, by the names they go by among the groups. */
const HOUSES = words('manga plus|mangaplus|manga plus by shueisha|shueisha|viz|viz media|kodansha|kodansha comics|kodansha usa|k manga|yen press|seven seas|square enix|manga up!|comikey|webtoon|webtoons|line webtoon|tapas|tappytoon|lezhin|lezhin comics|bookwalker|azuki|inkr|manta');
const BY = /^(?:uploaded by|subido por|enviado por|загрузила?|завантажив|mis en ligne par|publié par|hochgeladen von|caricato da|przesłane przez|wgrane przez|yükleyen|diunggah oleh|dimuat naik oleh|đăng bởi|tải lên bởi|رفع بواسطة|رفعه|الرافع|アップロード者|업로더|上传者|上傳者)\s*[:：]?\s+(?=\S)/iu;
const GONE = /^\s*(?:unavailable|no disponible|indisponível|недоступно|غير متاح)\s*[-–—:]\s*/iu, TAGGED = /^\s*\[([a-z]{2}(?:-[a-z]{2,4})?)\]\s*/i;
/** (AI in capitals and alone: «Ai» is somebody's name.) */
const AI = /(?<![\p{L}\p{N}])AI(?![\p{L}\p{N}])|AI翻[訳译譯]|AI ?번역/u;
const MACHINE = /(?<![\p{L}\p{N}])mtl(?:ed)?(?![\p{L}\p{N}])|machine[ -]?translat|(?:traducci[oó]n|tradu[cç][aã]o) autom[aá]tica|traduction automatique|maschinelle übersetzung|traduzione automatica|машинн\p{L}* пере[вк]|makine çevirisi|terjemahan mesin|dịch máy|ترجمة (?:آلية|الية|آليه)|機械翻訳|机翻|機翻|기계 ?번역/iu;
const MACHINE_ONLY = words('mtl|ai|machine translation|machine translated|ai translation|ai translated|ai translations|mtled|traducción automática|tradução automática|traduction automatique|maschinelle übersetzung|traduzione automatica|машинный перевод|машинний переклад|makine çevirisi|terjemahan mesin|dịch máy|ترجمة آلية|機械翻訳|AI翻訳|机翻|機翻|AI翻译|기계 번역|AI 번역');
export const byMachine = (text: string): boolean => AI.test(text) || MACHINE.test(text);

const key = (s: string): string => fold(s).replace(/[\s.!。]+$/, '');
export interface Makers { groups: string[]; uploader?: string; marks: Mark[]; /** «[en] …»: a source of many languages writes it before the group. */ lang?: Lang; /** The site itself says it cannot be read there any more. */ gone?: boolean }
/** What a source's text about the makers says («A & B», «Uploaded by X», «[en] No Group», «Official»). */
export function readMakers(text: string | null | undefined): Makers {
  let s = (text ?? '').trim(); const out: Makers = { groups: [], marks: [] }; if (!s) return out;
  const t = TAGGED.exec(s); if (t && langTag(t[1]) !== UNKNOWN && s.length > t[0].length) { out.lang = langTag(t[1]); s = s.slice(t[0].length); }
  const g = GONE.exec(s); if (g) { out.gone = true; s = s.slice(g[0].length); }
  const by = BY.exec(s); if (by) { out.uploader = s.slice(by[0].length).trim(); return out; }
  const marks = new Set<Mark>(), seen = new Set<string>(); if (byMachine(s)) marks.add('machine');
  for (const p of s.split(/\s*[,;|\n]\s*|\s+[&+/]\s+/)) {
    const name = p.trim(), k = key(name); if (!k || NOBODY.has(k) || seen.has(k) || !/[\p{L}\p{N}]/u.test(k)) continue; seen.add(k);
    if (MACHINE_ONLY.has(k)) continue; if (OFFICIAL.has(k)) { marks.add('official'); continue; } if (HOUSES.has(k)) marks.add('official');
    out.groups.push(name);
  }
  out.marks = [...marks]; return out;
}

/** The groups a source's text names («A & B», «A, B»); what is no group is left out. */
export const splitGroups = (s: string | undefined | null): string[] => readMakers(s).groups;
const names = new Map<string, string>();
function oneGroup(g: string): string {
  let k = names.get(g); if (k === undefined) { const n = normTitle(g); k = n.replace(/(?:scanlations?|scans?|translations?|team|fansub|تيم|فريق)$/u, '') || n; if (names.size > 4000) names.clear(); names.set(g, k); }
  return k;
}
/** A set of groups as compared: in no order, «X» and «X Scans» one name. Empty when no group is named. */
export const groupKey = (groups: readonly string[]): string => (groups.length === 1 ? oneGroup(groups[0]) : [...new Set(groups.map(oneGroup))].sort().join('+'));
export const sharesGroup = (a: readonly string[], b: readonly string[]): boolean => a.length > 0 && b.length > 0 && a.some((g) => b.some((h) => oneGroup(g) === oneGroup(h)));

/* ---------- an extension ---------- */
/** Extensions of the publishers themselves, by the end of their package's name (the two Japanese families of publishers'
 *  sites, and those whose site is a publisher's or a licensed shop's). */
const PUBLISHERS = new Set(('all.comicgrowl all.comikey all.lezhin all.mangaplus all.mangapluscreators all.mangaup all.manta all.tappytoon all.toomics all.webcomics all.webtoons en.bookwalker en.coolmic en.inkr en.jnovel en.kmanga en.kodansha en.mangamo en.mangaplaza en.tapastic en.vizshonenjump '
  + 'ja.alphapolis ja.asacomi ja.bibibicomic ja.bigcomics ja.booklistastudio ja.bookwalkerjp ja.championcross ja.comicaction ja.comicborder ja.comicdays ja.comicearthstar ja.comicfuz ja.comicgardo ja.comicogyaaa ja.comicpash ja.comicride ja.comicroombase ja.comicryu ja.comicseasons ja.comictrail ja.comicyours ja.comirela ja.cycomi ja.feelweb ja.ganganonline ja.gcomi ja.hanayume ja.hayacomic ja.herosweb ja.ichicomi ja.jnbooks ja.kadocomi ja.kimicomi ja.kuragebunch ja.lezhincomics ja.magcomi ja.magkan ja.mangabang ja.mangabu ja.mangalt ja.mangaspa ja.mangatimesquare ja.mangazegra ja.namicomic ja.nicovideoseiga ja.ourfeel ja.piacomic ja.piccoma ja.pixivcomic ja.rimacomiplus ja.shonenjumpplus ja.sundaywebevery ja.takecomic ja.tonarinoyoungjump ja.yanmaga ja.yomonga ja.younganimal ja.youngchampion ja.zenon ja.zerosumonline '
  + 'ko.lezhincomics ko.navercomic ko.ridibooks zh.kuaikanmanhua zh.tencentcomics').split(' '));
/** What an extension's own name and package say of everything it has. */
export function sourceMarks(s: { name?: string; pkg?: string }): Mark[] {
  const own = s.pkg?.split('.').slice(-2).join('.') ?? ''; return [...(PUBLISHERS.has(own) ? ['publisher' as const] : []), ...(s.name && byMachine(s.name) ? ['machine' as const] : [])];
}
