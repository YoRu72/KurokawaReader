// The page's side of a plugin call: a fresh worker for each call (pluginRuntime.ts), at most ten at once, ended
// when the call answers, fails or runs out of time — the script is never trusted to stop. The worker's requests
// come here and go out through the app's request layer under fixed rules (http/https only, no local or private
// address, nothing of the app's added, a size cap and a time limit); the worker never holds a network object.
import { request, type HttpResult } from '../http';
import { runtimeSource } from './pluginRuntime';
import { forbiddenUrl, PLUGIN_BODY_CAP, PLUGIN_CALL_MS, PLUGIN_FETCH_MS, PLUGIN_MAX_CALLS } from './plugins';

export type PluginCall = { scraperId: string; code: string; fn: 'getStreams' | 'onSettings'; args?: unknown[]; settings?: Record<string, unknown>; tmdbKey?: string };
export type PluginAnswer = { ok: true; json: string; logs: string[] } | { ok: false; reason: string; logs: string[] };
type FetchReq = { url: string; method: string; headers: Record<string, string>; body?: string; bodyB64?: boolean; redirect?: string };
type FetchRes = { status: number; statusText: string; url: string; headers: Record<string, string>; body: string; truncated?: boolean };

let blobUrl: string | null = null;
const workerUrl = (): string => (blobUrl ??= URL.createObjectURL(new Blob([runtimeSource()], { type: 'text/javascript' })));
// (A test can shorten the time limit; nothing in the app sets it.)
const limitMs = (): number => { const v = (globalThis as { __ktPluginLimitMs?: number }).__ktPluginLimitMs; return typeof v === 'number' && v > 0 ? v : PLUGIN_CALL_MS; };

let active = 0; const queue: (() => void)[] = [];
const slot = async (): Promise<() => void> => {
  if (active >= PLUGIN_MAX_CALLS) await new Promise<void>((r) => queue.push(r));
  active++; let freed = false;
  return () => { if (freed) return; freed = true; active--; queue.shift()?.(); };
};

/** One call of a plugin's function, in its own worker. */
export async function callPlugin(c: PluginCall): Promise<PluginAnswer> {
  // (Nothing may be compiled from text inside the worker, and a script that names import() could still load
  // code by itself: such a script is not run.)
  if (/\bimport(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*\n)*\(/.test(c.code)) return { ok: false, reason: 'uses import()', logs: [] };
  const free = await slot(); const logs: string[] = [];
  let w: Worker;
  try { w = new Worker(workerUrl()); } catch (e) { free(); return { ok: false, reason: `no worker: ${String((e as Error)?.message ?? e)}`, logs }; }
  return new Promise<PluginAnswer>((resolve) => {
    let over = false;
    const end = (a: PluginAnswer) => { if (over) return; over = true; clearTimeout(timer); w.terminate(); free(); resolve(a); };
    const timer = setTimeout(() => end({ ok: false, reason: 'timed out', logs }), limitMs());
    w.onerror = (e) => { e.preventDefault(); end({ ok: false, reason: `crashed: ${String(e.message ?? '').slice(0, 120)}`, logs }); };
    w.onmessageerror = () => end({ ok: false, reason: 'bad message', logs });
    w.onmessage = (ev: MessageEvent) => {
      const m = ev.data as { t?: string; id?: number; req?: FetchReq; json?: unknown; message?: unknown; level?: unknown; text?: unknown } | null;
      if (!m || typeof m !== 'object' || over) return;
      if (m.t === 'done') end(typeof m.json === 'string' ? { ok: true, json: m.json, logs } : { ok: false, reason: 'malformed output', logs });
      else if (m.t === 'error') end({ ok: false, reason: `error: ${String(m.message ?? '').slice(0, 160)}`, logs });
      else if (m.t === 'log') { if (logs.length < 200) logs.push(`${String(m.level)}: ${String(m.text).slice(0, 500)}`); }
      else if (m.t === 'fetch' && typeof m.id === 'number' && m.req && typeof m.req === 'object') {
        const id = m.id; void pluginFetch(m.req).then((res) => { if (!over) w.postMessage({ t: 'fetchRes', id, res }); });
      }
    };
    w.postMessage({ t: 'run', code: c.code, fn: c.fn, args: c.args ?? [], scraperId: c.scraperId, settings: c.settings ?? {}, tmdbKey: c.tmdbKey ?? '' });
  });
}

const failed = (why: string): FetchRes => ({ status: 0, statusText: why, url: '', headers: {}, body: '' });
const METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);
/** At most this many redirects followed for a plugin, each hop's host checked again. */
export const PLUGIN_MAX_HOPS = 5;
/** A plugin's request, performed for it: refused (as a failed answer, the way the format reports transport errors)
 *  unless it is http(s) to a public host; its own headers only; the time limited. Redirects are never followed by
 *  the layers below: each hop is asked here, one at a time (at most five), and its address checked like the first —
 *  or, when the plugin asked for `redirect: 'manual'`, the 3xx handed back to it. The body is read only up to the
 *  cap (every layer — the desktop shell, the phone's plugin, the web's fetch — stops reading there and says so); one
 *  that still came longer (an older shell) is cut. */
export async function pluginFetch(q: FetchReq): Promise<FetchRes> {
  const own = typeof location !== 'undefined' ? location.hostname : '';
  let url = String(q.url ?? ''); let method = String(q.method ?? 'GET').toUpperCase(); if (!METHODS.has(method)) return failed('blocked: method');
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(q.headers ?? {})) { if (typeof k === 'string' && /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(k) && k.toLowerCase() !== 'accept-encoding') headers[k] = String(v).replace(/[\r\n]+/g, ' '); }
  let body = typeof q.body === 'string' ? q.body : undefined; let b64 = !!q.bodyB64;
  const manual = q.redirect === 'manual';
  try {
    for (let hop = 0; ; hop++) {
      const why = forbiddenUrl(url, own); if (why) return failed(`blocked: ${why}`);
      const r = await request(url, { method, headers: { ...headers }, body, bodyBase64: b64, binary: true, timeoutMs: PLUGIN_FETCH_MS, noRedirect: true, maxBytes: PLUGIN_BODY_CAP, isolated: true });
      // (A layer that followed anyway — an older shell —: where it ended is checked as the last line.)
      const end = r.url || url; const whyEnd = forbiddenUrl(end, own); if (whyEnd) return failed(`blocked: ${whyEnd}`);
      const loc = r.status >= 300 && r.status < 400 ? (r.headers?.location ?? r.headers?.Location) : undefined;
      if (loc && !manual) {
        if (hop >= PLUGIN_MAX_HOPS) return failed('blocked: too many redirects');
        let next: string; try { next = new URL(loc, end).href; } catch { return failed('blocked: bad redirect'); }
        // (303, and 301/302 after a POST, go on as GET without the body, as browsers do.)
        if (r.status === 303 || ((r.status === 301 || r.status === 302) && method === 'POST')) { method = 'GET'; body = undefined; b64 = false; delete headers['Content-Type']; delete headers['content-type']; }
        // (Credentials are not carried to another host.)
        if (new URL(next).host !== new URL(end).host) for (const k of Object.keys(headers)) if (/^(authorization|cookie)$/i.test(k)) delete headers[k];
        url = next; continue;
      }
      return answer(r, end);
    }
  } catch (e) { const m = String((e as Error)?.message ?? e); return failed(/redirect not readable/.test(m) ? 'blocked: redirects cannot be checked on this platform' : m.slice(0, 200)); }
}
function answer(r: HttpResult, end: string): FetchRes {
  const hs: Record<string, string> = {}; for (const [k, v] of Object.entries(r.headers ?? {})) { const s = String(v); hs[k.toLowerCase()] = s.length > 8192 ? `${s.slice(0, 8192)}...[truncated]` : s; }
  const cap = Math.ceil(PLUGIN_BODY_CAP / 3) * 4; let body = r.body ?? ''; let truncated = !!r.truncated;
  if (body.length > cap) { body = body.slice(0, cap); truncated = true; }
  return { status: r.status, statusText: '', url: end, headers: hs, body, truncated };
}
