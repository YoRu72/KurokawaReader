// How pages are read: the reader's settings (each profile's own) and what is remembered of one work. Plain values, checked
// when they are read; what a mode asks of the viewer is worked out here (optionsOf), so that the screens only draw it.
import { pk } from '../library/profiles';
import { setItemWithRecovery } from '../storage/recovery';
import { isStrip, type Mode, type ViewerOptions } from '../../../../shared/comic-ts/viewer';
import { choicesFor, choose } from './library';
import type { Lang, Work } from './types';

export type Turn = 'free' | 'portrait' | 'landscape' | 'portrait-lock' | 'landscape-lock' | 'portrait-reverse' | 'landscape-reverse';
export const TURNS: readonly Turn[] = ['free', 'portrait', 'landscape', 'portrait-lock', 'landscape-lock', 'portrait-reverse', 'landscape-reverse'];
export const MODES: readonly Mode[] = [2, 1, 3, 4, 5];
export const BLENDS = ['normal', 'multiply', 'screen', 'overlay', 'lighten', 'darken'] as const;

/** `number`s keep to [least, most]; a list's first value is the usual one. */
const NUMBERS = { padding: [0, 25, 0], stripMax: [0, 2400, 900], gap: [4, 64, 16], railHeight: [40, 100, 65], brightness: [-75, 100, 0], tintR: [0, 255, 0], tintG: [0, 255, 0], tintB: [0, 255, 0], tintA: [0, 255, 0], autoSpeed: [1, 30, 8], flashMs: [100, 1500, 100], flashEvery: [1, 10, 1], zoomMs: [0, 1000, 500], zones: [0, 5, 0], zonesStrip: [0, 5, 0], zonesWas: [0, 5, 0], zonesStripWas: [0, 5, 0], mode: [0, 5, 0] } as const;
const SWITCHES = {
  // what is common
  crop: false, cropStrip: false, volume: false, volumeSwap: false, awake: false, transitions: true, number: true, longPress: true,
  // pages
  navPan: true, landscapeZoom: true, tapZoom: true, stripZoom: true, noZoomOut: false,
  split: false, splitInvert: false, rotate: false, rotateInvert: false, splitStrip: false, splitInvertStrip: false, rotateStrip: false, rotateInvertStrip: false,
  // going on
  between: true, aheadWifi: true, skipRead: false, skipOut: true,
  // the screen
  showMode: true, full: true, cutout: true, flash: false, folders: false,
  /** The tap zones were shown once. */
  hinted: false,
  // the colour
  bright: false, tint: false, grey: false, invertColours: false,
} as const;
const LISTS = {
  scale: ['fit', 'stretch', 'width', 'height', 'original', 'smart'], zoomStart: ['auto', 'left', 'right', 'center'], dual: ['never', 'always', 'wide'],
  invert: ['none', 'h', 'v', 'both'], invertStrip: ['none', 'h', 'v', 'both'], background: ['black', 'grey', 'white', 'auto'], rail: ['foot', 'left', 'right'],
  turn: TURNS, tintBlend: BLENDS, flashColour: ['black', 'white', 'both'],
} as const;
type Lists = { -readonly [K in keyof typeof LISTS]: (typeof LISTS)[K][number] };
export type ReaderPrefs = { -readonly [K in keyof typeof NUMBERS]: number } & { -readonly [K in keyof typeof SWITCHES]: boolean } & Lists;
const KEY = 'kt.manga.reader' as const;

export function cleanReader(x: unknown): ReaderPrefs {
  const v = (x && typeof x === 'object' && !Array.isArray(x) ? x : {}) as Record<string, unknown>, out: Record<string, unknown> = {};
  for (const [k, [min, max, usual]] of Object.entries(NUMBERS)) { const n = v[k]; out[k] = typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : usual; }
  for (const [k, usual] of Object.entries(SWITCHES)) out[k] = typeof v[k] === 'boolean' ? v[k] : usual;
  for (const [k, l] of Object.entries(LISTS)) out[k] = (l as readonly unknown[]).includes(v[k]) ? v[k] : l[0];
  // (Two pages side by side are a computer's usual way; on a phone laid on its side they would be too small to read.)
  if (!(LISTS.dual as readonly unknown[]).includes(v.dual)) out.dual = typeof document !== 'undefined' && document.documentElement.classList.contains('pc') ? 'wide' : 'never'; return out as ReaderPrefs;
}
let now: ReaderPrefs | null = null; const subs = new Set<(p: ReaderPrefs, patch: Partial<ReaderPrefs>) => void>();
export function readerPrefs(): ReaderPrefs { if (!now) { let v: unknown = null; try { v = JSON.parse(localStorage.getItem(pk(KEY)) ?? 'null'); } catch { /* the usual ones */ } now = cleanReader(v); } return now; }
/** Only what differs from the usual is kept. */
export function setReaderPrefs(patch: Partial<ReaderPrefs>): ReaderPrefs {
  now = cleanReader({ ...readerPrefs(), ...patch }); const usual = cleanReader(null) as Record<string, unknown>; setItemWithRecovery(pk(KEY), JSON.stringify(Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== usual[k])))); for (const f of [...subs]) f(now, patch); return now;
}
export function onReaderPrefs(f: (p: ReaderPrefs, patch: Partial<ReaderPrefs>) => void): () => void { subs.add(f); return () => { subs.delete(f); }; }
/** Whether a tap on a part of the screen turns the page (zones «off» is number 5), one page per screen or in a strip. Turned off and on
 *  again, the zones are those used before. */
export const tapping = (strip = false, p = readerPrefs()): boolean => (strip ? p.zonesStrip : p.zones) !== 5;
export function setTapping(on: boolean, ...of: boolean[]): void {
  const p = readerPrefs(), to: Partial<ReaderPrefs> = {};
  // (Both at once: one that was off before the switch stays off when it is turned on again — but the one looked at turns.)
  for (const strip of of) { const z = strip ? 'zonesStrip' as const : 'zones' as const, was = `${z}Was` as const; if (!on) { to[was] = p[z]; to[z] = 5; } else if (!tapping(strip, p)) to[z] = p[was] === 5 && strip === of[0] ? 0 : p[was]; }
  if (Object.keys(to).length) setReaderPrefs(to);
}
export const usualReader = (): ReaderPrefs => cleanReader(null);
/** (Another profile, a backup brought in: read again.) */
export const forgetReaderPrefs = (): void => { now = null; };

/** Of one work: its own mode, how two pages are paired, how the screen is held, and whether reading goes on in another
 *  language when his is missing. */
export interface Own { mode?: number; shift?: boolean; turn?: Turn; goOn?: Lang }
export const ownOf = (w: Work): Own => (choicesFor(w).readerPrefs ?? {}) as Own;
export function setOwn(w: Work, patch: Partial<Own>): Own {
  const next: Own = { ...ownOf(w), ...patch }; for (const k of Object.keys(next) as (keyof Own)[]) if (next[k] === undefined || next[k] === false || next[k] === 0 || next[k] === 'free') delete next[k];
  choose(w, { readerPrefs: Object.keys(next).length ? next : undefined }); return next;
}
/** Where a work comes from says how it is read: a strip downwards, from right to left, or from left to right. */
export function modeByOrigin(w: Pick<Work, 'origin' | 'longStrip'>): Mode {
  if (w.longStrip) return 4; const o = (w.origin ?? 'ja').toLowerCase(); if (o.startsWith('ko')) return 4;
  if (o === 'zh-hk' || o === 'zh-tw' || o.startsWith('zh-hant')) return 2; return o.startsWith('ja') || o === 'jp' || o === 'und' ? 2 : 1;
}
const isMode = (m: number | undefined): m is Mode => !!m && m >= 1 && m <= 5;
export const modeFor = (w: Work, p: ReaderPrefs = readerPrefs()): Mode => { const own = ownOf(w).mode; return isMode(own) ? own : isMode(p.mode) ? p.mode : modeByOrigin(w); };
/** Nothing was chosen and the pages are narrow slices of one strip: read as one. */
export function looksLikeStrip(sizes: readonly { w: number; h: number }[]): boolean {
  if (sizes.length < 3) return false; const tall = sizes.filter((s) => s.h / s.w >= 2).length; return tall * 2 > sizes.length;
}

export function optionsOf(mode: Mode, p: ReaderPrefs, own: Own = {}): ViewerOptions {
  const strip = isStrip(mode);
  return {
    transitions: p.transitions, scale: p.scale, zoomStart: p.zoomStart, navPan: p.navPan, landscapeZoom: p.landscapeZoom, stripZoom: p.stripZoom, tapZoom: p.tapZoom, zoomMs: p.zoomMs,
    zones: (strip ? p.zonesStrip : p.zones) as ViewerOptions['zones'], invert: strip ? p.invertStrip : p.invert,
    split: strip ? p.splitStrip : p.split, splitInvert: strip ? p.splitInvertStrip : p.splitInvert, rotate: strip ? p.rotateStrip : p.rotate, rotateInvert: strip ? p.rotateInvertStrip : p.rotateInvert,
    dual: p.dual, shift: own.shift === true, crop: strip ? p.cropStrip : p.crop, auto: p.background === 'auto', padding: p.padding, stripMax: p.stripMax, gap: p.gap, noZoomOut: p.noZoomOut, longPress: p.longPress,
  };
}
/** The mirrors of the pages' settings and the strip's: which one a mode uses. */
export const cropKey = (m: Mode): 'crop' | 'cropStrip' => (isStrip(m) ? 'cropStrip' : 'crop');
