// «Text as image», as a quote: the passage printed on an old page (src/quote/…). The sheet (ui/textcard.ts showSnapshot) saves,
// shares and copies; here is what it holds while the quote is the look picked: the picture itself, and under it the words, the
// author and the translator. Each book's translator is remembered.
import { db, type Book } from '../db';
import { isRtlText, listSep, t } from '../i18n';
import { h, icon, toast, type openSheet } from '../ui/dom';
import { ensureStyle } from '../ui/lazycss';
import { SMALL, draw, fromRight, letGo, places, splitReply, type Quote } from './lay';
import type { Fonts, PartName } from './faces';
import CSS from './quote.lazy.css' with { type: 'text' };

export interface QuoteOf { text: string; book: Pick<Book, 'id' | 'title' | 'author' | 'language' | 'format'>; app?: string }
export interface QuotePart { /** The picture as the fields stand now, whole. */ picture(): Promise<HTMLCanvasElement>; close(): void }
/** The most letters a picture takes: some two pages of a book. */
const MOST = 4000;
interface Kept { marks?: boolean; title?: boolean; /** Each book's translator, as written here (emptied: ''). */ by?: [book: string, translator: string][]; /** The fonts chosen («Customise»). */ fonts?: Fonts }
const load = (): Kept => { try { const v = JSON.parse(localStorage.getItem('kr.quote') ?? '{}') as Kept | null; return { ...v, by: Array.isArray(v?.by) ? v.by.filter((x) => Array.isArray(x) && x.every((s) => typeof s === 'string')) : [] }; } catch { return {}; } };
const keep = (p: Kept): void => { try { localStorage.setItem('kr.quote', JSON.stringify({ ...load(), ...p })); } catch { /* no room for it: not remembered */ } };

/** The quote's own part of the sheet, put into it (`quote-sheet` on the sheet shows it, in place of the rest). */
export function quotePart(sheet: ReturnType<typeof openSheet>, { text, book, app }: QuoteOf): QuotePart {
  ensureStyle('quote-css', CSS);
  const was = load(), picked = splitReply(text), long = picked.text.length > MOST;
  let gone = false, seq = 0, small = false, timer = 0, settle = 0, wanted = 0, fonts: Fonts = was.fonts && typeof was.fonts === 'object' ? was.fonts : {}; let full: Promise<HTMLCanvasElement> | null = null, coming: Promise<void> | null = null;
  const stage = h('div', { class: 'q-stage' });
  const drop = (c: HTMLCanvasElement): void => { c.width = c.height = 0; };
  const mount = (c: HTMLCanvasElement): void => { const old = stage.firstChild as HTMLCanvasElement | null; c.className = 'q-picture'; c.setAttribute('role', 'img'); c.setAttribute('aria-label', quote.value || t('snapAsQuote')); if (old) c.style.objectPosition = old.style.objectPosition; stage.replaceChildren(c); aim(); if (old) drop(old); };
  const now = (): Quote => ({ text: quote.value, reply: reply.value, title: title.checked ? book.title : '', author: author.value, translator: translator.value, marks: marks.checked, lang: book.language, app, fonts });
  /** The picture drawn again; the first time a small one before it (the page takes a moment), and once more when a face that
   *  was still on its way has come. */
  const redraw = (light = false): void => {
    clearTimeout(timer); timer = 0; const my = ++seq; coming = null; small = light; sides(); changed();
    const at = async (wide?: number): Promise<HTMLCanvasElement> => { const c = await draw(now(), wide, (faces) => { if (my === seq) coming = faces.then((come) => { if (come && my === seq && (!gone || wanted)) redraw(light); }); }); if (my === seq) mount(c); else drop(c); return c; };
    full = told.then(async () => { if (!stage.firstChild) { await at(SMALL); await new Promise((r) => setTimeout(r, 30)); } return at(light ? size() : undefined); });
    full.catch((e) => { if (my === seq) toast(String((e as Error).message ?? e), 'error'); });
  };
  /** While words are typed on a phone the picture is as large as it is seen there, and no larger: a whole one for each word held the
   *  keyboard up. The whole one comes once the field is left, or when it is asked for. */
  const size = (): number => Math.min(720, Math.max(SMALL, Math.round(stage.clientHeight * 0.7 * devicePixelRatio)));
  const typed = (): void => { sides(); clearTimeout(timer); timer = window.setTimeout(() => redraw(!!inHand() && !document.documentElement.classList.contains('pc')), 140); };
  /** (To be kept, it is waited for a while: the font just picked may still be on its way.) */
  const picture = async (): Promise<HTMLCanvasElement> => { wanted++; try { for (;;) { if (timer || small) redraw(); const at = seq; const c = await full!; if (coming) await Promise.race([coming, new Promise((r) => setTimeout(r, 8000))]); if (at === seq && !timer) return c; } } finally { wanted--; if (gone && !wanted) letGo(); } };

  /* The words. */
  let ids = 0; const field = (label: string, el: HTMLElement): HTMLElement => { el.id = `q-${++ids}`; return h('div', { class: 'field' }, h('label', { for: el.id }, label), el); };
  /** Its name in it while it is empty: the picture shows what it is once it is filled. */
  const within = (label: string, el: HTMLInputElement | HTMLTextAreaElement): HTMLElement => { el.placeholder = label; el.setAttribute('aria-label', label); return el; };
  const line = (value: string, on: () => void): HTMLInputElement => h('input', { type: 'text', value, maxlength: '200', autocomplete: 'off', oninput: on }) as HTMLInputElement;
  const lines = (rows: number, most: number, on: () => void): HTMLTextAreaElement => h('textarea', { rows: String(rows), maxlength: String(most), oninput: on }) as HTMLTextAreaElement;
  const quote = lines(3, MOST + 1, typed);
  quote.value = long ? picked.text.slice(0, MOST).replace(/\s+\S{0,40}$/, '') + '…' : picked.text;   // (cut at a word's end, where words stand apart)
  /* (One line, and as many more as are broken in it.) */
  const reply = lines(1, 200, () => { reply.rows = Math.min(4, reply.value.split('\n').length); typed(); }), author = line(book.author ?? '', typed); reply.value = picked.reply;
  /** Each field written from one side, all its lines alike, and the side the picture prints it from (a browser's own `auto` asks the first
   *  letter of each line). */
  const sides = (): void => { const rtl = isRtlText(quote.value || book.title); for (const [el, back] of [[quote, rtl], ...[reply, author, translator].map((x) => [x, fromRight(x.value, rtl)] as const)] as const) { const d = back ? 'rtl' : 'ltr'; if (el.dir !== d) el.dir = d; } };
  const wrote = was.by?.find(([id]) => id === book.id)?.[1];
  const translator = line(wrote ?? '', () => { keep({ by: [[book.id, translator.value.trim()] as [string, string], ...(load().by ?? []).filter(([id]) => id !== book.id)].slice(0, 60) }); typed(); });
  /* An EPUB that names its translator fills the field, unless something was written there for this book before. The first
     picture waits a moment for it. */
  let late = false;
  const named = wrote === undefined && book.format === 'epub' ? (async () => {
    const file = await db.getFile(book.id), who = file ? await (await import('../formats/epub')).epubTranslator(file, book.id) : [];
    if (who.length && !gone && !translator.value) { translator.value = who.join(listSep()).slice(0, 200); if (late) redraw(); }
  })().catch(() => undefined) : Promise.resolve();
  const told = Promise.race([named, new Promise<void>((r) => setTimeout(r, 300))]).then(() => { late = true; });
  const toggle = (label: string, on: boolean, kept: (v: boolean) => Kept): [HTMLElement, HTMLInputElement] => { const x = h('input', { type: 'checkbox', checked: on, onchange: () => { keep(kept(x.checked)); redraw(); } }) as HTMLInputElement; return [h('label', { class: 'row' }, h('span', { class: 'label' }, label), h('span', { class: 'switch' }, x, h('i'))), x]; };
  const [titleRow, title] = toggle(t('barItemTitle'), !!was.title, (v) => ({ title: v })), [marksRow, marks] = toggle(t('quoteMarks'), was.marks !== false, (v) => ({ marks: v }));

  /* «Customise»: the fonts (custom.ts), read when it is first opened. */
  const has = (p: PartName): boolean => p === 'quote' || !!(p === 'reply' ? reply.value : author.value + translator.value + (title.checked ? book.title : '') + (app ?? '')).trim(), words = () => quote.value || book.title;
  let custom: Promise<() => void> | null = null, part: PartName | 'all' = 'all'; const changed = (): void => { void custom?.then((look) => look(), () => undefined); };
  const fold = h('details', { class: 'fold q-custom' }, h('summary', null, icon('type'), t('customize'))) as HTMLDetailsElement;
  /** On a small screen the picture is larger than its room while its fonts are changed (quote.lazy.css): what is seen of it is the part in
   *  hand; of all of them, where they meet, the foot of the words, when they are too long to be seen whole. */
  const aim = (): void => {
    const c = stage.firstChild as HTMLCanvasElement | null, at = c && fold.open ? places.get(c) : undefined; if (!c || !at) return;
    const tall = c.clientWidth * c.height / c.width, seen = c.clientHeight, over = tall - seen, all = Object.values(at), air = 14;
    const [a, z] = (part === 'all' ? null : at[part]) ?? [Math.min(...all.map((x) => x[0])), Math.max(...all.map((x) => x[1]))];
    const top = (z - a) * tall + 2 * air <= seen ? (a + z) / 2 * tall - seen / 2 : part === 'all' ? z * tall + air - seen : a * tall - air;
    c.style.objectPosition = over > 1 ? `50% ${Math.min(1, Math.max(0, top / over)) * 100}%` : '';
  };
  fold.addEventListener('toggle', () => {
    sheet.el.classList.toggle('customising', fold.open); aim(); if (!fold.open) return;
    void (custom ??= import('./custom').then((m) => m.customPart(fold, { words, has, fonts: () => fonts, set: (f) => { fonts = f; keep({ fonts }); redraw(); }, show: (p) => { part = p; aim(); }, off: () => gone })))
      .then(() => { aim(); if (!gone && fold.open) fold.scrollIntoView({ block: 'start', behavior: 'smooth' }); }).catch((e) => { custom = null; toast(String((e as Error).message ?? e), 'error'); });
  });
  sheet.body.append(stage, h('div', { class: 'q-words' }, within(t('quoteText'), quote), h('p', { class: 'hint' }, t(long ? 'quoteLong' : 'quoteLines')), within(t('quoteReply'), reply), h('div', { class: 'q-pair' }, field(t('sortAuthor'), author), field(t('quoteTranslator'), translator)), h('div', { class: 'q-pair' }, titleRow, marksRow), fold));

  /* On a phone the picture gives way while words are typed (quote.lazy.css), the field in hand kept in sight under it. It takes
     its room again only once the finger that left the field is up: what it was put on would slip from under it. */
  const inHand = (): Element | null => { const e = document.activeElement; return e?.matches('.q-words textarea, .q-words input[type=text]') ? e : null; };
  const seen = (): void => { inHand()?.scrollIntoView({ block: 'nearest' }); aim(); };
  const room = (): void => { clearTimeout(settle); if (inHand()) { sheet.el.classList.add('typing'); requestAnimationFrame(seen); } else settle = window.setTimeout(() => { sheet.el.classList.remove('typing'); aim(); if (small) redraw(); }, 300); };
  window.addEventListener('resize', seen); sheet.body.addEventListener('focusin', room); sheet.body.addEventListener('focusout', room);

  redraw();
  // (A picture asked for as the sheet is closed is still drawn to its end.)
  return { picture, close: () => { gone = true; if (!wanted) seq++; clearTimeout(timer); clearTimeout(settle); window.removeEventListener('resize', seen); letGo(); void full?.catch(() => undefined).then(letGo); } };
}
