// The small pieces the parts of the Fonts page are made of: the framed search field, the user's sample line, a sample
// drawn in its font, a font's menu, the button that uses it.
import { h, icon, iconButton, keepEvent, openSheet, toast } from '../ui/dom';
import { t, localDigits } from '../i18n';
import type { ShelfFont } from '../player/fontNet/shelf';
import type { ScriptName } from '../../../../shared/font-ts/facts';
import { faceAttrs } from './faces';
import { lineFor, typed, type Samples, type Written } from './samples';
import { faceOf, isDamaged, type Family } from './families';
import * as A from './act';
import type { Ctx, Side } from './ctx';

/** A search field in its frame, its clear button in it. */
export function searchField(label: string, onInput: (v: string) => void, cls = ''): { el: HTMLElement; input: HTMLInputElement; set(v: string): void } {
  const x = iconButton('close', t('fpClear'), () => { set(''); onInput(''); input.focus(); }); x.classList.add('fp-x'); x.hidden = true;
  const input = h('input', { type: 'search', class: 'field', dir: 'auto', placeholder: label, 'aria-label': label, enterkeyhint: 'search', autocomplete: 'off', spellcheck: false, oninput: () => { x.hidden = !input.value; onInput(input.value); } }) as HTMLInputElement;
  const set = (v: string): void => { input.value = v; x.hidden = !v; }; return { el: h('label', { class: `fp-search ${cls}` }, icon('search'), input, x), input, set };
}
/** The user's own line, Arabic or Latin: what every font is shown in. */
export function sampleBar(c: Ctx): HTMLElement {
  const input = h('input', { type: 'text', class: 'field fp-line-in', maxlength: 120, 'aria-label': t('fpYourText'), title: t('fpYourText'), autocomplete: 'off', spellcheck: false, oninput: () => c.setSamples(typed(c.samples(), input.value)), onchange: () => showLine(bar, c.samples(), true) }) as HTMLInputElement;
  const way = (w: Written, face: string, name: string): HTMLElement => h('button', { type: 'button', class: 'fp-way', 'data-way': w, 'aria-label': name, title: name, onclick: () => { c.setSamples({ ...c.samples(), on: w }); showLine(bar, c.samples(), true); } }, face);
  const bar = h('div', { class: 'fp-line' }, h('div', { class: 'fp-ways', role: 'group', 'aria-label': t('fpYourText') }, way('arabic', 'ع', t('fnForArabic')), way('latin', 'A', t('fnForLatin'))), input, icon('pencil')); showLine(bar, c.samples(), true); return bar;
}
export function showLine(bar: Element, s: Samples, force = false): void {
  const i = bar.querySelector<HTMLInputElement>('.fp-line-in'); if (i && (force || document.activeElement !== i)) { i.value = s[s.on]; i.dir = s.on === 'arabic' ? 'rtl' : 'ltr'; }
  for (const b of bar.querySelectorAll<HTMLElement>('.fp-way')) b.setAttribute('aria-pressed', String(b.dataset.way === s.on));
}
/** The user's line drawn in a file of the device. */
export function sampleOf(c: Ctx, f: ShelfFont, scripts: ScriptName[], o: { cls?: string; weight?: number; text?: string } = {}): HTMLElement {
  const l = lineFor(scripts, c.samples()); const bad = isDamaged(f); const a = bad ? { 'data-st': 'bad' } : faceAttrs(f);
  return h('span', { class: `fp-sample ${o.cls ?? ''}`, dir: l.dir, ...a, ...(o.weight && 'style' in a ? { style: { ...a.style, fontWeight: String(o.weight) } } : {}), 'data-why': t(bad ? 'fpDamagedOne' : 'fpNoDraw'), 'data-big': t('fpBigFile') }, o.text ?? l.text);
}
/** …and in a font tried (its CSS family known already). */
export function sampleIn(c: Ctx, css: string, scripts: ScriptName[], o: { cls?: string; weight?: number; text?: string } = {}): HTMLElement {
  const l = lineFor(scripts, c.samples()); return h('span', { class: `fp-sample ${o.cls ?? ''}`, dir: l.dir, 'data-st': 'on', style: { fontFamily: `"${css}", var(--fp-blank)`, ...(o.weight ? { fontWeight: String(o.weight) } : {}) } }, o.text ?? l.text);
}
export const sideOf = (f: Family): Side => { const x = faceOf(f); return { id: x.ref, name: f.name, font: x, scripts: f.scripts }; };
export const ring = (): HTMLElement => h('span', { class: 'kt-fn-ring', role: 'progressbar', 'aria-label': t('checking') });
export function emptyState(glyph: string, title: string, line: string, ...acts: (HTMLElement | null)[]): HTMLElement {
  return h('div', { class: 'empty fp-empty' }, h('div', { class: 'glyph' }, icon(glyph)), h('h2', null, title), line ? h('p', null, line) : null, acts.some(Boolean) ? h('div', { class: 'actions' }, ...acts) : null);
}
export const btn = (ic: string | null, label: string, act: string, run: (e: MouseEvent) => void, cls = 'tonal'): HTMLButtonElement => h('button', { type: 'button', class: `btn ${cls}`, 'data-act': act, onclick: run }, ic ? icon(ic) : null, h('span', null, label)) as HTMLButtonElement;

/** Used for subtitles from now on, or no longer; said, with Undo. */
export async function toggleSubs(c: Ctx, f: Family): Promise<void> {
  const { getPrefs, updatePrefs } = await import('../player/prefs'); const was = getPrefs().subFont; const off = A.usesOf(f).subs; if (!(await A.useForSubs(off ? null : f))) return; c.redraw();
  toast(t(off ? 'fpSubsOff' : 'fpSubsOn', { name: f.name }), 'info', 5000, { label: t('undoAct'), run: () => { updatePrefs({ subFont: was }); c.redraw(); } });
}
export async function toggleApp(c: Ctx, f: Family): Promise<void> {
  const { getSettings, updateSettings } = await import('../settings'); const was = getSettings().uiFontOwn; const off = A.usesOf(f).app; if (!(await A.useForApp(off ? null : f, faceOf(f)))) return;
  if (!off && !f.files.some((x) => x.id)) await c.reload(); c.redraw(); toast(t(off ? 'fpAppOff' : 'fpAppOn', { name: f.name }), 'info', 5000, { label: t('undoAct'), run: () => { updateSettings({ uiFontOwn: was }); c.redraw(); } });
}
export async function removeFamily(c: Ctx, l: ShelfFont[], name: string): Promise<void> { await A.removeFiles(l, name, () => void c.reload()); }

/** Everything that can be done with a font, in a small menu at the pointer (a sheet's rows on a phone). */
export async function familyMenu(c: Ctx, f: Family, e: Event, o: { select?: () => void; opened?: boolean } = {}): Promise<void> {
  keepEvent(e); const own = f.files.filter((x) => x.id); const use = A.usesOf(f); const at = c.mode === 'windows' ? await A.installedOf(own) : []; const path = f.files.find((x) => x.path)?.path;
  const { menuCards } = await import('../views/menuCards'); const m = openSheet(f.name, t('close'), { stack: true, at: e, menu: true }); m.el.classList.add('fp-menu'); const M = menuCards(m);
  const first = M.card(); if (!o.opened) first.row('eye', t('open'), () => c.open({ key: f.key }), { act: 'fp-open' });
  if (!o.opened && !f.damaged) {
    first.row('subtitles', t(use.subs ? 'fpUsedSubs' : 'fpUseSubs'), () => void toggleSubs(c, f), { act: 'fp-subs', on: use.subs });
    first.row('type', t(use.app ? 'fpUsedApp' : 'fpUseApp'), () => void toggleApp(c, f), { act: 'fp-app', on: use.app });
    first.row('columns', t('fpCompareAdd'), () => c.toggleSide(sideOf(f)), { act: 'fp-side' });
  }
  if (o.select) first.row('check', t('fpSelect'), o.select, { act: 'fp-select' });
  const file = M.card();
  if (c.mode === 'phone' && own.length) file.row('folder', t('fnSaveToFolder'), () => void A.keepOut(own), { act: 'fn-save' });
  if (c.mode === 'windows' && own.length && at.length < own.length) file.row('download', t('fnInstall'), () => void A.keepOut(own).then(() => c.redraw()), { act: 'fn-install' });
  if (c.mode === 'windows' && at.length) file.row('close', t('fnUninstall'), () => void A.takeOut(at, f.name).then(() => c.redraw()), { act: 'fn-uninstall' });
  file.row(c.shares ? 'share' : 'download', t(c.shares ? 'share' : 'fpSaveCopy'), () => void A.share(f.files), { act: 'fp-share' });
  if (path && A.canReveal()) file.row('external', t('showInFolder'), () => void A.reveal(path), { act: 'fp-reveal' });
  file.row('copy', t('fpCopyName'), () => void navigator.clipboard?.writeText(f.files[0].families[0] ?? f.name).then(() => toast(t('copied'))).catch(() => undefined), { act: 'fp-copy' });
  if (own.length) M.card().row('trash', t('remove'), () => void removeFamily(c, own, f.name), { act: 'fn-remove', danger: true });
}
export const count = (n: number): string => localDigits(n);
