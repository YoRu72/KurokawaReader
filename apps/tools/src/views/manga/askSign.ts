// That the extensions are being asked, and how far it is: a short thin line that fills. Moved by the compositor alone — the
// round sign changes its shape, so that the page is drawn anew sixty times a second for as long as anybody is still asked.
import { h } from '../../ui/dom';

export interface AskSign { el: HTMLElement; /** None to ask yet: a beginning is shown. */ set(asked: number, of: number): void }
export function askSign(): AskSign {
  const bar = h('i'), el = h('span', { class: 'ask-sign', 'aria-hidden': 'true' }, bar); let was = -1;
  return { el, set(asked, of) { const p = Math.round(100 * (of ? Math.min(1, asked / of) : 0)); if (p === was) return; was = p; bar.style.transform = `scaleX(${Math.max(0.06, p / 100)})`; } };
}
