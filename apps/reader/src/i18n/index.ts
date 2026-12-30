import type { Strings } from './en';

export type Lang = 'en' | 'ar' | 'ja' | 'zh' | 'ko';
// (The language in use is fetched before the first view is drawn, and another when chosen — not all five read at
// every start: a third of the startup's code. English is the fallback of any string a table lacks: fetched with
// the language when that one is partial (ja, zh, ko), and when the screen is idle for Arabic, whose table is whole
// — so an Arabic start does not carry the English table. index.html preloads the chunks the saved language needs.)
const tables: Partial<Record<Lang, Partial<Strings>>> = {};
const loaders: Record<Lang, () => Promise<Partial<Strings>>> = {
  en: () => import('./en').then((m) => m.en), ar: () => import('./ar').then((m) => m.ar), ja: () => import('./ja').then((m) => m.ja), zh: () => import('./zh').then((m) => m.zh), ko: () => import('./ko').then((m) => m.ko),
};
const loading = new Map<Lang, Promise<void>>();
function fetchTable(lang: Lang): Promise<void> {
  if (tables[lang]) return Promise.resolve();
  let p = loading.get(lang);
  if (!p) { p = loaders[lang]().then((tb) => { tables[lang] = tb; }, () => { /* English meanwhile */ }).finally(() => loading.delete(lang)); loading.set(lang, p); }
  return p;
}
/** The strings of `lang` fetched (at once when already here), with English beside them unless the table is whole. */
export async function loadLang(lang: Lang): Promise<void> {
  await Promise.all([fetchTable(lang), lang === 'en' || lang === 'ar' ? undefined : fetchTable('en')]);
}
/** English, the fallback, fetched when nothing else is (Arabic start). */
export function loadFallback(): Promise<void> { return fetchTable('en'); }
/** Interface languages, each named in its own language (the picker lists these). */
export const LANGS: [Lang, string][] = [['en', 'English'], ['ar', 'العربية'], ['ja', '日本語'], ['zh', '简体中文'], ['ko', '한국어']];
const isLang = (v: string | null): v is Lang => !!v && LANGS.some(([c]) => c === v);
/** The device's language when the app supports it, English otherwise. */
export function systemLang(): Lang {
  for (const l of navigator.languages ?? [navigator.language]) { const c = l.toLowerCase().split('-')[0]; if (isLang(c)) return c; }
  return 'en';
}

let current: Lang = detectInitial();
const listeners = new Set<(lang: Lang) => void>();

function detectInitial(): Lang {
  const saved = localStorage.getItem('kr.lang');
  if (isLang(saved)) return saved;
  return systemLang();
}

export function getLang(): Lang {
  return current;
}

export function setLang(lang: Lang): void {
  current = lang;
  localStorage.setItem('kr.lang', lang);
  void loadLang(lang).then(() => { if (current !== lang) return; applyDocumentLang(); listeners.forEach((fn) => fn(lang)); });
}

export type LangPref = 'system' | Lang;
export function getLangPref(): LangPref {
  const saved = localStorage.getItem('kr.lang');
  return isLang(saved) ? saved : 'system';
}
export function setLangPref(pref: LangPref): void {
  if (pref === 'system') { localStorage.removeItem('kr.lang'); const l = current = systemLang(); void loadLang(l).then(() => { if (current !== l) return; applyDocumentLang(); listeners.forEach((fn) => fn(l)); }); }
  else setLang(pref);
}

export type DirPref = 'auto' | 'ltr' | 'rtl';
export function getDirPref(): DirPref {
  const d = localStorage.getItem('kr.dir');
  return d === 'ltr' || d === 'rtl' ? d : 'auto';
}
export function setDirPref(d: DirPref): void {
  if (d === 'auto') localStorage.removeItem('kr.dir'); else localStorage.setItem('kr.dir', d);
  applyDocumentLang();
  relabel();
}
/** What is written in the interface's language drawn again in the same language: the digits, the size units or the
 *  direction chosen anew. */
export function relabel(): void { listeners.forEach((fn) => fn(current)); }

/** Touch-first device (phone/tablet) — hides keyboard-only hints. */
export function isTouchDevice(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
}

export function onLangChange(fn: (lang: Lang) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function applyDocumentLang(): void {
  document.documentElement.lang = current;
  const pref = getDirPref();
  document.documentElement.dir = pref === 'auto' ? (current === 'ar' ? 'rtl' : 'ltr') : pref;
  document.title = t('appName');
}

/** Translate a key, substituting `{name}` placeholders. */
export function t(key: keyof Strings, vars?: Record<string, string | number>): string {
  let s = tables[current]?.[key] ?? tables.en?.[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, formatNumber(v));
  return s;
}

/** Numbers interpolated into strings: the digits the interface uses (0–9 unless ١٢٣ was chosen in Arabic)
 *  (strings such as file names pass through untouched). */
export function formatNumber(v: string | number): string {
  // (A number inside a sentence is prose — ١٢٣ in Arabic when «auto» is chosen —; figures that stand alone are data.)
  return typeof v === 'number' ? localDigits(new Intl.NumberFormat('en-US', { maximumFractionDigits: 1, useGrouping: false }).format(v), 'prose') : v;
}

const DATE_LOCALE: Record<Lang, string> = { ar: 'ar-SA-u-ca-gregory', en: 'en-GB', ja: 'ja-JP', zh: 'zh-CN', ko: 'ko-KR' };
/** The locale dates are written in for the current language (Arabic: with the digits the interface uses;
 *  a civil date is data, a Hijri one prose). */
export const dateLocale = (ctx: 'data' | 'prose' = 'data'): string => {
  if (current !== 'ar') return DATE_LOCALE[current];
  const pref = digitsPref();
  return `${DATE_LOCALE.ar}-nu-${pref === 'eastern' || (pref === 'auto' && ctx === 'prose') ? 'arab' : 'latn'}`;
};
/** The calendar dates are written in (read from the saved settings, so this file needs nothing of settings.ts). */
export function calendarPref(): 'gregory' | 'hijri' | 'both' {
  try { const v = (JSON.parse(localStorage.getItem('kr.visual') ?? '{}') as { calendar?: string }).calendar; return v === 'hijri' || v === 'both' ? v : 'gregory'; } catch { return 'gregory'; }
}
/** A date in the Hijri (Umm al-Qura) calendar, in the current language. */
export function formatHijri(d: Date, opts: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }): string {
  const base = DATE_LOCALE[current].split('-u-')[0];
  const nu = current === 'ar' ? (digitsPref() === 'western' ? '-nu-latn' : '-nu-arab') : '';
  return new Intl.DateTimeFormat(`${base}-u-ca-islamic-umalqura${nu}`, opts).format(d);
}
export function formatDate(ts: number | undefined): string {
  if (!ts) return t('never');
  const civil = new Intl.DateTimeFormat(dateLocale(), { dateStyle: 'medium' }).format(new Date(ts));
  const cal = calendarPref();
  if (cal === 'gregory') return civil;
  const hijri = formatHijri(new Date(ts));
  return cal === 'hijri' ? hijri : `${hijri} · ${civil}`;
}
/** The date with the hour, in the chosen language, digits and calendar (never the device's own). */
export const formatDateTime = (ts: number): string => `${formatDate(ts)}${current === 'ar' ? '، ' : ', '}${new Intl.DateTimeFormat(dateLocale(), { timeStyle: 'short' }).format(new Date(ts))}`;

/** Reading time as "2h 5m", under an hour "5 min" (localised digits and unit). */
export function formatDuration(ms: number): string {
  const m = Math.round(ms / 60000);
  return m < 60 ? t('minShort', { n: m }) : t('hoursMinutes', { h: Math.floor(m / 60), m: m % 60 });
}

export function formatBytes(n: number): string {
  const arabic = current === 'ar' && visualPref('sizeUnits') === 'arabic';
  if (n < 1024) return arabic ? `${localDigits(n)} بايت` : `\u2066${localDigits(n)} B\u2069`;
  const units = arabic ? ['كيلوبايت', 'ميغابايت', 'غيغابايت', 'تيرابايت'] : ['KB', 'MB', 'GB', 'TB'];
  let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < units.length - 1);
  // (Latin units keep their own left-to-right order after the number, whichever way the line runs.)
  return arabic ? `${localDigits(n.toFixed(n < 10 ? 1 : 0))} ${units[i]}` : `\u2066${localDigits(n.toFixed(n < 10 ? 1 : 0))} ${units[i]}\u2069`;
}

/** Heuristic: does this text read right-to-left? */
export function isRtlText(text: string): boolean {
  // (The letters of the first 400 counted in one pass, not gathered into two arrays by two expressions: asked of every
  // paragraph of a book as it opens. The same ranges: Hebrew, Arabic and their presentation forms; Latin.)
  const n = Math.min(400, text.length); let rtl = 0, ltr = 0;
  for (let i = 0; i < n; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x41) continue;
    if (c <= 0x5a || (c >= 0x61 && c <= 0x7a) || (c >= 0xc0 && c <= 0x24f)) ltr++;
    else if ((c >= 0x590 && c <= 0x8ff) || (c >= 0xfb1d && c <= 0xfdff) || (c >= 0xfe70 && c <= 0xfeff)) rtl++;
  }
  return rtl > ltr;
}

/** A saved visual setting, read here so this file needs nothing of settings.ts. */
function visualPref(key: string): string | undefined {
  try { return (JSON.parse(localStorage.getItem('kr.visual') ?? '{}') as Record<string, string>)[key]; } catch { return undefined; }
}
/** How digits are written in the Arabic interface: 0–9 throughout unless the reader chose otherwise (the owner's rule:
 *  never ٠–٩ by default); 'eastern' ١٢٣ throughout; 'auto' 123 for data (pages, sizes, times, dates) and ١٢٣ in prose
 *  (counted nouns, Hijri dates). */
export function digitsPref(): 'auto' | 'western' | 'eastern' {
  const v = visualPref('arDigits'); return v === 'auto' || v === 'eastern' ? v : 'western';
}
const EASTERN = (s: string) => s.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
/** Digits as the interface writes them: `prose` for a number inside an Arabic sentence, `data` (the default)
 *  for a count, a size, a time, a page. */
export function localDigits(n: number | string, ctx: 'data' | 'prose' = 'data'): string {
  const s = String(n);
  if (current !== 'ar') return s;
  const pref = digitsPref();
  return pref === 'eastern' || (pref === 'auto' && ctx === 'prose') ? EASTERN(s) : s;
}

/** A percentage as the interface writes it: «15%»; in Arabic as the locale writes it — «١٥٪», or «15٪» with Western
 *  digits (the digits by `ctx`, as localDigits), the sign where Arabic puts it whichever way the line runs. */
export function formatPercent(p: number, ctx: 'data' | 'prose' = 'data', decimals = 0): string {
  if (current !== 'ar') return `${decimals ? p.toFixed(decimals) : p}%`;
  return new Intl.NumberFormat(dateLocale(ctx), { style: 'percent', minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(p / 100);
}
/** A name among the interface's words, held to its own direction: bare, an English title in an Arabic line (or the other
 *  way round) drags the count and the signs beside it to its own side. */
export const iso = (x: string): string => `\u2068${x}\u2069`;
/** A number with its sign, which stands on its left in Arabic too. */
export const signed = (n: number): string => (n ? `\u2066${n > 0 ? '+' : ''}${localDigits(n)}\u2069` : localDigits(0));
/** «A book → EPUB»: what is made of a work, the arrow pointing the way the line runs — a title sets its own line's
 *  direction by its first letter (dir=auto), whatever the interface's is. */
export const intoTitle = (title: string, what: string): string => `${title} ${/^\P{L}*[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/u.test(title) ? '←' : '→'} ${what}`;
/** An error in the reader's words where it is one the system or a library says in its own («Permission Denial: opening
 *  provider…»); else its own text. */
export const whyFailed = (err: unknown): string => {
  const why = String((err as Error)?.message ?? err ?? '').trim();
  return /Permission Denial|SecurityException/.test(why) ? t('openAgain') : /FileNotFound|ENOENT|os error [23]\b/.test(why) ? t('fileGone') : !why || why === 'null' || /^Invalid PDF|zero bytes/.test(why) ? t('fileDamaged') : why;
};
/** «Could not open this file: …», with the reason when there is one to say (an error without words is a damaged file). */
export const openFailed = (err: unknown): string => { const w = whyFailed(err); return w === t('fileDamaged') ? w : t('openError', { error: w }); };
/** What stands between the names of a list written out: the Arabic comma in Arabic, the plain one elsewhere. */
export const listSep = (): string => (current === 'ar' ? '، ' : ', ');
/** The time of day: as the device writes it, and in Arabic as the locale does («٤:٤٤ م», the digits by `ctx`). */
export function formatClock(d: Date, ctx: 'data' | 'prose' = 'data'): string {
  if (current !== 'ar') return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(d);
  return new Intl.DateTimeFormat(dateLocale(ctx), { hour: 'numeric', minute: '2-digit' }).format(d);
}

/** A counted noun in Arabic (تمييز العدد), as the case requires: `one` and `two` are the noun alone (واحد
 *  and the dual, nominative or genitive), `few` the plural for 3–10, `many` the singular for 11–99
 *  (accusative), `hundred` the singular for 100, 200… (genitive). */
export function arCount(n: number, f: { one: string; two: string; few: string; many: string; hundred: string }): string {
  if (n === 1) return f.one;
  if (n === 2) return f.two;
  const r = n % 100;
  if (r === 0 || r === 1 || r === 2) return `${localDigits(n, 'prose')} ${f.hundred}`;
  if (r >= 3 && r <= 10) return `${localDigits(n, 'prose')} ${f.few}`;
  return `${localDigits(n, 'prose')} ${f.many}`;
}

/** "1 page / 2 pages" — in Arabic: صفحة واحدة · صفحتان · ٣–١٠ صفحات · ١١–٩٩ صفحةً · ١٠٠ صفحةٍ. */
/** Counted nouns in Japanese, Chinese and Korean: a counter word after the figure, no plural. */
const CJK_COUNT: Record<string, Record<'page' | 'minute' | 'card' | 'book' | 'chapter' | 'second', string>> = {
  ja: { page: '{n}ページ', minute: '{n}分', card: '{n}枚', book: '{n}冊', chapter: '{n}章', second: '{n}秒' },
  zh: { page: '{n} 页', minute: '{n} 分钟', card: '{n} 张', book: '{n} 本', chapter: '{n} 章', second: '{n} 秒' },
  ko: { page: '{n}쪽', minute: '{n}분', card: '카드 {n}장', book: '{n}권', chapter: '{n}장', second: '{n}초' },
};
const cjkCount = (n: number, what: keyof (typeof CJK_COUNT)['ja']): string | null => (CJK_COUNT[current] ? CJK_COUNT[current][what].replace('{n}', String(n)) : null);
export function countPages(n: number): string {
  if (current !== 'ar') return cjkCount(n, 'page') ?? `${n} ${n === 1 ? 'page' : 'pages'}`;
  return arCount(n, { one: 'صفحة واحدة', two: 'صفحتان', few: 'صفحات', many: 'صفحة', hundred: 'صفحة' });
}

/** "12 chapters" — in Arabic: فصل واحد · فصلان · ٣–١٠ فصول · ١١–٩٩ فصلًا · ١٠٠ فصلٍ. */
export function countChapters(n: number): string {
  if (current !== 'ar') return cjkCount(n, 'chapter') ?? `${n} ${n === 1 ? 'chapter' : 'chapters'}`;
  return arCount(n, { one: 'فصل واحد', two: 'فصلان', few: 'فصول', many: 'فصلًا', hundred: 'فصل' });
}

/** A format's name as the interface shows it: the file kind in capitals, the online kinds by name. */
export function formatLabel(format: string): string {
  if (format === 'shamela') return 'الشاملة';
  if (format === 'webnovel') return t('webnovelBadge');
  if (format === 'series') return t('seriesBadge');
  return format.toUpperCase();
}

/** "3 novels" — in Arabic: رواية واحدة · روايتان · ٣–١٠ روايات · ١١–٩٩ روايةً · ١٠٠ روايةٍ. */
export function countNovels(n: number): string {
  if (current !== 'ar') return `${n} ${n === 1 ? 'novel' : 'novels'}`;
  return arCount(n, { one: 'رواية واحدة', two: 'روايتان', few: 'روايات', many: 'رواية', hundred: 'رواية' });
}

/** "3 volumes" — in Arabic: مجلد واحد · مجلدان · ٣–١٠ مجلدات · ١١–٩٩ مجلدًا · ١٠٠ مجلدٍ. */
export function countVolumes(n: number): string {
  if (current !== 'ar') return `${n} ${n === 1 ? 'volume' : 'volumes'}`;
  return arCount(n, { one: 'جزء واحد', two: 'جزآن', few: 'أجزاء', many: 'جزءًا', hundred: 'جزء' });
}

/** "3 series" — in Arabic: سلسلة واحدة · سلسلتان · ٣–١٠ سلاسل · ١١–٩٩ سلسلةً · ١٠٠ سلسلةٍ. */
export function countSeries(n: number): string {
  if (current !== 'ar') return `${n} series`;
  return arCount(n, { one: 'سلسلة واحدة', two: 'سلسلتان', few: 'سلاسل', many: 'سلسلة', hundred: 'سلسلة' });
}
/** "yesterday", "3 days ago" — in Arabic: أمس · قبل يومين · قبل ٣ أيام · قبل ١١ يومًا · قبل ١٠٠ يومٍ. */
export function daysAgo(n: number): string {
  if (current !== 'ar') return n === 1 ? 'yesterday' : `${n} days ago`;
  if (n === 1) return 'أمس';
  if (n === 2) return 'قبل يومين';
  return `قبل ${arCount(n, { one: 'يوم', two: 'يومين', few: 'أيام', many: 'يومًا', hundred: 'يوم' })}`;
}

/** "3 files" — in Arabic: ملف واحد · ملفان · ٣–١٠ ملفات · ١١–٩٩ ملفًا · ١٠٠ ملفٍ. */
export function countFiles(n: number): string {
  if (current !== 'ar') return `${n} ${n === 1 ? 'file' : 'files'}`;
  return arCount(n, { one: 'ملف واحد', two: 'ملفان', few: 'ملفات', many: 'ملفًا', hundred: 'ملف' });
}

/** "3 min" — in Arabic: دقيقة واحدة · دقيقتان · ٣–١٠ دقائق · ١١–٩٩ دقيقةً · ١٠٠ دقيقةٍ. */
export function countMinutes(n: number): string {
  if (current !== 'ar') return cjkCount(n, 'minute') ?? `${n} min`;
  return arCount(n, { one: 'دقيقة واحدة', two: 'دقيقتان', few: 'دقائق', many: 'دقيقة', hundred: 'دقيقة' });
}

/** "6 hours" — in Arabic: ساعة واحدة · ساعتان · ٣–١٠ ساعات · ١١–٩٩ ساعةً · ١٠٠ ساعةٍ. */
export function countHours(n: number): string {
  if (current !== 'ar') return `${n} ${n === 1 ? 'hour' : 'hours'}`;
  return arCount(n, { one: 'ساعة واحدة', two: 'ساعتان', few: 'ساعات', many: 'ساعة', hundred: 'ساعة' });
}

/** "8 connections" — in Arabic: اتصال واحد · اتصالان · ٣–١٠ اتصالات · ١١–٩٩ اتصالًا · ١٠٠ اتصالٍ. */
export function countVersions(n: number): string {
  if (current === 'ar') return arCount(n, { one: 'إصدار واحد', two: 'إصداران', few: 'إصدارات', many: 'إصدارًا', hundred: 'إصدار' });
  return `${n} ${n === 1 ? 'version' : 'versions'}`;
}
export function countConnections(n: number): string {
  if (current !== 'ar') return `${n} ${n === 1 ? 'connection' : 'connections'}`;
  return arCount(n, { one: 'اتصال واحد', two: 'اتصالان', few: 'اتصالات', many: 'اتصالًا', hundred: 'اتصال' });
}

/** "3 seconds" — in Arabic: ثانية واحدة · ثانيتان · ٣–١٠ ثوانٍ · ١١–٩٩ ثانيةً · ١٠٠ ثانيةٍ. */
export function countSeconds(n: number): string {
  if (current !== 'ar') return cjkCount(n, 'second') ?? `${n} ${n === 1 ? 'second' : 'seconds'}`;
  return arCount(n, { one: 'ثانية واحدة', two: 'ثانيتان', few: 'ثوانٍ', many: 'ثانية', hundred: 'ثانية' });
}

/** "3 items" — in Arabic: عنصر واحد · عنصران · ٣–١٠ عناصر · ١١–٩٩ عنصرًا · ١٠٠ عنصرٍ. */
export function countItems(n: number): string {
  if (current !== 'ar') return `${n} ${n === 1 ? 'item' : 'items'}`;
  return arCount(n, { one: 'عنصر واحد', two: 'عنصران', few: 'عناصر', many: 'عنصرًا', hundred: 'عنصر' });
}

/** "12 cards" — in Arabic: بطاقة واحدة · بطاقتان · ٣–١٠ بطاقات · ١١–٩٩ بطاقةً · ١٠٠ بطاقةٍ. */
export function countCards(n: number): string {
  if (current !== 'ar') return cjkCount(n, 'card') ?? `${n} ${n === 1 ? 'card' : 'cards'}`;
  return arCount(n, { one: 'بطاقة واحدة', two: 'بطاقتان', few: 'بطاقات', many: 'بطاقة', hundred: 'بطاقة' });
}

/** "1 file / 2 files" — and the Arabic rules for the counted noun (تمييز العدد):
 *  كتاب · كتابان · ٣–١٠ كتب (جمعٌ مجرور) · ١١–٩٩ كتابًا (مفردٌ منصوب) · ١٠٠ و٢٠٠… كتابٍ (مفردٌ مجرور). */
export function countBooks(n: number): string {
  if (current !== 'ar') return cjkCount(n, 'book') ?? `${n} ${n === 1 ? 'file' : 'files'}`;
  if (n === 0) return 'لا كتب';
  if (n === 1) return 'كتاب';
  if (n === 2) return 'كتابان';
  const r = n % 100;
  if (r === 0) return `${localDigits(n, 'prose')} كتاب`;
  if (r >= 3 && r <= 10) return `${localDigits(n, 'prose')} كتب`;
  if (r === 1 || r === 2) return `${localDigits(n, 'prose')} كتاب`; // مئةٌ وكتابٌ… تُرَدُّ إلى المفرد المجرور عرفًا في العرض
  return `${localDigits(n, 'prose')} كتابًا`;
}
