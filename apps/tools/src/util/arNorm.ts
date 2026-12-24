// Words folded for searching, so a filter finds what a person means however it was typed or stored: letter case,
// Latin accents, the Arabic vowel marks and the long-stroke (tatweel), the forms of alef / hamza / yaa / taa marbuta,
// the yeh and kaf of a Persian keyboard, the Arabic-Indic digits (٣ finds 3), the invisible direction and zero-width
// marks that pasted or file-name text carries, wide (full-width) letters and runs of spaces. Kana voicing marks and
// Hangul are left whole. The file index (core/kt-core/src/fileindex/fold.rs) and KtFileWalk.fold follow the same rule.
const INVISIBLE = /[­؜​-‏‪-‮⁠-⁤⁦-⁩﻿]/g;
const LATIN_MARKS = /[̀-ͯ]/g;
// (The harakat, the Quranic marks, the dagger alef and the hamza / madda marks NFD splits off أ إ آ ؤ ئ; tatweel.)
const ARABIC_MARKS = /[ؐ-ًؚ-ٰٟۖ-ۜ۟-۪ۨ-ۭـ]/g;
const ARABIC_DIGITS = /[٠-٩۰-۹]/g;
const ARABIC = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;

const PLAIN = /^[\x20-\x7e]*$/;

export const hasArabic = (s: string): boolean => ARABIC.test(s);

/** `s` folded for matching (see above); the same text always folds the same way. */
export function fold(s: string): string {
  if (PLAIN.test(s)) return s.replace(/\s+/g, ' ').toLowerCase().trim(); // (Nothing below touches such a text.)
  return s.normalize('NFKC').replace(INVISIBLE, '').normalize('NFD').replace(LATIN_MARKS, '').replace(ARABIC_MARKS, '').normalize('NFC')
    .replace(/[ٱٲٳٵ]/g, 'ا').replace(/ة/g, 'ه').replace(/[ى\u06CC]/g, 'ي').replace(/\u06A9/g, 'ك')
    .replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(ARABIC_DIGITS, (d) => String(d.charCodeAt(0) & 0xf))
    .replace(/\s+/g, ' ').toLowerCase().trim();
}

/** Whether `hay` holds `needle`, both folded. `needle` may be folded already (folding is idempotent). */
export const foldIncludes = (hay: string, needle: string): boolean => !needle || fold(hay).includes(fold(needle));
