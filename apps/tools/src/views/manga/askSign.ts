// That the extensions are being asked, and how far it is: a short thin line that fills. Moved by the compositor alone — the
// round sign changes its shape, so that the page is drawn anew sixty times a second for as long as anybody is still asked.
import { h } from '../../ui/dom';

export interface AskSign { el: HTMLElement; /** None to ask yet: a beginning is shown. */ set(asked: number, of: number): void }
export function askSign(): AskSign {
  const bar = h('i'), el = h('span', { class: 'ask-sign', 'aria-hidden': 'true' }, bar); let was = -1;
  return { el, set(asked, of) { const p = Math.round(100 * (of ? Math.min(1, asked / of) : 0)); if (p === was) return; was = p; bar.style.transform = `scaleX(${Math.max(0.06, p / 100)})`; } };
}

/** That somebody is asked, and no more: a small ring of dots that floats over the page and takes no room of it. It ticks on three
 *  times a second instead of turning — a page whose head is a blurred picture is drawn whole with every frame of it — and is
 *  not there at all for what is over in a moment. */
export function quietSign(label: string): { el: HTMLElement; set(on: boolean): void } {
  const dots = h('i', null, ...Array.from({ length: 8 }, (_, i) => h('b', { style: { transform: `rotate(${i * 45}deg) translateY(-8px)`, opacity: String(0.2 + 0.1 * i) } })));
  const el = h('span', { class: 'quiet-sign', role: 'progressbar', 'aria-label': label, hidden: true }, dots); let now = false, wait = 0, tick = 0, n = 0;
  return { el, set(on) {
    if (on === now) return; now = on; clearTimeout(wait); clearInterval(tick); if (!on) { el.hidden = true; return; }
    wait = window.setTimeout(() => { el.hidden = false; if (matchMedia('(prefers-reduced-motion: reduce)').matches) return; tick = window.setInterval(() => { if (!el.isConnected) clearInterval(tick); else if (!document.hidden) dots.style.transform = `rotate(${(n = (n + 1) % 8) * 45}deg)`; }, 330); }, 300);
  } };
}
