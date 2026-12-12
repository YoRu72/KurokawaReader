// «Find subtitles automatically» offered once, in plain words with «Turn on»: after the first subtitle source is
// installed, or after a search by hand while it is off — never again once it has been shown (it is off by default and
// was hard to find: Settings → Subtitles only).
import { t } from '../i18n';
import { toast } from '../ui/dom';
import { getPrefs, updatePrefs } from '../player/prefs';

const KEY = 'kt.subAutoOffered';
export function offerAuto(delay = 0): void {
  if (getPrefs().autoSubs) return;
  try { if (localStorage.getItem(KEY)) return; } catch { return; }
  window.setTimeout(() => {
    if (getPrefs().autoSubs) return;
    try { if (localStorage.getItem(KEY)) return; localStorage.setItem(KEY, '1'); } catch { return; }
    toast(t('subAutoOffer'), 'info', 12000, { label: t('subAutoTurnOn'), run: () => { updatePrefs({ autoSubs: true }); toast(t('subAutoTurnedOn'), 'info', 5000); window.dispatchEvent(new CustomEvent('kt-subauto', { detail: true })); } });
  }, delay);
}
