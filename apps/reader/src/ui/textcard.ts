// "Text as image" (صوِّر النص): renders a selected passage onto a canvas that
// copies the reader's current look — page colour (or override), background
// picture, texture, warmth and dimming, the reading font and its size — either
// as a plain snap (just the text, like a screenshot) or as a quote card with
// the book's title and author. The canvas is shown at once; PNG encoding only
// happens when the reader saves, shares or copies it.
import { getSettings, updateSettings, loadBgImage } from '../settings';
import { isRtlText, t } from '../i18n';
import { canvasToBlob, saveImage, shareFile, copyImage } from './share';
import { h, icon, openSheet, toast } from './dom';
import type { QuoteOf, QuotePart } from '../quote/sheet';

export interface TextCardOptions { text: string; title: string; author?: string; appName: string; style?: 'plain' | 'card';
  /** The words as the book sets them (styledBlocks), drawn so when `bookFormat` is on; else the plain text in the reader's look. */
  blocks?: SnapBlock[]; bookFormat?: boolean;
  /** A picture the selection touched (see pictureNear): drawn before the text, after it, or between its two parts. */
  picture?: PictureNear; pictureOn?: boolean;
  /** The words as the page holds them (pageSnap): set again beside the page, so the picture reads like the page, when
   *  `reading` is on («Use my reading settings»). */
  page?: PageSnap; reading?: boolean }
/** A picture beside the words picked: inside the selection (the words before it and after it apart), right after
 *  them, or right before them — with whether it is shown unasked: yes unless it only comes before. */
export interface PictureNear { img: HTMLImageElement; where: 'inside' | 'after' | 'before'; before?: string; after?: string }
const isPic = (n: Node): n is HTMLImageElement => n instanceof HTMLImageElement && n.naturalWidth > 0;
const hasWords = (n: Node): boolean => n.nodeType === Node.TEXT_NODE && !!n.textContent?.trim();
export function pictureNear(range: Range | undefined): PictureNear | null {
  if (!range || range.collapsed) return null;
  const root = range.commonAncestorContainer.ownerDocument ?? document;
  // (A picture within the words picked: the first one.)
  const walker = root.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_ELEMENT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (isPic(n) && range.intersectsNode(n) && range.comparePoint(n, 0) === 0) {
    const r1 = range.cloneRange(); r1.setEndBefore(n); const r2 = range.cloneRange(); r2.setStartAfter(n);
    return { img: n, where: 'inside', before: r1.toString().trim(), after: r2.toString().trim() };
  }
  // (The next thing after the words with anything in it: a picture, or words — then there is none after.)
  const scan = (dir: 'forward' | 'back'): HTMLImageElement | null => {
    const w = root.createTreeWalker(root.body ?? root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    w.currentNode = dir === 'forward' ? range.endContainer : range.startContainer;
    for (let n = dir === 'forward' ? w.nextNode() : w.previousNode(), k = 0; n && k < 400; n = dir === 'forward' ? w.nextNode() : w.previousNode(), k++) {
      if (dir === 'forward' ? range.comparePoint(n, 0) <= 0 : range.comparePoint(n, 0) >= 0) continue;
      if (isPic(n)) return n;
      if (hasWords(n)) return null;
    }
    return null;
  };
  const after = scan('forward'); if (after) return { img: after, where: 'after' };
  const before = scan('back'); if (before) return { img: before, where: 'before' };
  return null;
}
export const pictureOnByDefault = (p: PictureNear | null): boolean => !!p && p.where !== 'before';

/** A block of the words picked as the book sets it: its alignment, first-line indent (a share of the text's size) and
 *  direction, and its runs of text each with its weight, slant, size (a share of the reader's) and face. */
export interface SnapRun { text: string; bold: boolean; italic: boolean; scale: number; family: string }
export interface SnapBlock { align: 'start' | 'center' | 'end' | 'justify'; indent: number; rtl: boolean; runs: SnapRun[] }
const BLOCK = 'p, li, h1, h2, h3, h4, h5, h6, blockquote, dd, dt, figcaption, td, th, pre, div';
/** The words of `range` as the page shows them (read at once: a selection does not last). The alignment is the book's
 *  own (its centred, right-aligned and justified blocks — src/formats/titles.ts marks), else at the start. */
export function styledBlocks(range: Range | undefined, base: number): SnapBlock[] | undefined {
  if (!range || range.collapsed) return undefined;
  const root = range.commonAncestorContainer;
  const w = document.createTreeWalker(root.nodeType === 1 ? root : root.parentNode!, NodeFilter.SHOW_TEXT);
  const out: SnapBlock[] = []; let cur: Element | null = null;
  for (let n = w.nextNode() as Text | null; n; n = w.nextNode() as Text | null) {
    if (!range.intersectsNode(n)) continue;
    const el = n.parentElement; if (!el || el.closest('rt, rp, script, style')) continue;
    const a = n === range.startContainer ? range.startOffset : 0, b = n === range.endContainer ? range.endOffset : n.data.length;
    const text = n.data.slice(a, b).replace(/\s+/g, ' '); if (!text) continue;
    const blk = el.closest(BLOCK) ?? el;
    if (blk !== cur) {
      cur = blk; const cs = getComputedStyle(blk);
      const mark = blk.closest('[data-kr-align]')?.getAttribute('data-kr-align');
      const align = mark === 'center' ? 'center' : mark === 'right' || mark === 'end' ? 'end' : mark === 'justify' || (cs.textAlign === 'justify' && !blk.hasAttribute('data-kr-rag')) ? 'justify' : 'start';
      out.push({ align, indent: (parseFloat(cs.textIndent) || 0) / (parseFloat(cs.fontSize) || base), rtl: cs.direction === 'rtl', runs: [] });
    }
    const cs = getComputedStyle(el);
    out[out.length - 1].runs.push({ text, bold: (parseInt(cs.fontWeight, 10) || 400) >= 600, italic: cs.fontStyle !== 'normal', scale: (parseFloat(cs.fontSize) || base) / base, family: cs.fontFamily });
  }
  for (const bl of out) { const f = bl.runs[0]; if (f) f.text = f.text.trimStart(); const l = bl.runs[bl.runs.length - 1]; if (l) l.text = l.text.trimEnd(); }
  return out.filter((bl) => bl.runs.some((r) => r.text.trim()));
}

/** The words picked, kept to be set again as the page sets them (setAsPage): a copy of them with the book's own
 *  markup (bold, italic, paragraphs, its alignment marks), and the block on the page they came from — the copy is laid
 *  out beside it, at its width, so the reader's settings and the book's styles reach it as they reach the page. */
export interface PageSnap { copy: HTMLElement; block: HTMLElement; text: string; dropCapGuard: boolean }
export function pageSnap(range: Range | undefined, text: string): PageSnap | undefined {
  if (!range || range.collapsed) return undefined;
  const c = range.commonAncestorContainer; const el = (c.nodeType === 1 ? c : c.parentElement) as HTMLElement | null;
  const block = el?.closest<HTMLElement>(BLOCK);
  if (!el || !block || !block.closest('.kr-content')) return undefined;
  // (The copy: the block and the elements between it and the words, each without its other children, around the words.)
  const copy = block.cloneNode(false) as HTMLElement; let inner: HTMLElement = copy;
  const chain: HTMLElement[] = []; for (let e: HTMLElement | null = el; e && e !== block; e = e.parentElement) chain.unshift(e);
  for (const e of chain) inner = inner.appendChild(e.cloneNode(false) as HTMLElement);
  inner.append(range.cloneContents());
  // (A first paragraph of the chapter not in the words: the copy's first paragraph is not given the drop cap.)
  const fp = block.tagName === 'P' ? null : block.querySelector('p');
  return { copy, block, text, dropCapGuard: !!fp && !range.intersectsNode(fp) };
}

/** A piece of text set by the page: where its box starts and its baseline (CSS px, from the copy's content box), how. */
interface Placed { text: string; x: number; r: number; anchor: 'left' | 'right' | 'center'; just: boolean; edge: number; base: number; top: number; bottom: number; font: string; size: number; color: string; ls: number; rtl: boolean }
interface PageSet { items: Placed[]; w: number; h: number; pic?: { x: number; y: number; w: number; h: number } }
// (A piece: one Japanese, Chinese or Korean letter — justified between letters —, or the letters between two spaces.)
const SEG = /[\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]|[^\s\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]+/g;
const NO_HYPHEN_AFTER = /[-\u2010-\u2015/\u00AD]$/;
/** The words set by the page itself: the copy (or, without the book's formatting, its words as plain paragraphs) put
 *  beside the block it came from, hidden, at its width — so the reader's face, size, line height, alignment, indent,
 *  paragraph spacing, hyphenation, word and letter spacing, direction and colours, and smart justify's judgement, all
 *  apply — read word by word, and taken away again in the same task (never painted). */
async function setAsPage(ps: PageSnap, bookFormat: boolean, pic: PictureNear | null, maxLines = 60): Promise<PageSet | null> {
  if (!ps.block.isConnected) return null;
  const sj = await import('./smartjustify');
  if (!ps.block.isConnected) return null;
  let host: HTMLElement;
  if (bookFormat) host = ps.copy.cloneNode(true) as HTMLElement;
  else {
    // (The copy's own words, block by block: its no-break spaces kept — a one-letter word held to the next as on the page;
    // its line breaks kept — a <br>, a new line of a plain text or a <pre> — as LS until set again as <br>; and the
    // picture drawn inside the words kept in its place between them, as OBJ.)
    host = ps.block.cloneNode(false) as HTMLElement;
    const LS = '\u2028', OBJ = '\uFFFC';
    const leaves = [...ps.copy.querySelectorAll(BLOCK)].filter((e) => !e.querySelector(BLOCK));
    const flat = (x: string) => x.replace(/[ \t\n\r\f]+/g, ' ').replace(/ ?\u2028 ?/g, LS).replace(/^\s+|\s+$/g, '');
    const isPic = (e: Element) => pic?.where === 'inside' && e instanceof HTMLImageElement && (pic.img.id ? e.id === pic.img.id : e.getAttribute('src') === pic.img.getAttribute('src'));
    const words = (e: Element) => {
      const c = e.cloneNode(true) as Element; c.querySelectorAll('rt, rp, script, style').forEach((x) => x.remove());
      c.querySelectorAll('br').forEach((x) => x.replaceWith(LS)); c.querySelectorAll('img').forEach((x) => { if (isPic(x)) x.replaceWith(OBJ); });
      const t = c.textContent ?? ''; return e.closest('pre, .kr-txt') ? t.replace(/\r?\n/g, LS) : t;
    };
    const fill = (into: HTMLElement, x: string) => x.split(OBJ).forEach((part, i) => {
      if (i) into.append(pic!.img.cloneNode(false));
      part.split(LS).forEach((line, j) => { if (j) into.append(document.createElement('br')); if (line) into.append(line); });
    });
    let paras: (string | Element)[] = leaves.length ? [...ps.copy.querySelectorAll(`${BLOCK}, img`)].flatMap((e): (string | Element)[] => (e.tagName === 'IMG' ? (isPic(e) && !leaves.some((l) => l.contains(e)) ? [e.cloneNode(false) as Element] : []) : leaves.includes(e) ? [flat(words(e))] : [])) : [flat(words(ps.copy))];
    paras = paras.filter(Boolean);
    if (!paras.some((x) => typeof x === 'string')) paras = ps.text.replace(/\r/g, '').split(/\n+/).map(flat).filter(Boolean);
    if (/^(P|LI|DD|DT|H[1-6]|FIGCAPTION|TD|TH|PRE|BLOCKQUOTE)$/.test(host.tagName)) paras.forEach((x, i) => { if (i && typeof x === 'string') host.append(' '); if (typeof x === 'string') fill(host, x); else host.append(x); });
    else for (const x of paras) { if (typeof x === 'string') { const p = document.createElement('p'); fill(p, x); host.append(p); } else host.append(x); }
  }
  if (ps.dropCapGuard) host.prepend(document.createElement('p'));
  const bcs = getComputedStyle(ps.block);
  const width = parseFloat(bcs.width) || ps.block.clientWidth;
  // (Pictures in the words: the one drawn inside them keeps its place, the others are left out.)
  let slot: HTMLElement | null = null;
  for (const im of host.querySelectorAll<HTMLElement>('img, svg, video, canvas, picture')) {
    if (!slot && pic?.where === 'inside' && im instanceof HTMLImageElement && (pic.img.id ? im.id === pic.img.id : im.getAttribute('src') === pic.img.getAttribute('src'))) {
      const ratio = pic.img.naturalHeight / Math.max(1, pic.img.naturalWidth);
      slot = document.createElement('div'); slot.style.cssText = `display:block !important;width:100% !important;height:${Math.round(Math.min(width * ratio, width * 1.6))}px !important;margin:.4em 0 !important;padding:0 !important`;   // (!important: the book's and the reader's rules for empty blocks)
      im.replaceWith(slot);
    } else im.style.display = 'none';
  }
  // (Its ids taken off: the page's own are the ones looked up.)
  host.removeAttribute('id'); host.querySelectorAll('[id]').forEach((e) => e.removeAttribute('id'));
  Object.assign(host.style, { position: 'absolute', visibility: 'hidden', pointerEvents: 'none', left: '0', top: '0', margin: '0', boxSizing: bcs.boxSizing, width: bcs.width, maxWidth: 'none', height: 'auto', maxHeight: 'none', overflow: 'visible', columnCount: 'auto', transform: 'none' });
  ps.block.after(host);
  try {
    // (The copy's gaps made even as the page's are: a paragraph set again from the middle has other lines.)
    const align = document.querySelector<HTMLElement>('.reader')?.dataset.align;
    // (The host only when it is a paragraph itself: the page never judges the div a run of paragraphs is in — judged, one
    // wide gap anywhere set every paragraph in it ragged.)
    const paras = [...(host.matches(sj.PARAGRAPHS) ? [host] : []), ...host.querySelectorAll<HTMLElement>(sj.PARAGRAPHS)].filter(sj.holdsWords);
    if (align !== 'start' && align !== 'center') sj.settle(paras);
    const hcs = getComputedStyle(host); const hr = host.getBoundingClientRect();
    const left = hr.left + (parseFloat(hcs.borderLeftWidth) || 0) + (parseFloat(hcs.paddingLeft) || 0);
    const cw = host.clientWidth - (parseFloat(hcs.paddingLeft) || 0) - (parseFloat(hcs.paddingRight) || 0);
    const meter = document.createElement('canvas').getContext('2d')!;
    const items: Placed[] = []; const rg = document.createRange();
    // (The block a word is set in: its content box's ends, where a justified line of it reaches.)
    const boxes = new Map<Element, { l: number; r: number }>();
    const boxOf = (e: Element) => {
      let b: Element = e; while (b !== host && b.parentElement && getComputedStyle(b).display.startsWith('inline')) b = b.parentElement;
      let v = boxes.get(b);
      if (!v) { const bs = getComputedStyle(b); const br = b.getBoundingClientRect(); v = { l: br.left + (parseFloat(bs.borderLeftWidth) || 0) + (parseFloat(bs.paddingLeft) || 0) - left, r: br.right - (parseFloat(bs.borderRightWidth) || 0) - (parseFloat(bs.paddingRight) || 0) - left }; boxes.set(b, v); }
      return v;
    };
    const w = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode() as Text | null; n; n = w.nextNode() as Text | null) {
      const el = n.parentElement; if (!el || el.closest('script, style') || !n.data.trim()) continue;
      const cs = getComputedStyle(el); if (cs.display === 'none') continue;
      const size = parseFloat(cs.fontSize) || 16;
      const font = `${cs.fontStyle === 'normal' ? '' : 'italic '}${cs.fontWeight} SIZEpx ${cs.fontFamily}`;
      meter.font = font.replace('SIZE', String(size));
      const ls = cs.direction === 'rtl' ? 0 : parseFloat(cs.letterSpacing) || 0;
      const tt = cs.textTransform; const tx = (x: string) => (tt === 'uppercase' ? x.toUpperCase() : tt === 'lowercase' ? x.toLowerCase() : x).replace(/\u00AD/g, '');
      const ta = cs.textAlign; const rtl = cs.direction === 'rtl';
      // (Where a word alone on its line is held, should its drawn width differ from the page's: at the line's start, end or middle.)
      const anchor: Placed['anchor'] = ta === 'center' ? 'center' : ta === 'right' || (rtl ? ta !== 'left' && ta !== 'end' : ta === 'end') ? 'right' : 'left';
      const just = ta === 'justify' && !el.closest('[data-kr-rag]'); const box = boxOf(el); const edge = rtl ? box.l : box.r;
      const put = (text: string, r: DOMRect, right?: number) => {
        if (!text) return; const m = meter.measureText(text);
        // (A part ending a line with its hyphen: set so it ends where the page's hyphen ends.)
        const x = right === undefined ? r.left : right - m.width - ls * [...text].length;
        items.push({ text, x: x - left, r: (right ?? r.right) - left, anchor, just, edge, top: r.top - hr.top, bottom: r.bottom - hr.top, base: r.top - hr.top + (m.fontBoundingBoxAscent || size * 0.8), font, size, color: cs.color, ls, rtl });
      };
      SEG.lastIndex = 0;
      for (let m = SEG.exec(n.data); m; m = SEG.exec(n.data)) {
        rg.setStart(n, m.index); rg.setEnd(n, m.index + m[0].length);
        const rs = [...rg.getClientRects()].filter((r) => r.width > 0 || r.height > 0); if (!rs.length) continue;
        if (rs.every((r) => Math.abs(r.top - rs[0].top) < rs[0].height / 2)) {
          const r = rs.reduce((a, b) => (b.left < a.left ? b : a)); const rr = Math.max(...rs.map((x) => x.right)); put(tx(m[0]), new DOMRect(r.left, r.top, rr - r.left, r.height)); continue;
        }
        // (A word broken at a line's end — hyphenation —: each part where it is, a hyphen after the first.)
        const parts: { text: string; r: DOMRect; right: number }[] = []; let i = 0;
        for (const ch of m[0]) {
          rg.setStart(n, m.index + i); rg.setEnd(n, m.index + i + ch.length); i += ch.length;
          // (The letter's own box, the last: the first letter after the break also has the box of the hyphen the page drew before it.)
          const cr = [...rg.getClientRects()].filter((x) => x.height > 0); const r = cr[cr.length - 1] ?? rg.getBoundingClientRect(); const last = parts[parts.length - 1];
          if (!r.height || (last && Math.abs(r.top - last.r.top) < r.height / 2)) { if (last) { last.text += ch; if (r.height) last.right = Math.max(last.right, r.right); } continue; }
          parts.push({ text: ch, r, right: r.right });
        }
        parts.forEach((pt, k) => {
          let t = tx(pt.text); let right: number | undefined;
          if (k < parts.length - 1 && !NO_HYPHEN_AFTER.test(pt.text) && cs.direction !== 'rtl') { t += '-'; right = Math.max(...rs.filter((r) => Math.abs(r.top - pt.r.top) < pt.r.height / 2).map((r) => r.right)); }
          put(t, new DOMRect(pt.r.left, pt.r.top, pt.right - pt.r.left, pt.r.height), right);
        });
      }
    }
    if (!items.length) return null;
    // (At most `maxLines` lines of the reader's size: a long passage cut at a line.)
    const lineH = (parseFloat(hcs.lineHeight) || (parseFloat(hcs.fontSize) || 16) * 1.5);
    const top = Math.min(...items.map((x) => x.top));
    const cut = top + lineH * maxLines;
    const kept = items.filter((x) => x.top < cut);
    let bottom = Math.max(...kept.map((x) => x.bottom));
    let picBox: PageSet['pic'];
    // (A picture past the cut is not placed: it would be drawn below the words, over the card's footer — it then comes after them.)
    if (slot) { const r = slot.getBoundingClientRect(); if (r.top - hr.top < cut) { picBox = { x: r.left - left, y: r.top - hr.top - top, w: r.width, h: r.height }; bottom = Math.max(bottom, r.bottom - hr.top); } }
    for (const x of kept) { x.top -= top; x.bottom -= top; x.base -= top; }
    return { items: kept, w: cw, h: bottom - top, pic: picBox };
  } finally { host.remove(); }
}

/** Draws what setAsPage set, `sc` times its size, its top left at (x, y). */
function drawPage(ctx: CanvasRenderingContext2D, ps: PageSet, x: number, y: number, sc: number, pic: HTMLImageElement | null): void {
  ctx.save(); ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  const style = (it: Placed) => {
    ctx.font = it.font.replace('SIZE', String(Math.round(it.size * sc)));
    ctx.fillStyle = it.color; ctx.direction = it.rtl ? 'rtl' : 'ltr';
    if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${it.ls * sc}px`;
  };
  // (Drawn larger than the page, a word is not always the page's width times the scale: with hinting the page's small
  // letters are rounded to whole pixels, some 5 % wider. A justified line's words are set between the page's ends of that
  // line, the difference shared out among its spaces, so it still ends at the edge; any other line keeps its words'
  // spacing, scaled as its words are, from the end it is aligned to — a ragged line is not stretched to the page's length.)
  const lines: Placed[][] = [];
  for (const it of [...ps.items].sort((a, b) => a.top - b.top)) {
    const l = lines[lines.length - 1]; const h = (it.bottom - it.top) / 2;
    if (l && Math.abs(l[0].top - it.top) < h) l.push(it); else lines.push([it]);
  }
  for (const l of lines) {
    l.sort((a, b) => a.x - b.x);
    const w = l.map((it) => { style(it); return ctx.measureText(it.text).width; });
    const gaps = l.slice(1).map((it, k) => (it.x - l[k].r) * sc);
    const spaces = gaps.filter((g) => g > 0.5 * sc).length;
    const sumW = w.reduce((a, b) => a + b, 0), sumD = l.reduce((a, it) => a + (it.r - it.x) * sc, 0);
    const first = l[0], lastIt = l[l.length - 1];
    const justified = l.length > 1 && l.some((it) => it.just) && (first.rtl ? Math.abs(first.x - first.edge) < 1.5 : Math.abs(lastIt.r - lastIt.edge) < 1.5);
    const xs: number[] = [];
    if (justified) {
      const err = sumW - sumD;
      xs.push(first.x * sc);
      for (let k = 1; k < l.length; k++) {
        // (Only between words: a word whose letters differ in weight or slant is drawn in pieces that touch.)
        const share = spaces ? (gaps[k - 1] > 0.5 * sc ? err / spaces : 0) : err / (l.length - 1);
        xs.push(xs[k - 1] + w[k - 1] + Math.max(0, gaps[k - 1] - share));
      }
    } else {
      const f = sumD > 0 ? sumW / sumD : 1;
      let at = 0; const rel = l.map((_, k) => { const v = at; at += w[k] + (k < gaps.length ? gaps[k] * f : 0); return v; });
      const anchor = first.anchor;
      const start = anchor === 'right' ? lastIt.r * sc - at : anchor === 'center' ? (first.x + lastIt.r) / 2 * sc - at / 2 : first.x * sc;
      rel.forEach((v) => xs.push(start + v));
    }
    l.forEach((it, k) => { style(it); ctx.fillText(it.text, x + xs[k], y + it.base * sc); });
  }
  if (ps.pic && pic) { const b = ps.pic; ctx.beginPath(); ctx.roundRect(x + b.x * sc, y + b.y * sc, b.w * sc, b.h * sc, 18); ctx.clip(); try { ctx.drawImage(pic, x + b.x * sc, y + b.y * sc, b.w * sc, b.h * sc); } catch { /* tainted: skipped */ } }
  ctx.restore();
}

interface Piece { text: string; font: string; w: number }
interface Word { pieces: Piece[]; w: number }
interface SetLine { words: Word[]; w: number; size: number; last: boolean; first: boolean; block: SnapBlock; space: number }
const fontOf = (r: SnapRun, size: number) => `${r.italic ? 'italic ' : ''}${r.bold ? '700 ' : ''}${Math.round(size * r.scale)}px ${r.family}`;
/** Each block's lines, words kept whole (a word whose pieces differ in weight or slant one word). */
function setBlocks(ctx: CanvasRenderingContext2D, blocks: SnapBlock[], maxW: number, size: number, maxLines = 60): SetLine[][] {
  let count = 0; const all: SetLine[][] = [];
  for (const bl of blocks) {
    const words: Word[] = []; let cur: Word | null = null;
    for (const r of bl.runs) for (const part of r.text.split(/(\s+)/)) {
      if (!part) continue;
      if (/^\s+$/.test(part)) { cur = null; continue; }
      ctx.font = fontOf(r, size); const pc = { text: part, font: ctx.font, w: ctx.measureText(part).width };
      if (!cur) { cur = { pieces: [], w: 0 }; words.push(cur); }
      cur.pieces.push(pc); cur.w += pc.w;
    }
    const sizeOf = (ws: Word[]) => Math.max(size, ...ws.flatMap((x) => x.pieces.map((p) => parseFloat(/(\d+)px/.exec(p.font)?.[1] ?? '0'))));
    // (The space of the block's own face, not a generic serif's: wider there, it opened every gap.)
    ctx.font = words[0]?.pieces[0]?.font ?? `${size}px serif`; const space = ctx.measureText(' ').width;
    // (Justified, a line takes in one more word if its spaces may close to 80 %: fewer lines stretched far.)
    const minSpace = bl.align === 'justify' ? space * 0.8 : space;
    const lines: SetLine[] = []; let line: Word[] = [], ww = 0;
    const indent = Math.max(0, bl.indent * size);
    const end = (last: boolean) => { lines.push({ words: line, w: ww + space * (line.length - 1), size: sizeOf(line), last, first: !lines.length, block: bl, space }); line = []; ww = 0; };
    for (const wd of words) {
      const room = maxW - (lines.length ? 0 : indent);
      if (line.length && ww + wd.w + minSpace * line.length > room) end(false);
      ww += wd.w; line.push(wd);
    }
    if (line.length) end(true);
    count += lines.length; all.push(lines);
    if (count >= maxLines) break;
  }
  return all;
}

interface Look { bg: string; fg: string; dim: string; rule: string; font: string; fontRtl: string; size: number; lh: number; align: string; gapMax: number }

function look(): Look {
  const el = document.querySelector('.reader') as HTMLElement | null;
  const cs = el ? getComputedStyle(el) : null;
  const get = (v: string, d: string) => cs?.getPropertyValue(v).trim() || d;
  return {
    bg: get('--r-bg', '#1b1b1b'), fg: get('--r-fg', '#d2d2d2'), dim: get('--r-dim', '#8f8f8f'), rule: get('--r-rule', '#303030'),
    font: get('--r-font', "'Merriweather', serif"), fontRtl: get('--r-font-rtl', "'Uthman TN1', serif"),
    size: parseFloat(get('--r-size', '19')) || 19, lh: parseFloat(get('--r-lh', '1.7')) || 1.7, align: get('--r-align', 'start'), gapMax: parseFloat(get('--r-gap-max', '0.7')) || 0.7,
  };
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const para of text.replace(/\r/g, '').split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) { lines.push(''); continue; }
    let line = '';
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = w; } else line = test;
    }
    lines.push(line);
  }
  return lines;
}

/** Background picture, texture and comfort overlays, as the reader shows them. */
async function paintBackground(ctx: CanvasRenderingContext2D, W: number, H: number, L: Look): Promise<void> {
  const s = getSettings();
  ctx.fillStyle = L.bg; ctx.fillRect(0, 0, W, H);
  if (s.bgImage) {
    try {
      const url = await loadBgImage();
      if (url) {
        const img = new Image(); img.src = url; await img.decode();
        const scale = Math.max(W / img.width, H / img.height) * 1.04;
        const w = img.width * scale, hh = img.height * scale;
        ctx.save(); ctx.globalAlpha = s.bgImageOpacity; if (s.bgBlur) ctx.filter = `blur(${s.bgBlur * (W / 480)}px)`;
        ctx.drawImage(img, (W - w) / 2, (H - hh) / 2, w, hh); ctx.restore();
        if (s.bgShade) { ctx.save(); ctx.globalAlpha = s.bgImageOpacity * s.bgShade; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); ctx.restore(); }
      }
    } catch { /* picture is optional */ }
  }
  if (s.texture === 'paper' || s.texture === 'parchment') {
    // grain: sparse translucent specks
    ctx.save(); ctx.globalAlpha = s.textureOpacity * 0.5;
    const n = Math.floor((W * H) / 180);
    for (let i = 0; i < n; i++) { const v = Math.random() > 0.5 ? 255 : 0; ctx.fillStyle = `rgba(${v},${v},${v},${0.08 + Math.random() * 0.1})`; ctx.fillRect(Math.random() * W, Math.random() * H, 2, 2); }
    if (s.texture === 'parchment') {
      const g = ctx.createRadialGradient(W * 0.2, H * 0.1, 0, W * 0.2, H * 0.1, W * 0.6); g.addColorStop(0, 'rgba(255,210,140,.14)'); g.addColorStop(1, 'rgba(255,210,140,0)');
      ctx.globalAlpha = s.textureOpacity; ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      const g2 = ctx.createRadialGradient(W * 0.8, H * 0.9, 0, W * 0.8, H * 0.9, W * 0.6); g2.addColorStop(0, 'rgba(120,70,20,.18)'); g2.addColorStop(1, 'rgba(120,70,20,0)');
      ctx.fillStyle = g2; ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();
  } else if (s.texture === 'linen') {
    ctx.save(); ctx.globalAlpha = s.textureOpacity; const step = 3 * (W / 480);
    ctx.fillStyle = 'rgba(255,255,255,.035)'; for (let y = 0; y < H; y += step) ctx.fillRect(0, y, W, 1);
    ctx.fillStyle = 'rgba(0,0,0,.05)'; for (let x = 0; x < W; x += step) ctx.fillRect(x, 0, 1, H);
    ctx.restore();
  }
  if (s.warmth > 0) { ctx.save(); ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = `rgba(255,170,60,${s.warmth})`; ctx.fillRect(0, 0, W, H); ctx.restore(); }
  if (s.dimOverlay > 0) { ctx.fillStyle = `rgba(0,0,0,${s.dimOverlay})`; ctx.fillRect(0, 0, W, H); }
}

/** Draws the snapshot; returns the canvas (cheap to show, encode later). */
export async function renderTextCanvas(o: TextCardOptions): Promise<HTMLCanvasElement> {
  const s = getSettings();
  const L = look();
  const rtl = isRtlText(o.text);
  const family = rtl ? L.fontRtl : L.font;
  // Only wait for fonts if the one we need is not loaded yet.
  try { await document.fonts.load(`16px ${family}`); } catch { /* ignore */ }

  const W = 1080, pad = 84;
  const scale = W / Math.min(Math.max(window.innerWidth, 320), 720); // match on-screen proportions
  const fontSize = Math.round(L.size * scale);
  const lh = Math.round(fontSize * L.lh);
  const measure = document.createElement('canvas').getContext('2d')!;
  measure.font = `${fontSize}px ${family}`;
  const pic = o.picture && o.pictureOn ? o.picture : null;
  // («Use my reading settings»: the words set by the page itself, the picture the page at the text's width — or, the
  // page gone, set here as before.)
  const page = o.reading && o.page ? await setAsPage(o.page, !!o.bookFormat && !!o.blocks?.length, pic).catch(() => null) : null;
  // (Scaled so the reader's size comes out whole, the column centred in the picture's text width.)
  const sc = page ? Math.max(1, Math.round(L.size * ((W - pad * 2) / page.w))) / L.size : 1;
  const pageLeft = page ? pad + ((W - pad * 2) - page.w * sc) / 2 : pad;
  const set = !page && o.bookFormat && o.blocks?.length ? setBlocks(measure, o.blocks, W - pad * 2, fontSize) : null;
  // (With a picture inside the words: the words before it and after it as two runs, the picture between.)
  const runs: (string[] | 'pic')[] = [];
  const wrapText = (tx: string) => { const ls = wrap(measure, tx.trim(), W - pad * 2); const maxLines = 60; const out = ls.slice(0, maxLines); if (ls.length > maxLines) out[maxLines - 1] += ' …'; return out; };
  if (set || page) { if (pic?.where === 'before') runs.push('pic'); runs.push([]); if (pic && pic.where !== 'before' && !(page?.pic && pic.where === 'inside')) runs.push('pic'); }
  else if (pic?.where === 'inside') { if (pic.before) runs.push(wrapText(pic.before)); runs.push('pic'); if (pic.after) runs.push(wrapText(pic.after)); }
  else if (pic?.where === 'before') { runs.push('pic', wrapText(o.text)); }
  else { runs.push(wrapText(o.text)); if (pic) runs.push('pic'); }
  const picW = W - pad * 2; const picH = pic ? Math.round(Math.min(picW * (pic.img.naturalHeight / Math.max(1, pic.img.naturalWidth)), 1400)) : 0;
  const gap = Math.round(lh * 0.8);
  const plain = (o.style ?? s.snapStyle) === 'plain';
  // (Set as the book sets it: each line as high as its largest letters, a paragraph's breath between blocks.)
  const lineH = (ln: SetLine) => Math.round(ln.size * L.lh);
  const setH = set ? set.reduce((n, ls, i) => n + ls.reduce((m, ln) => m + lineH(ln), 0) + (i ? Math.round(fontSize * 0.5) : 0), 0) - (lh - fontSize) : 0;
  const pageH = page ? Math.round(page.h * sc) : 0;
  const textH = runs.reduce((n, r, i) => n + (r === 'pic' ? picH : page ? pageH : set ? setH : r.length * lh - (lh - fontSize)) + (i ? gap : 0), 0);
  const H = plain ? pad * 2 + textH : pad * 2 + 110 + textH + 150;
  const c = document.createElement('canvas');
  c.width = W; c.height = H; c.dataset.text = o.text; c.dataset.dir = rtl ? 'rtl' : 'ltr';   // (what it was given: for the tests)
  const ctx = c.getContext('2d')!;
  await paintBackground(ctx, W, H, L);

  const alignRight = rtl ? L.align !== 'end' && L.align !== 'left' : L.align === 'end' || L.align === 'right';
  const center = L.align === 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.direction = rtl ? 'rtl' : 'ltr';
  ctx.textAlign = center ? 'center' : alignRight ? 'right' : 'left';
  const x = center ? W / 2 : alignRight ? W - pad : pad;

  let y = pad + fontSize + (plain ? 0 : 110);
  if (!plain) {
    ctx.strokeStyle = L.rule; ctx.lineWidth = 2; ctx.strokeRect(pad / 2, pad / 2, W - pad, H - pad);
    ctx.fillStyle = L.dim; ctx.font = `${Math.round(fontSize * 2.6)}px ${family}`;
    ctx.fillText(rtl ? '«' : '“', x, pad + 70);
  }
  ctx.fillStyle = L.fg; ctx.font = `${fontSize}px ${family}`;
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i]; if (i) y += gap;
    if (r === 'pic') {
      // (The picture at the text's width, its corners rounded; one the page may not read is left out.)
      const top = y - fontSize; ctx.save(); ctx.beginPath(); const rad = 18; ctx.roundRect(pad, top, picW, picH, rad); ctx.clip();
      try { ctx.drawImage(pic!.img, pad, top, picW, picH); } catch { /* tainted: skipped */ } ctx.restore(); y += picH; continue;
    }
    if (page) { const top = y - fontSize; drawPage(ctx, page, pageLeft, top, sc, pic?.img ?? null); y = top + pageH + fontSize; ctx.font = `${fontSize}px ${family}`; ctx.fillStyle = L.fg; continue; }
    if (set) { y = drawSet(ctx, set, y, pad, W - pad * 2, fontSize, lineH, L.fg, L.gapMax) + fontSize; ctx.font = `${fontSize}px ${family}`; continue; }
    for (const line of r) { ctx.fillText(line, x, y); y += lh; }
    y -= lh - fontSize;
  }

  if (!plain) {
    const titleRtl = isRtlText(o.title);
    ctx.direction = titleRtl ? 'rtl' : 'ltr';
    ctx.textAlign = titleRtl ? 'right' : 'left';
    const tx = titleRtl ? W - pad : pad;
    ctx.fillStyle = L.fg; ctx.font = `600 30px ${titleRtl ? L.fontRtl : L.font}`;
    if (o.title) ctx.fillText(o.title, tx, H - pad - 34);
    ctx.fillStyle = L.dim; ctx.font = `26px ${titleRtl ? L.fontRtl : L.font}`;
    if (o.author) ctx.fillText(o.author, tx, H - pad + 2);
    ctx.direction = 'ltr'; ctx.textAlign = titleRtl ? 'left' : 'right';
    if (o.appName) { ctx.font = `24px Inter, system-ui, sans-serif`; ctx.fillText(o.appName, titleRtl ? pad : W - pad, H - pad - 10); }
  }
  return c;
}

/** Draws the set lines from `y` (the first baseline); returns the last baseline. Justified lines are spread only while a
 *  gap stays within a word space and 0.7 em (as src/ui/smartjustify.ts): a line that would open a river is left at the start. */
function drawSet(ctx: CanvasRenderingContext2D, set: SetLine[][], y: number, left: number, maxW: number, size: number, lineH: (l: SetLine) => number, fg: string, maxExtra = 0.7): number {
  ctx.fillStyle = fg; ctx.textBaseline = 'alphabetic';
  let first = true;
  const extraOf = (ln: SetLine) => { const gaps = ln.words.length - 1; return gaps > 0 ? (maxW - (ln.first ? Math.max(0, ln.block.indent * size) : 0) - ln.w) / gaps : 0; };
  set.forEach((lines, bi) => {
    if (bi) y += Math.round(size * 0.5);
    // (A paragraph one of whose lines would open a river is set ragged whole, as smart justify sets it on the page: not
    // one short line left among justified ones.)
    const rag = lines.some((ln) => ln.block.align === 'justify' && !ln.last && extraOf(ln) > maxExtra * size);
    for (const ln of lines) {
      if (!first) y += lineH(ln);
      first = false;
      const { align, rtl } = ln.block; const space = ln.space;
      const indent = ln.first ? Math.max(0, ln.block.indent * size) : 0;
      const room = maxW - indent; const gaps = ln.words.length - 1;
      let gapW = space;
      if (align === 'justify' && gaps > 0) { const ex = extraOf(ln); if (ex < 0 || (!rag && !ln.last)) gapW = space + ex; }
      const used = ln.w + (gapW - space) * gaps;
      let pos = indent + (align === 'center' ? (room - used) / 2 : align === 'end' ? room - used : 0);
      ctx.direction = rtl ? 'rtl' : 'ltr'; ctx.textAlign = rtl ? 'right' : 'left';
      for (const wd of ln.words) {
        let px = pos;
        for (const pc of wd.pieces) { ctx.font = pc.font; ctx.fillText(pc.text, rtl ? left + maxW - px : left + px, y); px += pc.w; }
        pos += wd.w + gapW;
      }
    }
  });
  ctx.direction = 'ltr';
  return y;
}

export async function renderTextCard(o: TextCardOptions): Promise<Blob> {
  return canvasToBlob(await renderTextCanvas(o), 'image/png');
}

/** The ways a passage can be pictured, when there is more than the card (a PDF: the page itself, cut out): the one
 *  shown first, each drawn when it is picked, the options each has under the preview, and the pick remembered. */
export type SnapKind = 'page' | 'card';
/** The card's title and author lines, editable under the preview: prefilled from the book; `change` redraws with
 *  them; `remember` keeps an author with the book; `useTitle` makes the title the book's shown one. */
export interface SnapNames { title: string; author: string; change(title: string, author: string): void; remember(author: string): Promise<void> | void; useTitle(title: string): Promise<void> | void }
export interface SnapChoice { kind: SnapKind; kinds: SnapKind[]; draw(kind: SnapKind): Promise<HTMLCanvasElement>; options(kind: SnapKind, redraw: () => void): HTMLElement | null; picked(kind: SnapKind): void }

/** Whether the sheet opens with the quote, the look picked last: its code is loaded first, so that it opens with it. */
export const quoteFirst = async (): Promise<boolean> => getSettings().snapQuote && import('../quote/sheet').then(() => true, () => false);

/** Preview the snapshot with Save / Share / Copy and a style switch (and, with `choice`, the kinds to choose from; with
 *  `quote`, one kind more: the words as a quote on an old page). `canvas` is the first picture; none: the quote comes first. */
export function showSnapshot(canvas: HTMLCanvasElement | null, filename: string, title: string, rerender: (style: 'plain' | 'card', pictureOn?: boolean, bookFormat?: boolean, reading?: boolean) => Promise<HTMLCanvasElement>, picture?: { has: boolean; on: boolean }, choice?: SnapChoice, format?: { has: boolean }, names?: SnapNames, reading?: { has: boolean }, quote?: QuoteOf): void {
  let part: Promise<QuotePart> | null = null;
  const sheet = openSheet(t('textAsImage'), t('close'), { onClose: () => void part?.then((q) => q.close(), () => undefined) });
  sheet.el.classList.add('snap-sheet');
  sheet.body.style.fontFamily = 'var(--font-ui)';
  const holder = h('div', { class: 'snap-holder' });
  let blob: Blob | null = null;
  // (A picture replaced is let go of at once: a page cut can be large.)
  const mount = (c: HTMLCanvasElement) => { const old = holder.firstChild as HTMLCanvasElement | null; holder.replaceChildren(c); c.className = 'snap-preview'; canvas = c; blob = null; if (old && old !== c) old.width = old.height = 0; };
  if (canvas) mount(canvas);
  let kind: SnapKind | 'quote' = canvas || !quote ? choice?.kind ?? 'card' : 'quote';
  const opts = h('div', { class: 'snap-options' });
  let seq = 0;
  const redraw = async () => { if (kind === 'quote') return; const my = ++seq; const c = kind === 'card' ? await rerender(getSettings().snapStyle, picOn, fmtOn, readOn) : await choice!.draw(kind); if (my === seq) mount(c); else c.width = c.height = 0; };
  const fillOpts = () => { opts.replaceChildren(); const o = kind === 'quote' ? null : choice?.options(kind, () => void redraw().catch((e) => toast(String((e as Error).message ?? e), 'error'))); if (o) opts.append(o); };
  // (The quote brings its own picture and fields, in place of the others while it is the one picked: src/quote/sheet.ts.)
  const asQuote = async () => { try { if (kind === 'quote') await (part ??= import('../quote/sheet').then((m) => m.quotePart(sheet, quote!))); } catch (e) { part = null; toast(String((e as Error).message ?? e), 'error'); } sheet.el.classList.toggle('quote-sheet', kind === 'quote' && !!part); };
  const kinds = [...(choice?.kinds ?? ['card' as const]), ...(quote ? ['quote' as const] : [])];
  if (kinds.length > 1) {
    const seg = h('div', { class: 'segmented snap-kind', role: 'radiogroup', 'aria-label': t('textAsImage') });
    const paint = () => seg.replaceChildren(...kinds.map((k) => h('button', { type: 'button', role: 'radio', 'aria-pressed': String(k === kind), 'aria-checked': String(k === kind), 'data-kind': k, onclick: () => {
      if (k === kind) return; kind = k; updateSettings({ snapQuote: k === 'quote' }); if (k !== 'quote') choice?.picked(k); paint(); fillOpts(); styleBtn.hidden = kind !== 'card'; showNames(); void asQuote(); void redraw().catch((e) => toast(String((e as Error).message ?? e), 'error'));
    } }, t(k === 'page' ? 'snapAsPage' : k === 'card' ? 'snapAsCard' : 'snapAsQuote'))));
    paint(); sheet.body.appendChild(seg);
  }
  sheet.body.appendChild(holder);
  if (choice) { fillOpts(); sheet.body.appendChild(opts); }
  let picOn = picture?.on ?? false;
  // (The book's own formatting, or the plain text in the reader's look: the choice remembered — settings snapBookFormat.)
  let fmtOn = !!format?.has && getSettings().snapBookFormat;
  // (Set as the reader's own page sets it, or in the picture's own look: remembered — settings snapReading, on at first.)
  let readOn = !!reading?.has && getSettings().snapReading !== false;
  // (A picture the words touched: shown with them, or not — on unless it only came before the words.)
  if (picture?.has) {
    const box = h('input', { type: 'checkbox', checked: picOn }) as HTMLInputElement;
    box.addEventListener('change', async () => { picOn = box.checked; mount(await rerender(getSettings().snapStyle, picOn, fmtOn, readOn)); });
    sheet.body.appendChild(h('div', { class: 'options-grid snap-pic' }, h('label', { class: 'row snap-pic-row' }, h('span', { class: 'label' }, t('snapIncludePicture')), h('span', { class: 'switch' }, box, h('i')))));
  }
  // (Two switches, one line each: how the page is set — the reader's settings —, and what of the book's own markup is kept.)
  let fmtHint: HTMLElement | null = null;
  if (reading?.has) {
    const box = h('input', { type: 'checkbox', checked: readOn }) as HTMLInputElement;
    box.addEventListener('change', async () => { readOn = box.checked; updateSettings({ snapReading: readOn }); if (fmtHint) fmtHint.textContent = t(readOn ? 'snapBookFormatReadHint' : 'snapBookFormatHint'); mount(await rerender(getSettings().snapStyle, picOn, fmtOn, readOn)); });
    sheet.body.appendChild(h('div', { class: 'options-grid snap-read', style: { marginTop: '14px' } },
      h('label', { class: 'row snap-read-row' }, h('span', { class: 'label' }, t('snapReading')), h('span', { class: 'switch' }, box, h('i'))),
      h('p', { class: 'hint', style: { marginTop: '-16px' } }, t('snapReadingHint'))));
  }
  if (format?.has) {
    // (The app's own switch row — its name and a line under it, the switch at the end — as in the Visual Options.)
    const box = h('input', { type: 'checkbox', checked: fmtOn }) as HTMLInputElement;
    box.addEventListener('change', async () => { fmtOn = box.checked; updateSettings({ snapBookFormat: fmtOn }); mount(await rerender(getSettings().snapStyle, picOn, fmtOn, readOn)); });
    fmtHint = h('p', { class: 'hint', style: { marginTop: '-16px' } }, t(readOn ? 'snapBookFormatReadHint' : 'snapBookFormatHint'));
    sheet.body.appendChild(h('div', { class: 'options-grid snap-fmt', style: { marginTop: '14px' } },
      h('label', { class: 'row snap-fmt-row' }, h('span', { class: 'label' }, t('snapBookFormat')), h('span', { class: 'switch' }, box, h('i'))),
      fmtHint));
  }
  // The card's title and author lines: two small fields, applied to the picture as they are typed (only where the
  // card carries them: the card with title and author, not the page cut or the plain look).
  let namesBox: HTMLElement | null = null; let namesTimer = 0; let saveTimer = 0;
  const showNames = () => { if (namesBox) namesBox.hidden = !(kind === 'card' && getSettings().snapStyle !== 'plain'); };
  if (names) {
    const ti = h('input', { type: 'text', class: 'textpic-title', id: 'textpic-title', dir: 'auto', value: names.title, placeholder: t('cardTitleField'), 'aria-label': t('cardTitleField') }) as HTMLInputElement;
    const au = h('input', { type: 'text', class: 'textpic-author', id: 'textpic-author', dir: 'auto', value: names.author, placeholder: t('addAuthor'), 'aria-label': t('cardAuthorField') }) as HTMLInputElement;
    const rem = h('input', { type: 'checkbox', role: 'switch', class: 'textpic-remember' }) as HTMLInputElement; rem.checked = true;
    const use = h('button', { type: 'button', class: 'btn small tonal textpic-use', hidden: true }, t('useAsBookTitle'));
    const keep = () => { if (rem.checked && au.value.trim() && au.value.trim() !== names.author.trim()) { const v = au.value.trim(); void Promise.resolve(names.remember(v)).then(() => { names.author = v; }); } };
    const apply = () => { use.hidden = !ti.value.trim() || ti.value.trim() === names.title; names.change(ti.value.trim(), au.value.trim()); window.clearTimeout(namesTimer); namesTimer = window.setTimeout(() => void redraw().catch(() => undefined), 120); window.clearTimeout(saveTimer); saveTimer = window.setTimeout(keep, 500); };
    ti.addEventListener('input', apply); au.addEventListener('input', apply); rem.addEventListener('change', keep);
    use.addEventListener('click', async () => { const v = ti.value.trim(); if (!v) return; await names.useTitle(v); names.title = v; use.hidden = true; toast(t('saved')); });
    namesBox = h('div', { class: 'textpic-names' }, h('div', { class: 'field' }, h('label', { for: 'textpic-title' }, t('cardTitleField')), ti), h('div', { class: 'field' }, h('label', { for: 'textpic-author' }, t('cardAuthorField')), au), h('label', { class: 'row textpic-remember-row' }, h('span', { class: 'label' }, t('rememberAuthor'), h('small', { class: 'hint' }, t('rememberAuthorHint'))), h('span', { class: 'switch' }, rem, h('i'))), use);
    holder.after(namesBox); showNames();
  }
  const png = async () => blob ?? (blob = await canvasToBlob(canvas!, 'image/png'));
  /** The picture on show as a file. A quote's page has a paper's grain: to save or share it, a JPEG. */
  const file = async (copied = false): Promise<Blob> => (kind === 'quote' ? canvasToBlob(await (await part!).picture(), copied ? 'image/png' : 'image/jpeg', 0.94) : png());
  const named = () => (kind === 'quote' ? filename.replace(/\.png$/, '.jpg') : filename);
  // (The card's two looks: a choice of its own under the picture, not a button among the ones that copy and save it.)
  const styleBtn = h('div', { class: 'chips snap-style', role: 'radiogroup', 'aria-label': t('textAsImage') });
  const paintStyle = () => styleBtn.replaceChildren(...(['card', 'plain'] as const).map((k) => { const on = (getSettings().snapStyle === 'plain') === (k === 'plain'); return h('button', { type: 'button', class: on ? 'chip on' : 'chip', role: 'radio', 'aria-checked': String(on), 'aria-pressed': String(on), onclick: async () => {
    if (on) return;
    updateSettings({ snapStyle: k }); paintStyle(); showNames();
    mount(await rerender(k, picOn, fmtOn, readOn));
  } }, t(k === 'plain' ? 'snapPlain' : 'snapCard')); }));
  paintStyle(); styleBtn.hidden = kind !== 'card'; holder.after(styleBtn);
  // (Pressed again while it is still at work — a quote's picture may take a moment —, a button does it once.)
  const press = (does: () => Promise<unknown>) => { let busy = false; return async (): Promise<void> => { if (busy) return; busy = true; try { await does(); } catch (e) { toast(String((e as Error).message ?? e), 'error'); } finally { busy = false; } }; };
  const copy = h('button', { class: 'btn small', type: 'button', onclick: press(async () => { if (await copyImage(await file(true))) toast(t('copied')); }) }, icon('copy'), t('copyImage'));
  const share = h('button', { class: 'btn small', type: 'button', onclick: press(async () => { const b = await file(); sheet.close(); void shareFile(b, named(), title); }) }, icon('share'), t('shareText'));
  const save = h('button', { class: 'btn small primary', type: 'button', onclick: press(async () => { const b = await file(); sheet.close(); void saveImage(b, named()); }) }, icon('download'), t('saveImage'));
  sheet.actions.append(copy, share, save);
  void asQuote();
}
