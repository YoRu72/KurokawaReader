// Android's Back gesture as the finger draws it (native/android/KtBack.java, Android 14 and later): what Back is about to
// put away gives way a little under the finger — a sheet sinks, a page shrinks aside — and springs back when the finger
// returns. Let go, the press itself comes as any other Back (ui/backnav.ts), so nothing here ever closes a thing.
import { SPRING, reducedMotion } from './drag';
import { covered } from './backnav';
import { previousPath } from '../router';

let els: HTMLElement[] = []; let sheet = false;
/** The top sheet; else the page, when Back leaves it for another one — never under a player, a viewer or an editor
 *  (Back is theirs), nor at the very start, where Back only asks. A page gives way as its parts: a scale on the page
 *  itself would take its fixed ones (the round button, a selection's bar) from the screen's edge to the page's, far below;
 *  and each part shrinks toward the middle of the screen, not of a page that may be many screens long. */
function target(): HTMLElement[] {
  const s = document.querySelectorAll<HTMLElement>('.sheet:not(.side-drawer)'); sheet = s.length > 0; if (sheet) return [s[s.length - 1]];
  if (covered() || (previousPath() === undefined && /^#?\/?$/.test(location.hash))) return [];
  const parts: HTMLElement[] = [];
  // (A page loaded on its first use sits in a shell, a page in the page — main.ts lazyView —, so looked through to its parts.)
  const open = (v: Element) => { for (const x of Array.from(v.children) as HTMLElement[]) { const c = getComputedStyle(x); if (x.classList.contains('view') || c.display === 'contents') open(x); else if (c.position !== 'fixed' && x.getClientRects().length > 0) parts.push(x); } };
  document.querySelectorAll('#app > .view').forEach(open);
  for (const [x, r] of parts.map((x) => [x, x.getBoundingClientRect()] as const)) x.style.transformOrigin = `${innerWidth / 2 - r.left}px ${innerHeight / 2 - r.top}px`;
  return parts;
}
function clear(ms: number, was = els): void {
  if (was === els) els = [];
  for (const e of was) {
    if (!ms || !e.isConnected) { e.style.translate = e.style.scale = e.style.transition = e.style.transformOrigin = ''; continue; }
    e.style.transition = `translate ${ms}ms ${SPRING}, scale ${ms}ms ${SPRING}`; e.style.translate = e.style.scale = '';
    setTimeout(() => { if (!els.includes(e)) e.style.transition = e.style.transformOrigin = ''; }, ms + 20);
  }
}
export interface BackMove { on: 'start' | 'move' | 'cancel' | 'done'; p: number; right: boolean }
export function peek(m: BackMove): void {
  if (m.on === 'cancel') { clear(260); return; }
  // (Let go: it leaves from where the finger had it; what stays after all — the press closed something in it — springs back.)
  if (m.on === 'done') { const was = els; els = []; setTimeout(() => clear(200, was), 40); return; }
  if (m.on === 'start') { clear(0); els = reducedMotion() ? [] : target(); for (const e of els) e.style.transition = 'none'; return; }
  // (Most of the way in the first half of the pull, then slower, as the system's own.)
  const p = 1 - (1 - Math.max(0, Math.min(1, m.p))) ** 2;
  for (const e of els) {
    if (sheet) { e.style.translate = `0 ${(p * 48).toFixed(1)}px`; continue; }
    e.style.scale = String(1 - 0.06 * p); e.style.translate = `${((m.right ? -1 : 1) * p * 24).toFixed(1)}px 0`;
  }
}
