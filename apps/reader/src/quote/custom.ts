// «Customise», under a quote picture's words: the font of the whole picture or of one part of it — the quote, the line under it, the
// names. The picture's own, the one the reader reads in, one of their own (a file may be added here), another of the app's: each
// shown in its own letters, and on the picture as soon as it is picked. Loaded when it is first opened.
import { fetchExtra, isKept } from '../fontextras';
import { installed } from '../fontfind/bookfonts';
import { FONT_FILES, takeFiles } from '../fontfind/bits';
import { handsOf } from '../fontfind/keep';
import { facesSync, fontsSync, listFonts, type CustomFont } from '../fonts';
import { localDigits, t } from '../i18n';
import { confirmSheet, h, icon, toast } from '../ui/dom';
import { fontItems, segmented } from '../ui/options';
import { SCRIPTS, type ScriptName } from '../../../../shared/font-ts/facts';
import { PARTS, bring, choiceOf, type Fonts, type PartName } from './faces';
import { scriptOf } from './lay';

/** The font of the picture the quote's look was made after: a paid one, which the app cannot bring. In use where the reader has it:
 *  installed on the device (by either of the names it goes by), or its file among their own. */
const PAID = 'Garamond Premier Pro', PAID_NAMES = [PAID, 'Garamond Premr Pro'];
const same = (name: string): string => name.toLowerCase().replace(/[^a-z]/g, '');

/** The script most of the words' letters are of: what a font needs to draw them. */
function needed(words: string): ScriptName | undefined {
  const n = new Map<ScriptName, number>(), all = Object.entries(SCRIPTS) as [ScriptName, (typeof SCRIPTS)[ScriptName]][];
  for (const c of words.slice(0, 600)) { const k = c.codePointAt(0)!; for (const [s, { ranges }] of all) if (ranges.some(([a, z]) => k >= a && k <= z)) n.set(s, (n.get(s) ?? 0) + 1); }
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** `words`: the quote's; `has`: whether a part stands in the picture now; `set`: a choice made, to be kept and drawn; `show`: the part in
 *  hand, to be seen; `off`: the sheet is closed. */
export interface CustomOf { words(): string; has(p: PartName): boolean; fonts(): Fonts; set(f: Fonts): void; show(p: PartName | 'all'): void; off(): boolean }
/** Put into `el`. The answer, called when the words change, draws it anew where they are of another script now, or a part of the picture
 *  came or went. */
export function customPart(el: HTMLElement, o: CustomOf): () => void {
  let of: PartName | 'all' = 'all', few = 12, turn = 0, stood = ''; const tried = new Set<string>(), script = () => scriptOf(o.words()), stands = (): string => [script(), needed(o.words()), ...PARTS.map((p) => o.has(p))].join(), names: Record<PartName | 'all', string> = { all: t('quoteAll'), quote: t('quoteText'), reply: t('quoteLine'), names: t('quoteNames') };
  const files = h('input', { type: 'file', accept: FONT_FILES, multiple: true, hidden: true }) as HTMLInputElement, tabs = h('div', { class: 'segmented q-of', role: 'group', 'aria-label': t('customize') }), list = h('div', { class: 'segmented q-faces', role: 'group', 'aria-label': t('fonts') });
  el.append(tabs, list, files);
  const parts = (): readonly PartName[] => (of === 'all' ? PARTS : [of]);
  /** The font in force for a part: '' the picture's own. Of all of them, null when they are not of one font. */
  const fontOf = (p: PartName): string => { const s = script(), v = o.fonts()[s]?.[p]; return v && choiceOf(s, v) ? v : ''; };
  const now = (): string | null => { const at = parts().filter((p) => o.has(p)).map(fontOf); return at.every((v) => v === at[0]) ? at[0] : null; };
  /** Whether a font of the reader's draws the words: many an Arabic one has Latin letters too, one of signs has none. (One whose file was
   *  not read for that yet: by the list it stands in.) */
  const draws = (f: CustomFont, need = needed(o.words())): boolean => { const l = facesSync(f.id).flatMap((x) => x.scripts ?? []); return !f.scripts ? f.script === script() : need ? l.includes(need) : handsOf(l).includes(script()); };
  const put = (v: string, at = parts()): void => {
    turn++; const s = script(), f = { ...o.fonts()[s] }; for (const p of at) if (v) f[p] = v; else delete f[p];
    o.set({ ...o.fonts(), [s]: f }); draw(); if (v) void bring(s, v).then((ok) => { if (!ok && !o.off()) toast(t('fontFetchFailed'), 'error', 5000); });
  };
  /** One of the optional fonts not on the device yet: fetched, then put on what it was picked for, unless another was picked meanwhile. */
  const pick = async (v: string): Promise<void> => {
    const ex = v.startsWith('extra:') ? v.slice(6) : ''; if (!ex || isKept(ex)) { put(v); return; }
    const my = ++turn, s = script(), at = parts(), got = fetchExtra(ex).then(() => true, () => false); draw(); const here = await got; if (o.off()) return;
    if (here && my === turn && s === script()) put(v, at); else { if (!here) toast(t('fontExtraFailed'), 'error', 5000); draw(); }
  };
  files.addEventListener('change', async () => {
    const l = await takeFiles(files), f = l.find((x) => draws(x)); if (!l.length || o.off()) return;
    if (f) put(`custom:${f.id}`); else { toast(t('quoteFontLacks', { name: l[0].name }), 'error', 6000); draw(); }
  });
  function draw(): void {
    stood = stands(); const s = script(), need = needed(o.words()); if (of !== 'all' && !o.has(of)) { of = 'all'; o.show(of); }
    const on = now(), buttons = () => [...el.querySelectorAll('button')], was = buttons(), held = was.findIndex((b) => b === document.activeElement); for (const p of PARTS) tried.add(fontOf(p));
    const arabic = s === 'arabic', chip = (v: string, label: string, family?: string): HTMLElement => h('button', { type: 'button', 'data-font': v, 'aria-pressed': String(v === on), onclick: () => put(v), style: family ? { fontFamily: family, fontSize: arabic ? '16px' : undefined } : undefined }, label);
    const add = (label: string, run: () => void): HTMLElement => h('button', { type: 'button', class: 'fx-get', onclick: run }, icon('plus'), h('span', { dir: 'auto' }, label));
    const reading = choiceOf(s, 'reading'), { items, more } = fontItems(s, on ?? '', few, (f) => (!draws(f, need) ? 0 : tried.has(`custom:${f.id}`) ? 3 : f.script === s ? 2 : 1));
    // (The paid one: not said twice where its file is among the reader's own.)
    const paid = s === 'latin' && !fontsSync().some((f) => !f.damaged && [f.name, ...(f.names ?? [])].some((n) => PAID_NAMES.some((x) => same(n).startsWith(same(x))))), here = paid ? PAID_NAMES.find(installed) : undefined;
    const shown = (own: boolean): Element[] => [...segmented(items.filter(([v]) => /^(custom|system):/.test(v) === own && v !== 'publisher' && !(s === 'cjk' && v === 'system') && v !== `system:${here}`), on ?? '-', (v) => void pick(v), arabic).children];
    list.replaceChildren(chip('', t('quoteOwnFont'), arabic ? "'Uthman TN1'" : s === 'latin' ? "'EB Garamond'" : undefined), ...(reading ? [chip('reading', t('quoteReading'), reading.family)] : []),
      ...(here ? [chip(`system:${here}`, PAID, `'${here}'`)] : paid ? [add(PAID, () => void confirmSheet({ title: PAID, lines: [t('quotePaidFont')], ok: t('addFontFile'), icon: 'plus', plain: true }).then((yes) => { if (yes) files.click(); }))] : []),
      ...shown(true), ...(more ? [h('button', { type: 'button', onclick: () => { few += 24; draw(); } }, t('ffMoreN', { n: localDigits(more) }))] : []), add(t('addFontFile'), () => files.click()), ...shown(false));
    tabs.replaceChildren(...(['all', ...PARTS] as const).map((p) => h('button', { type: 'button', 'data-of': p, 'aria-pressed': String(p === of), disabled: (p !== 'all' && !o.has(p)) || undefined, onclick: () => { of = p; o.show(p); draw(); } }, names[p])));
    // (The button in hand, for a keyboard: made anew with the others. Of two that say the same, the one picked; where it is gone, what
    // stands in its place.)
    if (held >= 0) { const l = buttons(), like = l.filter((b) => b.textContent === was[held].textContent); (like.find((b) => b.getAttribute('aria-pressed') === 'true') ?? like[0] ?? l[held])?.focus({ preventScroll: true }); }
  }
  void listFonts().then(() => { if (!o.off()) draw(); });
  draw(); return () => { if (stands() !== stood) draw(); };
}
