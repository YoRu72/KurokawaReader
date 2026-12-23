// The subtitles a site refused (subsMissed.ts), asked for again; and the note on the video's page. Fetched when it is needed.
import { h, icon, toast } from '../ui/dom';
import { t } from '../i18n';
import { getEngine } from '../engine';
import type { Task } from '../engine/types';
import { missedSubs, missedText } from './subsMissed';

const asked = new Set<string>();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** What came of subtitles asked for by themselves, said — also when the page was left meanwhile. */
export async function watchSubs(id: string): Promise<void> {
  const eng = getEngine();
  for (let i = 0; i < 400; i++) {
    await wait(i < 10 ? 500 : 1000); const y = (await eng.list()).find((z) => z.id === id); if (!y) return; if (y.meta?.subsTrying) continue;
    toast(missedSubs(y).length ? t('vSubsStill') : t('vSubsGot'), missedSubs(y).length ? 'error' : undefined); return;
  }
}
export async function retrySubs(x: Task): Promise<void> {
  if (asked.has(x.id) || x.meta?.subsTrying) return; asked.add(x.id);
  try { await getEngine().resume(x.id); await watchSubs(x.id); } catch (e) { toast(String((e as Error)?.message ?? e), 'error'); } finally { asked.delete(x.id); }
}
/** The video's page: what is missing, and the button in words. */
export function missedNote(x: Task): HTMLElement | null {
  if (!missedSubs(x).length) return null; const busy = !!x.meta?.subsTrying;
  return h('div', { class: 'plan-note bad subs-missed' }, h('p', { class: 'err-line', dir: 'auto' }, missedText(x)),
    h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'subs', disabled: busy, onclick: () => void retrySubs(x) }, busy ? h('span', { class: 'spinner tiny' }) : icon('subtitles'), t('vSubsRetry')));
}
