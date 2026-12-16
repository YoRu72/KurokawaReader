// Subtitles for the player: SRT, WebVTT and plain ASS/SSA parsed into cues the player draws itself (so size,
// colour, position, delay and speed are the app's to set); full ASS rendered by JASSUB (libass in WASM), with
// the video's fonts. A file's encoding is sniffed (a BOM, UTF-8, else a legacy code page: guessCodepage, checked
// against the track's language and each candidate's health — decodeSubtitleDetailed) unless the user picks one.
import { normLang } from './langPrefs';
export interface Cue { start: number; end: number; text: string; top?: boolean }
export type SubFormat = 'srt' | 'vtt' | 'ass' | 'unknown';

export function sniffFormat(name: string, text: string): SubFormat {
  if (/^﻿?WEBVTT/.test(text)) return 'vtt';
  if (/\[Script Info\]|\[V4\+? Styles\]|^Dialogue:/m.test(text)) return 'ass';
  if (/^\s*\d+\s*\r?\n\s*\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}\s*-->/m.test(text)) return 'srt';
  const ext = name.toLowerCase().split('.').pop(); return ext === 'ass' || ext === 'ssa' ? 'ass' : ext === 'vtt' ? 'vtt' : ext === 'srt' ? 'srt' : 'unknown';
}
export interface DecodeResult { text: string; encoding: string; health: number; healthy: boolean }
/** The text of a subtitle file: a BOM; UTF-8; the code page picked by hand («+page»: that page first, always); else the best of the legacy code pages
 *  that fit — the one its bytes look like (guessCodepage), the one its language usually has, Arabic's two —, each
 *  scored on how readable it comes out (the first wins a tie). */
export function decodeSubtitle(bytes: Uint8Array, codepage?: string, lang?: string): string { return decodeSubtitleDetailed(bytes, codepage, lang).text; }
export function decodeSubtitleDetailed(bytes: Uint8Array, codepage?: string, lang?: string): DecodeResult {
  const done = (text: string, encoding: string): DecodeResult => { const s = healthOf(text, encoding, lang, encoding.startsWith('utf')); return { text, encoding, health: s, healthy: s >= HEALTHY && !/\uFFFD/.test(text) }; };
  // (As mpv's sub-codepage: a page picked by hand is for files that are not UTF-8 — the pick is one setting kept for
  // every later file, and a UTF-8 one read through it comes out as mojibake —; «+page» forces it on every file.)
  const forced = codepage?.startsWith('+') ? codepage.slice(1) : '';
  if (forced) { try { return done(new TextDecoder(forced).decode(bytes), forced); } catch { /* unknown label */ } }
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return done(new TextDecoder('utf-16le').decode(bytes.subarray(2)), 'utf-16le');
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return done(new TextDecoder('utf-16be').decode(bytes.subarray(2)), 'utf-16be');
  try { return done(new TextDecoder('utf-8', { fatal: true }).decode(bytes), 'utf-8'); } catch { /* not UTF-8 */ }
  if (codepage && !forced) { try { return done(new TextDecoder(codepage).decode(bytes), codepage); } catch { /* unknown label */ } }
  const arabic = /^(ar|ara|arabic)(\b|[-_])/i.test(lang ?? '');
  const cands = [...new Set([guessCodepage(bytes), legacyCodepageFor(lang), ...(arabic ? ['windows-1256', 'iso-8859-6'] : [])].filter((x): x is string => !!x))];
  let best: DecodeResult | null = null; const seen: DecodeResult[] = [];
  for (const enc of cands) { let text: string; try { text = new TextDecoder(enc).decode(bytes); } catch { continue; } const health = healthOf(text, enc, lang, false); const r = { text, encoding: enc, health, healthy: health >= HEALTHY && !/\uFFFD/.test(text) }; seen.push(r); if (!best || health > best.health) best = r; }
  // (Arabic's two legacy code pages too close to tell apart: said to be doubtful rather than claimed readable.)
  const w = seen.find((x) => x.encoding === 'windows-1256'), iso = seen.find((x) => x.encoding === 'iso-8859-6');
  if (best && arabic && w && iso && w.text !== iso.text && Math.abs(w.health - iso.health) < 0.012) best = { ...best, healthy: false };
  return best ?? done(new TextDecoder('windows-1252').decode(bytes), 'windows-1252');
}
const HEALTHY = 0.72;
/** The code page a language's old subtitles were usually written in (a hint, not a rule). */
const LEGACY_BY_LANG: Record<string, string> = { ru: 'windows-1251', uk: 'windows-1251', bg: 'windows-1251', mk: 'windows-1251', be: 'windows-1251', 'sr-cyrl': 'windows-1251', sr: 'windows-1250', el: 'windows-1253', tr: 'windows-1254', he: 'windows-1255', pl: 'windows-1250', cs: 'windows-1250', sk: 'windows-1250', hu: 'windows-1250', ro: 'windows-1250', hr: 'windows-1250', sl: 'windows-1250', fa: 'windows-1256', ur: 'windows-1256', th: 'windows-874' };
export function legacyCodepageFor(lang: string | undefined): string | undefined {
  const l = (lang ?? '').trim().toLowerCase().replace(/_/g, '-'); if (!l) return undefined;
  return LEGACY_BY_LANG[l] ?? LEGACY_BY_LANG[normLang(l) ?? l.split('-')[0]];
}
const AR_WORDS = new Set(['أنا', 'أنت', 'إلى', 'الآن', 'التي', 'الذي', 'السلام', 'الله', 'في', 'كان', 'لا', 'لكن', 'لم', 'لن', 'ما', 'من', 'هذا', 'هذه', 'هو', 'هي', 'وهو', 'يا', 'سلام', 'عالم', 'العالم', 'بالعالم', 'مرحبا']);
const AR_SEQS = ['ال', 'لا', 'بال', 'وال', 'لل', 'من', 'في', 'على', 'إلى', 'أن', 'إن', 'ما', 'هو', 'هي', 'هذا', 'هذه', 'كان', 'مر', 'رح', 'حب', 'عا', 'عال', 'الم'];
/** How much decoded Arabic looks like real Arabic: common words, and the letter pairs common in it. */
function arabicPlausibility(text: string): number {
  const words = text.normalize('NFKC').replace(/[\u0610-\u061a\u0640\u064b-\u065f\u0670\u06d6-\u06ed]/g, '').match(/\p{Script=Arabic}{2,}/gu) ?? []; if (!words.length) return 0;
  const common = words.filter((w) => AR_WORDS.has(w)).length / words.length; const joined = words.join(' ');
  const hits = AR_SEQS.reduce((n, q) => n + joined.split(q).length - 1, 0);
  return common * 0.7 + Math.min(1, hits / Math.max(2, joined.length / 3)) * 0.3;
}
/** How readable a decoding came out, 0–1: printable share, no replacement or control characters, no mojibake, cue
 *  times found; for an Arabic track, Arabic letters and common words. */
function healthOf(text: string, enc: string, lang: string | undefined, utf: boolean): number {
  const sample = text.length > 200000 ? text.slice(0, 200000) : text; const chars = [...sample]; const content = chars.filter((c) => !/\s/u.test(c)); const den = Math.max(1, content.length);
  const ctrl = (c: string) => { const k = c.codePointAt(0) ?? 0; return c !== '\n' && c !== '\r' && c !== '\t' && (k < 0x20 || (k >= 0x7f && k <= 0x9f)); };
  const repl = (sample.match(/\uFFFD/g) ?? []).length; const controls = chars.filter(ctrl).length; const moji = (sample.match(/(?:Ã.|Â.|â.|Ø.|Ù.)/g) ?? []).length;
  const times = (sample.match(/\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}\s*-->/g) ?? []).length + (sample.match(/^Dialogue:[^\n]*,\d+:\d{2}:\d{2}\.\d{1,3},/gim) ?? []).length;
  const printable = content.filter((c) => c !== '\uFFFD' && !ctrl(c)).length / den;
  const letters = (sample.match(/\p{L}/gu) ?? []).length; const arabicRatio = (sample.match(/\p{Script=Arabic}/gu) ?? []).length / Math.max(1, letters);
  const arabicLang = /^(ar|ara|arabic)(\b|[-_])/i.test(lang ?? ''); const otherLang = !!lang?.trim() && !arabicLang;
  let s = 0.16 + printable * 0.64;
  if (repl) s -= 0.32 + Math.min(0.4, repl / den);
  s -= Math.min(0.5, (controls / Math.max(1, chars.length)) * 6); s -= Math.min(0.35, (moji / den) * 8);
  if (times) s += 0.06; if (utf) s += 0.08; if (enc === legacyCodepageFor(lang)) s += 0.04;
  if (otherLang && arabicRatio >= 0.25) s -= 0.08;
  if (arabicLang) {
    if (arabicRatio >= 0.25) s += 0.05; else if (letters >= 8) s -= 0.18;
    if (letters >= 8) s -= (1 - arabicRatio) * 0.08;
    s += arabicPlausibility(sample) * 0.08;
  }
  return Math.max(0, Math.min(1, s));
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
  // (\r\r\n: a Windows file converted twice — one line end, not a blank line between every line.)
  text = text.replace(/^﻿/, '').replace(/\r+\n?/g, '\n');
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
  // (Read line by line, as mpv does: a timing line starts a cue even with no blank line before it — the index just
  // above it dropped —, and a line of only spaces ends one like a blank line.)
  const cues: Cue[] = []; let cur: { start: number; end: number; top: boolean; lines: string[] } | null = null;
  const close = (c: typeof cur) => { if (c && c.end > c.start) { const t = clean(c.lines.join('\n')); if (t) cues.push({ start: c.start, end: c.end, text: t, top: c.top }); } };
  for (const l of text.split('\n')) {
    const ti = l.indexOf('-->'); const start = ti < 0 ? NaN : ts(l.slice(0, ti));
    if (!Number.isNaN(start)) {
      if (cur && /^\s*\d+\s*$/.test(cur.lines[cur.lines.length - 1] ?? '')) cur.lines.pop();
      close(cur); const z = l.slice(ti + 3).split('-->')[0]; cur = { start, end: ts(z), top: /line:\s*(?:[0-4]\d?%|[0-4])(?!\d)/.test(z), lines: [] }; continue;
    }
    if (!l.trim()) { close(cur); cur = null; } else cur?.lines.push(l);
  }
  close(cur);
  return cues.sort((a, b) => a.start - b.start);
}
/** Per cue list, the latest end among each cue and those before it: how far back a line still on screen can be. */
const maxEnds = new WeakMap<Cue[], Float64Array>();
/** The cues on screen at `time` (binary search to the first that could be, then back while an earlier one may
 *  still be on — a long title under many short karaoke lines too). */
export function cuesAt(cues: Cue[], time: number): Cue[] {
  let lo = 0, hi = cues.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (cues[mid].start <= time) lo = mid + 1; else hi = mid; }
  let m = maxEnds.get(cues); if (!m || m.length !== cues.length) { m = new Float64Array(cues.length); let x = -Infinity; cues.forEach((c, i) => { x = Math.max(x, c.end); m![i] = x; }); maxEnds.set(cues, m); }
  const out: Cue[] = []; for (let i = lo - 1; i >= 0 && m[i] > time; i--) if (cues[i].end > time && cues[i].start <= time) out.push(cues[i]);
  return out.reverse();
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
export interface AssRenderer { setTrack(content: string): void; free(): void; setOffset(seconds: number): void; resize(): void; /** Drawn again now (paused: no new frame comes to draw it). */ redraw(): void;
  /** The track's styles as libass holds them (name and index; assStyle.ts patches them). */ styles(): Promise<{ Name: string; [k: string]: unknown }[]>;
  /** A style's fields changed in place — no re-reading of the file —, drawn again. */ setStyle(index: number, fields: Record<string, unknown>): void }
type JassubInst = EventTarget & { setTrack(c: string): void; freeTrack(): void; destroy(): void; timeOffset: number; resize(): void; setCurrentTime(paused: boolean, time: number, rate?: number): void; getStyles(cb: (e: unknown, s: { Name: string }[]) => void): void; _fetchFromWorker?(m: { target: string }, cb: (e: unknown, d?: { styles?: { Name: string }[] }) => void): void; setStyle(s: Record<string, unknown>, i: number): void };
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
  // (Each line in the direction of its first strong letter — runAss.ts autoBaseDir.)
  const { autoBaseDir } = await import('./runAss'); content = autoBaseDir(content);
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
  return { setTrack: (c) => r.setTrack(autoBaseDir(c)), free: () => { later.forEach(clearTimeout); r.destroy(); }, setOffset: (s) => { r.timeOffset = s; redraw(); }, resize: () => r.resize(), redraw,
    // (Asked through JASSUB's own fetch, not getStyles: getStyles reads `.styles` off an answer that a renderer freed
    // meanwhile — the track reopened by «Use my style» — or a timed-out worker never gives, and throws on the page.)
    styles: () => new Promise((res) => { const to = setTimeout(() => res([]), 4000); const done = (_e: unknown, d?: { styles?: { Name: string }[] }) => { clearTimeout(to); res(d?.styles ?? []); };
      try { if (r._fetchFromWorker) r._fetchFromWorker({ target: 'getStyles' }, done); else r.getStyles((e, st) => done(e, { styles: st })); } catch { clearTimeout(to); res([]); } }),
    setStyle: (i, f) => { try { r.setStyle(f, i); } catch { /* gone */ } redraw(); } };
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
