// (S19) The manual offset bar: dropped over the top of the picture while it plays — Live sync (guided) at its start,
// −0.5 −0.1 [delay, with Reset to 0] +0.1 +0.5 in the middle, Discard (only once moved: back to the delay the bar opened
// with), Done and Close at its end. The delay is the player's own (set live, remembered as any other change); Discard
// puts back what was there. It closes by itself after 12 s untouched, and on Escape. A control row of the player, so
// left to right in every language (only its words follow theirs); phone targets 48 px. Opened from the computer's
// sync menu («Manual offset»), the phone's Timing tab, and the auto-sync verdict's «Sync manually».
import { h } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { pcIcon } from './pc/icons';
import { stepDelay, isDirty } from './syncBarMath';

export interface SyncBarHost { delay(): number; setDelay(v: number): void; /** Guided live sync (absent: no subtitle to sync). */ liveSync?: () => void; /** Keep the player's controls up meanwhile. */ hold?: (on: boolean) => void }
let cur: { close(): void } | null = null;
const IDLE_MS = 12000;
export const syncBarOpen = (): boolean => !!cur;
export function closeSyncBar(): void { cur?.close(); }
export function openSyncBar(root: HTMLElement, host: SyncBarHost): void {
  if (cur) { cur.close(); return; }
  const was = host.delay();
  const val = h('span', { class: 'kt-sb-v', dir: 'ltr' });
  const reset = h('button', { type: 'button', class: 'kt-sb-reset', 'aria-label': t('sbReset'), title: t('sbReset'), onclick: () => set(0) }, pcIcon('rotateCcw', 11, 2.5));
  const discard = h('button', { type: 'button', class: 'kt-sb-icon kt-sb-discard', 'aria-label': t('sbDiscard'), title: t('sbDiscard'), onclick: () => { host.setDelay(was); close(); } }, pcIcon('rotateCcw', 16, 2.2));
  const paint = () => { const d = host.delay(); const a = Math.abs(d) < 0.005 ? 0 : d; val.textContent = `${a > 0 ? '+' : a < 0 ? '−' : ''}${localDigits(Math.abs(a).toFixed(2))}s`; val.classList.toggle('on', a !== 0); reset.hidden = a === 0; discard.hidden = !isDirty(d, was); };
  const set = (v: number) => { host.setDelay(v); paint(); bump(); };
  const step = (d: number) => h('button', { type: 'button', class: 'kt-sb-step' + (Math.abs(d) >= 0.5 ? ' wide' : ''), 'aria-label': `${d > 0 ? '+' : '−'}${Math.abs(d)} s`, onclick: () => set(stepDelay(host.delay(), d)) }, `${d > 0 ? '+' : '−'}${localDigits(String(Math.abs(d)))}s`);
  const live = host.liveSync ? h('button', { type: 'button', class: 'kt-sb-live', 'aria-label': t('psLiveSync'), title: t('psLiveSync'), onclick: () => { close(); host.liveSync!(); } }, pcIcon('audioLines', 15, 2.2), h('span', { dir: 'auto' }, t('psLiveSync'))) : null;
  const bar = h('div', { class: 'kt-syncbar', role: 'toolbar', 'aria-label': t('sbTitle'), dir: 'ltr' },
    h('div', { class: 'kt-sb-side' }, ...(live ? [live] : [])),
    h('div', { class: 'kt-sb-steps' }, step(-0.5), step(-0.1), h('div', { class: 'kt-sb-val' }, val, reset), step(0.1), step(0.5)),
    h('div', { class: 'kt-sb-side end' }, discard,
      h('button', { type: 'button', class: 'kt-sb-done', onclick: () => close() }, pcIcon('check', 16, 2.6), h('span', { dir: 'auto' }, t('psDone'))),
      h('button', { type: 'button', class: 'kt-sb-icon', 'aria-label': t('close'), title: t('close'), onclick: () => close() }, pcIcon('x', 18, 2.2))));
  let timer = 0; const bump = () => { window.clearTimeout(timer); timer = window.setTimeout(close, IDLE_MS); };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); return; } bump(); };
  // (The player's own keys — G/H, Z/X — change the delay while the bar is open: its number follows.)
  const tick = window.setInterval(paint, 300);
  for (const ev of ['pointermove', 'pointerdown'] as const) window.addEventListener(ev, bump, true);
  window.addEventListener('keydown', onKey, true);
  function close(): void {
    if (cur !== me) return; cur = null; window.clearTimeout(timer); window.clearInterval(tick);
    for (const ev of ['pointermove', 'pointerdown'] as const) window.removeEventListener(ev, bump, true);
    window.removeEventListener('keydown', onKey, true); bar.remove(); host.hold?.(false);
  }
  const me = { close }; cur = me;
  root.append(bar); host.hold?.(true); paint(); bump();
}
