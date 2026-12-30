// «Customise», under a quote picture's words: the font of the whole picture or of one part of it — the quote, the line under it, the
// names. The picture's own, the one the reader reads in, one of their own (a file may be added here), another of the app's: each
// shown in its own letters, and on the picture as soon as it is picked. Loaded when it is first opened.
import { fetchExtra, isKept } from '../fontextras';
import { installed } from '../fontfind/bookfonts';
import { FONT_FILES, scriptsHands, takeFiles } from '../fontfind/bits';
import { fontsSync, listFonts, type FontScript } from '../fonts';
import { localDigits, t } from '../i18n';
import { confirmSheet, h, icon, toast } from '../ui/dom';
import { fontItems, segmented } from '../ui/options';
import { PARTS, bring, choiceOf, type Fonts, type PartName } from './faces';

/** The font of the picture the quote's look was made after: a paid one, which the app cannot bring. In use where the reader has it:
 *  installed on the device (by either of the names it goes by), or its file among their own. */
const PAID = 'Garamond Premier Pro', PAID_NAMES = [PAID, 'Garamond Premr Pro'];
const same = (name: string): string => name.toLowerCase().replace(/[^a-z]/g, '');

/** `has`: whether a part stands in the picture now; `set`: a choice made, to be kept and drawn; `off`: the sheet is closed. */
export interface CustomOf { script(): FontScript; has(p: PartName): boolean; fonts(): Fonts; set(f: Fonts): void; off(): boolean }
/** Put into `el`; the answer draws it anew: the words are of another script, or a part of the picture came or went. */
export function customPart(el: HTMLElement, o: CustomOf): () => void {
  let of: PartName | 'all' = 'all', few = 12; const names: Record<PartName | 'all', string> = { all: t('quoteAll'), quote: t('quoteText'), reply: t('quoteLine'), names: t('quoteNames') };
  const files = h('input', { type: 'file', accept: FONT_FILES, multiple: true, hidden: true }) as HTMLInputElement, tabs = h('div', { class: 'segmented q-of', role: 'group', 'aria-label': t('customize') }), list = h('div', { class: 'segmented q-faces', role: 'group', 'aria-label': t('fonts') });
  el.append(tabs, list, files);
  const parts = (): readonly PartName[] => (of === 'all' ? PARTS : [of]);
  /** The font in force for what is being changed: '' the picture's own, null when its parts are not of one font. */
  const now = (): string | null => { const s = o.script(), at = parts().map((p) => { const v = o.fonts()[s]?.[p]; return v && choiceOf(s, v) ? v : ''; }); return at.every((v) => v === at[0]) ? at[0] : null; };
  const put = (v: string): void => {
    const s = o.script(), f = { ...o.fonts()[s] }; for (const p of parts()) if (v) f[p] = v; else delete f[p];
    o.set({ ...o.fonts(), [s]: f }); draw(); if (v) void bring(s, v).then((ok) => { if (!ok && !o.off()) toast(t('fontFetchFailed'), 'error', 5000); });
  };
  /** One of the optional fonts not on the device yet: fetched, then put on the picture. */
  const pick = async (v: string): Promise<void> => {
    const ex = v.startsWith('extra:') ? v.slice(6) : ''; if (!ex || isKept(ex)) { put(v); return; }
    const s = o.script(), at = of, got = fetchExtra(ex).then(() => true, () => false); draw();
    if (await got) { if (!o.off() && s === o.script() && at === of) put(v); else if (!o.off()) draw(); } else if (!o.off()) { toast(t('fontExtraFailed'), 'error', 5000); draw(); }
  };
  files.addEventListener('change', async () => {
    const f = (await takeFiles(files))[0]; if (!f || o.off()) return;
    if (scriptsHands(f).includes(o.script())) put(`custom:${f.id}`); else { toast(t('quoteFontLacks', { name: f.name }), 'error', 6000); draw(); }
  });
  function draw(): void {
    const s = o.script(); if (of !== 'all' && !o.has(of)) of = 'all'; const on = now(), held = document.activeElement, key = held && el.contains(held) ? held.textContent : null;
    tabs.replaceChildren(...(['all', ...PARTS] as const).map((p) => h('button', { type: 'button', 'data-of': p, 'aria-pressed': String(p === of), disabled: (p !== 'all' && !o.has(p)) || undefined, onclick: () => { of = p; draw(); } }, names[p])));
    const arabic = s === 'arabic', chip = (v: string, label: string, family?: string): HTMLElement => h('button', { type: 'button', 'data-font': v, 'aria-pressed': String(v === on), onclick: () => put(v), style: family ? { fontFamily: family, fontSize: arabic ? '16px' : undefined } : undefined }, label);
    const add = (label: string, run: () => void): HTMLElement => h('button', { type: 'button', class: 'fx-get', onclick: run }, icon('plus'), h('span', { dir: 'auto' }, label));
    const reading = choiceOf(s, 'reading'), { items, more } = fontItems(s, on ?? '', few);
    // (The paid one: not said twice where its file is among the reader's own.)
    const paid = s === 'latin' && !fontsSync().some((f) => !f.damaged && [f.name, ...(f.names ?? [])].some((n) => PAID_NAMES.some((x) => same(n).startsWith(same(x))))), here = paid ? PAID_NAMES.find(installed) : undefined;
    const shown = (own: boolean): Element[] => [...segmented(items.filter(([v]) => /^(custom|system):/.test(v) === own && v !== 'publisher' && !(s === 'cjk' && v === 'system') && v !== `system:${here}`), on ?? '-', (v) => void pick(v), arabic).children];
    list.replaceChildren(chip('', t('quoteOwnFont'), arabic ? "'Uthman TN1'" : s === 'latin' ? "'EB Garamond'" : undefined), ...(reading ? [chip('reading', t('quoteReading'), reading.family)] : []),
      ...(here ? [chip(`system:${here}`, PAID, `'${here}'`)] : paid ? [add(PAID, () => void confirmSheet({ title: PAID, lines: [t('quotePaidFont')], ok: t('addFontFile'), icon: 'plus', plain: true }).then((yes) => { if (yes) files.click(); }))] : []),
      ...shown(true), ...(more ? [h('button', { type: 'button', onclick: () => { few += 24; draw(); } }, t('ffMoreN', { n: localDigits(more) }))] : []), add(t('addFontFile'), () => files.click()), ...shown(false));
    // (The button in hand, for a keyboard: made anew with the others.)
    if (key !== null) [...el.querySelectorAll('button')].find((b) => b.textContent === key)?.focus({ preventScroll: true });
  }
  void listFonts().then(() => { if (!o.off()) draw(); });
  draw(); return draw;
}
