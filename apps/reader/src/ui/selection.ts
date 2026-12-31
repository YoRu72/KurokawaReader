// Floating toolbar that appears over selected text: Copy · Search · Define ·
// Translate · Highlight · Speak.
import { isReading, withoutReadings, plainText, lettersOnly } from './rubytext';
export { withoutReadings, plainText };
import { joinLine, cleanPdfText, attachMarks, isRtlText as rtlByCount, type LinePiece } from '../pdftext';
import { h, icon, toast, openSheet, type IconName } from './dom';
import { joinColumn } from '../pdfvertical';
import { letterRange, wordRect, pickedRects } from '../pdfwords';
import { t, isRtlText, getLang, localDigits } from '../i18n';
import { getSettings } from '../settings';
import { fits } from '../platform';
import { showDefinition, showTranslation, showReadings } from './lookup';
import type { Grown } from './selectgrow';
import { edgeScroll } from './selectscroll';
import { shareText, translateWithSystem, hasSystemText } from './share';

export interface SelectionActions {
  search(text: string): void;
  /** The words looked for in all the books of the library. */
  searchBooks(text: string): void;
  highlight(range: Range, text: string, color: HighlightColor): void;
  note(range: Range, text: string): void;
  speak(text: string): void;
  textImage(text: string, range?: Range): void;
  /** A text rule made from the words picked: taken out everywhere, or others put in their place. */
  textRule?(text: string): void;
  /** A term added to the translation glossary from the words picked. */
  glossary?(text: string): void;
  /** The words picked, when they are already a name of the glossary: its rendering, and how to open its card (at the words' place). */
  glossaryOf?(text: string): { rendering: string; open(rects: DOMRect[]): void } | null;
  /** Language of the book the selection is in (helps choose furigana vs pinyin). */
  lang?(): string | undefined;
}

export type HighlightColor = 'amber' | 'rose' | 'mint' | 'sky' | 'violet';
export const HIGHLIGHT_COLORS: [HighlightColor, string][] = [['amber', 'var(--hl-amber, #e5c56b)'], ['rose', 'var(--hl-rose, #e58a8a)'], ['mint', 'var(--hl-mint, #7fcfa5)'], ['sky', 'var(--hl-sky, #7fb4e5)'], ['violet', 'var(--hl-violet, #b9a3e8)']];
/** The highlight colours in a row, to pick one: the one in force ringed (`now`), each named by its place (its colour is
 *  the reader's own choice). In the selection toolbar, and in the sheets of a highlight or a page note. */
export function colorDots(pick: (c: HighlightColor, e: Event) => void, now?: HighlightColor): HTMLElement {
  const row = h('div', { class: 'sel-colors', role: 'group', 'aria-label': t('highlightColors') }, ...HIGHLIGHT_COLORS.map(([id, hex], i) => {
    const name = `${t('highlight')} ${localDigits(i + 1)}`;
    return h('button', { type: 'button', class: 'dot', title: name, 'aria-label': name, 'aria-pressed': now ? String(id === now) : undefined, style: { background: hex }, onclick: (e: Event) => {
      if (now) row.querySelectorAll('.dot').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget)));
      pick(id, e);
    } });
  }));
  return row;
}

/**
 * The selected text, read the way a reader expects it rather than the way the
 * DOM happens to be ordered. In a PDF text layer the spans are absolutely
 * positioned pieces of lines; joining them with the browser's default rules
 * drops line breaks, glues words together and, for Arabic, mixes visual and
 * logical order. Here the pieces are taken in content order, line breaks are
 * kept, and Arabic runs are normalised (presentation forms → letters, reversed
 * runs turned round).
 */
export function selectionText(sel: Selection): string {
  if (sel.rangeCount === 0) return '';
  const range = sel.getRangeAt(0);
  return pdfRangeText(range) ?? withoutReadings(range) ?? sel.toString();
}

/**
 * The words of a range in a PDF's text layer as they are read (see selectionText), or null when the range is not in
 * one. Each page is read apart, in page order (a range from one page into the next held both pages' pieces as one,
 * and read them mixed). With `flow` the lines are run together as running text — for a passage set again (the
 * picture card), where the PDF's own line ends mean nothing: a line that reaches the far edge of its column goes on
 * into the next (a word cut by a hyphen joined again), and a line that stops short (a paragraph's last, a heading, a
 * centred verse) keeps its break.
 */
export function pdfRangeText(range: Range, flow = false): string | null {
  const anc = range.commonAncestorContainer;
  const el = anc.nodeType === 1 ? (anc as Element) : anc.parentElement;
  const layer = el?.closest('.textLayer, .pdf-page, .pdf-inner, .pdf-scroll');
  if (!layer) return null;
  range = letterRange(range);
  const layers = layer.classList.contains('textLayer') ? [layer as HTMLElement] : Array.from(layer.querySelectorAll<HTMLElement>('.textLayer')).filter((l) => range.intersectsNode(l));
  let out = '', open = false;
  for (const l of layers) {
    const r = layerText(l, range, flow); if (!r.text) continue;
    out = !out ? r.text : flow && open ? runOn(out, r.text) : `${out}\n${r.text}`;
    open = r.open;
  }
  return out.trim();
}

/** The boxes of a selection on the screen: of its lines in a PDF, whose words' own boxes reach past their letters. */
const rectsOf = (range: Range): DOMRect[] => { const r = pickedRects(range); return r.length ? r : Array.from(range.getClientRects()); };

/** What goes between a line that ran to its column's edge and the next, when they are run together: nothing after a
 *  hyphen cutting a word (the hyphen goes, see runOn) or between letters of a script set without spaces, else a space. */
function flowJoin(before: string, next: string): string {
  const last = before[before.length - 1], first = next[0] ?? '';
  if (last === '\u00ad' || ((last === '-' || last === '\u2010') && /\p{Ll}/u.test(first))) return '';
  if (/[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af\u0e00-\u0e7f\u3001\u3002\uff0c]/.test(last) && /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af\u0e00-\u0e7f]/.test(first)) return '';
  return ' ';
}
/** The two lines run together: a hyphen that cut the word is taken out with the join. */
function runOn(before: string, next: string): string {
  const j = flowJoin(before, next);
  return j === '' && /[-\u2010\u00ad]$/.test(before) ? before.slice(0, -1) + next : before + j + next;
}

/** One page's text layer: the words of the range on it, in reading order; `open` when its last line ran to the edge. */
function layerText(layer: HTMLElement, range: Range, flow: boolean): { text: string; open: boolean } {
  const all = Array.from(layer.querySelectorAll<HTMLElement>(':scope > span'));
  const spans = all.filter((el) => el.firstChild && range.intersectsNode(el));
  // Columns of vertical writing are laid in reading order already: taken as they come, a paragraph's columns
  // run on and paragraphs end lines.
  const cut = (el: HTMLElement) => {
    const node = el.firstChild!; let text = el.textContent ?? '';
    if (node === range.startContainer && node === range.endContainer) text = text.slice(range.startOffset, range.endOffset);
    else if (node === range.startContainer) text = text.slice(range.startOffset);
    else if (node === range.endContainer) text = text.slice(0, range.endOffset);
    return text;
  };
  const vSpans = spans.filter((el) => el.dataset.v);
  let vText = '';
  for (const el of vSpans) vText = joinColumn(vText, cut(el)) + (el.dataset.br ? '\n' : '');
  vText = vText.trim();
  if (vSpans.length === spans.length) return { text: vText, open: false };
  // Geometry decides the order: pieces are grouped into lines by their vertical position, and
  // within a line read right-to-left when the line is mostly Arabic/Hebrew, else left-to-right.
  // Pieces are joined by the gap between them (not with a space each): PDFs made by Word and the
  // like cut Arabic with harakat into many small pieces, often one letter or one mark each.
  type Piece = LinePiece & { y: number; b: number };
  // (A page shown turned: its boxes are read back as the page was written.)
  const rot = Number(layer.dataset.rot ?? 0);
  const place = (rc: DOMRect): { l: number; r: number; y: number; h: number } =>
    rot === 90 ? { l: rc.top, r: rc.bottom, y: -(rc.left + rc.right) / 2, h: rc.width || 10 }
    : rot === 180 ? { l: -rc.right, r: -rc.left, y: -(rc.top + rc.bottom) / 2, h: rc.height || 10 }
    : rot === 270 ? { l: -rc.bottom, r: -rc.top, y: (rc.left + rc.right) / 2, h: rc.width || 10 }
    : { l: rc.left, r: rc.right, y: rc.top + rc.height / 2, h: rc.height || 10 };
  const pieces: Piece[] = [];
  for (const el of spans) {
    if (el.dataset.v) continue;
    const b = Number(el.dataset.b ?? 0);
    let text = cleanPdfText(cut(el));
    if (/^\u2009+$/.test(text)) text = '\u2009'; // a real space the PDF draws (see scripts/patch-pdfjs.mjs)
    else if (!text.trim()) continue;
    pieces.push({ text, ...place(wordRect(el, true)), b });
  }
  // The layer's blocks (a box of text, a column, a label beside a paragraph) are read one after the other as
  // the layer laid them — its columns are blocks of their own already —; within a block, lines by their vertical position.
  const blocks = new Map<number, Piece[]>();
  for (const p of pieces) { const list = blocks.get(p.b); if (list) list.push(p); else blocks.set(p.b, [p]); }
  // (The page's own direction, for the lines of both scripts: what the whole layer holds, not the selection.)
  const pageRtl = rtlByCount((layer.closest('.pdf-page') ?? layer).textContent ?? '');
  // (Running text: the edges of each block's column, from all its words on the page — not only those picked.)
  const whole = flow ? all.filter((el) => !el.dataset.v && el.textContent?.trim()).map((el) => ({ b: Number(el.dataset.b ?? 0), ...place(wordRect(el, true)) })) : [];
  const texts: string[] = [];
  let open = false;
  for (const b of [...blocks.keys()].sort((x, y) => x - y)) {
    const kept = attachMarks(blocks.get(b)!);
    // (A drop capital is a letter of the line at its top: it was read as a line of its own, or with the line at its foot.)
    const usual = kept.map((p) => p.h).sort((x, y) => x - y)[kept.length >> 1];
    for (const p of kept) if (p.h > usual * 1.8 && p.text.trim().length < 4) { p.y += (usual - p.h) / 2; p.h = usual; }
    kept.sort((a, b2) => a.y - b2.y);
    const lines: Piece[][] = [];
    for (const p of kept) { const cur = lines[lines.length - 1]; if (cur && Math.abs(cur[0].y - p.y) < Math.max(cur[0].h, p.h) * 0.6) cur.push(p); else lines.push([p]); }
    if (!flow) { texts.push(...lines.map((line) => joinLine(line, pageRtl).text).filter(Boolean)); continue; }
    const mine = whole.filter((w) => w.b === b);
    const edgeL = Math.min(...mine.map((w) => w.l)), edgeR = Math.max(...mine.map((w) => w.r));
    let text = texts.length ? texts.pop()! : '';
    for (const line of lines) {
      const tx = joinLine(line, pageRtl).text; if (!tx) continue;
      text = !text ? tx : open ? runOn(text, tx) : `${text}\n${tx}`;
      const hh = Math.max(...line.map((p) => p.h)), l = Math.min(...line.map((p) => p.l)), r = Math.max(...line.map((p) => p.r));
      open = isRtlText(tx) ? l <= edgeL + hh * 1.2 : r >= edgeR - hh * 1.2;
    }
    texts.push(text);
  }
  const flat = fixArabic(texts.join('\n').replace(/[ \t]+\n/g, '\n').replace(/[ \t]{2,}/g, ' '));
  return { text: vText ? [flat, vText].filter(Boolean).join('\n') : flat, open: open && !vText };
}

const COMMON_AR = /\b(في|من|على|إلى|الى|أن|ان|كان|هذا|هذه|التي|الذي|ما|لا|قال|عن|ثم|أو|او|كل|بين|عند|حتى|إذا|اذا|لم|قد|هو|هي|ذلك|بعد|قبل|غير|مع|يا|إن|لكن)\b/g;
/** Arabic text as a PDF exposes it is often in presentation forms or reversed per line; put it right. */
export function fixArabic(text: string): string {
  if (!/[\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(text)) return text;
  // Presentation forms (ﻻ, ﺑ …) → plain letters; tatweel out; ligature lam-alef into two letters.
  // (The tatweel of «هـ», the Hijri year's mark, stays; the kashida of justified lines goes.)
  let t = text.normalize('NFKC').replace(/\u0640+/g, (m, at: number, all: string) => (all[at - 1] === 'ه' && !/[\u0600-\u06ff]/.test(all[at + m.length] ?? '') ? '\u0640' : ''));
  return t.split('\n').map((line) => {
    if (!/[\u0600-\u06FF]/.test(line)) return line;
    const rev = reverseArabicRuns(line);
    const hits = (s: string) => (s.match(COMMON_AR) ?? []).length;
    const a = hits(line), b = hits(rev);
    return b > a ? rev : line;
  }).join('\n');
}
function reverseArabicRuns(line: string): string {
  // Reverse the order of words and the letters inside each Arabic run, leaving digits and Latin alone.
  const words = line.split(' ');
  return words.reverse().map((w) => (/^[\u0600-\u06FF\s؛،؟.!:«»()]+$/.test(w) ? [...w].reverse().map((c) => ({ '(': ')', ')': '(', '«': '»', '»': '«' }[c] ?? c)).join('') : w)).join(' ');
}

interface Band { top: number; bottom: number; left: number; right: number }
/** The first and the last line of a selection (the boxes of the text itself: not a block around it, not a tall drop capital). */
export function selectionEnds(rects: Band[]): { first: Band; last: Band } | null {
  let rs = rects.filter((r) => r.right - r.left > 1 && r.bottom - r.top > 1);
  if (!rs.length) return null;
  const hs = rs.map((r) => r.bottom - r.top).sort((a, b) => a - b); const med = hs[Math.floor(hs.length / 2)];
  const small = rs.filter((r) => r.bottom - r.top <= med * 2.2); if (small.length) rs = small;
  // (a box that holds smaller boxes — the block around the lines — is not a line. Asked only of the boxes that come to stand
  // at an end: asked of every one, the whole of a long book selected held the app for half a minute.)
  const block = (r: Band): boolean => rs.some((o) => o !== r && o.top >= r.top - 1 && o.bottom <= r.bottom + 1 && o.left >= r.left - 1 && o.right <= r.right + 1 && (o.bottom - o.top) < (r.bottom - r.top) * 0.7);
  const end = (over: (b: Band, a: Band) => boolean): Band | null => {
    for (let set = rs; set.length;) { const pick = set.reduce((a, b) => (over(b, a) ? b : a)); if (!block(pick)) return pick; set = set.filter((r) => r !== pick); }
    return null;
  };
  const first = end((b, a) => b.top < a.top - 2 || (Math.abs(b.top - a.top) <= 2 && b.left < a.left));
  const last = end((b, a) => b.bottom > a.bottom + 2 || (Math.abs(b.bottom - a.bottom) <= 2 && b.right > a.right));
  if (!first || !last) return null;
  const band = (pick: Band): Band => { const mid = (pick.top + pick.bottom) / 2; const same = rs.filter((r) => (r.top + r.bottom) / 2 >= pick.top && (r.top + r.bottom) / 2 <= pick.bottom && mid >= r.top - 1 && mid <= r.bottom + 1 && !block(r)); const set = same.length ? same : [pick]; return { top: Math.min(...set.map((r) => r.top)), bottom: Math.max(...set.map((r) => r.bottom)), left: Math.min(...set.map((r) => r.left)), right: Math.max(...set.map((r) => r.right)) }; };
  return { first: band(first), last: band(last) };
}

/** Where the selection's menu goes (its top edge): above the selection if there is room, else below it, else the nearest
    free band at the top or bottom of the page area, else the free gap between the first and the last line. It never covers the
    first line, the last line or the two handles hanging under them (touch). */
export function placeToolbar(p: { at?: number; first: Band; last: Band; bh: number; vh: number; top: number; bottom: number; touch: boolean }): number {
  const hh = p.touch ? 30 : 0, g = p.touch ? 10 : 8;
  const zones: [number, number][] = [[p.first.top - 6, p.first.bottom + hh], [p.last.top - 6, p.last.bottom + hh]];
  const lo = p.top, hi = p.vh - p.bottom - p.bh;
  const free = (y: number) => y >= lo && y <= hi && zones.every(([a, b]) => y + p.bh + 4 <= a || y - 4 >= b);
  const cands = [p.at ?? -1, p.first.top - 6 - g - p.bh, p.last.bottom + hh + g, lo, hi, p.first.bottom + hh + g, p.last.top - 6 - g - p.bh];
  for (const y of cands) if (free(y)) return y;
  // nowhere is free: the least bad is the band at the top or the bottom that covers the fewer lines
  return Math.max(lo, Math.min(hi, p.first.top - 6 - g - p.bh >= lo ? p.first.top - 6 - g - p.bh : hi));
}

let pressed = false;
/** Whether words are selected, or were when the press began that this click ends: a tap that lets a selection go does only
 *  that — the browser clears it before the click comes, and the page turned, or the bars went, under the reader's hand.
 *  (A press on the selection's own menu lets nothing go: the highlight just made there answers to the next one.) */
export const selecting = (): boolean => pressed || document.getSelection()?.isCollapsed === false;

export function attachSelectionToolbar(scope: HTMLElement, actions: SelectionActions): () => void {
  let bar: HTMLElement | null = null;
  let timer: number | undefined;
  let touching = false;
  // (In the phone app a finger's always: web views before 2023 tell of a touch screen that takes a pen too as of a fine pointer
  // alone. The menu lay on the handles then, as it may for a mouse, and an end dragged under it took the rest of the book.)
  const touch = matchMedia('(pointer: coarse)').matches || (fits('phoneApp') && navigator.maxTouchPoints > 0);
  // The current selection, refreshed every time it changes while the bar is up — so a
  // selection the reader extends with the handles is what the buttons act on.
  const state = { text: '', range: null as Range | null };

  let suppressed = false; // while the More sheet is up the toolbar stays away
  let lastAuto = '';
  // (A selection that was off the screen when it was made — the text still reflowing as a window changes size —: the
  // bar comes once it is on the screen.)
  let offscreen = false;
  // (The steps the button beside the colours has taken the selection through: src/ui/selectgrow.ts. `ours`: that change is
  // to come; `held`: the bar stays where the finger is, the next press the next step, if it covers neither end there.)
  const grown: Grown = { from: null, to: null, next: 1 };
  let ours = false, held = false;
  const ungrow = () => { grown.from = grown.to = null; grown.next = 1; };
  const hide = () => { bar?.remove(); bar = null; ungrow(); };

  const build = () => {
    const act = (fn: () => void) => (e: Event) => { e.preventDefault(); e.stopPropagation(); fn(); };
    const cur = () => ({ text: state.text, range: state.range?.cloneRange() ?? document.createRange() });
    const btn = (name: IconName, label: string, fn: () => void) => h('button', { type: 'button', onclick: act(fn) }, icon(name), h('span', null, label));
    const colors = colorDots((id, e) => { e.preventDefault(); e.stopPropagation(); const c = cur(); actions.highlight(c.range, c.text, id); document.getSelection()?.removeAllRanges(); hide(); });
    const larger = h('button', { type: 'button', class: 'grow', onclick: act(async () => {
      const m = await import('./selectgrow'); const sel = document.getSelection(); if (!bar || !sel?.rangeCount || sel.isCollapsed) return;
      ours = m.grow(grown, sel.getRangeAt(0), actions.lang?.()); if (ours) nameGrow(); else larger.disabled = true;   // (Nothing larger here.)
    }) }, icon('expand'));
    const row = h('div', { class: 'sel-row' },
      btn('copy', t('copySelected'), async () => { const { text } = cur(); try { await navigator.clipboard.writeText(text); toast(t('copied')); } catch { document.execCommand('copy'); toast(t('copied')); } hide(); }),
      btn('search', t('searchSelected'), () => { actions.search(cur().text); hide(); }),
      btn('define', t('defineSelected'), () => { const c = cur(); showDefinition(c.text, sentenceAround(c.range, c.text)); hide(); }),
      btn('translate', t('translateSelected'), () => { showTranslation(cur().text); hide(); }),
      btn('type', t('readings'), () => { showReadings(cur().text, actions.lang?.()); hide(); }),
      btn('note', t('note'), () => { const c = cur(); actions.note(c.range, c.text); document.getSelection()?.removeAllRanges(); hide(); }),
      btn('images', t('textAsImage'), () => { const c = cur(); actions.textImage(c.text, c.range); hide(); }),
      btn('more', t('more'), () => { const c = cur(); const rects = rectsOf(c.range); hide(); suppressed = true; moreSheet(c.text, actions, () => { suppressed = false; }, rects); }),
    );
    const el = h('div', { class: 'sel-toolbar', role: 'toolbar' }, h('div', { class: 'sel-top' }, colors, larger), row);
    el.addEventListener('mousedown', (e) => e.preventDefault());
    // (Held under a mouse between two presses, over the very lines it has selected: placed afresh once the mouse leaves it.)
    el.addEventListener('pointerleave', (e) => { if (held && e.pointerType === 'mouse') { held = false; show(); } });
    return el;
  };

  const nameGrow = () => { const b = bar?.querySelector<HTMLButtonElement>('.grow'), name = t(grown.next === 2 ? 'growParagraph' : grown.next ? 'growSentence' : 'growBack'); b?.setAttribute('title', name); b?.setAttribute('aria-label', name); b?.classList.toggle('back', !grown.next); if (b) b.disabled = false; };

  const show = () => {
    offscreen = false;
    if (suppressed) { hide(); return; }
    const sel = document.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) { hide(); return; }
    const range = sel.getRangeAt(0);
    if (!scope.contains(range.commonAncestorContainer)) { hide(); return; }
    const text = selectionText(sel).trim();
    if (!text) { hide(); return; }
    const rects = rectsOf(range); if (!rects.length) { hide(); return; }
    // (Not Math.min(...rects): the lines of a whole long book are more arguments than a call takes.)
    let l = Infinity, t0 = Infinity, r = -Infinity, b = -Infinity; for (const x of rects) { l = Math.min(l, x.left); t0 = Math.min(t0, x.top); r = Math.max(r, x.right); b = Math.max(b, x.bottom); }
    const rect = new DOMRect(l, t0, r - l, b - t0);
    if (!rect.width && !rect.height) { hide(); return; }
    if (rect.bottom < 0 || rect.top > window.innerHeight) { hide(); offscreen = true; return; }
    state.text = text; state.range = lettersOnly(range);
    if (!bar) { bar = build(); document.body.appendChild(bar); nameGrow(); }
    // The Reading button only matters for Chinese / Japanese text.
    const rb = bar.querySelector<HTMLElement>('.sel-row button:nth-child(5)'); if (rb) rb.hidden = !/[\u3040-\u30ff\u3400-\u9fff]/.test(text);
    // Automatic readings: a popover with furigana / pinyin as soon as CJK text is selected.
    if (getSettings().autoReadings && /[\u3040-\u30ff\u3400-\u9fff]/.test(text) && text.length <= 400 && text !== lastAuto) { lastAuto = text; showAutoReadings(text, actions.lang?.(), range); }
    const bw = bar.offsetWidth, bh = bar.offsetHeight;
    let x = rect.left + rect.width / 2;
    x = Math.max(bw / 2 + 8, Math.min(window.innerWidth - bw / 2 - 8, x));
    const ends = selectionEnds(rects) ?? { first: rect, last: rect };
    if (held) x = parseFloat(bar.style.left) || x;
    const y = placeToolbar({ at: held ? parseFloat(bar.style.top) : undefined, first: ends.first, last: ends.last, bh, vh: window.innerHeight, top: 64, bottom: touch ? 64 : 20, touch });
    bar.style.left = `${x}px`;
    bar.style.top = `${y}px`;
  };

  // On touch screens wait until the finger lifts and the selection stops changing,
  // so the toolbar appears once, over the final selection, instead of jumping around.
  // (The handles and the magnifier are the system's: no touch event tells when a finger is on a handle. A selection that
  // changes again soon after changing is a drag: the menu stays hidden — it and the magnifier never show together — and
  // comes, placed afresh, only once the selection has been still for a longer while.)
  let lastChange = 0;
  const shown = () => { if (overlayUp()) { hide(); return; } if (touch) edge.still(); show(); if (bar) { bar.style.opacity = ''; bar.style.pointerEvents = ''; } };
  const schedule = (dragging = false) => { window.clearTimeout(timer); if (touching) return; timer = window.setTimeout(shown, touch ? (dragging ? 900 : 450) : 180); };
  const edge = edgeScroll(scope);
  const onPress = (e: Event) => { if (scope.contains(e.target as Node)) edge.pressed(); const sel = document.getSelection(); pressed = !!sel && !sel.isCollapsed && scope.contains(sel.anchorNode) && !bar?.contains(e.target as Node); };
  const onClick = () => { window.setTimeout(() => { pressed = false; }); };
  const onChange = () => {
    if (touch) edge.changed(ours);
    held = ours; if (ours) { ours = false; show(); return; }
    ungrow(); nameGrow();
    const now = Date.now(); const dragging = touch && now - lastChange < 1500; lastChange = now;
    if (touch && bar) { const sel = document.getSelection(); if (sel && !sel.isCollapsed) { bar.style.opacity = '0'; bar.style.pointerEvents = 'none'; } }
    schedule(dragging);
  };
  // (A sheet or a dialog over the page: the selection is cleared — its handles would be drawn over the sheet — and stays
  // cleared when the sheet closes; the sheet that was opened from the menu holds the text it needs. A panel docked
  // beside the page on a computer covers nothing.)
  const overlayUp = () => !!document.querySelector('.sheet, .panel.open:not(.docked)');
  const ov = new MutationObserver(() => { if (!overlayUp()) return; const sel = document.getSelection(); if (sel && !sel.isCollapsed && scope.contains(sel.anchorNode)) { window.clearTimeout(timer); hide(); sel.removeAllRanges(); } else if (bar) hide(); });
  ov.observe(document.body, { childList: true });
  const onTouchStart = () => { touching = true; window.clearTimeout(timer); };
  const onTouchEnd = () => { touching = false; schedule(); };
  // (With a mouse: while the button is down. Holding still for a moment in the middle of a drag brought the menu up, and the
  // drag ran into it and stopped there.)
  const onMouseDown = (e: MouseEvent) => { if (bar?.contains(e.target as Node)) return; touching = true; window.clearTimeout(timer); hide(); };
  const onMouseUp = () => { if (touching) onTouchEnd(); };
  if (!touch) { document.addEventListener('mousedown', onMouseDown); document.addEventListener('mouseup', onMouseUp); document.addEventListener('dragend', onMouseUp); }
  const onScroll = () => { held = false; if (offscreen || (bar && bar.style.opacity !== '0')) show(); };
  // (The window resized, full screen, the zoom, a phone's keyboard: the bar placed again over the selection, once the
  // layout has settled in the next frame.)
  let rz = 0;
  const onResize = () => { cancelAnimationFrame(rz); rz = requestAnimationFrame(() => { if (bar || offscreen) show(); }); };
  const vv = window.visualViewport;
  window.addEventListener('resize', onResize); vv?.addEventListener('resize', onResize);
  // (Copied with the system's own Copy — the keyboard, the phone's menu — the text without its readings, and a PDF's words
  // as they are read, a space or a line's end between them: its boxes one after the other ran the lines together.)
  const onCopy = (e: ClipboardEvent) => { const sel = document.getSelection(); if (!sel?.rangeCount || !scope.contains(sel.anchorNode)) return; const clean = pdfRangeText(sel.getRangeAt(0)) ?? withoutReadings(sel.getRangeAt(0)); if (clean === null || !e.clipboardData) return; e.clipboardData.setData('text/plain', clean); e.preventDefault(); };
  document.addEventListener('copy', onCopy);
  document.addEventListener('pointerdown', onPress, true); document.addEventListener('click', onClick, true);
  document.addEventListener('selectionchange', onChange);
  document.addEventListener('touchstart', onTouchStart, { passive: true });
  document.addEventListener('touchend', onTouchEnd, { passive: true });
  document.addEventListener('touchcancel', onTouchEnd, { passive: true });
  scope.addEventListener('scroll', onScroll, { passive: true, capture: true });
  return () => {
    window.clearTimeout(timer); edge.stop(); pressed = false;
    document.removeEventListener('selectionchange', onChange); document.removeEventListener('copy', onCopy);
    document.removeEventListener('pointerdown', onPress, true); document.removeEventListener('click', onClick, true);
    document.removeEventListener('touchstart', onTouchStart); document.removeEventListener('mousedown', onMouseDown); document.removeEventListener('mouseup', onMouseUp); document.removeEventListener('dragend', onMouseUp);
    document.removeEventListener('touchend', onTouchEnd); document.removeEventListener('touchcancel', onTouchEnd);
    scope.removeEventListener('scroll', onScroll, true); ov.disconnect(); hide();
    window.removeEventListener('resize', onResize); vv?.removeEventListener('resize', onResize); cancelAnimationFrame(rz);
  };
}

function moreSheet(text: string, actions: SelectionActions, onClose?: () => void, rects: DOMRect[] = []): void {
  const s = openSheet(t('more'), t('close'));
  if (onClose) { const obs = new MutationObserver(() => { if (!s.el.isConnected) { obs.disconnect(); onClose(); } }); obs.observe(document.body, { childList: true }); }
  s.body.style.fontFamily = 'var(--font-ui)';
  s.body.style.fontSize = '14px';
  s.body.append(h('p', { class: 'src', dir: 'auto' }, text.length > 200 ? text.slice(0, 200) + '…' : text));
  const item = (name: IconName, label: string, fn: () => void) => h('li', null, h('button', { type: 'button', onclick: () => { s.close(); fn(); } }, icon(name), label));
  const q = encodeURIComponent(text.slice(0, 300));
  const ar = isRtlText(text);
  s.body.append(h('ul', { class: 'plain-list' },
    hasSystemText() ? item('translate', t('systemTranslate'), () => void translateWithSystem(text)) : null,
    item('external', t('shareText'), () => void shareText(text)),
    item('speak', t('speakSelected'), () => actions.speak(text)),
    actions.textRule ? item('pen', t('textRuleFromSelection'), () => actions.textRule!(text)) : null,
    // (Words that already are a name of the glossary: its entry, in place of «Add».)
    (() => { const g = actions.glossaryOf?.(text); return g ? item('define', t('glossCardIn', { x: `\u2068${g.rendering}\u2069` }), () => g.open(rects)) : actions.glossary ? item('define', t('glossaryAddSelection'), () => actions.glossary!(text)) : null; })(),
    item('books', t('searchMyBooks'), () => actions.searchBooks(text)),
    // (Shamela's «search in the books»: the words looked for in the texts of the whole library.)
    ar ? item('books', t('searchShamelaTexts'), () => { try { const k = 'kr.src.shamela.filters'; const f = JSON.parse(localStorage.getItem(k) ?? '{}'); localStorage.setItem(k, JSON.stringify({ ...f, mode: 'texts', match: f.match ?? 'words' })); } catch { /* none */ } location.hash = `#/sources/shamela?q=${encodeURIComponent(text.trim().slice(0, 120))}`; }) : null,
    item('search', t('searchWeb'), () => { const e = getSettings().searchEngine ?? 'duckduckgo'; const urls: Record<string, string> = { duckduckgo: `https://duckduckgo.com/?q=${q}`, google: `https://www.google.com/search?q=${q}`, bing: `https://www.bing.com/search?q=${q}`, wikipedia: `https://${(getLang() || 'en').split('-')[0]}.wikipedia.org/wiki/Special:Search?search=${q}`, yandex: `https://yandex.ru/search/?text=${q}`, baidu: `https://www.baidu.com/s?wd=${q}` }; window.open(urls[e] ?? urls.duckduckgo, '_blank', 'noopener'); }),
    item('define', t('wikipedia'), () => window.open(`https://${ar ? 'ar' : 'en'}.wikipedia.org/w/index.php?search=${q}`, '_blank', 'noopener')),
  ));
}

/** Wrap every text node intersecting `range` in a <mark>. Returns the marks. */
export function wrapRange(range: Range, cls: string, color: string, id: string): HTMLElement[] {
  const marks: HTMLElement[] = [];
  const root = range.commonAncestorContainer;
  const walker = document.createTreeWalker(root.nodeType === 3 ? root.parentNode! : root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (range.intersectsNode(n) && n.textContent?.trim() && !isReading(n) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
  });
  const nodes: Text[] = [];
  let n: Node | null;
  while ((n = walker.nextNode())) nodes.push(n as Text);
  for (const node of nodes) {
    let start = 0, end = node.length;
    if (node === range.startContainer) start = range.startOffset;
    if (node === range.endContainer) end = range.endOffset;
    if (start >= end) continue;
    const target = node.splitText(start);
    target.splitText(end - start);
    const mark = document.createElement('mark');
    mark.className = cls;
    mark.dataset.color = color;
    mark.dataset.hl = id;
    target.parentNode!.insertBefore(mark, target);
    mark.appendChild(target);
    marks.push(mark);
  }
  return marks;
}

/**
 * Where a highlight is among the places its words have in its chapter: which of them (`at`, counted from 0) and a
 * little of the text just before and after it — so that words a chapter has more than once come back where they were
 * marked. Kept with the highlight (db Highlight); an earlier version passes these by.
 */
export interface TextPlace { at?: number; before?: string; after?: string }

/** How many letters of the text around a highlight are kept with it. */
const CONTEXT = 32;

/** Space of any kind, soft hyphens, joiners: what does not count when words are looked for (`\s`, U+00AD, U+200B–200D, U+2060). */
const blank = (c: number): boolean => c <= 0x20 ? c === 0x20 || (c >= 9 && c <= 13)
  : c === 0xa0 || c === 0xad || c === 0x1680 || (c >= 0x2000 && c <= 0x200d) || c === 0x2028 || c === 0x2029 || c === 0x202f || c === 0x205f || c === 0x2060 || c === 0x3000 || c === 0xfeff;
/**
 * Text as it is compared when words are looked for: blanks (see above) count for nothing (a selection across paragraphs
 * has line breaks where the page has none, and the reverse); typographic punctuation as the plain kind (curly quotes, an
 * em dash for two hyphens, an ellipsis for three dots), so words marked with "typographic punctuation" on are found with
 * it off, and the reverse. `map` gives, for each character of the result, its index in `text`.
 * (By character codes into plain arrays: it is done for every letter of a chapter, which may be a whole book.)
 */
function fold(text: string): { folded: string; map: Int32Array } {
  let dots = 0; for (let i = text.indexOf('\u2026'); i >= 0; i = text.indexOf('\u2026', i + 1)) dots++;
  const out = new Uint16Array(text.length + 2 * dots), map = new Int32Array(out.length); let n = 0;
  for (let i = 0; i < text.length; i++) {
    let c = text.charCodeAt(i);
    if (blank(c)) continue;
    if (c >= 0x201c && c <= 0x201f) c = 0x22;
    else if (c >= 0x2018 && c <= 0x201b) c = 0x27;
    else if (c === 0x2014) c = 0x2d;
    else if (c === 0x2026) { c = 0x2e; out[n] = c; map[n++] = i; out[n] = c; map[n++] = i; }
    // (A run of hyphens is one dash: «--» and «---» are both made one «—».)
    if (c === 0x2d && n && out[n - 1] === 0x2d) continue;
    out[n] = c; map[n++] = i;
  }
  // (A piece at a time: a call takes only so many arguments.)
  let folded = ''; for (let i = 0; i < n; i += 8192) folded += String.fromCharCode(...out.subarray(i, Math.min(n, i + 8192)));
  return { folded, map: map.subarray(0, n) };
}

export interface Flat { walker: TreeWalker; nodes: Text[]; starts: number[]; full: string; folded: string; map: Int32Array }
/** The text of `root` (readings left out), and the same as it is compared, with the way back from one to the other. */
function flatten(root: Element): Flat {
  // (Readings, and the numbers of the notes' bubbles, are not the book's text.)
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (isReading(n) || n.parentElement?.closest('.kr-note-badge') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
  const nodes: Text[] = []; const starts: number[] = [];
  let full = ''; let node: Node | null;
  while ((node = walker.nextNode())) { nodes.push(node as Text); starts.push(full.length); full += node.textContent ?? ''; }
  return { walker, nodes, starts, full, ...fold(full) };
}
/** Every place the folded words start in the folded text (overlapping ones too). */
function placesOf(f: Flat, needle: string): number[] {
  const out: number[] = [];
  for (let i = f.folded.indexOf(needle); i >= 0; i = f.folded.indexOf(needle, i + 1)) out.push(i);
  return out;
}
function rangeAt(f: Flat, at: number, len: number): Range {
  const s = f.map[at], e = f.map[at + len - 1] + 1;
  const locate = (pos: number, isEnd: boolean) => {
    let lo = 0, hi = f.nodes.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (f.starts[m] < pos || (isEnd && f.starts[m] === pos)) lo = m; else hi = m - 1; }
    // (Marks put on since the text was read have cut its nodes, the text itself the same: on to the piece that holds the place.)
    let node = f.nodes[lo], start = f.starts[lo]; f.walker.currentNode = node;
    for (let next = f.walker.nextNode() as Text | null; next; next = f.walker.nextNode() as Text | null) {
      const at = start + node.length; if (!(at < pos || (isEnd && at === pos))) break;
      node = next; start = at;
    }
    return { node, offset: pos - start };
  };
  const a = locate(s, false), b = locate(e, true);
  const range = document.createRange();
  range.setStart(a.node, Math.min(a.offset, a.node.length));
  range.setEnd(b.node, Math.min(b.offset, b.node.length));
  return range;
}
const commonEnd = (a: string, b: string) => { let n = 0; while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++; return n; };
const commonStart = (a: string, b: string) => { let n = 0; while (n < a.length && n < b.length && a[n] === b[n]) n++; return n; };

/**
 * Find `text` inside `root` and return a Range, or null. Spaces, line breaks and typographic punctuation do not count
 * (see fold). With a `place` (kept with the highlight when it was made) the one of several places that fits it best
 * — the text around it first, then which of them it was; without one (a highlight from an earlier version) the first,
 * as before: one whose words match exactly preferred to one that matches only so.
 * `read`: the texts already read, by element, for one who looks for several (their words marked in between, not changed).
 */
export function findTextRange(root: Element, text: string, place?: TextPlace, read?: Map<Element, Flat>): Range | null {
  const needle = fold(text).folded;
  if (!needle) return null;
  const f = read?.get(root) ?? flatten(root); read?.set(root, f);
  const hits = placesOf(f, needle);
  if (!hits.length) return null;
  let pick = hits[0];
  if (hits.length > 1 && place && (place.at !== undefined || place.before || place.after)) {
    const before = fold(place.before ?? '').folded, after = fold(place.after ?? '').folded;
    let best = -1;
    hits.forEach((h, i) => {
      const score = commonEnd(before, f.folded.slice(Math.max(0, h - before.length), h)) + commonStart(after, f.folded.slice(h + needle.length, h + needle.length + after.length)) + (i === place.at ? 4 : 0);
      if (score > best) { best = score; pick = h; }
    });
  } else if (hits.length > 1) {
    const exact = text.replace(/\s+/g, ' ').trim();
    pick = hits.find((h) => f.full.slice(f.map[h], f.map[h + needle.length - 1] + 1).replace(/\s+/g, ' ').trim() === exact) ?? hits[0];
  }
  return rangeAt(f, pick, needle.length);
}

/**
 * Where the words of a highlight stood, when they are no longer there as they were (a corrected copy of the book, a name
 * written otherwise since): each of its ends is looked for by twelve letters beside it, of the text kept around it or of
 * its own; of several pairs, the one as far apart as its words were long. Null when that says nothing.
 */
export function findWhereItStood(root: Element, text: string, place: TextPlace, read?: Map<Element, Flat>): Range | null {
  const f = read?.get(root) ?? flatten(root); read?.set(root, f);
  const before = fold(place.before ?? '').folded, own = fold(text).folded, was = before + own + fold(place.after ?? '').folded, N = 12;
  const ends = (p: number): number[] => [...new Set([p - N, p, p - N / 2].flatMap((w) => (w < 0 || w + N > was.length ? [] : placesOf(f, was.slice(w, w + N)).slice(0, 200).map((k) => k + p - w))))];
  const to = ends(before.length + own.length); let best: [number, number] | null = null, off = Math.max(8, own.length * 0.35);
  if (to.length) for (const s of ends(before.length)) for (const e of to) { const d = Math.abs(e - s - own.length); if (e > s && d < off) { off = d; best = [s, e]; } }
  return best && rangeAt(f, best[0], best[1] - best[0]);
}

/**
 * The place (see TextPlace) of the words `text`, selected as `range`, among their places in `root` — kept with a
 * highlight when it is made. Empty when the words are not found as they are in `root` (it is then found as before).
 */
export function textPlace(root: Element, range: Range, text: string): TextPlace {
  const needle = fold(text).folded;
  if (!needle) return {};
  const f = flatten(root);
  const hits = placesOf(f, needle);
  if (!hits.length) return {};
  // Where the selection starts, in the text of `root`.
  let pos = -1;
  for (let k = 0; k < f.nodes.length; k++) {
    const n = f.nodes[k];
    if (n === range.startContainer) { pos = f.starts[k] + range.startOffset; break; }
    if (range.intersectsNode(n) && (n.textContent ?? '').trim()) { pos = f.starts[k]; break; }
  }
  if (pos < 0) return {};
  let start = f.map.findIndex((m) => m >= pos); if (start < 0) start = f.folded.length;
  let at = 0;
  hits.forEach((h, i) => { if (Math.abs(h - start) < Math.abs(hits[at] - start)) at = i; });
  const h = hits[at], end = h + needle.length;
  const clean = (s: string) => s.replace(/\s+/g, ' ');
  const before = h > 0 ? clean(f.full.slice(f.map[Math.max(0, h - CONTEXT)], f.map[h])) : '';
  const after = end < f.folded.length ? clean(f.full.slice(f.map[end - 1] + 1, f.map[Math.min(f.folded.length, end + CONTEXT) - 1] + 1)) : '';
  return { at, ...(before ? { before } : {}), ...(after ? { after } : {}) };
}

/** A floating ruby popover above the selection (auto-readings setting). Disappears when the selection changes. */
let autoPop: HTMLElement | null = null;
function showAutoReadings(text: string, lang: string | undefined, range: Range): void {
  autoPop?.remove();
  const pop = h('div', { class: 'readings-pop', lang: /[\u3040-\u30ff]/.test(text) ? 'ja' : 'zh' }, h('div', { class: 'spinner', style: { width: '16px', height: '16px' } }));
  autoPop = pop; document.body.appendChild(pop);
  const place = () => { const r = range.getBoundingClientRect(); pop.style.left = '0px'; const w = pop.offsetWidth; let x = r.left + r.width / 2 - w / 2; x = Math.max(8, Math.min(window.innerWidth - w - 8, x)); pop.style.left = `${x}px`; pop.style.top = `${pop.classList.contains('dict-offer') && r.top - pop.offsetHeight - 12 >= 8 ? r.top - pop.offsetHeight - 12 : Math.max(8, r.bottom + 12)}px`; };
  place();
  const load = (): void => void import('../readings').then((m) => m.readingsHtml(text, lang)).then((html) => { if (autoPop !== pop) return; if (!html) { pop.remove(); return; } pop.classList.remove('dict-offer'); pop.innerHTML = html; place(); }).catch(async (e) => {
    // (A dictionary not on the device: the same offer as in the readings sheet; its button does not take the selection away.)
    const { missingDict } = await import('../readingdict'); const kind = missingDict(e);
    if (!kind || autoPop !== pop) { pop.remove(); return; }
    const { dictNeeded } = await import('./readingdict');
    pop.classList.add('dict-offer'); pop.addEventListener('pointerdown', (ev) => ev.preventDefault());
    pop.replaceChildren(dictNeeded(kind, () => { if (autoPop !== pop) return; pop.replaceChildren(h('div', { class: 'spinner', style: { width: '16px', height: '16px' } })); load(); }));
    place();
  });
  load();
  const onChange = () => { const sel = document.getSelection(); if (!sel || sel.isCollapsed || sel.toString().trim() !== text) { pop.remove(); if (autoPop === pop) autoPop = null; document.removeEventListener('selectionchange', onChange); } };
  setTimeout(() => document.addEventListener('selectionchange', onChange), 50);
}

/** The sentence the selection sits in (for the vocabulary notebook), or nothing when it cannot be told. */
function sentenceAround(range: Range, text: string): string {
  const block = range.startContainer.parentElement?.closest('p, li, blockquote, h1, h2, h3, h4, td, div, span.pdf-line, .pdf-text');
  const all = (block?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const at = all.indexOf(text.trim().split(/\s+/)[0] ?? '');
  if (!all || at < 0) return '';
  const parts = all.replace(/([.!?؟。！？]) /g, '$1\n').split('\n');
  let pos = 0;
  for (const p of parts) { if (at < pos + p.length + 1) return p.length > 320 ? p.slice(Math.max(0, at - pos - 120), at - pos + 200) : p; pos += p.length + 1; }
  return '';
}
