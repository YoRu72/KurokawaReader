// An add-on's, a subtitle source's or a repository's address answered with something else than what was asked of it: the
// error to give for it. Whether that is a check the user can pass (then `code` is 'check' and `site` the address to open
// once in the app's own window) is told by the one table of site checks, loaded only when an answer is not as it should be.
import type { HttpResult } from './http';
import { t } from './i18n';

export interface SiteFault extends Error { code?: string; site?: string }
type Said = Pick<HttpResult, 'status' | 'headers' | 'body'> & { url?: string };

/** The error for this answer; `other` is what is said of it when no check stands before the site. */
export async function siteFault(r: Said, url: string, other: string, asked: 'page' | 'data' | 'picture' = 'data'): Promise<SiteFault> {
  const { isCheck } = await import('./siteChecks'); if (!isCheck({ status: r.status, headers: r.headers, body: r.body, asked })) return new Error(other);
  const at = new URL(r.url || url); return Object.assign(new Error(t('mangaSiteEither', { site: `\u2068${at.hostname.replace(/^www\./, '')}\u2069` })), { code: 'check', site: at.origin });
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;
/** A module's own requests, looked at on their way: one that only says «no answer» or finds nothing, though a site showed
 *  its check, is then told right (`met`). What the module gets stays as it is. */
export function watched(fetch: Fetch): { fetch: Fetch; met: () => SiteFault | undefined } {
  let met: SiteFault | undefined;
  return {
    met: () => met,
    fetch: async (input, init) => {
      const r = await fetch(input, init); const data = /json/i.test(new Headers(init?.headers).get('accept') ?? '');
      if (!met && (r.status >= 400 || /html/i.test(r.headers.get('content-type') ?? ''))) {
        const headers: Record<string, string> = {}; r.headers.forEach((v, k) => { headers[k] = v; });
        const f = await siteFault({ status: r.status, headers, body: await r.clone().text() }, String(input), '', data ? 'data' : 'page').catch(() => undefined); if (f?.code) met = f;
      }
      return r;
    },
  };
}
