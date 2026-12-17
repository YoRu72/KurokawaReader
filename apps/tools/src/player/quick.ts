// The player's quick menus beside their bar buttons (another player's): Auto-skip — intros, recaps, credits and
// previews skipped by themselves, each a switch, «All» above them —; the picture's shape — every aspect, the fine zoom
// for an ultrawide's black bars —; RTX and HDR — «HDR to SDR», RTX Video HDR and RTX Super Resolution, the video opened
// again at its place to apply them (mpv takes them as it starts) —; and the choice of a «last seconds» clip with or
// without its subtitles. A computer: a panel by the button (pc/popover.ts); a phone: the player's menu, its rows 48 px.
// Loaded only when one is opened.
import { h } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import { skipPrefs } from './skipPrefs';
import { openPop, popHead } from './pc/popover';
import { openMenu } from './menu/host';
import { getPrefs } from './prefs';
import { clampZoom } from './picMath';
import { setDecoding } from './decodingState';
import type { PlayerApi } from './core';

export interface SwRow { id: string; label: string; hint?: string; on(): boolean; set(v: boolean): void; disabled?(): boolean }
const pc = (): boolean => document.documentElement.classList.contains('pc');

/** A list of switches: a computer's panel by its button, a phone's menu. `all`: one switch above for every row. */
export function switchMenu(api: PlayerApi, o: { id: string; title: string; anchor: HTMLElement | null; rows: SwRow[]; all?: string; foot?: string; changed?(): void }): void {
  const rows = o.rows; const allOn = () => rows.every((r) => r.on());
  if (pc()) {
    const paint = (box: HTMLElement) => { for (const b of box.querySelectorAll<HTMLElement>('[data-sw]')) { const r = rows.find((x) => x.id === b.dataset.sw); const on = r ? r.on() : allOn(); b.setAttribute('aria-checked', String(on)); if (r?.disabled) (b as HTMLButtonElement).disabled = r.disabled(); } };
    const line = (id: string, label: string, hint: string | undefined, run: () => void) => h('button', { type: 'button', role: 'switch', class: 'pcx-pop-row pcx-sw-row', 'data-sw': id, 'aria-checked': 'false', onclick: run },
      h('span', { class: 'pcx-sw-l' }, h('span', { dir: 'auto' }, label), hint ? h('small', { dir: 'auto' }, hint) : null), h('span', { class: 'pcx-switch', 'aria-hidden': 'true' }, h('i')));
    openPop(api, { id: o.id, label: o.title, width: 300, cls: 'pcx-swmenu', anchor: o.anchor, build: (pop) => {
      const list = h('div', { class: 'pcx-pop-list' });
      const redo = () => { paint(pop.el); o.changed?.(); };
      if (o.all) list.append(line('*', o.all, undefined, () => { const v = !allOn(); rows.forEach((r) => { if (!r.disabled?.()) r.set(v); }); redo(); }), h('div', { class: 'pcx-sb-hr' }));
      for (const r of rows) list.append(line(r.id, r.label, r.hint, () => { r.set(!r.on()); redo(); }));
      pop.el.append(h('div', { class: 'pcx-pop-sec' }, popHead(o.title), list, ...(o.foot ? [h('p', { class: 'pcx-pop-note', dir: 'auto' }, o.foot)] : []))); paint(pop.el);
    } });
    return;
  }
  const sh = openMenu(o.title, { id: o.id });
  const inputs: [SwRow | null, HTMLInputElement][] = [];
  const paint = () => { for (const [r, i] of inputs) { i.checked = r ? r.on() : allOn(); if (r?.disabled) i.disabled = r.disabled(); } o.changed?.(); };
  const row = (r: SwRow | null, label: string, hint?: string) => { const i = h('input', { type: 'checkbox', role: 'switch', onchange: () => { if (r) r.set(i.checked); else rows.forEach((x) => { if (!x.disabled?.()) x.set(i.checked); }); paint(); } }) as HTMLInputElement; inputs.push([r, i]);
    return h('label', { class: 'row switch-row', 'data-sw': r?.id ?? '*' }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), i); };
  sh.body.append(...(o.all ? [row(null, o.all)] : []), ...rows.map((r) => row(r, r.label, r.hint)), ...(o.foot ? [h('p', { class: 'hint' }, o.foot)] : []));
  paint();
}

// ---- auto-skip
type Kind = 'intro' | 'recap' | 'outro' | 'preview';
export const SKIP_KINDS: [Kind, 'askIntros' | 'askRecaps' | 'askCredits' | 'askPreviews'][] = [['intro', 'askIntros'], ['recap', 'askRecaps'], ['outro', 'askCredits'], ['preview', 'askPreviews']];
/** How many of the parts are skipped by themselves now. */
export const autoSkipCount = (): number => { const m = skipPrefs().mode; return SKIP_KINDS.filter(([k]) => m[k] === 'auto').length; };
const setAuto = (k: Kind, v: boolean) => updateSettings({ playerSkip: { ...(getSettings().playerSkip ?? {}), auto: { ...(getSettings().playerSkip?.auto ?? {}), [k]: v } } });
export function autoSkipMenu(api: PlayerApi, anchor: HTMLElement | null, changed?: () => void): void {
  switchMenu(api, { id: 'autoskip', title: t('toolAutoSkip'), anchor, all: t('askAll'), foot: t('askHint'), changed,
    rows: SKIP_KINDS.map(([k, l]) => ({ id: k, label: t(l), on: () => skipPrefs().mode[k] === 'auto', set: (v: boolean) => setAuto(k, v) })) });
}

// ---- the picture's shape
/** The fine zoom's step: another player's panscan stops (mpv's zoom is a power of two; 0.025 of a stop is under 2 %),
 *  in the same range as the pinch, the keys and the picture menu (picMath.ts: 50 %–800 %). */
export const ZOOM_STOP = 0.025;
export const zoomStep = (zoom: number, dir: number): number => clampZoom(Math.round(clampZoom(zoom) * 2 ** (dir * ZOOM_STOP) * 1000) / 1000);
export function aspectMenu(api: PlayerApi, anchor: HTMLElement | null): void {
  openPop(api, { id: 'aspect', label: t('aspectMenuTitle'), width: 260, cls: 'pcx-aspectmenu', anchor, build: (pop) => {
    const list = h('div', { class: 'pcx-pop-list', role: 'radiogroup', 'aria-label': t('aspectMenuTitle') });
    const level = h('span', { class: 'pcx-zoom-v', dir: 'ltr' });
    const draw = () => { const cur = api.aspect(); for (const b of list.children) { const on = (b as HTMLElement).dataset.a === cur; b.classList.toggle('sel', on); b.setAttribute('aria-checked', String(on)); } level.textContent = `${localDigits((api.zoomLevel() * 100).toFixed(1))}%`; };
    list.append(...api.aspects().map((a) => h('button', { type: 'button', role: 'radio', class: 'pcx-pop-row', 'data-a': a, onclick: () => { api.setAspect(a); draw(); } }, h('span', { dir: 'auto' }, api.aspectLabel(a)))));
    const step = (d: number, label: string, sign: string) => h('button', { type: 'button', class: 'pcx-btn pcx-zoom-b', 'aria-label': label, title: label, onclick: () => void Promise.resolve(api.zoomStep(d)).then(draw) }, sign);
    pop.el.append(h('div', { class: 'pcx-pop-sec' }, popHead(t('aspectMenuTitle')), list, h('div', { class: 'pcx-sb-hr' }),
      h('div', { class: 'pcx-zoom-row', dir: 'ltr' }, h('span', { class: 'pcx-zoom-l', dir: 'auto' }, t('aspectFine')), step(-1, t('scPanDown'), '−'), level, step(1, t('scPanUp'), '+')),
      h('p', { class: 'pcx-pop-note', dir: 'auto' }, t('aspectFineHint'))));
    draw();
  } });
}

// ---- RTX and HDR (Windows, a computer's mpv)
export type RtxKey = 'hdrToSdr' | 'rtxHdr' | 'rtxVsr';
/** The switch turned: kept as the decoding settings are, said, and the video opened again where it is (mpv takes these
 *  as it starts). RTX Video HDR asks «HDR to SDR» off — it makes HDR from SDR. */
export function rtxToggle(api: PlayerApi, k: RtxKey, reopen: () => void): void {
  const p = getPrefs(); const v = !p[k];
  if (k === 'rtxHdr' && v && p.hdrToSdr !== false) { api.flash(t('rtxNeedsMapOff'), true); return; }
  setDecoding({ [k]: v, ...(k === 'hdrToSdr' && v ? { rtxHdr: false } : {}) });
  api.flash(t(k === 'hdrToSdr' ? (v ? 'hdrSdrOn' : 'hdrSdrOff') : k === 'rtxHdr' ? (v ? 'rtxHdrOn' : 'rtxHdrOff') : v ? 'rtxVsrOn' : 'rtxVsrOff'), true);
  if (api.mpv) reopen();
}
export function rtxMenu(api: PlayerApi, anchor: HTMLElement | null, reopen: () => void): void {
  // (A change opens the video again: the panel closes with it; the switches are drawn from the settings as kept.)
  const row = (k: RtxKey, label: string, hint?: string): SwRow => ({ id: k, label, hint, on: () => (k === 'rtxHdr' ? !!getPrefs().rtxHdr && getPrefs().hdrToSdr === false : !!getPrefs()[k]), set: () => rtxToggle(api, k, reopen), disabled: k === 'rtxHdr' ? () => getPrefs().hdrToSdr !== false : undefined });
  switchMenu(api, { id: 'rtx', title: t('toolRtx'), anchor, foot: t('rtxReopens'),
    rows: [row('hdrToSdr', t('decHdrToSdr')), row('rtxHdr', t('decRtxHdr'), getPrefs().hdrToSdr !== false ? t('rtxNeedsMapOff') : undefined), row('rtxVsr', t('decRtxVsr'))] });
}
/** RTX can be offered: a computer's mpv on Windows. */
export const rtxHere = (api: Pick<PlayerApi, 'mpv'>): boolean => { const os = (window.kurokawaTools as unknown as { os?: string } | undefined)?.os ?? ''; return !!api.mpv && (os === 'windows' || os === 'win32'); };

// ---- «Clip the last seconds»
/** The range of a clip of the last `secs` seconds before `now` (null when less than a second has played). */
export const lastRange = (now: number, secs: number): { a: number; b: number } | null => (now >= 1 ? { a: Math.max(0, now - Math.max(1, secs)), b: now } : null);
/** With a subtitle on: with or without it, asked; else made at once without. */
export function clipLastChoose(api: PlayerApi, o: { secs: number; subs: boolean; anchor: HTMLElement | null; run(burn: boolean): void }): void {
  if (!o.subs) { o.run(false); return; }
  const title = t('clipLastTitle', { n: localDigits(o.secs) });
  const pick = (burn: boolean, close: () => void) => () => { close(); o.run(burn); };
  if (pc()) {
    openPop(api, { id: 'cliplast', label: title, width: 260, anchor: o.anchor, build: (pop) => {
      pop.el.append(h('div', { class: 'pcx-pop-sec' }, popHead(title), h('div', { class: 'pcx-pop-list' }, h('button', { type: 'button', class: 'pcx-pop-row', 'data-burn': '1', onclick: pick(true, pop.close) }, h('span', { dir: 'auto' }, t('clipLastWith'))),
        h('button', { type: 'button', class: 'pcx-pop-row', 'data-burn': '0', onclick: pick(false, pop.close) }, h('span', { dir: 'auto' }, t('clipLastWithout'))))));
    } });
    return;
  }
  const sh = openMenu(title, { id: 'cliplast' });
  sh.body.append(h('div', { class: 'row-actions kt-cliplast' }, h('button', { type: 'button', class: 'btn tonal', 'data-burn': '1', onclick: pick(true, sh.close) }, t('clipLastWith')), h('button', { type: 'button', class: 'btn tonal', 'data-burn': '0', onclick: pick(false, sh.close) }, t('clipLastWithout'))));
}
