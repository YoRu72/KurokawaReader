// The casting engine (kt-core's cast/) as the page reaches it: the computer's shell and the phone's plugin take the same
// `{ m, o }` — the engine's method and its arguments. Televisions found are kept while the app is open, so a second
// look shows them at once and freshens them behind.
import { ktPlugin, nativePlatform } from '../native';

export interface Device { id: string; kind: 'dlna' | 'chromecast'; name: string; model: string; maker: string; host: string; port: number }
export type CastState = 'loading' | 'playing' | 'paused' | 'buffering' | 'ended' | 'stopped' | 'error';
export interface Status {
  open: boolean; session: number; item: number; state: CastState;
  /** lost: no answer; unreached: it never came for the video; refused: it cannot play it; slow: it never began; source: the video itself did not open. */
  error: '' | 'lost' | 'unreached' | 'refused' | 'slow' | 'source';
  pos: number; dur: number; volume: number | null; hasVolume: boolean; sub: number; device: Device; tag: string;
}
type Desk = { cast?(o: { m: string; o: unknown }): Promise<unknown> };
type Plug = { cast?(o: { m: string; o: unknown }): Promise<{ r: unknown }>; castAvailable?(): Promise<{ ok: boolean }> };
const desk = (): Desk | undefined => window.kurokawaTools as unknown as Desk | undefined;
const plug = (): Plug | null => ktPlugin() as unknown as Plug | null;

let absent = false;
/** Whether this device can cast at all (a browser cannot; a phone whose app came without the shared engine cannot). */
export const castHere = (): boolean => !absent && (typeof desk()?.cast === 'function' || (nativePlatform() === 'android' && !!plug()?.cast));

export async function castCall<T = Status>(m: string, o: Record<string, unknown> = {}): Promise<T> {
  const d = desk(); if (d?.cast) return (await d.cast({ m: `cast.${m}`, o })) as T;
  const p = plug(); if (!p?.cast) throw new Error('cast');
  return (await p.cast({ m: `cast.${m}`, o })).r as T;
}

let known: Device[] = []; let looking: Promise<Device[]> | null = null;
export const found = (): Device[] => known;
/** Looks for televisions (one search at a time), `on` told the list each time it changes and at the end. */
export function find(on?: (list: Device[], searching: boolean) => void, ms = 4000): Promise<Device[]> {
  if (on) watchers.add(on);
  looking ??= (async () => {
    try {
      const p = plug(); if (!desk()?.cast && p?.castAvailable && !(await p.castAvailable()).ok) { absent = true; return []; }
      let r = await castCall<{ searching: boolean; devices: Device[] }>('find', { again: true, ms });
      for (const end = Date.now() + ms + 12_000; ; ) {
        // (While it looks, what was known before is kept in the list: an answer can take a second.)
        const now = r.searching ? [...r.devices, ...known.filter((k) => !r.devices.some((d) => d.id === k.id))] : r.devices;
        if (JSON.stringify(now) !== JSON.stringify(known)) { known = now; tell(true); }
        if (!r.searching || Date.now() > end) break;
        await new Promise((ok) => window.setTimeout(ok, 350)); r = await castCall('find');
      }
    } catch { /* no network: none found */ }
    return known;
  })().finally(() => { looking = null; tell(false); watchers.clear(); });
  return looking;
}
const watchers = new Set<(list: Device[], searching: boolean) => void>();
const tell = (searching: boolean): void => { for (const f of watchers) { try { f(known, searching); } catch { /* the sheet is gone */ } } };
