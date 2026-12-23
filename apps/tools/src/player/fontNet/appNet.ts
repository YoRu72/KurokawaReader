// The app's own network for the font fetch (the phone's and the computer's clients: no page CORS). Redirects are
// handed back unfollowed (the fetcher checks each hop's host); bodies are read only up to their cap.
// And the app's own page view for a source's check page: the sign-in window both platforms already have (captureUrl —
// the computer's window of its own, the phone's web view of its own), asked only to show an address and to say when
// the user has closed it. Its marker never matches, so only the user closes it. Nothing is evaluated in the page,
// no header or identity is changed; the page is the site's own and the user passes it himself.
import type { Net } from '../../../../../shared/font-ts/fetcher';

export async function appNet(): Promise<Net> {
  const { request, header } = await import('../../http');
  return {
    text: async (url) => { const x = await request(url, { timeoutMs: 20000, maxBytes: 1 << 20, noRedirect: true }); return { status: x.status, body: x.body, url: x.url, location: header(x, 'location'), headers: x.headers }; },
    bytes: async (url, max, part) => {
      const x = await request(url, { binary: true, timeoutMs: 60000, maxBytes: max ?? (40 << 20) + 1, noRedirect: true, ...(part ? { headers: { Range: `bytes=${part.from}-${part.to}` } } : {}) });
      const bytes = Uint8Array.from(atob(x.body), (c) => c.charCodeAt(0));
      // (An answer shorter than it says it is: broken off, never taken for the file.)
      const said = Number(header(x, 'content-length') ?? 0); if (said > bytes.length && !x.truncated && !header(x, 'content-encoding') && (x.status === 200 || x.status === 206) && bytes.length < (max ?? Infinity)) throw new Error('broken off');
      const total = Number(/\/(\d+)\s*$/.exec(header(x, 'content-range') ?? '')?.[1] ?? 0);
      return { status: x.status, bytes, url: x.url, location: header(x, 'location'), headers: x.headers, ...(total ? { total } : {}) };
    },
  };
}

/** A file the computer's check window downloaded and kept in the app's own folder. */
export interface CaughtFile { path: string; name: string; bytes: number }
/** The computer's check window (the shell's fontWindow): the window carries on as a browser does — a download it
 *  starts is kept in the app's own folder; `go` sends it, as a plain navigation, only to a host on its list (the shell
 *  checks too); `done` resolves once the user has closed it. Nothing is ever evaluated in it. */
export interface CheckWindow {
  files(): Promise<{ open: boolean; files: CaughtFile[] }>;
  go(url: string): Promise<boolean>;
  done: Promise<CaughtFile[]>;
  read(path: string): Promise<Uint8Array>;
  clear(): Promise<void>;
}
/** A page shown to the user: resolves once he has closed it — true; false where the app has no page view (the web).
 *  `checkWindow`: the computer's own check window, where the shell has one (null elsewhere). */
export interface PageView { open(url: string, title: string): Promise<boolean>; checkWindow?(o: { url: string; title: string; hosts: string[] }): CheckWindow | null }
/** (A marker no address carries: the page ends only when the user closes it.) */
export const NEVER = '\u0000never';
type Capture = (o: { url: string; marker: string; title: string }) => Promise<unknown>;
type Desk = {
  captureUrl?: Capture;
  fontWindow?(o: { id: string; url: string; title: string; hosts: string[] }): Promise<{ files?: CaughtFile[] }>;
  fontWindowFiles?(o: { id: string }): Promise<{ open: boolean; files: CaughtFile[] }>;
  fontWindowGo?(o: { id: string; url: string }): Promise<boolean>;
  fontWindowClear?(o: { id: string }): Promise<boolean>;
  readFile?(p: string): Promise<ArrayBuffer>;
};
let seq = 0;
/** The computer's check window through the shell (fontwindow.rs), or null where the shell has none. */
function deskWindow(d: Desk | undefined, o: { url: string; title: string; hosts: string[] }): CheckWindow | null {
  if (!d?.fontWindow || !d.fontWindowFiles || !d.fontWindowGo || !d.fontWindowClear || !d.readFile) return null;
  const id = `fw-${Date.now().toString(36)}-${(++seq).toString(36)}`;
  const done = d.fontWindow({ id, url: o.url, title: o.title, hosts: o.hosts }).then((r) => r?.files ?? [], () => []);
  return {
    done,
    files: () => d.fontWindowFiles!({ id }).catch(() => ({ open: false, files: [] })),
    go: (url) => d.fontWindowGo!({ id, url }).catch(() => false),
    read: async (p) => new Uint8Array(await d.readFile!(p)),
    clear: async () => { await d.fontWindowClear!({ id }).catch(() => false); },
  };
}

export async function appPageView(): Promise<PageView> {
  return {
    checkWindow: (o) => deskWindow(window.kurokawaTools as unknown as Desk | undefined, o),
    open: async (url, title) => {
      const d = window.kurokawaTools as unknown as Desk | undefined;
      if (d?.captureUrl) { await d.captureUrl({ url, marker: NEVER, title }); return true; }
      const { ktPlugin } = await import('../../native');
      const p = ktPlugin() as unknown as { captureUrl?: Capture } | null;
      if (p?.captureUrl) { await p.captureUrl({ url, marker: NEVER, title }); return true; }
      return false;
    },
  };
}
