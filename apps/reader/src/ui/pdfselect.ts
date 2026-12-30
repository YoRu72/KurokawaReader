// Selecting in a PDF: what is not the browser's own. It finds the letters by itself (each word's box holds the part of the page
// nearest to it, see src/pdfreach.ts); here the selection is painted, a line as one even band, and kept when the page
// under it is laid out again, and a hold or a double click far from any word selects nothing.
import type { PdfViewer } from '../formats/pdf';
import { pickedLines, wordRect } from '../pdfwords';

type Spot = { page: number; text: string; x: number; y: number; at: number };
const SVG = 'http://www.w3.org/2000/svg';

export function attachPdfSelection(viewer: PdfViewer): () => void {
  const scroll = viewer.scroll, root = viewer.root;
  // The bands, one drawing for each page (one path: bands that meet leave no seam), under the text layer of the page.
  const drawn = new Map<HTMLElement, SVGSVGElement>();
  const clear = () => { for (const svg of drawn.values()) svg.remove(); drawn.clear(); };
  const paint = (range: Range) => {
    const now = new Set<HTMLElement>();
    for (const { layer, lines } of pickedLines(range)) {
      const sheet = layer.parentElement; if (!sheet || !lines.length) continue;
      let svg = drawn.get(sheet);
      if (!svg) { svg = document.createElementNS(SVG, 'svg'); svg.setAttribute('class', 'pdf-sel'); svg.setAttribute('viewBox', '0 0 1 1'); svg.setAttribute('preserveAspectRatio', 'none'); svg.append(document.createElementNS(SVG, 'path')); sheet.append(svg); drawn.set(sheet, svg); }
      const d = lines.map(([x, y, w, h]) => `M${x.toFixed(5)} ${y.toFixed(5)}h${w.toFixed(5)}v${h.toFixed(5)}h${(-w).toFixed(5)}z`).join('');
      if (svg.firstElementChild!.getAttribute('d') !== d) svg.firstElementChild!.setAttribute('d', d);
      now.add(sheet);
    }
    for (const [sheet, svg] of drawn) if (!now.has(sheet)) { svg.remove(); drawn.delete(sheet); }
  };

  // Where the selection's two ends are, as words of pages: a page's text layer is made again when the zoom changes, and the
  // selection went with the old one.
  const spot = (node: Node | null, at: number): Spot | null => {
    const word = (node?.nodeType === 3 ? node.parentElement : null), page = word?.closest<HTMLElement>('.pdf-page');
    return word && page && word.parentElement?.classList.contains('textLayer') ? { page: Number(page.dataset.page), text: word.textContent!.trim(), x: parseFloat(word.style.left), y: parseFloat(word.style.top), at } : null;
  };
  // (By its place on the page, in hundredths of it: on a few pages the words are read in another order at another zoom.)
  const find = (s: Spot): Text | null => {
    let found: Node | null = null, near = Infinity;
    for (const word of (viewer.pageElement(s.page)?.querySelector('.textLayer')?.children ?? []) as HTMLCollectionOf<HTMLElement>) {
      if (word.textContent!.trim() !== s.text) continue;
      const far = Math.hypot(parseFloat(word.style.left) - s.x, parseFloat(word.style.top) - s.y); if (far < near) { near = far; found = word.firstChild; }
    }
    return found as Text | null;
  };
  let kept: { ends: [Spot, Spot]; nodes: Node[]; lost: boolean } | null = null;
  const lost = () => !!kept && (kept.lost ||= kept.nodes.some((n) => !n.isConnected));
  const putBack = () => {
    if (!kept || !lost()) return;
    const [a, b] = kept.ends.map(find); if (!a || !b) { kept = null; clear(); return; }
    kept.lost = false; kept.nodes = [a, b]; document.getSelection()?.setBaseAndExtent(a, Math.min(kept.ends[0].at, a.length), b, Math.min(kept.ends[1].at, b.length));
  };
  viewer.onText = putBack;
  viewer.keepsText = (n) => !!kept && (n - kept.ends[0].page) * (n - kept.ends[1].page) <= 0;

  let raf = 0;
  const read = () => {
    raf = 0;
    if (lost()) return;   // (its page is being laid out again: the bands stay, and the selection comes back with the words)
    const sel = document.getSelection(), range = sel?.rangeCount && !sel.isCollapsed ? sel.getRangeAt(0) : null;
    if (!sel || !range || !scroll.contains(range.commonAncestorContainer)) { kept = null; clear(); return; }
    const a = spot(sel.anchorNode, sel.anchorOffset), b = spot(sel.focusNode, sel.focusOffset);
    kept = a && b ? { ends: [a, b], nodes: [sel.anchorNode!, sel.focusNode!], lost: false } : null;
    paint(range);
  };
  const onChange = () => { if (!raf) raf = requestAnimationFrame(read); };

  // A press far from any word — a hold of the finger, a double click — picks nothing, though the blank is some word's; a drag
  // of the mouse begins anywhere. (Refused so, what was selected would stay: a tap on the blank lets it go.)
  let press = { x: 0, y: 0, touch: false, clicks: 1 };
  const near = (target: EventTarget | null): Element | null => {
    const word = (target instanceof Element ? target : target instanceof Node ? target.parentElement : null)?.closest('.textLayer > span'); if (!word) return null;
    const r = wordRect(word), far = Math.max(14, Math.min(r.width, r.height) * 0.9);
    return Math.hypot(Math.max(r.left - press.x, 0, press.x - r.right), Math.max(r.top - press.y, 0, press.y - r.bottom)) > far ? null : word;
  };
  const onPress = (e: PointerEvent) => { press = { x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch', clicks: 1 }; if (lost()) { kept = null; clear(); } };
  const onDown = (e: MouseEvent) => {
    press.clicks = e.detail; if (e.detail < 3 || e.button) return;
    // Three clicks take the paragraph. (The browser's own block here is one word's box.)
    const node = near(e.target)?.firstChild; if (!node) return;
    e.preventDefault(); void import('./selectgrow').then((m) => {
      const word = document.createRange(); word.selectNodeContents(node); const r = node.isConnected && m.whole(word, 2);
      if (r) document.getSelection()?.setBaseAndExtent(r.startContainer, r.startOffset, r.endContainer, r.endOffset);
    });
  };
  const onStart = (e: Event) => { if ((press.touch || press.clicks > 1) && (e.target as Element).closest?.('.textLayer') !== null && !near(e.target)) { e.preventDefault(); document.getSelection()?.removeAllRanges(); } };
  root.classList.add('own-sel'); if (/Android/.test(navigator.userAgent)) root.classList.add('by-place');
  document.addEventListener('selectionchange', onChange);
  scroll.addEventListener('pointerdown', onPress, { passive: true, capture: true });
  scroll.addEventListener('mousedown', onDown, true);
  scroll.addEventListener('selectstart', onStart);
  return () => {
    document.removeEventListener('selectionchange', onChange); cancelAnimationFrame(raf); clear(); kept = null;
    viewer.onText = undefined; viewer.keepsText = undefined; root.classList.remove('own-sel', 'by-place');
    scroll.removeEventListener('pointerdown', onPress, true); scroll.removeEventListener('mousedown', onDown, true); scroll.removeEventListener('selectstart', onStart);
  };
}
