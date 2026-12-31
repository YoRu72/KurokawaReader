// Where the words of a PDF page are, kept beside the elements of its text layer. An element's own box is no answer: it also
// holds the part of the page nearest to the word (src/pdfreach.ts), so that the selection goes where the finger is.
import type { Box } from './pdfreach';

/** A word where it is on the page (as it was written, upright, in its pixels at the scale of LayerSize): its letters' box;
 *  what follows them in its element (`gap`: the space, on the side the next word comes from); its line, and the line's band. */
export type WordPlace = Box & { gap: number; row: number; band: [number, number] };
/** The page a layer lies on: how far it is shown turned, and its size as it was written. */
export interface LayerSize { rot: number; w: number; h: number }

const places = new WeakMap<Element, WordPlace>(), sizes = new WeakMap<Element, LayerSize>();
export const keepPlace = (word: Element, at: WordPlace): void => { places.set(word, at); };
export const keepSize = (layer: Element, size: LayerSize): void => { sizes.set(layer, size); };
export const wordPlace = (word: Element): WordPlace | undefined => places.get(word);
const layerSize = (layer: Element): LayerSize | undefined => sizes.get(layer);

/** A box of the page as it was written, on the page as it is shown (turned or not): left, top, width and height, in fractions. */
function shownPart({ rot, w, h }: LayerSize, x: Box): [number, number, number, number] {
  const l = x.l / w, t = x.t / h, r = x.r / w, b = x.b / h;
  return rot === 90 ? [1 - b, l, b - t, r - l] : rot === 180 ? [1 - r, 1 - b, r - l, b - t] : rot === 270 ? [t, 1 - r, b - t, r - l] : [l, t, r - l, b - t];
}

/** A word's letters on the screen, with the space after them or without. */
export function wordRect(word: Element, space = false): DOMRect {
  const p = places.get(word), layer = word.parentElement, size = layer && sizes.get(layer);
  if (p && size) {
    const rtl = (word as HTMLElement).dir === 'rtl', o = layer.getBoundingClientRect();
    const [x, y, w, h] = shownPart(size, space ? { ...p, l: p.l - (rtl ? p.gap : 0), r: p.r + (rtl ? 0 : p.gap) } : p);
    return new DOMRect(o.left + x * o.width, o.top + y * o.height, w * o.width, h * o.height);
  }
  const r = document.createRange(); r.selectNodeContents(word); return r.getBoundingClientRect();
}

/** Whether a point of the screen is on the letters of a word, not only on the page round them: what a tap goes by. */
export function onLetters(target: EventTarget | null, x: number, y: number): boolean {
  const word = (target as Element | null)?.closest?.('.textLayer > span'); if (!word) return false;
  const r = wordRect(word); return x >= r.left - 2 && x <= r.right + 2 && y >= r.top - 2 && y <= r.bottom + 2;
}

/** A place in the text as one in a word's letters: a phone's handle, let go between two words, leaves the end of what is
 *  selected at the next word's element, before its first letter (or at the last one's, after it). */
export function inLetters(n: Node, at: number): [Node, number] {
  const text = n.nodeType === 1 && n.parentElement?.classList.contains('textLayer') ? (n.firstChild as Text | null) : null;
  return text?.nodeType === 3 ? [text, at ? text.length : 0] : [n, at];
}
/** `range` with its two ends so. */
export function letterRange(range: Range): Range {
  const r = document.createRange(); r.setStart(...inLetters(range.startContainer, range.startOffset)); r.setEnd(...inLetters(range.endContainer, range.endOffset)); return r;
}

/** A part of a layer, in fractions of the page as it is shown: left, top, width, height. */
export type Part = [number, number, number, number];
/** The lines picked by `range`, page by page: for each line one band from its first word to its last, as high as the line
 *  whatever its letters; `hair`: the part of that height taken off at each of the line's two edges, however the page is turned.
 *  (Read from the places kept: two rects at most are asked of the browser, for the words cut.) */
export function pickedLines(range: Range, hair = 0): { layer: HTMLElement; lines: Part[] }[] {
  range = letterRange(range);
  const anc = range.commonAncestorContainer, el = anc.nodeType === 1 ? (anc as Element) : anc.parentElement;
  const own = el?.closest<HTMLElement>('.textLayer');
  const layers = own ? [own] : Array.from(el?.querySelectorAll<HTMLElement>('.textLayer') ?? []).filter((l) => range.intersectsNode(l));
  return layers.map((layer) => {
    const size = sizes.get(layer), lines: Part[] = [], rows = new Map<number, (Box & { on: boolean; band: [number, number] })[]>();
    const o = layer.getBoundingClientRect();
    const onPage = (r: DOMRect): Part => [(r.left - o.left) / o.width, (r.top - o.top) / o.height, r.width / o.width, r.height / o.height];
    if (!size || !o.width) return { layer, lines };
    // (The words picked, by the places of the first and the last: the browser asked of each is slow on a page of thousands.)
    const kids = Array.from(layer.children as HTMLCollectionOf<HTMLElement>), place = (n: Node) => (layer.contains(n) ? kids.findIndex((k) => k.contains(n)) : null);
    const a = place(range.startContainer), z = place(range.endContainer);
    for (const [i, word] of kids.entries()) {
      const node = word.firstChild as Text | null; if (node?.nodeType !== 3) continue;
      const p = places.get(word); let on = a === -1 || z === -1 ? range.intersectsNode(node) : i >= (a ?? 0) && i <= (z ?? i), l = p?.l ?? 0, r = p?.r ?? 0;
      if (on) {
        const from = node === range.startContainer ? range.startOffset : 0, to = node === range.endContainer ? range.endOffset : node.length;
        on = !!node.data.slice(from, to).trim();
        if (on && (!p || node.data.slice(0, from).trim() || node.data.slice(to).trim())) {
          const cut = document.createRange(); cut.setStart(node, from); cut.setEnd(node, to); const c = onPage(cut.getBoundingClientRect());
          // (A column of vertical writing: its edges are its sides.)
          if (!p) { const i = !!word.dataset.v === !(size.rot % 180) ? 0 : 1; c[i] += c[i + 2] * hair; c[i + 2] *= 1 - 2 * hair; lines.push(c); continue; }
          // (The cut word's part, along the line as the page was written.)
          const [a, b] = size.rot === 90 ? [c[1], c[1] + c[3]] : size.rot === 180 ? [1 - c[0] - c[2], 1 - c[0]] : size.rot === 270 ? [1 - c[1] - c[3], 1 - c[1]] : [c[0], c[0] + c[2]];
          l = Math.max(l, a * size.w); r = Math.min(r, b * size.w);
        }
      }
      if (!p) continue;
      const row = rows.get(p.row); const w = { l, r, t: p.t, b: p.b, on, band: p.band }; if (row) row.push(w); else rows.set(p.row, [w]);
    }
    for (const row of rows.values()) {
      if (!row.some((w) => w.on)) continue;
      // (Words side by side make one band; a word between them that is not picked parts it — a line of two scripts —, and so
      // does the white between a table's cells.)
      let cur: Box | null = null; const [t, b] = row[0].band;
      const put = () => { if (cur) lines.push(shownPart(size, { ...cur, t: t + (b - t) * hair, b: b - (b - t) * hair })); cur = null; };
      for (const w of row.sort((x, y) => x.l + x.r - y.l - y.r)) {
        if (!w.on) { put(); continue; }
        if (cur && w.l - cur.r > (b - t) * 2) put();
        if (cur) cur = { l: Math.min(cur.l, w.l), r: Math.max(cur.r, w.r), t, b }; else cur = { l: w.l, r: w.r, t, b };
      }
      put();
    }
    return { layer, lines };
  });
}
/** The same lines, on the screen. */
export const pickedRects = (range: Range): DOMRect[] => pickedLines(range).flatMap(({ layer, lines }) => {
  const o = layer.getBoundingClientRect(); return lines.map(([x, y, w, h]) => new DOMRect(o.left + x * o.width, o.top + y * o.height, w * o.width, h * o.height));
});
