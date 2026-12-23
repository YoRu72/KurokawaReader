// An error said in passing: an add-on that could not be added, a list that did not come. When a check stands before its
// site (siteFault.ts), with the way to that site's page in the app's own window; afterwards the user tries again.
import { toast } from '../ui/dom';
import { t } from '../i18n';
import type { SiteFault } from '../siteFault';

/** `lead`: whose error it is. */
export function toastFault(e: unknown, lead = ''): void {
  const f = e as SiteFault, site = f?.code === 'check' ? f.site : undefined;
  if (site) toast(t('subsWhyCheck', { name: lead || `\u2068${new URL(site).hostname.replace(/^www\./, '')}\u2069` }), 'error', 9000, { label: t('subsOpenSite'), run: () => void import('../subs/common').then((m) => m.siteCheck(site, lead || new URL(site).hostname)) });
  else toast((lead ? `${lead}: ` : '') + String(f?.message ?? e), 'error', 6000);
}
