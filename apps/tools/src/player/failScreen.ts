// The end of recovery: what went wrong, in a sentence; what was tried, in order; and the ways on — another source,
// try again, an outside player (a computer), the details copied. Put away without a choice before the video ever
// started, the player is left with it: never a dead black screen behind.
import { h, icon, toast } from '../ui/dom';
import { t, localDigits } from '../i18n';
import type { Tried } from './recovery';
import { openMenu } from './menu/host';

export interface FailScreen {
  why: string; tried: Tried[];
  /** The video never started: putting the screen away leaves the player. */
  startup: boolean;
  retry(): void; leave(): void;
  another?: () => void; external?: () => void;
  /** A decoding setting was changed and the video never started: every decoding setting back to its default, tried again. */
  resetDecoding?: () => void;
  details(): string;
}
export function showFailure(o: FailScreen): { close(): void } {
  let acted = false;
  // (The last «trying again» is over: it would lie on this sheet's first button.)
  document.querySelectorAll('.toast:not(.with-action):not(.undo-snack)').forEach((x) => x.remove());
  const sh = openMenu(t('recoverFailTitle'), { stack: true, onClose: () => { if (!acted && o.startup) o.leave(); } });
  sh.body.classList.add('kt-problem', 'kt-fail');
  const act = (label: string, ic: string, cls: string, fn: () => void, keep = false) => h('button', { type: 'button', class: `btn ${cls}`, onclick: () => { if (keep) { fn(); return; } acted = true; sh.close(); fn(); } }, icon(ic), label);
  const list = o.tried.length ? h('div', { class: 'kt-fail-tried' }, h('h4', null, t('recoverTried', { n: localDigits(o.tried.length) })),
    h('ol', null, ...o.tried.map((x) => h('li', { dir: 'auto' }, x.label, x.why && x.why !== o.why ? h('small', { class: 'src', dir: 'auto' }, x.why) : null)))) : null;
  sh.body.append(h('p', { class: 'kt-problem-msg', dir: 'auto' }, o.why), list ?? '',
    h('div', { class: 'ext-error-actions' },
      ...(o.another ? [act(t('recoverAnother'), 'list', 'primary', o.another)] : []),
      ...(o.resetDecoding ? [act(t('decodingResetRetry'), 'refresh', o.another ? 'tonal' : 'primary', o.resetDecoding)] : []),
      act(t('streamRetry'), 'refresh', o.another || o.resetDecoding ? 'tonal' : 'primary', o.retry),
      ...(o.external ? [act(t('recoverExternal'), 'external', 'tonal', o.external)] : []),
      act(t('recoverCopy'), 'copy', 'tonal', () => { void navigator.clipboard?.writeText(o.details()).then(() => toast(t('recoverCopied')), () => toast(t('recoverCopyFailed'), 'error')); }, true)));
  return { close: () => { acted = true; sh.close(); } };
}
