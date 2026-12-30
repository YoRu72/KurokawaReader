// Text without its readings.
/** Readings (furigana, pinyin: <rt>, <rp>) are not the text: what is copied, searched, highlighted or read
 *  aloud is the text without them. */
export const isReading = (n: Node | null): boolean => !!(n && (n.nodeType === 1 ? (n as Element) : n.parentElement)?.closest('rt, rp'));
/** A range's text without its readings, or null when it has none (the caller reads it as usual). */
export function withoutReadings(range: Range): string | null {
  const frag = range.cloneContents();
  if (!frag.querySelector('rt, rp')) return null;
  frag.querySelectorAll('rt, rp, .kr-note-badge').forEach((e) => e.remove());
  // (Paragraphs on lines of their own, as the browser's own copy sets them: they came out as one.)
  const w = document.createTreeWalker(frag, NodeFilter.SHOW_TEXT); for (let n = w.nextNode() as Text | null; n; n = w.nextNode() as Text | null) n.data = n.data.replace(/\s*\n\s*/g, ' ');
  frag.querySelectorAll('br, p, h1, h2, h3, h4, h5, h6, li, blockquote, div, dt, dd, tr').forEach((e) => e.after('\n'));
  return (frag.textContent ?? '').replace(/ *\n\s*/g, '\n').replace(/^\n+|\n+$/g, '');
}
/** An element's text without its readings. */
export function plainText(el: Element): string {
  if (!el.querySelector('rt, rp')) return el.textContent ?? '';
  let out = ''; const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (isReading(n) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
  for (let n = w.nextNode(); n; n = w.nextNode()) out += n.textContent ?? '';
  return out;
}

type Spot = [Text, number];
/** Words on the page that are not the text's own: a reading, a note's bubble. */
export const isMark = (n: Node): boolean => isReading(n) || !!n.parentElement?.closest('.kr-note-badge, script, style');
/** The first and the last letter picked: a range may begin or end at an element, or run into the next paragraph with no letter of it. */
export function lettersOf(range: Range): [Spot, Spot] | null {
  const root = range.commonAncestorContainer;
  if (root.nodeType === 3) return trimmed([root as Text, range.startOffset], [root as Text, range.endOffset]);
  const deepest = (n: Node): Node => { while (n.lastChild) n = n.lastChild; return n; };
  const walk = (back: boolean): Spot | null => {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), [c, o] = back ? [range.endContainer, range.endOffset] : [range.startContainer, range.startOffset];
    // (From the node at the range's end, inwards.)
    const beside = c.nodeType === 3 ? c : back ? (o ? deepest(c.childNodes[o - 1]) : null) : c.childNodes[o];
    w.currentNode = beside ?? (back ? c : deepest(c));
    for (let n: Node | null = beside?.nodeType === 3 ? beside : back ? w.previousNode() : w.nextNode(); n && range.intersectsNode(n); n = back ? w.previousNode() : w.nextNode()) {
      const t = n as Text, from = t === range.startContainer ? range.startOffset : 0, to = t === range.endContainer ? range.endOffset : t.length;
      const s = t.data.slice(from, to); if (isMark(t) || !s.trim()) continue;
      return [t, back ? from + s.trimEnd().length : to - s.trimStart().length];
    }
    return null;
  };
  const a = walk(false), b = a && walk(true); return a && b ? [a, b] : null;
}
function trimmed([n, a]: Spot, [m, b]: Spot): [Spot, Spot] | null {
  const s = n.data.slice(a, b); return s.trim() ? [[n, b - s.trimStart().length], [m, a + s.trimEnd().length]] : null;
}

/** The range from its first letter to its last. (Three clicks take a paragraph up to the start of the next, and an empty line of
 *  that one went into the picture made of the words, and with a chapter's last the place of a highlight was sought in the whole book.) */
export function lettersOnly(range: Range): Range {
  const e = lettersOf(range), r = range.cloneRange(); if (e) { r.setStart(...e[0]); r.setEnd(...e[1]); } return r;
}
