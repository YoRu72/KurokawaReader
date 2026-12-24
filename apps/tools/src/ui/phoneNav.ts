// The phone's ways between places, wired once after the first screen (main.ts): a held place (ui/holdMenu.ts), the tabs
// under the finger (ui/tabSwipe.ts), the page swiped to the next place where it has no tabs (ui/gestures.ts), the bars
// that step aside (ui/barsAway.ts), where the app was, kept for when Android ends it (ui/placeKeep.ts).
import { getSettings } from '../settings';
import { nativePlatform } from '../native';
import { wireHold } from './holdMenu';
import { tabSwipe, tabsOf, EDGE } from './tabSwipe';
import { pageSwipe } from './gestures';
import { wireBars } from './barsAway';

export function startPhoneNav(o: { view: () => HTMLElement | null; step: (dir: 1 | -1) => boolean; leaving: () => void }): void {
  const enabled = () => getSettings().swipeTabs !== false;
  wireHold(); tabSwipe({ enabled, view: o.view }); wireBars(o.view);
  // (On a page with tabs the swipe is theirs; only the header over them still goes to the next place.)
  const skip = (from: Element, x: number): boolean => !from.closest('.bottom-nav') && (x < EDGE || x > innerWidth - EDGE || (!from.closest('.topbar') && !!tabsOf(o.view())));
  pageSwipe({ enabled, view: o.view, step: o.step, skip });
  document.addEventListener('click', (e) => { if ((e.target as Element).closest?.('.tabline > button:not(.on)')) o.leaving(); }, true);
  if (nativePlatform() === 'android') void import('./placeKeep').then((m) => m.keepPlace());
}
