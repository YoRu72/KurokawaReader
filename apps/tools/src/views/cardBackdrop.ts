// A card's «Set as background» (a computer): the title's wide picture fetched, copied into the background library
// (theme/bgLib.ts — checked and stored as a picture added by hand would be) and chosen as the app's background; Undo
// puts the background that was there back (the picture stays in the library, under Settings → Appearance).
import { toast } from '../ui/dom';
import { t } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import { offerUndo } from '../ui/undo';
import { request } from '../http';

/** The picture at `url` made the background, named after the title. */
export async function useAsBackdrop(url: string, name: string): Promise<boolean> {
  const label = `⁨${name}⁩`;
  toast(t('hlBackdropAdding', { name: label }), 'info', 60_000);
  const [{ addFile, BgError }, { faultText }] = await Promise.all([import('../theme/bgLib'), import('./bgLibrary')]);
  try {
    const r = await request(url, { binary: true, timeoutMs: 30_000 });
    if (r.status !== 200 || !r.body) throw new BgError('decode');
    const bin = atob(r.body); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const it = await addFile(new Blob([u8]), name, 'file');
    const was = getSettings().animBg; const now = `scene:user:${it.id}` as const;
    updateSettings({ animBg: now });
    offerUndo(t('hlBackdropSet', { name: label }), () => updateSettings({ animBg: was }), () => updateSettings({ animBg: now }));
    return true;
  } catch (e) {
    toast(e instanceof BgError ? faultText(e.fault) : t('hlBackdropFailed'), 'error', 6000); return false;
  }
}
