// An import goes on wherever the reader is: this stays with it when its page is left, and says at the end how it went.
import { t } from '../../i18n';
import { navigate } from '../../router';
import { toast } from '../../ui/dom';
import { tolled, type BringJob, type Bringing } from '../../manga/backupBring';
import { forgetBring } from '../../manga/bringNow';
import { num } from './libraryUi';

/** `open`: the page is on the screen and tells it itself. `last`: over while it was not, still to be shown there. */
export const seen: { open: boolean; last: BringJob | null } = { open: false, last: null };
export const howFar = (j: BringJob): { a: string; b: string } => { const { a, b } = tolled(j); return { a: num(a), b: num(b) }; };
export const whyStopped = (j: BringJob): string => (j.why === 'room' ? t('mbkRoom') : j.why === 'file' ? t('mbkCut') : j.why ? t('mbkBad') : t('mbkHalted', howFar(j)));

const stays = new WeakSet<Bringing>();
export function follow(b: Bringing): Bringing {
  if (stays.has(b)) return b; stays.add(b);
  void b.end.then((j) => {
    // (What its works still lack is looked for by itself: manga/start.ts.)
    if (seen.open) return; seen.last = j;
    if (j.state === 'done') toast(t('mbkDone'), 'info', 6000, { label: t('mlSee'), run: () => navigate('/manga/backup') }); else if (j.why) toast(whyStopped(j), 'error', 6000, { label: t('mlSee'), run: () => navigate('/manga/backup') });
  }); return b;
}
/** One that was stopped or cut off, on from there. Null: it cannot. */
export async function goOn(id: string): Promise<Bringing | null> { const b = await (await import('../../manga/backupBring')).resume(id).catch(() => null); if (b) return follow(b); forgetBring(); return null; }
