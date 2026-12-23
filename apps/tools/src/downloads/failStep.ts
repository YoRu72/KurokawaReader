// The person's own turn after a failure trying again cannot mend: signed in to the site (its check, an age, a private or
// members' video), or its page opened. Here once for the card, the swipe and the download's page.
import { t } from '../i18n';
import type { Task } from '../engine/types';
import { getEngine } from '../engine';
import type { Failure } from './errors';

/** The step's button: its words and its picture; null when the step is not one of these. */
export const personStep = (f: Failure | null): { label: string; icon: string } | null => (!f?.noRetry ? null : f.step === 'signIn' ? { label: t('vSignIn'), icon: 'key' } : { label: t('vOpenPage'), icon: 'globe' });
/** The step taken: the site opened to sign in, then the download goes on with that sign-in; or its page opened. */
export async function takeStep(x: Task, f: Failure): Promise<void> {
  const url = x.source.url; if (!url) return;
  if (f.step !== 'signIn') { (await import('../browser')).openBrowser(url); return; }
  const go = () => getEngine().resume(x.id).then(() => undefined);
  const C = await import('./cookies');
  // (A phone keeps the sign-in as a jar and a download names the one it uses; a computer keeps one per site by itself.)
  if (C.jarsAvailable()) { C.signInFor(url, () => void (async () => { let host = ''; try { host = new URL(url).host; } catch { /* no jar then */ } const jar = (await C.jars(host)).sort((a, b) => b.savedAt - a.savedAt)[0]; if (jar) await (await import('./rules')).setTaskMeta(x.id, { cookieJar: jar.id }); await go(); })().catch(() => undefined)); return; }
  (await import('../video/signin')).pcSignIn(url, () => void go().catch(() => undefined));
}
