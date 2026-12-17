// The decoding settings (mpvOptions.ts) in this device's storage: a mark that one was changed (until a video next
// plays with them), and «Reset decoding settings» — every decoding setting back to its default, the values before it
// kept for Undo. The failure screen offers the reset when a video did not start after such a change.
import { getPrefs, updatePrefs } from './prefs';
import { DECODING_DEFAULTS, DECODING_KEYS, decodingIsDefault, type Decoding, type MpvPlatform } from './mpvOptions';

const MARK = 'kt.player.decodingChanged';
/** A decoding setting changed now (Settings, the player's own panel). */
export function markDecodingChanged(): void { try { localStorage.setItem(MARK, String(Date.now())); } catch { /* full */ } }
/** A video played with the settings: the mark is gone. */
export function clearDecodingChanged(): void { try { localStorage.removeItem(MARK); } catch { /* */ } }
/** A decoding setting was changed since a video last played, and they are not all at their defaults. */
export function decodingSuspect(plat: MpvPlatform): boolean {
  let marked = false; try { marked = !!localStorage.getItem(MARK); } catch { /* */ }
  return marked && !decodingIsDefault(plat, getPrefs());
}
/** A decoding setting set (and the change marked). */
export function setDecoding(p: Partial<Decoding>): void { updatePrefs(p); markDecodingChanged(); }
/** Every decoding setting back to its default; the values before, for Undo. */
// (Kept beside the decoding rows: debanding's mode and strength, the phone's mpv profile and Vulkan — reset with them.)
const BESIDE = ['debanding', 'debandIterations', 'debandThreshold', 'debandRange', 'debandGrain', 'mpvProfile', 'vulkan'] as const;
export function resetDecoding(): Partial<Decoding> {
  const P = getPrefs(); const was: Partial<Decoding> = {}; for (const k of [...DECODING_KEYS, ...BESIDE]) (was as Record<string, unknown>)[k] = P[k];
  updatePrefs({ ...DECODING_DEFAULTS, ...Object.fromEntries(BESIDE.map((k) => [k, undefined])) }); clearDecodingChanged(); return was;
}
/** Undo of a reset: the values before put back. */
export function restoreDecoding(was: Partial<Decoding>): void { updatePrefs(was); markDecodingChanged(); }
