// The flight recorder: the last few hundred events of the app — downloads starting, failing, finishing, engine
// errors, page errors, settings changes — kept in a ring, with links and names redacted (hosts kept, paths and
// query strings dropped, tokens blanked), so a bug report carries what happened without carrying what was fetched.
import { getEngine, onEngineChange } from '../engine';
import type { Task } from '../engine/types';
import { onSettingsChange } from '../settings';
import { nativePlatform } from '../native';
import { APP_VERSION as VERSION } from '../repo';

export interface Event { t: number; kind: string; text: string }
const KEY = 'kt.recorder'; const MAX = 400;
let ring: Event[] = []; let dirty = false;
// (What was recorded before the start — the last crash, found first — kept after the stored events.)
const load = () => { let a: Event[] = []; try { const x = JSON.parse(localStorage.getItem(KEY) ?? '[]') as Event[]; if (Array.isArray(x)) a = x; } catch { /* none */ } ring = [...a, ...ring].slice(-MAX); };
const flush = () => { if (!dirty) return; dirty = false; try { localStorage.setItem(KEY, JSON.stringify(ring.slice(-MAX))); } catch { /* none */ } };
/** The values held under secret-sounding names in the app's storage (the aria2 secret, the local API's token, the
 *  Hugging Face token, the tracking services' tokens, a media server's password…): blanked wherever they turn up,
 *  whatever words are around them. Read again after a settings change, not at every event. */
const SECRET_NAME = /token|secret|^pass(wd)?$|password|apikey|api_?key|authkey|^auth$|bearer|cookie/i;
let secrets: string[] | null = null;
function walkSecrets(node: unknown, out: Set<string>, depth = 0): void {
  if (!node || typeof node !== 'object' || depth > 8) return;
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    if (typeof v === 'string') { if (SECRET_NAME.test(k) && v.length >= 8) out.add(v); }
    else if (v && typeof v === 'object') walkSecrets(v, out, depth + 1);
  }
}
export function secretValues(): string[] {
  if (secrets) return secrets;
  const out = new Set<string>();
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i); if (!k || k === KEY) continue;
      const raw = localStorage.getItem(k) ?? ''; if (raw.length < 8 || raw.length > 400_000) continue;
      try { walkSecrets(JSON.parse(raw), out); } catch { if (SECRET_NAME.test(k.split('.').pop() ?? '')) out.add(raw); }
    }
  } catch { /* storage closed */ }
  // (Longest first: a value that holds another is blanked whole.)
  return (secrets = [...out].sort((a, b) => b.length - a.length));
}
/** Mixed letters and digits, long: a token, a key, a hash — not a word like ERR_CONNECTION_REFUSED. */
const tokenish = (m: string): boolean => /\d/.test(m) && /[A-Za-z]/.test(m) && !/^[A-Z0-9_]+$/.test(m);
/** Text made safe to share, whole: links cut to their sites, magnets, paths cut to their last part, user names in
 *  paths, emails, IP addresses, long tokens and base64 blobs, the app's own secret values and key=value secrets. */
export function scrub(s: string): string {
  let out = s;
  for (const v of secretValues()) if (out.includes(v)) out = out.split(v).join('•••');
  return out
    .replace(/(bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1•••')
    .replace(/https?:\/\/([^/\s?#]+)[^\s]*?(\.[a-z0-9]{1,5})?(?=[\s)"']|$)/gi, (_m, host: string, ext?: string) => `https://${host.replace(/^[^@]*@/, '')}/…${ext ?? ''}`)
    .replace(/magnet:\?[^\s]*/gi, 'magnet:?…')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<email>')
    .replace(/([A-Za-z]:[\\/]+Users[\\/]+|\/Users\/|\/home\/)([^\\/\s"']+)/gi, '$1<user>')
    .replace(/(\/[^\s/:]+){2,}\/([^\s/]+)/g, '…/$2')
    .replace(/[A-Za-z]:\\(?:[^\s\\:*?"|]+\\)+([^\s\\]+)/g, '…\\$1')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, (ip) => (ip === '127.0.0.1' || ip === '0.0.0.0' ? ip : '<ip>'))
    .replace(/(token|key|secret|password|passwd|pass|pwd|auth|authorization|cookie|bearer)("?\s*[=:]\s*"?)[^\s&;,"'})]+/gi, '$1$2•••')
    .replace(/[A-Za-z0-9+/]{32,}={0,2}/g, (m) => (tokenish(m) ? '•••' : m))
    .replace(/[A-Za-z0-9_-]{20,}/g, (m) => (tokenish(m) ? '•••' : m));
}
/** One event's text: scrubbed, and short. */
export function redact(s: string): string { return scrub(s).slice(0, 300); }
export function record(kind: string, text: string): void { ring.push({ t: Date.now(), kind, text: redact(text) }); if (ring.length > MAX) ring = ring.slice(-MAX); if (!dirty) window.setTimeout(flush, 5000); dirty = true; }
export const events = (): Event[] => ring.slice();
export const clear = (): void => { ring = []; dirty = true; flush(); };
/** The report text: the app and platform, then the events, newest last. */
export function report(): string {
  const head = `Kurokawa Tools ${VERSION} · ${nativePlatform()} · ${navigator.userAgent.slice(0, 120)} · ${new Date().toISOString()}`;
  return [head, '', ...ring.map((e) => `${new Date(e.t).toISOString().slice(11, 19)} ${e.kind.padEnd(9)} ${e.text}`)].join('\n');
}
/** console.warn and console.error written into the ring too (the app's own complaints, a library's), each as it is
 *  said; the same line again and again kept once. */
let lastConsole = '';
function patchConsole(): void {
  for (const m of ['warn', 'error'] as const) {
    const orig = console[m].bind(console);
    console[m] = (...args: unknown[]) => {
      try {
        const text = args.map((a) => typeof a === 'string' ? a : a instanceof Error ? `${a.name}: ${a.message}` : (() => { try { return JSON.stringify(a); } catch { return String(a); } })()).join(' ');
        if (text && text !== lastConsole) { lastConsole = text; record(m === 'warn' ? 'warn' : 'console', text); }
      } catch { /* never in the way of the log itself */ }
      orig(...args);
    };
  }
}
/** The last `n` errors (page errors, console errors and warnings, crashes, failed downloads), oldest first. */
export const recentErrors = (n = 20): Event[] => ring.filter((e) => e.kind === 'error' || e.kind === 'console' || e.kind === 'warn' || e.kind === 'crash' || (e.kind === 'task' && e.text.startsWith('failed'))).slice(-n);
let on = false; const last = new Map<string, string>();
export function startRecorder(): void {
  if (on) return; on = true; load(); record('app', `started ${VERSION} on ${nativePlatform()}`);
  window.addEventListener('error', (e) => record('error', `${e.message} @ ${redact(String(e.filename ?? ''))}:${e.lineno}`));
  window.addEventListener('unhandledrejection', (e) => record('error', `unhandled: ${String((e.reason as Error)?.message ?? e.reason).slice(0, 200)}`));
  onSettingsChange(() => { secrets = null; record('settings', 'changed'); });
  patchConsole();
  let off: (() => void) | null = null;
  const watch = () => {
    off?.(); const eng = getEngine(); record('engine', `engine ${eng.id}`);
    off = eng.onChange((tasks: Task[]) => { for (const x of tasks) { const prev = last.get(x.id); if (prev === x.state) continue; last.set(x.id, x.state); if (!prev && x.state === 'queued') record('task', `added ${x.kind} ${x.source.url ?? x.source.magnet ?? 'torrent'}`); else if (x.state === 'failed') record('task', `failed ${x.kind} ${x.name}: ${x.error ?? ''}`); else if (x.state === 'done') record('task', `done ${x.kind} ${x.name} ${x.total}`); else if (x.state === 'downloading' && prev !== 'downloading') record('task', `running ${x.kind} ${x.name}`); } });
  };
  watch(); onEngineChange(watch);
  // (Written 5 s after something was recorded — not every 5 s whether or not anything was —; and as the page goes.)
  window.addEventListener('pagehide', flush); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
}
