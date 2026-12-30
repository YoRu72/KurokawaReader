// The quote sheet: a passage picked in a book printed on an old page (src/quote/…), to save, share or copy as a picture. What
// it shows is the picture itself; the author and the translator stand under the words. Each book's translator is remembered.
import { db, type Book } from '../db';
import { listSep, t } from '../i18n';
import { h, icon, openSheet, toast } from '../ui/dom';
import { ensureStyle } from '../ui/lazycss';
import { canvasToBlob, copyImage, saveImage, shareFile } from '../ui/share';
import { draw, letGo, splitReply, type Quote } from './lay';
import CSS from './quote.lazy.css' with { type: 'text' };

export interface QuoteOf { text: string; book: Pick<Book, 'id' | 'title' | 'author' | 'language' | 'format'>; /** A new file's name, made as it is saved, without its ending. */ name: () => string; app?: string }
/** The most letters a picture takes: some two pages of a book. */
const MOST = 4000;
interface Kept { marks?: boolean; title?: boolean; /** Each book's translator, as written here (emptied: ''). */ by?: [book: string, translator: string][] }
const load = (): Kept => { try { return JSON.parse(localStorage.getItem('kr.quote') ?? '{}') as Kept; } catch { return {}; } };
const keep = (p: Kept): void => { try { localStorage.setItem('kr.quote', JSON.stringify({ ...load(), ...p })); } catch { /* no room for it: not remembered */ } };

export function quoteSheet({ text, book, name, app }: QuoteOf): void {
  ensureStyle('quote-css', CSS);
  const was = load(), picked = splitReply(text), long = picked.text.length > MOST;
  let gone = false, seq = 0, timer = 0, settle = 0; let full: Promise<HTMLCanvasElement> | null = null;
  const sheet = openSheet(t('alrQuote'), t('close'), { onClose: () => { gone = true; seq++; clearTimeout(timer); clearTimeout(settle); window.removeEventListener('resize', seen); letGo(); void full?.catch(() => undefined).then(letGo); } });
  sheet.el.classList.add('quote-sheet');

  const stage = h('div', { class: 'q-stage' });
  const drop = (c: HTMLCanvasElement): void => { c.width = c.height = 0; };
  const mount = (c: HTMLCanvasElement): void => { const old = stage.firstChild as HTMLCanvasElement | null; c.className = 'q-picture'; c.setAttribute('role', 'img'); c.setAttribute('aria-label', quote.value || t('alrQuote')); stage.replaceChildren(c); if (old) drop(old); };
  const now = (): Quote => ({ text: quote.value, reply: reply.value, title: title.checked ? book.title : '', author: author.value, translator: translator.value, marks: marks.checked, lang: book.language, app });
  /** The picture drawn again; the first time a small one before it (the page takes a moment). */
  const redraw = (): void => {
    clearTimeout(timer); timer = 0; const my = ++seq;
    const at = async (wide?: number): Promise<HTMLCanvasElement> => { const c = await draw(now(), wide); if (my === seq) mount(c); else drop(c); return c; };
    full = told.then(async () => { if (!stage.firstChild) { await at(480); await new Promise((r) => setTimeout(r, 30)); } return at(); });
    full.catch((e) => { if (my === seq) toast(String((e as Error).message ?? e), 'error'); });
  };
  const typed = (): void => { clearTimeout(timer); timer = window.setTimeout(redraw, 140); };
  /** The picture as the fields stand now, whole. */
  const picture = async (): Promise<HTMLCanvasElement> => { for (;;) { if (timer) redraw(); const at = seq; const c = await full!; if (at === seq && !timer) return c; } };

  /* The words. */
  let ids = 0; const field = (label: string, el: HTMLElement): HTMLElement => { el.id = `q-${++ids}`; return h('div', { class: 'field' }, h('label', { for: el.id }, label), el); };
  const line = (value: string, on: () => void): HTMLInputElement => h('input', { type: 'text', dir: 'auto', value, maxlength: '200', autocomplete: 'off', oninput: on }) as HTMLInputElement;
  const quote = h('textarea', { dir: 'auto', rows: '3', maxlength: String(MOST + 1), oninput: typed }) as HTMLTextAreaElement;
  quote.value = long ? picked.text.slice(0, MOST).replace(/\s+\S*$/, '') + '…' : picked.text;   // (cut at a word's end)
  const reply = line(picked.reply, typed), author = line(book.author ?? '', typed);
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

  sheet.body.append(stage, h('div', { class: 'q-words' }, field(t('quoteText'), quote), long ? h('p', { class: 'hint' }, t('quoteLong')) : '', field(t('quoteReply'), reply), h('div', { class: 'q-pair' }, field(t('sortAuthor'), author), field(t('quoteTranslator'), translator)), h('div', { class: 'q-pair' }, titleRow, marksRow)));

  /* Copy, share, save: the sheet stays open. */
  const act = (el: HTMLButtonElement, type: 'image/png' | 'image/jpeg', use: (b: Blob, file: string) => Promise<unknown>): HTMLButtonElement => { el.addEventListener('click', async () => { if (el.disabled) return; el.disabled = true; try { await use(await canvasToBlob(await picture(), type, 0.94), `${name()}.jpg`); } catch (e) { toast(String((e as Error).message ?? e), 'error'); } finally { el.disabled = false; } }); return el; };
  sheet.actions.append(
    act(h('button', { type: 'button', class: 'btn small' }, icon('copy'), t('copyImage')), 'image/png', async (b) => { if (await copyImage(b)) toast(t('copied')); }),
    act(h('button', { type: 'button', class: 'btn small' }, icon('share'), t('shareText')), 'image/jpeg', (b, f) => shareFile(b, f, book.title)),
    act(h('button', { type: 'button', class: 'btn small primary' }, icon('download'), t('saveImage')), 'image/jpeg', (b, f) => saveImage(b, f)));

  /* On a phone the picture gives way while words are typed (quote.lazy.css), the field in hand kept in sight under it. It takes
     its room again only once the finger that left the field is up: what it was put on would slip from under it. */
  const inHand = (): Element | null => { const e = document.activeElement; return e?.matches('.q-words textarea, .q-words input[type=text]') ? e : null; };
  const seen = (): void => inHand()?.scrollIntoView({ block: 'nearest' });
  const room = (): void => { clearTimeout(settle); if (inHand()) { sheet.el.classList.add('typing'); requestAnimationFrame(seen); } else settle = window.setTimeout(() => sheet.el.classList.remove('typing'), 300); };
  window.addEventListener('resize', seen); sheet.body.addEventListener('focusin', room); sheet.body.addEventListener('focusout', room);

  redraw();
}
