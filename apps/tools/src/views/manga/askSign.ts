import { h } from '../../ui/dom';

export interface AskSign { el: HTMLElement; set(asked: number, of: number): void }
export function askSign(): AskSign {
  const bar = h('i'), el = h('span', { class: 'ask-sign', 'aria-hidden': 'true' }, bar); let was = -1;
  return { el, set(asked, of) { const p = Math.round(100 * (of ? Math.min(1, asked / of) : 0)); if (p === was) return; was = p; bar.style.transform = `scaleX(${Math.max(0.06, p / 100)})`; } };
}

export function quietSign(label: string): { el: HTMLElement; set(on: boolean): void } {
  const dots = h('i', null, ...Array.from({ length: 8 }, (_, i) => h('b', { style: { transform: `rotate(${i * 45}deg) translateY(-8px)`, opacity: String(0.2 + 0.1 * i) } })));
  const el = h('span', { class: 'quiet-sign', role: 'progressbar', 'aria-label': label, hidden: true }, dots); let now = false, wait = 0, tick = 0, n = 0;
  return { el, set(on) {
    if (on === now) return; now = on; clearTimeout(wait); clearInterval(tick); if (!on) { el.hidden = true; return; }
    wait = window.setTimeout(() => { el.hidden = false; if (matchMedia('(prefers-reduced-motion: reduce)').matches) return; tick = window.setInterval(() => { if (!el.isConnected) clearInterval(tick); else if (!document.hidden) dots.style.transform = `rotate(${(n = (n + 1) % 8) * 45}deg)`; }, 330); }, 300);
  } };
}
