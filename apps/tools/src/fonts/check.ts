// A source's own check page, opened by the user's hand only: on a phone in the app's page view, on a computer in the
// shell's check window, where the user passes it himself and downloads the font there. Nothing in it is passed,
// clicked or timed by the app. One way for the player's Fonts sheet and the Fonts page.
import { h, icon, openSheet, toast } from '../ui/dom';
import { t } from '../i18n';
import * as N from '../player/fontNet';
import { isPhone } from '../player/fontDir';

const and = (): string => (document.documentElement.lang === 'ar' ? '، ' : ', ');
/** The computer's shell has its own check window (fontwindow.rs). */
const hasWindow = (): boolean => typeof (window as unknown as { kurokawaTools?: { fontWindow?: unknown } }).kurokawaTools?.fontWindow === 'function';
/** `file`: the check stands before a font's file (a computer's window needs one to bring back). */
export const canCheck = (file = true): boolean => isPhone() || (file && hasWindow());
const askFetch = (closed: Promise<void>): Promise<boolean> => new Promise((done) => {
  let yes = false; const a = openSheet(t('fnFetchAsk'), t('cancel'), { stack: true, onClose: () => done(yes) }); a.el.classList.add('confirm-sheet', 'kt-fn-fetch');
  a.body.append(h('p', { dir: 'auto' }, t('fnFetchAskLine')));
  a.actions.append(h('button', { type: 'button', class: 'btn tonal', 'data-act': 'fn-fetch-no', onclick: () => a.close() }, t('cancel')),
    h('button', { type: 'button', class: 'btn primary', 'data-act': 'fn-fetch-yes', onclick: () => { yes = true; a.close(); } }, icon('download'), t('fnFetchHere')));
  void closed.then(() => { if (a.el.isConnected) a.close(); });
});
/** 'passed': the user says he passed it (ask the source again); a list: the families the window brought; null: neither. */
export async function passCheck(host: string, family?: string, others?: () => string[]): Promise<'passed' | string[] | null> {
  if (isPhone()) {
    const { confirmSheet } = await import('../ui/askFirst');
    // (The source's page in the app's own page view; when he has closed it, he says whether he passed it.)
    const yes = await N.openCheck({ host, family, title: t('fnCheckTitle'), finished: () => confirmSheet(t('fnCheckAsk'), [t('fnCheckAskLine')], t('fnSearchAgain'), false) });
    if (yes && family && N.stateOf(family)?.state === 'needsUser') toast(t('fnCheckAgain'), 'info', 6000); return yes ? 'passed' : null;
  }
  if (!family) return null;
  // (With the file's address known, a sheet offers to send the still-open window to it. Every file it catches is
  // verified as a download is.)
  const r = await N.openCheckWindow({ host, family, title: t('fnCheckWinTitle'), others, ask: askFetch, onOpen: (known) => { if (!known) toast(t('fnCheckWinTitle'), 'info', 8000); },
    onFile: (x) => { if (x.result === 'saved') toast(t('fnCaught', { names: x.families.join(and()) }), 'info', 5000); else toast(t(x.result === 'tooBig' ? 'fnTooBig' : 'fnWrongFont'), 'error', 5000); } });
  return r?.saved.length ? r.saved : null;
}
