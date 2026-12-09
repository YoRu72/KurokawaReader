// The app's own network for the font fetch (the phone's and the computer's clients: no page CORS). Redirects are
// handed back unfollowed (the fetcher checks each hop's host); bodies are read only up to their cap.
import type { Net } from './fetcher';

export async function appNet(): Promise<Net> {
  const { request, header } = await import('../../http');
  return {
    text: async (url) => { const x = await request(url, { timeoutMs: 20000, maxBytes: 1 << 20, noRedirect: true }); return { status: x.status, body: x.body, url: x.url, location: header(x, 'location') }; },
    bytes: async (url, max) => { const x = await request(url, { binary: true, timeoutMs: 60000, maxBytes: max ?? (40 << 20) + 1, noRedirect: true }); return { status: x.status, bytes: Uint8Array.from(atob(x.body), (c) => c.charCodeAt(0)), url: x.url, location: header(x, 'location') }; },
  };
}
