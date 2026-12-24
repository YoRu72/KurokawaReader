// GIF — what lies over the picture: texts, shapes, emoji and pictures, and the caption bars around it, as plain data.
// Places are fractions of the whole GIF (its bars included), so a layer stays where it was put at any size; times are
// the source's own seconds, so it stays with its moment at any speed and in any direction. draw.ts draws them — on the
// preview's canvas and into the pictures ffmpeg lays over the GIF, with the same code —; nothing here touches a page.

export type Align = 'left' | 'center' | 'right';
export type Snap = { /** 0 left, 1 middle, 2 right. */ col: 0 | 1 | 2; /** 0 top, 1 middle, 2 bottom. */ row: 0 | 1 | 2 };
interface Common {
  id: string;
  /** Its middle. */ x: number; y: number;
  /** Held to an edge or the middle (its place then follows its size); null: where it was dragged. */ snap: Snap | null;
  /** Degrees, clockwise. */ turn: number;
  /** 0.05–1. */ opacity: number;
  /** From when to when, in the source's seconds; null: from the start / to the end. */ from: number | null; to: number | null;
  /** It comes and goes softly. */ fade: boolean;
}
export interface TextLayer extends Common {
  kind: 'text'; text: string; /** A family of the app's fonts; «»: the default. */ font: string; bold: boolean; align: Align;
  /** The letters' height, as a fraction of the GIF's. */ size: number;
  color: string; /** The outline's width as a fraction of the letters (0: none), and its colour. */ edge: number; edgeColor: string;
  /** A box behind the words; null: none. */ plate: string | null;
}
export interface EmojiLayer extends Common { kind: 'emoji'; text: string; size: number }
export type ShapeKind = 'rect' | 'round' | 'oval' | 'line' | 'arrow';
export interface ShapeLayer extends Common {
  kind: 'shape'; shape: ShapeKind; /** Fractions of the GIF's width and height. */ w: number; h: number;
  /** The inside's colour; null: seen through. */ fill: string | null; /** 0.05–1. */ fillOpacity: number;
  line: string; /** The line's thickness, as a fraction of the GIF's height (0: none). */ lineW: number;
}
export interface PictureLayer extends Common {
  kind: 'picture'; /** Its file in the app's own store. */ pic: string; /** The width, as a fraction of the GIF's; width over height, in pixels. */ w: number; ratio: number;
}
export type Layer = TextLayer | EmojiLayer | ShapeLayer | PictureLayer;
export type LayerKind = Layer['kind'];

/** One caption bar, above or below the picture. */
export interface Bar { on: boolean; /** As a fraction of the picture's height. */ h: number; color: string; text: string; ink: string; bold: boolean; align: Align; font: string }
export interface Bars { top: Bar; bottom: Bar }

/** The room kept from the edges by a snapped layer, and the widest a line of text runs. */
export const MARGIN = 0.025; export const MOST_WIDE = 0.94;
export const TEXT_SIZE = [0.03, 0.4] as const; export const EMOJI_SIZE = [0.05, 0.8] as const; export const BAR_H = [0.08, 0.6] as const; export const EDGE_MOST = 0.3; export const LINE_MOST = 0.06;
export const MAX_LAYERS = 40;
/** The colours offered: plain, readable over any picture. */
export const COLOURS = ['#ffffff', '#000000', '#c4c7cc', '#5f6672', '#e5484d', '#e93d82', '#8e4ec6', '#5b5bd6', '#3e63dd', '#0091ff', '#12a594', '#30a46c'] as const;
export const EMOJI = ['😂', '🤣', '😊', '😍', '😭', '😱', '😡', '🤔', '😎', '🥹', '😴', '🙄', '👍', '👎', '👏', '🙏', '💪', '👀', '❤️', '💔', '🔥', '✨', '🎉', '💯', '❗', '❓', '✅', '❌', '⬆️', '➡️'] as const;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const num = (v: unknown, or: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : or);
const colour = (v: unknown, or: string): string => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : or);
const align = (v: unknown): Align => (v === 'left' || v === 'right' ? v : 'center');
const words = (v: unknown, most: number): string => (typeof v === 'string' ? v.slice(0, most) : '');

/* ---------- making ---------- */
const common = (id: string): Common => ({ id, x: 0.5, y: 0.5, snap: null, turn: 0, opacity: 1, from: null, to: null, fade: false });
export const newText = (id: string, text: string, o: Partial<TextLayer> = {}): TextLayer => ({ ...common(id), kind: 'text', text, font: '', bold: true, align: 'center', size: 0.11, color: '#ffffff', edge: 0.12, edgeColor: '#000000', plate: null, snap: { col: 1, row: 2 }, ...o });
export const newEmoji = (id: string, text: string, o: Partial<EmojiLayer> = {}): EmojiLayer => ({ ...common(id), kind: 'emoji', text, size: 0.25, ...o });
export const newShape = (id: string, shape: ShapeKind, o: Partial<ShapeLayer> = {}): ShapeLayer => ({ ...common(id), kind: 'shape', shape, w: 0.4, h: shape === 'line' || shape === 'arrow' ? 0.12 : 0.3, fill: null, fillOpacity: 1, line: '#e5484d', lineW: 0.015, ...o });
export const newPicture = (id: string, pic: string, ratio: number, o: Partial<PictureLayer> = {}): PictureLayer => ({ ...common(id), kind: 'picture', pic, ratio, w: 0.4, ...o });
export const newBar = (): Bar => ({ on: false, h: 0.22, color: '#ffffff', text: '', ink: '#000000', bold: true, align: 'center', font: '' });

/* ---------- read back ---------- */
export function cleanBar(x: unknown): Bar {
  const o = (x && typeof x === 'object' ? x : {}) as Partial<Bar>; const d = newBar();
  return { on: !!o.on, h: clamp(num(o.h, d.h), BAR_H[0], BAR_H[1]), color: colour(o.color, d.color), text: words(o.text, 500), ink: colour(o.ink, d.ink), bold: o.bold !== false, align: align(o.align), font: words(o.font, 200) };
}
const cleanSnap = (x: unknown): Snap | null => { const o = x as Partial<Snap> | null; const at = (v: unknown): v is 0 | 1 | 2 => v === 0 || v === 1 || v === 2; return o && typeof o === 'object' && at(o.col) && at(o.row) ? { col: o.col, row: o.row } : null; };
export function cleanLayer(x: unknown): Layer | null {
  const o = (x && typeof x === 'object' ? x : {}) as Partial<Common> & Record<string, unknown>; if (typeof o.id !== 'string' || !o.id) return null;
  const time = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null); const turn = num(o.turn, 0) % 360;
  const c: Common = { id: o.id, x: clamp(num(o.x, 0.5), -0.5, 1.5), y: clamp(num(o.y, 0.5), -0.5, 1.5), snap: cleanSnap(o.snap), turn: turn < 0 ? turn + 360 : turn, opacity: clamp(num(o.opacity, 1), 0.05, 1), from: time(o.from), to: time(o.to), fade: !!o.fade };
  switch (o.kind) {
    case 'text': return { ...c, kind: 'text', text: words(o.text, 1000), font: words(o.font, 200), bold: !!o.bold, align: align(o.align), size: clamp(num(o.size, 0.11), ...TEXT_SIZE), color: colour(o.color, '#ffffff'), edge: clamp(num(o.edge, 0), 0, EDGE_MOST), edgeColor: colour(o.edgeColor, '#000000'), plate: typeof o.plate === 'string' ? colour(o.plate, '#000000') : null };
    case 'emoji': return typeof o.text === 'string' && o.text ? { ...c, kind: 'emoji', text: o.text.slice(0, 32), size: clamp(num(o.size, 0.25), ...EMOJI_SIZE) } : null;
    case 'shape': return { ...c, kind: 'shape', shape: (['rect', 'round', 'oval', 'line', 'arrow'] as const).find((s) => s === o.shape) ?? 'rect', w: clamp(num(o.w, 0.4), 0.02, 2), h: clamp(num(o.h, 0.3), 0.02, 2), fill: typeof o.fill === 'string' ? colour(o.fill, '#ffffff') : null, fillOpacity: clamp(num(o.fillOpacity, 1), 0.05, 1), line: colour(o.line, '#e5484d'), lineW: clamp(num(o.lineW, 0.015), 0, LINE_MOST) };
    case 'picture': return typeof o.pic === 'string' && o.pic ? { ...c, kind: 'picture', pic: o.pic, w: clamp(num(o.w, 0.4), 0.02, 2), ratio: clamp(num(o.ratio, 1), 0.02, 50) } : null;
    default: return null;
  }
}

/* ---------- changing ---------- */
/** Its size times `k`: letters, a shape's sides, a picture's width — inside what is allowed. */
export function scaled<T extends Layer>(l: T, k: number): T {
  if (l.kind === 'text') return { ...l, size: clamp(l.size * k, ...TEXT_SIZE) }; if (l.kind === 'emoji') return { ...l, size: clamp(l.size * k, ...EMOJI_SIZE) };
  if (l.kind === 'picture') return { ...l, w: clamp(l.w * k, 0.02, 2) }; const s = l as ShapeLayer; const q = clamp(k, 0.02 / Math.min(s.w, s.h), 2 / Math.max(s.w, s.h)); return { ...l, w: s.w * q, h: s.h * q };
}
/** Turned by hand it stops at the quarter turns when it is within a few degrees of one. */
export const turned = (deg: number): number => { const d = ((deg % 360) + 360) % 360; const q = Math.round(d / 90) * 90; return Math.abs(d - q) < 4 ? q % 360 : Math.round(d * 10) / 10; };
/** Where the middle of a box w×h (fractions of the GIF) stands when it is held to an edge or the middle. `down`: the
 *  margin's share of the height that is as many pixels as MARGIN of the shorter side. */
export function snapped(s: Snap, w: number, h: number, across = MARGIN, down = MARGIN): [number, number] {
  const at = (k: number, v: number, m: number) => (k === 1 ? 0.5 : k === 0 ? m + v / 2 : 1 - m - v / 2); return [at(s.col, w, across), at(s.row, h, down)];
}
/** A new layer where nothing lies yet: words held to a row that others are on at that time go to the top, then the
 *  middle; what would cover another exactly stands a little beside it. */
export function besides(l: Layer, others: readonly Layer[]): Layer {
  const near = others.filter((o) => (o.from ?? -Infinity) < (l.to ?? Infinity) && (l.from ?? -Infinity) < (o.to ?? Infinity));
  if (l.snap) { const s = l.snap; const taken = (row: number) => near.some((o) => o.snap?.row === row); const row = [s.row, 0, 1, 2].find((r) => !taken(r)); return row === undefined ? { ...l, snap: { ...s, row: 1 } } : row === s.row ? l : { ...l, snap: { ...s, row: row as Snap['row'] } }; }
  let { x, y } = l; for (let i = 0; i < 6 && near.some((o) => !o.snap && Math.abs(o.x - x) < 0.02 && Math.abs(o.y - y) < 0.02); i++) { x = clamp(x + 0.06, 0, 1); y = clamp(y + 0.06, 0, 1); } return x === l.x && y === l.y ? l : { ...l, x, y };
}
/** A copy a little further down and to the right, over the others. */
export function copied(l: Layer, id: string): Layer { return { ...l, id, snap: null, x: clamp(l.x + 0.05, 0, 1), y: clamp(l.y + 0.05, 0, 1) }; }

/* ---------- time ---------- */
/** How long a layer takes to come and to go when it does so softly, in seconds of the GIF. */
export const FADE = 0.3;
/** How much of a layer is there on the k-th picture of its own `first`…`last`: 1, or less at its soft ends. */
export function shareAt(l: Pick<Layer, 'opacity' | 'fade'>, k: number, first: number, last: number, fps: number): number {
  if (!l.fade) return l.opacity; const m = Math.max(1, Math.min(Math.round(FADE * fps), Math.floor((last - first + 1) / 2))); const inward = Math.min((k - first + 1) / (m + 1), (last - k + 1) / (m + 1), 1); return Math.round(l.opacity * inward * 1000) / 1000;
}
