// When the app ended badly last time (a crash it wrote down, or what Android recorded: a crash in native code,
// not answering, memory; on a computer the Rust shell's panic report — kt-core crashlog.rs), a card says so once,
// with the report to copy or to send as a GitHub issue. A computer's run that ended without a crash report and
// without closing (killed, the power gone) is only noted in the flight recorder.
import { h, icon, toast } from './dom';
import { t } from '../i18n';
import { ktPlugin } from '../native';
import { APP_VERSION } from '../repo';

type CrashSource = { lastCrash?(): Promise<{ text: string | null; unclean?: boolean }> };
export async function showLastCrash(): Promise<void> {
  const p = (ktPlugin() as unknown as CrashSource | null)?.lastCrash ? ktPlugin() as unknown as CrashSource : window.kurokawaTools as unknown as CrashSource | undefined;
  let got: { text: string | null; unclean?: boolean } | undefined; try { got = await p?.lastCrash?.(); } catch { return; }
  if (!got?.text && !got?.unclean) return;
  const R = await import('../downloads/recorder');
  if (!got.text) { R.record('app', 'the last run did not close normally (no crash report)'); return; }
  // (Scrubbed as the recorder's report is: a backtrace names the user's folders.)
  const text = R.scrub(got.text);
  R.record('crash', text.slice(0, 300));
  const report = `Kurokawa Tools ${APP_VERSION}\n\n${text}`.slice(0, 6000);
  try { localStorage.setItem((await import('../downloads/diagBundle')).CRASH_KEY, report); } catch { /* full */ }
  const close = () => { el.classList.add('leaving'); setTimeout(() => el.remove(), 180); };
  const el = h('div', { class: 'get-card crash-card', role: 'alert' },
    h('div', { class: 'get-head' }, h('span', { class: 'get-ic bad' }, icon('alert')), h('div', { class: 'grow' }, h('b', null, t('appCrashTitle')), h('small', null, t('crashHint'))),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': t('close'), onclick: close }, icon('close'))),
    h('pre', { class: 'crash-text', dir: 'ltr' }, report.split('\n').slice(0, 8).join('\n')),
    h('div', { class: 'get-actions' }, h('span', { class: 'grow' }),
      h('button', { type: 'button', class: 'btn small tonal', onclick: () => void navigator.clipboard?.writeText(report).then(() => toast(t('copied'))) }, icon('copy'), t('crashCopy')),
      h('button', { type: 'button', class: 'btn small primary', 'data-act': 'crash-send', onclick: () => { close(); void import('../views/bugReport').then((m) => m.bugReportSheet({ summary: 'The app closed unexpectedly', severity: 'crash', detail: report })); } }, icon('external'), t('crashSend'))));
  document.body.append(el);
}
