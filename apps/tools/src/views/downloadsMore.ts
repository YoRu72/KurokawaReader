// The Downloads page's «More»: what acts on the whole list (tiles), its tools, the list as a file — the app's menu of
// cards (views/menuCards.ts), at its button on a computer. Loaded on the first tap that opens it.
import { openSheet, toast } from '../ui/dom';
import { t, countNum } from '../i18n';
import { getEngine } from '../engine';
import { retryFailed } from '../downloads/extras';
import type { Task } from '../engine/types';
import { navigate } from '../router';
import { getSettings, updateSettings } from '../settings';
import { menuCards } from './menuCards';
import * as D from './downloadsMenu';
import { ACTIVE, removeWithUndo } from './downloads';

const err = (e: unknown): void => toast(String((e as Error).message ?? e), 'error');

/** Slow mode: the downloads held to a gentle speed — a call, a game, a shared connection —, and back to the limits
 *  there were. */
export function setSlowMode(on: boolean): void {
  const st = getSettings(); const was = st.slowMode; if (!!was === on) return;
  const limits = was ? (was.prev ?? { down: 0, up: 0 }) : { down: 512 * 1024, up: 64 * 1024 };
  updateSettings({ limits, slowMode: was ? undefined : { prev: st.limits } }); void getEngine().setLimits?.(limits);
  toast(was ? t('slowModeOff') : t('slowModeOnToast'));
}

/** `select` (a phone: its bar has no Select button) and `screen` (Translate on screen, there on a phone's page only here). */
export function openDownloadsMore(tasks: () => Task[], at: Event | undefined, o: { select?: () => void; screen?: boolean }): void {
  const ts = tasks(); const sh = openSheet(t('navDownloads'), t('close'), { at }); const m = menuCards(sh); const eng = getEngine();
  const list = m.card(undefined, 'list');
  if (o.select) list.tile('check', t('dlSelect'), o.select, { disabled: !ts.length });
  const running = ts.filter((x) => ACTIVE.includes(x.state)); const paused = ts.filter((x) => x.state === 'paused'); const over = ts.filter((x) => x.state === 'done' || x.state === 'failed'); const failed = ts.filter((x) => x.state === 'failed');
  list.tile('pause', t('pauseAll'), () => void Promise.all(running.map((x) => eng.pause(x.id))).catch(err), { disabled: !running.length });
  list.tile('play', t('resumeAll'), () => void Promise.all(paused.map((x) => eng.resume(x.id))).catch(err), { disabled: !paused.length });
  list.tile('trash', t('clearDone'), () => removeWithUndo(over, t('tasksRemoved', { n: countNum(over.length) })), { disabled: !over.length });
  if (failed.length) list.row('refresh', t('retryFailed'), () => void retryFailed(tasks()).then((n) => toast(t('retriedN', { n: countNum(n) }))).catch(err), { value: countNum(failed.length) });

  const tools = m.card(t('dlmTools'), 'tools');
  if (eng.can.limits) tools.toggle('clock', t('slowModeOn'), () => !!getSettings().slowMode, setSlowMode, { sub: t('dlmSlowHint') });
  if (getSettings().addons.some((a) => a === 'anime' || a === 'tv')) tools.row('bell', t('autoMgrTitle'), () => void import('./autoManager').then((x) => x.openAutoManager()));
  if (getSettings().addons.some((a) => a === 'anime' || a === 'tv' || a === 'manga')) tools.row('storage', t('spcTitle'), () => navigate('/space'));
  tools.row('chart', t('dlStats'), () => D.statsSheet(tasks()));
  tools.row('history', t('trashTitle'), () => void import('./trash').then((x) => x.trashSheet()));
  if (o.screen) tools.row('translate', t('scrTitle'), () => navigate('/screen'));
  if (getSettings().addons.includes('debrid')) tools.row('cloud', t('cloud'), () => void import('./cloud').then((x) => x.cloudSheet()));
  { const mb = window.kurokawaTools as unknown as { mini?(q: { action: string }): Promise<unknown> } | undefined; if (mb?.mini) tools.row('mini', t('miniOpen'), () => void mb.mini!({ action: 'open' })); }

  const file = m.card(t('dlmFile'), 'file');
  file.row('upload', t('exportList'), () => void D.exportListFile(tasks()), { disabled: !ts.length });
  file.row('download', t('importList'), () => D.importListSheet(tasks()));
  if (ts.some((x) => x.state === 'done' || x.state === 'seeding')) {
    file.row('folder', t('removeMissing'), () => void D.removeMissing(tasks()).catch(err));
    // (Asked of the phone first: it comes into its own card.)
    void import('../downloads/wifishare').then((x) => { if (x.canShareWifi()) tools.row('wifi', t('wifiShareDone'), () => void x.shareWifiSheet(tasks())); });
  }
}
