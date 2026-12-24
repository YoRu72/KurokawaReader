// The keys every page of the computer shares (a page with keys of its own — the downloads, Files — keeps them):
//   Ctrl+F   the page's own search field (opened first when it hides behind its button);
//   F5       the page loaded again (its data asked for anew: «kt:fresh» lets the kept answers go), never the whole app reloaded;
//   Enter    a focused row or card that is not a button opens as a click would.
// Esc (sheets, menus, panes, a selection) and Alt+← (back) are ui/backnav.ts's; Delete is each list's own (with its question).
// And the app's own keys, changeable in Settings → Shortcuts (ui/appKeyTable.ts): Ctrl+K the command
// box (ui/cmdBox.ts), ? the keys that work here (ui/keyHints.ts), / the search field, Ctrl+Shift+K the Search page,
// Ctrl+, Settings, Ctrl+Tab / Ctrl+Shift+Tab the next and previous place, Ctrl+1–9 a place by its number, F11 the window's full screen, Ctrl+= / Ctrl+- / Ctrl+0 the interface's size. None while the player is open.
import { getEngine } from '../engine';
import { navigate } from '../router';
import { toast } from './dom';
import { t } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import { comboOf } from '../player/keyTable';
import { appActionFor, loadAppKeys, scaleStep } from './appKeyTable';

const typing = (e: Event): boolean => !!(e.target as HTMLElement | null)?.matches?.('input, textarea, select, [contenteditable], [contenteditable] *');
const shown = (e: Element): boolean => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
/** The page in front (the last of #app; a kept view is out of the page). */
export const pageNow = (): HTMLElement | null => { const vs = document.querySelectorAll<HTMLElement>('#app > .view'); return vs[vs.length - 1] ?? null; };
const SEARCH = 'input[type=search], input.settings-search, input.dc-search-input, input.search-input, input[data-search]';
/** The search field of the page in front, opened from its button when it is hidden. */
export function focusSearch(): boolean {
  const page = pageNow(); if (!page) return false;
  const field = [...page.querySelectorAll<HTMLInputElement>(SEARCH)].find(shown);
  if (field) { field.focus(); field.select(); return true; }
  const opener = [...page.querySelectorAll<HTMLElement>('.topbar button[data-icon="search"], .topbar-actions button[data-icon="search"]')].find(shown);
  if (opener) { opener.click(); requestAnimationFrame(() => { const f = [...page.querySelectorAll<HTMLInputElement>(SEARCH)].find(shown); f?.focus(); }); return true; }
  return false;
}
/** F5: the page asked to load again — its «Try again» when it shows one, else the page made anew from its address. */
export function refreshPage(): void {
  const page = pageNow(); if (!page) return;
  const ev = new CustomEvent('kt:refresh', { cancelable: true }); window.dispatchEvent(ev); if (ev.defaultPrevented) return;
  window.dispatchEvent(new Event('kt:fresh'));
  if (page.querySelector('.downloads-view')) { void getEngine().list().catch(() => undefined); return; }
  window.dispatchEvent(new Event('kt:remount'));
}
/** The places of the menu, in its order (Settings last). */
const places = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.nav-rail [data-dest], .bottom-nav [data-dest]')];
/** One of the app's keys done (true: the key was used). */
export function runAppKey(id: string, n?: number): boolean {
  switch (id) {
    case 'focusSearch': return focusSearch();
    case 'commandBox': void import('./cmdBox').then((m) => m.commandBox()); return true;
    case 'showKeys': void import('./keyHints').then((m) => m.keyHintsSheet()); return true;
    case 'openSearch': navigate('/search'); return true;
    case 'openSettings': navigate('/settings'); return true;
    case 'nextPlace': case 'prevPlace': case 'goPlace': {
      const ps = places(); if (!ps.length) return false;
      let to: HTMLElement | undefined;
      if (id === 'goPlace') to = ps[(n ?? 1) - 1];
      else { const at = ps.findIndex((b) => b.classList.contains('active')); const step = id === 'nextPlace' ? 1 : -1; to = ps[((at < 0 ? 0 : at + step) + ps.length) % ps.length]; }
      if (!to) return false; to.click(); return true;
    }
    case 'fullscreen': {
      const page = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch(() => undefined);
      // (The computer app: the window itself full screen (titlebar.rs); an older shell without it, or a browser: the page.)
      const tb = (window as unknown as { __KT_SHELL__?: string; kurokawaTools?: { titleBar?(o: { act: string }): Promise<unknown> } });
      if (tb.__KT_SHELL__ === 'tauri' && tb.kurokawaTools?.titleBar && !document.fullscreenElement) void tb.kurokawaTools.titleBar({ act: 'fullscreen' }).catch(() => page());
      else void page();
      return true;
    }
    case 'scaleUp': case 'scaleDown': case 'scaleReset': {
      const cur = getSettings().uiScale || 100; const next = scaleStep(cur, id === 'scaleUp' ? 1 : id === 'scaleDown' ? -1 : 0);
      if (next !== cur) updateSettings({ uiScale: next });
      toast(`${t('uiScale')}: ${next}%`);
      return true;
    }
  }
  return false;
}
let on = false;
export function startPcKeys(): void {
  if (on) return; on = true;
  // (Capture: the webview takes Ctrl+Tab and Ctrl+= for itself before a listener of the page's would hear them.)
  window.addEventListener('keydown', (e) => {
    if (!document.documentElement.classList.contains('pc') || e.defaultPrevented) return;
    // (The player's keys are its own; a key being chosen in Settings → Shortcuts is that key, not its action.)
    if (document.querySelector('.player-view:not(.kt-mini), .kt-key-chip.capturing')) return;
    // («?» by what it types: its key is another one on many layouts.)
    const c = /^[?؟]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey ? 'Shift+Slash' : comboOf(e); if (!c) return;
    const hit = appActionFor(c, loadAppKeys()); if (!hit) return;
    // (A plain key — «/» — is a letter typed in a field; a sheet in front keeps every key but full screen.)
    if (typing(e) && !/^(Ctrl|Alt)\+|^F\d/.test(c)) return;
    if (document.querySelector('.sheet') && hit.id !== 'fullscreen' && !hit.id.startsWith('scale')) return;
    if (runAppKey(hit.id, hit.n)) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  window.addEventListener('keydown', (e) => {
    if (!document.documentElement.classList.contains('pc') || e.defaultPrevented) return;
    const mod = e.ctrlKey || e.metaKey; const k = e.key;
    const page = pageNow(); const own = !!page?.querySelector('.downloads-view, .files-view'); const sheet = !!document.querySelector('.sheet');
    if (mod && !e.shiftKey && !e.altKey && k.toLowerCase() === 'f') { if (own || sheet) return; if (focusSearch()) e.preventDefault(); return; }
    if (k === 'F5' && !mod && !e.altKey) { e.preventDefault(); if (page?.querySelector('.files-view') || sheet) return; refreshPage(); return; }
    if (k === 'Enter' && !mod && !e.altKey && !typing(e)) {
      const el = e.target as HTMLElement; if (!el || el === document.body || el.matches('button, a[href], summary, input, select, textarea')) return;
      if (el.matches('[role=button], [role=link], [role=option], [role=menuitem], [role=row], [tabindex]')) { e.preventDefault(); el.click(); }
    }
  });
}
