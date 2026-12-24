// A font tried on the open page itself: the sheet out of the way, the page drawn in the font, a bar below it to say for
// which letters and for which books — and to keep it, or go back to the list. Nothing is stored until it is kept.
import { h, icon, iconButton } from '../ui/dom';
import { t } from '../i18n';
import { pushLayer } from '../ui/backstack';
import { offerOptionsUndo, stepCount } from '../ui/optionsundo';
import { fontTrial, getSettings, tryFonts, updateForAll, updateForBook } from '../settings';
import type { CustomFont, FontScript } from '../fonts';
import { openBook } from './open';
import { btn, handWord, handsIn, pageText, putInForce, scopeField, scopeNow } from './bits';

export interface Shown { name: string; /** The CSS family its faces stand under. */ css: string; hands: FontScript[]; /** Kept now (or already one of the reader's own). */ keep(): Promise<CustomFont | null>; mine?: boolean }
let end: (() => void) | null = null;
export const trialOn = (): boolean => !!end;
/** `back`: to the list again; `done`: kept and in force. */
export function startTrial(f: Shown, o: { back(): void; done(font: CustomFont): void }): void {
  end?.(); const root = document.documentElement; const inPage = handsIn(pageText()); const can = f.hands.length ? f.hands : (['latin'] as FontScript[]);
  // (Tried for the letters the page is written in that the font has; else for its own.)
  const on = new Set<FontScript>(can.filter((x) => inPage[0] === x)); if (!on.size) on.add(can.find((x) => inPage.includes(x)) ?? can[0]);
  /** The book's own styles name its fonts, so what is chosen shows nowhere on the screen: said, with the way out. */
  const hidden = (): boolean => {
    const b = openBook(); if (b?.kind !== 'text' || !getSettings().publisherStyles) return false;
    const seen = [...b.root.querySelectorAll<HTMLElement>('.kr-content :is(p, li, h1, h2, h3)')].filter((e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.bottom > 0 && r.top < innerHeight; }).slice(0, 40);
    return seen.length > 0 && !seen.some((e) => getComputedStyle(e).fontFamily.includes(f.css));
  };
  const plain = (): void => { (scopeNow() === 'book' ? updateForBook : updateForAll)({ publisherStyles: false }); openBook()?.root.dispatchEvent(new CustomEvent('kr-rerender', { bubbles: true })); draw(); };
  const wear = (): void => tryFonts(Object.fromEntries([...on].map((x) => [x, f.css]))); let busy = false; let failed = false;
  const bar = h('div', { class: 'sheet ff-bar', role: 'dialog', 'aria-label': f.name }); const off = pushLayer(() => leave(), bar);
  const close = (): void => { end = null; off(); window.removeEventListener('keydown', key, true); bar.remove(); root.classList.remove('ff-trying'); };
  const leave = (): void => { close(); tryFonts({}); o.back(); };
  const keep = async (): Promise<void> => {
    if (busy) return; busy = true; failed = false; draw(); const font = await f.keep().catch(() => null); if (!font) { busy = false; failed = true; draw(); return; }
    const n = stepCount(); close(); tryFonts({}); putInForce(font.id, [...on]); o.done(font); offerOptionsUndo(t('ffInUse', { name: font.name }), () => undefined, n);
  };
  const draw = (): void => {
    const chips = can.length > 1 ? h('div', { class: 'ff-hands', role: 'group', 'aria-label': t('ffFor') }, ...can.map((x) => h('button', { type: 'button', class: 'chip' + (on.has(x) ? ' on' : ''), 'data-hand': x, 'aria-pressed': String(on.has(x)), onclick: () => { if (on.has(x)) { if (on.size > 1) on.delete(x); } else on.add(x); wear(); draw(); } }, handWord(x)))) : null;
    bar.replaceChildren(h('div', { class: 'ff-bar-top' }, iconButton('back', t('ffBackToList'), leave), h('b', { dir: 'auto', style: { fontFamily: `'${f.css}', var(--font-ui)` } }, f.name), h('small', null, t('ffTrying'))),
      ...(hidden() ? [h('div', { class: 'ff-bar-note' }, h('span', null, t('ffLookHides')), btn(null, t('ffLookOff'), 'ff-look-off', plain, 'outlined'))] : []),
      // (Said here: a word over the page would lie under this bar.)
      ...(failed ? [h('div', { class: 'ff-bar-note bad', role: 'alert' }, t('ffKeepFailed', { name: f.name }))] : []),
      h('div', { class: 'ff-bar-row' }, chips, scopeField(draw), h('button', { type: 'button', class: 'btn primary', 'data-act': 'ff-keep', disabled: busy || undefined, onclick: () => void keep() }, icon('check'), t(f.mine ? 'ffUse' : 'ffKeepUse'))));
  };
  const key = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); leave(); } };
  root.classList.add('ff-trying'); document.body.append(bar); window.addEventListener('keydown', key, true); end = () => { close(); tryFonts({}); }; wear(); draw(); bar.querySelector<HTMLElement>('[data-act="ff-keep"]')?.focus({ preventScroll: true });
}
/** The book left or the sheet closed from outside while a font is tried. */
export function stopTrial(): void { end?.(); if (Object.keys(fontTrial()).length) tryFonts({}); }
