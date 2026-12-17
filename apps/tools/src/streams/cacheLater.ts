// «Cache on …» (Harbor's play picker onCache, MIT): a torrent no service holds handed to the first service with a key
// that fetches for later (TorBox), without waiting for it; once fetched it shows as cached and plays from there. The
// service's own list (Cloud) shows its progress. A failure is said in the service's words.
import { debridMessage, debridServices, magnetFromHash, type Debrid } from '../debrid';
import { toast } from '../ui/dom';
import { t } from '../i18n';

/** The service a torrent would be cached on: the first with a key that can fetch for later, or null. */
export const cacheService = async (services?: Debrid[]): Promise<Debrid | null> => (services ?? (await debridServices().catch(() => [] as Debrid[]))).find((d) => !!d.queueCache) ?? null;

/** The torrent handed to the service; true when it took it. */
export async function cacheLater(s: { infoHash?: string }, d: Debrid, signal: AbortSignal = new AbortController().signal): Promise<boolean> {
  if (!s.infoHash || !d.queueCache) return false;
  const r = await d.queueCache(magnetFromHash(s.infoHash), signal).catch(() => ({ ok: false as const, code: 'network', status: 0 }));
  if (!r.ok) { if (r.code !== 'aborted') toast(debridMessage(d.name, r), 'error', 5000); return false; }
  toast(t('streamCacheQueued', { service: d.name }), 'info', 5000);
  return true;
}
