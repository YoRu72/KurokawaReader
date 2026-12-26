import { t } from '../../i18n';
import { navigate } from '../../router';
import { toast } from '../../ui/dom';
import { tolled, type BringJob, type Bringing } from '../../manga/backupBring';
import { forgetBring } from '../../manga/bringNow';
import { num } from './libraryUi';

export const seen: { open: boolean; last: BringJob | null } = { open: false, last: null };
export const howFar = (j: BringJob): { a: string; b: string } => { const { a, b } = tolled(j); return { a: num(a), b: num(b) }; };
export const whyStopped = (j: BringJob): string => (j.why === 'room' ? t('mbkRoom') : j.why === 'file' ? t('mbkCut') : j.why ? t('mbkBad') : t('mbkHalted', howFar(j)));

const stays = new WeakSet<Bringing>();
export function follow(b: Bringing): Bringing {
  if (stays.has(b)) return b; stays.add(b);
  void b.end.then((j) => {
    if (seen.open) return; seen.last = j;
    if (j.state === 'done') toast(t('mbkDone'), 'info', 6000, { label: t('mlSee'), run: () => navigate('/manga/backup') }); else if (j.why) toast(whyStopped(j), 'error', 6000, { label: t('mlSee'), run: () => navigate('/manga/backup') });
  }); return b;
}
export async function goOn(id: string): Promise<Bringing | null> { const b = await (await import('../../manga/backupBring')).resume(id).catch(() => null); if (b) return follow(b); forgetBring(); return null; }
