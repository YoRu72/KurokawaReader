// Everything the app looks for by itself, given to the one clock (clock.ts) a moment after the first screen. Only what is
// small stands here; the code that does the asking is fetched when its turn comes. (The manga check comes by itself where
// the section was ever opened: manga/start.ts, updateRun.ts.)
import { conn } from '../manga/conn';
import { EVERY_MS, lastLiveCheck, liveOn, runLiveCheck } from '../liveUpdates';
import { nativePlatform } from '../native';
import { getSettings, onSettingsChange } from '../settings';
import { appCheck } from '../updates';
import { onChecks, poke, register, startClock, states, wake, type Check } from './clock';
import { lists } from './lists';

const MIN = 60_000, DAY = 86_400_000;
/** Add-ons, themes and wallpapers. (Not on a connection that costs — unless nothing was looked for in three days: who
 *  has only mobile data gets them too; not while data is to be saved.) */
const live: Check = {
  id: 'live', every: () => (liveOn() ? EVERY_MS : 0), onOpen: 30 * MIN, last: lastLiveCheck,
  needs: () => (!conn().saver && Date.now() - lastLiveCheck() > 3 * DAY ? {} : { free: true }),
  async run() { const r = await runLiveCheck(false); return r.offline ? { ended: 'failed', why: 'network' } : { ended: 'ok', found: r.addons.length + r.themes.length + r.scenes.length }; },
};

let begun = false;
export function start(): void {
  if (begun) return; begun = true; register(appCheck); register(live); register(lists());
  // (A phone out of sight: nothing of the page ticks; Android looks by itself then, notify/look.ts. A computer's window in the tray goes on.)
  startClock({ away: () => document.hidden && ['android', 'ios'].includes(nativePlatform()) });
  void import('../notify/notify').then((m) => m.startNotify()).catch((e) => console.warn('notices', e)); void import('../tv/webhooks').then((m) => register(m.hooksCheck)).catch(() => undefined);
  // (What people follow is read from their lists: once the first screen has settled.)
  setTimeout(() => void Promise.all([import('./episodes'), import('../downloads/autoState')]).then(async ([E, AS]) => {
    register(await E.episodes()); let was: number | null = null;
    // (The page of automatic downloads says when they are looked at next.)
    const say = (): void => { const s = states().find((x) => x.id === 'episodes'), next = s && !s.running ? s.next ?? null : null; if (next !== was) AS.setNextRun('anime', (was = next)); }; onChecks(say); say();
  }).catch((e) => console.warn('checks', e)), 5000);
  setTimeout(() => { const v = (): void => { if (getSettings().addons.includes('video')) void import('../video/followCheck').then((m) => m.startFollows()).catch((e) => console.warn('checks', e)); }; v(); onSettingsChange(v); }, 6000);
  let t = 0; onSettingsChange(() => { window.clearTimeout(t); t = window.setTimeout(poke, 1000); });
  // (A computer's shell wakes the page while its window is hidden: there a page's own timers run late.)
  (window.kurokawaTools as unknown as { onShell?(f: (m: { what?: string }) => void): unknown } | undefined)?.onShell?.((m) => { if (m?.what === 'look') wake(); });
}
