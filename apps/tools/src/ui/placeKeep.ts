// Android ends an app in the background to free memory, and opens it later as if nothing had happened: where the app was
// — each tab's history and the page in front, scrolled as it was — is written down each time it is left, and put back on
// such a start, before anything is drawn (main.ts asks the phone whether it is one: MainActivity.revived). A start the
// reader makes anew opens the downloads as ever. A video that was open is offered by one line, never started.
import { routerInternals } from '../router';

const KEY = 'kt.tmp.place';   // (kt.tmp: never in the settings backup)
const DAYS = 7;
interface Held { at: number; paths: string[]; tabs: [string, string[]][]; y: number; body: number }
const path = (x: unknown): x is string => typeof x === 'string' && /^\/[^\s]{0,2000}$/.test(x) && !/^\/(pick|open|add|install|continue)\b/.test(x);

/** Written down whenever the app is left. */
export function keepPlace(): void {
  const save = () => {
    const { stack, runs, keepRuns } = routerInternals; if (/^#\/(pick|open|mini|overlay)/.test(location.hash)) return;
    keepRuns(); const sc = document.querySelector<HTMLElement>('#app > .view .body');
    const v: Held = { at: Date.now(), paths: stack.filter(path).slice(-12), tabs: [...runs].map(([k, r]) => [k, r.filter(path).slice(-6)] as [string, string[]]).filter(([, r]) => r.length), y: Math.round(scrollY), body: Math.round(sc?.scrollTop ?? 0) };
    try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* full */ }
  };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') save(); });
  addEventListener('pagehide', save); addEventListener('ktleft', save);
}
/** The history as it was written down, for the start to draw; null when there is none to put back. */
export function takePlace(): { path: string; scroll: [number, number] } | null {
  let v: Held | null = null; try { v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Held | null; } catch { v = null; }
  if (!v || typeof v.at !== 'number' || Date.now() - v.at > DAYS * 864e5 || !Array.isArray(v.paths)) return null;
  const paths = v.paths.filter(path); if (!paths.length || (location.hash && !/^#\/?$/.test(location.hash))) return null;
  const { stack, runs, setMove, settle } = routerInternals;
  for (const [k, r] of Array.isArray(v.tabs) ? v.tabs : []) if (typeof k === 'string' && Array.isArray(r) && r.some(path)) runs.set(k, r.filter(path));
  history.replaceState(history.state, '', `#${paths[paths.length - 1]}`); stack.splice(0, stack.length, ...paths); setMove('pop'); settle();
  return { path: paths[paths.length - 1], scroll: [Number(v.y) || 0, Number(v.body) || 0] };
}
