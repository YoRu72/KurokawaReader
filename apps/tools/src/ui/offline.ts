// Offline is a state of its own, not a failure: a card in the place of the row or page — a plain line and «Retry» — and
// when the connection comes back what was waiting is asked for again by itself (a forced refresh).
import { h, icon } from './dom';
import { t } from '../i18n';
import { navigate, parseRoute, sectionOfRoute } from '../router';
import { getEngine, isVideo } from '../engine';

export const isOffline = (): boolean => typeof navigator !== 'undefined' && navigator.onLine === false;

/** The offline card: «You are offline», one line of what happens next, and «Retry» (which asks again at once). With
 *  finished videos among the downloads (D15, Harbor's offline banner): that they still play, and a way to them. */
export function offlineCard(retry: () => void): HTMLElement {
  const hint = h('span', { dir: 'auto' }, t('offlineHint'));
  const card = h('div', { class: 'kc-offline', role: 'status', 'data-state': 'offline' }, icon('wifi'),
    h('div', { class: 'kc-offline-text' }, h('b', { dir: 'auto' }, t('offlineTitle')), hint),
    h('button', { type: 'button', class: 'btn tonal kc-retry', onclick: retry }, icon('refresh'), t('offlineRetry')));
  void hasPlayable().then((yes) => { if (!yes) return; hint.textContent = t('offlineHasDownloads'); card.append(h('button', { type: 'button', class: 'btn tonal kc-to-dl', 'data-act': 'downloads', onclick: () => navigate('/') }, icon('download'), t('navDownloads'))); });
  return card;
}
/** Whether a finished video is among the downloads (what plays with no connection). */
export async function hasPlayable(): Promise<boolean> {
  try { return (await getEngine().list()).some((x) => x.state === 'done' && (isVideo(x.name) || x.files.some((f) => f.priority > 0 && isVideo(f.path)))); } catch { return false; }
}
/** Started with no connection on another page: the Downloads opened, once, when there is something there to play. */
export async function offlineStart(): Promise<void> {
  if (isOffline() && sectionOfRoute(parseRoute()) !== 'downloads' && (await hasPlayable())) navigate('/');
}
/** A failure that is not «offline»: the reason, and «Retry» when there is a way to ask again. */
export function failCard(message: string, retry?: () => void): HTMLElement {
  return h('div', { class: 'kc-fail', role: 'status', 'data-state': 'failed' }, h('span', { dir: 'auto' }, message), retry ? h('button', { type: 'button', class: 'btn tonal kc-retry', onclick: retry }, icon('refresh'), t('offlineRetry')) : null);
}

/** Runs `f` each time the connection changes (`'online'` or `'offline'`) for as long as `owner` lives (it is held weakly: a
 *  page that is gone lets it go; a page only kept aside is brought up to date too, so it is right when it returns).
 *  Returns the stop. (One window listener per event for the life of the app, added on first use: a row drawn on every
 *  visit of a page must not add listeners of its own that only an event that may never come would take away.) */
type NetEvent = 'online' | 'offline';
const netWaiters: Record<NetEvent, { ref: WeakRef<Element>; f: () => void }[]> = { online: [], offline: [] };
const netWired: Record<NetEvent, boolean> = { online: false, offline: false };
const pruneNet = (event: NetEvent) => { const ws = netWaiters[event]; for (let i = ws.length - 1; i >= 0; i--) if (!ws[i].ref.deref()) ws.splice(i, 1); };
export function onNet(event: NetEvent, owner: Element, f: () => void): () => void {
  const w = { ref: new WeakRef(owner), f };
  // (The owner itself keeps `f` alive; the list holds the owner only weakly, and is pruned as pages come and go.)
  const held = ((owner as Element & { __net?: (() => void)[] }).__net ??= []); held.push(f);
  pruneNet(event); netWaiters[event].push(w);
  if (!netWired[event]) { netWired[event] = true; window.addEventListener(event, () => { pruneNet(event); for (const x of [...netWaiters[event]]) if (x.ref.deref()) x.f(); }); }
  return () => { const ws = netWaiters[event]; const i = ws.indexOf(w); if (i >= 0) ws.splice(i, 1); };
}
/** The connection coming back: ask again (a forced refresh). */
export const onBackOnline = (owner: Element, again: () => void): (() => void) => onNet('online', owner, again);
