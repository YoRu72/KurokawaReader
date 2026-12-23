// Why a catalogue request failed, in the reader's language (the Anime screens' words): a browser's or shell's own
// transport error («Failed to fetch», «NetworkError…») is English whatever the interface is.
import { t } from '../i18n';

export function netReason(e: unknown): string {
  const m = String((e as Error)?.message ?? e ?? '').trim();
  if ((e as { kind?: string })?.kind === 'offline' || navigator.onLine === false) return t('animeNetOffline');
  if (/time(d)?[\s_-]?out|abort/i.test(`${(e as Error)?.name ?? ''} ${m}`)) return t('animeNetTimeout');
  if (/^HTTP 429\b|too many requests/i.test(m)) return t('animeNetBusy');
  if (/^HTTP 5\d\d\b|nothing came back$/.test(m)) return t('animeNetServer');
  if (/^(HTTP 404|not found)$/i.test(m)) return t('animeNetGone');
  if (/^HTTP 4\d\d\b/.test(m)) return t('animeNetRefused');
  if (e instanceof SyntaxError) return t('animeNetBad');
  if (/failed to fetch|networkerror|load failed|network|connection|resolve host|ENOTFOUND|ECONN/i.test(m)) return t('animeNetCut');
  return m || t('animeNetBad');
}
