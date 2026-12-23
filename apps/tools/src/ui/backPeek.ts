// Android's Back gesture as the finger draws it (native/android/KtBack.java, Android 14 and later): what Back is about to
// put away gives way a little under the finger — a sheet sinks, a page shrinks aside — and springs back when the finger
// returns. Let go, the press itself comes as any other Back (ui/backnav.ts), so nothing here ever closes a thing.
import { SPRING, reducedMotion } from './drag';
import { covered } from './backnav';
import { previousPath } from '../router';

let el: HTMLElement | null = null; let sheet = false;
/** The top sheet; else the page, when Back leaves it for another one — never under a player, a viewer or an editor
 *  (Back is theirs), nor at the very start, where Back only asks. */
function target(): HTMLElement | null {
  const s = document.querySelectorAll<HTMLElement>('.sheet:not(.side-drawer)'); sheet = s.length > 0; if (sheet) return s[s.length - 1];
  if (covered() || (previousPath() === undefined && /^#?\/?$/.test(location.hash))) return null;
  return document.querySelector<HTMLElement>('#app > .view');
}
function clear(ms: number, e = el): void {
  if (e === el) el = null; if (!e) return;
  if (!ms) { e.style.translate = e.style.scale = e.style.transition = ''; return; }
  e.style.transition = `translate ${ms}ms ${SPRING}, scale ${ms}ms ${SPRING}`; e.style.translate = e.style.scale = '';
  setTimeout(() => { if (el !== e) e.style.transition = ''; }, ms + 20);
}
export interface BackMove { on: 'start' | 'move' | 'cancel' | 'done'; p: number; right: boolean }
export function peek(m: BackMove): void {
  if (m.on === 'cancel') { clear(260); return; }
  // (Let go: it leaves from where the finger had it; what stays after all — the press closed something in it — springs back.)
  if (m.on === 'done') { const e = el; el = null; if (e) setTimeout(() => clear(e.isConnected ? 200 : 0, e), 40); return; }
  if (m.on === 'start') { clear(0); el = reducedMotion() ? null : target(); if (el) el.style.transition = 'none'; return; }
  if (!el) return;
  // (Most of the way in the first half of the pull, then slower, as the system's own.)
  const p = 1 - (1 - Math.max(0, Math.min(1, m.p))) ** 2;
  if (sheet) { el.style.translate = `0 ${(p * 48).toFixed(1)}px`; return; }
  el.style.scale = String(1 - 0.06 * p); el.style.translate = `${((m.right ? -1 : 1) * p * 24).toFixed(1)}px 0`;
}
