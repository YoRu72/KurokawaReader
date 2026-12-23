// (0.26.7) Kept out of ui/slider.ts, which loads at start: only the sheets and panels that show values load this.
import { h, icon } from './dom';
import { t, localDigits } from '../i18n';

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
  /** What a typed (or set) value may be when that is wider or finer than the slider's own; its thumb then stands at the nearest place. */
  typedRange?: { min: number; max: number; step: number };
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
  const show = o.format ?? fmt.plain; const r = o.typedRange ?? o; const fit = (v: number) => snapTo(v, r.min, r.max, r.step); let cur = fit(o.value);
  const input = h('input', { type: 'range', min: String(o.min), max: String(o.max), step: String(o.step), value: String(cur), 'aria-label': o.label }) as HTMLInputElement;
  const val = h(o.typed ? 'button' : 'output', { class: 'kt-vs-val', dir: 'ltr', ...(o.typed ? { type: 'button', 'aria-label': `${o.label}: ${t('vsType')}` } : { 'aria-hidden': 'true' }) }, show(cur));
  const reset = h('button', { type: 'button', class: 'icon-btn small kt-vs-reset', 'aria-label': `${t('reset')}: ${o.label}`, title: t('reset'), hidden: true }, icon('undo'));
  const ends = h('span', { class: 'kt-vs-end' }, val, reset);
  const head = h('span', { class: 'kt-vs-head' }, h('span', { class: 'kt-vs-label' }, o.label, o.hint ? h('small', { class: 'src' }, o.hint) : null), ends);
  const el = h('div', { class: `field kt-vs${o.cls ? ` ${o.cls}` : ''}` }, head, input);
  const paint = () => { val.textContent = show(cur); input.setAttribute('aria-valuetext', show(cur)); reset.hidden = o.def === undefined || Math.abs(cur - o.def) < o.step / 2; };
  const set = (v: number, from: 'drag' | 'done' = 'done') => { cur = fit(v); if (Number(input.value) !== cur) input.value = String(cur); paint(); o.onInput(cur); if (from === 'done') o.onChange?.(cur); };
  input.addEventListener('input', () => set(Number(input.value), 'drag'));
  input.addEventListener('change', () => o.onChange?.(cur));
  reset.addEventListener('click', () => { if (o.def !== undefined) set(o.def); });
  if (o.typed) val.addEventListener('click', () => {
    const box = h('input', { type: 'number', class: 'kt-vs-edit', inputmode: 'decimal', dir: 'ltr', min: String(r.min), max: String(r.max), step: String(r.step), value: String(cur), 'aria-label': o.label }) as HTMLInputElement;
    let done = false; const end = (keep: boolean) => { if (done) return; done = true; if (keep && box.value.trim() !== '') set(Number(box.value)); box.replaceWith(val); paint(); };
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); end(true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(false); } });
    box.addEventListener('blur', () => end(true));
    val.replaceWith(box); box.focus(); box.select();
  });
  paint();
  return { el, input, set: (v) => { cur = fit(v); input.value = String(cur); paint(); }, value: () => cur };
}
