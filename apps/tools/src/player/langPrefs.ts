// The subtitle languages a reader prefers, in order (settings.subLangs: the comma list of two-letter codes every part
// of the app reads — the video's own tracks, the files beside it, the subtitle search, packs, the stream lists, both
// mpvs). One table of languages: each code with its three-letter forms, its English name and its own name, so a tag,
// a file name or a typed value — «ar», «ara», «arabic», «العربية»; «zh», «chi», «zho», «chs», «cht» — is the same
// language everywhere. Pure (tested alone: tests/sublangs.cjs).

export interface LangInfo { code: string; three: string[]; en: string; own: string; ar: string; more?: string[] }
const L = (code: string, three: string, en: string, own: string, ar: string, more: string[] = []): LangInfo => ({ code, three: three.split(',').filter(Boolean), en, own, ar, more });
/** The languages offered (the common ones first, then the rest by English name — see LANG_ORDER). */
export const LANGS: LangInfo[] = [
  L('ar', 'ara', 'Arabic', 'العربية', 'العربية', ['عربي', 'arab']), L('en', 'eng', 'English', 'English', 'الإنجليزية'), L('ja', 'jpn,jap', 'Japanese', '日本語', 'اليابانية'),
  L('ko', 'kor', 'Korean', '한국어', 'الكورية'), L('zh', 'chi,zho,chs,cht', 'Chinese', '中文', 'الصينية', ['简体', '繁體', 'mandarin']), L('fr', 'fre,fra', 'French', 'Français', 'الفرنسية'),
  L('es', 'spa', 'Spanish', 'Español', 'الإسبانية', ['latino', 'castellano']), L('de', 'ger,deu', 'German', 'Deutsch', 'الألمانية'), L('it', 'ita', 'Italian', 'Italiano', 'الإيطالية'),
  L('pt', 'por', 'Portuguese', 'Português', 'البرتغالية', ['brazilian']), L('ru', 'rus', 'Russian', 'Русский', 'الروسية'), L('tr', 'tur', 'Turkish', 'Türkçe', 'التركية'),
  L('id', 'ind', 'Indonesian', 'Bahasa Indonesia', 'الإندونيسية'), L('hi', 'hin', 'Hindi', 'हिन्दी', 'الهندية'),
  L('bn', 'ben', 'Bengali', 'বাংলা', 'البنغالية'), L('bg', 'bul', 'Bulgarian', 'Български', 'البلغارية'), L('cs', 'cze,ces', 'Czech', 'Čeština', 'التشيكية'), L('da', 'dan', 'Danish', 'Dansk', 'الدنماركية'),
  L('nl', 'dut,nld', 'Dutch', 'Nederlands', 'الهولندية'), L('fi', 'fin', 'Finnish', 'Suomi', 'الفنلندية'), L('el', 'gre,ell', 'Greek', 'Ελληνικά', 'اليونانية'), L('he', 'heb', 'Hebrew', 'עברית', 'العبرية'),
  L('hu', 'hun', 'Hungarian', 'Magyar', 'المجرية'), L('ms', 'may,msa', 'Malay', 'Bahasa Melayu', 'الملايوية'), L('no', 'nor,nob', 'Norwegian', 'Norsk', 'النرويجية'), L('fa', 'per,fas', 'Persian', 'فارسی', 'الفارسية', ['farsi']),
  L('pl', 'pol', 'Polish', 'Polski', 'البولندية'), L('ro', 'rum,ron', 'Romanian', 'Română', 'الرومانية'), L('sv', 'swe', 'Swedish', 'Svenska', 'السويدية'), L('ta', 'tam', 'Tamil', 'தமிழ்', 'التاميلية'),
  L('th', 'tha', 'Thai', 'ไทย', 'التايلاندية'), L('uk', 'ukr', 'Ukrainian', 'Українська', 'الأوكرانية'), L('ur', 'urd', 'Urdu', 'اردو', 'الأردية'), L('vi', 'vie', 'Vietnamese', 'Tiếng Việt', 'الفيتنامية'),
  L('hr', 'hrv', 'Croatian', 'Hrvatski', 'الكرواتية'), L('sr', 'srp', 'Serbian', 'Српски', 'الصربية'),
];
const COMMON = ['ar', 'en', 'ja', 'ko', 'zh', 'fr', 'es', 'de', 'it', 'pt', 'ru', 'tr', 'id', 'hi'];
/** The order of the «Add a language» list: the common ones first, then the rest alphabetically (by English name). */
export const LANG_ORDER: string[] = [...COMMON, ...LANGS.filter((x) => !COMMON.includes(x.code)).sort((a, b) => a.en.localeCompare(b.en)).map((x) => x.code)];
/** The default for a reader who never chose: Arabic first, then English. */
export const DEFAULT_SUB_LANGS = ['ar', 'en'];
const BY = new Map<string, string>();
for (const x of LANGS) for (const k of [x.code, ...x.three, x.en, x.own, x.ar, ...(x.more ?? [])]) BY.set(k.toLowerCase(), x.code);
export const langInfo = (code: string): LangInfo | undefined => LANGS.find((x) => x.code === code);

/** A language's two-letter code from a code (two or three letters, a region after «-»/«_» ignored) or a name in
 *  English or in itself; undefined when it is none of them. */
export function normLang(v: string | undefined | null): string | undefined {
  const s = String(v ?? '').trim().toLowerCase(); if (!s) return undefined;
  const hit = BY.get(s); if (hit) return hit;
  const head = s.split(/[-_]/)[0]; return BY.get(head);
}
/** A stored or typed value as rows: each known language once, by its code; an unknown token kept as it is (so a
 *  reader's value is never lost). */
export function parseLangList(v: string[] | string | undefined | null): { code: string; known: boolean }[] {
  const raw = Array.isArray(v) ? v : String(v ?? '').split(/[\s,;]+/); const out: { code: string; known: boolean }[] = []; const seen = new Set<string>();
  for (const x of raw) { const t = String(x ?? '').trim(); if (!t) continue; const c = normLang(t); const code = c ?? t.toLowerCase(); if (seen.has(code)) continue; seen.add(code); out.push({ code, known: !!c }); }
  return out;
}
/** A language's name in the app's language (the system's names when it has them, the table's otherwise), and its own
 *  name when that differs: «Arabic · العربية». */
export function langLabel(code: string, ui: string): { name: string; own: string } {
  const x = langInfo(code); if (!x) return { name: code, own: '' };
  let name = ''; try { name = new Intl.DisplayNames([ui], { type: 'language' }).of(code) ?? ''; } catch { name = ''; }
  if (!name || name === code) name = ui === 'ar' ? x.ar : x.en;
  return { name, own: x.own.toLowerCase() === name.toLowerCase() ? '' : x.own };
}
/** Where a track or file stands in the reader's order (0 first); 999 when not in it. */
export function langRankOf(lang: string | undefined, prefs: string[]): number {
  const l = normLang(lang); if (!l) return 999; const i = prefs.map((p) => normLang(p) ?? p).indexOf(l); return i < 0 ? 999 : i;
}
/** The track to take: the first in the reader's order whose language is known; else the first track. */
export function pickByLang<T>(tracks: T[], langOf: (t: T) => string | undefined, prefs: string[]): T | undefined {
  let best: T | undefined; let rank = 999; for (const t of tracks) { const r = langRankOf(langOf(t), prefs); if (r < rank) { rank = r; best = t; } }
  return best ?? tracks[0];
}
/** For mpv's slang/alang: each language with its three-letter forms (the file's tags use either), in the order. */
export function mpvLangList(prefs: string[], max = 10): string[] {
  const out: string[] = []; for (const p of prefs) { const c = normLang(p); const x = c ? langInfo(c) : undefined; for (const k of x ? [x.code, ...x.three.filter((t) => t !== 'jap')] : /^[a-z]{2,3}$/.test(p) ? [p] : []) if (!out.includes(k)) out.push(k); }
  return out.slice(0, max);
}
