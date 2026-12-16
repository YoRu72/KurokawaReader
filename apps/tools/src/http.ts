// Requests for the add-ons' sources, past the page's CORS: the phone's plugin (with the WebView's identity and
// cookies), the desktop's main process, or — on the web — the browser's fetch, which only the sites that allow
// it will answer.
import { ktPlugin } from './native';

export interface HttpResult { status: number; url: string; headers: Record<string, string>; body: string; /** The body was cut at `maxBytes` (the rest never read). */ truncated?: boolean }
export interface HttpInit { method?: string; headers?: Record<string, string>; body?: string; bodyBase64?: boolean; binary?: boolean; /** Given up after this long (the shells stop the request too; the page stops waiting either way). */ timeoutMs?: number;
  /** A redirect handed back as it is (3xx with its Location) instead of followed — the caller checks each hop. Where a
   *  layer cannot read a redirect (the web's fetch), the request fails rather than follow it unchecked. */ noRedirect?: boolean;
  /** The body read only this far (bytes); the rest is never downloaded and `truncated` is set. */ maxBytes?: number;
  /** Third-party code's request: no cookie of the app's sent with it, none it sets kept. */ isolated?: boolean }
/** A redirect the layer could not hand back readable (the web's fetch hides it): never followed. */
export const REDIRECT_HIDDEN = 'redirect not readable here';

/** A header of an answer by its name, whatever case the layer gave it in (the web's fetch lowercases names; the
 *  phone's and the desktop's layers may keep the server's own case). */
export function header(r: { headers?: Record<string, string> | null }, name: string): string | undefined {
  const hs = r.headers; if (!hs) return undefined; const want = name.toLowerCase();
  if (want in hs) return hs[want];
  for (const k of Object.keys(hs)) if (k.toLowerCase() === want) return hs[k];
  return undefined;
}

export async function request(url: string, init: HttpInit = {}): Promise<HttpResult> {
  if (!init.timeoutMs) return requestNow(url, init);
  // (A budget: the page stops waiting at once, and the shell — told the same budget — lets go of the connection.)
  const ms = init.timeoutMs; let tm = 0;
  return Promise.race([requestNow(url, init), new Promise<never>((_, rej) => { tm = window.setTimeout(() => rej(new Error('timeout')), ms); })]).finally(() => clearTimeout(tm));
}
async function requestNow(url: string, init: HttpInit): Promise<HttpResult> {
  const d = window.kurokawaTools as (typeof window.kurokawaTools & { http?(o: HttpInit & { url: string }): Promise<HttpResult> }) | undefined;
  if (d?.http) return d.http({ url, ...init });
  const p = ktPlugin() as (ReturnType<typeof ktPlugin> & { httpRequest?(o: HttpInit & { url: string }): Promise<HttpResult> }) | null;
  if (p?.httpRequest) {
    // (A site whose TLS the phone's own client cannot get through — some networks refuse its hello, as AniList's
    // «SSL handshake failure» — is asked through the web view's fetch instead, Chromium's own network stack;
    // that works for the sites that allow it (AniList, the catalogue…), and the route is kept a day.)
    const host = hostOf(url);
    if (viaWeb(host)) { try { return await webFetch(url, init); } catch { forgetWeb(host); } }
    try { return await p.httpRequest({ url, ...init }); }
    catch (e) {
      const m = String((e as Error)?.message ?? e);
      if (!TLS_FAIL.test(m)) throw e;
      try { const r = await webFetch(url, init); rememberWeb(host); return r; } catch { throw e; }
    }
  }
  return webFetch(url, init);
}
const TLS_FAIL = /SSL|TLS|handshake|certificate|CertPath|Trust anchor|ECONNRESET|Connection reset|unexpected end of stream|EOF/i;
const WEB_KEY = 'kt.http.web';
const hostOf = (u: string): string => { try { return new URL(u).host.toLowerCase(); } catch { return ''; } };
const webHosts = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem(WEB_KEY) ?? '{}') as Record<string, number>; } catch { return {}; } };
const viaWeb = (host: string): boolean => { const at = webHosts()[host]; return !!at && Date.now() - at < 86400e3; };
const rememberWeb = (host: string): void => { const w = webHosts(); w[host] = Date.now(); try { localStorage.setItem(WEB_KEY, JSON.stringify(w)); } catch { /* full */ } };
const forgetWeb = (host: string): void => { const w = webHosts(); delete w[host]; try { localStorage.setItem(WEB_KEY, JSON.stringify(w)); } catch { /* full */ } };
async function webFetch(url: string, init: HttpInit): Promise<HttpResult> {
  const r = await fetch(url, { method: init.method ?? 'GET', headers: init.headers, redirect: init.noRedirect ? 'manual' : 'follow', ...(init.isolated ? { credentials: 'omit' as const } : {}), signal: init.timeoutMs && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(init.timeoutMs) : undefined, body: init.body ? (init.bodyBase64 ? Uint8Array.from(atob(init.body), (c) => c.charCodeAt(0)) : init.body) : undefined });
  // (The browser hides a redirect's address from the page: it is refused, never followed blind.)
  if (init.noRedirect && (r.type === 'opaqueredirect' || (r.redirected && r.url !== url))) throw new Error(REDIRECT_HIDDEN);
  const headers: Record<string, string> = {}; r.headers.forEach((v, k) => { headers[k.toLowerCase()] = v; });
  let truncated = false; let buf: Uint8Array;
  if (init.maxBytes && init.maxBytes > 0 && r.body) {
    // (Read only up to the cap; the rest of the answer is let go unread.)
    const rd = r.body.getReader(); const parts: Uint8Array[] = []; let n = 0;
    for (;;) { const { done, value } = await rd.read(); if (done || !value) break; const room = init.maxBytes - n; if (value.length > room) { parts.push(value.subarray(0, room)); n += room; truncated = true; void rd.cancel().catch(() => undefined); break; } parts.push(value); n += value.length; }
    buf = new Uint8Array(n); let at = 0; for (const p of parts) { buf.set(p, at); at += p.length; }
  } else buf = new Uint8Array(await r.arrayBuffer());
  let body: string; if (init.binary) { let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000)); body = btoa(s); } else body = new TextDecoder().decode(buf);
  return { status: r.status, url: r.url || url, headers, body, ...(truncated ? { truncated } : {}) };
}
/** A fetch-like function handed to add-ons: the app's request layer behind the Response they expect. */
export function addonFetch(): (input: string, init?: RequestInit) => Promise<Response> {
  return async (input, init) => {
    const headers: Record<string, string> = {};
    if (init?.headers) { if (init.headers instanceof Headers) init.headers.forEach((v, k) => { headers[k] = v; }); else if (Array.isArray(init.headers)) for (const [k, v] of init.headers) headers[k] = v; else Object.assign(headers, init.headers as Record<string, string>); }
    // (Any other body — form fields, FormData, bytes, a Blob — is turned into its bytes and type the way fetch would.)
    let body: string | undefined; let bodyBase64 = false; const b = init?.body;
    if (typeof b === 'string') body = b;
    else if (b != null) {
      const asked = new Response(b); const ct = asked.headers.get('content-type');
      if (ct && !Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) headers['Content-Type'] = ct;
      const u8 = new Uint8Array(await asked.arrayBuffer()); let bin = ''; for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode(...u8.subarray(i, i + 0x8000));
      body = btoa(bin); bodyBase64 = true;
    }
    const sig = init?.signal; const abort = () => new DOMException('The operation was aborted.', 'AbortError');
    if (sig?.aborted) throw abort();
    const asking = request(String(input), { method: init?.method, headers, body, bodyBase64, binary: false }); let off = (): void => undefined;
    const r = await (sig ? Promise.race([asking, new Promise<never>((_, rej) => { const f = () => rej(abort()); sig.addEventListener('abort', f); off = () => sig.removeEventListener('abort', f); })]).finally(() => off()) : asking);
    // (A Response cannot carry a body with 204/205/304, nor a status outside 200-599.)
    const status = r.status >= 200 && r.status <= 599 ? r.status : r.status ? 502 : 200;
    return new Response(status === 204 || status === 205 || status === 304 ? null : r.body, { status, headers: r.headers });
  };
}
