// GIF — one GIF as a project: the source and the moments taken from it, the crop, the turn, the speed, the way it
// plays, its look (gifLook.ts: quality, width, frame rate, loop), the bars around it and what lies over it. Pure data
// and pure rules, versioned, so a project can be kept and opened again; plan.ts turns it into ffmpeg's list and
// preview.ts into pictures on a canvas, both from the same rules here — what is seen is what is made.
//
// Spaces: the crop is kept in the SOURCE's own picture (fractions, before any turn), so turning or mirroring never
// moves what was cropped; layers are kept in the OUTPUT (fractions of the whole GIF, its bars included), so they stay
// where they were put. Times are the source's own seconds, so a layer stays with its moment when the speed or the
// direction changes.
import { cleanLook, DEFAULT_LOOK, type GifLook } from '../capture/gifLook';
import { cleanBar, cleanLayer, MAX_LAYERS, newBar, type Bars, type Layer } from './layers';
export type { Layer } from './layers';

export const PROJECT_VERSION = 1;
export type Turn = 0 | 90 | 180 | 270;
export type PlayMode = 'forward' | 'reverse' | 'pingpong';
/** Fractions of a picture, 0–1. */
export interface Box { x: number; y: number; w: number; h: number }

/** Where the pictures come from. `video`: a film or a clip; `gif`: an animated picture ffmpeg reads itself;
 *  `frames`: still pictures in order, each with the time it shows (chosen pictures, or an animated WebP taken apart).
 *  `w`×`h`: the picture as it is seen (a turned phone video and pixels that are not square already accounted for). */
export interface GifSource {
  kind: 'video' | 'gif' | 'frames'; name: string; w: number; h: number; dur: number; fps: number;
  /** The file (`video`, `gif`). */ path?: string;
  /** The pictures and how long each shows, in milliseconds (`frames`). */ files?: string[]; ms?: number[];
  /** An animation taken apart into its pictures (`frames`), not pictures chosen one by one. */ apart?: boolean;
  /** The file's pixels are not square: stretched to w×h first. */ stretch?: boolean;
}
/** What the GIF is saved as. */
export type Format = 'gif' | 'webp' | 'mp4';
/** A picture held longer: the moment it stands for, and the seconds of the GIF it stays on besides its own. */
export interface Hold { at: number; for: number }
export interface GifProject {
  v: typeof PROJECT_VERSION; id: string; src: GifSource;
  /** The moments taken, in the source's seconds. */ a: number; b: number;
  crop: Box; turn: Turn; flipH: boolean; flipV: boolean;
  speed: number; play: PlayMode; look: GifLook;
  bars: Bars; layers: Layer[];
  /** The last moments melt into the first, so that where it starts again is not seen (forward only). */ soft: boolean;
  /** Moments left out, each the source's second of one picture; pictures held longer. */ cuts: number[]; holds: Hold[];
  format: Format; /** The most it may weigh, in bytes; null: whatever it comes to. */ limit: number | null;
}

export const WHOLE: Box = { x: 0, y: 0, w: 1, h: 1 };
export const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4] as const;
/** The longest GIF, in seconds of one pass; and the most pictures one may hold (the add-on's own limit). */
export const maxSeconds = (phone: boolean): number => (phone ? 15 : 30);
export const MAX_FRAMES = 1500;
/** The shortest stretch and the smallest crop side (in the source's pixels). */
export const MIN_SECONDS = 0.2; const MIN_SIDE = 16;
/** The longest one picture may be held, and the most pictures left out or held. */
export const HOLD_MOST = 5; export const MAX_EDITS = 200;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const num = (v: unknown, or: number): number => { const n = typeof v === 'number' ? v : NaN; return Number.isFinite(n) ? n : or; };
const even = (n: number): number => Math.max(2, Math.round(n / 2) * 2);

/* ---------- making and cleaning ---------- */
/** A new project over a source: its first moments, everything else as it is. */
export function newProject(id: string, src: GifSource, look: Partial<GifLook> | undefined, phone: boolean, at = 0, len = 5): GifProject {
  const whole = src.kind !== 'video'; const a = whole ? 0 : clamp(at, 0, Math.max(0, src.dur - MIN_SECONDS));
  const p: GifProject = { v: PROJECT_VERSION, id, src, a, b: whole ? src.dur : Math.min(src.dur, a + len), crop: { ...WHOLE }, turn: 0, flipH: false, flipV: false, speed: 1, play: 'forward', look: cleanLook({ ...DEFAULT_LOOK, ...look }), bars: { top: newBar(), bottom: newBar() }, layers: [], soft: false, cuts: [], holds: [], format: 'gif', limit: null };
  return withRange(p, p.a, p.b, phone);
}
export function cleanBox(b: unknown): Box {
  const o = (b && typeof b === 'object' ? b : {}) as Partial<Box>; const w = clamp(num(o.w, 1), 0.01, 1), h = clamp(num(o.h, 1), 0.01, 1);
  return { x: clamp(num(o.x, 0), 0, 1 - w), y: clamp(num(o.y, 0), 0, 1 - h), w, h };
}
function cleanSource(x: unknown): GifSource | null {
  const o = (x && typeof x === 'object' ? x : {}) as Partial<GifSource>; const w = Math.round(num(o.w, 0)), h = Math.round(num(o.h, 0));
  if (w < 1 || h < 1) return null; const base = { name: typeof o.name === 'string' ? o.name : '', w, h, fps: clamp(num(o.fps, 25), 1, 240), ...(o.stretch ? { stretch: true } : {}), ...(o.apart ? { apart: true } : {}) };
  if (o.kind === 'frames') {
    const files = Array.isArray(o.files) ? o.files.filter((f): f is string => typeof f === 'string' && !!f) : []; if (!files.length) return null;
    const ms = files.map((_, i) => clamp(Math.round(num(o.ms?.[i], 100)), 10, 60000)); return { ...base, kind: 'frames', files, ms, dur: ms.reduce((s, v) => s + v, 0) / 1000 };
  }
  if ((o.kind !== 'video' && o.kind !== 'gif') || typeof o.path !== 'string' || !o.path || !(num(o.dur, 0) > 0)) return null;
  return { ...base, kind: o.kind, path: o.path, dur: num(o.dur, 0) };
}
/** A kept project made whole and sane; null when it is not one (or a later version's). */
export function cleanProject(x: unknown, phone = false): GifProject | null {
  const o = (x && typeof x === 'object' ? x : {}) as Partial<GifProject>; if (o.v !== PROJECT_VERSION || typeof o.id !== 'string') return null;
  const src = cleanSource(o.src); if (!src) return null; const seen = new Set<string>(); const list = <T>(v: unknown, f: (x: unknown) => T | null, most: number): T[] => (Array.isArray(v) ? v.slice(0, most) : []).flatMap((x) => f(x) ?? []);
  const layers = list(o.layers, (x) => { const l = cleanLayer(x); if (!l || seen.has(l.id)) return null; seen.add(l.id); return l; }, MAX_LAYERS);
  const p: GifProject = { v: PROJECT_VERSION, id: o.id, src, a: num(o.a, 0), b: num(o.b, src.dur), crop: cleanBox(o.crop), turn: o.turn === 90 || o.turn === 180 || o.turn === 270 ? o.turn : 0, flipH: !!o.flipH, flipV: !!o.flipV,
    speed: clamp(num(o.speed, 1), SPEEDS[0], SPEEDS[SPEEDS.length - 1]), play: o.play === 'reverse' || o.play === 'pingpong' ? o.play : 'forward', look: cleanLook(o.look),
    bars: { top: cleanBar(o.bars?.top), bottom: cleanBar(o.bars?.bottom) }, layers, soft: !!o.soft, cuts: list(o.cuts, (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null), MAX_EDITS),
    holds: list(o.holds, (x): Hold | null => { const e = x as Partial<Hold> | null; return e && typeof e === 'object' && num(e.at, -1) >= 0 && num(e.for, 0) > 0 ? { at: e.at!, for: clamp(e.for!, 0.05, HOLD_MOST) } : null; }, MAX_EDITS),
    format: o.format === 'webp' || o.format === 'mp4' ? o.format : 'gif', limit: num(o.limit, 0) > 0 ? Math.round(o.limit!) : null };
  return withRange(p, p.a, p.b, phone);
}
/* ---------- the range and the speed (held to the length allowed) ---------- */
/** The longest stretch of the source that fits at the project's speed. */
export const maxStretch = (p: Pick<GifProject, 'speed'>, phone: boolean): number => maxSeconds(phone) * p.speed;
/** The range set, whole and allowed. `keep`: the end that moved stays when the other must give way. */
export function withRange(p: GifProject, a: number, b: number, phone: boolean, keep: 'a' | 'b' = 'a'): GifProject {
  const dur = p.src.dur; const least = Math.min(dur, MIN_SECONDS); const most = maxStretch(p, phone);
  let x = clamp(a, 0, dur - least), y = clamp(b, least, dur);
  if (y - x < least) { if (keep === 'a') y = x + least; else x = y - least; }
  if (y - x > most) { if (keep === 'a') y = x + most; else x = y - most; }
  return { ...p, a: x, b: y };
}
export const withSpeed = (p: GifProject, speed: number, phone: boolean): GifProject => { const q = { ...p, speed: clamp(speed, SPEEDS[0], SPEEDS[SPEEDS.length - 1]) }; return withRange(q, q.a, q.b, phone); };

/** How long each of `n` chosen pictures shows at first, in milliseconds: half a second, less when they would not all
 *  fit in the longest GIF; and the frame rate that shows every one of them (up to what a GIF plays well). */
export const eachOf = (n: number, phone: boolean): number => { const ms = Math.min(500, (maxSeconds(phone) * 1000) / Math.max(1, n)); return ms >= 100 ? Math.floor(ms / 100) * 100 : Math.max(10, Math.floor(ms / 10) * 10); };
export const rateFor = (ms: number, now: number): number => (1000 / ms <= now ? now : [10, 12, 15, 20, 25, 30].find((x) => x >= 1000 / ms) ?? 30);

/* ---------- turning and mirroring, as the person sees the picture ---------- */
export const sideways = (p: Pick<GifProject, 'turn'>): boolean => p.turn === 90 || p.turn === 270;
/** A quarter turn clockwise of what is on the screen. */
export const turnRight = (p: GifProject): GifProject => ({ ...p, turn: ((p.turn + 90) % 360) as Turn });
/** What is on the screen mirrored left to right (the source's other axis when it lies on its side). */
export const mirror = (p: GifProject): GifProject => (sideways(p) ? { ...p, flipV: !p.flipV } : { ...p, flipH: !p.flipH });
/** A box of the source as it lies on the screen, and back. (Mirrored first, then turned clockwise.) */
export function toView(p: Pick<GifProject, 'turn' | 'flipH' | 'flipV'>, b: Box): Box {
  const x = p.flipH ? 1 - b.x - b.w : b.x, y = p.flipV ? 1 - b.y - b.h : b.y;
  return p.turn === 90 ? { x: 1 - y - b.h, y: x, w: b.h, h: b.w } : p.turn === 180 ? { x: 1 - x - b.w, y: 1 - y - b.h, w: b.w, h: b.h } : p.turn === 270 ? { x: y, y: 1 - x - b.w, w: b.h, h: b.w } : { x, y, w: b.w, h: b.h };
}
export function fromView(p: Pick<GifProject, 'turn' | 'flipH' | 'flipV'>, v: Box): Box {
  const b = p.turn === 90 ? { x: v.y, y: 1 - v.x - v.w, w: v.h, h: v.w } : p.turn === 180 ? { x: 1 - v.x - v.w, y: 1 - v.y - v.h, w: v.w, h: v.h } : p.turn === 270 ? { x: 1 - v.y - v.h, y: v.x, w: v.h, h: v.w } : { ...v };
  return { x: p.flipH ? 1 - b.x - b.w : b.x, y: p.flipV ? 1 - b.y - b.h : b.y, w: b.w, h: b.h };
}
/** The whole picture's sides as it lies on the screen, in the source's pixels. */
export const viewSize = (p: Pick<GifProject, 'src' | 'turn'>): [number, number] => (sideways(p) ? [p.src.h, p.src.w] : [p.src.w, p.src.h]);

/** The shapes offered for the crop: width over height as seen; `free`: any; `whole`: nothing cut. */
export type Shape = 'whole' | 'free' | '1:1' | '4:3' | '3:4' | '16:9' | '4:5' | '9:16';
export const SHAPES: readonly Shape[] = ['whole', 'free', '1:1', '4:3', '3:4', '16:9', '4:5', '9:16'];
export const ratioOf = (s: Shape): number | null => { const m = /^(\d+):(\d+)$/.exec(s); return m ? Number(m[1]) / Number(m[2]) : null; };
/** The crop taken to a shape: as large as fits in the picture, about the middle of the crop it had. */
export function cropTo(p: GifProject, s: Shape): GifProject {
  if (s === 'whole') return { ...p, crop: { ...WHOLE } }; const r = ratioOf(s); if (!r) return p;
  const [vw, vh] = viewSize(p); const was = toView(p, p.crop); const cx = was.x + was.w / 2, cy = was.y + was.h / 2;
  const w = Math.min(1, (vh * r) / vw), h = Math.min(1, vw / r / vh);
  return { ...p, crop: fromView(p, { x: clamp(cx - w / 2, 0, 1 - w), y: clamp(cy - h / 2, 0, 1 - h), w, h }) };
}

/* ---------- sizes, in pixels ---------- */
/** The crop in the source's pixels: whole, even numbers inside the picture (what the decoder's colours allow). */
export function cropPx(p: Pick<GifProject, 'src' | 'crop'>): [number, number, number, number] {
  const { w: W, h: H } = p.src; const c = p.crop; const least = (n: number) => Math.min(MIN_SIDE, n - (n % 2) || n);
  const w = clamp(even(c.w * W), least(W), W - (W % 2) || W), h = clamp(even(c.h * H), least(H), H - (H % 2) || H);
  const at = (v: number, room: number) => Math.max(0, Math.min(Math.floor(room / 2) * 2, Math.round(v / 2) * 2)); return [w, h, at(c.x * W, W - w), at(c.y * H, H - h)];
}
export const isWhole = (p: Pick<GifProject, 'crop'>): boolean => p.crop.w > 0.999 && p.crop.h > 0.999;
export interface Sizes { /** The whole GIF. */ w: number; h: number; /** The picture inside it, and the bar above it. */ pw: number; ph: number; top: number }
/** The GIF's size: the crop as it lies on the screen, held to the look's width (never larger), and its bars. */
export function sizes(p: Pick<GifProject, 'src' | 'crop' | 'turn' | 'look' | 'bars'>): Sizes {
  const [cw, ch] = cropPx(p); const [vw, vh] = sideways(p) ? [ch, cw] : [cw, ch];
  let pw = even(Math.min(p.look.width, vw)); let ph = even((vh * pw) / vw);
  // (A very tall crop: held to what a GIF and the encoders take, with room for the bars.)
  const share = (b: Bars['top']) => (b.on ? b.h : 0); const up = share(p.bars.top), down = share(p.bars.bottom);
  const tall = 4096 / (1 + up + down) - 4; if (ph > tall) { pw = even((pw * tall) / ph); ph = even(tall); }
  const bar = (f: number) => (f > 0 ? even(f * ph) : 0); const top = bar(up); return { w: pw, h: ph + top + bar(down), pw, ph, top };
}

/* ---------- time: which moment each picture of the GIF shows ---------- */
export interface Frames {
  /** The pictures taken from the source, one pass forward. */ n: number; fps: number;
  /** Which of those are shown going forward: the ones left out gone, the held ones there again and again. */ seq: number[];
  /** For each picture of the GIF, which of those taken. */ order: number[];
  /** How many of the last pictures melt into the first (0: none). */ soft: number;
  /** The GIF's length in seconds. */ len: number;
}
/** Things in the order they are shown: there and back without showing either end twice. */
export function wayOf<T>(f: T[], play: PlayMode): T[] {
  if (play === 'forward' || f.length < 2) return f; const back = [...f].reverse(); return play === 'reverse' ? back : [...f, ...back.slice(1, -1)];
}
export const orderOf = (n: number, play: PlayMode): number[] => wayOf(Array.from({ length: n }, (_, i) => i), play);
/** Where the last moments melt into the first: about a third of a second, never more than a third of it all. */
const SOFT = 0.35;
export function framesOf(p: Pick<GifProject, 'a' | 'b' | 'speed' | 'play' | 'look' | 'soft' | 'cuts' | 'holds'>): Frames {
  const fps = p.look.fps; const n = Math.max(1, Math.round(((p.b - p.a) / p.speed) * fps)); const soft = p.soft && p.play === 'forward' && n > 5 ? Math.min(Math.round(SOFT * fps), Math.floor(n / 3)) : 0;
  const at = (t: number) => Math.round(((t - p.a) / p.speed) * fps); const gone = new Set(p.cuts.map(at)); const more = new Map(p.holds.map((x) => [at(x.at), Math.round(x.for * fps)]));
  // (The pictures that melt stay: one gone or held there would tear the melting.)
  const free = (k: number) => k >= soft && k < n - soft; let seq: number[] = []; for (let k = soft; k < n; k++) { if (free(k) && gone.has(k)) continue; seq.push(k); if (free(k)) for (let i = more.get(k) ?? 0; i > 0; i--) seq.push(k); }
  if (!seq.length) seq = [0]; const order = wayOf(seq, p.play); return { n, fps, seq, order, soft, len: order.length / fps };
}
/** The picture that shows through the k-th as the last moments melt into the first, and how much of it is there. */
export function meltOf(f: Pick<Frames, 'n' | 'soft'>, k: number): { k: number; share: number } | null { const i = k - (f.n - f.soft); return f.soft > 0 && i >= 0 ? { k: i, share: (i + 1) / (f.soft + 1) } : null; }
/** Where in the GIF the k-th picture taken is shown (the nearest one, when it was left out). */
export function placeOf(f: Pick<Frames, 'order'>, k: number): number { let best = 0, far = Infinity; for (let i = 0; i < f.order.length; i++) { const d = Math.abs(f.order[i] - k); if (d < far) { far = d; best = i; if (!d) break; } } return best; }
/** The source's moment the i-th picture of a pass shows. */
export const momentOf = (p: Pick<GifProject, 'a' | 'speed' | 'look'>, i: number): number => p.a + (i / p.look.fps) * p.speed;
/** The pictures of a pass a layer is on, first and last; null: none of them. */
export function layerSpan(p: Pick<GifProject, 'a' | 'speed' | 'look'>, l: Pick<Layer, 'from' | 'to'>, n: number): [number, number] | null {
  const at = (t: number) => Math.ceil(((t - p.a) / p.speed) * p.look.fps - 1e-6); const k0 = l.from === null ? 0 : Math.max(0, at(l.from)), k1 = l.to === null ? n - 1 : Math.min(n - 1, at(l.to) - 1); return k0 <= k1 ? [k0, k1] : null;
}
/** What stops it from being made, if anything: too many pictures (the pictures there would be). */
export const tooMany = (p: GifProject): number | null => { const n = framesOf(p).order.length; return n > MAX_FRAMES ? n : null; };
