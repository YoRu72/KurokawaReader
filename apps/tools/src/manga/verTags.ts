// What a version of a chapter or of a work is, as small tags in the look of the streams' tags: uncensored, coloured,
// official, digital, a volume's scan, raw … Read only from what the extension itself writes, in the languages extensions
// write in; nothing is guessed. What stands beside a chapter is read by releaseMarks.ts and titles.ts; here is what the
// entry says of all it holds («One-Punch Man (Uncensored)»), and which of it all is shown. A version is never another
// work: it is one of the ways to read the same one.
import { fold } from '../util/arNorm';
import { adultOn } from './policy';
import type { Mark } from './releaseMarks';
import type { EditionId } from './types';

export const VER_TAGS = ['uncensored', 'censored', 'colour', 'fan-colour', 'official', 'fan', 'machine', 'digital', 'volume', 'raw', 'other', 'paid'] as const;
export type VerTag = typeof VER_TAGS[number];

const words = (s: string): string => fold(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const all = (s: string): Set<string> => new Set(s.split('|').map(words));
const SAYS: Partial<Record<VerTag, Set<string>>> = {
  uncensored: all('uncensored|decensored|un-censored|de-censored|uncen|無修正|无修正|無碼|无码|무수정|노모|sin censura|sem censura|non censuré|non censurato|unzensiert|sansürsüz|без цензуры|غير محجوب|غير محجوبة|بدون حجب|بدون رقابة|بلا رقابة|غير مراقب|غير مراقبة'),
  censored: all('censored|有碼|有码|修正|修正版|con censura|censurado|censuré|zensiert|sansürlü|с цензурой|محجوب|محجوبة'),
  colour: all('colored|coloured|color|colour|full color|full colour|official colored|official coloured|カラー|カラー版|フルカラー|フルカラー版|彩色|彩色版|全彩|全彩版|컬러|컬러판|풀컬러|a color|a todo color|colorido|coloré|en couleur|farbe|farbig|renkli|berwarna|цветная|цветной|в цвете|ملون|ملونة|بالألوان'),
  'fan-colour': all('fan colored|fan coloured|fan color|fan colour|fan colored version'),
  official: all('official|officiel|officielle|oficial|ufficiale|offiziell|offizielle|resmi|официальный|официальная|официально|公式|官方|正版|공식|정식|رسمي|رسمية|الرسمية'),
  digital: all('digital|digital hd|dl版|電子版|电子版|デジタル版|디지털|디지털판|цифровая|цифровая версия|numérique|رقمي|رقمية'),
  volume: all('volume|volumes|volume scan|vol scan|volume rip|volume ver|vol ver|tankobon|tankoubon|tank|単行本|单行本|單行本|単行本版|단행본|tomo|tome|том|из тома|مجلد|نسخة المجلد'),
  raw: all('raw|raws|生肉|未翻訳|未翻译|원본|crudo|bruto|خام'),
};
const FILLER = all('version|ver|edition|scan|scans|release|chapter|chapters|by|the|版|نسخة|النسخة|versión|versão|edición|edição|версия|издание|sürüm');
const BRACKETED = /[([{｛【（［]([^()[\]{}｛｝【】（）［］]*)[)\]}｝】）］]/g;

const said = (phrase: string): VerTag | null => {
  const f = words(phrase); if (!f) return null; const bare = f.split(' ').filter((w) => !FILLER.has(w)).join(' ');
  for (const k of VER_TAGS) if (SAYS[k]?.has(f) || (bare && SAYS[k]?.has(bare))) return k; return null;
};
/** The tags a name carries in its brackets; an entry's name after its last dash too («Black Jack - Official»: a chapter
 *  may really be called «Colour», so not there). */
export function nameTags(name: string | undefined, entry = false): VerTag[] {
  if (!name) return []; const out: VerTag[] = []; const add = (s: string): void => { for (const x of s.split(/[,/|·・+]| - /)) { const k = said(x); if (k && !out.includes(k)) out.push(k); } };
  for (const m of name.matchAll(BRACKETED)) add(m[1]); const tail = entry ? /\s[-–—]\s*([^-–—]+)$/.exec(name.replace(BRACKETED, ' ').trim()) : null; if (tail) add(tail[1]); return out;
}
/** What an entry's name says of everything in it, for the uploads' marks (chapterFeed.ts). */
export const entryMarks = (title: string | undefined): Mark[] => nameTags(title, true).filter((k): k is VerTag & Mark => k === 'uncensored' || k === 'censored' || k === 'official' || k === 'digital' || k === 'volume' || k === 'raw');

export interface Version { edition: EditionId; marks?: readonly Mark[]; /** Somebody is named as having made it. */ groups?: readonly string[]; title?: string; open?: boolean }
/** The tags of one version, in a fixed order. `beside`: some version next to it is the official one, so a group's own
 *  translation is worth telling from it. What was cut out or left in is only said while 18+ is switched on. */
export function versionTags(v: Version, o: { beside?: boolean } = {}): VerTag[] {
  const has = new Set<VerTag>(nameTags(v.title)); for (const m of v.marks ?? []) if (m === 'publisher') has.add('official'); else if (m !== 'paid' || v.open !== false) has.add(m);
  has.delete('colour'); has.delete('fan-colour'); if (v.edition === 'colour' || v.edition === 'fan-colour') has.add(v.edition);
  if (has.has('uncensored')) has.delete('censored'); if (v.edition === 'other' && !has.size) has.add('other');
  if (o.beside && v.groups?.length && !has.has('official') && !has.has('machine') && !has.has('raw')) has.add('fan');
  if (!adultOn()) { has.delete('uncensored'); has.delete('censored'); } return VER_TAGS.filter((k) => has.has(k));
}
