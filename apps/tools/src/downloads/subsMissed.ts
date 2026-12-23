// A finished video whose subtitles the site refused (it limits them first when many are asked for): the video is kept
// whole, which languages are missing is said on its card and on its page, and one tap asks for them alone — the video is
// not fetched again. The shells do the asking (Task.meta.subsMissed / subsTrying; the engine's resume on a finished one).
import { h, iconButton } from '../ui/dom';
import { t, getLang } from '../i18n';
import { ktPlugin } from '../native';
import type { Task } from '../engine/types';

export const missedSubs = (x: Task): string[] => (x.state === 'done' && Array.isArray(x.meta?.subsMissed) ? x.meta!.subsMissed!.filter((l) => typeof l === 'string') : []);
// (Named by the system, not by the player's table of languages: the downloads list is on the first screen. «en-j3PyPqV», a site's own code: its language.)
export const langNamed = (code: string): string => { for (const c of [code, code.split(/[-_]/)[0]]) { try { const n = new Intl.DisplayNames([getLang()], { type: 'language' }).of(c); if (n && n !== c) return n; } catch { /* not a code the system knows */ } } return code; };
/** «The site refused the subtitle: Arabic, English». */
export const missedText = (x: Task): string => t('vSubsMissed', { langs: missedSubs(x).map((l) => langNamed(l)).join(getLang() === 'ar' ? '، ' : getLang() === 'ja' || getLang() === 'zh' ? '、' : ', ') });
/** Whether «Get subtitles» has a place on it: a whole video that is here, in a shell that can ask for them alone. */
export const canGetSubs = (x: Task): boolean => x.kind === 'video' && x.state === 'done' && !!x.source.url && !x.meta?.subsTrying && !(x.meta as { section?: string } | undefined)?.section && (!!ktPlugin() || typeof (window.kurokawaTools as { videoSubs?: unknown } | undefined)?.videoSubs === 'function');
/** The card's button: the subtitle sign, turning while it is asked for. */
export function missedButton(x: Task): HTMLElement | null {
  if (!missedSubs(x).length) return null; const busy = !!x.meta?.subsTrying;
  const b = iconButton('subtitles', t('vSubsRetry'), (e) => { e.stopPropagation(); void import('./subsAgain').then((m) => m.retrySubs(x)); }); b.dataset.act = 'subs';
  if (busy) { b.replaceChildren(h('span', { class: 'spinner tiny' })); b.setAttribute('aria-busy', 'true'); (b as HTMLButtonElement).disabled = true; }
  return b;
}
/** A video saved without its cover, tags or chapters: that part of the work failed, the video is whole. */
export const extrasNote = (x: Task): string => (x.state === 'done' && x.meta?.extrasMissed ? t('vExtrasMissed') : '');
