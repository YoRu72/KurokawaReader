// The open place tapped again in the phone's bar. One step each time: a page opened inside it — back to the tab it was
// opened from (as it was: main.ts keeps that page), else to the place's start; a page read down — to its top, with the
// bars; already at the top — the place's first tab. Back is as after any tap in the bar (router.ts openTab): not a step.
import { openAt, sectionOf, routerInternals } from '../router';
import { placesIn } from './placeEnv';
import { isTabOf, placeAt } from './placeTabs';
import { reducedMotion } from './drag';

const shown = (x: Element): boolean => x.getClientRects().length > 0;
/** What is read down in the page, if anything: the tallest part of it that is not at its top. */
function readDown(view: HTMLElement): HTMLElement | null {
  let best: HTMLElement | null = null;
  for (const x of view.querySelectorAll<HTMLElement>('*')) if (x.scrollTop > 8 && x.clientHeight > innerHeight * 0.35 && shown(x) && x.clientHeight > (best?.clientHeight ?? 0)) best = x;
  return best;
}
function toTop(x: HTMLElement): void {
  // (From far down: the last two screens only, so it never takes long.)
  if (x.scrollTop > x.clientHeight * 3) x.scrollTop = x.clientHeight * 2;
  x.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' });
}
export function again(dest: string, root: string, view: HTMLElement | null): void {
  window.dispatchEvent(new Event('kt:bars'));
  const path = location.hash.replace(/^#/, '') || '/'; const list = placesIn(dest);
  const files = view?.querySelector<HTMLElement>('.files-view[data-top]') ?? (view?.matches('.files-view[data-top]') ? view : null);
  if (files?.dataset.top && dest === 'files') {
    // (Files: up to the top of the storage it is in, then to the top of the list, then Files' Home where it has one.)
    if (files.dataset.at !== files.dataset.top) { openAt(dest, files.dataset.top === 'c:home' ? root : `/files?p=${encodeURIComponent(files.dataset.top!)}`); return; }
    const d = readDown(files); if (d) toTop(d); else if (window.scrollY > 8) window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' });
    else if (files.hasAttribute('data-home') && files.dataset.at !== 'c:home') openAt(dest, root); return;
  }
  if (!isTabOf(path, list, root)) {
    // (The tab it was opened from, when it is in the history of this place.)
    const st = routerInternals.stack; let from: string | null = null;
    for (let i = st.length - 1; i >= 0 && sectionOf(st[i]) === dest; i--) if (isTabOf(st[i], list, root)) { from = st[i]; break; }
    openAt(dest, from ?? root); return;
  }
  const down = view && readDown(view); if (down) { toTop(down); return; }
  if (window.scrollY > 8) { window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' }); return; }
  // (A group of Settings is a level of its page, not of its address: the page made anew at its start.)
  if (dest === 'settings') { if (view?.querySelector('.settings-view:not([data-level="home"]):not(.kset-two)') || view?.matches('.settings-view:not([data-level="home"]):not(.kset-two)')) window.dispatchEvent(new Event('kt:remount')); return; }
  const words = !list.length || list[0].key.startsWith('q:'); const first = words ? root : list[0].path;
  const at = path === root ? (remembered(dest, list[0]?.key) ? 1 : 0) : words ? 1 : placeAt(path, list);
  if (at !== 0) openAt(dest, first);
}
/** A place opened by its plain address shows the tab it had last: whether that is another than its first. */
function remembered(dest: string, first?: string): boolean {
  const k = ({ anime: 'kt.anime.tab', tv: 'kt.tv.tab', videos: 'kt.videos.tab' } as Record<string, string>)[dest]; if (!k) return false;
  try { const v = localStorage.getItem(k); return !!v && v !== first; } catch { return false; }
}
