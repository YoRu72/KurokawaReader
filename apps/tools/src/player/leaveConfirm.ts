// «Leave the show?» before the player closes (Settings → Player → Playback → «Ask before leaving the player», off by
// default): a card over the picture — «We'll save your spot…», a «Don't ask me again» switch, Keep watching and Leave
// (Leave focused). Escape, Back, the shade or Keep watching stay; Enter or Leave go (the switch on: the setting off).
// Another player's leave confirm, in the player's own look; loaded only when the setting is on and the player is left.
import { h } from '../ui/dom';
import { t } from '../i18n';
import { pushLayer } from '../ui/backstack';
import { updatePrefs } from './prefs';

let open: (() => void) | null = null;
export const leaveAsked = (): boolean => !!open;

/** Asks; `leave` runs when the answer is Leave. Asked again while open (one key heard by the player and by Back
 *  alike): the same question stays. */
export function askLeave(root: HTMLElement, leave: () => void, hold?: (on: boolean) => void): void {
  if (open) return;
  const was = document.activeElement as HTMLElement | null; let gone = false;
  const sw = h('input', { type: 'checkbox', role: 'switch', class: 'kt-leave-sw', 'aria-label': t('leaveDontAsk') }) as HTMLInputElement;
  const stay = h('button', { type: 'button', class: 'btn tonal kt-leave-stay', onclick: () => close() }, t('leaveStay'));
  const go = h('button', { type: 'button', class: 'btn primary kt-leave-go', onclick: () => yes() }, t('leaveGo'));
  const card = h('div', { class: 'kt-leave-card', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'kt-leave-t', 'aria-describedby': 'kt-leave-d', dir: document.documentElement.dir || 'ltr' },
    h('h2', { id: 'kt-leave-t', dir: 'auto' }, t('leaveTitle')),
    h('p', { id: 'kt-leave-d', dir: 'auto' }, t('leaveBody')),
    h('label', { class: 'row switch-row kt-leave-row' }, h('span', { dir: 'auto' }, t('leaveDontAsk')), sw),
    h('div', { class: 'kt-leave-acts' }, stay, go));
  const back = h('div', { class: 'kt-leave', onclick: (e: Event) => { if (e.target === back) close(); } }, card);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); return; }
    if (e.key === 'Enter' && e.target !== stay && e.target !== sw) { e.preventDefault(); e.stopImmediatePropagation(); yes(); return; }
    // (Every other key stays in the card: the player's own keys do nothing under it.)
    if (!card.contains(e.target as Node) || e.key !== 'Tab') e.stopImmediatePropagation();
  };
  window.addEventListener('keydown', onKey, true);
  const unLayer = pushLayer({ kind: 'overlay', name: 'leave the player?', on: () => !gone && back.isConnected, back: () => { close(); return true; } });
  function close(refocus = true) {
    if (gone) return; gone = true; open = null; window.removeEventListener('keydown', onKey, true); unLayer(); back.remove(); hold?.(false);
    if (refocus && was?.isConnected) was.focus();
  }
  function yes() { const remember = sw.checked; close(false); if (remember) updatePrefs({ confirmLeave: false }); leave(); }
  open = () => close();
  root.append(back); hold?.(true); go.focus();
}
