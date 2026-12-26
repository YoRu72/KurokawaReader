import { conn } from './conn';
import { moving, whenStill } from './hands';
import { bears, type Device, type Strain } from './pace';
import { ktPlugin } from '../native';
import { hear } from '../nativeHear';
import { isPhone } from '../player/prefs';

export type Need = 1 | 2;

interface Nav { hardwareConcurrency?: number; deviceMemory?: number; connection?: { effectiveType?: string } }
const nav = (): Nav => (typeof navigator === 'undefined' ? {} : (navigator as unknown as Nav)), hidden = (): boolean => typeof document !== 'undefined' && document.visibilityState === 'hidden';
const phone = (): boolean => { try { return isPhone(); } catch { return false; } };
let used = 0, back = 0, ports = 0, line: { need: Need; go: () => void }[] = [], waking = false, wired = false, told: Strain = {}; const heard = new Set<() => void>();

export function tellStrain(s: Strain): void { told = { ...told, ...s }; wake(); for (const f of [...heard]) f(); }
export function tellDoors(n: number): void { ports = n; wake(); }
export const appAway = (): boolean => told.away ?? hidden();
export const onStrain = (f: () => void): () => void => { heard.add(f); return () => { heard.delete(f); }; };
export const device = (): Device => ({ phone: phone(), short: (nav().deviceMemory ?? 8) <= 2, ports });
export const strained = (): boolean => (told.heat ?? 0) > 0 || !!told.saving;
export function room(d?: Device): { seen: number; later: number } {
  const n = nav(); return bears(d ?? device(), { cores: n.hardwareConcurrency, slow: /2g|3g/.test(n.connection?.effectiveType ?? ''), ...told, away: appAway() }, conn());
}
const free = (need: Need): boolean => { const r = room(); return used < r.seen && (need < 2 || (back < r.later && !line.some((x) => x.need < 2))); };

function hearDevice(): void {
  const p = typeof window === 'undefined' ? null : (ktPlugin() as unknown as { strain?(): Promise<Strain>; addListener(ev: string, fn: (s: Strain) => void): unknown } | null); if (!p?.strain) return;
  void hear<Strain>(p, 'strain', tellStrain).then(() => p.strain!()).then(tellStrain).catch(() => undefined);
}
function wire(): void { if (wired) return; wired = true; hearDevice(); if (typeof document !== 'undefined') document.addEventListener?.('visibilitychange', () => { wake(); for (const f of [...heard]) f(); }); }
function wake(): void {
  if (waking || !line.length) return; if (moving()) { whenStill(wake); return; } waking = true;
  try { for (const need of [1, 2] as const) for (const x of line.filter((y) => y.need === need)) { if (!free(need)) break; line = line.filter((y) => y !== x); x.go(); } } finally { waking = false; }
}
export function mayAskNow(need: Need, again: () => void): boolean {
  wire(); const still = !moving(); if (still && free(need)) return true;
  if (!line.some((x) => x.go === again)) line.push({ need, go: again }); if (!still) whenStill(wake); return false;
}
export function notWaiting(go: () => void): void { line = line.filter((x) => x.go !== go); }
export function takes(need: Need): () => void { used++; if (need > 1) back++; let held = true; return () => { if (!held) return; held = false; used--; if (need > 1) back--; wake(); }; }
let hush = false;
export function quietly<T>(quiet: boolean, f: () => T): T { const had = hush; hush = quiet; try { return f(); } finally { hush = had; } }
export const hushed = (): boolean => hush || appAway();
export const asking = (): { all: number; later: number; waiting: number } => ({ all: used, later: back, waiting: line.length });
