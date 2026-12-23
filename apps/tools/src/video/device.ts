// What this device's hardware decoder plays, by codec: asked once (Android's own list of decoders), kept for the session.
// «Best» stays within it (src/downloads/formatPick.ts). A computer is taken to play 4K.
import { nativePlatform, ktPlugin } from '../native';
import { COMPUTER, type CodecFamily, type DeviceVideo } from '../downloads/formatPick';

type Codec = { mime: string; kind: string; hw: boolean; w?: number; h?: number };
const MIME: Record<string, CodecFamily> = { 'video/av01': 'av1', 'video/x-vnd.on2.vp9': 'vp9', 'video/hevc': 'hevc', 'video/avc': 'h264' };
/** The longest side each codec's hardware decoder takes (a tall picture is the same one turned). */
export function deviceOf(codecs: Codec[]): DeviceVideo | null {
  const out: DeviceVideo = {}; let any = false;
  for (const c of codecs) { const f = MIME[String(c.mime).toLowerCase()]; if (!f || !c.hw) continue; any = true; out[f] = Math.max(out[f] ?? 0, c.w ?? 0, c.h ?? 0); }
  return any ? out : null;   // (no hardware decoder told at all: an emulator, an odd list — nothing to go by)
}
let asked: Promise<DeviceVideo | null> | null = null; let known: DeviceVideo | null = null;
export function videoDevice(): Promise<DeviceVideo | null> {
  if (nativePlatform() !== 'android') return Promise.resolve(COMPUTER);
  if (!asked) asked = (async () => { const p = ktPlugin() as unknown as { mpvCodecs?(): Promise<{ codecs: Codec[] }> } | null; known = deviceOf((await p?.mpvCodecs?.())?.codecs ?? []); return known; })().catch(() => { asked = null; return null; });
  return asked;
}
/** The answer when it is here already (the sheet draws with it; what adds waits for videoDevice). */
export const deviceKnown = (): DeviceVideo | null => (nativePlatform() !== 'android' ? COMPUTER : known);
