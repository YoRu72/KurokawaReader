// The phone's own volume and brightness for the player (Tools 0.26.7; KtLevels.java through the app's plugin): the
// media stream's steps read, set and watched (the hardware keys and the system panel move the same indicator), the
// window's brightness set from the device's own level and given back to the system when the player is left.
// null where there is no such bridge (a computer, the web, an older phone build): the player keeps its own volume.
import { ktPlugin } from '../native';

type Plug = {
  deviceVolume?(): Promise<{ step: number; max: number }>; setDeviceVolume?(o: { step: number }): Promise<{ step: number; max: number }>; watchDeviceVolume?(o: { on: boolean }): Promise<void>;
  screenBrightness?(): Promise<{ window: number; system: number }>; setScreenBrightness?(o: { value: number }): Promise<void>;
  addListener?(ev: string, fn: (e: { step: number; max: number }) => void): unknown;
};
export interface DeviceLevels {
  volume(): Promise<{ step: number; max: number }>;
  setVolume(step: number): void;
  /** Every change of the media volume (any cause); stop with the returned function. */
  watch(fn: (v: { step: number; max: number }) => void): () => void;
  brightness(): Promise<{ window: number; system: number }>;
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
