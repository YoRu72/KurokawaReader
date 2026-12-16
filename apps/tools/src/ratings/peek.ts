// The profile's own score of a title for its card (one read of the store, kept until a rating changes): ratings/store.ts.
import { pk } from '../library/profiles';
import { h, icon } from '../ui/dom';
import { t, localDigits } from '../i18n';
let cache: Record<string, { score?: unknown }> | null = null;
if (typeof window !== 'undefined') window.addEventListener('kt-ratings', () => { cache = null; });
export function myScore(id?: string): number {
  if (!id || !/^tt\d/.test(id)) return 0;
  if (!cache) { try { cache = (JSON.parse(localStorage.getItem(pk('kt.ratings')) ?? '{}') as typeof cache) ?? {}; } catch { cache = {}; } }
  const s = cache![id]?.score; return typeof s === 'number' ? s : 0;
}
/** The card's corner mark «★ 8» when the profile rated it (else nothing). */
export function myRateMark(id?: string): HTMLElement | null {
  const n = myScore(id); if (!n) return null;
  return h('span', { class: 'my-rate', 'aria-label': t('rateYoursN', { n: localDigits(n) }) }, icon('star'), localDigits(n));
}
