// Dates and counted nouns, each language's way, and small questions about a text or the device: the part of i18n no first
// screen needs. Imported through «i18n» (i18n/index.ts).
import { t, getLang, localDigits, dateLocale, digitsPref, itemsPlain, DATE_LOCALE } from './core';

/** The calendar dates are written in (read from the saved settings, so this file needs nothing of settings.ts). */
export function calendarPref(): 'gregory' | 'hijri' | 'both' {
  try { const v = (JSON.parse(localStorage.getItem('kr.visual') ?? '{}') as { calendar?: string }).calendar; return v === 'hijri' || v === 'both' ? v : 'gregory'; } catch { return 'gregory'; }
}
// (A date formatter is costly to make — a list of thousands of files made one per row —: each kind made once per
// locale and kept.)
const dtfs = new Map<string, Intl.DateTimeFormat>();
const MEDIUM: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }; const SHORT_THIS_YEAR: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }; const SHORT_OTHER_YEAR: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'numeric', year: '2-digit' };
function dtf(locale: string, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const k = `${locale}|${JSON.stringify(opts)}`; let f = dtfs.get(k);
  if (!f) { if (dtfs.size > 64) dtfs.clear(); f = new Intl.DateTimeFormat(locale, opts); dtfs.set(k, f); }
  return f;
}
/** A date in the Hijri (Umm al-Qura) calendar, in the current language. */
export function formatHijri(d: Date, opts: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }): string {
  const base = dateLocale().split('-u-')[0];
  const nu = getLang() === 'ar' ? (digitsPref() === 'western' ? '-nu-latn' : '-nu-arab') : '';
  return dtf(`${base}-u-ca-islamic-umalqura${nu}`, opts).format(d);
}
/** A date kept short (a grid's narrow cells): the day and month this year, with a two-digit year before. */
export function formatDateShort(ts: number | undefined): string {
  if (!ts) return ''; if (calendarPref() !== 'gregory') return formatDate(ts);
  const d = new Date(ts); const same = d.getFullYear() === new Date().getFullYear();
  return dtf(dateLocale(), same ? SHORT_THIS_YEAR : SHORT_OTHER_YEAR).format(d);
}
/** A list row's date: today the time, else the short date (this year: day and month). */
export function formatRowDate(ts: number | undefined): string {
  if (!ts) return ''; const d = new Date(ts), n = new Date();
  return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate() ? dtf(dateLocale(), { hour: '2-digit', minute: '2-digit' }).format(d) : d.getFullYear() === n.getFullYear() || calendarPref() !== 'gregory' ? formatDateShort(ts) : dtf(dateLocale(), { year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
export function formatDate(ts: number | undefined): string {
  if (!ts) return '';
  const civil = dtf(dateLocale(), MEDIUM).format(new Date(ts));
  const cal = calendarPref();
  if (cal === 'gregory') return civil;
  const hijri = formatHijri(new Date(ts));
  return cal === 'hijri' ? hijri : `${hijri} · ${civil}`;
}

/** Heuristic: does this text read right-to-left? */
export function isRtlText(text: string): boolean {
  const sample = text.slice(0, 400);
  const rtl = (sample.match(/[֐-ࣿיִ-﷿ﹰ-﻿]/g) ?? []).length;
  const ltr = (sample.match(/[A-Za-zÀ-ɏ]/g) ?? []).length;
  return rtl > ltr;
}

/** Touch-first device (phone/tablet) — hides keyboard-only hints. */
export function isTouchDevice(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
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
const CJK_COUNT: Record<string, Record<'file' | 'minute' | 'second' | 'item' | 'episode' | 'connection' | 'peer' | 'result' | 'addon' | 'video' | 'source' | 'folder', string>> = {
  ja: { file: '{n}個のファイル', minute: '{n}分', second: '{n}秒', item: '{n}件', episode: '{n}話', connection: '{n}接続', peer: '{n}ピア', result: '{n}件', addon: '{n}個のアドオン', video: '{n}本の動画', source: '{n}件のソース', folder: '{n}個のフォルダー' },
  zh: { file: '{n} 个文件', minute: '{n} 分钟', second: '{n} 秒', item: '{n} 项', episode: '{n} 集', connection: '{n} 个连接', peer: '{n} 个节点', result: '{n} 个结果', addon: '{n} 个附加组件', video: '{n} 个视频', source: '{n} 个来源', folder: '{n} 个文件夹' },
  ko: { file: '파일 {n}개', minute: '{n}분', second: '{n}초', item: '{n}개', episode: '{n}화', connection: '연결 {n}개', peer: '피어 {n}개', result: '결과 {n}개', addon: '부가 기능 {n}개', video: '동영상 {n}개', source: '소스 {n}개', folder: '폴더 {n}개' },
};
const cjkCount = (n: number, what: keyof (typeof CJK_COUNT)['ja']): string | null => (CJK_COUNT[getLang()] ? CJK_COUNT[getLang()][what].replace('{n}', String(n)) : null);
const enCount = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** Counted nouns, each language's way: Arabic by its grammar (ملف، ملفان، ٣–١٠ ملفات، ١١+ ملفًا، ١٠٠ ملفٍ), CJK with
 *  their counters, English with its plural. */
export function countFiles(n: number): string {
  if (getLang() === 'ar') return arCount(n, { one: 'ملف واحد', two: 'ملفان', few: 'ملفات', many: 'ملفًا', hundred: 'ملف' });
  return cjkCount(n, 'file') ?? enCount(n, 'file', 'files');
}
export function countItems(n: number): string {
  if (getLang() === 'ar') return arCount(n, { one: 'عنصر واحد', two: 'عنصران', few: 'عناصر', many: 'عنصرًا', hundred: 'عنصر' });
  return itemsPlain(n);
}
export function countFolders(n: number): string {
  if (getLang() === 'ar') return arCount(n, { one: 'مجلد واحد', two: 'مجلدان', few: 'مجلدات', many: 'مجلدًا', hundred: 'مجلد' });
  return cjkCount(n, 'folder') ?? enCount(n, 'folder', 'folders');
}
export function countEpisodes(n: number): string {
  if (getLang() === 'ar') return arCount(n, { one: 'حلقة واحدة', two: 'حلقتان', few: 'حلقات', many: 'حلقة', hundred: 'حلقة' });
  return cjkCount(n, 'episode') ?? enCount(n, 'episode', 'episodes');
}
export function countConnections(n: number): string {
  if (getLang() === 'ar') return arCount(n, { one: 'اتصال واحد', two: 'اتصالان', few: 'اتصالات', many: 'اتصالًا', hundred: 'اتصال' });
  return cjkCount(n, 'connection') ?? enCount(n, 'connection', 'connections');
}
export function countVersions(n: number): string {
  if (getLang() === 'ar') return arCount(n, { one: 'إصدار واحد', two: 'إصداران', few: 'إصدارات', many: 'إصدارًا', hundred: 'إصدار' });
  return cjkCount(n, 'item') ?? enCount(n, 'version', 'versions');
}
export function countSegments(n: number): string {
  if (getLang() === 'ar') return arCount(n, { one: 'مقطع واحد', two: 'مقطعان', few: 'مقاطع', many: 'مقطعًا', hundred: 'مقطع' });
  if (getLang() === 'en') return enCount(n, 'segment', 'segments');
  return t('segmentsN', { n: localDigits(n) });
}
export function countPeers(n: number): string {
  if (getLang() === 'ar') return arCount(n, { one: 'قرين واحد', two: 'قرينان', few: 'أقران', many: 'قرينًا', hundred: 'قرين' });
  return cjkCount(n, 'peer') ?? enCount(n, 'peer', 'peers');
}
export function countResults(n: number): string {
  if (getLang() === 'ar') return arCount(n, { one: 'نتيجة واحدة', two: 'نتيجتان', few: 'نتائج', many: 'نتيجة', hundred: 'نتيجة' });
  return cjkCount(n, 'result') ?? enCount(n, 'result', 'results');
}
export function countAddons(n: number): string {
  if (getLang() === 'ar') return arCount(n, { one: 'إضافة واحدة', two: 'إضافتان', few: 'إضافات', many: 'إضافة', hundred: 'إضافة' });
  return cjkCount(n, 'addon') ?? enCount(n, 'add-on', 'add-ons');
}
export function countSources(n: number): string {
  if (getLang() === 'ar') return arCount(n, { one: 'مصدر واحد', two: 'مصدران', few: 'مصادر', many: 'مصدرًا', hundred: 'مصدر' });
  return cjkCount(n, 'source') ?? enCount(n, 'source', 'sources');
}
export function countVideos(n: number): string {
  if (getLang() === 'ar') return arCount(n, { one: 'فيديو واحد', two: 'فيديوهان', few: 'فيديوهات', many: 'فيديو', hundred: 'فيديو' });
  return cjkCount(n, 'video') ?? enCount(n, 'video', 'videos');
}
export function countDays(n: number): string {
  if (getLang() === 'ar') return arCount(n, { one: 'يوم واحد', two: 'يومان', few: 'أيام', many: 'يومًا', hundred: 'يوم' });
  return enCount(n, 'day', 'days');
}
export function countHours(n: number): string {
  if (getLang() === 'ar') return arCount(n, { one: 'ساعة واحدة', two: 'ساعتان', few: 'ساعات', many: 'ساعة', hundred: 'ساعة' });
  return enCount(n, 'hour', 'hours');
}
export function countMinutes(n: number): string {
  if (getLang() === 'ar') return arCount(n, { one: 'دقيقة واحدة', two: 'دقيقتان', few: 'دقائق', many: 'دقيقة', hundred: 'دقيقة' });
  return cjkCount(n, 'minute') ?? enCount(n, 'minute', 'minutes');
}
export function countSeconds(n: number): string {
  if (getLang() === 'ar') return arCount(n, { one: 'ثانية واحدة', two: 'ثانيتان', few: 'ثوانٍ', many: 'ثانية', hundred: 'ثانية' });
  return cjkCount(n, 'second') ?? enCount(n, 'second', 'seconds');
}
