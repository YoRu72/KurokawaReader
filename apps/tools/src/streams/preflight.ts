// A direct link looked at before it is played by itself: two bytes asked for (Range 0-1, 1.2 s at most); an answer
// under 5 MiB, or 404/410, is a stub — an add-on's «not available» clip, a dead link — and is passed over. HLS and
// DASH manifests are not looked at. Answers kept per address (a stub or a good link; an unreachable one is asked
// again). Ported from Harbor's src/lib/streams/preflight.ts (MIT), on our own request().
import { request, header } from '../http';

export const MIN_REAL_SIZE_BYTES = 5 * 1024 * 1024;
const PREFLIGHT_TIMEOUT_MS = 1200;
const MANIFEST_URL_RX = /\.(m3u8|mpd)(\?|#|$)/i;
const MANIFEST_TYPE_RX = /mpegurl|dash\+xml|application\/xml|text\//i;

export type PreflightResult = { ok: true; sizeBytes: number | null } | { ok: false; reason: 'stub' | 'unreachable' | 'http-error'; sizeBytes: number | null; status?: number };

const memo = new Map<string, PreflightResult>();
const inflight = new Map<string, Promise<PreflightResult>>();

export const readPreflightMemo = (url: string): PreflightResult | null => memo.get(url) ?? null;
/** Whether the link is a stub (kept answers only, nothing asked). */
export const knownStub = (url: string): boolean => { const r = memo.get(url); return !!r && !r.ok && r.reason === 'stub'; };

export function preflightCheck(url: string, headers?: Record<string, string>): Promise<PreflightResult> {
  const kept = memo.get(url); if (kept) return Promise.resolve(kept);
  const pending = inflight.get(url); if (pending) return pending;
  const p = probe(url, headers).then((r) => { inflight.delete(url); if (r.ok || r.reason === 'stub') memo.set(url, r); return r; });
  inflight.set(url, p); return p;
}

const num = (v: string | undefined): number | null => { if (!v) return null; const n = parseInt(v, 10); return Number.isFinite(n) ? n : null; };
const rangeTotal = (v: string | undefined): number | null => num(/\/(\d+)\s*$/.exec(v ?? '')?.[1]);

async function probe(url: string, headers?: Record<string, string>): Promise<PreflightResult> {
  if (MANIFEST_URL_RX.test(url) || !/^https?:/i.test(url)) return { ok: true, sizeBytes: null };
  const r = await request(url, { headers: { ...(headers ?? {}), Range: 'bytes=0-1' }, timeoutMs: PREFLIGHT_TIMEOUT_MS, maxBytes: 2 }).catch(() => null);
  if (!r || !r.status) return { ok: false, reason: 'unreachable', sizeBytes: null };
  if (r.status === 404 || r.status === 410) return { ok: false, reason: 'stub', sizeBytes: 0, status: r.status };
  if (r.status !== 200 && r.status !== 206) return { ok: false, reason: 'http-error', sizeBytes: null, status: r.status };
  if (MANIFEST_TYPE_RX.test(header(r, 'content-type') ?? '')) return { ok: true, sizeBytes: null };
  const total = rangeTotal(header(r, 'content-range'));
  if (total != null && total > 0) return total < MIN_REAL_SIZE_BYTES ? { ok: false, reason: 'stub', sizeBytes: total } : { ok: true, sizeBytes: total };
  const full = num(header(r, 'content-length'));
  if (r.status === 200 && full != null && full < MIN_REAL_SIZE_BYTES) return { ok: false, reason: 'stub', sizeBytes: full };
  return { ok: true, sizeBytes: full != null && full >= MIN_REAL_SIZE_BYTES ? full : null };
}
