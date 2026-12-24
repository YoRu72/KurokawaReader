// GIF — what lies over the picture as the files ffmpeg lays there (plan.ts `over`): for each picture of the way forward
// which layers are on it and how much of each, the same ones drawn once however many pictures they are on.
import type { GifProject, Frames } from './project';
import { layerSpan, sizes } from './project';
import { shareAt, type Layer } from './layers';
import type { Work } from './work';

/** The layers on one picture, the lowest first, and how much of each is there. */
export type Stack = { l: Layer; share: number }[];
/** The layers on the k-th picture taken. */
export function stackAt(p: Pick<GifProject, 'a' | 'speed' | 'look' | 'layers'>, k: number, n: number): Stack {
  return p.layers.flatMap((l) => { const at = layerSpan(p, l, n); return at && k >= at[0] && k <= at[1] ? [{ l, share: shareAt(l, k, at[0], at[1], p.look.fps) }] : []; });
}
/** Whether the bars need drawing: words in one, or two of different colours (a plain bar ffmpeg makes by itself). */
const barsDrawn = ({ bars: { top, bottom } }: Pick<GifProject, 'bars'>): boolean => (top.on && !!top.text.trim()) || (bottom.on && !!bottom.text.trim()) || (top.on && bottom.on && top.color !== bottom.color);
/** The different stacks, and which of them lies over each picture of the way forward; null: nothing lies over any. */
export function stacksOf(p: GifProject, pass: Frames): { stacks: Stack[]; of: number[] } | null {
  const stacks: Stack[] = []; const known = new Map<string, number>(); const n = pass.n;
  const of = pass.seq.map((k) => { const s = stackAt(p, k, n); const key = s.map((x) => `${p.layers.indexOf(x.l)}:${x.share}`).join(); let i = known.get(key); if (i === undefined) { i = stacks.push(s) - 1; known.set(key, i); } return i; });
  return barsDrawn(p) || stacks.some((s) => s.length) ? { stacks, of } : null;
}
/** They drawn and written into the job's folder: one file for each picture of the way forward; undefined: none needed. */
export async function overlayFiles(p: GifProject, pass: Frames, work: Work, goOn: () => void = () => undefined): Promise<string[] | undefined> {
  const all = stacksOf(p, pass); if (!all) return undefined; const D = await import('./draw'); await D.readyFor(p); const S = sizes(p); const files: string[] = [];
  for (const [i, s] of all.stacks.entries()) {
    goOn(); const c = document.createElement('canvas'); c.width = S.w; c.height = S.h; const g = c.getContext('2d')!; D.drawBars(g, p, S.w, S.h); for (const { l, share } of s) D.drawLayer(g, l, S.w, S.h, share);
    const b = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png')); if (!b) throw new Error('the text could not be drawn'); files.push(await work.put(`over${String(i).padStart(5, '0')}.png`, new Uint8Array(await b.arrayBuffer())));
  }
  return all.of.map((i) => files[i]);
}
