// The page's side of a plugin call: a fresh worker for each call (pluginRuntime.ts), at most ten at once, ended
// when the call answers, fails or runs out of time — the script is never trusted to stop. The worker's requests
// come here and go out through the app's request layer under fixed rules (http/https only, no local or private
// address, nothing of the app's added, a size cap and a time limit); the worker never holds a network object.
import { request } from '../http';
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
/** A plugin's request, performed for it: refused (as a failed answer, the way the format reports transport errors)
 *  unless it is http(s) to a public host; its own headers only; a body over the cap cut; the time limited. */
export async function pluginFetch(q: FetchReq): Promise<FetchRes> {
  const own = typeof location !== 'undefined' ? location.hostname : '';
  const why = forbiddenUrl(String(q.url ?? ''), own); if (why) return failed(`blocked: ${why}`);
  const method = String(q.method ?? 'GET').toUpperCase(); if (!METHODS.has(method)) return failed('blocked: method');
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(q.headers ?? {})) { if (typeof k === 'string' && /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(k) && k.toLowerCase() !== 'accept-encoding') headers[k] = String(v).replace(/[\r\n]+/g, ' '); }
  try {
    const r = await request(q.url, { method, headers, body: typeof q.body === 'string' ? q.body : undefined, bodyBase64: !!q.bodyB64, binary: true, timeoutMs: PLUGIN_FETCH_MS });
    // (Redirects are followed by the request layer; where they ended is checked again.)
    const end = r.url || q.url; const whyEnd = forbiddenUrl(end, own); if (whyEnd) return failed(`blocked: ${whyEnd}`);
    let body = r.body ?? ''; let truncated = false;
    const cap = Math.ceil(PLUGIN_BODY_CAP / 3) * 4; if (body.length > cap) { body = body.slice(0, cap); truncated = true; }
    const hs: Record<string, string> = {}; for (const [k, v] of Object.entries(r.headers ?? {})) { const s = String(v); hs[k.toLowerCase()] = s.length > 8192 ? `${s.slice(0, 8192)}...[truncated]` : s; }
    return { status: r.status, statusText: '', url: end, headers: hs, body, truncated };
  } catch (e) { return failed(String((e as Error)?.message ?? e).slice(0, 200)); }
}
