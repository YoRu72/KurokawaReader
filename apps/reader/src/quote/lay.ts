// Quote pictures: the words made ready — quotation marks as their language writes them, the lines under them —, set, and
// printed on the old page (paper.ts). The browser itself breaks the lines, in a box out of sight: it knows how in every script.
import { isRtlText } from '../i18n';
import { ensureFont } from '../slim';
import type { FontScript } from '../fonts';
import { PARTS, bring, choiceOf, measure, type Choice, type Fonts, type PartName } from './faces';
import { quoted } from './marks';
import { canvas, page } from './paper';

/** The picture's width, in px: wide enough to print, light enough for a phone. It is as tall as a book's page. */
export const WIDE = 1440;
/** The width of the small one shown first, while the page is painted. */
export const SMALL = 480;
const TALL = 1.414;
/** The words' room: from the sides in thousandths of the width (`u`), from the top and the foot in shares of the height; where
 *  their middle stands; and the width a short quote is kept to. */
const ROOM = { side: 172, ends: 0.13, middle: 0.48, short: 520 };
const INK = '#0a0b0c';
/** How a part of the words is set: its size in `u` at the largest, its lines' distance in sizes; for Latin letters only,
 *  slanted, in small capitals, `spacing` apart (in sizes), and `swash`: the first capital with a flourish. (`other`: the size in
 *  the other scripts, where the face is the quote's own.) */
interface Face { latin: string; arabic: string; size: number; other?: number; leading: number; italic?: boolean; caps?: boolean; spacing?: number; swash?: boolean }
const QUOTE: Face = { latin: "'EB Garamond'", arabic: "'Uthman TN1'", italic: true, size: 38.5, leading: 1.27, swash: true };
const REPLY: Face = { latin: "'TeX Gyre Termes'", arabic: "'Uthman TN1'", size: 33, other: 38.5, leading: 1.36 };
const CREDIT: Face = { latin: "'EB Garamond'", arabic: "'Uthman TN1'", italic: true, size: 34, leading: 1.18, caps: true, spacing: 0.012 };
const FACES: Record<PartName, Face> = { quote: QUOTE, reply: REPLY, names: CREDIT };

/** `app`: the app's name, a last line under the others, for a reader who asked for it on pictures of text. `fonts`: those the
 *  reader chose in place of the picture's own. */
export interface Quote { text: string; reply: string; title: string; author: string; translator: string; marks: boolean; lang?: string; app?: string; fonts?: Fonts }
type Script = FontScript;
/** A line of the quote as it was written: with room before it where an empty line stood, or, of a verse in two halves, one of them. */
interface Line { s: string; apart?: boolean; half?: 1 | 2 }
interface Words { quote: Line[]; mark: string; reply: string; credits: string[]; rtl: boolean; script: Script; lang: string }

/** The words before the names, in the quote's own language (the picture is read by those who read the quote, whatever the app's). */
const BY: Record<string, [author: string, translation: string]> = { en: ['Author', 'Translation'], ar: ['المؤلف', 'الترجمة'], ja: ['著者', '翻訳'], zh: ['作者', '翻译'], ko: ['지은이', '옮긴이'] };

export const scriptOf = (s: string): Script => (isRtlText(s) ? 'arabic' : (s.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g)?.length ?? 0) > s.length * 0.2 ? 'cjk' : 'latin');
/** The quote's language: the book's when its letters are that language's, else told by the letters. */
function langOf(text: string, book?: string): string {
  const b = book?.toLowerCase().split(/[-_]/)[0] ?? '', script = scriptOf(text);
  if (script === 'arabic') return /^(ar|fa|ur|he|ckb|ps|ug|yi)$/.test(b) ? b : /[\u0590-\u05ff]/.test(text) ? 'he' : 'ar';
  if (script === 'cjk') return /[\u3040-\u30ff]/.test(text) ? 'ja' : /[\uac00-\ud7af]/.test(text) ? 'ko' : b === 'ja' ? 'ja' : 'zh';
  return b && !/^(ar|fa|ur|he|ckb|ps|ug|yi|ja|zh|ko|und)$/.test(b) ? b : 'en';
}
/** The words picked, cut into the quote and the line under it: a last line that begins with a dash is a reply. */
export function splitReply(picked: string): { text: string; reply: string } {
  const ps = picked.replace(/\r/g, '').split(/\n+/).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const end = ps[ps.length - 1] ?? '', last = ps.length > 1 && end.length <= 200 && /^[—–―‒-]+\s?\S/.test(end) ? ps.pop()! : '';
  return { text: ps.join('\n'), reply: last };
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
  const r = q.reply.trim().replace(/^[—–―‒-]+\s*/, ''); const by = BY[lang] ?? (script === 'arabic' ? BY.ar : BY.en), colon = lang === 'ja' || lang === 'zh' ? '：' : ': ';
  // (A name that says what it is — «Speaker: Orsted» — is left as it is written.)
  const line = (k: number, v: string) => { const x = v.trim(); return !x ? '' : /[:：]/.test(x) ? x : by[k] + colon + x; };
  return { quote, mark, reply: !r ? '' : script === 'latin' ? `—${r}` : script === 'cjk' ? `――${r}` : `— ${r}`, credits: [q.title.trim(), line(0, q.author), line(1, q.translator), q.app ?? ''].filter(Boolean), rtl: script === 'arabic', script, lang };
}

/** The serif faces systems carry for each of the three: the quote's own language first (one sign is not drawn alike in all). */
const SERIF: Record<string, string> = { ja: "'Noto Serif CJK JP', 'Noto Serif JP', 'Hiragino Mincho ProN', 'Yu Mincho'", zh: "'Noto Serif CJK SC', 'Noto Serif SC', 'Songti SC', 'SimSun'", ko: "'Noto Serif CJK KR', 'Noto Serif KR', 'AppleMyungjo', 'Batang'" };
/** Arabic letters are small in their faces, and need air above and below; Chinese and Japanese ones are large. */
const SIZE: Record<Script, number> = { latin: 1, arabic: 1.16, cjk: 0.9 }, LEAD: Record<Script, number> = { latin: 1, arabic: 1.32, cjk: 1.28 };
const fontOf = (f: Face, px: number, w: Words, lead = px, c: Choice | null = null): string => `${f.italic && w.script === 'latin' && (!c || c.slants) ? 'italic ' : ''}${c && c.weight !== 400 ? `${c.weight} ` : ''}${px}px/${lead}px ${[...(c ? [c.family] : []), ...(w.script === 'arabic' ? [f.arabic, f.latin] : [f.latin, f.arabic]), ...Object.keys(SERIF).sort((a, b) => Number(b === w.lang) - Number(a === w.lang)).map((l) => SERIF[l]), 'serif'].join(', ')}`;

/** `by`: the reader's own choice of a font for it; `own`: its size in the picture's own face, `px` in that choice. */
interface Part { el: HTMLElement; name: PartName; face: Face; by: Choice | null; own: number; px: number; lead: number; quote: boolean; line?: Line; gap: number; hang: number }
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
  const l = linesOf(p), end = l[l.length - 1]; if (l.length < 2 || l.length > 6 || (cjk ? [...end].length > 4 : /\s/.test(end))) return l;
  p.el.style.setProperty('text-wrap', 'balance'); const m = linesOf(p); return m.length === l.length ? m : l;
}

let kept: { key: string; c: HTMLCanvasElement } | null = null;
/** The page kept from the last picture let go of (the sheet is closed). */
export const letGo = (): void => { if (kept) kept.c.width = kept.c.height = 0; kept = null; };

/** Where on a picture each part of the words stands: its top and its foot, in shares of the picture's height. */
export const places = new WeakMap<HTMLCanvasElement, Partial<Record<PartName, [top: number, foot: number]>>>();

let slow = false;
/** `q` printed on the page, `wide` px across; the page is taller than a book's only when the words, at their smallest, need
 *  it: none are ever cut off. A face still on its way from the web after a moment is not waited for: `late` is given its coming (true: it
 *  is there). */
export async function draw(q: Quote, wide = WIDE, late?: (come: Promise<boolean>) => void): Promise<HTMLCanvasElement> {
  const w = wordsOf(q), u = wide / 1000, [pen, ctx] = canvas(1, 1), says: Record<PartName, string> = { quote: w.quote.map((l) => l.s).join(' '), reply: w.reply, names: w.credits.join(' ') };
  const used = PARTS.filter((p) => says[p]), asked = q.fonts?.[w.script] ?? {}, by = new Map(used.map((p) => [p, choiceOf(w.script, asked[p])]));
  const caps = (f: Face): boolean => w.script === 'latin' && !!f.caps, small = (f: Face, c: Choice | null): boolean => caps(f) && (!c || c.small);
  const wear = (f: Face, px: number, c: Choice | null): void => { ctx.font = fontOf(f, px, w, px, c); if ('fontVariantCaps' in ctx) ctx.fontVariantCaps = small(f, c) ? 'all-small-caps' : 'normal'; };
  /** The words as they are printed: in capitals, where small ones are asked for and the font chosen has none. */
  const cased = (s: string, f: Face, c: Choice | null): string => { if (!caps(f) || small(f, c)) return s; try { return s.toLocaleUpperCase(w.lang); } catch { return s.toUpperCase(); /* a book's language that is none */ } };
  const fit = (): void => { for (const [p, c] of by) if (c) measure(c, w.script, says[p], caps(FACES[p]), (s, x) => { wear(FACES[p], 100, x); return ctx.measureText(cased(s, FACES[p], x)); }, ctx); };
  const faces = Promise.all(used.flatMap((p) => [ensureFont(w.script === 'arabic' ? FACES[p].arabic : FACES[p].latin), by.get(p) ? bring(w.script, asked[p]!) : true]))
    .then(async (had) => { fit(); await Promise.all(used.flatMap((p) => [null, ...(by.get(p) ? [by.get(p)!] : [])].map((c) => document.fonts.load(fontOf(FACES[p], 40, w, 40, c), says[p] + cased(says[p], FACES[p], c))))); return had.every(Boolean); }).catch(() => false);
  if (await Promise.race([faces, new Promise<undefined>((r) => setTimeout(r, slow ? 60 : 1500))]) === undefined) { slow = true; void faces.then(() => { slow = false; }); late?.(faces); }
  fit();

  // The words, in a box out of sight at the picture's own size.
  const box = document.createElement('div'); box.lang = w.lang; box.className = 'kr-quote-set';
  // (`all` takes the language away too, by which a browser breaks lines and chooses the signs' forms: given back.)
  box.style.cssText = `all: initial; -webkit-locale: "${w.lang}"; direction: ${w.rtl ? 'rtl' : 'ltr'}; position: fixed; left: 0; top: 0; width: ${wide}px; visibility: hidden; pointer-events: none; z-index: -1;`;
  pen.style.cssText = 'position: absolute; width: 1px; height: 1px;';
  const part = (name: PartName, text: string, gap: number, line?: Line): Part => { const el = document.createElement('div'), c = by.get(name) ?? null; el.textContent = cased(text, FACES[name], c); box.append(el); return { el, name, face: FACES[name], by: c, gap, line, quote: name === 'quote', own: 0, px: 0, lead: 0, hang: 0 }; };
  const quote = w.quote.map((l) => part('quote', l.s, 0, l)), verse = w.quote.some((l) => l.half), parts: Part[] = [...quote, ...(w.reply ? [part('reply', w.reply, 0.95)] : []), ...w.credits.map((s, i) => part('names', s, i ? 0 : 1.05))];
  box.append(pen); document.body.append(box);
  try {
    let H = Math.round(wide * TALL); const ends = ROOM.ends * H, full = 1000 - ROOM.side * 2, letters = w.quote.reduce((n, l) => n + l.s.length, 0);
    /** The words set at `k` of their size: how tall they are. */
    const setAt = (k: number): number => {
      let tall = 0;
      for (const p of parts) {
        // (The lines as far apart in every font, but where one's letters stand taller than that.)
        const f = p.face; p.own = ((w.script !== 'latin' && f.other) || f.size) * (p.quote ? k : Math.min(1, k * 1.12)) * SIZE[w.script] * u; p.px = p.own * (p.by?.size ?? 1); p.lead = Math.round(Math.max(p.own * f.leading * LEAD[w.script], p.px * (p.by?.tall ?? 0) * 1.04));
        ctx.font = fontOf(f, p.px, w, p.px, p.by); p.hang = p === parts[0] && w.mark ? ctx.measureText(w.mark).width : 0;
        const across = (p.quote && !verse && k > 0.9 && letters < 260 ? ROOM.short * (w.script === 'latin' ? 1 : 1.06) : full) * u;
        p.el.style.cssText = `all: unset; display: block; width: ${across}px; font: ${fontOf(f, p.px, w, p.lead, p.by)}; white-space: normal; overflow-wrap: anywhere; line-break: strict; text-indent: ${-p.hang}px; text-wrap: pretty;${w.lang === 'ja' && letters < 160 ? ' word-break: auto-phrase;' : ''}${w.script === 'latin' ? ` letter-spacing: ${(f.spacing ?? 0) * p.own}px;${small(f, p.by) ? ' font-variant-caps: all-small-caps;' : ''}` : ''}`;
      }
      // (Lines that each stand whole are verses, or short words said in turn: close to one another. Paragraphs are set apart, and a
      // verse from the next. A half that would be broken over two lines asks for smaller letters.)
      const one = (p: Part) => p.el.offsetHeight < p.lead * 1.5, lines = quote.length > 1 && quote.every(one);
      quote.forEach((p, i) => { const l = p.line!; p.gap = !i || l.half === 2 ? 0 : l.apart ? 0.6 : l.half ? 0.3 : lines ? 0.08 : 0.42; });
      if (verse && k > 0.62 && !quote.every((p) => !p.line!.half || one(p))) return Infinity;
      for (const p of parts) tall += p.el.offsetHeight + p.gap * p.lead;
      return tall;
    };
    let k = 1, tall = setAt(k);
    while (tall > H - 2 * ends && k > 0.6) { k *= 0.955; tall = setAt(k); }
    // (Taller by steps: not another page to paint for every line typed.)
    if (tall > H - 2 * ends) H = Math.ceil(Math.ceil((tall + 2 * ends) * 8 / wide) * wide / 8);
    // (No larger than the smallest a phone's canvas may be: a very long passage is drawn narrower, else the same.)
    if (wide > 640 && wide * H > 15e6) return await draw(q, Math.max(640, Math.floor(wide * Math.sqrt(15e6 / (wide * H)))), late);

    // The page: painted once for a size, and kept while the words are typed.
    const key = `${wide} ${H}`; let ground = kept?.key === key ? kept.c : null;
    if (!ground) { ground = page(wide, H); if (wide > SMALL) { letGo(); kept = { key, c: ground }; } }
    pen.width = wide; pen.height = H; ctx.drawImage(ground, 0, 0);

    // The quote from the side its script begins at. The lines under it at the right: the other side of a quote read from the left, and
    // where a script read from the right begins every line. Their middle a little above the page's.
    ctx.direction = w.rtl ? 'rtl' : 'ltr'; ctx.fillStyle = INK; const left = ROOM.side * u, right = wide - left;
    let y = Math.max(ends, Math.min(H - ends - tall, H * ROOM.middle - tall / 2)); const at: Partial<Record<PartName, [number, number]>> = {};
    for (const p of parts) {
      const f = p.face, latin = w.script === 'latin', toRight = w.rtl ? p.line?.half !== 2 : !p.quote, lines = evened(p, w.script === 'cjk'); y += p.gap * p.lead; at[p.name] = [at[p.name]?.[0] ?? y / H, (y + lines.length * p.lead) / H];
      const spaced = latin ? (f.spacing ?? 0) * p.own : 0; const say = (flourish: boolean) => { pen.style.fontFeatureSettings = flourish ? '"swsh" 1' : ''; wear(f, p.px, p.by); if ('letterSpacing' in ctx) ctx.letterSpacing = `${spaced}px`; };
      // (Each line stands where it would in the picture's own face, whatever room another's file asks for above it and below.)
      ctx.font = fontOf(f, p.own, w); const m = ctx.measureText('x'), asc = m.fontBoundingBoxAscent ?? p.own * 0.8, desc = m.fontBoundingBoxDescent ?? p.own * 0.2, base = y + (p.lead - asc - desc) / 2 + asc;
      const grand = (s: string): boolean => { const [a, b] = [true, false].map((on) => { say(on); const x = ctx.measureText(s); return [x.width, x.actualBoundingBoxLeft, x.actualBoundingBoxAscent].join(); }); return a !== b; };
      say(false); ctx.textAlign = toRight ? 'right' : 'left';
      lines.forEach((line, n) => {
        // (The mark that opens the quote stands out of its lines; the letters' spacing falls after the last one too, unseen.)
        const hang = n ? 0 : p.hang, yy = base + n * p.lead; let x = toRight ? right + (p.quote ? hang : spaced) : left - (p.quote ? hang : 0);
        // (The first capital with a flourish, where its face has one: its word apart from the others, and from the mark before it, which
        // it would touch.)
        const cut = !n && p === parts[0] && f.swash && latin ? /^\S*?[A-Z]\S*/.exec(line)?.[0] : undefined; if (!cut || (p.by && !grand(cut))) { ctx.fillText(line, x, yy); return; }
        const next = (s: string) => { if (s) { ctx.fillText(s, x, yy); x += ctx.measureText(s).width; } }, open = cut.startsWith(w.mark) ? w.mark : '';
        next(open); if (open) x += p.px * 0.05; say(true); next(cut.slice(open.length)); say(false); next(line.slice(cut.length));
      });
      y += lines.length * p.lead;
    }
    places.set(pen, at); pen.remove(); pen.removeAttribute('style'); return pen;
  } finally { box.remove(); }
}
