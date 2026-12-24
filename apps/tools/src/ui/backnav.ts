// The dispatcher of Back (ui/backstack.ts holds the layers and THE RULE; router.ts the history): one step back, whoever asked — Android's back key or
// gesture, an arrow in the page, a mouse's back button, Alt+←, the desktop shell's back, Esc on a computer.
import { layers, type Layer, type LayerKind } from './backstack';
import { navigate, parseRoute, sectionOfRoute, goPrev, goAhead, toStart, routerInternals, type Route } from '../router';
import { t } from '../i18n';

const MODAL: LayerKind[] = ['sheet', 'menu', 'dialog', 'overlay', 'player', 'fullscreen', 'editor'];
const live = (l: Layer) => { try { return l.on ? l.on() : true; } catch { return false; } };
const tryLayers = (pick: (l: Layer) => boolean): boolean | 'end' => {
  for (let i = layers.length - 1; i >= 0; i--) { const l = layers[i]; if (!l || !pick(l) || !live(l)) continue; const r = l.back(); if (r) return r; }
  return false;
};
const visible = (d: Element) => d.getClientRects().length > 0 && getComputedStyle(d).visibility !== 'hidden';
/** What is open on top without a layer of its own (an older overlay): its close pressed. */
function domFallback(): boolean {
  const sheets = document.querySelectorAll('.sheet'); const top = sheets[sheets.length - 1] as (HTMLElement & { __close?: () => void }) | undefined;
  if (top) { const b = top.querySelector<HTMLButtonElement>(':scope > .sheet-head > button[data-icon="close"]'); if (b) b.click(); else top.__close?.(); return true; }
  const panelClose = document.querySelector<HTMLButtonElement>('.panel.open .panel-head button'); if (panelClose) { panelClose.click(); return true; }
  // (Only what covers the page: a card floating over it — an add-on offered or downloading — is not in the way of Back.)
  const overlays = Array.from(document.querySelectorAll('[role="dialog"][aria-modal="true"]')).filter((d) => !d.classList.contains('panel') && !d.classList.contains('sheet') && visible(d));
  const btn = overlays.length ? overlays[overlays.length - 1].querySelector<HTMLButtonElement>('.lb-close, .topbar button, button[data-icon="close"]') : null;
  if (btn) { btn.click(); return true; }
  return false;
}
const ROOT: Record<string, string> = { downloads: '/', search: '/search', anime: '/anime', manga: '/manga', tv: '/tv', videos: '/videos', files: '/files', subs: '/subs', settings: '/settings', capture: '/capture', fonts: '/fonts', gif: '/gif' };
/** A tab's own top (its sub-tabs and its drill-downs, which have Back of their own, included); a profile's pages are
 *  pages of the Anime tab, not its top. */
const atTop = (r: Route): boolean => r.name in ROOT && !(r.name === 'anime' && /^(user|notifs|finduser|compare)$/.test(r.tab ?? ''));
/** Away from the page in front, whatever it holds inside: to where it was opened from, else up to what it is a page of,
 *  else the start tab; false at the start. */
export function leavePlace(): boolean {
  if (goPrev()) return true;
  const r = parseRoute(); if (!atTop(r)) { navigate(ROOT[sectionOfRoute(r)] ?? '/', true); return true; }
  return toStart();
}
/** One step back (the rule: ui/backstack.ts). `esc`: a computer's Esc — what is open, a selection, a search; never a page. */
export function goBack(mode: 'back' | 'esc' = 'back'): boolean {
  const steps: (() => boolean | 'end')[] = [
    () => tryLayers((l) => l.kind === 'sheet' || l.kind === 'menu'),
    () => !!document.querySelector('.sheet') && domFallback(),
    () => tryLayers((l) => MODAL.includes(l.kind)),
    domFallback,
    () => tryLayers((l) => l.kind === 'selection'),
    () => tryLayers((l) => l.kind === 'search'),
    typedSearch,
    ...(mode === 'esc' ? [] : [() => tryLayers((l) => !MODAL.includes(l.kind) && l.kind !== 'selection' && l.kind !== 'search'), arrow, leavePlace]),
  ];
  for (const s of steps) { const r = s(); if (r) return r !== 'end'; }
  return false;
}
/** What the reader typed in the page's search or filter field, let go (Anime, TV, a list's filter…); words a link brought
 *  are the page itself, not a search over it. Not where the field is the whole page (torrents, subtitles), nor in Files,
 *  which folds its field away itself. */
const typedIn = new WeakSet<EventTarget>();
document.addEventListener('input', (e) => { if (e.isTrusted && e.target) typedIn.add(e.target); }, true);
function typedSearch(): boolean {
  const f = Array.from(document.querySelectorAll<HTMLInputElement>('#app > .view input[type="search"]')).find((x) => x.value && typedIn.has(x) && visible(x) && !x.closest('.search-view, .subs-view, .files-view, .find-view'));
  if (!f) return false; typedIn.delete(f);
  // (A field with an Esc of its own — the computer's, over Anime's and TV's tabs — goes back to the tab it covered.)
  if (!f.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }))) return true;
  f.value = ''; f.dispatchEvent(new Event('input', { bubbles: true })); f.blur(); return true;
}
/** The page's own arrow pressed: it does what the page needs done first (a level of its own), then `back` or `leavePlace`. */
function arrow(): boolean {
  const b = Array.from(document.querySelectorAll<HTMLButtonElement>('.view .topbar button[data-icon="back"]')).find(visible);
  b?.click(); return !!b;
}
const android = () => !!window.Capacitor?.isNativePlatform?.() && window.Capacitor.getPlatform?.() === 'android';
type AppPlugin = { addListener(ev: 'backButton', fn: () => void): unknown; minimizeApp(): unknown; exitApp(): unknown };
const appPlugin = () => (window.Capacitor?.registerPlugin?.('App') ?? window.Capacitor?.Plugins?.App) as AppPlugin | undefined;
const call = (f: () => unknown) => { try { return Promise.resolve(f()); } catch (e) { return Promise.reject(e); } };
let backAt = 0;
/** Nothing left to close at the downloads' top: the app put away on a second press within two seconds (a Back that
 *  lands right after a file picker or a sheet that was lost no longer throws the reader out of the app). */
function leaveApp(): void {
  if (Date.now() - backAt > 2000) { backAt = Date.now(); void import('./dom').then(({ toast }) => toast(t('pressAgainToExit'))); return; }
  const App = appPlugin(); if (App) void call(() => App.minimizeApp()).catch(() => call(() => App.exitApp())).catch(() => undefined);
}
/** The phone's Back key or gesture: one step back, else out of the app. */
export function systemBack(): void { if (!goBack() && android()) leaveApp(); }

/** The browser's own history is kept from going back through the app's: the app sits on entries of its own, and a step
 *  back taken by the browser itself — Android's WebView when its Back is not handed to the page, a browser's Back, a
 *  shell's back key or mouse button — lands on the one below, which is made the app's own Back (forward likewise). */
function guardHistory(): void {
  type St = { ktb?: string; n?: number } | null;
  // (A few entries, so a browser's Forward still has the one Back left above it; on the last one they are laid again.)
  const doc = Math.random().toString(36).slice(2); let at = 0; const DEPTH = 4;
  const st = () => history.state as St;
  const top = () => `#${routerInternals.stack[routerInternals.stack.length - 1] ?? '/'}`;
  const lay = (url = top()) => { while (at < DEPTH) history.pushState({ ktb: doc, n: ++at }, '', url); };
  // (Laid at the address the page is on: wired a moment after the start, an address set in between — a link, a test's
  // goto — may not have reached the router yet, and laying the router's older place would have sent it back there.)
  try { history.replaceState({ ...(st() ?? {}), ktb: doc, n: 0 }, ''); lay(location.hash || top()); } catch { return; }
  const seen = () => {
    const s = st(); const n = s?.ktb === doc && typeof s.n === 'number' ? s.n : -1;
    if (n === at) return;
    // (Forward: the app's own forward, the address put back to the place the app shows first.)
    if (n > at) { at = n; history.replaceState(s, '', top()); goAhead(); return; }
    if (n >= 0) {
      at = n; history.replaceState(s, '', top()); const went = goBack();
      // (A plain browser tab at the start: Back leaves the app's pages, as a site's would.)
      if (!went && !android() && !window.kurokawaTools) { history.go(-(n + 1)); return; }
      if (n === 0) lay();
      if (!went && android()) leaveApp();
      return;
    }
    // (A new address set from outside: the entry the app now sits on.)
    at++; history.replaceState({ ...(s ?? {}), ktb: doc, n: at }, '');
  };
  window.addEventListener('popstate', seen); window.addEventListener('hashchange', seen);
}
let phoneWired = false;
/** Back wherever the system has one: the phone's key (the App plugin's event), the page's `kt:back`, the browser's history. */
export function wireBack(): void {
  if (phoneWired) return; phoneWired = true;
  guardHistory();
  window.addEventListener('kt:back', () => { if (!goBack()) (window.Capacitor?.Plugins?.App as { exitApp?(): void } | undefined)?.exitApp?.(); });
  // (Android 14 and later: the Back gesture followed as it is drawn — native/android/KtBack.java.)
  window.addEventListener('ktback', (e) => void import('./backPeek').then((m) => m.peek((e as CustomEvent<import('./backPeek').BackMove>).detail)));
  // (The bridge's own App object answers addListener with a plain handle, not a promise — «….catch is not a function» —,
  // so every answer is taken through Promise.resolve. While a listener is there, the WebView no longer steps back
  // through its own history.)
  const App = android() ? appPlugin() : undefined;
  if (App) void call(() => App.addListener('backButton', systemBack)).catch(() => undefined);
}

let wired = false;
/** Something is open over the page (a sheet, a menu, a player): Back is for it, whatever page lies under. */
export const covered = (): boolean => !!document.querySelector('.sheet') || layers.some((l) => MODAL.includes(l.kind) && live(l));
/** A computer's ways back: the mouse's back button, Alt+← (not while typing), Esc for what is open. */
export function wirePcBack(): void {
  if (wired) return; wired = true;
  // (The mouse's back button: its press kept from the page, so no text is selected and the browser does not go
  // back a page on its own. Its forward button, and Alt+→: forward again to where back came from.)
  window.addEventListener('mousedown', (e) => { if (e.button === 3 || e.button === 4) e.preventDefault(); }, true);
  // (The Files page on a computer takes these itself, for the pane in use — a click there selects, which is no step of Back —: views/filesPc.ts.)
  const filesOwns = (): boolean => { const el = document.querySelector('.files-view.pcx'); return !!el && el.getClientRects().length > 0 && !covered(); };
  window.addEventListener('mouseup', (e) => { if (filesOwns() && (e.target as Element | null)?.closest?.('.files-view')) return; if (e.button === 3) { e.preventDefault(); goBack(); } else if (e.button === 4) { e.preventDefault(); goAhead(); } }, true);
  const typing = (e: Event) => !!(e.target as HTMLElement).matches?.('input, textarea, select, [contenteditable], [contenteditable] *');
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if (!e.defaultPrevented && !e.altKey && !e.ctrlKey && !e.metaKey && !typing(e) && goBack('esc')) e.preventDefault(); return; }
    // (Ctrl+Shift+F: the Files page's «Everywhere in my folders», where the Tauri shell has its file index.)
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f' && (window.kurokawaTools as unknown as { fileSearch?: unknown } | undefined)?.fileSearch && document.documentElement.classList.contains('pc')) {
      e.preventDefault(); if (location.hash.startsWith('#/files')) window.dispatchEvent(new Event('kt:filesearch')); else { (window as unknown as { __ktFsearch?: number }).__ktFsearch = 1; navigate('/files'); } return;
    }
    // (Backspace, as a browser once had it: one step back — never while typing, where it deletes; a page's own use of it
    // — the player's speed, a selection's removal, Files' folder above — first, so only when none took it.)
    if (e.key === 'Backspace' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !typing(e)) { setTimeout(() => { if (!e.defaultPrevented && !layers.some((l) => l.kind === 'player' && live(l))) goBack(); }, 0); return; }
    if (!e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.ctrlKey || e.metaKey || e.shiftKey || typing(e) || filesOwns()) return;
    e.preventDefault(); if (e.key === 'ArrowLeft') goBack(); else goAhead();
  });
  // (For the tests and the audit: the stack as it stands.)
  (window as unknown as { __ktBack?: unknown }).__ktBack = { layers, goBack, stack: routerInternals.stack, runs: routerInternals.runs };
}
