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
import { fetchFrom, fileKind, isChallenge, type Net as FontNet } from './fontNet/fetcher';
import { SOURCE_1, SOURCE_1_SHAPES } from './fontNet/sources';
import { fileByPath } from './fontNet/source';
import { normFamily } from './fontNet/normalise';

/** Where the placeholder is looked for: the first online source (fontNet/sources.ts) — its search page, its font pages
 *  and their direct file links. The walk itself is the generic one (fontNet/fetcher.ts). */
export const PLACEHOLDER_SOURCE = { origin: SOURCE_1.origin, search: (name: string): string => SOURCE_1.search(name, 1), page: SOURCE_1_SHAPES.page, file: SOURCE_1_SHAPES.file };
export const MAX_BYTES = 5 << 20;
export const RETRY_MS = 24 * 3600_000;
const STATE = 'kt.placeholderFont';

export type FetchResult = 'saved' | 'present' | 'notFound' | 'challenge' | 'wrongFont' | 'tooBig' | 'offline' | 'failed';
export interface PhState { status: 'present' | 'fetching' | 'failed' | 'none'; at?: number; why?: FetchResult }
export type Net = FontNet;
export { isChallenge };

let state: PhState = (() => { try { return JSON.parse(localStorage.getItem(STATE) ?? 'null') ?? { status: 'none' }; } catch { return { status: 'none' }; } })();
/** The status lines on screen (weakly: a closed sheet's line is let go), redrawn when the state changes. */
const watchers = new Set<WeakRef<HTMLElement>>(); let drawFn: ((el: HTMLElement) => void) | null = null;
export function watchStatus(el: HTMLElement, draw: (el: HTMLElement) => void): void { drawFn = draw; watchers.add(new WeakRef(el)); draw(el); }
const tellWatchers = (): void => { for (const r of [...watchers]) { const el = r.deref(); if (!el || !el.isConnected) { watchers.delete(r); continue; } drawFn?.(el); } };
const keepState = (s: PhState): void => { state = s; try { localStorage.setItem(STATE, JSON.stringify(s)); } catch { /* full */ } tellWatchers(); };
export const placeholderState = (): PhState => state;

/** A name as compared (fontNet/normalise.ts). */
const norm = normFamily;
/** The font page of the first result whose name is exactly the family (its link text, or its address's name). */
export const pickResult = (html: string, family: string, base = PLACEHOLDER_SOURCE.origin): string | null => SOURCE_1.pickResult(html, family, base);
/** The font page's direct link to its file, on the same site. */
export const pickFile = (html: string, base = PLACEHOLDER_SOURCE.origin): string | null => fileByPath(html, base, PLACEHOLDER_SOURCE.file);
/** A TrueType/OpenType file by its first bytes (not WOFF, not a zip, not a page). */
export const isFontFile = (b: Uint8Array): boolean => { const k = fileKind(b); return k === 'ttf' || k === 'otf'; };

/** The whole fetch, its steps only (tested alone): the file's bytes, or why not. */
export async function fetchFont(family: string, net: Net, familyNames: (b: Uint8Array) => string[], origin = PLACEHOLDER_SOURCE.origin): Promise<{ result: FetchResult; bytes?: Uint8Array; name?: string }> {
  // (The placeholder's own source, its file links limited to a font as before: no archive.)
  const def = { ...SOURCE_1, licence: undefined, pickFile: (html: string, base: string) => fileByPath(html, base, PLACEHOLDER_SOURCE.file) };
  const r = await fetchFrom(def, family, net, { familyNames, maxBytes: MAX_BYTES, origin });
  const f = r.files?.[0];
  if (r.result === 'saved' && f) return { result: 'saved', bytes: f.bytes, name: `${family.replace(/[^\w-]+/g, '-')}.${/\.otf$/i.test(f.name) ? 'otf' : 'ttf'}` };
  const map: Partial<Record<string, FetchResult>> = { unsupported: 'wrongFont', refused: 'failed', skippedLicence: 'failed', saved: 'failed' };
  return { result: map[r.result] ?? (r.result as FetchResult) };
}

/** The app's network for it (fontNet/appNet.ts). */
const appNet = async (): Promise<Net> => (await import('./fontNet/appNet')).appNet();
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
