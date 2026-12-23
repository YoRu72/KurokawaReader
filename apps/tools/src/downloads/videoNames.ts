// A video file's name kept short enough to be written. A phone's file systems take 255 BYTES for one name, and Arabic,
// Chinese and Japanese letters are two to three bytes each: a long title made a name no disk takes, and the download
// failed at its first write. One budget for the whole name (its pieces share it), with room left for what yt-dlp adds
// while it works («.f616.webm.part-Frag120.part») and for the signs it swaps for wider ones («?» → «？»).
// Pure, and small: src/downloads/videoArgs.ts writes every name through here (tests/videonames.cjs).

/** The most one name takes (without its ending), and a list's folder. */
export const NAME_BYTES = 200; export const FOLDER_BYTES = 120;
const enc = new TextEncoder();
export const byteLength = (s: string): number => enc.encode(s).length;
/** A text cut to `max` bytes, never in the middle of a letter, no space or full stop left at its end. */
export function cutBytes(s: string, max: number): string {
  if (byteLength(s) <= max) return s;
  let out = ''; let n = 0; for (const ch of s) { const b = byteLength(ch); if (n + b > max) break; out += ch; n += b; }
  return out.replace(/[\s.]+$/, '');
}

/** Short facts are left as they are (counted at 5 or 16 bytes); names and ids want this much at most, titles all there is. */
const ALL = 1000;
const SHORT = /^(ext|duration|duration_string|epoch|width|height|fps|tbr|abr|vbr|asr|resolution|vcodec|acodec|language|age_limit|view_count|like_count|n_entries|autonumber|(playlist|video)_autonumber|\w+_(date|index|number|timestamp|count)|timestamp|release_year|is_live|was_live|live_status|availability|start_time|end_time|section_(start|end))$/;
const TITLES = /^(title|fulltitle|alt_title|description|track|episode|chapter|section_title|playlist|playlist_title|series|album)$/;
type Piece = { lit: string } | { name: string; expr: string; flags: string; prec: number | null; conv: string; raw: string; fact: number; want: number };
const TOKEN = /%\(([^()]*)\)([-#+ 0]*\d*)(?:\.(\d+))?([sdiBlqSUDhjcrafeg])/g;

function pieces(tpl: string): Piece[] {
  const out: Piece[] = []; let at = 0;
  const lit = (s: string) => { if (s) out.push({ lit: s }); };
  for (const m of tpl.matchAll(TOKEN)) {
    if (m.index! > 0 && /(^|[^%])(%%)*%$/.test(tpl.slice(0, m.index!))) continue;   // (an escaped «%%(…)»: plain text)
    lit(tpl.slice(at, m.index)); at = m.index! + m[0].length;
    const name = /^[\w.]+/.exec(m[1])?.[0] ?? ''; const num = /[dieafg]/.test(m[4]); const dated = m[1].includes('>');
    const fact = num ? 5 : dated || SHORT.test(name) ? 16 : 0; const want = TITLES.test(name) ? ALL : name === 'id' || name === 'display_id' ? 32 : 40;
    out.push({ name, expr: m[1], flags: m[2], prec: m[3] === undefined ? null : Number(m[3]), conv: m[4], raw: m[0], fact, want });
  }
  lit(tpl.slice(at)); return out;
}
const isLit = (p: Piece): p is { lit: string } => 'lit' in p;
const plain = (s: string): number => byteLength(s.replace(/%%/g, '%'));
/** Literal text cut to bytes with its doubled «%» kept whole. */
const cutLit = (s: string, max: number): string => { const v = cutBytes(s.replace(/%%/g, '\u0001'), max); return v.replace(/\u0001/g, '%%'); };

/** One field written so that it cannot take more than `n` bytes (a limit in LETTERS the reader wrote is kept beside it). */
function capped(p: Exclude<Piece, { lit: string }>, n: number): string {
  if (p.conv === 'B') return `%(${p.expr})${p.flags}.${Math.min(p.prec ?? n, n)}B`;
  if (p.conv !== 's') return `%(${p.expr})${p.flags}.${Math.min(p.prec ?? 999, Math.max(1, Math.floor(n / 3)))}${p.conv}`;   // (lists, quotes: yt-dlp cuts those by letters only)
  if (p.prec !== null && p.prec * 3 <= n) return p.raw;
  const rest = p.expr.slice(p.name.length);
  return `%(${p.name}${p.prec !== null && !rest.startsWith('.') ? `.:${p.prec}` : ''}${rest})${p.flags}.${n}B`;
}
/** One name (no «/» in it) whose pieces together stay within `max` bytes, whatever the page's texts are. */
function fitName(tpl: string, max: number): string {
  const ps = pieces(tpl); const cut = ps.filter((p): p is Exclude<Piece, { lit: string }> => !isLit(p) && p.fact === 0);
  // Numbers, dates and other short facts are counted and left alone; plain text the reader wrote has at most half beside a field.
  const facts = ps.reduce((n, p) => n + (isLit(p) ? 0 : p.fact), 0); const text = ps.reduce((n, p) => n + (isLit(p) ? plain(p.lit) : 0), 0);
  let lits = Math.min(text, Math.max(0, max - facts), cut.length ? Math.floor(max / 2) : max); let left = max - facts - lits;
  // Then the fields, the smallest wish first: an id and an uploader take what they need, the title has the rest.
  const titled = cut.some((p) => p.want === ALL); const share = new Map<Piece, number>(); const wish = (p: { want: number }) => (titled ? p.want : ALL);
  [...cut].sort((a, b) => wish(a) - wish(b)).forEach((p, i, a) => { const n = Math.max(6, Math.min(wish(p), Math.floor(left / (a.length - i)))); share.set(p, n); left -= n; });
  return ps.map((p) => {
    if (isLit(p)) { const n = plain(p.lit); const v = n <= lits ? p.lit : cutLit(p.lit, lits); lits = Math.max(0, lits - n); return v; }
    return share.has(p) ? capped(p, share.get(p)!) : p.raw;
  }).join('');
}
/** A whole pattern — a list's folder and the name in it — fitted: the page's title, uploader, id and list title are cut
 *  by bytes where yt-dlp fills them in; plain text the caller wrote is cut here. */
export function fitTemplate(tpl: string, max = NAME_BYTES, folder = FOLDER_BYTES): string {
  const parts = tpl.split('/'); return parts.map((p, i) => fitName(p, i === parts.length - 1 ? max : folder)).join('/');
}
/** What the name and its list's folder may take together where a whole PATH has a limit: Windows opens nothing past 260
 *  letters, so in a deep folder the name is shorter than elsewhere. `room`: what the path has left after the download folder. */
export function budgets(room: number | undefined, foldered: boolean): { name: number; folder: number } {
  if (!room || room >= NAME_BYTES + (foldered ? FOLDER_BYTES + 1 : 0)) return { name: NAME_BYTES, folder: FOLDER_BYTES };
  const left = Math.max(60, Math.floor(room)); if (!foldered) return { name: Math.min(NAME_BYTES, left), folder: FOLDER_BYTES };
  const folder = Math.min(FOLDER_BYTES, Math.max(20, Math.floor(left / 3))); return { name: Math.min(NAME_BYTES, left - folder - 1), folder };
}
/** Letters a finished path keeps free for yt-dlp's own endings. */
export const PATH_MAX = 259; export const ENDINGS = 40;
