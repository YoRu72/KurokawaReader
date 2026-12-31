// Quote pictures: the words made ready — quotation marks as their language writes them, the lines under them —, set, and
// printed on the old page (paper.ts). The browser itself breaks the lines, in a box out of sight: it knows how in every script.
import { isRtlText } from '../i18n';
import { ensureFont } from '../slim';
import type { FontScript } from '../fonts';
import { PARTS, bring, choiceOf, measure, type Choice, type Fonts, type PartName } from './faces';
import { printed, quoted } from './marks';
import { canvas, page } from './paper';

/** The picture's size, in px: 1403 × 2000, the old page's own (a longer passage has a taller page). */
export const WIDE = 1403;
/** The width of the small one shown first, while the page is painted. */
export const SMALL = 480;
const TALL = 2000 / WIDE;
/** The words' box, as on the pages the picture is made after, to the pixel or two: as far in from either side (in `u`, thousandths of the
 *  width), where no line goes past it; the quote's last line ends at `foot` of the height, its lines rise from there and what is under it
 *  goes down. Of more lines than theirs, it rises no higher than `top`, but where all of it needs that to stand about `middle`; `ends`: the
 *  least left above and below. A quote whose lines leave it room stands a little in (`inset`). */
const ROOM = { side: 162, inset: 24, foot: 0.445, top: 0.313, middle: 0.481, ends: 0.13 };
const INK = '#030304';
/** How a part of the words is set: its size in `u` at the largest, its lines' distance in sizes; for Latin letters only,
 *  slanted, in small capitals, `ink`: how far it spreads round them (in `u`), and `swash`: the first capital with a flourish. (`other`:
 *  the size and the distance in the other scripts, where they are not the same.) */
interface Face { latin: string; arabic: string; size: number; other?: [size: number, leading: number]; leading: number; italic?: boolean; caps?: boolean; ink?: number; swash?: boolean }
const QUOTE: Face = { latin: "'EB Garamond'", arabic: "'Uthman TN1'", italic: true, size: 37.8, leading: 1.24, other: [38.5, 1.27], ink: 0.05, swash: true };
const REPLY: Face = { latin: "'TeX Gyre Termes'", arabic: "'Uthman TN1'", size: 33.45, leading: 1.36, other: [38.5, 1.27], ink: 0.075 };
const CREDIT: Face = { latin: "'EB Garamond'", arabic: "'Uthman TN1'", italic: true, size: 33.7, leading: 1.19, caps: true };
const FACES: Record<PartName, Face> = { quote: QUOTE, reply: REPLY, names: CREDIT };

/** `app`: the app's name, a last line under the others, for a reader who asked for it on pictures of text. `fonts`: those the
 *  reader chose in place of the picture's own. */
export interface Quote { text: string; reply: string; title: string; author: string; translator: string; marks: boolean; lang?: string; app?: string; fonts?: Fonts }
type Script = FontScript;
/** A line of the quote as it was written: with room before it where an empty line stood, or, of a verse in two halves, one of them. */
interface Line { s: string; apart?: boolean; half?: 1 | 2 }
interface Words { quote: Line[]; mark: string; reply: string; credits: string[]; rtl: boolean; /** The line under it is read from the right. */ back: boolean; script: Script; lang: string }

/** The words before the names, in the quote's own language (the picture is read by those who read the quote, whatever the app's). */
const BY: Record<string, [author: string, translation: string]> = { en: ['Author', 'Translation'], ar: ['المؤلف', 'الترجمة'], ja: ['著者', '翻訳'], zh: ['作者', '翻译'], ko: ['지은이', '옮긴이'] };

export const scriptOf = (s: string): Script => (isRtlText(s) ? 'arabic' : (s.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g)?.length ?? 0) > s.length * 0.2 ? 'cjk' : 'latin');
const FROM_RIGHT = /(?=\p{L})[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/u, FROM_LEFT = /(?=\p{L})[^\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/u;
/** Whether words that go with a quote (`rtl`: its side) are read from the right, all their lines alike: by their letters where they are of
 *  one side only, else as the quote is. */
export const fromRight = (s: string, rtl: boolean): boolean => (FROM_RIGHT.test(s) === FROM_LEFT.test(s) ? rtl : FROM_RIGHT.test(s));
/** The quote's language: the book's when its letters are that language's, else told by the letters. */
function langOf(text: string, book?: string): string {
  const b = book?.toLowerCase().split(/[-_]/)[0] ?? '', script = scriptOf(text);
  if (script === 'arabic') return /^(ar|fa|ur|he|ckb|ps|ug|yi)$/.test(b) ? b : /[\u0590-\u05ff]/.test(text) ? 'he' : 'ar';
  if (script === 'cjk') return /[\u3040-\u30ff]/.test(text) ? 'ja' : /[\uac00-\ud7af]/.test(text) ? 'ko' : b === 'ja' ? 'ja' : 'zh';
  return b && !/^(ar|fa|ur|he|ckb|ps|ug|yi|ja|zh|ko|und)$/.test(b) ? b : 'en';
}
/** The words picked (quote/read.ts), cut into the quote and the line under it: a last line that begins with a dash is a reply. A line the
 *  book broke stays one. An empty line parts one paragraph from the next where any is of more lines than one, as the book broke it or by
 *  its length, or half of them are longer than a line of the picture; verses, and short words said in turn, follow one another. */
export function splitReply(picked: string): { text: string; reply: string } {
  const ps = picked.replace(/\r/g, '').split(/\n+/).map((p) => p.split('\u2028').map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean)).filter((p) => p.length), last = ps[ps.length - 1] ?? [], end = last[last.length - 1] ?? '';
  const reply = ps.length + last.length > 2 && end.length <= 200 && /^[—–―‒-]+\s?\S/.test(end) ? last.pop()! : ''; if (!last.length) ps.pop();
  const long = ps.map((p) => (p.length > 1 ? 2 : SIGN.test(p[0]) ? 0 : p[0].replace(/\p{M}/gu, '').length / (scriptOf(p[0]) === 'cjk' ? 19 : 50)));
  return { text: ps.map((p) => p.join('\n')).join(long.some((n) => n > 1.8) || long.filter((n) => n > 1).length * 2 >= ps.length ? '\n\n' : '\n'), reply };
}
/** The sign between the two halves of a verse written on one line, as it is said here: `***`. */
const SIGN = /\s*(?:\*\s?){3,}\s*/, SIGNS = /\s+(?:[«"(]\s?(?:\.{2,}|…+)\s?[»")]|[*×÷#~=-]{2,})\s+/, DOTS = /\s+(?:\.{3,}|…+)\s+/;
/** The halves, the sign left out. (Three stops alone are one only where every line has them so: in prose they say that something was
 *  left out.) */
function halves(s: string, rows: string[]): [string, string] | null {
  const by = (sign: RegExp): [string, string] | null => { const p = s.split(sign); return p.length === 2 && p.every((x) => x.length > 3 && x.length < 90) ? [p[0], p[1]] : null; };
  return by(SIGN) ?? (rows.length > 1 && rows.every((x) => x.split(DOTS).length === 2) ? by(DOTS) : null);
}
function wordsOf(q: Quote): Words {
  const lang = langOf(q.text || q.title, q.lang), script = scriptOf(q.text || q.title);
  const lines = q.text.replace(/\u00ad/g, '').split('\n').map((x) => { const l = x.replace(/[^\S\u00a0\u202f]+/g, ' ').trim(); return script === 'arabic' ? l.replace(SIGNS, ' *** ') : l; });
  const { text, mark } = quoted(lines.join('\n').replace(/\n{3,}/g, '\n\n'), lang, q.marks), rows = text.split('\n'), said = rows.filter(Boolean);
  const quote = rows.flatMap((s, i): Line[] => { const apart = i > 0 && !rows[i - 1], v = script === 'arabic' ? halves(s, said) : null; return !s ? [] : v ? [{ s: v[0], apart, half: 1 }, { s: v[1], half: 2 }] : [{ s, apart }]; });
  const r = q.reply.split('\n').map((x) => x.replace(/[^\S\u00a0\u202f]+/g, ' ').trim()).filter(Boolean).join('\n').replace(/^[—–―‒-]+\s*/, ''); const by = BY[lang] ?? (script === 'arabic' ? BY.ar : BY.en), colon = lang === 'ja' || lang === 'zh' ? '：' : script === 'latin' ? ':\u200a ' : ': ';
  // (A name that says what it is — «Speaker: Orsted» — is left as it is written.)
  const line = (k: number, v: string) => { const x = v.trim(); return !x ? '' : /[:：]/.test(x) ? x : by[k] + colon + x; }, back = fromRight(r, script === 'arabic'), dash = back ? '— ' : script === 'cjk' ? '――' : '—';
  return { quote, mark, reply: r && dash + printed(r, lang), credits: [q.title.trim(), line(0, q.author), line(1, q.translator), q.app ?? ''].filter(Boolean).map((x) => printed(x, lang)), rtl: script === 'arabic', back, script, lang };
}

/** The serif faces systems carry for each of the three: the quote's own language first (one sign is not drawn alike in all). */
const SERIF: Record<string, string> = { ja: "'Noto Serif CJK JP', 'Noto Serif JP', 'Hiragino Mincho ProN', 'Yu Mincho'", zh: "'Noto Serif CJK SC', 'Noto Serif SC', 'Songti SC', 'SimSun'", ko: "'Noto Serif CJK KR', 'Noto Serif KR', 'AppleMyungjo', 'Batang'" };
/** Arabic letters are small in their faces, and need air above and below; Chinese and Japanese ones are large. */
const SIZE: Record<Script, number> = { latin: 1, arabic: 1.16, cjk: 0.9 }, LEAD: Record<Script, number> = { latin: 1, arabic: 1.32, cjk: 1.28 };
const fontOf = (f: Face, px: number, w: Words, lead = px, c: Choice | null = null): string => `${f.italic && w.script === 'latin' && (!c || c.slants) ? 'italic ' : ''}${c && c.weight !== 400 ? `${c.weight} ` : ''}${px}px/${lead}px ${[...(c ? [c.family] : []), ...(w.script === 'arabic' ? [f.arabic, f.latin] : [f.latin, f.arabic]), ...Object.keys(SERIF).sort((a, b) => Number(b === w.lang) - Number(a === w.lang)).map((l) => SERIF[l]), 'serif'].join(', ')}`;

/** A first word with a capital in it, and how far from the mark before it a capital with a flourish stands (in sizes). */
const GRAND = /^\S*?[A-Z]\S*/, APART = 0.05;
/** `by`: the reader's own choice of a font for it; `own`: its size in the picture's own face, `px` in that choice. */
interface Part { el: HTMLElement; text: string; name: PartName; face: Face; by: Choice | null; own: number; px: number; lead: number; quote: boolean; line?: Line; gap: number; hang: number }
/** The lines a part came out in, as strings: which line each word stands on is read from where it is, and of a word broken
 *  over two (and of Chinese and Japanese, which has no spaces) each letter. */
function linesOf(p: Part): string[] {
  const n = p.el.firstChild as Text | null; if (!n) return [];
  const out: string[] = [], top = p.el.getBoundingClientRect().top, r = document.createRange(); let at = 0;
  const lineAt = (i: number, j: number): number | undefined => { r.setStart(n, i); r.setEnd(n, j); const b = r.getClientRects()[0]; return b?.width ? Math.max(0, Math.floor(((b.top + b.bottom) / 2 - top) / p.lead)) : undefined; };
  const put = (i: number, j: number) => { out[at] = (out[at] ?? '') + n.data.slice(i, j); };
  for (const m of n.data.matchAll(/\s+|\S+/g)) {
    const i = m.index!, j = i + m[0].length; if (!m[0].trim()) { put(i, j); continue; }
    const letters = [...m[0]]; const a = lineAt(i, i + letters[0].length), z = lineAt(j - letters[letters.length - 1].length, j);
    if (a !== undefined && a === z) { at = a; put(i, j); continue; }
    let k = i; for (const c of letters) { at = lineAt(k, k + c.length) ?? at; put(k, k + c.length); k += c.length; }
  }
  return Array.from(out, (l) => (l ?? '').trim()).filter(Boolean);
}
/** The same, a last line of one word alone (of a few letters, in Chinese and Japanese) evened out with the others: a browser
 *  does that for six lines at the most. How many they are stays. */
function evened(p: Part, cjk: boolean): string[] {
  const l = linesOf(p), end = l[l.length - 1]; if (l.length < 2 || l.length > 6 || p.el.textContent!.includes('\n') || (cjk ? [...end].length > 4 : /\s/.test(end))) return l;
  p.el.style.setProperty('text-wrap', 'balance'); const m = linesOf(p); return m.length === l.length ? m : l;
}

/** Whether a sentence ends with `s`: at a stop that is not a shortened word's («Mr.», «J.», «vol.», «ص.»). */
const ended = (s: string): boolean => /[.!?…؟]["”’»)]*$/.test(s) && !/(?:^|[\s(«“‘])(?:\p{L}|\p{Lu}\p{Ll}{1,2}|Prof|Capt|vol|no|pp|vs|cf|ch|fig|[\p{L}.]+\.\p{L})\.$/u.test(s);
type Wide = (s: string) => number;
/** The lines as strings, a last one of a word or two given some of the words before it. */
const eased = (rows: string[][], room: number, wide: Wide): string => {
  const [last, before] = [rows[rows.length - 1], rows[rows.length - 2]]; while (before?.length > 2 && wide(last.join(' ')) < room * 0.235) last.unshift(before.pop()!);
  return rows.map((r) => r.join(' ')).join('\n');
};
/** A short quote broken into lines, as those pages' setter broke them: each as full as the box lets it be (`hang`: what the first stands out
 *  of it); but a sentence that fills most of its line ends it, where what follows needs another anyway; and the last is not a word or two
 *  alone, but where they are a sentence. (`wide`: how wide words are.) */
function turned(text: string, room: number, hang: number, wide: Wide): string {
  // (A mark that stands apart from its word — « oui » — goes with it.)
  const words = text.replace(/ (?=[»”’)\]!?:;]+(?: |$))/g, '\u00a0').replace(/(^| )([«“‘([]+) /g, '$1$2\u00a0').split(' '), rows: string[][] = [[]];
  words.forEach((word, i) => {
    const row = rows[rows.length - 1], most = room + (rows.length > 1 ? 0 : hang), said = row.join(' ');
    if (row.length && (wide(`${said} ${word}`) > most || (ended(said) && wide(said) > most * 0.8 && wide(`${said} ${words.slice(i).join(' ')}`) > most))) rows.push([word]); else row.push(word);
  });
  return rows.length > 1 && ended(rows[rows.length - 2].join(' ')) ? rows.map((r) => r.join(' ')).join('\n') : eased(rows, room, wide);
}
/** A line the writer ended that is longer than the box: carried over, its parts as long as one another, so that no word or two alone look
 *  like a line of the writer's. */
function carried(text: string, room: number, hang: number, wide: Wide): string {
  if (wide(text) <= room + hang) return text;
  // (By the words' widths added up, a hair to spare: a long passage has many such lines, each tried many times over.)
  const words = text.split(' '), ws = words.map(wide), n1 = wide('n'), space = wide('n n') - 2 * n1; room -= n1 * 0.2;
  const rows = (most: number): string[][] => { const l: string[][] = [[]]; let at = -hang; words.forEach((word, i) => { if (l[l.length - 1].length && at + space + ws[i] > most) { l.push([word]); at = ws[i]; } else at += (l[l.length - 1].push(word) > 1 ? space : 0) + ws[i]; }); return l; };
  const all = rows(room), n = all.length; if (n > 4) return eased(all, room, wide);
  let a = 0, z = room; for (let i = 0; i < 10; i++) { const m = (a + z) / 2; if (rows(m).length > n) a = m; else z = m; }
  return rows(z).map((r) => r.join(' ')).join('\n');
}

/** The pages kept: the whole picture's, and the small one's. */
const kept: ({ key: string; c: HTMLCanvasElement } | undefined)[] = [];
const drop = (i: number): void => { const k = kept[i]; if (k) k.c.width = k.c.height = 0; kept[i] = undefined; };
let host: HTMLElement | null = null;
/** Where the words are set out of sight: a tree of its own, laid out by itself. (In the page's, each change of a font or a size had the
 *  browser go through the whole book behind the sheet, some hundred times for a picture.) */
function bench(): ShadowRoot {
  if (!host?.isConnected) { host = document.createElement('div'); host.setAttribute('aria-hidden', 'true'); host.style.cssText = 'all: initial; position: fixed; left: 0; top: 0; width: 1px; height: 1px; contain: strict; visibility: hidden; pointer-events: none; z-index: -1;'; host.attachShadow({ mode: 'open' }); document.body.append(host); }
  return host.shadowRoot!;
}
/** The pages kept from the last pictures let go of (the sheet is closed), and the bench. */
export const letGo = (): void => { drop(0); drop(1); host?.remove(); host = null; };

/** Where on a picture each part of the words stands: its top and its foot, in shares of the picture's height. */
export const places = new WeakMap<HTMLCanvasElement, Partial<Record<PartName, [top: number, foot: number]>>>();

let slow = false;
/** `q` printed on the page, `out` px across — a small one is the same picture, set as the whole one is —; the page is taller than a book's only when the words, at their smallest, need
 *  it: none are ever cut off. A face still on its way from the web after a moment is not waited for: `late` is given its coming (true: it
 *  is there). */
export async function draw(q: Quote, out = WIDE, late?: (come: Promise<boolean>) => void, wide = WIDE): Promise<HTMLCanvasElement> {
  const w = wordsOf(q), u = wide / 1000, [pen, ctx] = canvas(1, 1), says: Record<PartName, string> = { quote: w.quote.map((l) => l.s).join(' '), reply: w.reply, names: w.credits.join(' ') };
  const used = PARTS.filter((p) => says[p]), asked = q.fonts?.[w.script] ?? {}, by = new Map(used.map((p) => [p, choiceOf(w.script, asked[p])]));
  const caps = (f: Face): boolean => w.script === 'latin' && !!f.caps, petty = (f: Face, c: Choice | null): boolean => caps(f) && (!c || c.small);
  const wear = (f: Face, px: number, c: Choice | null): void => { ctx.font = fontOf(f, px, w, px, c); if ('fontVariantCaps' in ctx) ctx.fontVariantCaps = petty(f, c) ? 'all-small-caps' : 'normal'; };
  const say = (p: Part, flourish: boolean, px = p.px): void => { pen.style.fontFeatureSettings = flourish ? '"swsh" 1' : ''; wear(p.face, px, p.by); };
  /** The words as they are printed: in capitals, where small ones are asked for and the font chosen has none. */
  const cased = (s: string, f: Face, c: Choice | null): string => { if (!caps(f) || petty(f, c)) return s; try { return s.toLocaleUpperCase(w.lang); } catch { return s.toUpperCase(); /* a book's language that is none */ } };
  const fit = (): void => { for (const [p, c] of by) if (c) measure(c, w.script, says[p], caps(FACES[p]), (s, x) => { wear(FACES[p], 100, x); return ctx.measureText(cased(s, FACES[p], x)); }, ctx); };
  const faces = Promise.all(used.flatMap((p) => [ensureFont(w.script === 'arabic' ? FACES[p].arabic : FACES[p].latin), p === 'reply' && w.back && w.script !== 'arabic' ? ensureFont(FACES[p].arabic) : true, by.get(p) ? bring(w.script, asked[p]!) : true]))
    .then(async (had) => { fit(); await Promise.all(used.flatMap((p) => [null, ...(by.get(p) ? [by.get(p)!] : [])].map((c) => document.fonts.load(fontOf(FACES[p], 40, w, 40, c), says[p] + cased(says[p], FACES[p], c))))); return had.every(Boolean); }).catch(() => false);
  if (await Promise.race([faces, new Promise<undefined>((r) => setTimeout(r, slow ? 60 : 1500))]) === undefined) { slow = true; void faces.then(() => { slow = false; }); late?.(faces); }
  fit();

  // The words, in a box out of sight at the picture's own size.
  const box = document.createElement('div'); box.lang = w.lang; box.className = 'kr-quote-set';
  // (`all` takes the language away too, by which a browser breaks lines and chooses the signs' forms: given back.)
  box.style.cssText = `all: initial; -webkit-locale: "${w.lang}"; direction: ${w.rtl ? 'rtl' : 'ltr'}; position: fixed; left: 0; top: 0; width: ${wide}px; visibility: hidden; pointer-events: none; z-index: -1;`;
  pen.style.cssText = 'position: absolute; width: 1px; height: 1px;';
  const part = (name: PartName, text: string, gap: number, line?: Line): Part => { const el = document.createElement('div'), c = by.get(name) ?? null, says = cased(text, FACES[name], c); box.append(el); return { el, text: says, name, face: FACES[name], by: c, gap, line, quote: name === 'quote', own: 0, px: 0, lead: 0, hang: 0 }; };
  const latin = w.script === 'latin', quote = w.quote.map((l) => part('quote', l.s, 0, l)), lined = w.quote.some((l, i) => i > 0 && !l.apart) || /\n\s*$/.test(q.text), parts: Part[] = [...quote, ...(w.reply ? [part('reply', w.reply, 0.745)] : []), ...w.credits.map((s, i) => part('names', s, i ? 0 : 0.925))];
  const rtlOf = (p: Part): boolean => (p.name === 'reply' ? w.back : w.rtl);
  box.append(pen); bench().append(box);
  try {
    let H = Math.round(wide * TALL); const ends = ROOM.ends * H, side = ROOM.side * u, full = wide - 2 * side, letters = w.quote.reduce((n, l) => n + l.s.length, 0);
    /** How much wider a line of the quote is, in sizes, for the flourish of a capital that begins it. */
    const grown = new Map<string, number>(), flourish = (p: Part, line: string): number => {
      const word = p.face.swash && latin ? GRAND.exec(line)?.[0] : undefined; if (!word) return 0;
      if (!grown.has(word)) { const [a, b] = [true, false].map((on) => { say(p, on, 100); return ctx.measureText(word).width; }); say(p, false); grown.set(word, (a - b) / 100 + (w.mark && word.startsWith(w.mark) ? APART : 0)); }
      return grown.get(word)! * p.px;
    };
    const whole = new Set<Part>(), broken = (p: Part): boolean => p.el.offsetHeight > p.lead * 1.5;
    /** The words set at `k` of their size: how tall they are. */
    const setAt = (k: number): number => {
      let tall = 0;
      for (const p of parts) {
        // (The lines as far apart in every font, but where one's letters stand taller than that.)
        const f = p.face, [size, leading] = (!latin && f.other) || [f.size, f.leading]; p.own = size * (p.quote ? k : Math.min(1, k * 1.12)) * SIZE[w.script] * u; p.px = p.own * (p.by?.size ?? 1); p.lead = Math.round(Math.max(p.own * leading * LEAD[w.script], p.px * (p.by?.tall ?? 0) * 1.04));
        say(p, false); p.hang = p === parts[0] && w.mark ? ctx.measureText(w.mark).width : 0;
        const rows = p.text.split('\n'), wide: Wide = (s) => ctx.measureText(s).width + flourish(p, s);
        // (The line under the quote, and each that the writer broke in it, stays one, where somewhat smaller letters keep it so.)
        const less = p.name === 'reply' ? Math.min(1, ...rows.map((s) => (full - 2) / wide(s)).filter((n) => n > 0.88)) : 1; if (less < 1) { p.own *= less; p.px *= less; }
        const own = p.quote ? lined : rows.length > 1, ruled = w.script !== 'cjk' && (own || (p.quote && k > 0.9 && letters < 260));
        p.el.textContent = !ruled ? p.text : own ? rows.map((s) => carried(s, full - 1, p.hang, wide)).join('\n') : turned(p.text, full - 1, p.hang, wide);
        p.el.style.cssText = `all: unset; display: block; direction: ${rtlOf(p) ? 'rtl' : 'ltr'}; width: ${full}px; font: ${fontOf(f, p.px, w, p.lead, p.by)}; white-space: pre-line; overflow-wrap: anywhere; line-break: strict; text-indent: ${-p.hang}px; text-wrap: ${ruled ? 'wrap' : 'pretty'};${w.lang === 'ja' && letters < 160 ? ' word-break: auto-phrase;' : ''}${petty(f, p.by) ? ' font-variant-caps: all-small-caps;' : ''}`;
      }
      // (Set apart: what an empty line parts, and a verse from the next. A half that would be broken over two lines asks for smaller
      // letters; a line the writer ended, too, where somewhat smaller ones keep it whole.)
      quote.forEach((p, i) => { const l = p.line!; p.gap = !i || l.half === 2 ? 0 : l.apart ? 0.6 : l.half ? 0.3 : 0; });
      if (k > 0.62 && quote.some((p) => (p.line!.half || whole.has(p)) && broken(p))) return Infinity;
      for (const p of parts) tall += p.el.offsetHeight + p.gap * p.lead;
      return tall;
    };
    let k = 1; if (lined) { setAt(0.78); for (const p of quote) if (!broken(p)) whole.add(p); }
    let tall = setAt(k);
    while (tall > H - 2 * ends && k > 0.6) { k *= 0.955; tall = setAt(k); }
    // (Taller by steps: not another page to paint for every line typed.)
    if (tall > H - 2 * ends) H = Math.ceil(Math.ceil((tall + 2 * ends) * 8 / wide) * wide / 8);
    // (No larger than the smallest a phone's canvas may be: a very long passage is drawn narrower, else the same.)
    if (wide > 640 && wide * H > 15e6) { const less = Math.max(640, Math.floor(wide * Math.sqrt(15e6 / (wide * H)))); if (less < wide) return await draw(q, Math.min(out, less), late, less); }

    // The page: painted once for a size, and kept while the words are typed. (A small picture's is drawn out for a taller one: not another
    // to paint for every line typed.)
    const small = out < wide, high = small ? Math.round(H * out / wide) : H, sheet = small ? Math.round(out * TALL) : H, key = `${out} ${sheet}`, i = small ? 1 : 0; let ground = kept[i]?.key === key ? kept[i].c : null;
    if (!ground) { ground = page(out, sheet); drop(i); kept[i] = { key, c: ground }; }
    pen.width = out; pen.height = high; ctx.drawImage(ground, 0, 0, out, high); if (small) ctx.scale(out / wide, out / wide);

    // The quote from the side its script begins at. The lines under it at the right: the other side of a quote read from the left, and
    // where a script read from the right begins every line.
    ctx.fillStyle = ctx.strokeStyle = INK; ctx.lineJoin = 'round';
    const under = parts.reduce((n, p) => (p.quote ? n : n + p.el.offsetHeight + p.gap * p.lead), 0), narrow = latin && quote.every((p) => { say(p, false); return linesOf(p).every((l, i) => ctx.measureText(l).width + flourish(p, l) - (i ? 0 : p.hang) <= full - ROOM.inset * u); }), left = side + (narrow ? ROOM.inset * u : 0);
    let y = Math.max(ends, Math.min(H - ends - tall, Math.max(H * ROOM.foot - (tall - under), Math.min(H * ROOM.top, H * ROOM.middle - tall / 2)))); const at: Partial<Record<PartName, [number, number]>> = {};
    let before = ''; for (const p of parts) {
      const f = p.face, toRight = w.rtl ? p.line?.half !== 2 : !p.quote, lines = p.quote && w.script !== 'cjk' ? linesOf(p) : evened(p, w.script === 'cjk'); y += p.gap * p.lead; at[p.name] = [at[p.name]?.[0] ?? y / H, (y + lines.length * p.lead) / H];
      const inked = latin && !p.by ? (f.ink ?? 0) * 2 * u : 0; ctx.lineWidth = inked || 1; const put = (s: string, x: number, yy: number) => { if (inked) ctx.strokeText(s, x, yy); ctx.fillText(s, x, yy); };
      // (A closing mark stands over the stop before it, and not after it.)
      const print = (s: string, x: number, yy: number) => { const over = p.quote && latin && !p.by && /[.,]”$/.test(s) ? 1 : 0, head = s.slice(0, s.length - over); put(head, x, yy); if (over) put(s.slice(-1), x + ctx.measureText(head).width - p.px * 0.15, yy); };
      // (Each line stands where it would in the picture's own face, whatever room another's file asks for above it and below.)
      ctx.font = fontOf(f, p.own, w); const m = ctx.measureText('x'), asc = m.fontBoundingBoxAscent ?? p.own * 0.8, desc = m.fontBoundingBoxDescent ?? p.own * 0.2, base = y + (p.lead - asc - desc) / 2 + asc;
      const grand = (s: string): boolean => { const [a, b] = [true, false].map((on) => { say(p, on); const x = ctx.measureText(s); return [x.width, x.actualBoundingBoxLeft, x.actualBoundingBoxAscent].join(); }); return a !== b; };
      say(p, false); ctx.direction = rtlOf(p) ? 'rtl' : 'ltr'; ctx.textAlign = toRight ? 'right' : 'left';
      lines.forEach((line, n) => {
        // (The mark that opens the quote stands out of its lines. At the right the letters themselves end one under the other, a stop or a
        // slanted T alike.)
        const hang = n ? 0 : p.hang, yy = base + n * p.lead; let x = toRight ? wide - side + (p.quote ? hang : latin ? -ctx.measureText(line).actualBoundingBoxRight : 0) : left - (p.quote ? hang : 0);
        // (The first capital with a flourish, and that of a sentence that begins with a line, where its face has one: its word apart from
        // the others, and from the mark before it, which it would touch.)
        const first = !n && p === parts[0], cut = f.swash && latin && (first || (p.quote && ended(before))) ? GRAND.exec(line)?.[0] : undefined; before = line; if (!cut && !n && p.name === 'reply' && latin && !w.back && !p.by) {
          // (Its dash is the quote's, a shorter one.)
          const rest = line.slice(1); print(rest, x, yy); x -= ctx.measureText(rest).width; ctx.font = fontOf(QUOTE, p.px * 1.05, w); print(line[0], x, yy); say(p, false); return;
        }
        if (!cut || (p.by && !grand(cut))) { print(line, x, yy); return; }
        const next = (s: string) => { if (s) { print(s, x, yy); x += ctx.measureText(s).width; } }, open = cut.startsWith(w.mark) ? w.mark : '';
        next(open); if (open) x += p.px * APART; say(p, true); next(cut.slice(open.length)); say(p, false); next(line.slice(cut.length));
      });
      y += lines.length * p.lead;
    }
    places.set(pen, at); pen.remove(); pen.removeAttribute('style'); return pen;
  } finally { box.remove(); }
}
