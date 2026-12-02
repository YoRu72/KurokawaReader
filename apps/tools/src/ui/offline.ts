// Offline is a state of its own, not a failure: a card in the place of the row or page — a plain line and «Retry» — and
// when the connection comes back what was waiting is asked for again by itself (a forced refresh).
import { h, icon } from './dom';
import { t } from '../i18n';

export const isOffline = (): boolean => typeof navigator !== 'undefined' && navigator.onLine === false;

/** The offline card: «You are offline», one line of what happens next, and «Retry» (which asks again at once). */
export function offlineCard(retry: () => void): HTMLElement {
  return h('div', { class: 'kc-offline', role: 'status', 'data-state': 'offline' }, icon('wifi'),
    h('div', { class: 'kc-offline-text' }, h('b', { dir: 'auto' }, t('offlineTitle')), h('span', { dir: 'auto' }, t('offlineHint'))),
    h('button', { type: 'button', class: 'btn tonal kc-retry', onclick: retry }, icon('refresh'), t('offlineRetry')));
}
/** A failure that is not «offline»: the reason, and «Retry» when there is a way to ask again. */
export function failCard(message: string, retry?: () => void): HTMLElement {
  return h('div', { class: 'kc-fail', role: 'status', 'data-state': 'failed' }, h('span', { dir: 'auto' }, message), retry ? h('button', { type: 'button', class: 'btn tonal kc-retry', onclick: retry }, icon('refresh'), t('offlineRetry')) : null);
}

/** Runs `f` each time the connection changes (`'online'` or `'offline'`) for as long as `owner` lives (it is held weakly: a
 *  page that is gone lets the listener go; a page only kept aside is brought up to date too, so it is right when it
 *  returns). Returns the stop. */
export function onNet(event: 'online' | 'offline', owner: Element, f: () => void): () => void {
  const ref = new WeakRef(owner);
  const on = () => { if (!ref.deref()) { stop(); return; } f(); };
  const stop = () => window.removeEventListener(event, on);
  window.addEventListener(event, on);
  return stop;
}
/** The connection coming back: ask again (a forced refresh). */
export const onBackOnline = (owner: Element, again: () => void): (() => void) => onNet('online', owner, again);
