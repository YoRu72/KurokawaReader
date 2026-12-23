// The file name a video will really get, before it is fetched: yt-dlp's own filling-in of the pattern the app writes
// (videoArgs.ts, videoNames.ts), its way with signs no disk takes («/» → «⧸», «?» → «？») and its cuts by bytes. And the
// pieces a pattern is tapped together from. Pure; tests/videopreview.cjs compares it with names yt-dlp itself gave.

export interface NameFacts { id?: string; title?: string; uploader?: string; channel?: string; upload_date?: string; height?: number; ext?: string; extractor_key?: string; duration?: number; playlist_title?: string; playlist_index?: number; section_title?: string; section_number?: number }

/** yt-dlp's sanitize_filename, as it is on a phone, on Linux and on Windows alike. */
export function cleanName(v: string): string {
  if (v === '') return '';
  let s = v.replace(/[0-9]+(?::[0-9]+)+/g, (m) => m.replace(/:/g, '_'));
  s = [...s].map((c) => (c === '\n' ? '\0 ' : c === '/' ? '\u29f8' : c === '\\' ? '\u29f9' : '"*:<>?|'.includes(c) ? String.fromCharCode(c.charCodeAt(0) + 0xfee0) : c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? '' : c)).join('');
  s = s.replace(/(\0.)(?:(?=\1)..)+/g, '$1').replace(/^\0.(?:\0.|[ _-])*|(?:\0.|[ _-])*\0.$/g, '');
  return s.replace(/\0/g, '') || '_';
}
const day = (v: unknown, f: string): string | null => { const m = /^(\d{4})(\d\d)(\d\d)$/.exec(String(v ?? '')); return m ? f.replace(/%Y/g, m[1]).replace(/%m/g, m[2]).replace(/%d/g, m[3]).replace(/%y/g, m[1].slice(2)) : null; };
/** One pattern filled in with what the page said (the forms the app writes and lets a reader write). */
export function fillName(tpl: string, facts: NameFacts): string {
  const info = { ...facts, fulltitle: facts.title } as Record<string, string | number | undefined>;
  const out = tpl.replace(/%%|%\(([^()]*)\)([-#+ 0]*)(\d*)(?:\.(\d+))?([sdiBlqSUDhj])/g, (all: string, key: string | undefined, flags = '', width = '', prec: string | undefined, conv = 's') => {
    if (all === '%%' || key === undefined) return '%';
    const m = /^([\w.]+(?:,[\w.]+)*)(?:\.:(\d+)|:(\d+))?(?:>([^|&]*))?(?:&([^|]*))?(?:\|(.*))?$/.exec(key); if (!m) return 'NA';
    let v: string | number | undefined; for (const k of m[1].split(',')) { const [name, cut] = k.split('.'); const x = info[name]; if (x !== undefined && x !== null) { v = cut === undefined ? x : x; break; } }
    if (v !== undefined && m[4] !== undefined) v = day(v, m[4]) ?? undefined; if (v !== undefined && m[2]) v = [...String(v)].slice(0, Number(m[2])).join('');
    if (v !== undefined && m[5] !== undefined) v = m[5].replace(/\{\}/g, String(v)); if (v === undefined) return m[6] !== undefined ? cleanName(m[6]) : 'NA';
    if (/[di]/.test(conv)) { const n = Math.trunc(Number(v)); return Number.isFinite(n) ? String(n).padStart(Number(width || 0), flags.includes('0') ? '0' : ' ') : 'NA'; }
    if (conv === 'B') { const enc = new TextEncoder().encode(String(v)); const n = prec === undefined ? enc.length : Number(prec); v = enc.length <= n ? String(v) : whole(String(v), n); }
    else if (prec !== undefined) v = [...String(v)].slice(0, Number(prec)).join('');
    return cleanName(String(v));
  });
  return out;
}
/** Cut to `n` bytes, letters whole, its last sign whatever it is (yt-dlp drops only a broken letter). */
const whole = (s: string, n: number): string => { let out = ''; let k = 0; const e = new TextEncoder(); for (const c of s) { k += e.encode(c).length; if (k > n) break; out += c; } return out; };
/** The name (and its folder, if any) a list of arguments gives: what stands after its `-o`, filled in. */
export function nameOf(args: string[], facts: NameFacts): string { const i = args.findIndex((a, n) => a === '-o' && !/^(chapter|thumbnail):/.test(args[n + 1] ?? '')); return i < 0 ? '' : fillName(args[i + 1], facts); }

/* ---------- a pattern tapped together ---------- */
export type PieceKey = 'title' | 'channel' | 'date' | 'number' | 'list' | 'site' | 'quality' | 'id';
/** Each as yt-dlp writes it; a fact the page does not give leaves nothing behind where it can. */
const TPL: Record<PieceKey, string> = { title: '%(title)s', channel: '%(channel,uploader|)s', date: '%(upload_date>%Y-%m-%d|)s', number: '%(playlist_index)02d', list: '%(playlist_title)s', site: '%(extractor_key)s', quality: '%(height&{}p|)s', id: '%(id)s' };
export const PIECES = Object.keys(TPL) as PieceKey[];
export const patternOf = (ps: PieceKey[]): string => ps.map((p) => (p === 'id' && ps.length > 1 ? `[${TPL.id}]` : TPL[p])).join(' - ').replace(/ - \[%\(id\)s\]/g, ' [%(id)s]').replace(/\[%\(id\)s\] - /g, '[%(id)s] ');
/** The pieces a pattern was tapped together from; null for one written by hand. */
export function piecesIn(pattern: string): PieceKey[] | null {
  const found = PIECES.map((p) => ({ p, at: pattern.indexOf(TPL[p]) })).filter((x) => x.at >= 0).sort((a, b) => a.at - b.at).map((x) => x.p); return found.length && patternOf(found) === pattern ? found : null;
}
