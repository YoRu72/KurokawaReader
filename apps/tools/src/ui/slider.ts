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

