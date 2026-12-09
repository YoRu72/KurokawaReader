// The app's own network for the font fetch (the phone's and the computer's clients: no page CORS). Redirects are
// handed back unfollowed (the fetcher checks each hop's host); bodies are read only up to their cap.
// And the app's own page view for a source's check page: the sign-in window both platforms already have (captureUrl —
// the computer's window of its own, the phone's web view of its own), asked only to show an address and to say when
// the user has closed it. Its marker never matches, so only the user closes it. Nothing is evaluated in the page,
// no header or identity is changed; the page is the site's own and the user passes it himself.
import type { Net } from './fetcher';

export async function appNet(): Promise<Net> {
  const { request, header } = await import('../../http');
  return {
    text: async (url) => { const x = await request(url, { timeoutMs: 20000, maxBytes: 1 << 20, noRedirect: true }); return { status: x.status, body: x.body, url: x.url, location: header(x, 'location') }; },
    bytes: async (url, max) => { const x = await request(url, { binary: true, timeoutMs: 60000, maxBytes: max ?? (40 << 20) + 1, noRedirect: true }); return { status: x.status, bytes: Uint8Array.from(atob(x.body), (c) => c.charCodeAt(0)), url: x.url, location: header(x, 'location') }; },
  };
}

/** A page shown to the user: resolves once he has closed it — true; false where the app has no page view (the web). */
export interface PageView { open(url: string, title: string): Promise<boolean> }
/** (A marker no address carries: the page ends only when the user closes it.) */
export const NEVER = '\u0000never';
type Capture = (o: { url: string; marker: string; title: string }) => Promise<unknown>;

export async function appPageView(): Promise<PageView> {
  return {
    open: async (url, title) => {
      const d = window.kurokawaTools as unknown as { captureUrl?: Capture } | undefined;
      if (d?.captureUrl) { await d.captureUrl({ url, marker: NEVER, title }); return true; }
      const { ktPlugin } = await import('../../native');
      const p = ktPlugin() as unknown as { captureUrl?: Capture } | null;
      if (p?.captureUrl) { await p.captureUrl({ url, marker: NEVER, title }); return true; }
      return false;
    },
  };
}
