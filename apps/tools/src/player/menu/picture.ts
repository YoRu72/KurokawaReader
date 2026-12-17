// The picture's framing, the other player's way (REX's zoom and aspect sheets): the zoom from 50 % to 800 % with − and
// + steps, the picture moved by sliders, each axis stretched alone («Advanced zoom»), «Set as default» for every video
// without its own; and the aspect ratios with the reader's own added, checked, and removable.
import { h, icon } from '../../ui/dom';
import { valueSlider } from '../../ui/valueSlider';
import { t, localDigits } from '../../i18n';
import { getPrefs, updatePrefs, type PlayerPrefs } from '../prefs';
import { ASPECT_PRESETS, ZOOM_MIN, ZOOM_MAX, SCALE_MIN, SCALE_MAX, PAN_SLIDER, clampZoom, customRatio } from '../picMath';
import type { Menu } from './host';

export interface Framing { zoom: number; panX: number; panY: number; scaleX: number; scaleY: number }
export interface PictureHost {
  framing(): Framing; setFraming(f: Partial<Framing>): void;
  aspect(): PlayerPrefs['aspect']; setAspect(a: PlayerPrefs['aspect']): void; aspectName(a: PlayerPrefs['aspect']): string;
  phone: boolean;
}
type Aspect = PlayerPrefs['aspect'];
/** Every aspect the player offers, in order: fit, fill, stretch, REX's ratios, the reader's own. */
export const allAspects = (): Aspect[] => ['fit', 'fill', 'stretch', ...ASPECT_PRESETS, ...((getPrefs().customAspects ?? []) as Aspect[])];

const pct = (v: number) => `${localDigits(Math.round(v * 100))}%`;
const off = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${localDigits(Math.abs(Math.round(v * 100)))}%`;

/** The zoom sheet's body: zoom with − and +, the two offsets, «Advanced zoom» and its two axes, the pan-by-finger switch
 *  (phones), and «Set as default» / «Reset». */
export function zoomBody(sh: Menu, host: PictureHost): void {
  const f0 = host.framing();
  const zoom = valueSlider({ label: t('toolZoom'), min: ZOOM_MIN * 100, max: ZOOM_MAX * 100, step: 1, value: Math.round(f0.zoom * 100), def: 100, typed: true, format: (v) => pct(v / 100), onInput: (v) => { host.setFraming({ zoom: v / 100 }); paintDef(); } });
  const step = (d: number) => { const z = clampZoom(Math.round(host.framing().zoom * 100 + d) / 100); zoom.set(z * 100); host.setFraming({ zoom: z }); paintDef(); };
  const zoomRow = h('div', { class: 'kt-zoom-row' },  /* (the page's direction: in Arabic the slider grows leftwards, so + sits on the left with it) */
    h('button', { type: 'button', class: 'icon-btn kt-zoom-step', 'aria-label': t('zoomLess'), title: t('zoomLess'), onclick: () => step(-1) }, icon('minus')), zoom.el,
    h('button', { type: 'button', class: 'icon-btn kt-zoom-step', 'aria-label': t('zoomMore'), title: t('zoomMore'), onclick: () => step(1) }, icon('plus')));
  const panX = valueSlider({ label: t('zoomPanX'), min: -PAN_SLIDER * 100, max: PAN_SLIDER * 100, step: 1, value: Math.round(f0.panX * 100), def: 0, format: (v) => off(v / 100), onInput: (v) => { host.setFraming({ panX: v / 100 }); paintDef(); } });
  const panY = valueSlider({ label: t('zoomPanY'), min: -PAN_SLIDER * 100, max: PAN_SLIDER * 100, step: 1, value: Math.round(f0.panY * 100), def: 0, format: (v) => off(v / 100), onInput: (v) => { host.setFraming({ panY: v / 100 }); paintDef(); } });
  const sx = valueSlider({ label: t('zoomScaleX'), min: SCALE_MIN * 100, max: SCALE_MAX * 100, step: 5, value: Math.round(f0.scaleX * 100), def: 100, format: (v) => pct(v / 100), onInput: (v) => { host.setFraming({ scaleX: v / 100 }); paintDef(); } });
  const sy = valueSlider({ label: t('zoomScaleY'), min: SCALE_MIN * 100, max: SCALE_MAX * 100, step: 5, value: Math.round(f0.scaleY * 100), def: 100, format: (v) => pct(v / 100), onInput: (v) => { host.setFraming({ scaleY: v / 100 }); paintDef(); } });
  // (The offsets move the picture as the screen sees it: left is left in Arabic too.)
  panX.input.dir = 'ltr'; panY.input.dir = 'ltr';
  const axes = h('div', { class: 'kt-zoom-axes', hidden: !getPrefs().advancedZoom }, sx.el, sy.el);
  // (Off: both axes back to 100 % for this video, as REX does.)
  const adv = h('input', { type: 'checkbox', role: 'switch', checked: !!getPrefs().advancedZoom, onchange: () => { updatePrefs({ advancedZoom: adv.checked }); axes.hidden = !adv.checked; if (!adv.checked) { sx.set(100); sy.set(100); host.setFraming({ scaleX: 1, scaleY: 1 }); } paintDef(); } }) as HTMLInputElement;
  const pan = h('input', { type: 'checkbox', role: 'switch', checked: getPrefs().panZoomed !== false, onchange: () => updatePrefs({ panZoomed: pan.checked }) }) as HTMLInputElement;
  sh.body.append(zoomRow, h('h4', null, t('zoomOffsets')), panX.el, panY.el,
    h('label', { class: 'row switch-row' }, h('span', null, t('zoomAdvanced'), h('small', null, t('zoomAdvancedHint'))), adv), axes,
    ...(host.phone ? [h('label', { class: 'row switch-row' }, h('span', null, t('ppPanZoomed')), pan)] : []));
  const isDef = () => { const p = getPrefs(), f = host.framing(); return Math.abs(f.zoom - (p.defaultZoom ?? 1)) < 0.005 && Math.abs(f.panX - (p.defaultPanX ?? 0)) < 0.005 && Math.abs(f.panY - (p.defaultPanY ?? 0)) < 0.005 && (!p.advancedZoom || (Math.abs(f.scaleX - (p.defaultScaleX ?? 1)) < 0.005 && Math.abs(f.scaleY - (p.defaultScaleY ?? 1)) < 0.005)); };
  const setDef = h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'zoom-default', onclick: () => { const f = host.framing(); updatePrefs({ defaultZoom: f.zoom, defaultPanX: f.panX, defaultPanY: f.panY, ...(getPrefs().advancedZoom ? { defaultScaleX: f.scaleX, defaultScaleY: f.scaleY } : {}) }); paintDef(); } }, icon('check'), h('span', null, t('zoomSetDefault'))) as HTMLButtonElement;
  const defNote = h('small', { class: 'hint kt-zoom-defnote' });
  const paintDef = () => { const d = isDef(); setDef.disabled = d; const p = getPrefs(); defNote.textContent = p.defaultZoom !== 1 || p.defaultPanX || p.defaultPanY ? t('zoomDefaultNow', { zoom: pct(p.defaultZoom ?? 1) }) : ''; };
  // (Reset: this video at 100 %, centred, unstretched, and the default back to none — REX's Reset.)
  const reset = h('button', { type: 'button', class: 'btn text small', 'data-act': 'zoom-reset', onclick: () => { updatePrefs({ defaultZoom: 1, defaultPanX: 0, defaultPanY: 0, defaultScaleX: 1, defaultScaleY: 1 }); host.setFraming({ zoom: 1, panX: 0, panY: 0, scaleX: 1, scaleY: 1 }); zoom.set(100); panX.set(0); panY.set(0); sx.set(100); sy.set(100); paintDef(); } }, t('reset'));
  sh.body.append(defNote); sh.actions.append(reset, setDef); paintDef();
}

/** The aspect ratios as chips — the reader's own with a cross to remove —, and a W:H pair to add one. */
export function aspectBlock(host: PictureHost): HTMLElement {
  const box = h('div', { class: 'kt-aspects' }); const chips = h('div', { class: 'chips' });
  const draw = () => { const own = getPrefs().customAspects ?? [];
    chips.replaceChildren(...allAspects().map((a) => { const mine = own.includes(a);
      const b = h('button', { type: 'button', class: 'chip small' + (host.aspect() === a ? ' on' : ''), 'aria-pressed': String(host.aspect() === a), onclick: () => { host.setAspect(a); draw(); } }, host.aspectName(a));
      return mine ? h('span', { class: 'kt-aspect-own' }, b, h('button', { type: 'button', class: 'icon-btn small kt-aspect-del', 'aria-label': t('aspectRemove', { r: localDigits(a) }), title: t('aspectRemove', { r: localDigits(a) }), onclick: () => { updatePrefs({ customAspects: own.filter((x) => x !== a) }); if (host.aspect() === a) host.setAspect('fit'); draw(); } }, icon('close'))) : b; })); };
  const w = h('input', { type: 'text', inputmode: 'decimal', class: 'kt-aspect-n', dir: 'ltr', 'aria-label': t('aspectWidth'), placeholder: localDigits(16), maxlength: '7' }) as HTMLInputElement;
  const hh = h('input', { type: 'text', inputmode: 'decimal', class: 'kt-aspect-n', dir: 'ltr', 'aria-label': t('aspectHeight'), placeholder: localDigits(9), maxlength: '7' }) as HTMLInputElement;
  const err = h('small', { class: 'kt-aspect-err', role: 'status', 'aria-live': 'polite' });
  const add = () => { const r = customRatio(w.value, hh.value); if (!r) { err.textContent = t('aspectInvalid'); return; } err.textContent = ''; const own = getPrefs().customAspects ?? [];
    if (!(allAspects() as string[]).includes(r)) updatePrefs({ customAspects: [...own, r].slice(-12) }); w.value = hh.value = ''; host.setAspect(r as Aspect); draw(); };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
  w.addEventListener('keydown', onKey); hh.addEventListener('keydown', onKey); w.addEventListener('input', () => { err.textContent = ''; }); hh.addEventListener('input', () => { err.textContent = ''; });
  box.append(chips, h('div', { class: 'kt-aspect-add' }, h('span', { class: 'kt-aspect-addl' }, t('aspectAdd')), h('span', { class: 'kt-aspect-wh', dir: 'ltr' }, w, h('span', { 'aria-hidden': 'true' }, ':'), hh), h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'aspect-add', onclick: add }, icon('plus'), h('span', null, t('aspectAddBtn')))), err);
  draw(); return box;
}
