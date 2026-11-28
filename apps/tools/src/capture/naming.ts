// Capture — the names of what a batch saves (pure). A pattern of tokens: {n} (the picture's number, zero-padded to
// the batch), {name} (the video file's name without its extension), {custom}, {show}, {ep}, {hh} {mm} {ss} (the
// picture's time) and {time} (the same as «12m34s», «1h02m34s» past an hour), {date}. Presets: «1, 2, 3…», «file name +
// number», «custom + number», each with the time or not. Every name made safe for every file system (no reserved
// names, no forbidden or control characters, no direction marks, no trailing dots or spaces, not too long) and never
// one already there: a clash gets « (2)», « (3)»…
export type NamePreset = 'number' | 'file' | 'custom';
export interface NamingOptions { preset: NamePreset; includeTime: boolean; custom: string; /** A pattern of one's own (overrides the preset when set). */ pattern?: string }
export interface NameContext { name: string; custom?: string; show?: string; ep?: string; date?: string }

export function presetPattern(p: NamePreset, withTime: boolean): string {
  const base = p === 'number' ? '{n}' : p === 'file' ? '{name} {n}' : '{custom} {n}'; return withTime ? `${base} {time}` : base;
}
export const patternOf = (o: NamingOptions): string => (o.pattern && o.pattern.trim() ? o.pattern : presetPattern(o.preset, o.includeTime));

const two = (n: number) => String(n).padStart(2, '0');
/** «12m34s», «1h02m34s» (a time in seconds). */
export function timeToken(t: number): string { const s = Math.max(0, Math.floor(t)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h ? `${h}h${two(m)}m${two(x)}s` : `${m}m${two(x)}s`; }

/** The show and episode read from a release's file name: «[Group] Show Name - 04 [1080p].mkv» → Show Name, 04. */
export function parseEpisode(file: string): { show: string; ep: string } {
  let b = file.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/_/g, ' ');
  b = b.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  const m = /^(.*?)(?:\s*[-–]\s*|\s+)(?:S\d+E|E|EP|Episode\s*|#)?(\d{1,4})(?:v\d)?(?:\s.*)?$/i.exec(b);
  return m && m[1].trim() ? { show: m[1].trim().replace(/\s*[-–]$/, ''), ep: m[2] } : { show: b, ep: '' };
}

// eslint-disable-next-line no-control-regex
const BAD = /[\\/:*?"<>|\u0000-\u001f\u007f]/g;
const BIDI = /[\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
const RESERVED = /^(con|prn|aux|nul|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3])$/i;
const utf8Len = (s: string) => new TextEncoder().encode(s).length;
/** A name part made safe on Windows, macOS, Linux and Android's storages. `max`: bytes in UTF-8. */
export function safePart(s: string, max = 180): string {
  let x = s.normalize('NFC').replace(BIDI, '').replace(BAD, ' ').replace(/\s+/g, ' ').trim();
  x = x.replace(/^[.\s]+/, '').replace(/[.\s]+$/, '');
  if (utf8Len(x) > max) { const cps = [...x]; while (cps.length && utf8Len(cps.join('')) > max) cps.pop(); x = cps.join('').replace(/[.\s]+$/, ''); }
  const stem = x.split('.')[0]; if (RESERVED.test(stem)) x = `_${x}`;
  return x;
}

/** One name, before the clash check: the pattern filled for picture `i` (0-based) of `count`, at time `t`. */
export function fillPattern(pattern: string, i: number, count: number, t: number, ctx: NameContext): string {
  const pad = Math.max(1, String(Math.max(1, count)).length); const s = Math.max(0, Math.floor(t));
  const map: Record<string, string> = { n: String(i + 1).padStart(pad, '0'), name: ctx.name.replace(/\.[^./\\]+$/, ''), custom: ctx.custom ?? '', show: ctx.show ?? '', ep: ctx.ep ?? '', hh: two(Math.floor(s / 3600)), mm: two(Math.floor((s % 3600) / 60)), ss: two(s % 60), time: timeToken(t), date: ctx.date ?? '' };
  return pattern.replace(/\{(n|name|custom|show|ep|hh|mm|ss|time|date)\}/gi, (_, k: string) => map[k.toLowerCase()] ?? '');
}

/** A name not among `taken` (compared without case, as Windows and Android's storages do): « (2)», « (3)»… added. */
export function unique(stem: string, ext: string, taken: Set<string>): string {
  const dot = ext ? `.${ext.replace(/^\./, '')}` : ''; let n = 1; let name = `${stem}${dot}`;
  while (taken.has(name.toLowerCase())) { n++; name = `${stem} (${n})${dot}`; }
  taken.add(name.toLowerCase()); return name;
}

/** The final names of a batch: one per time, safe, distinct from each other and from `existing`. */
export function batchNames(o: NamingOptions, times: number[], ext: string, ctx: NameContext, existing: Iterable<string> = []): string[] {
  const taken = new Set<string>([...existing].map((x) => x.toLowerCase())); const pat = patternOf(o); const c = { ...ctx, custom: ctx.custom ?? o.custom };
  return times.map((t, i) => {
    let stem = safePart(fillPattern(pat, i, times.length, t, c));
    // (Nothing left — an empty custom name, a pattern of symbols —: the number keeps the pictures apart.)
    if (!stem) stem = String(i + 1).padStart(String(times.length).length, '0');
    return unique(stem, ext, taken);
  });
}
/** The batch's folder: the episode file's name or a custom one; never one already there. */
export function folderName(mode: 'episode' | 'custom', file: string, custom: string, existing: Iterable<string> = []): string {
  const stem = safePart(mode === 'custom' && custom.trim() ? custom : file.replace(/\.[^./\\]+$/, '')) || 'Capture';
  return unique(stem, '', new Set([...existing].map((x) => x.toLowerCase())));
}
/** One picture of a batch named again (made anew at another time: swapped, nudged, added on the scene map): picture
 *  `i` of `count` at `t`, safe, apart from `existing`. */
export function oneName(o: NamingOptions, i: number, count: number, t: number, ext: string, ctx: NameContext, existing: Iterable<string> = []): string {
  const taken = new Set<string>([...existing].map((x) => x.toLowerCase())); const stem = safePart(fillPattern(patternOf(o), i, count, t, { ...ctx, custom: ctx.custom ?? o.custom })) || String(i + 1).padStart(String(count).length, '0');
  return unique(stem, ext, taken);
}
