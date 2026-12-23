// Which of a page's streams a choice takes, known BEFORE the download: the same order yt-dlp sorts streams in, so the
// sheet can say the true picture size and the true file size. (It used to show the size of the largest stream while
// yt-dlp fetched another one: «Best» said 2160p's size and saved 1080p.) And what this device's hardware can play, which
// «Best» stays within: a phone without an AV1 decoder is not given an 8K AV1 file it shows as a slide show.
// Pure. src/downloads/videoArgs.ts writes `-f`/`-S` from the same plan that is worked out here (tests/videobest.cjs holds
// the answers of yt-dlp itself for the pages it checks).

/** One stream of a page, the fields the choice needs (yt-dlp's `formats`, kept small). */
export interface Stream { id: string; v?: string | null; a?: string | null; w?: number; h?: number; fps?: number; tbr?: number; vbr?: number; abr?: number; asr?: number; ch?: number; size?: number; about?: number; ext?: string; proto?: string; hdr?: string; lang?: number; q?: number; src?: number; pref?: number }
export type CodecFamily = 'av1' | 'vp9' | 'hevc' | 'h264';
/** The longest side of a picture this device's hardware decodes, by codec (0 or none: no hardware for it). null: not known — whatever the page has. */
export type DeviceVideo = Partial<Record<CodecFamily, number>>;
/** A computer: 4K in any of them (an 8K picture is there to choose, «Best» does not start with it). */
export const COMPUTER: DeviceVideo = { av1: 4096, vp9: 4096, hevc: 4096, h264: 4096 };
export interface Plan { /** `-S`, one field each. */ sort: string[]; /** Tried in order: only these streams, `not` of these codecs, no side longer than `side`, one side longer than `over`. */ levels: { not: CodecFamily[]; side: number; over?: ['width' | 'height', number] }[] }

const FAMILY: Record<CodecFamily, string> = { av1: 'av0?1', vp9: 'vp0?9', hevc: '[hx]265|he?vc?|hvc', h264: '[hx]264|avc' };
const FAMILIES = Object.keys(FAMILY) as CodecFamily[];
/** A picture any phone shows without a hardware decoder's help. */
const EASY = 1920;

export interface Want { height: number; container: 'mp4' | 'mkv' | 'webm'; codec: 'compat' | 'small'; fps60: boolean; /** HDR taken when the page has it (else ordinary colours: HDR looks grey on a screen without it). */ hdr?: boolean; /** «Small file»: at this height the picture that weighs least, in a codec this device has a decoder for. */ least?: boolean }
/** What `-f` and `-S` say for a video choice. A height that was chosen is that height; «Best» (0) is the tallest picture
 *  this device plays (`res` first: without it the codec won over the size, and «Best» ended at 1080p). */
export function videoPlan(o: Want, device?: DeviceVideo | null): Plan {
  const sort = [o.height ? `res:${o.height}` : 'res', o.fps60 ? 'fps' : 'fps:30', o.hdr ? 'hdr' : 'hdr:SDR'];
  if (o.least) {
    // (The picture's weight alone, `+vbr`: the sound stays the good one — the lightest of a page is a telephone's.)
    const none = device ? FAMILIES.filter((f) => !(device[f] ?? 0)) : [];
    return { sort: [...sort, '+vbr', o.container === 'webm' ? 'acodec:opus' : 'acodec:m4a'], levels: none.length && none.length < FAMILIES.length ? [{ not: none, side: EASY }] : [] };
  }
  if (o.container === 'webm') sort.push(o.codec === 'small' ? 'vcodec:av01' : 'vcodec:vp9', 'acodec:opus');
  else sort.push(o.codec === 'small' ? 'vcodec:av01' : 'vcodec:h264', o.codec === 'small' ? 'acodec:opus' : 'acodec:m4a');
  const levels: Plan['levels'] = [];
  if (!o.height && device) {
    const side = (f: CodecFamily) => Math.floor(device[f] ?? 0); const tops = [...new Set(FAMILIES.map(side))].filter((n) => n > EASY).sort((a, b) => b - a);
    let all = false;
    tops.forEach((top, i) => {
      if (all) return; const not = FAMILIES.filter((f) => side(f) < top); if (!not.length) { levels.push({ not, side: top }); all = true; return; }   // (every codec reaches it: whatever is smaller is in here too)
      const under = Math.max(EASY, tops[i + 1] ?? 0); levels.push({ not, side: top, over: ['width', under] }, { not, side: top, over: ['height', under] });
    });
    if (!all) {
      // (Up to 1080p a picture plays without hardware too: codecs without a decoder are left out only while there is another.)
      const weak = FAMILIES.filter((f) => side(f) < EASY); if (weak.length && weak.length < FAMILIES.length) levels.push({ not: weak, side: EASY });
      levels.push({ not: [], side: EASY });
    }
  }
  return { sort, levels };
}
/** The very streams shown, asked for by their ids; a second read of the page may name them otherwise — then the plan's own order takes over. */
export function exactOf(g: { video?: Stream; audio?: Stream } | null | undefined): string {
  const at = (kind: string, s: Stream) => `${kind}[format_id='${s.id}']`; const ids = [g?.video, g?.audio].filter((x): x is Stream => !!x);
  if (!g || !ids.length || ids.some((s) => !/^[\w.+:-]{1,80}$/.test(s.id))) return '';
  return g.video && g.audio ? `${at('bv*', g.video)}+${at('ba', g.audio)}/` : `${at('b*', ids[0])}/`;
}
/** The plan as yt-dlp's `-f`. */
export function formatOf(p: Plan): string {
  const f = (l: Plan['levels'][number]) => `bv*${l.not.length ? `[vcodec!~=?'^(${l.not.map((x) => FAMILY[x]).join('|')})']` : ''}[width<=?${l.side}][height<=?${l.side}]${l.over ? `[${l.over[0]}>${l.over[1]}]` : ''}+ba/`;
  return `${p.levels.map(f).join('')}bv*+ba/b`;
}

/* ---------- yt-dlp's own order (FormatSorter) ---------- */
type Order = { re: (RegExp | null | '')[] };
const rx = (xs: (string | null)[]): Order => ({ re: xs.map((x) => (x === null || x === '' ? x : new RegExp(`^(?:${x})`, 'i'))) });
const VCODEC = rx(['av0?1', 'vp0?9\\.0?2', 'vp0?9', '[hx]265|he?vc?', '[hx]264|avc', 'vp0?8', 'mp4v|h263', 'theora', '', null, 'none']);
const ACODEC = rx(['[af]lac', 'wav|aiff', 'opus', 'vorbis|ogg', 'aac', 'mp?4a?', 'mp3', 'ac-?4', 'e-?a?c-?3', 'ac-?3', 'dts', '', null, 'none']);
const HDR = rx(['dv', '(hdr)?12', '(hdr)?10\\+', '(hdr)?10', 'hlg', '', 'sdr', null]);
const PROTO = rx(['(ht|f)tps', '(ht|f)tp$', 'm3u8.*', '.*dash', 'websocket_frag', 'rtmpe?', '', 'ws|websocket', 'f4']);
const VEXT = rx(['mp4$', 'mov$', 'webm$', 'flv$', '', 'none$']); const AEXT = rx(['m4a', 'aac', 'mp3', 'ogg', 'opus', 'web[am]', '', 'none']);
/** A value's place in such a list, counted from its end (more is better); one that is not in it stands where '' does. */
function rank(o: Order, v: string | null | undefined): number {
  const n = o.re.length; const empty = o.re.indexOf('');
  if (v === null || v === undefined) { const i = o.re.indexOf(null); return n - (i >= 0 ? i : empty); }
  for (let i = 0; i < n; i++) { const r = o.re[i]; if (r && r.test(v)) return n - i; }
  return n - empty;
}
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const has = (c: string | null | undefined): boolean => c !== 'none';
type Get = (s: Stream) => number | null; type Field = { get: Get; dflt?: number; limit?: (t: string) => number | null };
const n0 = (t: string) => { const v = Number.parseFloat(t); return Number.isFinite(v) ? v : null; };
const kb = (s: Stream) => { let vbr = has(s.v) ? num(s.vbr) : 0; let abr = has(s.a) ? num(s.abr) : 0; const tbr = num(s.tbr); if (!vbr && has(s.v)) vbr = tbr !== null && abr !== null ? tbr - abr || null : null; if (!abr && has(s.a)) abr = tbr !== null && vbr !== null ? tbr - vbr || null : null; return { vbr, abr, tbr: tbr || (vbr !== null && abr !== null ? vbr + abr || null : null) }; };
const truthy = (...xs: (number | null)[]) => xs.find((x) => !!x) ?? null;
const FIELDS: Record<string, Field> = {
  hidden: { get: (s) => { const p = num(s.pref); return p === null || p >= -1000 ? -1 : p; } }, aud_or_vid: { get: (s) => (has(s.v) || has(s.a) ? 1 : 0) }, hasvid: { get: (s) => (has(s.v) ? 0 : -1) }, hasaud: { get: (s) => (has(s.a) ? 0 : -1) }, ie_pref: { get: (s) => num(s.pref) ?? (s.ext === 'flv' && /^([hx]265|he?vc?)/.test(s.v ?? '') ? -100 : -1) },
  lang: { get: (s) => num(s.lang), dflt: -1 }, quality: { get: (s) => num(s.q), dflt: -1 }, source: { get: (s) => num(s.src), dflt: -1 },
  res: { get: (s) => { const xs = [num(s.h), num(s.w)].filter((x): x is number => !!x); return xs.length ? Math.min(...xs) : 0; }, limit: n0 }, height: { get: (s) => num(s.h), limit: n0 }, width: { get: (s) => num(s.w), limit: n0 }, fps: { get: (s) => num(s.fps), limit: n0 },
  hdr: { get: (s) => rank(HDR, s.hdr ?? null), limit: (t) => rank(HDR, t) }, vcodec: { get: (s) => rank(VCODEC, s.v), limit: (t) => rank(VCODEC, t) }, acodec: { get: (s) => rank(ACODEC, s.a), limit: (t) => rank(ACODEC, t) }, proto: { get: (s) => rank(PROTO, s.proto ?? null), limit: (t) => rank(PROTO, t) },
  vext: { get: (s) => rank(VEXT, has(s.v) ? s.ext ?? null : 'none') }, aext: { get: (s) => rank(AEXT, has(s.v) || !has(s.a) ? 'none' : s.ext ?? null) },
  channels: { get: (s) => num(s.ch), limit: n0 }, asr: { get: (s) => num(s.asr), limit: n0 }, tbr: { get: (s) => kb(s).tbr, limit: n0 }, vbr: { get: (s) => kb(s).vbr, limit: n0 }, abr: { get: (s) => kb(s).abr, limit: n0 }, br: { get: (s) => { const k = kb(s); return truthy(k.tbr, k.vbr, k.abr); }, limit: n0 }, filesize: { get: (s) => num(s.size) }, fs_approx: { get: (s) => num(s.about) }, size: { get: (s) => truthy(num(s.size), num(s.about)) },
};
const ALIAS: Record<string, string> = { preference: 'ie_pref', language_preference: 'lang', source_preference: 'source', protocol: 'proto', filesize_approx: 'fs_approx', audio_channels: 'channels', format_id: 'id' };
const DEFAULT = ['hidden', 'aud_or_vid', 'hasvid', 'ie_pref', 'lang', 'quality', 'res', 'fps', 'hdr:12', 'vcodec', 'channels', 'acodec', 'size', 'br', 'asr', 'proto', 'ext', 'hasaud', 'source', 'id'];
type Key = (number | string)[];
/** The order `-S <user>` gives, over what the site itself says (`_format_sort_fields`) and yt-dlp's own. */
function compare(user: string[], site: string[]): (a: Stream, b: Stream) => number {
  const seen = new Set<string>(); const keys: ((s: Stream) => Key)[] = [];
  for (const item of ['hidden', 'aud_or_vid', 'hasvid', 'ie_pref', ...user, ...site, ...DEFAULT]) {
    const m = /^ *(\+)?([a-zA-Z0-9_]+)(?:([~:])(.*?))? *$/.exec(item); if (!m) continue; const name = ALIAS[m[2].toLowerCase()] ?? m[2].toLowerCase();
    for (const f of name === 'ext' ? ['vext', 'aext'] : name === 'codec' ? ['vcodec', 'acodec'] : [name]) {
      if (seen.has(f)) continue; seen.add(f);
      if (f === 'id') { keys.push((s) => [1, s.id.toLowerCase()]); continue; }
      const def = FIELDS[f]; if (!def) continue; const limit = m[4] !== undefined && def.limit ? def.limit(m[4]) : null; const back = !!m[1]; const near = m[3] === '~' && limit !== null;
      keys.push((s) => { const v = def.get(s) ?? def.dflt ?? null; if (v === null) return [-10, 0]; if (near) return [0, -Math.abs(v - limit!), back ? v - limit! : limit! - v]; if (!back && (limit === null || v <= limit)) return [0, v, 0]; if (limit === null || (back && v === limit) || v > limit) return [0, -v, 0]; return [-1, v, 0]; });
    }
  }
  return (a, b) => { for (const k of keys) { const x = k(a), y = k(b); for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1; } return 0; };
}

export interface Picked { video?: Stream; audio?: Stream; /** The short side: 1080 for 1920×1080, and for an upright 1080×1920. */ height: number; fps?: number; /** Bytes, when the page tells them for every part. */ size?: number }
/** A choice's bytes: what the page tells, else bitrate × length (`about`); none when it says neither. */
export function weigh(g: Picked | null, seconds?: number): { bytes: number; about: boolean } | null {
  const parts = g ? [g.video, g.audio].filter((x): x is Stream => !!x) : []; if (!parts.length) return null; let sum = 0; let about = false;
  for (const s of parts) { if (s.size) { sum += s.size; continue; } about = true; const n = s.about || (s.tbr && seconds ? Math.round(s.tbr * 125 * seconds) : 0); if (!n) return null; sum += n; }
  return { bytes: sum, about };
}
const bytes = (s: Stream | undefined): number => (s ? s.size ?? s.about ?? 0 : 0);
export const shortSide = (s: { w?: number; h?: number } | undefined): number => (s ? Math.min(...[s.w, s.h].filter((x): x is number => !!x)) || 0 : 0);
const finite = (n: number) => (Number.isFinite(n) ? n : 0);
/** What a video choice takes from a page: the picture and the sound (one stream when the picture carries its own). */
export function pickVideo(streams: Stream[], plan: Plan, site: string[] = []): Picked | null {
  const all = [...streams].sort(compare(plan.sort, site)); const last = (f: (s: Stream) => boolean) => { for (let i = all.length - 1; i >= 0; i--) if (f(all[i])) return all[i]; return undefined; };
  const sound = last((s) => has(s.a) && s.v === 'none'); const done = (v: Stream, a?: Stream): Picked => { const one = has(v.a) ? undefined : a; const sz = bytes(v) + bytes(one); return { video: v, ...(one ? { audio: one } : {}), height: finite(shortSide(v)), ...(v.fps ? { fps: v.fps } : {}), ...(bytes(v) && (!one || bytes(one)) ? { size: sz } : {}) }; };
  const fam = (s: Stream, f: CodecFamily) => new RegExp(`^(${FAMILY[f]})`).test(s.v ?? '');
  if (sound) for (const l of [...plan.levels, null]) {
    const v = last((s) => has(s.v) && (!l || (!l.not.some((f) => fam(s, f)) && (s.w ?? 0) <= l.side && (s.h ?? 0) <= l.side && (!l.over || ((l.over[0] === 'width' ? s.w : s.h) ?? 0) > l.over[1]))));
    if (v) return done(v, sound);
  }
  // («b»: one stream with both; a page whose streams are all of one kind gives its best.)
  const both = last((s) => has(s.v) && has(s.a)); if (both) return done(both);
  const some = all.some((s) => has(s.v)) && all.some((s) => has(s.a)); const any = some ? undefined : last((s) => has(s.v) || has(s.a)); return !any ? null : has(any.v) ? done(any) : { audio: any, height: 0, ...(bytes(any) ? { size: bytes(any) } : {}) };
}
/** What an audio choice takes: `ba[ext=m4a]/ba/b`, `ba[acodec=opus]/ba/b` or `ba/b` (src/downloads/videoArgs.ts). */
export function pickAudio(streams: Stream[], format: string, site: string[] = []): Stream | null {
  const all = [...streams].sort(compare([], site)); const last = (f: (s: Stream) => boolean) => { for (let i = all.length - 1; i >= 0; i--) if (f(all[i])) return all[i]; return undefined; };
  const ba = (s: Stream) => has(s.a) && s.v === 'none';
  return (format === 'm4a' ? last((s) => ba(s) && s.ext === 'm4a') : format === 'opus' ? last((s) => ba(s) && s.a === 'opus') : undefined) ?? last(ba) ?? last((s) => has(s.v) && has(s.a)) ?? null;
}
