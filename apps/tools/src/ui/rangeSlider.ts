// A slider with two thumbs, «from» and «to» (or `one`, «from» alone), over stops that need not be evenly spaced: chapters
// go 1, 5, 10 … 1000, years one by one. A thumb at its own end asks for nothing (null). The whole track takes the pointer
// and moves the nearer thumb; a finger that goes up or down scrolls the page instead. Each thumb is a slider to the
// keyboard and to a screen reader.
import { h } from './dom';

export type Span = [number | null, number | null];
export interface RangeSliderOpts {
  value: Span; stops: readonly number[]; one?: boolean;
  /** Each thumb's name, and its value in words. */
  low: string; high: string; say: (v: number | null, end: 'low' | 'high') => string;
  onChange: (v: Span) => void;
}
export interface RangeSlider { el: HTMLElement; set(v: Span): void }

/** Where a value sits, counted in stops: a value between two stops is between them. */
export function placeOf(v: number | null, stops: readonly number[], end: 'low' | 'high'): number {
  const last = stops.length - 1; if (v === null) return end === 'low' ? 0 : last; if (v <= stops[0]) return 0; if (v >= stops[last]) return last;
  const i = stops.findIndex((s) => s > v) - 1; return i + (v - stops[i]) / (stops[i + 1] - stops[i]);
}

export function rangeSlider(o: RangeSliderOpts): RangeSlider {
  const last = o.stops.length - 1; let cur: Span = o.value;
  const thumb = (end: 'low' | 'high'): HTMLElement => h('span', { class: 'rs-th', role: 'slider', tabindex: '0', 'aria-label': end === 'low' ? o.low : o.high, 'aria-valuemin': '0', 'aria-valuemax': String(last) });
  const low = thumb('low'); const high = o.one ? null : thumb('high'); const fill = h('i', { class: 'rs-fill' });
  const el = h('div', { class: 'rs' }, h('span', { class: 'rs-line' }, fill, low, high));
  const at = (): [number, number] => [placeOf(cur[0], o.stops, 'low'), o.one ? last : placeOf(cur[1], o.stops, 'high')];
  const paint = (): void => {
    const [a, b] = at(); const pct = (n: number) => `${(n / last) * 100}%`;
    fill.style.insetInlineStart = pct(a); fill.style.insetInlineEnd = pct(last - b); low.style.insetInlineStart = pct(a); if (high) high.style.insetInlineStart = pct(b);
    low.setAttribute('aria-valuenow', String(Math.round(a))); low.setAttribute('aria-valuetext', o.say(cur[0], 'low'));
    high?.setAttribute('aria-valuenow', String(Math.round(b))); high?.setAttribute('aria-valuetext', o.say(cur[1], 'high'));
  };
  const put = (end: 'low' | 'high', place: number): void => {
    const [a, b] = at(); const p = Math.round(Math.min(last, Math.max(0, place)));
    // («To» stops one short of the start: asking for nothing at all is no filter.)
    const next: Span = end === 'low' ? [((x) => (x ? o.stops[x] : null))(Math.min(p, Math.floor(b))), cur[1]] : [cur[0], ((x) => (x < last ? o.stops[x] : null))(Math.max(p, Math.ceil(a), 1))];
    if (next[0] === cur[0] && next[1] === cur[1]) return; cur = next; paint(); o.onChange(cur);
  };
  const rtl = (): boolean => getComputedStyle(el).direction === 'rtl';
  const placeAt = (x: number): number => { const r = el.firstElementChild!.getBoundingClientRect(); const f = r.width ? (x - r.left) / r.width : 0; return (rtl() ? 1 - f : f) * last; };
  let held: 'low' | 'high' | null = null; let from: { x: number; end: 'low' | 'high' } | null = null;
  const nearer = (x: number): 'low' | 'high' => { if (!high) return 'low'; const p = placeAt(x); const [a, b] = at(); return a === b ? (p < a || a >= last ? 'low' : 'high') : p - a < b - p ? 'low' : 'high'; };
  const grab = (e: PointerEvent, end: 'low' | 'high') => { held = end; try { el.setPointerCapture(e.pointerId); } catch { /* gone already */ } (end === 'low' ? low : high)?.focus({ preventScroll: true }); put(end, placeAt(e.clientX)); };
  el.addEventListener('pointerdown', (e) => { if (e.button) return; e.preventDefault(); const end = nearer(e.clientX); if (e.pointerType === 'mouse') grab(e, end); else from = { x: e.clientX, end }; });
  el.addEventListener('pointermove', (e) => { if (from && Math.abs(e.clientX - from.x) > 6) { const { end } = from; from = null; grab(e, end); } else if (held) put(held, placeAt(e.clientX)); });
  el.addEventListener('pointerup', (e) => { if (from) { const { end } = from; from = null; grab(e, end); } held = null; });
  el.addEventListener('pointercancel', () => { from = null; held = null; });
  const keys = (end: 'low' | 'high') => (e: KeyboardEvent): void => {
    const p = at()[end === 'low' ? 0 : 1]; const on = rtl() ? -1 : 1; const far = Math.max(2, Math.round(last / 10));
    const to = { ArrowRight: Math.round(p) + on, ArrowLeft: Math.round(p) - on, ArrowUp: Math.round(p) + 1, ArrowDown: Math.round(p) - 1, PageUp: Math.round(p) + far, PageDown: Math.round(p) - far, Home: 0, End: last }[e.key];
    if (to === undefined || e.altKey || e.ctrlKey || e.metaKey) return; e.preventDefault(); e.stopPropagation(); put(end, to);
  };
  low.addEventListener('keydown', keys('low')); high?.addEventListener('keydown', keys('high'));
  paint(); return { el, set: (v) => { cur = v; paint(); } };
}
