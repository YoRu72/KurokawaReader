// The Arabic placeholder font (fontResolve.ts PLACEHOLDER_AR) fetched by the app itself on the user's device, once, and
// kept with the fonts added to the app — it is never shipped with the app (its licence does not allow redistribution).
// Until it is there the app's own Uthman is the last fallback. Small and self-contained: when an Arabic subtitle is
// drawn in the default font and the placeholder is missing, it is fetched in the background — never blocking
// playback —, checked (a real font file whose own name table says the wanted family, not over 5 MB), added, and the
// player told (the same «fonts ready → rebuilt once» path as a folder copy). A failure is tried again at most once a
// day. A source that answers with a check page, or anything unexpected, is not worked around: the fetch stops and says
// it could not be done (the user can put the file in his fonts folder himself). The source is the one constant below.
import { getPrefs } from './prefs';
import { PLACEHOLDER_AR } from './fontResolve';

/** Where the placeholder is looked for: the site's search page, its font pages and their direct file links. */
export const PLACEHOLDER_SOURCE = { origin: 'https://arbfonts.com', search: (name: string): string => `/search/${encodeURIComponent(name)}`, page: /-font-download\.html$/i, file: /\/wp-content\/fonts\/.+\.(ttf|otf)$/i };
export const MAX_BYTES = 5 << 20;
export const RETRY_MS = 24 * 3600_000;
const STATE = 'kt.placeholderFont';

export type FetchResult = 'saved' | 'present' | 'notFound' | 'challenge' | 'wrongFont' | 'tooBig' | 'offline' | 'failed';
export interface PhState { status: 'present' | 'fetching' | 'failed' | 'none'; at?: number; why?: FetchResult }
export interface Net { text(url: string): Promise<{ status: number; body: string; url?: string }>; bytes(url: string): Promise<{ status: number; bytes: Uint8Array }> }

let state: PhState = (() => { try { return JSON.parse(localStorage.getItem(STATE) ?? 'null') ?? { status: 'none' }; } catch { return { status: 'none' }; } })();
/** The status lines on screen (weakly: a closed sheet's line is let go), redrawn when the state changes. */
const watchers = new Set<WeakRef<HTMLElement>>(); let drawFn: ((el: HTMLElement) => void) | null = null;
export function watchStatus(el: HTMLElement, draw: (el: HTMLElement) => void): void { drawFn = draw; watchers.add(new WeakRef(el)); draw(el); }
const tellWatchers = (): void => { for (const r of [...watchers]) { const el = r.deref(); if (!el || !el.isConnected) { watchers.delete(r); continue; } drawFn?.(el); } };
const keepState = (s: PhState): void => { state = s; try { localStorage.setItem(STATE, JSON.stringify(s)); } catch { /* full */ } tellWatchers(); };
export const placeholderState = (): PhState => state;

/** A name as compared: letters and digits only, any case. */
const norm = (s: string): string => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '');
/** A page that is a bot check, not the site's own page. */
export const isChallenge = (status: number, body: string): boolean => status === 403 || status === 429 || status === 503 || /captcha-delivery|challenge-platform|cf-chl|cf_chl|Just a moment\.\.\.|Attention Required!|Checking your browser|hcaptcha\.com\/captcha|recaptcha\/api2\/bframe|ddos-guard/i.test(body);
/** The font page of the first result whose name is exactly the family (its link text, or its address's name). */
export function pickResult(html: string, family: string, base = PLACEHOLDER_SOURCE.origin): string | null {
  const want = norm(family);
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let u: URL; try { u = new URL(m[1], base); } catch { continue; }
    if (u.origin !== new URL(base).origin || !PLACEHOLDER_SOURCE.page.test(u.pathname)) continue;
    const slug = decodeURIComponent(u.pathname.split('/').pop() ?? '').replace(PLACEHOLDER_SOURCE.page, '');
    const text = m[2].replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ');
    if (norm(slug) === want || norm(text) === want || norm(text.replace(/\bfont\b/gi, '')) === want) return u.href;
  }
  return null;
}
/** The font page's direct link to its file, on the same site. */
export function pickFile(html: string, base = PLACEHOLDER_SOURCE.origin): string | null {
  for (const m of html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)) {
    let u: URL; try { u = new URL(m[1], base); } catch { continue; }
    if (u.origin === new URL(base).origin && PLACEHOLDER_SOURCE.file.test(u.pathname)) return u.href;
  }
  return null;
}
/** A TrueType/OpenType file by its first bytes (not WOFF, not a zip, not a page). */
export const isFontFile = (b: Uint8Array): boolean => b.length > 12 && ((b[0] === 0 && b[1] === 1 && b[2] === 0 && b[3] === 0) || String.fromCharCode(b[0], b[1], b[2], b[3]) === 'OTTO' || String.fromCharCode(b[0], b[1], b[2], b[3]) === 'true');

/** The whole fetch, its steps only (tested alone): the file's bytes, or why not. */
export async function fetchFont(family: string, net: Net, familyNames: (b: Uint8Array) => string[], origin = PLACEHOLDER_SOURCE.origin): Promise<{ result: FetchResult; bytes?: Uint8Array; name?: string }> {
  const S = PLACEHOLDER_SOURCE;
  let r = await net.text(origin + S.search(family)).catch((e: unknown) => ({ status: -1, body: String((e as Error)?.message ?? e) }));
  if (r.status < 0) return { result: /offline|network|unreach|timeout|resolve/i.test(r.body) ? 'offline' : 'failed' };
  if (isChallenge(r.status, r.body)) return { result: 'challenge' };
  if (r.status !== 200 || !/<html|<a\b/i.test(r.body)) return { result: 'failed' };
  const page = pickResult(r.body, family, origin); if (!page) return { result: 'notFound' };
  r = await net.text(page).catch((e: unknown) => ({ status: -1, body: String((e as Error)?.message ?? e) }));
  if (r.status < 0) return { result: 'failed' }; if (isChallenge(r.status, r.body)) return { result: 'challenge' }; if (r.status !== 200) return { result: 'failed' };
  const file = pickFile(r.body, origin); if (!file) return { result: 'notFound' };
  const f = await net.bytes(file).catch(() => null); if (!f || f.status !== 200) return { result: 'failed' };
  if (f.bytes.length > MAX_BYTES) return { result: 'tooBig' };
  if (!isFontFile(f.bytes)) return { result: isChallenge(200, new TextDecoder().decode(f.bytes.subarray(0, 4096))) ? 'challenge' : 'wrongFont' };
  const names = familyNames(f.bytes).map(norm); if (!names.includes(norm(family))) return { result: 'wrongFont' };
  return { result: 'saved', bytes: f.bytes, name: `${family.replace(/[^\w-]+/g, '-')}.${/\.otf$/i.test(file) ? 'otf' : 'ttf'}` };
}

/** The app's network for it (the phone's and the computer's own clients: no page CORS). Bodies read at most 5 MB. */
async function appNet(): Promise<Net> {
  const { request } = await import('../http');
  return {
    text: async (url) => { const x = await request(url, { timeoutMs: 20000, maxBytes: 1 << 20 }); return { status: x.status, body: x.body, url: x.url }; },
    bytes: async (url) => { const x = await request(url, { binary: true, timeoutMs: 60000, maxBytes: MAX_BYTES + 1 }); return { status: x.status, bytes: Uint8Array.from(atob(x.body), (c) => c.charCodeAt(0)) }; },
  };
}
const present = async (family: string): Promise<boolean> => { const F = await import('./fonts'); const names = [...(await F.library()).flatMap((x) => x.families), ...((await F.folderIndex().catch(() => null)) ?? []).flatMap((x) => x.families)].map(norm); return names.includes(norm(family)); };

let running: Promise<FetchResult> | null = null;
/** When an Arabic subtitle needs the default font: the placeholder fetched if it is missing, the switch is on, no
 *  failure in the last day and the connection is not metered. Never awaited by playback. `force`: the settings'
 *  «Try again» (the day's wait skipped). */
export function ensurePlaceholder(o: { force?: boolean; net?: Net; origin?: string } = {}): Promise<FetchResult> {
  if (running) return running;
  running = (async (): Promise<FetchResult> => {
    const family = PLACEHOLDER_AR[0]; if (!family) return 'failed';
    if (await present(family)) { if (state.status !== 'present') keepState({ status: 'present', at: Date.now() }); return 'present'; }
    if (getPrefs().subFontAutoGet === false) return 'failed';
    if (!o.force && state.status === 'failed' && state.at && Date.now() - state.at < RETRY_MS) return state.why ?? 'failed';
    if (!o.force) { const { metered } = await import('../liveUpdates'); if (metered()) return 'failed'; }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { keepState({ status: 'failed', at: Date.now(), why: 'offline' }); return 'offline'; }
    keepState({ status: 'fetching', at: Date.now() });
    const F = await import('./fonts');
    const r: { result: FetchResult; bytes?: Uint8Array; name?: string } = await fetchFont(family, o.net ?? await appNet(), F.familyNames, o.origin).catch(() => ({ result: 'failed' as FetchResult }));
    if (r.result !== 'saved' || !r.bytes) { keepState({ status: 'failed', at: Date.now(), why: r.result }); return r.result; }
    await F.addFonts([new File([r.bytes as Uint8Array<ArrayBuffer>], r.name ?? 'placeholder.ttf', { type: 'font/ttf' })]);
    keepState({ status: 'present', at: Date.now() });
    // (The player told: the placeholder is now the default face — its family written and its renderer rebuilt once.)
    const SF = await import('./subFont'); await SF.refreshPlaceholder(); window.dispatchEvent(new CustomEvent('kt-fonts-ready', { detail: { placeholder: true } }));
    return 'saved';
  })().finally(() => { running = null; });
  return running;
}
/** Whether a subtitle text is Arabic (enough Arabic letters). */
export const looksArabic = (s: string): boolean => (s.match(/[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/g)?.length ?? 0) >= 8;
