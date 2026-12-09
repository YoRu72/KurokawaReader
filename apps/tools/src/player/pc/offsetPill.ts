// The subtitle sync pill (S7): «Subtitle sync | +300 ms» shown for 1.8 s when the delay changes (keys, the panel's
// stepper, a sync), at one of nine places and in one of three sizes (the subtitle prefs); off when turned off, but a
// preview always shows. Never takes a click; said to screen readers.
import { h } from '../../ui/dom';
import { t, localDigits } from '../../i18n';
import { subPrefs } from '../subPrefs';
import { offsetText } from '../textSync';
import { pcIcon } from './icons';

const HOLD_MS = 1800;
const timers = new WeakMap<HTMLElement, number>();
export function showOffsetPill(root: HTMLElement, delaySec: number, preview = false): void {
  const o = subPrefs().offsetPill; if (!o.on && !preview) return;
  let el = root.querySelector<HTMLElement>('.pcx-offset');
  if (!el) { el = h('div', { class: 'pcx-offset', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true', dir: 'ltr' }); root.append(el); }
  el.dataset.pos = o.pos; el.dataset.size = o.size;
  const s = o.size === 'small' ? 14 : o.size === 'large' ? 20 : 17;
  el.replaceChildren(h('span', { class: 'pcx-offset-in' }, pcIcon('captions', s, 1.75), h('span', { class: 'pcx-offset-l', dir: 'auto' }, t('psSubSync')), h('i'), h('b', null, localDigits(offsetText(delaySec)))));
  void el.offsetWidth; el.classList.add('on');
  window.clearTimeout(timers.get(root)); timers.set(root, window.setTimeout(() => el!.classList.remove('on'), HOLD_MS));
}
