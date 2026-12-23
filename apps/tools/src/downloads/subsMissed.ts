// A finished video whose subtitles the site refused (it limits them first when many are asked for): the video is kept
// whole, which languages are missing is said on its card and on its page, and one tap asks for them alone — the video is
// not fetched again. The shells do the asking (Task.meta.subsMissed / subsTrying; the engine's resume on a finished one).
import { h, icon, iconButton, toast } from '../ui/dom';
import { t, getLang } from '../i18n';
import { getEngine } from '../engine';
import type { Task } from '../engine/types';

export const missedSubs = (x: Task): string[] => (x.state === 'done' && Array.isArray(x.meta?.subsMissed) ? x.meta!.subsMissed!.filter((l) => typeof l === 'string') : []);
// (Named by the system, not by the player's table of languages: the downloads list is on the first screen. «en-j3PyPqV», a site's own code: its language.)
const named = (code: string): string => { for (const c of [code, code.split(/[-_]/)[0]]) { try { const n = new Intl.DisplayNames([getLang()], { type: 'language' }).of(c); if (n && n !== c) return n; } catch { /* not a code the system knows */ } } return code; };
/** «The site refused the subtitle: Arabic, English». */
export const missedText = (x: Task): string => t('vSubsMissed', { langs: missedSubs(x).map((l) => named(l)).join(getLang() === 'ar' ? '، ' : getLang() === 'ja' || getLang() === 'zh' ? '、' : ', ') });
const asked = new Set<string>();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Asked again, and what came of it said — also when the page was left meanwhile. */
export async function retrySubs(x: Task): Promise<void> {
  if (asked.has(x.id) || x.meta?.subsTrying) return; asked.add(x.id);
  try {
    const eng = getEngine(); await eng.resume(x.id);
    for (let i = 0; i < 400; i++) {
      await wait(i < 10 ? 500 : 1000); const y = (await eng.list()).find((z) => z.id === x.id); if (!y) return; if (y.meta?.subsTrying) continue;
      toast(missedSubs(y).length ? t('vSubsStill') : t('vSubsGot'), missedSubs(y).length ? 'error' : undefined); return;
    }
  } catch (e) { toast(String((e as Error)?.message ?? e), 'error'); } finally { asked.delete(x.id); }
}
/** The card's button: the subtitle sign, turning while it is asked for. */
export function missedButton(x: Task): HTMLElement | null {
  if (!missedSubs(x).length) return null; const busy = !!x.meta?.subsTrying;
  const b = iconButton('subtitles', t('vSubsRetry'), (e) => { e.stopPropagation(); void retrySubs(x); }); b.dataset.act = 'subs';
  if (busy) { b.replaceChildren(h('span', { class: 'spinner tiny' })); b.setAttribute('aria-busy', 'true'); (b as HTMLButtonElement).disabled = true; }
  return b;
}
/** The video's page: what is missing, and the button in words. */
export function missedNote(x: Task): HTMLElement | null {
  if (!missedSubs(x).length) return null; const busy = !!x.meta?.subsTrying;
  return h('div', { class: 'plan-note bad subs-missed' }, h('p', { class: 'err-line', dir: 'auto' }, missedText(x)),
    h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'subs', disabled: busy, onclick: () => void retrySubs(x) }, busy ? h('span', { class: 'spinner tiny' }) : icon('subtitles'), t('vSubsRetry')));
}
