// Subtitles for the player: SRT, WebVTT and plain ASS/SSA parsed into cues the player draws itself (so size,
// colour, position, delay and speed are the app's to set); full ASS rendered by JASSUB (libass in WASM), with
// the video's fonts. A file's encoding is sniffed (UTF-8, UTF-16, else a legacy code page:
// guessCodepage) unless the user picks one.
import { normLang } from './langPrefs';
export interface Cue { start: number; end: number; text: string; top?: boolean }
export type SubFormat = 'srt' | 'vtt' | 'ass' | 'unknown';

export function sniffFormat(name: string, text: string): SubFormat {
  if (/^﻿?WEBVTT/.test(text)) return 'vtt';
  if (/\[Script Info\]|\[V4\+? Styles\]|^Dialogue:/m.test(text)) return 'ass';
  if (/^\s*\d+\s*\r?\n\s*\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}\s*-->/m.test(text)) return 'srt';
  const ext = name.toLowerCase().split('.').pop(); return ext === 'ass' || ext === 'ssa' ? 'ass' : ext === 'vtt' ? 'vtt' : ext === 'srt' ? 'srt' : 'unknown';
}
export function decodeSubtitle(bytes: Uint8Array, codepage?: string): string {
  if (codepage) { try { return new TextDecoder(codepage).decode(bytes); } catch { /* unknown label */ } }
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { /* not UTF-8 */ }
  return new TextDecoder(guessCodepage(bytes)).decode(bytes);
}
/** The legacy code page of text that is not UTF-8, read from where its high bytes fall. Text whose only high bytes
 *  are 0x80–0x9F (quotes, dashes) is cp1252. Non-Latin text has its letters (0xA0 and up) beside each other, not
 *  inside ASCII words: Thai (cp874) uses 0xA1–0xBF a lot, Arabic/Persian (cp1256) has most in 0xC0–0xDF, Hebrew
 *  (cp1255) nearly all in 0xE0–0xFA, Cyrillic (cp1251) the rest (lower case 0xE0–0xFF with some capitals and я/ы/ь/ю).
 *  Latin text: cp1250 (Polish, Czech) when its own letters show (ą ł ś ź Ą Ł Ś Ź; ě with ř), else cp1252. */
export function guessCodepage(bytes: Uint8Array): string {
  const n = Math.min(bytes.length, 40000); let hi = 0, letters = 0, inWord = 0, a0 = 0, c0 = 0, e0 = 0, fb = 0, pl = 0, ec = 0, f8 = 0;
  const asciiLetter = (b: number | undefined) => b !== undefined && ((b >= 0x41 && b <= 0x5a) || (b >= 0x61 && b <= 0x7a));
  for (let i = 0; i < n; i++) {
    const b = bytes[i]; if (b < 0x80) continue; hi++;
    if (b >= 0xa0) { letters++; if (asciiLetter(bytes[i - 1]) || asciiLetter(bytes[i + 1])) inWord++; }
    if (b >= 0xa0 && b <= 0xbf) a0++; else if (b >= 0xc0 && b <= 0xdf) c0++; else if (b >= 0xe0 && b <= 0xfa) e0++; else if (b >= 0xfb) fb++;
    if (b === 0x8c || b === 0x8f || b === 0x9c || b === 0x9f || b === 0xa3 || b === 0xa5 || b === 0xb3 || b === 0xb9) pl++;
    if (b === 0xec) ec++; else if (b === 0xf8) f8++;
  }
  if (!letters) return 'windows-1252';
  if (inWord / letters > 0.5) return (pl >= 3 && pl / hi > 0.08) || (ec / hi > 0.03 && f8 / hi > 0.02) ? 'windows-1250' : 'windows-1252';
  if (a0 / hi > 0.15) return 'windows-874';
  if (c0 / hi > 0.35) return 'windows-1256';
  if (e0 / hi > 0.8 && (c0 + fb) / hi < 0.03) return 'windows-1255';
  return 'windows-1251';
}
const ts = (s: string): number => { const m = /(\d+):(\d{2}):(\d{2})[,.](\d{1,3})/.exec(s) ?? /(\d{1,2}):(\d{2})[,.](\d{1,3})/.exec(s); if (!m) return NaN; return m.length === 5 ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000 : Number(m[1]) * 60 + Number(m[2]) + Number(m[3].padEnd(3, '0')) / 1000; };
const clean = (s: string) => s.replace(/<\/?(?:b|i|u|font|c|v|ruby|rt|lang)[^>]*>/gi, (m) => (/^<\/?(b|i|u)>$/i.test(m) ? m.toLowerCase() : '')).replace(/\{\\[^}]*\}/g, '').replace(/\\N|\\n/g, '\n').replace(/\\h/g, ' ').trim();

/** ASS text without its vector drawings: what follows «\p1» (any \p above 0) up to «\p0» is shapes, not words. */
const noDrawing = (raw: string): string => { if (!/\\p[1-9]/.test(raw)) return raw; let out = '', draw = false; for (const part of raw.split(/(\{[^}]*\})/)) { if (part.startsWith('{')) { const m = [...part.matchAll(/\\p(\d+)/g)].pop(); if (m) draw = Number(m[1]) > 0; out += part; } else if (!draw) out += part; } return out; };
export function parseCues(text: string, fmt: SubFormat): Cue[] {
  text = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  if (fmt === 'ass') {
    const cues: Cue[] = []; let fmtCols: string[] | null = null;
    for (const line of text.split('\n')) {
      if (/^Format:/i.test(line) && /Start/i.test(line)) { fmtCols = line.slice(7).split(',').map((x) => x.trim().toLowerCase()); continue; }
      if (!/^Dialogue:/i.test(line)) continue;
      const cols = fmtCols ?? ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'];
      const parts = line.slice(9).split(','); if (parts.length < cols.length) continue;
      const rec: Record<string, string> = {}; cols.forEach((c, i) => { rec[c] = i === cols.length - 1 ? parts.slice(i).join(',') : parts[i].trim(); });
      const start = ts(rec.start), end = ts(rec.end); if (!(end > start)) continue;
      const raw = rec.text ?? ''; const top = /\{[^}]*\\an[789][^}]*\}/.test(raw) || /\{[^}]*\\a[5-7][^}]*\}/.test(raw);
      const t = clean(noDrawing(raw)); if (t) cues.push({ start, end, text: t, top });
    }
    return cues.sort((a, b) => a.start - b.start);
  }
  const blocks = text.split(/\n{2,}/); const cues: Cue[] = [];
  for (const b of blocks) {
    const lines = b.split('\n'); const ti = lines.findIndex((l) => l.includes('-->')); if (ti < 0) continue;
    const [a, z] = lines[ti].split('-->'); const start = ts(a), end = ts(z); if (!(end > start)) continue;
    const top = /line:\s*(?:[0-4]\d?%|[0-4])(?!\d)/.test(z); const t = clean(lines.slice(ti + 1).join('\n')); if (t) cues.push({ start, end, text: t, top });
  }
  return cues.sort((a, b) => a.start - b.start);
}
/** The cues on screen at `time` (binary search to the first that could be, then a short scan). */
export function cuesAt(cues: Cue[], time: number): Cue[] {
  let lo = 0, hi = cues.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (cues[mid].start <= time) lo = mid + 1; else hi = mid; }
  const out: Cue[] = []; for (let i = Math.max(0, lo - 40); i < lo; i++) if (cues[i].end > time && cues[i].start <= time) out.push(cues[i]);
  return out;
}
/** ASS text with the header's styles kept and the events shifted by `delay` seconds and stretched by `speed` (for export). */
export function shiftAss(text: string, delay: number, speed = 1): string {
  const f = (s: number) => { s = Math.max(0, s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60; return `${h}:${String(m).padStart(2, '0')}:${sec.toFixed(2).padStart(5, '0')}`; };
  return text.replace(/^(Dialogue:\s*[^,]*,)([^,]*),([^,]*),/gm, (_m, a: string, s: string, e: string) => `${a}${f(ts(s) * speed + delay)},${f(ts(e) * speed + delay)},`);
}
export function cuesToSrt(cues: Cue[]): string {
  const f = (s: number) => { s = Math.max(0, s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.floor(s % 60), ms = Math.round((s % 1) * 1000); return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')},${String(ms).padStart(3, '0')}`; };
  return cues.map((c, i) => `${i + 1}\n${f(c.start)} --> ${f(c.end)}\n${c.text}\n`).join('\n');
}

/* ---------- JASSUB (libass in WASM): dist/assets/jassub, copied there by scripts/build.mjs; loaded when first used ---------- */
export interface AssRenderer { setTrack(content: string): void; free(): void; setOffset(seconds: number): void; resize(): void; /** Drawn again now (paused: no new frame comes to draw it). */ redraw(): void }
type JassubInst = EventTarget & { setTrack(c: string): void; freeTrack(): void; destroy(): void; timeOffset: number; resize(): void; setCurrentTime(paused: boolean, time: number, rate?: number): void };
type JassubCtor = new (o: Record<string, unknown>) => JassubInst;
let jassub: Promise<JassubCtor | null> | null = null;
export function assAvailable(): Promise<boolean> { return loadJassub().then((c) => !!c); }
function loadJassub(): Promise<JassubCtor | null> {
  jassub ??= (async () => { try { const m = (await import(/* @vite-ignore */ new URL('assets/jassub/jassub.es.js', document.baseURI).href)) as { default: JassubCtor }; return m.default ?? null; } catch { jassub = null; return null; } })();
  return jassub;
}
/** The styled renderer on `canvas` over `video`, once its worker has read the subtitle; null when it cannot load
 *  (its files missing, no WebAssembly or workers, no answer in 15 s) — the caller then draws the lines as text. */
export async function createAssRenderer(video: HTMLVideoElement, canvas: HTMLCanvasElement, content: string, fonts: string[], extra: Record<string, string> = {}, fallback?: { name: string; url: string }): Promise<AssRenderer | null> {
  const J = await loadJassub(); if (!J) return null;
  const base = new URL('assets/jassub/', document.baseURI).href;
  let r: JassubInst;
  try {
    // (useLocalFonts off: a font the subtitle names is never fetched from the system behind the app's resolver.)
    r = new J({ video, canvas, subContent: content, workerUrl: `${base}jassub-worker.js`, wasmUrl: `${base}jassub-worker.wasm`, fonts, fallbackFont: fallback?.name ?? 'liberation sans', availableFonts: { 'liberation sans': `${base}default.woff2`, ...(fallback ? { [fallback.name]: fallback.url } : {}), ...extra }, prescaleFactor: 0.8, dropAllAnimations: false, useLocalFonts: false,
      // (Never drawn finer than the screen can show: the picture's height on this screen at its pixel ratio, at most twice.)
      maxRenderHeight: Math.round(Math.min(window.screen?.height || 1080, 2160) * Math.min(window.devicePixelRatio || 1, 2)) });
  } catch { return null; }
  const ready = await new Promise<boolean>((res) => { const to = setTimeout(() => res(false), 15000); r.addEventListener('ready', () => { clearTimeout(to); res(true); }, { once: true }); r.addEventListener('error', () => { clearTimeout(to); res(false); }, { once: true }); });
  if (!ready) { try { r.destroy(); } catch { /* gone */ } return null; }
  // (Paused, no frame comes to ask for a picture: the time handed over draws it — again once the fonts, read by the
  // worker in the background, are in.)
  const redraw = () => { if (video.paused) r.setCurrentTime(true, video.currentTime + r.timeOffset, video.playbackRate); };
  const later = [setTimeout(redraw, 400), setTimeout(redraw, 1500)]; redraw();
  return { setTrack: (c) => r.setTrack(c), free: () => { later.forEach(clearTimeout); r.destroy(); }, setOffset: (s) => { r.timeOffset = s; redraw(); }, resize: () => r.resize(), redraw };
}

const LANG3: Record<string, string> = { ara: 'ar', eng: 'en', jpn: 'ja', jap: 'ja', spa: 'es', fre: 'fr', fra: 'fr', ger: 'de', deu: 'de', por: 'pt', ita: 'it', rus: 'ru', chi: 'zh', zho: 'zh', chs: 'zh', cht: 'zh', kor: 'ko', ind: 'id', tur: 'tr', per: 'fa', fas: 'fa', hin: 'hi', vie: 'vi', tha: 'th', pol: 'pl', dut: 'nl', nld: 'nl', may: 'ms', msa: 'ms', urd: 'ur' };
const LANG_WORDS: [RegExp, string][] = [[/arabic|عربي/i, 'ar'], [/english/i, 'en'], [/japanese/i, 'ja'], [/spanish|español|latino/i, 'es'], [/french|français/i, 'fr'], [/german|deutsch/i, 'de'], [/portuguese|português|brazil/i, 'pt'], [/italian/i, 'it'], [/russian/i, 'ru'], [/chinese|简体|繁體/i, 'zh'], [/korean/i, 'ko'], [/indonesian/i, 'id'], [/turkish/i, 'tr'], [/persian|farsi/i, 'fa'], [/vietnamese/i, 'vi'], [/thai\b/i, 'th']];
/** A subtitle track's language: its own tag, else read from its name — «x.ar.srt», «x.eng.ass», «[Arabic]». */
export function langOfTrack(tr: { lang?: string; name: string }): string | undefined {
  // (The track's tag first — «ar», «ara», «ar-SA», «Arabic», «العربية» are one language: langPrefs.ts —, then its name.)
  const tag = (tr.lang ?? '').trim().toLowerCase(); if (tag && tag !== 'und') { const c = normLang(tag) ?? LANG3[tag.split(/[-_]/)[0]]; if (c) return c; if (/^[a-z]{2}$/.test(tag)) return tag; }
  for (const [re, l] of LANG_WORDS) if (re.test(tr.name)) return l;
  const parts = tr.name.toLowerCase().replace(/\.(srt|ass|ssa|vtt|sub|txt)$/, '').split(/[.\s_\[\]()-]+/).reverse();
  for (const p of parts.slice(0, 3)) { if (LANG3[p]) return LANG3[p]; if (/^[a-z]{2}$/.test(p) && ['ar', 'en', 'ja', 'es', 'fr', 'de', 'pt', 'it', 'ru', 'zh', 'ko', 'id', 'tr', 'fa', 'hi', 'vi', 'th', 'pl', 'nl', 'ms', 'ur'].includes(p)) return p; }
  return undefined;
}
