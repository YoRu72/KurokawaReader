// Lines for the hard of hearing taken out (S3, «Hide sound descriptions»): [music], (DOOR SLAMS), «JOHN:» and the
// lines left empty. Never on forced or foreign-only tracks (signs only), nor on a language in a non-Latin script —
// Arabic, Hebrew, Cyrillic, CJK… — where brackets and colons are ordinary text. Pure (tests/subsdh.cjs).
const NON_LATIN = /[Ѐ-ӿ֐-׿؀-ۿ܀-ݏऀ-ॿ฀-๿Ͱ-Ͽ぀-ヿ㐀-䶿一-鿿가-힯]/;
const NON_LATIN_LANGS = new Set(['ar', 'arb', 'ara', 'he', 'heb', 'iw', 'fa', 'per', 'fas', 'ur', 'urd', 'ru', 'rus', 'uk', 'ukr', 'bg', 'bul', 'sr', 'srp', 'mk', 'mkd', 'be', 'bel', 'el', 'gre', 'ell', 'hy', 'hye', 'ka', 'kat', 'th', 'tha', 'km', 'khm', 'lo', 'lao', 'ja', 'jpn', 'zh', 'zho', 'chi', 'yue', 'ko', 'kor', 'hi', 'hin', 'bn', 'ben', 'ta', 'tam', 'te', 'tel', 'ml', 'mal', 'kn', 'kan', 'mr', 'mar', 'gu', 'guj', 'pa', 'pan', 'si', 'sin', 'am', 'amh', 'yi', 'yid']);

export function sdhSafeForLanguage(lang: string | null | undefined): boolean {
  if (!lang) return true;
  return !NON_LATIN_LANGS.has(lang.trim().toLowerCase().split(/[-_]/)[0]);
}
/** Forced and foreign-only tracks are all signs and labels: never filtered. */
export function sdhFilterAllowed(track: { forced?: boolean; foreignOnly?: boolean; lang?: string | null } | null | undefined): boolean {
  return !track?.forced && !track?.foreignOnly && sdhSafeForLanguage(track?.lang);
}
const SPEAKER_LABEL = /^(-[ \t]+)?([A-Z0-9][A-Z0-9 \t.'’&#/-]{0,39}):[ \t]*/;
const SQUARE = /\[[^[\]]*\]/g;
const NOTHING_LEFT = /^[-\s–—]*$/;
const EDGE_ROUND = /^([\s♪♫-]*)(\([^()]*\))|(\([^()]*\))([\s♪♫-]*)$/g;
function stripSpeakerLabel(line: string): string {
  const m = SPEAKER_LABEL.exec(line); if (!m || !/[A-Z]/.test(m[2])) return line;
  return (m[1] ?? '') + line.slice(m[0].length);
}
function stripEnclosures(line: string): string {
  return line.replace(SQUARE, '').replace(EDGE_ROUND, (whole: string, lead?: string, head?: string, tail?: string, trail?: string) => {
    const inner = (head ?? tail ?? '').slice(1, -1); if (!/[A-Z]/.test(inner) || /[a-z]/.test(inner)) return whole;
    return (lead ?? '') + (trail ?? '');
  });
}
/** The text without its sound descriptions and speaker labels; a line in a non-Latin script is kept as it is. */
export function stripSdhText(text: string): string {
  if (!text) return text; const kept: string[] = [];
  for (const raw of text.split('\n')) {
    if (NON_LATIN.test(raw)) { kept.push(raw); continue; }
    const line = stripSpeakerLabel(stripEnclosures(raw).trimStart()).replace(/[ \t]+/g, ' ').trim();
    if (NOTHING_LEFT.test(line)) continue; kept.push(line);
  }
  return kept.join('\n');
}
/** A drawn cue's text (with its <b>/<i>/<u>): each line kept whole, italics and all, unless something was taken out
 *  of it. */
export function stripSdhCue(text: string): string {
  const out: string[] = [];
  for (const line of text.split('\n')) { const bare = line.replace(/<\/?[biu]>/gi, ''); const s = stripSdhText(bare); if (s === bare) out.push(line); else if (s) out.push(s); }
  return out.join('\n');
}
/** Whether a track looks like one made for the hard of hearing (its title or file name says so). */
export const isSdhTrack = (t: { name?: string; title?: string }): boolean => /\b(sdh|cc|hi|hearing[ -]impaired)\b/i.test(`${t.title ?? ''} ${t.name ?? ''}`);
