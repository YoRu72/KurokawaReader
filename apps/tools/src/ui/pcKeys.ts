// The keys every page of the computer shares (a page with keys of its own — the downloads, Files — keeps them):
//   Ctrl+F   the page's own search field (opened first when it hides behind its button);
//   F5       the page loaded again (its data asked for anew: «kt:fresh» lets the kept answers go), never the whole app reloaded;
//   Enter    a focused row or card that is not a button opens as a click would.
// Esc (sheets, menus, panes, a selection) and Alt+← (back) are ui/backnav.ts's; Delete is each list's own (with its question).
import { getEngine } from '../engine';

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
let on = false;
export function startPcKeys(): void {
  if (on) return; on = true;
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
