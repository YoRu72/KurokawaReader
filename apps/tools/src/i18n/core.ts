// The strings and the language in use, the digits, sizes and plain counts: the part of i18n every start carries. Dates and
// the other counted nouns are i18n/more.ts. Everybody imports both from «i18n».
import { en, type Strings } from './en';
import { loadIcons } from '../ui/iconLoad';

export type Lang = 'en' | 'ar' | 'ja' | 'zh' | 'ko';
// (English is always here, the fallback for any string; the language in use is fetched before the first view is
// drawn, and another when chosen — not all five read at every start: a third of the startup's code.)
// (In the build each table is cut in two — scripts/build.mjs splitStrings —: what the first screen uses, here at once,
// and the rest, fetched by loadRest() before any other screen's code runs (__ktLazy, below); filled by English where the
// language has no string of its own. In the source the first part is the whole table and the rest adds nothing.)
const tables: Partial<Record<Lang, Partial<Strings>>> = { en };
const loaders: Record<Exclude<Lang, 'en'>, () => Promise<Partial<Strings>>> = {
  ar: () => import('./ar').then((m) => m.ar), ja: () => import('./ja').then((m) => m.ja), zh: () => import('./zh').then((m) => m.zh), ko: () => import('./ko').then((m) => m.ko),
};
const restLoaders: Record<Lang, () => Promise<Partial<Strings>>> = {
  en: () => import('./rest/en').then((m) => m.rest), ar: () => import('./rest/ar').then((m) => m.rest), ja: () => import('./rest/ja').then((m) => m.rest), zh: () => import('./rest/zh').then((m) => m.rest), ko: () => import('./rest/ko').then((m) => m.rest),
};
const coreHere = new Map<Lang, Promise<void>>(); const restHere = new Map<Lang, Promise<void>>(); let restWanted = false;
function fetchCore(lang: Lang): Promise<void> {
  if (tables[lang]) return Promise.resolve();
  let p = coreHere.get(lang);
  if (!p) { p = loaders[lang as Exclude<Lang, 'en'>]().then((t) => { tables[lang] = { ...t, ...tables[lang] }; }, () => { coreHere.delete(lang); /* English meanwhile */ }); coreHere.set(lang, p); }
  return p;
}
function fetchRest(lang: Lang): Promise<void> {
  let p = restHere.get(lang);
  if (!p) {
    // (After the language's first part: the rest never stands in for it.)
    p = fetchCore(lang).then(() => restLoaders[lang]()).then((more) => { if (lang === 'en') Object.assign(en, more); else tables[lang] = { ...more, ...tables[lang] }; }, () => { restHere.delete(lang); });
    restHere.set(lang, p);
  }
  return p;
}
/** The rest of the strings of the language in use (and of any chosen later) fetched: every screen but the first. */
// (The rest of the icons with them — ui/iconLoad.ts —: every screen's code that waits for the strings finds its icons too.)
export function loadRest(): Promise<void> { restWanted = true; return Promise.all([fetchRest(current), loadIcons()]).then(() => undefined); }
// (The build makes the start's every import() of another module this — scripts/build.mjs lazyAfterRest —: the rest of
// the strings first, then the module, from the folder this module's chunk shares with every other.)
const here = import.meta.url;
(globalThis as { __ktLazy?: (u: string) => Promise<unknown> }).__ktLazy = (u) => { const go = () => import(/* @vite-ignore */ new URL(u, here).href); return loadRest().then(go, go); };
/** The strings of `lang` fetched (at once when already here). */
export async function loadLang(lang: Lang): Promise<void> {
  await fetchCore(lang);
  if (restWanted) await fetchRest(lang);
}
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
  listeners.forEach((fn) => fn(current));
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
  let s = tables[current]?.[key] ?? en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, formatNumber(v));
  return s;
}

/** Numbers interpolated into strings: the digits the interface uses (0–9 unless ١٢٣ was chosen in Arabic)
 *  (strings such as file names pass through untouched). */
let plain: Intl.NumberFormat | null = null;
export function formatNumber(v: string | number): string {
  // (A number inside a sentence is prose — ١٢٣ in Arabic when «auto» is chosen —; figures that stand alone are data.)
  return typeof v === 'number' ? localDigits((plain ??= new Intl.NumberFormat('en-US', { maximumFractionDigits: 1, useGrouping: false })).format(v), 'prose') : v;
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

/** A saved visual setting (kr.visual: Settings › Digits writes it, then the page restarts), read once here so this
 *  file needs nothing of settings.ts and a list of thousands of rows parses nothing. */
const VISUAL: Record<string, string> = (() => { try { const v: unknown = JSON.parse(localStorage.getItem('kr.visual') ?? '{}'); return v && typeof v === 'object' ? (v as Record<string, string>) : {}; } catch { return {}; } })();
const visualPref = (key: string): string | undefined => VISUAL[key];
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

// (Counted «items»: every language but Arabic, whose grammar is with the other counted nouns — i18n/more.ts countItems.)
const ITEMS: Partial<Record<Lang, string>> = { ja: '件', zh: ' 项', ko: '개' };
export const itemsPlain = (n: number): string => (ITEMS[current] ? `${n}${ITEMS[current]}` : `${n} ${n === 1 ? 'item' : 'items'}`);
/** A count where the string itself names what is counted (Arabic «… · العدد: {n}», «المحدَّد: {n}»): the bare number in
 *  Arabic — never a number and a counted noun —, «3 items» elsewhere (D4b). */
export function countNum(n: number): string { return current === 'ar' ? localDigits(n) : itemsPlain(n); }
/** A count standing alone (a list's header): «العدد: 20» in Arabic, «20 items» elsewhere. */
export function countLabel(n: number): string { return current === 'ar' ? `العدد: ${localDigits(n)}` : itemsPlain(n); }

export const DATE_LOCALE: Record<Lang, string> = { ar: 'ar-SA-u-ca-gregory', en: 'en-GB', ja: 'ja-JP', zh: 'zh-CN', ko: 'ko-KR' };
/** The locale dates are written in for the current language (Arabic: with the digits the interface uses;
 *  a civil date is data, a Hijri one prose). */
export const dateLocale = (ctx: 'data' | 'prose' = 'data'): string => {
  if (getLang() !== 'ar') return DATE_LOCALE[getLang()];
  const pref = digitsPref();
  return `${DATE_LOCALE.ar}-nu-${pref === 'eastern' || (pref === 'auto' && ctx === 'prose') ? 'arab' : 'latn'}`;
};
