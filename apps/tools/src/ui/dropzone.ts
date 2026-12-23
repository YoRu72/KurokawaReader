// Prism's drop zone and keyboard, for the whole app: what is dragged onto the window is downloaded, played or
// captured, by the area it is let go on (ui/dropAreas.ts); and on a keyboard — Ctrl/⌘ N adds, Ctrl/⌘ V outside a field adds what
// was copied, Ctrl/⌘ , opens Settings, Ctrl/⌘ L turns the speed limiter on or off (the Downloads page adds its own:
// F for search, A to select all, Delete, Space, Escape).
import { toast } from './dom';
import type { Veil } from './dropAreas';
import { t, formatBytes } from '../i18n';
import { navigate } from '../router';
import { getEngine, parseSources } from '../engine';
import { getSettings, updateSettings } from '../settings';
import { clipboardText } from '../native';

const typing = (e: Event) => { const el = e.target as HTMLElement | null; return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)); };
// (Capture, the Fonts page and the GIF section take what is dropped on them themselves.)
const sheetOpen = () => !!document.querySelector('.sheet, .kt-player:not(.kt-mini), .cap-view, .fonts-page, .gif-section');

/** Whether what is dragged started in this page (a file between two Files panes, a cover, a selected word): not brought
 *  over from outside, so nothing to download. (The browser says «Files» and «text» of these too.) */
let own = false;
export const ownDrag = (): boolean => own;

export function startDropAndKeys(): void {
  // (A drag begun inside the page — a poster, a link, selected text, a row of Files — is the page's own business.)
  const over = () => { own = false; };
  window.addEventListener('dragstart', () => { own = true; }, true); for (const ev of ['dragend', 'pointerdown']) window.addEventListener(ev, over, true);
  // (What was dragged taken off the page meanwhile — a list redrawn — ends with no word of it: the next move of the pointer, which a drag never sends, tells.)
  window.addEventListener('pointermove', over, { capture: true, passive: true }); window.addEventListener('drop', () => setTimeout(over, 0), true);
  let veil: Veil | null = null; let wanted = false; let areas: typeof import('./dropAreas') | null = null;
  const show = async (items: { kind: string; type: string }[]) => { if (veil || wanted) return; wanted = true; areas ??= await import('./dropAreas'); if (wanted && !veil) veil = areas.dropVeil(items); };
  const hide = () => { wanted = false; veil?.remove(); veil = null; };
  const carries = (e: DragEvent) => !own && !!e.dataTransfer && Array.from(e.dataTransfer.types).some((x) => x === 'Files' || x === 'text/uri-list' || x === 'text/plain');
  window.addEventListener('dragenter', (e) => { if (!carries(e) || sheetOpen()) return; e.preventDefault(); void show(Array.from(e.dataTransfer!.items).map((x) => ({ kind: x.kind, type: x.type }))); });
  // (Left the window: the pointer went to nothing of the page's.)
  window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) hide(); });
  // (A file or a link nobody here takes — a sheet in front, a video over the player — is refused: left to itself the
  // window would open it in the app's place. A field still takes text, a file field its file.)
  const stray = (e: DragEvent): boolean => {
    if (own || e.defaultPrevented || !e.dataTransfer) return false; const ty = Array.from(e.dataTransfer.types); const el = e.target as Element | null; const field = el?.closest?.('input, textarea, [contenteditable]') as HTMLInputElement | null;
    return ty.includes('Files') ? field?.type !== 'file' : ty.includes('text/uri-list') && !field;
  };
  window.addEventListener('dragover', (e) => { if (!wanted) { if (stray(e)) { e.preventDefault(); e.dataTransfer!.dropEffect = 'none'; } return; } e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; veil?.at(e.clientX, e.clientY); });
  window.addEventListener('drop', (e) => {
    if (!wanted) { if (stray(e)) e.preventDefault(); return; } e.preventDefault(); const area = veil?.at(e.clientX, e.clientY) ?? 'download'; hide();
    const dt = e.dataTransfer; if (!dt) return; const files = Array.from(dt.files); const text = dt.getData('text/uri-list') || dt.getData('text/plain');
    void import('./dropAreas').then((m) => m.dropOn(area, files, text)).catch((x) => toast(String((x as Error)?.message ?? x), 'error'));
  });
  window.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey; if (!mod || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'n' && !e.shiftKey) { e.preventDefault(); void import('../views/add').then((m) => m.addSheet()); }
    else if (k === ',') { e.preventDefault(); navigate('/settings'); }
    else if (k === 'l' && !typing(e)) { e.preventDefault(); toggleLimiter(); }
    else if (k === 'v' && !typing(e) && !sheetOpen()) {
      void (async () => { const text = await clipboardText(); if (text && parseSources(text).length) void import('../views/add').then((m) => m.addSheet(text)); })();
    }
  });
}
/** The speed limiter on or off (the last limit kept, 2 MB/s the first time). */
export function toggleLimiter(): void {
  const s = getSettings(); const eng = getEngine(); const KEY = 'kt.lastLimit';
  if (!eng.can.limits) return;
  let l: typeof s.limits;
  if (s.limits.down) { try { localStorage.setItem(KEY, String(s.limits.down)); } catch { /* none */ } l = { ...s.limits, down: 0 }; }
  else { let v = 2 * 1048576; try { v = Number(localStorage.getItem(KEY)) || v; } catch { /* none */ } l = { ...s.limits, down: v }; }
  updateSettings({ limits: l }); void eng.setLimits?.(l);
  toast(l.down ? t('sbLimit', { v: t('perSecond', { n: formatBytes(l.down) }) }) : t('sbLimitOff'));
  window.dispatchEvent(new CustomEvent('kt:limits'));
}
