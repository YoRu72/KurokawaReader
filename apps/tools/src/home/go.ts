// A link of the «Continue» tile opened (the widget, a shortcut of the app's icon, the jump list): the episode played
// from the device when it is here, else its show's page; today's episodes; the downloads.
import { navigate } from '../router';
import { getSettings } from '../settings';
import { activeProfile } from '../library/profiles';
import { parseGo, showPath } from './tile';

export async function openGo(url: string): Promise<void> {
  const g = parseGo(url); if (!g || g.do === 'downloads') { navigate('/'); return; }
  if (g.do === 'today') { navigate(getSettings().addons.includes('anime') || !getSettings().addons.includes('tv') ? '/anime?tab=schedule' : '/tv?tab=schedule'); return; }
  // (A profile behind a PIN: its page waits under the question; nothing plays by itself.)
  navigate(showPath(g)); if (activeProfile().pin) return;
  const D = await import('../local/onDevice'); const e = (await D.onDevice({ quick: true }).catch(() => [])).find((x) => x.show === g.show && (x.kind === 'anime' || x.season === g.season) && x.episode === g.episode); if (e) await D.playDev(e);
}
