// The app on other devices of this network: found (the computer's remote.rs and the phone's KtPlugin lanFind send the
// probe; a computer with its phone remote on answers), paired once with the 6-digit code it shows, then sent what
// plays here («Play on another device»). A pairing keeps that device's remote key on this one (kt.lanPeers); «New code»
// on that device ends it, and the next send asks to pair again.
import { ktPlugin, nativePlatform } from '../native';
import { request } from '../http';
import { hostOk } from './commands';

export interface Peer { id: string; name: string; plat: string; ver: string; host: string; port: number }
export interface Paired { id: string; name: string; plat: string; key: string; host: string; port: number; at: number }
export interface RemoteStatus { on: boolean; port?: number; url: string | null; phone?: boolean; pairing?: boolean; error?: string }
export interface Ident { id: string; name: string; plat: string; ver: string }
type Off = () => void;
export interface LanBridge {
  remote?(o: { on?: boolean; page?: string; rekey?: boolean }): Promise<RemoteStatus>;
  remotePush?(o: { state: string }): Promise<void>;
  onRemote?(cb: (c: Record<string, unknown>) => void): Off;
  onRemotePair?(cb: (e: { code?: string; peer?: string; secs?: number; done?: boolean; ok?: boolean }) => void): Off;
  lanIdentity?(): Promise<Ident>;
  lanFind?(o: { ms: number }): Promise<Peer[] | { peers: Peer[] }>;
}

// (A computer's shell has these on window.kurokawaTools; an Android phone's plugin has lanFind and lanIdentity only — a
// plugin answers any name with a function, so the platform says which it is, not the name.)
export function lanBridge(): LanBridge {
  const plat = nativePlatform();
  if (plat === 'desktop') return (window.kurokawaTools as unknown as LanBridge | undefined) ?? {};
  if (plat === 'android') { const p = ktPlugin() as unknown as LanBridge | null; return p ? { lanFind: p.lanFind?.bind(p), lanIdentity: p.lanIdentity?.bind(p) } : {}; }
  return {};
}
/** This device can serve the phone remote (a computer). */
export const canRemote = (): boolean => typeof lanBridge().remote === 'function';
/** This device can look for others (a computer, an Android phone). */
export const canFind = (): boolean => typeof lanBridge().lanFind === 'function';

const KEY = 'kt.lanPeers';
export function paired(): Paired[] {
  try { const v = JSON.parse(localStorage.getItem(KEY) || '[]') as Paired[]; return Array.isArray(v) ? v.filter((p) => p && typeof p.id === 'string' && typeof p.key === 'string') : []; } catch { return []; }
}
function keep(list: Paired[]): void { try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, 32))); } catch { /* full: the pairing lasts this run */ } }
export function forget(id: string): void { keep(paired().filter((p) => p.id !== id)); }
export function pairedOf(id: string): Paired | undefined { return paired().find((p) => p.id === id); }

let me: Ident | null = null;
export async function identity(): Promise<Ident> {
  if (me) return me;
  const r = await lanBridge().lanIdentity?.().catch(() => null);
  me = r ?? { id: '', name: 'Kurokawa Tools', plat: '', ver: '' }; return me;
}

/** The apps found on this network (this one left out); a paired device seen at a new address is kept there. */
export async function find(ms = 1500): Promise<Peer[]> {
  const b = lanBridge(); if (!b.lanFind) return [];
  const r = await b.lanFind({ ms }).catch(() => [] as Peer[]);
  const list = (Array.isArray(r) ? r : r?.peers ?? []).filter((p) => p && p.id && hostOk(p.host) && p.port > 0);
  const had = paired(); let moved = false;
  for (const p of list) { const q = had.find((x) => x.id === p.id); if (q && (q.host !== p.host || q.port !== p.port || q.name !== p.name)) { q.host = p.host; q.port = p.port; q.name = p.name; moved = true; } }
  if (moved) keep(had);
  return list;
}

async function post(host: string, port: number, path: string, body: unknown, key?: string): Promise<{ status: number; json: Record<string, unknown> | null }> {
  if (!hostOk(host)) throw new Error('host');
  const r = await request(`http://${host}:${port}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(key ? { 'X-Kt-Key': key } : {}) }, body: JSON.stringify(body), timeoutMs: 6000, isolated: true });
  let json: Record<string, unknown> | null = null; try { json = JSON.parse(r.body) as Record<string, unknown>; } catch { /* not JSON */ }
  return { status: r.status, json };
}

/** Pairing asked: the other device shows a code. → 'ok' | 'busy' (another pairs now) | 'unreachable'. */
export async function pairBegin(p: Peer): Promise<'ok' | 'busy' | 'unreachable'> {
  try { const r = await post(p.host, p.port, '/api/pair', { step: 'begin', peer: (await identity()).name }); return r.json?.ok ? 'ok' : r.json?.code === 'busy' ? 'busy' : 'unreachable'; } catch { return 'unreachable'; }
}
/** The code typed: paired and kept → 'ok'; else 'wrong' | 'expired' | 'locked' | 'unreachable'. */
export async function pairCode(p: Peer, code: string): Promise<'ok' | 'wrong' | 'expired' | 'locked' | 'unreachable'> {
  try {
    const r = await post(p.host, p.port, '/api/pair', { step: 'code', code: code.replace(/[^0-9٠-٩]/g, '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))) });
    const j = r.json ?? {};
    if (j.ok && typeof j.key === 'string') { keep([{ id: p.id, name: typeof j.name === 'string' && j.name ? j.name : p.name, plat: p.plat, key: j.key, host: p.host, port: p.port, at: Date.now() }, ...paired().filter((x) => x.id !== p.id)]); return 'ok'; }
    return j.code === 'wrong' || j.code === 'expired' || j.code === 'locked' ? j.code : 'unreachable';
  } catch { return 'unreachable'; }
}

/** A command sent to a paired device → 'ok' | 'unpaired' (its code changed: the pairing is let go) | 'unreachable'. */
export async function send(p: Paired, cmd: Record<string, unknown>): Promise<'ok' | 'unpaired' | 'unreachable'> {
  try {
    const r = await post(p.host, p.port, '/api/cmd', cmd, p.key);
    if (r.status === 401) { forget(p.id); return 'unpaired'; }
    return r.status === 200 && r.json?.ok ? 'ok' : 'unreachable';
  } catch { return 'unreachable'; }
}
