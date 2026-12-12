// Why a subtitle source did not answer, in plain words: what the add-on's module threw (its own short English, a
// refusal's code, the phone's network error) sorted into a few kinds the user can act on — a key to add, a site to
// open once for its browser check, too many requests, the site down, the network — each said with the source's name.
import { t } from '../i18n';

export type WhyKind = 'key' | 'check' | 'timeout' | 'busy' | 'down' | 'refused' | 'offline' | 'page' | 'other';
export type SourceError = Error & { code?: string; site?: string };

export function whyKind(e: SourceError): WhyKind {
  const m = String(e?.message ?? e);
  if (e?.code === 'key' || /api key|needs a key|key was refused/i.test(m)) return 'key';
  if (e?.code === 'check' || /browser check|just a moment|cloudflare/i.test(m)) return 'check';
  if (/timed out|timeout/i.test(m)) return 'timeout';
  if (/too many requests|HTTP 429/i.test(m)) return 'busy';
  if (/HTTP 5\d\d/.test(m)) return 'down';
  if (/HTTP 4\d\d/.test(m)) return 'refused';
  if (/failed to fetch|network|unable to resolve|unknownhost|no address|connect|unreachable|ECONN|ENOTFOUND|SSL|handshake|socket|cancel/i.test(m)) return 'offline';
  if (/a page, not data|not data|unexpected answer/i.test(m)) return 'page';
  return 'other';
}
/** «SubDL needs your free API key…», «Podnapisi is down right now (error 503)»… */
export function plainWhy(e: SourceError, name: string): string {
  const k = whyKind(e); const m = String(e?.message ?? e); const code = /HTTP (\d{3})/.exec(m)?.[1] ?? '';
  const why = m.replace(new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:\\s*`), '').split('\n')[0].slice(0, 120);
  switch (k) {
    case 'key': return t('subsWhyKey', { name });
    case 'check': return t('subsWhyCheck', { name });
    case 'timeout': return t('subsWhyTimeout', { name });
    case 'busy': return t('subsWhyBusy', { name });
    case 'down': return t('subsWhyDown', { name, code });
    case 'refused': return t('subsWhyRefused', { name, code });
    case 'offline': return t('subsWhyOffline', { name });
    case 'page': return t('subsWhyPage', { name });
    default: return t('subsWhyOther', { name, why });
  }
}
/** What a source that failed asks of the user, as an action: its key added (the add-on's settings, the search run
 *  again after), or its site opened once for the browser check. */
export function fixFor(e: SourceError, a: import('../addons').AddonEntry, again: () => void): { label: string; run: () => void } | undefined {
  const k = whyKind(e);
  if (k === 'key' && !a.id.startsWith('manifest:')) return { label: t('subsAddKey'), run: () => void Promise.all([import('../views/settings'), import('../i18n'), import('../addons')]).then(([m, I, A]) => A.loadIndex().then((ix) => { const full = ix.addons.find((x) => x.id === a.id) ?? a; m.addonSettingsSheet([full], I.getLang(), { note: (() => { const p = document.createElement('p'); p.className = 'hint'; p.textContent = t('subsKeyHint', { name: a.name }) + (e.site ? ` ${e.site.replace(/^https?:\/\//, '')}` : ''); return p; })(), done: again }); })) };
  if (k === 'check' && e.site) return { label: t('subsOpenSite'), run: () => void import('./common').then((m) => m.siteCheck(e.site!, a.name)).then(again) };
  return undefined;
}
/** A result that could not be loaded, said in plain words (with «Open the site» for a browser check). */
export function loadFailed(e: SourceError, site: string): void {
  const msg = t('subsLoadFailed', { why: plainWhy(e, site) });
  void import('../ui/dom').then(({ toast }) => {
    if (whyKind(e) === 'check' && e.site) toast(msg, 'error', 9000, { label: t('subsOpenSite'), run: () => void import('./common').then((m) => m.siteCheck(e.site!, site)) });
    else toast(msg, 'error', 7000);
  });
}
