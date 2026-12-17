// The text encodings a subtitle file can be read with, as REX Player lists them (SubtitleEncodingUtils.ENCODINGS): the
// automatic guess, UTF-8, each region's Windows and ISO sets, KOI8-R, the Chinese, Japanese and Korean ones, Thai and
// Vietnamese. The browser's TextDecoder and mpv's sub-codepage both take every name here. Pure (tests/rexsubs.cjs).
export type EncRegion = 'subCpArabic' | 'subCpCentralEu' | 'subCpCyrillic' | 'subCpRussian' | 'subCpWestern' | 'subCpGreek' | 'subCpHebrew' | 'subCpTurkish' | 'subCpChineseS' | 'subCpChineseT' | 'subCpJapanese' | 'subCpKorean' | 'subCpThai' | 'subCpVietnamese';
/** [the encoding's name for TextDecoder and mpv, how it is shown, its region's string key]. */
export const SUB_ENCODINGS: [string, string, EncRegion | null][] = [
  ['utf-8', 'UTF-8', null],
  ['windows-1256', 'Windows-1256', 'subCpArabic'], ['iso-8859-6', 'ISO-8859-6', 'subCpArabic'],
  ['windows-1250', 'Windows-1250', 'subCpCentralEu'], ['iso-8859-2', 'ISO-8859-2', 'subCpCentralEu'],
  ['windows-1251', 'Windows-1251', 'subCpCyrillic'], ['iso-8859-5', 'ISO-8859-5', 'subCpCyrillic'], ['koi8-r', 'KOI8-R', 'subCpRussian'],
  ['windows-1252', 'Windows-1252', 'subCpWestern'], ['iso-8859-1', 'ISO-8859-1', 'subCpWestern'],
  ['windows-1253', 'Windows-1253', 'subCpGreek'], ['iso-8859-7', 'ISO-8859-7', 'subCpGreek'],
  ['windows-1255', 'Windows-1255', 'subCpHebrew'], ['iso-8859-8', 'ISO-8859-8', 'subCpHebrew'],
  ['windows-1254', 'Windows-1254', 'subCpTurkish'], ['iso-8859-9', 'ISO-8859-9', 'subCpTurkish'],
  ['gb18030', 'GB18030', 'subCpChineseS'], ['big5', 'Big5', 'subCpChineseT'],
  ['shift_jis', 'Shift_JIS', 'subCpJapanese'], ['euc-jp', 'EUC-JP', 'subCpJapanese'], ['euc-kr', 'EUC-KR', 'subCpKorean'],
  ['windows-874', 'Windows-874', 'subCpThai'], ['tis-620', 'TIS-620', 'subCpThai'],
  ['windows-1258', 'Windows-1258', 'subCpVietnamese'],
];
/** The choices of an encoding picker: «Automatic» first, then each with its region in the reader's language; an
 *  encoding saved before that is no longer listed (GBK) kept as it is, so the picker still shows it. */
export function encodingOptions(tr: (k: EncRegion | 'subCodepageAuto') => string, cur = ''): [string, string][] {
  const out: [string, string][] = [['', tr('subCodepageAuto')], ...SUB_ENCODINGS.map(([v, name, r]): [string, string] => [v, r ? `${name} (${tr(r)})` : name])];
  if (cur && !out.some(([v]) => v === cur)) out.push([cur, cur.toUpperCase()]);
  return out;
}
