// The audio languages a release's text names: words and three-letter tags (ENG, ITA, LATINO, VOSTFR…), flag emoji
// and two-letter tags between separators («.EN.», «[FR]»), MULTI or DUAL for several. Each as a two-letter code; more
// than one known language makes it «multi» too. Ported from Harbor's src/lib/streams/parser/parser-language.ts (MIT).

const W: Record<string, string> = {
  ENG: 'en', ENGLISH: 'en', ITA: 'it', ITALIAN: 'it', RUS: 'ru', RUSSIAN: 'ru', HIN: 'hi', HINDI: 'hi', ESP: 'es', SPA: 'es', SPANISH: 'es',
  LAT: 'es', LATINO: 'es', LATAM: 'es', CASTELLANO: 'es', KOR: 'ko', KOREAN: 'ko', JPN: 'ja', JAPANESE: 'ja', JAP: 'ja',
  CHN: 'zh', CHI: 'zh', CHINESE: 'zh', ZHO: 'zh', MAN: 'zh', MANDARIN: 'zh', CANTONESE: 'zh', POR: 'pt', PORTUGUESE: 'pt', PTBR: 'pt', DUBLADO: 'pt',
  GER: 'de', GERMAN: 'de', DEU: 'de', FRA: 'fr', FRENCH: 'fr', FRE: 'fr', VFF: 'fr', VFQ: 'fr', VOSTFR: 'fr', TUR: 'tr', TURKISH: 'tr',
  ARA: 'ar', ARABIC: 'ar', TAM: 'ta', TAMIL: 'ta', TEL: 'te', TELUGU: 'te', CES: 'cs', CZECH: 'cs', CZE: 'cs', DAN: 'da', DANISH: 'da',
  FIN: 'fi', FINNISH: 'fi', HEB: 'he', HEBREW: 'he', HUN: 'hu', HUNGARIAN: 'hu', NLD: 'nl', DUTCH: 'nl', DUT: 'nl', NOR: 'no', NORWEGIAN: 'no',
  POL: 'pl', POLISH: 'pl', RON: 'ro', ROMANIAN: 'ro', ROM: 'ro', SWE: 'sv', SWEDISH: 'sv', THA: 'th', THAI: 'th', UKR: 'uk', UKRAINIAN: 'uk',
  VIE: 'vi', VIETNAMESE: 'vi',
};
const WORD_RX = /\b(ENG(?:LISH)?|ITA(?:LIAN)?|RUS(?:SIAN)?|HIN(?:DI)?|ESP|SPA(?:NISH)?|LAT(?:INO|AM)?|CASTELLANO|KOR(?:EAN)?|JPN|JAPANESE|JAP|CHN|CHI(?:NESE)?|ZHO|MAN(?:DARIN)?|CANTONESE|POR(?:TUGUESE)?|PTBR|DUBLADO|GER(?:MAN)?|DEU|FRA|FRENCH|FRE|VFF|VFQ|VOSTFR|TUR(?:KISH)?|ARA(?:BIC)?|TAM(?:IL)?|TEL(?:UGU)?|CES|CZECH|CZE|DAN(?:ISH)?|FIN(?:NISH)?|HEB(?:REW)?|HUN(?:GARIAN)?|NLD|DUTCH|DUT|NOR(?:WEGIAN)?|POL(?:ISH)?|RON|ROM|ROMANIAN|SWE(?:DISH)?|THA|THAI|UKR(?:AINIAN)?|VIE(?:TNAMESE)?|MULTI|DUAL)\b/gi;
// (Countries: a flag's two letters, and a two-letter tag between separators.)
const C: Record<string, string> = {
  US: 'en', GB: 'en', CA: 'en', AU: 'en', NZ: 'en', IE: 'en', EN: 'en', ES: 'es', MX: 'es', AR: 'es', CO: 'es', PE: 'es', CL: 'es', IT: 'it', DE: 'de', AT: 'de', CH: 'de',
  FR: 'fr', BE: 'fr', LU: 'fr', JP: 'ja', JA: 'ja', KR: 'ko', KP: 'ko', KO: 'ko', CN: 'zh', HK: 'zh', TW: 'zh', SG: 'zh', ZH: 'zh', PT: 'pt', BR: 'pt', RU: 'ru', BY: 'ru',
  IN: 'hi', PK: 'hi', HI: 'hi', SA: 'ar', AE: 'ar', EG: 'ar', IQ: 'ar', JO: 'ar', KW: 'ar', LB: 'ar', MA: 'ar', QA: 'ar', SY: 'ar', TN: 'ar', IL: 'he', HE: 'he',
  TR: 'tr', NL: 'nl', NO: 'no', PL: 'pl', RO: 'ro', MD: 'ro', SE: 'sv', SV: 'sv', DK: 'da', DA: 'da', FI: 'fi', CZ: 'cs', CS: 'cs', HU: 'hu', TH: 'th', UA: 'uk', UK: 'uk',
  VN: 'vi', VI: 'vi', GR: 'el', ID: 'id', MY: 'ms', PH: 'tl', IR: 'fa', FA: 'fa',
};
// (A flag in the tag list only when it is one, so a page's «AR» for Argentina is Spanish, as Harbor reads it; the
// two-letter tags read «AR» as Arabic, as Harbor's table does.)
const PAIR_AR = 'ar';
const FLAG_RX = /[\u{1F1E6}-\u{1F1FF}][\u{1F1E6}-\u{1F1FF}]/gu;
const PAIR_RX = /(?:^|[.\-_\s[(])(EN|FR|ES|IT|DE|PT|RU|JA|JP|KO|KR|ZH|CN|HI|AR|TR|NL|PL|RO|SV|SE|DA|FI|CS|CZ|HU|TH|UK|UA|VI|GB|US|MX|BR|CA|AU|NZ|TW|HK|IL|HE|SA|AE|EG|GR|ID|MY|PH|IR|FA)(?=[.\-_\s\])]|$)/g;

/** The audio languages a text names, two-letter codes; «multi» first when there are several (or MULTI/DUAL). */
export function audioLangsOf(text: string): string[] {
  const out = new Set<string>(); let multi = false;
  // (A short tag only as release names write it, upper case: «Man», «Dan», «Fin», «Dual» in a title are words of it, not
  // Mandarin, Danish, Finnish; the whole words — English, Italian — in any case.)
  for (const raw of text.match(WORD_RX) ?? []) { if (raw.length < 5 && raw !== raw.toUpperCase()) continue; const u = raw.toUpperCase(); if (u === 'MULTI' || u === 'DUAL') multi = true; else if (W[u]) out.add(W[u]); }
  for (const f of text.match(FLAG_RX) ?? []) { const a = f.codePointAt(0)!; const b = f.codePointAt(2)!; const l = C[String.fromCharCode(a - 0x1f1e6 + 65, b - 0x1f1e6 + 65)]; if (l) out.add(l); }
  PAIR_RX.lastIndex = 0; let m: RegExpExecArray | null;
  while ((m = PAIR_RX.exec(text))) { const k = m[1].toUpperCase(); const l = k === 'AR' ? PAIR_AR : C[k]; if (l) out.add(l); }
  const known = [...out];
  return known.length > 1 ? ['multi', ...known] : known.length ? known : multi ? ['multi'] : [];
}
