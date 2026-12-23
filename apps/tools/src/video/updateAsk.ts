// «Update yt-dlp» pressed beside a failure (the Add sheet, a failed download's card, Settings → Video): the newest
// fetched, then said — its version, or that it could not be fetched and why. Rejects when it could not.
import { t } from '../i18n';
import { toast } from '../ui/dom';
import { updateVideo } from './ytdlp';

/** `changed`: pressed beside a failure that says the site changed. */
export async function updateAndSay(changed = false): Promise<string | null> {
  toast(t('videoGetting'));
  try { const v = await updateVideo(changed); toast(t('videoUpdated', { v: v ?? '' })); return v; } catch (e) { toast(t('videoUpdateFailed', { why: String((e as Error)?.message ?? e) }), 'error'); throw e; }
}
