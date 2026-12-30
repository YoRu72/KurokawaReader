// A quote's quotation marks. A speech picked in part has lost one of its two: each mark is told an opening or a closing one by
// what stands beside it (German's “ closes, Swedish's ” does both), and one left alone is given its other. Then the quote's own
// are put round it as its language writes them, and those within it that look the same become the ones for a quote in a quote.

type Pair = [open: string, close: string];
const DOUBLE: Pair = ['“', '”'], SINGLE: Pair = ['‘', '’'], ANGLE: Pair = ['«', '»'], LOW: Pair = ['„', '“'];
/** Each language's marks: round a quote, and round a quote within it. */
const MARKS: Record<string, [own: Pair, inner: Pair]> = {
  en: [DOUBLE, SINGLE], ar: [ANGLE, DOUBLE], ja: [['「', '」'], ['『', '』']], fr: [['«\u00a0', '\u00a0»'], DOUBLE], de: [LOW, ['‚', '‘']],
  ru: [ANGLE, LOW], uk: [ANGLE, LOW], es: [ANGLE, DOUBLE], it: [ANGLE, DOUBLE], sv: [['”', '”'], ['’', '’']], fi: [['”', '”'], ['’', '’']], pl: [['„', '”'], ANGLE],
};
/** The marks of one look: a mark is never closed by one of another. */
const LOOKS = ['“”„‟"', '«»‹›', '「」', '『』', '〝〟'], look = (c = ''): number => (c ? LOOKS.findIndex((l) => l.includes(c)) : -1);
/** What each is when nothing beside it tells, and its other. */
const OPENS = '“„‟«‹「『〝', OTHER: Record<string, string> = { '”': '“', '“': '”', '„': '“', '‟': '”', '»': '«', '«': '»', '›': '‹', '‹': '›', '」': '「', '「': '」', '』': '『', '『': '』', '〟': '〝', '〝': '〟', '"': '"' };

/** A mark; `again`: a speech of several paragraphs opens each of them once more. */
interface Mark { at: number; opens: boolean; mate?: Mark; depth: number; again?: boolean }
function marksIn(s: string, byShape: boolean): Mark[] {
  const all: Mark[] = [], open: Mark[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i], p = s[i - 1] ?? '\n', n = s[i + 1] ?? '\n'; if (look(c) < 0 || (c === '"' && /\p{L}/u.test(p) && /\p{L}/u.test(n))) continue;
    const straight = c === '"', was = all[all.length - 1], before = /[\s([‘—–―-]/.test(p) || (was?.at === i - 1 && was.opens), after = /[\s.,;:!?…)\]}’—–―،؛؟-]/.test(n) || look(n) >= 0;
    const opens = straight && !i && /\s/.test(n) ? false : byShape && !straight ? OPENS.includes(c) : before !== after ? before : straight ? !open.some((m) => s[m.at] === c) : OPENS.includes(c);
    let k = open.length - 1; while (k >= 0 && look(s[open[k].at]) !== look(c)) k--;
    const m: Mark = { at: i, opens, depth: open.length }; all.push(m);
    if (opens) { if (i && p === '\n' && k >= 0) Object.assign(m, { mate: open[k], depth: open[k].depth, again: true }); else open.push(m); }
    else if (k >= 0) { m.mate = open[k]; open[k].mate = m; m.depth = k; open.length = k; }
  }
  return all;
}

/** Words that are no quote themselves (the line under it, a name) with their straight marks as they are printed. */
export function printed(text: string, lang: string): string {
  const own = (MARKS[lang] ?? (/[\u0600-\u06ff]/.test(text) ? MARKS.ar : MARKS.en))[0]; let s = text.replace(/(\p{L})'(?=\p{L})/gu, '$1’');
  for (const m of marksIn(s, false).reverse()) if (s[m.at] === '"' && m.mate) s = s.slice(0, m.at) + own[m.opens ? 0 : 1] + s.slice(m.at + 1);
  return s;
}

/** `text` with (`on`) or without quotation marks round it, and the marks it begins with: they stand out of its lines. */
export function quoted(text: string, lang: string, on: boolean): { text: string; mark: string } {
  const cjk = /[\u3040-\u30ff\u3400-\u9fff]/.test(text), [own, inner] = MARKS[lang] ?? (/[\u0600-\u06ff]/.test(text) ? MARKS.ar : MARKS.en), same = look(own[0][0]);
  let s = text.trim(), ms = marksIn(s, cjk); const cut = (a: number, z: number): void => { s = s.slice(a, z).trim(); ms = marksIn(s, cjk); }, end = (): Mark | undefined => (ms[ms.length - 1]?.at === s.length - 1 ? ms[ms.length - 1] : undefined);
  if (!cjk) s = s.replace(/(\p{L})'(?=\p{L})/gu, '$1’');
  // (The last mark of the speech before it, the first of the one after it: picked along with it.)
  while (s && ms[0]?.at === 0 && !ms[0].opens) cut(1, s.length);
  while (s && end()?.opens) cut(0, s.length - 1);
  // One left alone is given its other, at the start or at the end. (Not in the middle of another pair; and 6'2" is no speech.)
  const alone = ms.filter((m) => !m.mate && !(s[m.at] === '"' && !m.opens && /\d/.test(s[m.at - 1])) && !ms.some((o) => o.opens && !o.again && o.mate && o.at < m.at && m.at < o.mate.at));
  const other = (m: Mark): string => { const c = s[m.at]; return own[m.opens ? 0 : 1].includes(c) ? own[m.opens ? 1 : 0] : OTHER[c]; };
  if (alone.length && alone.length < 4) { s = alone.filter((m) => !m.opens).map(other).reverse().join('') + s + alone.filter((m) => m.opens).map(other).reverse().join(''); ms = marksIn(s, cjk); }
  // Those round the whole of it are taken off, single ones too where they can be nothing else; each paragraph's own is kept in mind.
  if (ms[0]?.at === 0 && ms[0].mate && ms[0].mate === end()) { for (const m of ms) if (m.again && m.mate === ms[0]) s = `${s.slice(0, m.at)}\ue000${s.slice(m.at + 1)}`; cut(1, s.length - 1); }
  else if (/^‘(?!(?:tis|twas|em|til|till|cause|n|round|bout|\d\ds?)\b)/i.test(s) && !/’(?=[\s.,;:!?)—–])/.test(s.slice(1, -1))) cut(1, s.endsWith('’') ? s.length - 1 : s.length);
  else if (/[.,!?…]’$/.test(s) && !s.includes('‘')) cut(0, s.length - 1);
  // The others: straight ones as marks are printed, those that look like the quote's own as a quote in a quote (and single ones
  // within those double: the marks take turns).
  const pairOf = (m: Mark): Pair | null => { const straight = s[m.at] === '"', l = look(s[m.at]); return !m.mate || !(straight || (on && (l === same || (m.depth > 0 && l === look(inner[0][0]))))) ? null : on === !(m.depth % 2) ? inner : own; };
  const turns = ms.map((m) => [m, pairOf(m)] as const);
  for (const [m, pair] of turns) if (m.opens && !m.again && pair === SINGLE) s = s.slice(0, m.at + 1) + s.slice(m.at + 1, m.mate!.at).replace(/(^|[\s([—–])‘((?:[^‘’]|’(?=\p{L}))*)’(?!\p{L})/gu, '$1“$2”') + s.slice(m.mate!.at);
  for (const [m, pair] of turns.reverse()) if (pair) s = m.opens ? s.slice(0, m.at) + pair[0] + s.slice(m.at + 1).replace(/^\s/, '') : s.slice(0, m.at).replace(/\s$/, '') + pair[1] + s.slice(m.at + 1);
  s = s.replace(/\ue000[\u00a0\u202f]?/g, on ? own[0] : ''); if (on && s) s = own[0] + s + own[1];
  return { text: s, mark: /^[“”„‟"«»‹›‘’‚「『〝]+\u00a0?/.exec(s)?.[0] ?? '' };
}
