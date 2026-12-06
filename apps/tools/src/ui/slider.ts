import { h, icon } from './dom';
import { t, localDigits } from '../i18n';
// The slider primitive's fill (styles/base.css, input[type=range]): the track paints its filled part up to --f, the
// value's place from 0 to 1, so the fill ends at the thumb's centre. Kept for every slider of the app from one place: when
// one is put in the page, when the program sets its value (the `value` property, min / max / value attributes), and as it
// is dragged — no view keeps it by hand (a view that forgot left the fill at half way: UIHUNT2).
function sync(i: HTMLInputElement): void {
  const lo = Number(i.min || 0), hi = Number(i.max || 100), v = Number(i.value);
  const f = hi > lo && Number.isFinite(v) ? Math.min(1, Math.max(0, (v - lo) / (hi - lo))) : 0;
  const s = String(Math.round(f * 10000) / 10000); if (i.style.getPropertyValue('--f') !== s) i.style.setProperty('--f', s);
}
const isRange = (n: unknown): n is HTMLInputElement => n instanceof HTMLInputElement && n.type === 'range';
let wired = false;
export function wireSliderFill(): void {
  if (wired || typeof document === 'undefined') return; wired = true;
  for (const k of ['value', 'valueAsNumber'] as const) {
    const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, k); if (!d?.set) continue;
    Object.defineProperty(HTMLInputElement.prototype, k, { ...d, set(this: HTMLInputElement, v: unknown) { d.set!.call(this, v); if (this.type === 'range') sync(this); } });
  }
  for (const k of ['stepUp', 'stepDown'] as const) {
    const fn = HTMLInputElement.prototype[k];
    HTMLInputElement.prototype[k] = function (this: HTMLInputElement, n?: number) { fn.call(this, n); if (this.type === 'range') sync(this); };
  }
  const onEv = (e: Event) => { if (isRange(e.target)) sync(e.target); };
  document.addEventListener('input', onEv, true); document.addEventListener('change', onEv, true);
  const scan = (n: Node) => { if (isRange(n)) sync(n); else if (n instanceof Element) n.querySelectorAll<HTMLInputElement>('input[type=range]').forEach(sync); };
  new MutationObserver((ms) => { for (const m of ms) { if (m.type === 'attributes') { if (isRange(m.target)) sync(m.target); } else m.addedNodes.forEach(scan); } })
    .observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['value', 'min', 'max', 'type'] });
  scan(document.documentElement);
}

/* ---- (0.26.7) A slider row that shows its value ---- */
// The label, the current value at the row's end (tabular digits 0-9, updated live while dragging), a tap on the value
// to type an exact number where that makes sense, and a small «reset» once the value differs from its default. Every
// slider row of the player's sheets is made with it, so each shows its value the same way.

export interface ValueSliderOpts {
  label: string; hint?: string; min: number; max: number; step: number; value: number;
  /** The default: a reset action is shown while the value differs from it. */
  def?: number;
  /** The value as shown («120%», «+0.3 s»); digits 0-9. */
  format?: (v: number) => string;
  /** A tap on the value opens a number field (size, delay…). */
  typed?: boolean;
  onInput: (v: number) => void;
  /** After a change is done (released, typed, reset). */
  onChange?: (v: number) => void;
  cls?: string;
}
export interface ValueSlider { el: HTMLElement; input: HTMLInputElement; set(v: number): void; value(): number }
/** Steps a number to the slider's grid and range. */
export function snapTo(v: number, min: number, max: number, step: number): number {
  if (!Number.isFinite(v)) return min; const k = Math.round((Math.min(max, Math.max(min, v)) - min) / step); const out = min + k * step;
  const dec = (String(step).split('.')[1] ?? '').length; return Number(Math.min(max, Math.max(min, out)).toFixed(dec));
}
/** Common value formats (digits 0-9 in every language). */
export const fmt = {
  pct: (v: number): string => `${localDigits(Math.round(v))}%`,
  px: (v: number): string => `${localDigits(Number(v.toFixed(1)))} px`,
  signed: (v: number, unit = ''): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${localDigits(Number(Math.abs(v).toFixed(1)))}${unit}`,
  secs: (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${localDigits(Math.abs(v).toFixed(1))} s`,
  times: (v: number): string => `${localDigits(Number(v.toFixed(2)))}×`,
  plain: (v: number): string => localDigits(Number(v.toFixed(2))),
};
export function valueSlider(o: ValueSliderOpts): ValueSlider {
  const show = o.format ?? fmt.plain; let cur = snapTo(o.value, o.min, o.max, o.step);
  const input = h('input', { type: 'range', min: String(o.min), max: String(o.max), step: String(o.step), value: String(cur), 'aria-label': o.label }) as HTMLInputElement;
  const val = h(o.typed ? 'button' : 'output', { class: 'kt-vs-val', dir: 'ltr', ...(o.typed ? { type: 'button', 'aria-label': `${o.label}: ${t('vsType')}` } : { 'aria-hidden': 'true' }) }, show(cur));
  const reset = h('button', { type: 'button', class: 'icon-btn small kt-vs-reset', 'aria-label': `${t('reset')}: ${o.label}`, title: t('reset'), hidden: true }, icon('undo'));
  const ends = h('span', { class: 'kt-vs-end' }, val, reset);
  const head = h('span', { class: 'kt-vs-head' }, h('span', { class: 'kt-vs-label' }, o.label, o.hint ? h('small', { class: 'src' }, o.hint) : null), ends);
  const el = h('div', { class: `field kt-vs${o.cls ? ` ${o.cls}` : ''}` }, head, input);
  const paint = () => { val.textContent = show(cur); input.setAttribute('aria-valuetext', show(cur)); reset.hidden = o.def === undefined || Math.abs(cur - o.def) < o.step / 2; };
  const set = (v: number, from: 'drag' | 'done' = 'done') => { cur = snapTo(v, o.min, o.max, o.step); if (Number(input.value) !== cur) input.value = String(cur); paint(); o.onInput(cur); if (from === 'done') o.onChange?.(cur); };
  input.addEventListener('input', () => set(Number(input.value), 'drag'));
  input.addEventListener('change', () => o.onChange?.(cur));
  reset.addEventListener('click', () => { if (o.def !== undefined) set(o.def); });
  if (o.typed) val.addEventListener('click', () => {
    const box = h('input', { type: 'number', class: 'kt-vs-edit', inputmode: 'decimal', dir: 'ltr', min: String(o.min), max: String(o.max), step: String(o.step), value: String(cur), 'aria-label': o.label }) as HTMLInputElement;
    let done = false; const end = (keep: boolean) => { if (done) return; done = true; if (keep && box.value.trim() !== '') set(Number(box.value)); box.replaceWith(val); paint(); };
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); end(true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(false); } });
    box.addEventListener('blur', () => end(true));
    val.replaceWith(box); box.focus(); box.select();
  });
  paint();
  return { el, input, set: (v) => { cur = snapTo(v, o.min, o.max, o.step); input.value = String(cur); paint(); }, value: () => cur };
}
