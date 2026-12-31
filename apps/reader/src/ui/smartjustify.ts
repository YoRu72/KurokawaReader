// Justified text without rivers (src/settings.ts align «smart» and «justify», and the blocks a book justifies under
// «Book's own»). A justified line is filled by stretching its spaces, and the browser breaks the lines one after another
// without looking for better breaks: a long word pushed to the next line leaves three words stretched across the column.
//  - So a paragraph is tried a few ways, as a typesetter would — its spaces a little narrower; with those its letters a
//    hundredth or two of an em closer or wider, or, where letters join (Arabic) and are never spaced, a hundredth or two
//    smaller or larger: too little to be seen, each way breaking its lines elsewhere —, and the way whose gaps come out the
//    most even is kept (data-kr-fit, src/styles/reader.lazy.css). Most come out well as they are.
//  - A paragraph that still has a gap wider than «Largest word gap» allows is set ragged (data-kr-rag) — under «Smart
//    justify» and «Book's own»; «Justified» stays justified.
//  - Measured, not guessed: the width each space between words is given on the screen (a Range over the one character),
//    against the space's own width in the paragraph's face (a canvas measure).
//  - Cheap on large chapters: only paragraphs near the screen are looked at (an IntersectionObserver a screen ahead),
//    each once for a given width and type (`gen`), within a few milliseconds a turn; the rest wait for idle moments. The
//    ones a place or a chapter is opened at are done at once, before they are painted (settleFrom).
//  - Japanese, Chinese and Korean text (justified between letters) is left as it is.
// (0.7 em more than a word space, unless the setting says otherwise.)
export const MAX_EXTRA_EM = 0.7;
/** What a paragraph can be: a division too, when it holds words of its own (books that write their paragraphs so). */
export const PARAGRAPHS = 'p, li, blockquote, dd, div';
/** A way of setting a paragraph: how much of the setting's narrowing its spaces are given, and the step of its letters. */
type Way = readonly [narrowed: number, step: number];
/** The ways tried, in order, and the furthest, tried only when those leave a gap too wide: by the letters' spacing; by
 *  their size; by the spaces alone. The steps are hundredths: of an em apart, or of their size. */
interface Kind { mark: string; steps: number[]; ways: Way[]; far: Way[] }
const SPACED: Kind = { mark: 'l', steps: [0, 1, 1.5, 2], ways: [[0, 0], [1, 0], [1, -1], [1, 1], [1, -2], [1, 2]], far: [[1, -3], [1, 3]] };
const SIZED: Kind = { mark: 'z', steps: [0, 1, 2], ways: [[0, 0], [1, 0], [1, -1], [1, 1], [0.5, 0]], far: [[1, -2], [1, 2]] };
const SPACES: Kind = { mark: '', steps: [0], ways: [[0, 0], [1, 0], [0.5, 0]], far: [] };
const ASIS: Kind = { ...SPACES, ways: [[0, 0]] };
/** Shares of the widest gap allowed: one no wider than the first is not noticed, and the way that has none wider is taken;
 *  one wider than the second is, and the furthest ways are tried. */
const GOOD = 0.43, HARD = 0.57;
/** Not words of the paragraph itself: blocks inside it (each a paragraph of its own), and what is not its text. */
const INNER = /^(P|LI|BLOCKQUOTE|DD|DT|DIV|UL|OL|DL|TABLE|H[1-6]|PRE|FIGURE|SECTION|ARTICLE|ASIDE|RT|RP|SCRIPT|STYLE|svg|math)$/;
/** Letters that join or pile up: never spaced. */
const JOINED = /[\u0590-\u109F\uFB1D-\uFDFF\uFE70-\uFEFC]/;
/** (A paragraph longer than this — a chapter in one — is judged by its first spaces.) */
const MOST = 1200;

let gen = 0;
const judged = new WeakMap<Element, number>();
/** How long each paragraph's text was then: another length, and it is set again (translated, a name respelt). */
const lengths = new WeakMap<Element, number>();
const pending = new Set<HTMLElement>(), near = new Set<HTMLElement>();
/** The paragraphs shown last by settleFrom: on the screen, though the observer may not have told of them yet. */
let shown: HTMLElement[] = [];
let ctx: CanvasRenderingContext2D | null = null;
const natural = new Map<string, number>();
let range: Range | null = null;

/** The width of a space in a face, in px. */
function spaceOf(cs: CSSStyleDeclaration, size: number): number {
  const font = `${cs.fontStyle} ${cs.fontWeight} ${size}px ${cs.fontFamily}`;
  let w = natural.get(font);
  if (w === undefined) {
    ctx ??= document.createElement('canvas').getContext('2d');
    if (ctx) ctx.font = font;
    w = ctx ? ctx.measureText(' ').width : size * 0.27;
    natural.set(font, w);
  }
  return w;
}

interface Spot { n: Text; i: number }
/** A paragraph being tried: its spaces, the ways, and the best way so far. (Lengths in px; `max`, the widest gap allowed, in em.) */
interface Trial { p: HTMLElement; size: number; space: number; ws: number; max: number; ragged: boolean; at: Spot[]; end: Spot; rtl: boolean; kind: Kind; ways: Way[]; far: Way[]; best: Way; cost: number; worst: number }

/** The words of `p` itself, not of the blocks inside it. */
const ownText = (p: Element) => document.createTreeWalker(p, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, (n) => (n.nodeType === 3 ? NodeFilter.FILTER_ACCEPT : INNER.test((n as Element).tagName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP));

/** What there is to try on `p` (its marks taken off before); null when it is not justified, or has nothing to stretch. */
function trial(p: HTMLElement): Trial | null {
  if (!p.isConnected) return null;
  const cs = getComputedStyle(p);
  if (cs.textAlign !== 'justify' || /^(ja|zh|ko)/.test(p.closest('[lang]')?.getAttribute('lang') ?? '')) return null;
  if (!p.offsetWidth) { judged.delete(p); return null; }
  const at: Spot[] = []; let end: Spot | null = null, prev = ' ', joined = false;
  const walk = ownText(p);
  for (let n = walk.nextNode() as Text | null; n && at.length < MOST; n = walk.nextNode() as Text | null) {
    const d = n.data; joined ||= JOINED.test(d);
    for (let i = 0; i < d.length && at.length < MOST; i++) {
      const c = d.charCodeAt(i); const blank = c === 32 || (c >= 9 && c <= 13);
      if (!blank) end = { n, i }; else if (prev !== ' ') at.push({ n, i });
      prev = blank ? ' ' : 'x';
    }
  }
  if (!at.length || !end) return null;
  const size = parseFloat(cs.fontSize) || 16; const v = (k: string) => parseFloat(cs.getPropertyValue(k)) || 0;
  const own = spaceOf(cs, size), ws = v('--r-justify-ws') * size, letter = parseFloat(cs.letterSpacing) || 0, rtl = cs.direction === 'rtl';
  // (Blocks inside would take its spacing over: left as it is. Letters that join, or that the book spaces itself, are not
  // spaced; a size of the book's own is not changed.)
  const kind = p.querySelector(PARAGRAPHS) ? ASIS : !rtl && !joined && Math.abs(letter - v('--r-letter-n') * size) < 0.05 ? SPACED : p.parentElement && parseFloat(getComputedStyle(p.parentElement).fontSize) === size ? SIZED : SPACES;
  // (A face whose space is narrow already — Sultan's — is not narrowed as much: its words would run together.)
  const most = !ws ? 0 : own + ws < own * 0.68 ? 0.5 : 1; const seen = new Set<string>();
  const [ways, far] = [kind.ways, kind.far].map((list) => list.map(([n, l]): Way => [Math.min(n, most), l]).filter((w) => !seen.has(w.join()) && seen.add(w.join())));
  // (Its space as the reader's settings have it.)
  return { p, size, space: own + v('--r-word-n') * size + letter, ws, max: v('--r-gap-max') || MAX_EXTRA_EM, ragged: p.closest<HTMLElement>('.reader')?.dataset.align !== 'justify', at, end, rtl, kind, ways, far, best: ways[0], cost: Infinity, worst: Infinity };
}
function mark(x: Trial, [narrowed, step]: Way): void {
  const m = [narrowed ? (narrowed === 1 ? 'n' : 'h') : '', step ? x.kind.mark + step : ''].filter(Boolean).join(' ');
  if (m) x.p.setAttribute('data-kr-fit', m); else x.p.removeAttribute('data-kr-fit');
}
const boxAt = (s: Spot) => { range ??= document.createRange(); range.setStart(s.n, s.i); range.setEnd(s.n, s.i + 1); return range.getBoundingClientRect(); };
/** How `x` came out in the way it is set in now: kept when better than the best so far. True once it is good enough. */
function weigh(x: Trial, w: Way): boolean {
  const gaps: number[] = []; let top = -Infinity;
  for (const s of x.at) {
    const r = boxAt(s); if (!r.width) continue;   // (A space where the line breaks: no room of its own.)
    const e = (r.width - x.space) / x.size;
    if (Math.abs(r.top - top) > x.size * 0.7) { top = r.top; gaps.push(e); } else if (e > gaps[gaps.length - 1]) gaps[gaps.length - 1] = e;
  }
  // The last line is not stretched; a short word alone on it is a small fault.
  const r = boxAt(x.end); const alone = Math.abs(r.top - top) > x.size * 0.7; const b = x.p.getBoundingClientRect();
  if (!alone) gaps.pop();
  const lone = alone && gaps.length > 0 && (x.rtl ? b.right - r.left : r.right - b.left) < b.width * 0.16;
  // (A gap counts by its cube: one of three spaces' width is worse than three a little wide.)
  const tight = x.space / x.size / 4, good = x.max * GOOD;
  let cost = (lone ? 0.3 : 0) + (x.kind.steps[Math.abs(w[1])] / 2) ** 2 * 0.35 + (-x.ws * w[0] / x.size / tight) ** 3 / 4, worst = 0;
  for (const e of gaps) { cost += e > 0 ? (e / good) ** 3 : (-e / tight) ** 3 / 2; if (e > worst) worst = e; }
  if (cost < x.cost - 1e-6) { x.best = w; x.cost = cost; x.worst = worst; }
  return worst <= good && !lone;
}

/** The paragraphs `ps` set the way their gaps come out the most even; ragged, those with a gap still too wide. All of them
 *  are given a way and then all are measured: the text is laid out once a way, not once a paragraph. (Also for «Text as
 *  image», src/ui/textcard.ts: the words set again beside the page.) */
export function settle(ps: readonly HTMLElement[]): void {
  for (const p of ps) { p.removeAttribute('data-kr-rag'); p.removeAttribute('data-kr-fit'); judged.set(p, gen); lengths.set(p, p.textContent!.length); }
  const all = ps.map(trial).filter((x) => x !== null);
  for (let open = all, k = 0; open.length; k++) {
    for (const x of open) mark(x, x.ways[k]);
    open = open.filter((x) => {
      if (weigh(x, x.ways[k])) return false;
      if (k + 1 === x.ways.length && x.worst > x.max * HARD) { x.ways = [...x.ways, ...x.far]; x.far = []; }
      return k + 1 < x.ways.length;
    });
  }
  for (const x of all) { mark(x, x.best); if (x.ragged && x.worst > x.max) { x.p.removeAttribute('data-kr-fit'); x.p.setAttribute('data-kr-rag', ''); } }
}

/** `ps` settled a few at a time while `more()`; what is left waits for idle moments. */
function work(ps: Iterable<HTMLElement>, more: () => boolean): void {
  let some: HTMLElement[] = [];
  for (const p of ps) {
    if (judged.get(p) === gen) { pending.delete(p); continue; }
    if (!some.length && !more()) break;
    some.push(p); pending.delete(p);
    if (some.length === 4) { settle(some); some = []; }
  }
  if (some.length) settle(some);
}
let idleId = 0;
function drain(deadline?: IdleDeadline): void {
  idleId = 0;
  const end = performance.now() + 6;
  work(pending, () => (deadline ? deadline.timeRemaining() > 2 : performance.now() < end));
  if (pending.size && !idleId) idleId = (window.requestIdleCallback ?? ((f: IdleRequestCallback) => window.setTimeout(() => f({ timeRemaining: () => 8, didTimeout: true }), 50)))(drain);
}
/** The paragraphs of `c`: a division only when it holds words of its own. */
const paragraphs = (c: ParentNode) => [...c.querySelectorAll<HTMLElement>(PARAGRAPHS)].filter(holdsWords);
export const holdsWords = (p: Element) => p.tagName !== 'DIV' || [...p.childNodes].some((n) => (n.nodeType === 3 ? /\S/.test((n as Text).data) : n.nodeType === 1 && !INNER.test((n as Element).tagName) && /\S/.test(n.textContent ?? '')));

/** The paragraphs that fill `height` px from `from` on (`back`: up to it) settled now — the reader is about to show them,
 *  and they are to have their lines the first time they are painted (the observer tells of them only after that). Within
 *  `ms`: what is left is settled as the rest. */
export function settleFrom(from: Element, height: number, back = false, ms = 40): void {
  const root = from.closest('.kr-content'); if (!root) return;
  const end = performance.now() + ms;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, (n) => ((n as HTMLElement).hidden ? NodeFilter.FILTER_REJECT : (n as Element).matches(PARAGRAPHS) && holdsWords(n as Element) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP));
  walk.currentNode = from; if (back) while (walk.lastChild()) { /* the last paragraph in it */ }
  const within = (walk.currentNode as Element).closest<HTMLElement>(PARAGRAPHS); const start = from.getBoundingClientRect(); const ps: HTMLElement[] = [];
  const next = () => (back ? walk.previousNode() : walk.nextNode()) as HTMLElement | null;
  for (let p = within && root.contains(within) && holdsWords(within) ? within : next(); p && ps.length < 60; p = next()) {
    const r = p.getBoundingClientRect();
    if (back ? r.bottom < start.bottom - height : r.top > start.top + height) break;
    ps.push(p);
  }
  shown = ps; work(ps, () => performance.now() < end);
}

/** Watch the paragraphs of `el` (and those added later, on its «kr-content-changed»). Only the paragraphs of the runs
 *  or chapters near the screen are observed themselves: a book of thirty thousand paragraphs is not thirty thousand
 *  targets. */
export function watchJustify(el: HTMLElement): () => void {
  const mine = new Set<HTMLElement>();
  let io: IntersectionObserver | null = null, outer: IntersectionObserver | null = null, gone = false, tries = 0;
  const add = () => {
    if (!outer) return;
    const chapters = el.querySelectorAll<HTMLElement>(':scope > .kr-chapter');
    for (const c of chapters.length ? chapters : [el]) {
      const runs = c.querySelectorAll<HTMLElement>('.kr-run'); if (!runs.length) { outer.observe(c); continue; }
      // (In a long chapter in runs, those that stand outside them are observed themselves: few.)
      runs.forEach((r) => outer!.observe(r)); for (const p of paragraphs(c)) if (!p.closest('.kr-run')) { io!.observe(p); mine.add(p); }
    }
  };
  const start = () => {
    if (gone) return;
    // (The reader's scroller as the root — with the window's, a margin does not reach past the scroller's edge —: waited
    // for while the text is not yet put in it.)
    const root = el.closest('.reader-scroll');
    if (!root && tries++ < 60) { requestAnimationFrame(start); return; }
    io = new IntersectionObserver((es) => {
      for (const e of es) {
        const p = e.target as HTMLElement;
        if (e.isIntersecting) { near.add(p); if (judged.get(p) !== gen) pending.add(p); } else { near.delete(p); pending.delete(p); }
      }
      drain();
    }, { root, rootMargin: '100% 0px' });
    outer = new IntersectionObserver((es) => {
      for (const e of es) for (const p of paragraphs(e.target)) {
        if (e.isIntersecting) { io!.observe(p); mine.add(p); } else { io!.unobserve(p); mine.delete(p); near.delete(p); pending.delete(p); }
      }
    }, { root, rootMargin: '200% 0px' });
    add();
  };
  start();
  el.addEventListener('kr-content-changed', add);
  // (Marks put round words — a highlight, a word read aloud — leave the text as long as it was: not set again.)
  const words = new MutationObserver((ms) => {
    const ps = new Set(ms.map((m) => (m.target instanceof Element ? m.target : m.target.parentElement)?.closest<HTMLElement>(PARAGRAPHS)));
    for (const p of ps) if (p && lengths.has(p) && lengths.get(p) !== p.textContent!.length) { judged.delete(p); if (near.has(p)) pending.add(p); }
    if (pending.size) drain();
  });
  words.observe(el, { childList: true, characterData: true, subtree: true });
  return () => {
    gone = true; words.disconnect();
    el.removeEventListener('kr-content-changed', add);
    io?.disconnect(); outer?.disconnect();
    for (const p of mine) { near.delete(p); pending.delete(p); }
    mine.clear(); shown = [];
  };
}

/** The width, the type or the alignment changed: every paragraph is judged again — those on the screen at once, before
 *  they are painted, the others near it after them. */
export function rejudge(): void {
  gen++; natural.clear();
  const seen: HTMLElement[] = [];
  for (const p of new Set([...near, ...shown])) { pending.add(p); const r = p.getBoundingClientRect(); if (r.bottom > 0 && r.top < window.innerHeight) seen.push(p); }
  const end = performance.now() + 40;
  work(seen, () => performance.now() < end);
  drain();
}

// (The window resized — another width for the lines — or a face come in after the text was judged: at once, before the
// place read last is put back by the lines as they are then.)
{
  let tmr = 0;
  window.addEventListener('resize', () => { window.clearTimeout(tmr); tmr = window.setTimeout(rejudge, 150); });
  document.fonts?.addEventListener?.('loadingdone', rejudge);
}
