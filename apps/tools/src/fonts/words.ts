// The Fonts page's words for what a font is: its kind, weights, scripts, licence, where it is.
import { t, localDigits, formatBytes, dateLocale, getLang } from '../i18n';
import type { AnyKind, Hand } from '../../../../shared/font-ts/kind';
import type { ScriptName } from '../../../../shared/font-ts/facts';
import type { ShelfPlace } from '../player/fontNet/shelf';
import { kindOf, type Family } from './families';

const KIND = { naskh: 'fpKNaskh', kufi: 'fpKKufi', ruqaa: 'fpKRuqaa', diwani: 'fpKDiwani', thuluth: 'fpKThuluth', nastaliq: 'fpKNastaliq', hand: 'fpKHand', modern: 'fpKModern', display: 'fpKTitles', sans: 'fpKClean', serif: 'fpKSerif', mono: 'fpKMono', gothic: 'fpKGothic', mincho: 'fpKMincho', round: 'fpKRound', brush: 'fpKBrush' } as const;
export const kindWord = (k: AnyKind): string => t(KIND[k]);
const names = new Map<string, Intl.DisplayNames | null>();
const said = (type: 'script' | 'language', code: string): string => { const l = getLang(); const k = `${l}|${type}`; if (!names.has(k)) { let d: Intl.DisplayNames | null = null; try { d = new Intl.DisplayNames([l], { type }); } catch { /* an old web view */ } names.set(k, d); } try { return names.get(k)?.of(code) ?? code; } catch { return code; } };
const SCRIPT: Partial<Record<ScriptName, string>> = { cyrillic: 'ru', greek: 'el', hebrew: 'he', thai: 'th', devanagari: 'hi', kana: 'ja', han: 'zh', hangul: 'ko', vietnamese: 'vi', armenian: 'hy', georgian: 'ka', bengali: 'bn', tamil: 'ta' };
/** A script by the name readers know it by: that of its best-known language where there is one of its own. */
export const scriptWord = (s: ScriptName): string => (s === 'arabic' ? t('fnForArabic') : s === 'latin' ? t('fnForLatin') : s === 'cyrillic' ? t('fnForCyrillic') : s === 'devanagari' ? said('script', 'Deva') : said('language', SCRIPT[s] ?? 'en'));
export const handWord = (h: Hand): string => (h === 'arabic' ? t('fnForArabic') : h === 'latin' ? t('fnForLatin') : t('fpCjk'));
const WEIGHT: [number, 'fpW100' | 'fpW200' | 'fpW300' | 'fpW400' | 'fpW500' | 'fpW600' | 'fpW700' | 'fpW800' | 'fpW900'][] = [[100, 'fpW100'], [200, 'fpW200'], [300, 'fpW300'], [400, 'fpW400'], [500, 'fpW500'], [600, 'fpW600'], [700, 'fpW700'], [800, 'fpW800'], [900, 'fpW900']];
export const weightWord = (w: number): string => t([...WEIGHT].sort((a, b) => Math.abs(a[0] - w) - Math.abs(b[0] - w))[0][1]);
export const PLACE = { fetched: ['download', 'fpFetched'], added: ['plus', 'fpAdded'], folder: ['folder', 'fpInFolder'], computer: ['tv', 'fontsAtComputer'] } as const;
export const placeWord = (p: ShelfPlace): string => t(PLACE[p][1]);
export const licenceWord = (k: string): string => t(k === 'open' ? 'fpLicOpen' : k === 'free' ? 'fpLicFree' : k === 'personal' ? 'fpLicPersonal' : k === 'paid' ? 'fpLicPaid' : 'fpLicUnknown');
export const weightsWord = (n: number): string => (n > 1 ? t('fpWeightsN', { n: localDigits(n) }) : '');
export const num = (n: number): string => localDigits(n);
/** The small line of a family: its kind, how many weights, its size. */
export function metaLine(f: Family): string { const k = kindOf(f, getLang() === 'ar' ? 'arabic' : 'latin'); return [k ? kindWord(k.kind) : '', f.variable ? t('fpVariable') : weightsWord(f.weights.length), formatBytes(f.size)].filter(Boolean).join(' · '); }
export const dayWord = (ms: number): string => new Date(ms).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
