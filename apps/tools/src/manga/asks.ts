// The places everybody shares who asks extensions of his own accord: a search, the page of a work, the hunt for a cover, the
// check for new chapters. Each of them counted for itself before, so three of them made three times as much for the phone to
// do as it bears. Here one number holds for all (pace.ts `bears`): by the phone's strength, its heat, its battery and its
// line; what a screen waits for goes before what nobody does, and of those the one who has waited longest. Nothing new
// begins while the reader's hands are at work (hands.ts); what runs is left to finish. (The pace at one site is the
// engine's, and stays what it is.)
import { conn } from './conn';
import { moving, whenStill } from './hands';
import { bears, type Device, type Strain } from './pace';
import { ktPlugin } from '../native';
import { hear } from '../nativeHear';
import { isPhone } from '../player/prefs';

/** 1: a screen waits for it · 2: nobody does. */
export type Need = 1 | 2;

interface Nav { hardwareConcurrency?: number; deviceMemory?: number; connection?: { effectiveType?: string } }
const nav = (): Nav => (typeof navigator === 'undefined' ? {} : (navigator as unknown as Nav)), hidden = (): boolean => typeof document !== 'undefined' && document.visibilityState === 'hidden';
const phone = (): boolean => { try { return isPhone(); } catch { return false; } }; // (no page at all: a test)
let used = 0, back = 0, ports = 0, line: { need: Need; go: () => void }[] = [], waking = false, wired = false, told: Strain = {}; const heard = new Set<() => void>();

/** What the shell knows of the device: its heat, its battery saver. */
export function tellStrain(s: Strain): void { told = { ...told, ...s }; wake(); for (const f of [...heard]) f(); }
/** The engine's doors, as the conductor hears of them. */
export function tellDoors(n: number): void { ports = n; wake(); }
/** The app was left, or is there again. */
export const appAway = (): boolean => told.away ?? hidden();
export const onStrain = (f: () => void): () => void => { heard.add(f); return () => { heard.delete(f); }; };
/** This device, as pace.ts wants to know it. */
export const device = (): Device => ({ phone: phone(), short: (nav().deviceMemory ?? 8) <= 2, ports });
/** It is hot, or saves its battery: only what somebody waits for then. */
export const strained = (): boolean => (told.heat ?? 0) > 0 || !!told.saving;
/** So many at once now, of everybody together. */
export function room(d?: Device): { seen: number; later: number } {
  const n = nav(); return bears(d ?? device(), { cores: n.hardwareConcurrency, slow: /2g|3g/.test(n.connection?.effectiveType ?? ''), ...told, away: appAway() }, conn());
}
const free = (need: Need): boolean => { const r = room(); return used < r.seen && (need < 2 || (back < r.later && !line.some((x) => x.need < 2))); };

/** (Android says it once, and again when it changes: KtStrain.java. An app of before says nothing.) */
function hearDevice(): void {
  const p = typeof window === 'undefined' ? null : (ktPlugin() as unknown as { strain?(): Promise<Strain>; addListener(ev: string, fn: (s: Strain) => void): unknown } | null); if (!p?.strain) return;
  void hear<Strain>(p, 'strain', tellStrain).then(() => p.strain!()).then(tellStrain).catch(() => undefined);
}
function wire(): void { if (wired) return; wired = true; hearDevice(); if (typeof document !== 'undefined') document.addEventListener?.('visibilitychange', () => { wake(); for (const f of [...heard]) f(); }); }
/** Those who wait, the first of them first, each for as long as there is a place. */
function wake(): void {
  if (waking || !line.length) return; if (moving()) { whenStill(wake); return; } waking = true;
  try { for (const need of [1, 2] as const) for (const x of line.filter((y) => y.need === need)) { if (!free(need)) break; line = line.filter((y) => y !== x); x.go(); } } finally { waking = false; }
}
/** May one more question go out now? If not, `again` is called, once, when it is worth asking anew. */
export function mayAskNow(need: Need, again: () => void): boolean {
  wire(); const still = !moving(); if (still && free(need)) return true;
  if (!line.some((x) => x.go === again)) line.push({ need, go: again }); if (!still) whenStill(wake); return false;
}
/** He does not wait any more. */
export function notWaiting(go: () => void): void { line = line.filter((x) => x.go !== go); }
/** A place taken. What is answered gives it back, once. */
export function takes(need: Need): () => void { used++; if (need > 1) back++; let held = true; return () => { if (!held) return; held = false; used--; if (need > 1) back--; wake(); }; }
let hush = false;
/** `f` asks the engine something nobody waits for: it is told so with the question, and runs it behind all else. */
export function quietly<T>(quiet: boolean, f: () => T): T { const had = hush; hush = quiet; try { return f(); } finally { hush = had; } }
export const hushed = (): boolean => hush || appAway();
/** (For tests:) how many are out, and how many wait. */
export const asking = (): { all: number; later: number; waiting: number } => ({ all: used, later: back, waiting: line.length });
