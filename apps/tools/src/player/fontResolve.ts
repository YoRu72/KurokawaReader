// One font resolver for every subtitle drawer (the page's styled renderer, plain subtitles, the phone's mpv, a
// computer's outside mpv, saved frames, clips and GIFs, Capture): for each font NAME a subtitle asks for, the first
// place that has it, in this order — the video file's own fonts (its attachments), fonts beside the subtitle or the
// video (a «fonts»/«attachments» folder, a pack's or a torrent's), the reader's font folder (and the fonts added to
// the app), the computer's installed fonts, the fonts the app ships — else the DEFAULT font, and the name reported as
// missing. Matching is exact on a font's family, full or PostScript name (any case): never «the closest» font a
// browser or a system would guess. Pure: the places are read elsewhere (fontSources.ts) and handed in. Tested alone.

/** The app's own Arabic subtitle font, Uthman Taha Naskh (src/assets/fonts/UthmanTN1.woff2): only the stopgap while
 *  the main one (PLACEHOLDER_AR) is not on the device — offline, its fetch failed, removed by hand or its switch off. */
export const UTHMAN_SUB_FONT = 'KFGQPC Uthman Taha Naskh';
/** Its name as the user reads it (the family name's «KFGQPC» prefix left out). */
export const UTHMAN_LABEL = 'Uthman Taha Naskh';
/** A family as the user reads it. */
export const fontLabel = (fam: string): string => (fam.trim().toLowerCase() === UTHMAN_SUB_FONT.toLowerCase() ? UTHMAN_LABEL : fam);
/** The MAIN Arabic subtitle font: Bahij Nassim — never shipped with the app (its licence does not allow it), fetched
 *  once on the device (placeholderFont.ts) or found there (the user's folder, the app's fonts, a video's attachments). */
export const PLACEHOLDER_AR: readonly string[] = ['Bahij Nassim'];
/** The player's default subtitle font in force (a live binding): Bahij Nassim when the device has it, else Uthman.
 *  Set by subFont.ts refreshPlaceholder. */
export let DEFAULT_SUB_FONT: string = UTHMAN_SUB_FONT;
export const setDefaultSubFont = (f: string): void => { DEFAULT_SUB_FONT = f || UTHMAN_SUB_FONT; };
/** The main family among the names present (any case), else the app's Uthman; Uthman too when the user turned it off. */
export function placeholderFamily(present: Iterable<string>, wanted: readonly string[] = PLACEHOLDER_AR, on = true): string {
  if (!on) return UTHMAN_SUB_FONT;
  const have = new Set([...present].map((x) => x.trim().toLowerCase()));
  return wanted.find((w) => have.has(w.toLowerCase())) ?? UTHMAN_SUB_FONT;
}
/** Where a font came from, in the order they are asked. */
export type FontKind = 'file' | 'beside' | 'folder' | 'computer' | 'bundled';
export const FONT_ORDER: FontKind[] = ['file', 'beside', 'folder', 'computer', 'bundled'];
/** One font file of a place: its names (family, full, PostScript…), where to read it (a path or an address) and its size. */
export interface FontFile { names: string[]; ref: string; kind: FontKind; size?: number }
/** `chosen`: the font the user chose for this name (another family's); `like`: a look-alike the app draws while the font
 *  itself is nowhere (fontNet/choices.ts, like.ts). Both are drawn from copies under the name asked. */
export interface FontPick { kind: FontKind; refs: string[]; chosen?: string; like?: string }
export interface FontReport {
  /** Each asked name (lower case) → the place it was found and its files (the regular face first). */
  found: Record<string, FontPick>;
  /** The names found nowhere (as the subtitle writes them): drawn in the default font. */
  missing: string[];
  /** How many of the asked names came from each place. */
  counts: Record<FontKind, number>;
  /** (0.26.7) Every asked name once, as the subtitle writes it, in order (for the «Details» list). */
  asked?: string[];
}

/** A font name as a subtitle writes it, made comparable: a vertical «@» dropped, spaces trimmed, any case. */
export const normName = (n: string): string => n.trim().replace(/^@/, '').trim().toLowerCase();
/** A face's weight/slant guessed from its names (for the regular face first within a family). */
const styleRank = (names: string[]): number => { const s = names.join(' ').toLowerCase(); return (/\b(bold|black|heavy|semibold|demibold)\b/.test(s) ? 1 : 0) + (/\b(italic|oblique)\b/.test(s) ? 2 : 0); };

/** The fonts for these names from these files (in FONT_ORDER: the first place that has a name wins). */
export function resolveFonts(wanted: string[], files: FontFile[]): FontReport {
  const counts: Record<FontKind, number> = { file: 0, beside: 0, folder: 0, computer: 0, bundled: 0 };
  const found: Record<string, FontPick> = {}; const missing: string[] = []; const seen = new Set<string>(); const asked: string[] = [];
  // (Each name's files by place, built once.)
  const byName = new Map<string, Map<FontKind, FontFile[]>>();
  for (const f of files) for (const n of new Set(f.names.map(normName))) { if (!n) continue; let m = byName.get(n); if (!m) byName.set(n, (m = new Map())); const l = m.get(f.kind) ?? []; if (!l.some((x) => x.ref === f.ref)) l.push(f); m.set(f.kind, l); }
  for (const w of wanted) {
    const k = normName(w); if (!k || seen.has(k)) continue; seen.add(k); asked.push(w.trim().replace(/^@/, '').trim());
    const m = byName.get(k); const kind = m ? FONT_ORDER.find((x) => m.has(x)) : undefined;
    if (!m || !kind) { missing.push(w.trim().replace(/^@/, '')); continue; }
    const refs = [...m.get(kind)!].sort((a, b) => styleRank(a.names) - styleRank(b.names)).map((x) => x.ref);
    found[k] = { kind, refs }; counts[kind]++;
  }
  return { found, missing, counts, asked };
}

/** The names drawn in a look-alike, as the subtitle writes them. */
export const likesOf = (r: FontReport): string[] => Object.entries(r.found).filter(([, p]) => p.like).map(([k]) => (r.asked ?? []).find((x) => normName(x) === k) ?? k);
/** The fonts line of the subtitle sheet, from its parts (the words come from the caller's strings). */
export function reportParts(r: FontReport): { kind: FontKind | 'missing'; n: number; names?: string[] }[] {
  const out: { kind: FontKind | 'missing'; n: number; names?: string[] }[] = [];
  for (const k of FONT_ORDER) if (r.counts[k]) out.push({ kind: k, n: r.counts[k] });
  const lost = [...r.missing, ...likesOf(r)]; if (lost.length) out.push({ kind: 'missing', n: lost.length, names: lost });
  return out;
}

/** (0.26.7) The «Fonts for this subtitle» rows: each asked name, where it was found (a fonts-folder hit split into the
 *  fonts added to the app and the folder), or missing (the default drawn instead, or `like` a look-alike). `chosen`: the font the user chose for the name. */
export type FontPlace = 'file' | 'beside' | 'app' | 'folder' | 'computer' | 'bundled' | 'missing';
export function fontRowsOf(r: FontReport): { name: string; place: FontPlace; chosen?: string; like?: string }[] {
  return (r.asked ?? [...Object.keys(r.found), ...r.missing]).map((name) => {
    const p = r.found[normName(name)]; if (!p) return { name, place: 'missing' as FontPlace }; if (p.like) return { name, place: 'missing' as FontPlace, like: p.like };
    const place: FontPlace = p.kind === 'folder' && p.refs.every((x) => x.startsWith('db:')) ? 'app' : p.kind;
    return { name, place, ...(p.chosen ? { chosen: p.chosen } : {}) };
  });
}
/** «N found of M used». */
export const foundOf = (r: FontReport): { found: number; used: number } => { const rows = fontRowsOf(r); return { found: rows.filter((x) => x.place !== 'missing').length, used: rows.length }; };
