export interface Conn {
  online: boolean;
  counted: boolean;
  saver: boolean;
  low: boolean;
  wifi: boolean;
  charging: boolean;
}
interface Net extends EventTarget { type?: string; saveData?: boolean; metered?: boolean }
interface Battery extends EventTarget { level: number; charging: boolean }
type Nav = { onLine?: boolean; connection?: Net; getBattery?(): Promise<Battery> };
const nav = (): Nav => (typeof navigator === 'undefined' ? {} : (navigator as unknown as Nav));

let told: Partial<Conn> = {}, low = false, charging = true, last: Conn | null = null, wired = false; const heard = new Set<(c: Conn) => void>();
function look(): Conn {
  const n = nav(), c = n.connection, counted = c?.metered === true || c?.type === 'cellular';
  return { online: n.onLine !== false, counted, saver: c?.saveData === true, low, wifi: c?.type ? c.type === 'wifi' || c.type === 'ethernet' : !counted, charging, ...told };
}
function changed(): void { const c = look(); if (last && (Object.keys(c) as (keyof Conn)[]).every((k) => c[k] === last![k])) return; last = c; for (const f of [...heard]) try { f(c); } catch (e) { console.warn('manga', e); } }
function wire(): void {
  if (wired) return; wired = true; last = look(); const n = nav();
  if (typeof window !== 'undefined') { window.addEventListener?.('online', changed); window.addEventListener?.('offline', changed); } n.connection?.addEventListener?.('change', changed);
  void n.getBattery?.().then((b) => { const read = (): void => { low = !b.charging && b.level <= 0.2; charging = b.charging; changed(); }; read(); b.addEventListener('levelchange', read); b.addEventListener('chargingchange', read); }).catch(() => undefined);
}
export function conn(): Conn { wire(); return look(); }
export function onConn(f: (c: Conn) => void): () => void { wire(); heard.add(f); return () => { heard.delete(f); }; }
export function tellConn(c: Partial<Conn>): void { wire(); told = Object.fromEntries(Object.entries({ ...told, ...c }).filter(([, v]) => v !== undefined)); changed(); }
