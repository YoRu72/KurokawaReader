// The diagnostics bundle: one .zip a bug report can carry — the app and the device, the settings without their
// secrets, the flight recorder's events, the player's log and the last crash — every file scrubbed as the recorder's
// report is (links cut to their sites, paths, user names, emails, addresses, tokens and the app's own secret values
// blanked). Built here, in the page, so a phone, a computer and the web make the same file; nothing is sent anywhere.
import * as R from './recorder';
import { getSettings } from '../settings';
import { getEngine } from '../engine';
import { nativePlatform, ktPlugin } from '../native';
import { APP_VERSION } from '../repo';
import { getLang } from '../i18n';

const MAX_LOG = 256 * 1024; const MAX_FILE = 512 * 1024;
export const CRASH_KEY = 'kt.lastCrash';

/* ---- a ZIP writer: deflated where the web view can (CompressionStream), stored where it cannot ---- */
let crcTable: Uint32Array | null = null;
export function crc32(b: Uint8Array): number {
  if (!crcTable) { crcTable = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; } }
  let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0;
}
async function deflateRaw(b: Uint8Array): Promise<Uint8Array | null> {
  const CS = (globalThis as unknown as { CompressionStream?: new (f: string) => TransformStream<Uint8Array, Uint8Array> }).CompressionStream;
  if (!CS) return null;
  try { return new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(new CS('deflate-raw'))).arrayBuffer()); } catch { return null; }
}
export async function zip(files: { name: string; text: string }[], when = new Date()): Promise<Uint8Array> {
  const enc = new TextEncoder(); const parts: Uint8Array[] = []; const central: Uint8Array[] = []; let off = 0;
  const dosTime = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
  const dosDate = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  for (const f of files) {
    const name = enc.encode(f.name); const raw = enc.encode(f.text); const crc = crc32(raw);
    const def = await deflateRaw(raw); const useDef = !!def && def.length < raw.length; const body = useDef ? def! : raw;
    const head = new Uint8Array(30 + name.length); const v = new DataView(head.buffer);
    v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x0800, true); v.setUint16(8, useDef ? 8 : 0, true);
    v.setUint16(10, dosTime, true); v.setUint16(12, dosDate, true); v.setUint32(14, crc, true); v.setUint32(18, body.length, true); v.setUint32(22, raw.length, true);
    v.setUint16(26, name.length, true); head.set(name, 30);
    const cen = new Uint8Array(46 + name.length); const c = new DataView(cen.buffer);
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, useDef ? 8 : 0, true);
    c.setUint16(12, dosTime, true); c.setUint16(14, dosDate, true); c.setUint32(16, crc, true); c.setUint32(20, body.length, true); c.setUint32(24, raw.length, true);
    c.setUint16(28, name.length, true); c.setUint32(42, off, true); cen.set(name, 46);
    parts.push(head, body); central.push(cen); off += head.length + body.length;
  }
  const cenSize = central.reduce((a, x) => a + x.length, 0);
  const end = new Uint8Array(22); const e = new DataView(end.buffer);
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cenSize, true); e.setUint32(16, off, true);
  const all = [...parts, ...central, end]; const out = new Uint8Array(all.reduce((a, x) => a + x.length, 0)); let p = 0; for (const x of all) { out.set(x, p); p += x.length; } return out;
}

/* ---- what goes in ---- */
const SECRET_KEY = /token|secret|^pass(wd)?$|password|apikey|api_?key|authkey|^auth$|bearer|cookie|^user$|email/i;
/** The settings as they are, every secret-named value (and a profile's user name) replaced, whatever its length. */
function settingsText(): string {
  const strip = (n: unknown, depth = 0): unknown => {
    if (Array.isArray(n)) return n.map((x) => strip(x, depth + 1));
    if (!n || typeof n !== 'object' || depth > 8) return n;
    return Object.fromEntries(Object.entries(n as Record<string, unknown>).map(([k, v]) => [k, SECRET_KEY.test(k) && typeof v === 'string' ? (v ? '•••' : '') : strip(v, depth + 1)]));
  };
  try { return JSON.stringify(strip(getSettings()), null, 2); } catch (e) { return `settings unreadable: ${String((e as Error)?.message ?? e)}`; }
}
function systemInfo(): string {
  const d = window.kurokawaTools as unknown as { os?: string; arch?: string; platform?: string } | undefined;
  const nav = navigator as Navigator & { deviceMemory?: number; userAgentData?: { platform?: string; mobile?: boolean } };
  let engine = '?'; try { engine = getEngine().id; } catch { /* none yet */ }
  return [
    `Kurokawa Tools ${APP_VERSION}`,
    `platform: ${nativePlatform()}${d?.os ? ` (${d.os}${d.arch ? ' ' + d.arch : ''})` : ''}`,
    `shell: ${(window as unknown as { __KT_SHELL__?: string }).__KT_SHELL__ ?? (window.Capacitor ? 'capacitor' : 'web')}`,
    `user agent: ${navigator.userAgent}`,
    nav.userAgentData?.platform ? `ua platform: ${nav.userAgentData.platform}${nav.userAgentData.mobile ? ' (mobile)' : ''}` : '',
    `screen: ${screen.width}x${screen.height} @${window.devicePixelRatio}, window ${window.innerWidth}x${window.innerHeight}`,
    `language: app ${getLang()}, system ${navigator.language}`,
    `cores: ${navigator.hardwareConcurrency ?? '?'}${nav.deviceMemory ? `, memory ${nav.deviceMemory} GB` : ''}`,
    `download engine: ${engine}`,
    `add-ons: ${getSettings().addons.join(', ') || 'none'}`,
    `time: ${new Date().toISOString()} (UTC offset ${-new Date().getTimezoneOffset()} min)`,
  ].filter(Boolean).join('\n');
}
async function mpvLog(): Promise<string> {
  const pc = (window.kurokawaTools as unknown as { mpvLog?(): Promise<{ text: string }> } | undefined)?.mpvLog;
  let log = '';
  try { log = pc ? (await pc())?.text ?? '' : (await import('../player/mpv')).mpvLogLines().join('\n'); } catch { /* no player */ }
  log = log.slice(-MAX_LOG);
  return log.trim() ? log.split(/\r?\n/).map(R.scrub).join('\n') : 'No player log yet: mpv has not been started this session.';
}
function crashText(): string { try { return localStorage.getItem(CRASH_KEY) || 'No crash report recorded.'; } catch { return 'No crash report recorded.'; } }

/** The bundle's files, each scrubbed and capped. */
export async function bundleFiles(): Promise<{ name: string; text: string }[]> {
  const cap = (s: string) => (s.length > MAX_FILE ? s.slice(-MAX_FILE) : s);
  return [
    { name: 'system-info.txt', text: R.scrub(systemInfo()) },
    { name: 'settings.json', text: R.scrub(settingsText()) },
    { name: 'events.txt', text: R.report() },
    { name: 'errors.txt', text: R.recentErrors(100).map((e) => `${new Date(e.t).toISOString()} ${e.kind} ${e.text}`).join('\n') || 'No errors recorded.' },
    { name: 'mpv.log', text: await mpvLog() },
    { name: 'app-crash.txt', text: R.scrub(crashText()) },
  ].map((f) => ({ ...f, text: cap(f.text) }));
}
export const bundleName = (d = new Date()): string => `kurokawa-tools-diagnostics-${d.toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-')}.zip`;
const b64 = (b: Uint8Array): string => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };

/** The bundle made and kept: a computer's download folder (Diagnostics/, then shown in its folder), a phone's
 *  Downloads/Kurokawa, the browser's downloads. Its path or name; null when nothing was kept. */
export async function saveBundle(): Promise<string | null> {
  const bytes = await zip(await bundleFiles()); const name = bundleName();
  const d = window.kurokawaTools as unknown as { saveBytes?(o: { dir: string; name: string; b64: string }): Promise<{ path: string }>; revealPath?(p: string): Promise<unknown> } | undefined;
  if (d?.saveBytes) { const { path } = await d.saveBytes({ dir: 'Diagnostics', name, b64: b64(bytes) }); void d.revealPath?.(path)?.catch?.(() => undefined); return path; }
  const p = ktPlugin() as unknown as { saveText?(o: { name: string; text: string; b64?: string }): Promise<{ path: string }> } | null;
  if (p?.saveText) return (await p.saveText({ name, text: '', b64: b64(bytes) })).path;
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/zip' })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return name;
}
