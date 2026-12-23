// Why a source or a streaming extension gave nothing, in the user's language: their own messages are English and meant
// for programmers («X: timed out», «not JSON», a script's stack).
import { t } from '../i18n';
import { netReason } from '../ui/netReason';

export function sourceReason(e: unknown, name: string): string {
  const m = String((e as Error)?.message ?? e ?? '').replace(/^Error:\s*/, '').trim(); if (m === t('cancelled')) return m;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return t('animeNetOffline');
  if (/no (video|episodes|servers)\b/i.test(m)) return t('srcNoVideo', { name });
  if (/time(d)?[\s_-]?out|abort/i.test(m)) return t('srcSlow', { name });
  // (Already in the user's words: a message with letters no programmer's English has.)
  if (/[^\x00-\u024f\u2010-\u203a]/.test(m)) return m;
  if (/^HTTP (404|4\d\d|5\d\d)\b|too many requests/i.test(m)) { const w = netReason(e instanceof Error ? e : new Error(m)); return w === m ? t('srcBroken', { name }) : w; }
  return t('srcBroken', { name });
}
