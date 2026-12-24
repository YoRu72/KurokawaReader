// The phone's own volume and brightness for the player (Tools 0.26.7; KtLevels.java through the app's plugin): the
// media stream's steps read, set and watched (the hardware keys and the system panel move the same indicator), the
// window's brightness set from the device's own level and given back to the system when the player is left.
// null where there is no such bridge (a computer, the web, an older phone build): the player keeps its own volume.
import { ktPlugin } from '../native';
import { brightnessStart, brightnessStep } from './gestureMath';

type Plug = {
  deviceVolume?(): Promise<{ step: number; max: number }>; setDeviceVolume?(o: { step: number }): Promise<{ step: number; max: number }>; watchDeviceVolume?(o: { on: boolean }): Promise<void>;
  screenBrightness?(): Promise<{ window: number; system: number; auto?: boolean }>; setScreenBrightness?(o: { value: number }): Promise<void>;
  addListener?(ev: string, fn: (e: { step: number; max: number }) => void): unknown;
};
export interface DeviceLevels {
  volume(): Promise<{ step: number; max: number }>;
  setVolume(step: number): void;
  /** Every change of the media volume (any cause); stop with the returned function. */
  watch(fn: (v: { step: number; max: number }) => void): () => void;
  /** The window's own level (−1: it follows the system), the system's level now, and whether that one is automatic. */
  brightness(): Promise<{ window: number; system: number; auto?: boolean }>;
  setBrightness(v: number): void;
  /** The window follows the system's brightness again. */
  restore(): void;
}
export function deviceLevels(): DeviceLevels | null {
  const p = ktPlugin() as unknown as Plug | null;
  if (!p?.deviceVolume || !p.setDeviceVolume || !p.screenBrightness || !p.setScreenBrightness) return null;
  let sent = -1; let busy = false; let next: number | null = null;
  // (One volume call at a time, the last asked sent after it: a drag never queues dozens of calls.)
  const push = (): void => { if (busy || next === null) return; const s = next; next = null; if (s === sent) return; busy = true; sent = s; void p.setDeviceVolume!({ step: s }).catch(() => undefined).finally(() => { busy = false; push(); }); };
  let bNext: number | null = null; let bBusy = false;
  const bPush = (): void => { if (bBusy || bNext === null) return; const v = bNext; bNext = null; bBusy = true; void p.setScreenBrightness!({ value: v }).catch(() => undefined).finally(() => { bBusy = false; bPush(); }); };
  return {
    volume: async () => { const r = await p.deviceVolume!(); sent = r.step; return r; },
    setVolume: (step) => { next = step; push(); },
    watch: (fn) => {
      let h: { remove?: () => unknown } | null = null; let gone = false;
      void import('../nativeHear').then(({ hear }) => hear(p as never, 'deviceVolume', (e: { step: number; max: number }) => { sent = e.step; fn(e); })).then((x) => { if (gone) x.remove(); else h = x; });
      void p.watchDeviceVolume?.({ on: true }).catch(() => undefined);
      return () => { gone = true; h?.remove?.(); void p.watchDeviceVolume?.({ on: false }).catch(() => undefined); };
    },
    brightness: () => p.screenBrightness!(),
    setBrightness: (v) => { bNext = Math.max(0, Math.min(1, v)); bPush(); },
    restore: () => { bNext = -1; bPush(); },
  };
}

/** The player's brightness: the window follows the phone — its automatic mode included — until a finger really sets a
 *  level, and again after «Auto» (the drag pulled past the bottom, or its button), while the player floats or is put
 *  away, and once it is left. `kept`: the level remembered between videos, when that setting is on. */
export interface PlayerBrightness {
  /** Whether the phone answered (else the player keeps its own picture brightness). */ readonly here: boolean;
  /** The level a finger or a setting fixed; null: following the phone. */ readonly fixed: number | null;
  begin(y: number): void; move(y: number): void; auto(): void;
  /** The player floats or is shrunk (true): the phone's brightness meanwhile; back: the level fixed, if one was. */ away(on: boolean): void;
  leave(): void;
}
export function playerBrightness(dev: DeviceLevels, o: { /** The level set in the player this one took over from (the next episode, a reload). */ carried?: number | null; kept(): number | null; keep(v: number | null): void; startAt: number; gone(): boolean; ready(): void; show(v: number | null): void }): PlayerBrightness {
  let here = false; let fixed: number | null = null; let base: number | null = null; let y0 = 0; let y1 = 0; let drag = 0; let isAway = false;
  const within = (v: number | null): v is number => typeof v === 'number' && v >= 0 && v <= 1;
  void dev.brightness().then((b) => {
    if (o.gone() || typeof b?.window !== 'number') return; here = true; o.ready();
    // (With the phone's automatic brightness on, a level kept from another evening is not put back: the room has changed.)
    const kept = b.auto ? null : o.kept(); fixed = within(o.carried ?? null) ? o.carried! : within(kept) ? kept : within(o.startAt) ? o.startAt : null;
    if (fixed !== null) { if (!isAway) dev.setBrightness(fixed); } else if (b.window >= 0) dev.restore();   // (left set by a player that was cut short)
  }).catch(() => undefined);
  const apply = (): void => {
    if (base === null) return; const v = brightnessStep(base, y0, y1);
    if (v === null) { if (fixed !== null) dev.restore(); } else dev.setBrightness(v);
    fixed = v; o.keep(v); o.show(v);
  };
  return {
    get here() { return here; }, get fixed() { return fixed; },
    // (Following the phone, the drag starts from what the screen shows NOW — read as it begins, not when the player opened.)
    begin(y) { y0 = y1 = y; base = fixed; const n = ++drag; if (base === null) void dev.brightness().then((b) => { if (n !== drag || o.gone()) return; base = brightnessStart(-1, b.system); if (y1 !== y0) apply(); }).catch(() => undefined); },
    move(y) { y1 = y; apply(); },
    auto() { drag++; base = null; fixed = null; dev.restore(); o.keep(null); o.show(null); },
    away(on) { isAway = on; if (fixed !== null) { if (on) dev.restore(); else dev.setBrightness(fixed); } },
    leave() { drag++; base = null; dev.restore(); },
  };
}
