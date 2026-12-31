// The words of a quote, read from where they stand on the page: each paragraph on its own (`\n`), and in it each line the book broke
// (U+2028), a verse's two halves on one line with a sign between them (lay.ts sets them as a verse), and without what is the page's and
// not the text's — readings, and the numbers that call footnotes: in a quote, where there is no note to go to, they read as misprints.

/** Between the two halves of a verse, as poets' books write them on one line. */
const HALVES = ' *** ';
const NOTE = 'rt, rp, script, style, [epub\\:type~="noteref"], [role~="doc-noteref"], .noteref, .kr-note-badge', LINK = 'a[href^="#"], a[data-kr-link]';
/** What a note's call may be: a number, a sign or three, a letter; in brackets or not. */
const CALL = /^\s*([([{]?)\s*(?:[\d٠-٩۰-۹]{1,4}|[*†‡§¶]{1,3}|([a-z]))\s*[)\]}]?\s*$/i;
/** A bare raised number calls a note after a stop, a mark or a word; after a letter or two or a number it is a power, a unit's or
 *  an element's (mc², 10⁶), and before a word an isotope's (¹⁴C). */
const AFTER = /(?:[.,;:!?…،؛؟。、！？)\]”’"»」』\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]|\p{L}[\p{L}\p{M}]{2,})$/u;
const ARABIC = /[\u0600-\u06ff]/;

export function words(range: Range): string {
  const c = range.commonAncestorContainer, top = c.nodeType === 1 ? (c as Element) : c.parentElement; if (!top) return '';
  const styles = new Map<Element, CSSStyleDeclaration>(), style = (e: Element): CSSStyleDeclaration => styles.get(e) ?? (styles.set(e, getComputedStyle(e)), styles.get(e)!);
  const raised = (e: Element): boolean => { const s = style(e); return !!e.closest('sup') || /^(super|text-top|top)$/.test(s.verticalAlign) || parseFloat(s.verticalAlign) > 0 || (s.position === 'relative' && parseFloat(s.top) < 0); };
  let out = '';
  /** Whether `n` stands in a reading, in a note's call, or out of sight. */
  const left = (n: Text): boolean => {
    if (n.parentElement!.checkVisibility?.() === false) return true;
    for (let e = n.parentElement; e && e !== top.parentElement; e = e.parentElement) {
      if (e.matches(NOTE)) return true;
      if (!/^(inline|contents|ruby)/.test(style(e).display)) return false;
      const m = /^(SUP|A|SPAN|SMALL)$/i.test(e.tagName) && CALL.exec(e.textContent ?? ''); if (!m) continue;
      const linked = !!e.closest(LINK) || !!e.querySelector(LINK), up = raised(e);
      if (m[1] ? up || linked : up && (linked || (!m[2] && AFTER.test(/^[\p{L}\p{N}]/u.test(e.nextSibling?.textContent ?? '') ? out : out.trimEnd())))) return true;
    }
    return false;
  };
  /** A box beside others and not under them: a table's cell, a verse's half. */
  const beside = (e: Element | undefined): boolean => !!e && (/^(table-cell|inline-(block|flex|grid))$/.test(style(e).display) || style(e).float !== 'none' || /^(inline-)?(flex|grid)$/.test(style(e.parentElement!).display));
  /** What stands between two pieces of the text: nothing, a new line, or, side by side, a space — a verse's halves, their sign. */
  const between = (a: Text, b: Text): string => {
    const r = document.createRange(); r.setStart(a, 0); r.setEnd(b, 0); const all = r.commonAncestorContainer;
    const up = (n: Node): Element[] => { const es: Element[] = []; for (let e = n.parentElement; e && e !== all; e = e.parentElement) es.push(e); return es; };
    const A = up(a), B = up(b), x = A[A.length - 1], y = B[B.length - 1]; if (x?.matches('.h1') && y?.matches('.h2')) return HALVES;
    const inline = (e: Element): boolean => /^(inline|contents|ruby)/.test(style(e).display);
    // (A first letter that floats, or a box in a line of words, parts nothing.)
    if (!beside(x) || !beside(y)) return [...A, ...B].some((e) => !inline(e) && style(e).float === 'none') ? '\n' : '';
    const p = x!.getBoundingClientRect(), q = y!.getBoundingClientRect(), row = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > Math.min(p.height, q.height) / 2;
    const [m, n] = [x!, y!].map((e) => (ARABIC.test(e.textContent!) ? e.textContent!.trim().length : 0)); if (row && (all as Element).children.length === 2 && Math.min(m, n) > Math.max(m, n) / 2) return HALVES;
    return inline(x!) && inline(y!) ? '' : row ? ' ' : '\n';
  };
  const w = document.createTreeWalker(top, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT); let last: Text | null = null, lines = 0, cut = false;
  for (let n: Node | null = c.nodeType === 3 ? c : w.nextNode(); n; n = c.nodeType === 3 ? null : w.nextNode()) {
    if (!range.intersectsNode(n)) { if (last) break; continue; }
    if (n.nodeType === 1) { if ((n as Element).tagName === 'BR') lines++; continue; }
    const x = n as Text; let s = x.data.slice(x === range.startContainer ? range.startOffset : 0, x === range.endContainer ? range.endOffset : undefined); if (!s) continue;
    if (left(x)) { cut = true; continue; }
    const pre = /^pre/.test(style(x.parentElement!).whiteSpace); if (!s.trim()) { if (pre && s.includes('\n')) lines += s.split('\n').length - 1; else if (last) out += ' '; continue; }
    // (Halves kept apart by a row of spaces.)
    if (pre) s = s.replace(/\n/g, '\u2028'); else s = s.replace(/([\u0600-\u06ff])\s*(?:[\u00a0\u2003]\s*){3,}([\u0600-\u06ff])/g, `$1${HALVES}$2`).replace(/[^\S\u00a0\u202f]+/g, ' ');
    if (last) { const gap = between(last, x); out += lines && gap !== '\n' ? '\u2028'.repeat(lines) : gap; }
    if (cut && /^[.,;:!?،؛؟)»”]/.test(s)) out = out.trimEnd();
    out += s; last = x; lines = 0; cut = false;
  }
  // (An empty line, too, parts paragraphs.)
  return out.replace(/[^\S\n\u2028\u00a0\u202f]+/g, ' ').replace(/\s*(?:\n|\u2028\s*\u2028)\s*/g, '\n').replace(/ ?\u2028 ?/g, '\u2028').trim();
}
