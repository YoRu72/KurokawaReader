// The small words Arabic writes joined to the next one — و ف ب ك ل ال س before it, the pronouns after it — in one
// table: for the search of whole words (src/textmatch.ts: «كتاب» is a whole word in «والكتاب» and «كتابهم») and for the
// words Define tries (src/ui/lookup.ts).

/** What may stand joined before a word: a conjunction, a preposition, the article, in the order the language has them. */
const BEFORE = /^[وف]?(?:[بك]?ال|لل|[بكلس])?$/;
/** The pronouns joined after it, or the alef of «كتابًا». (Written: ه, not ة; the last ي of a pronoun is ى in Egyptian print.) */
const AFTER = /^(?:ا|هما|ها|هم|هن|ه|كما|كم|كن|ك|نا|ني|نى|ي|ى)?$/;
const MARKS = /[\u064b-\u065f\u0670\u0640\u06d6-\u06ed]/g;

/** A word of two letters with a particle or the article before it is mostly another word («له» in «الله», «أن» in «كان», «حر»
 *  in «بحر»): of the particles only these pairs, the hamza written; the article, unless one of these comes of it. */
const PAIRS = /^(?:[بكل](?:من|ما|[أإ]ن|أي|أب|أخ|أم|كل)|ب(?:لا|يد|حق|رب|دم))$/;
const NO_ARTICLE = /^(?:له|لم|هم|ه[يى]|[ذت][يى]|[اأإآ]ن)$/;
/** Nor is an alef after these a joined one: «لها», «أنا», «هما», «كما», «لما», «هنا». */
const NO_ALEF = /^(?:له|[اأ]ن|هم|كم|لم|هن|به)$/;

/** Whether `before` + `word` + `after`, one run of letters, is the word itself with nothing but these joined to it. (`word`
 *  may be a phrase: what stands before is joined to its first word, what stands after to its last.) */
export function joinsWord(before: string, word: string, after: string): boolean {
  // (The article's alef has no hamza: «ألحق» is not «حق» with one.)
  const b = before.replace(MARKS, '').replace(/ٱ/g, 'ا'), a = after.replace(MARKS, ''), words = word.replace(MARKS, '').match(/\p{L}+/gu) ?? [''];
  const w = words[0], last = words[words.length - 1];
  if (!BEFORE.test(b) || !AFTER.test(a)) return false;
  if (b && w.length < 3) { const x = b.replace(/^[وف]/, ''); if (x && !(/ل$/.test(x) && x.length > 1 ? !NO_ARTICLE.test(w) : PAIRS.test(x + w))) return false; }
  if (a === 'ا' && NO_ALEF.test(last)) return false;
  // (A word with the article takes no pronoun: «الكتابي» is another word. س stands before a verb in the present only.)
  if (a && ((words.length < 2 && /[ال]ل$/.test(b)) || /^[اٱ]ل/.test(last))) return false;
  return !b.endsWith('س') || /^[اأيتن]/.test(w);
}

/** The words to look up for a word as it stands in a text, the likeliest first: itself, then without what may be joined
 *  before it — never cut below three letters («والد», «وفاء» are words of their own, so the whole one comes first). */
export function lookupForms(word: string): string[] {
  const out = [word], w = word.replace(/^[وف]/, '');
  out.push(w);
  for (const x of [word, w]) out.push(x.replace(/^(?:[بك]?ال|لل)/, ''));
  for (const x of [word, w]) out.push(x.replace(/^[بكل]/, ''));
  return out.filter((x, i) => out.indexOf(x) === i && (!i || x.length > 2));
}
