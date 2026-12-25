// The comic reader's pages on the screen (src/views/comic.ts holds the reader's shell around it). Two ways:
//  - one page per screen (left to right, right to left, vertical): a rail with the pages near the current one (two on
//    each side, their pictures decoded ahead at the size shown, the rest let go). The finger moves the rail, one write a
//    frame; let go, it runs on by itself on the compositor at the finger's speed, and nothing else is done before it
//    stands: no page made, no picture decoded, nothing told to the host (`rest`, as the reference's pager works only
//    when it is idle). Quick turns are counted one by one from the page aimed at. The page fitted as set (fit screen, stretch, fit width, fit height, original size, smart
//    fit), started at the edge reading starts from; pinched up to 5×, moved about, a double tap in to 2× at that
//    spot and back out; zoomed in, a tap on a side moves a screen's width that way and turns only at the edge; a wide
//    page shown whole eases in to fill the height (landscape zoom);
//  - a strip (long strip, no gaps; continuous vertical, a gap): every page a placeholder as tall as its learned size
//    makes it, only those near the screen holding their pictures; double tap to zoom (3× at most), pinched too.
// Items: the pages' display pieces (process.ts — one per page today) between the pages before and after
// the volume (when given). Taps go to the tap zones (zones.ts); what no zone claims goes to `onMenu`.
// Adapted from Mihon's reader (app/src/main/java/eu/kanade/tachiyomi/ui/reader/viewer: pager, webtoon, read at commit
// e432937015fd6a8ba91f9cfec4e1692e6a265c3c): © 2015 Javier Tomás, © 2024 Mihon Open Source Project, Apache License 2.0
// (http://www.apache.org/licenses/LICENSE-2.0). Changed: written anew in TypeScript for the browser.
import type { PageSource, ComicPage } from './pages';
import { prepare, pieceSize, pairUp, isWide, WHOLE, type Piece, type Box } from './process';
import { measure, isAnimatedGif, type Border, type Edge } from './crop';
import { sliceBeside, letGo } from './beside';
import { small } from './small';
import { zonesOf, hitZone, stepOf, type ZoneLayout, type ZoneInvert } from './zones';

export type Mode = 1 | 2 | 3 | 4 | 5;
export type Scale = 'fit' | 'stretch' | 'width' | 'height' | 'original' | 'smart';
export type ZoomStart = 'auto' | 'left' | 'right' | 'center';
export interface ViewerOptions {
  transitions: boolean; scale: Scale; zoomStart: ZoomStart; navPan: boolean; landscapeZoom: boolean; stripZoom: boolean;
  zones: ZoneLayout; invert: ZoneInvert;
  /** Wide pages: split in halves / turned (the reversals), as set for this way of reading. */
  split?: boolean; splitInvert?: boolean; rotate?: boolean; rotateInvert?: boolean;
  /** Two pages side by side (one page per screen), and the pairing shifted by one page. */
  dual?: 'never' | 'always' | 'wide'; shift?: boolean;
  /** Borders trimmed; the background chosen from the page's border («auto»). */
  crop?: boolean; auto?: boolean;
  /** The strip: room left and right (percent of the width), and no zooming out below the width. */
  padding?: number; noZoomOut?: boolean;
  /** … how wide it is at most on a wide screen (CSS px; 0: all of it), and the gap between its pages where it has one. */
  stripMax?: number; gap?: number;
  /** A long press (a right click) on a page is told. */
  longPress?: boolean;
  /** A double tap zooms a page (one page per screen; the strip has `stripZoom`); how long zooming takes (ms, 0: at once). */
  tapZoom?: boolean; zoomMs?: number;
}
/** One shown part of a page: the page, the part of its picture, which of the page's parts it is. */
export interface Part { page: number; piece: Piece; k: number; pg: ComicPage }
type PageItem = { kind: 'page'; page: number; parts: Part[] };
/** The page between two chapters of one run: after the page of the one, before that of the next. */
interface Between { kind: 'between'; from: ComicPage; to: ComicPage }
type Item = PageItem | { kind: 'before' } | { kind: 'after' } | Between;
/** Where the strip stands: an item, and either how far through it the screen begins, or how far below the screen's top it does. */
interface Hold { key: string; page: number; f: number; d: number }
/** What a long press found: the page, how it is shown (its crop and turn), and the picture's own size. */
export interface Pressed { page: number; piece: Piece; x: number; y: number }

export const isStrip = (m: Mode) => m === 4 || m === 5;
export const isHorizontal = (m: Mode) => m === 1 || m === 2;
/** Taller than this at the strip's width (CSS px): drawn as slices. */
const SLICE_AT = 4096;
const PAGED_MAX = 5, STRIP_MAX = 3, STRIP_WIDE = 900, DOUBLE_TAP_MS = 300, ZOOM_MS = 500, NEAR = 2;
/** A turn's slide: a tap's, the shortest and the longest after a finger; it runs out as 1 − (1 − t)³, which begins at three times
 *  its mean speed. A fling: px a ms, over at least so many px; else the page is turned once so much of the screen went by. */
const TURN_MS = 220, TURN_LEAST = 120, TURN_MOST = 320, EASE = 'cubic-bezier(.3333, 1, .6667, 1)', FLING = 0.4, FLING_PX = 24, FAR = 0.22, SLOP = 8, MIDWAY_MS = 300;
/** A touch the system took away that began this near the screen's edge (CSS px) was the system's (back, home, the shade): it turns nothing. */
const RIM = 40;
/** A picture larger than shown by this much is drawn from a copy at the size shown. */
const SPARE = 1.25;
/** The gap between pages in the continuous vertical mode (CSS px). */
const GAP = 16;

/** What is heard of a finger: a pointer's event, or a touch's put in its words. */
type Finger = Pick<PointerEvent, 'type' | 'pointerId' | 'clientX' | 'clientY' | 'timeStamp'> & { getCoalescedEvents?: () => PointerEvent[] };
/** Whether a finger was lifted elsewhere than where its last move left it: the way there counts as a move of its own. (A phone short of
 *  time tells of it only with the lift: what came before in one move or none is a swipe all the same, no tap and no finger at rest.
 *  With no move heard at all it has to be as far as a fling: a tap that slips a little is still a tap.) */
const lifted = (p: { x: number; y: number }, from: { x: number; y: number }, e: Finger): boolean =>
  Math.hypot(e.clientX - p.x, e.clientY - p.y) > (p.x === from.x && p.y === from.y ? FLING_PX : 1);

/** The picture an object URL stands for (a page asked of its book again would be unpacked a second time). */
const pictureAt = async (u: string): Promise<Blob> => (await fetch(u)).blob();

export interface ComicViewerHost {
  container: HTMLElement;
  source: PageSource;
  /** The pages before and after the volume (null: none). */
  before: () => HTMLElement | null;
  after: () => HTMLElement | null;
  /** Chapters that follow each other in one source (the page's `chapter` changes): what stands between them, null for nothing.
   *  Not given: the chapters are folders of one book, and nothing stands between. */
  between?: (from: ComicPage, to: ComicPage) => HTMLElement | null;
  /** The least height such a page needs in a strip (CSS px). */
  room?: number;
  /** The item shown changed (a page, or the page before / after the volume). One page per screen: told once the slide has
   *  ended; `passed` are the items gone by since the last time, in their order, when several were turned quickly. */
  onChange: (state: { item: number; page: number; kind: Item['kind']; total: number; offset: number; shown: number; shownEnd: number; shownTotal: number; passed: { kind: Item['kind']; pages: number[] }[] }) => void;
  /** What stands in the place of a page that cannot be shown: the host's words and its «Try again» (`retry`). */
  failed?: (page: number, retry: () => void, why: unknown) => HTMLElement;
  /** The border colour of the page shown (white, black or neither), for the background «Automatic». */
  onBackground?: (edge: Edge) => void;
  /** A step past the first or the last item (a tap, a key, a swipe, the wheel): on into the volume before or after. */
  onEdge?: (dir: 1 | -1) => void;
  /** A tap no zone claims (the bars shown or hidden). */
  onMenu: () => void;
  /** A long press on a page (a right click on a computer): the event `kr:comic-longpress` on the container too. */
  onLongPress?: (hit: Pressed) => void;
}

export class ComicViewer {
  readonly el: HTMLElement;
  private mode: Mode;
  private o: ViewerOptions;
  private items: Item[] = [];
  private cur = 0;
  private disposed = false;
  private cleanups: (() => void)[] = [];
  // one page per screen
  private track: HTMLElement | null = null;
  /** The pages as one, moved by one transform: `base` is the item it stands at when it is not moved, `pull` how far (px) it is off the
   *  current item's place while a finger holds it, `glide` its way there. */
  private rail: HTMLElement | null = null; private base = 0; private pull = 0; private held = false;
  private glide: { a: Animation; from: number; ms: number; t0: number; timer: number } | null = null;
  /** The view's size, read when it is laid out: a turn asks the page for nothing. */
  private W = 1; private H = 1;
  /** Turns the host has not been told of, the items gone by meanwhile, and a change of the items kept until the pages stand still. */
  private untold = false; private telling = 0; private ahead = 0; private passed: Item[] = []; private later = false; private forward = true;
  /** A page was turned to and has not come to rest yet; and the host's word in the middle of a long run of turns. */
  private entering = false; private midway = 0;
  private slots = new Map<number, HTMLElement>();
  private z = 1; private x = 0; private y = 0; private bw = 0; private bh = 0;
  private landscapeTimer = 0;
  // strip
  private scroller: HTMLElement | null = null;
  private list: HTMLElement | null = null;
  private blocks: HTMLElement[] = [];
  private heights: number[] = [];
  private stripZ = 1;
  private raf = 0;
  private lastStripItem = -1;
  // borders, sizes, slices (by the page's own number, which stays when pages are put before it)
  private borders = new Map<number, Border>();
  private analysing = new Map<number, Promise<void>>();
  private animated = new Map<number, boolean>();
  private builtPairing = false;
  private sizing = 0;
  private rebuildTimer = 0;
  private sliceBlobs = new Map<number, Promise<Blob>>();
  private sliceQ: Promise<unknown> = Promise.resolve();
  private slicePx = 0; private slicePeakPx = 0; private sliceDrawn = 0;

  constructor(private host: ComicViewerHost, mode: Mode, o: ViewerOptions) {
    this.mode = mode; this.o = o;
    this.el = document.createElement('div');
    this.el.className = 'cm-view';
    host.container.append(this.el);
    this.pressed();
    const ro = new ResizeObserver(() => this.relayout()); ro.observe(this.el); this.cleanups.push(() => ro.disconnect());
    this.build(0);
  }

  /** A finger lifted far from where it was put down has pressed nothing. (With no move between the two, as a busy phone tells of a quick
   *  swipe, the browser takes them for a tap, and clicks the button that lay under the finger on a card between chapters.) */
  private pressed(): void {
    let from: { id: number; x: number; y: number } | null = null, far = false;
    this.el.addEventListener('pointerdown', (e) => { far = false; from = e.pointerType === 'mouse' ? null : { id: e.pointerId, x: e.clientX, y: e.clientY }; }, true);
    this.el.addEventListener('pointerup', (e) => { if (from?.id === e.pointerId) far = Math.hypot(e.clientX - from.x, e.clientY - from.y) > FLING_PX; }, true);
    // (A key's or a program's click is no finger's: it has no count.)
    this.el.addEventListener('click', (e) => { if (far && e.detail) { e.preventDefault(); e.stopPropagation(); } far = false; }, true);
  }

  get rtl(): boolean { return this.mode === 2; }
  get strip(): boolean { return isStrip(this.mode); }
  get total(): number { return this.host.source.pages.length; }
  /** The page shown (0-based), the one before the volume counting as the first, the one after as the last. */
  get page(): number { return this.pageAt(this.cur); }
  private pageAt(i: number): number {
    if (this.items[i]?.kind === 'before') return 0;
    for (; i >= 0; i--) { const it = this.items[i]; if (it?.kind === 'page') return it.parts[i === this.cur ? 0 : it.parts.length - 1].pg.index; }
    return Math.max(0, this.total - 1);
  }
  /** Every page of the item shown (two when they stand side by side). */
  get pagesShown(): number[] { const it = this.items[this.cur]; return it?.kind === 'page' ? [...new Set(it.parts.map((x) => x.pg.index))] : []; }
  /** The pieces on show (a page split in two counts two, two pages side by side count two): the total, and the number
   *  of the first (1-based) and last of the current item. The slider and the page count are in these. */
  get displayTotal(): number { return this.starts.total; }
  get displayPos(): number { const i = this.items[this.cur]; return i?.kind === 'page' ? this.starts.at[this.cur] + 1 : Math.max(1, this.starts.at[this.cur] ?? this.starts.total); }
  private starts: { at: number[]; total: number } = { at: [], total: 0 };
  get item(): number { return this.cur; }
  get itemKind(): Item['kind'] { return this.items[this.cur]?.kind ?? 'page'; }
  get zoom(): number { return this.strip ? this.stripZ : this.z; }

  /** The mode or the options changed: laid out again at the same page. */
  set(mode: Mode, o: ViewerOptions): void {
    this.flush();
    const page = this.page, offset = this.offset();
    this.mode = mode; this.o = o;
    this.build(page, offset);
  }

  /** The items again after something about them changed (a page's true size, the volumes before and after found, pages added to
   *  the source): whatever stays the same is left as it is — no picture made anew, the zoom, the slide and the place kept. */
  refresh(): void {
    if (this.disposed) return;
    // (In the middle of a turn the page would jump: when it stands.)
    if (!this.strip && this.rail && !this.idle) { this.later = true; return; }
    this.later = false;
    // (Pages may have been put before these, or taken away: each page knows its number now.)
    const was = this.items[this.cur], page = Math.max(0, Math.min(this.total - 1, this.page)), off = this.offset(); const oldKeys = this.keys;
    const hold = this.strip ? this.hold(() => true) : null;
    this.makeItems();
    const at = new Map(this.keys.map((k, i) => [k, i] as const)); const now = was ? this.findKey(oldKeys[this.cur]) : undefined;
    if (now === undefined || !(this.strip ? this.scroller : this.track)) { this.build(page, off); return; }
    this.cur = now;
    if (this.strip) {
      const have = new Map(this.blocks.map((b, i) => [oldKeys[i], b] as const));
      this.blocks = this.items.map((it, i) => {
        const b = it.kind === 'page' ? have.get(this.keys[i]) : undefined;
        if (b) { have.delete(this.keys[i]); b.dataset.item = String(i); this.renumber(b, it as PageItem); return b; }
        return this.blockFor(it, i);
      });
      for (const b of have.values()) { this.dropSlices(b); b.remove(); }
      let next = this.list!.firstChild; for (const b of this.blocks) { if (b === next) next = b.nextSibling; else this.list!.insertBefore(b, next); }
      this.heights = []; this.measureStrip(false); if (hold) this.restore(hold);
      this.lastStripItem = -1; this.syncStrip(); return;
    }
    const slots = new Map<number, HTMLElement>();
    for (const [i, s] of this.slots) { const j = at.get(oldKeys[i]); if (j === undefined || this.items[j].kind !== 'page') this.takeOut(s); else { s.dataset.item = String(j); this.renumber(s, this.items[j] as PageItem); slots.set(j, s); } }
    this.slots = slots; for (const s of slots.values()) delete s.dataset.at; this.placeSlots(); this.emit();
  }

  /** Sizes were learned elsewhere (the pages came in ahead of being shown). */
  sizesChanged(): void { if (this.disposed) return; if (this.strip) { this.measureStrip(); this.syncStrip(); } this.learned(); }
  /** The pages' numbers on what is kept, after pages were put before them. */
  private renumber(el: HTMLElement, it: PageItem): void {
    if (el.dataset.page === String(it.page)) return; el.dataset.page = String(it.page);
    const box = el.querySelector<HTMLElement>('.cm-piece'); if (box) box.dataset.page = String(it.page);
    el.querySelectorAll<HTMLElement>('.cm-part').forEach((x) => { x.dataset.page = String(it.parts[Number(x.dataset.i)]?.page ?? it.page); });
  }

  /** Two pages side by side now: asked for, one page per screen, and (when «on wide screens») the screen wider than tall. */
  private pairing(): boolean {
    const d = this.o.dual ?? 'never';
    return !this.strip && (d === 'always' || (d === 'wide' && this.W > this.H));
  }
  private wideOf(p: number): boolean { const pg = this.host.source.pages[p]; return isWide({ w: pg.width ?? 0, h: pg.height ?? 0 }); }
  private trimOf(p: number): Box | null { const id = this.idOf(p); return this.o.crop && !this.animated.get(id) ? this.borders.get(id)?.box ?? null : null; }
  /** A page's own number: the same however many pages are put before it. */
  private idOf(p: number): number { return this.host.source.pages[p]?.id ?? p; }
  private state(paired = false, p = -1): Parameters<typeof prepare>[1] {
    return { rtl: this.rtl, strip: this.strip, split: this.o.split, splitInvert: this.o.splitInvert, rotate: this.o.rotate, rotateInvert: this.o.rotateInvert, trim: p >= 0 ? this.trimOf(p) : null, paired };
  }
  private partsOf(p: number, paired: boolean): Part[] {
    const pg = this.host.source.pages[p];
    return prepare({ w: pg.width ?? 0, h: pg.height ?? 0 }, this.state(paired, p)).map((piece, k) => ({ page: p, piece, k, pg }));
  }
  private buildItems(): Item[] {
    const src = this.host.source; const out: Item[] = [];
    if (this.host.before()) out.push({ kind: 'before' });
    // (Chapters in one run: each paired on its own, with the page between when there is one.)
    const runs: ComicPage[][] = []; for (const p of src.pages) { const run = runs[runs.length - 1]; if (run && !(this.host.between && run[0].chapter !== p.chapter)) run.push(p); else runs.push([p]); }
    runs.forEach((run, r) => {
      if (r) { const from = runs[r - 1][runs[r - 1].length - 1]; if (this.host.between!(from, run[0])) out.push({ kind: 'between', from, to: run[0] }); }
      const i0 = run[0].index;
      if (this.pairing()) {
        for (const g of pairUp(run.map((p) => this.wideOf(p.index)), !!this.o.shift)) out.push({ kind: 'page', page: g[0] + i0, parts: g.flatMap((i) => this.partsOf(i + i0, true)) });
      } else {
        for (const p of run) for (const part of this.partsOf(p.index, false)) out.push({ kind: 'page', page: p.index, parts: [part] });
      }
    });
    if (this.host.after()) out.push({ kind: 'after' });
    return out;
  }
  private makeItems(): void {
    this.items = this.buildItems(); this.builtPairing = this.pairing();
    this.keys = this.items.map((it) => this.keyOf(it));
    let n = 0; const at: number[] = [];
    for (const it of this.items) { at.push(n); if (it.kind === 'page') n += it.parts.length; }
    this.starts = { at, total: n };
  }
  /** What an item shows (which page, which part, which pair), the same however the items round it change. */
  private keys: string[] = [];
  private keyOf(it: Item): string {
    if (it.kind === 'page') return it.parts.map((x) => `${x.pg.id ?? x.page}.${x.k}`).join('+');
    // (The page after a chapter is the page between once the next one is there; the one before it, too.)
    const pages = this.host.source.pages; return it.kind === 'between' ? `>${it.from.chapter}` : it.kind === 'after' ? `>${pages[pages.length - 1]?.chapter ?? 0}` : `<${pages[0]?.chapter ?? 0}`;
  }
  private findKey(k: string): number | undefined {
    const i = this.keys.indexOf(k); if (i >= 0) return i; if (k[0] !== '<') return undefined;
    const j = this.items.findIndex((it) => it.kind === 'between' && `<${it.to.chapter}` === k); return j < 0 ? undefined : j;
  }
  /** What stands in an item that is no page. */
  private wordsOf(it: Item): HTMLElement | null { return it.kind === 'before' ? this.host.before() : it.kind === 'after' ? this.host.after() : it.kind === 'between' ? this.host.between!(it.from, it.to) : null; }
  /** A page's size became known: the items again if the shape changed (a wide page found, to split or to stand alone). */
  private learned(): void {
    if (this.disposed || this.rebuildTimer) return;
    this.rebuildTimer = window.setTimeout(() => {
      this.rebuildTimer = 0; if (this.disposed) return;
      if (this.buildItems().map((i) => this.keyOf(i)).join() !== this.keys.join()) this.refresh();
    }, 60);
  }
  /** The sizes of all the pages, read one after another from the page shown outward, while the shape depends on them
   *  (split, two pages side by side). */
  private async learnSizes(): Promise<void> {
    if (this.host.source.lazy) return;
    if (!((this.o.split && !this.o.rotate) || (!this.strip && (this.o.dual ?? 'never') !== 'never'))) return;
    const token = ++this.sizing; const src = this.host.source; const n = src.pages.length; const from = this.page;
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => Math.abs(a - from) - Math.abs(b - from));
    let k = 0;
    for (const i of order) {
      if (this.disposed || token !== this.sizing) return;
      const pg = src.pages[i]; if (pg.width && pg.height) continue;
      await src.size(i).catch(() => undefined);
      if (++k % 16 === 0) this.learned();
    }
    this.learned();
  }
  private itemOfPage(page: number): number { const i = this.items.findIndex((x) => x.kind === 'page' && x.parts.some((q) => q.page === page)); return i < 0 ? 0 : i; }
  /** The item holding the n-th shown piece (1-based). */
  private itemOfDisplay(n: number): number { let r = 0; this.items.forEach((it, i) => { if (it.kind === 'page' && this.starts.at[i] < n) r = i; }); return r; }
  /** Go to the n-th shown piece (the slider's number). */
  goToDisplay(n: number): void { const i = (): number => this.itemOfDisplay(Math.max(1, Math.min(this.starts.total, n))); if (this.strip) this.stripGo(i()); else this.goItem(i); }

  private build(page: number, offset = 0): void {
    clearTimeout(this.landscapeTimer); this.stopGlide(); clearTimeout(this.telling); clearTimeout(this.ahead); this.ahead = 0; clearTimeout(this.midway); this.midway = 0; this.passed = []; this.untold = this.entering = this.later = this.held = false; this.pull = 0; cancelAnimationFrame(this.raf); this.aim = null; this.readSize();
    this.dropSlices(this.el); this.dropCopies(this.el); this.slicePx = 0; this.sliceBlobs.clear();
    this.el.replaceChildren(); this.slots.clear(); this.track = this.rail = null; this.scroller = null; this.list = null; this.blocks = []; this.heights = [];
    this.el.dataset.mode = String(this.mode);
    this.makeItems();
    this.cur = this.itemOfPage(Math.max(0, Math.min(this.total - 1, page)));
    this.offGestures?.();
    if (this.strip) this.buildStrip(offset); else this.buildPaged();
    void this.learnSizes();
  }
  private offGestures: (() => void) | null = null;

  /* ------------------------------------------------------------ one page per screen */
  private buildPaged(): void {
    const track = document.createElement('div'); track.className = 'cm-track';
    const rail = document.createElement('div'); rail.className = 'cm-rail'; track.append(rail);
    this.el.append(track); this.track = track; this.rail = rail;
    this.z = 1; this.forward = true; this.placeSlots(); this.startPosition(true); this.applyZoom(false); this.landscape(true); this.emit();
    this.offGestures = this.pagedGestures();
  }
  /** Where the item `k` lies from the current one, on the screen: +1 the next page's side. */
  private axis(): { x: number; y: number } { return this.mode === 3 ? { x: 0, y: 1 } : { x: this.rtl ? -1 : 1, y: 0 }; }
  private slotFor(i: number): HTMLElement {
    let s = this.slots.get(i); if (s) return s;
    s = document.createElement('div'); s.className = 'cm-slot'; s.dataset.item = String(i);
    const it = this.items[i];
    if (it.kind === 'page') {
      s.dataset.page = String(it.page);
      const piece = this.pieceEl(it);
      s.append(piece);
      this.fitSlot(s, it);
    } else {
      s.classList.add('cm-between'); const inner = this.wordsOf(it); if (inner) s.append(inner);
    }
    this.rail!.append(s); this.slots.set(i, s);
    return s;
  }
  /** One item (one page's piece, or two pages): a box, a part in it for each page's piece with its picture. */
  private pieceEl(it: PageItem, strip = false): HTMLElement {
    const box = document.createElement('div'); box.className = 'cm-piece'; box.dataset.page = String(it.page);
    for (const [i, part] of it.parts.entries()) {
      const el = document.createElement('div'); el.className = 'cm-part'; el.dataset.page = String(part.page); el.dataset.k = String(part.k); el.dataset.i = String(i);
      const img = document.createElement('img'); img.className = 'cm-img'; img.alt = ''; img.decoding = 'async'; img.draggable = false;
      el.append(img); box.append(el);
      this.loadPart(box, el, img, part, strip);
    }
    this.layoutParts(box, it);
    return box;
  }
  /** The picture of a part: its object URL, decoded; its size learned if it was not known; its borders measured. */
  private loadPart(box: HTMLElement, el: HTMLElement, img: HTMLImageElement, part: Part, strip: boolean): void {
    const src = this.host.source; const pg = part.pg;
    // (Laid out before its size was known: laid out again once it is — from its header, or decoded.)
    const hadSize = !!(pg.width && pg.height);
    const arrived = this.waiting(el, pg.index);
    void (async () => {
      const u = await src.url(pg.index);
      if (!hadSize && pg.width && !this.disposed) { this.relayoutPage(pg.index); this.learned(); }
      if (this.disposed || !box.isConnected) return;
      if (!strip) { await this.calm(box); if (this.disposed || !box.isConnected) return; if (await this.shrunk(box, el, part, u)) { arrived(); return; } if (this.disposed || !box.isConnected) return; }
      // (Trimmed, a page is not shown before its borders are known: it would be seen whole and then jump. They are looked for
      // while it is decoded.)
      const looked = this.analyse(pg, img, u), id = this.idOf(pg.index), hidden = !!this.o.crop && !this.borders.has(id) && !this.animated.get(id); if (hidden) img.style.visibility = 'hidden';
      img.src = u;
      // (A picture cut short is shown as far as it goes; only one with nothing to show has failed.)
      await img.decode().catch((why: unknown) => { if (!img.naturalWidth) throw why; });
      if (hidden) await looked;
      if (this.disposed) return; arrived(); if (hidden) img.style.visibility = '';
      const known = !!(pg.width && pg.height);
      const wrong = !!img.naturalWidth && (!known || pg.width !== img.naturalWidth || pg.height !== img.naturalHeight);
      if (wrong) { pg.width = img.naturalWidth; pg.height = img.naturalHeight; }
      box.classList.add('ready');
      if (wrong) { this.relayoutPage(pg.index); this.learned(); }
    })().catch((why: unknown) => { if (!this.disposed && box.isConnected) this.fail(el, pg, why); }).finally(arrived);
  }
  /** A ring in a page's place while its picture is on its way (seen only when that takes a moment), filled by how much has
   *  arrived where the source tells. Returns how to take it away. */
  private waiting(el: HTMLElement, p: number): () => void {
    const ring = document.createElement('div'); ring.className = 'cm-wait'; ring.append(document.createElement('i')); el.append(ring);
    const off = this.host.source.progress?.(p, (part) => { ring.classList.add('cm-part-known'); ring.style.setProperty('--part', String(Math.min(1, Math.max(0, part)))); });
    return () => { off?.(); ring.remove(); };
  }
  /** A page that cannot be shown: said in its place, with a way to ask for it again. */
  private fail(el: HTMLElement, pg: ComicPage, why: unknown): void {
    if (!this.host.failed || el.querySelector('.cm-lost')) return;
    const box = document.createElement('div'); box.className = 'cm-lost'; box.append(this.host.failed(pg.index, () => this.retry(pg.index), why)); el.append(box);
    // (Else the browser's own sign for a broken picture, and its frame, stand behind the words.)
    for (const img of el.querySelectorAll<HTMLElement>('.cm-img')) img.style.visibility = 'hidden';
  }
  /** A page asked for again, wherever it stands. */
  retry(p: number): void {
    this.host.source.retry?.(p); this.sliceBlobs.delete(this.idOf(p));
    if (this.strip) { this.blocks.forEach((b, i) => { const it = this.items[i]; if (it.kind === 'page' && it.page === p) { this.dropSlices(b); b.replaceChildren(); } }); this.syncStrip(); return; }
    for (const [i, s] of this.slots) { const it = this.items[i]; if (it.kind === 'page' && it.parts.some((x) => x.page === p)) { this.dropCopies(s); s.replaceChildren(this.pieceEl(it)); this.fitSlot(s, it); if (i === this.cur) this.applyZoom(false); } }
  }
  /** A page's borders looked for once (when trimmed, or the background follows them), for every piece of it that waits for them. */
  private analyse(pg: ComicPage, img: HTMLImageElement, u: string): Promise<void> {
    const id = pg.id ?? pg.index; if ((!this.o.crop && !this.o.auto) || this.borders.has(id) || this.animated.get(id)) return Promise.resolve();
    const under = this.analysing.get(id); if (under) return under;
    const look = async (): Promise<void> => {
      // (A moving picture is never trimmed; its borders are not looked at either.)
      if (/\.gif$/i.test(pg.name)) { const an = await isAnimatedGif(await pg.blob()); this.animated.set(id, an); if (an) return; }
      const x = await small(() => pictureAt(u), 0, () => this.away(pg)); if (x) { if (!this.disposed) this.bordered(pg, x.tiny); x.tiny.close(); return; }
      if (!Number.isFinite(this.away(pg))) return; await img.decode(); if (!this.disposed) this.bordered(pg, img);
    };
    const p = look().catch(() => undefined).finally(() => this.analysing.delete(id)); this.analysing.set(id, p); return p;
  }
  /** How many items off a page is that is still to be shown (no number: nowhere any more). Found by the page itself: its number is
   *  another as soon as pages are put before it, while the elements keep the old one until the turn under way has ended. */
  private away(pg: ComicPage): number {
    if (this.disposed) return NaN; let near = Infinity;
    for (const [i, s] of this.strip ? this.blocks.entries() : this.slots) { const it = this.items[i]; if (it?.kind === 'page' && it.parts.some((x) => x.pg === pg) && s.querySelector('.cm-part')) near = Math.min(near, Math.abs(i - this.cur)); }
    return near;
  }
  /** A page's borders found on its picture, or on a small copy of it: kept for the page, and it is laid out by them. */
  private bordered(pg: ComicPage, pic: HTMLImageElement | ImageBitmap): void {
    const b = pic instanceof HTMLImageElement ? measure(pic, pic.naturalWidth, pic.naturalHeight) : measure(pic, pic.width, pic.height); if (!b) return;
    this.borders.set(pg.id ?? pg.index, b);
    if (pg.index === this.page) this.host.onBackground?.(b.edge);
    if (this.o.crop) this.relayoutPage(pg.index, false);
  }
  /** Until the pages stand still, for a page that is not the one turned to (a finger may hold them long: not without end). */
  private async calm(box: HTMLElement): Promise<void> {
    for (let i = 0; i < 12 && !this.disposed && (this.glide || this.held) && box.isConnected && !box.closest('.cm-current'); i++) await new Promise((r) => { setTimeout(r, 50); });
  }
  /** How large a part's picture is drawn, for one of its own pixels (in the screen's). */
  private scaleOf(it: PageItem, i: number, z = 1): number {
    const b = this.baseSize(it), n = this.itemNat(it), beside = i ? n.h / (this.partSize(it.parts[i], true).h || 1) : 1; return Math.max(b.w / (n.w || 1), b.h / (n.h || 1)) * beside * z * Math.min(3, window.devicePixelRatio || 1);
  }
  private itemOf(box: HTMLElement): PageItem | undefined { const it = this.items[Number(box.closest<HTMLElement>('[data-item]')?.dataset.item)]; return it?.kind === 'page' ? it : undefined; }
  /** The picture of a page much larger than it is shown: a copy at the size shown on a canvas, made ahead off this thread, ready to be
   *  moved as it is. The page itself is had when it is zoomed in (`sharpen`). False: shown as it is. */
  private async shrunk(box: HTMLElement, el: HTMLElement, part: Part, u: string): Promise<boolean> {
    const pg = part.pg, it = this.itemOf(box), s = it ? this.scaleOf(it, Number(el.dataset.i)) : 1; if (!pg.width || !pg.height || s * SPARE > 1 || Math.max(pg.width, pg.height) * s > 4096) return false;
    const x = await small(() => pictureAt(u), s, () => (this.disposed || !box.isConnected ? NaN : Math.abs(Number(box.closest<HTMLElement>('[data-item]')?.dataset.item) - this.cur)));
    if (!x?.fit) return false; if (this.disposed || !box.isConnected) { x.fit.close(); x.tiny.close(); return true; }
    await this.calm(box); if (this.disposed || !box.isConnected) { x.fit.close(); x.tiny.close(); return true; }
    const c = document.createElement('canvas'), g = c.getContext('bitmaprenderer'); if (!g) { x.fit.close(); x.tiny.close(); return false; }
    c.className = 'cm-img cm-fit'; c.width = x.fit.width; c.height = x.fit.height; c.dataset.s = String(s); g.transferFromImageBitmap(x.fit); el.querySelector('.cm-img')!.before(c);
    const wrong = pg.width !== x.w || pg.height !== x.h; if (wrong) { pg.width = x.w; pg.height = x.h; }
    if ((this.o.crop || this.o.auto) && !this.borders.has(this.idOf(pg.index))) this.bordered(pg, x.tiny); x.tiny.close();
    box.classList.add('ready'); this.applyPart(el, this.itemOf(box)?.parts[Number(el.dataset.i)] ?? part);
    if (wrong) { this.relayoutPage(pg.index); this.learned(); }
    // (Zoomed in before its copy came: the page itself is wanted already.)
    if (this.z > 1.01 && this.slots.get(this.cur)?.contains(box)) this.crisp(0);
    return true;
  }
  /** Zoomed in past what its copy holds: the page's own picture over it; back at its size, the copy again. */
  private sharpen(s: HTMLElement | undefined, z: number): void {
    const box = s?.querySelector<HTMLElement>('.cm-piece'), it = box ? this.itemOf(box) : undefined; if (!box || !it) return;
    for (const c of box.querySelectorAll<HTMLCanvasElement>('canvas.cm-fit')) {
      const el = c.closest<HTMLElement>('.cm-part')!, img = el.querySelector<HTMLImageElement>('img.cm-img')!, i = Number(el.dataset.i), pg = it.parts[i]?.pg; if (!pg) continue;
      if (this.scaleOf(it, i, z) <= Number(c.dataset.s) * SPARE) { if (img.hasAttribute('src')) img.removeAttribute('src'); delete img.dataset.on; continue; }
      if (img.dataset.on) continue; img.dataset.on = '1'; img.style.visibility = 'hidden';
      void this.host.source.url(pg.index).then(async (u) => { if (!img.dataset.on || !img.isConnected) return; img.src = u; await img.decode().catch(() => undefined); img.style.visibility = ''; }).catch(() => { delete img.dataset.on; });
    }
  }
  /** The pieces of a page again (its size or its borders became known): true when they differ from what was drawn. */
  private reprepare(p: number): boolean {
    let changed = false;
    for (const it of this.items) {
      if (it.kind !== 'page') continue;
      const paired = it.parts.length > 1 || this.builtPairing;
      it.parts = it.parts.map((part) => {
        if (part.pg.index !== p) return part;
        const next = this.partsOf(p, paired)[part.k] ?? part;
        if (JSON.stringify(next.piece) !== JSON.stringify(part.piece)) changed = true;
        return next;
      });
    }
    return changed;
  }
  /** The parts of an item side by side (two pages): each part's place in the box, the first read on the right in a book read
   *  right to left. The second page is drawn as tall as the first. */
  private layoutParts(box: HTMLElement, it: PageItem): void {
    const els = [...box.querySelectorAll<HTMLElement>(':scope > .cm-part')];
    const sizes = it.parts.map((part) => this.partSize(part, it.parts.length > 1));
    const wTot = sizes.length === 2 ? sizes[0].w + sizes[1].w * (sizes[0].h / (sizes[1].h || 1)) : 1;
    const f0 = sizes.length === 2 ? sizes[0].w / (wTot || 1) : 1;
    const spans = sizes.length === 2 ? [[0, f0], [f0, 1]] : [[0, 1]];
    it.parts.forEach((part, i) => {
      const el = els[i]; if (!el) return;
      // (Right to left: the first page at the right.)
      const [a, b] = sizes.length === 2 && this.rtl ? [1 - spans[i][1], 1 - spans[i][0]] : spans[i];
      el.style.left = `${a * 100}%`; el.style.width = `${(b - a) * 100}%`; el.style.top = '0'; el.style.height = '100%';
      this.applyPart(el, part);
    });
  }
  /** A part's picture inside it: cut to its crop rectangle, turned when it is. */
  private applyPart(el: HTMLElement, part: Part): void {
    const imgs = [...el.querySelectorAll<HTMLElement>('.cm-img')]; const [cx, cy, cw, ch] = part.piece.crop; const rot = part.piece.rotate;
    let wrap = el.querySelector<HTMLElement>(':scope > .cm-rot');
    if (rot) {
      if (!wrap) { wrap = document.createElement('div'); wrap.className = 'cm-rot'; el.append(wrap); }
      for (const x of imgs) if (x.parentElement !== wrap) wrap.append(x);
      // (A quarter turn: the picture's box is the part's turned — its width the part's height — about the middle.)
      wrap.style.width = rot % 2 ? '100cqh' : '100%'; wrap.style.height = rot % 2 ? '100cqw' : '100%';
      wrap.style.transform = `translate(-50%, -50%) rotate(${rot * 90}deg)`;
    } else if (wrap) { el.append(...imgs); wrap.remove(); }
    el.classList.toggle('cm-rotated', !!rot);
    for (const { style } of imgs) { style.width = `${100 / cw}%`; style.height = `${100 / ch}%`; style.left = `${(-cx * 100) / cw}%`; style.top = `${(-cy * 100) / ch}%`; }
  }
  private partSize(part: Part, pair = false): { w: number; h: number } {
    const pg = part.pg, W = this.W, H = this.H;
    // (Not known, or never to be: beside another page it takes the shape the pages have, alone the screen's.)
    if (pair && !(pg.width && pg.height)) return { w: 1000, h: 1000 * this.estimate() };
    const sz = pieceSize(part.piece, { w: pg.width || W, h: pg.height || H });
    return { w: sz.w || W, h: sz.h || H };
  }
  /** An item's own size in pixels: one piece's, or two side by side at the first's height. */
  private itemNat(it: PageItem): { w: number; h: number } {
    const a = this.partSize(it.parts[0], it.parts.length > 1); if (it.parts.length < 2) return a;
    const b = this.partSize(it.parts[1], true); return { w: a.w + b.w * (a.h / (b.h || 1)), h: a.h };
  }
  /** A page laid out by what is known of it now (its size, its borders); `always`: also when its pieces stay the same. */
  private relayoutPage(p: number, always = true): void {
    const changed = this.reprepare(p); if (!changed && !always) return;
    if (this.strip) {
      this.measureStrip();
      for (const b of this.blocks) { const it = this.items[Number(b.dataset.item)]; if (it?.kind === 'page' && it.parts.some((x) => x.page === p) && b.firstElementChild && this.sliced(p) !== !!b.querySelector('.cm-sliced')) { this.dropSlices(b); b.replaceChildren(); } }
      if (changed) for (const b of this.blocks) { const it = this.items[Number(b.dataset.item)], box = b.querySelector<HTMLElement>('.cm-piece:not(.cm-sliced)'); if (box && it?.kind === 'page' && it.parts.some((x) => x.page === p)) this.layoutParts(box, it); }
      this.syncStrip(); return;
    }
    for (const [i, s] of this.slots) { const it = this.items[i]; if (it?.kind === 'page' && it.parts.some((x) => x.pg.index === p)) { const at = this.spot(); this.fitSlot(s, it); if (i === this.cur) this.putBack(at); this.sharpen(s, i === this.cur ? this.z : 1); } }
  }
  /** Where the current page is seen now: its zoom, when it was zoomed by hand, and for each way that it goes past the screen where it
   *  is to lie once it is `now` px long on a screen of `room`: at the edge it was at, else with the same spot in the middle. */
  private spot(): { z: number; wide: boolean; x: (now: number, room: number) => number | null; y: (now: number, room: number) => number | null } {
    const lies = (at: number, size: number, had: number) => (now: number, room: number): number | null => (size <= had + 1 ? null : at > -1 ? 0 : at < had - size + 1 ? room - now : had / 2 - ((had / 2 - at) / size) * now);
    return { z: this.byHand ? this.z : 1, wide: !this.byHand && this.z > 1.01, x: lies(this.x, this.bw * this.z, this.W), y: lies(this.y, this.bh * this.z, this.H) };
  }
  /** The current page laid out anew (its size, its borders or the screen's size became another): seen where it was. */
  private putBack(at: ReturnType<ComicViewer['spot']>): void {
    this.startPosition(this.forward); const wide = at.wide ? this.wideZoom() : 0; if (at.z > 1.01) { this.z = at.z; this.byHand = true; } else if (wide) this.z = wide;
    const w = this.bw * this.z, h = this.bh * this.z; this.x = at.x(w, this.W) ?? (this.byHand ? (this.W - w) / 2 : this.x); this.y = at.y(h, this.H) ?? (this.byHand ? (this.H - h) / 2 : this.y);
    this.clamp(); this.applyZoom(false); this.landscape(this.forward);
  }
  /** The item's base size and the picture's place in it, as the scale type has it. */
  private baseSize(it: PageItem): { w: number; h: number } {
    const { W, H } = this;
    const { w, h } = this.itemNat(it);
    const dpr = window.devicePixelRatio || 1;
    switch (this.o.scale) {
      case 'stretch': return { w: W, h: H };
      case 'width': return { w: W, h: (W / w) * h };
      case 'height': return { w: (H / h) * w, h: H };
      case 'original': return { w: w / dpr, h: h / dpr };
      case 'smart': {
        // (A page much taller or wider than the screen fits its shorter side — a strip is read across its width,
        // a spread across its height —; anything else fits the screen.)
        const ar = (w / h) / (W / H);
        const s = ar > 1.5 || ar < 1 / 1.5 ? Math.max(W / w, H / h) : Math.min(W / w, H / h);
        return { w: w * s, h: h * s };
      }
      default: { const s = Math.min(W / w, H / h); return { w: w * s, h: h * s }; }
    }
  }
  private fitSlot(s: HTMLElement, it: PageItem): void {
    const box = s.querySelector<HTMLElement>('.cm-piece'); if (!box) return;
    const { w, h } = this.baseSize(it), { H } = this;
    box.style.width = `${w}px`; box.style.height = `${h}px`;
    // (Not the current one: centred, or at the edge it would start from.)
    // (A page behind the current one waits at the edge it is entered from when turning back.)
    const on = Number(s.dataset.item) >= this.cur;
    const sx = this.startX(w, on), sy = h > H ? (on || this.mode !== 3 ? 0 : H - h) : (H - h) / 2;
    box.style.transition = 'none'; box.style.transformOrigin = '0 0';
    box.style.transform = `translate(${sx}px, ${sy}px)`;
    this.layoutParts(box, it);
  }
  private startX(dw: number, forward: boolean): number {
    const { W } = this; if (dw <= W) return (W - dw) / 2;
    const zs = this.o.zoomStart;
    const side = zs === 'auto' ? (this.mode === 3 ? 'center' : this.rtl ? 'right' : 'left') : zs;
    const start = side === 'left' ? 0 : side === 'right' ? W - dw : (W - dw) / 2;
    // (Turning back, a page starts at the edge reading leaves it from.)
    if (!forward && side !== 'center') return side === 'left' ? W - dw : 0;
    return start;
  }
  /** The pages near the current one, each at its place round it, the rail back where it is not moved; the rest let go. */
  private placeSlots(): void {
    if (!this.rail) return;
    // (The one shown first, then the one after it: their pictures are made ready in this order.)
    const keep = new Set<number>();
    for (let d = 0; d <= NEAR; d++) for (const i of [this.cur + d, this.cur - d]) if (i >= 0 && i < this.items.length) keep.add(i);
    for (const [i, s] of this.slots) if (!keep.has(i)) { this.takeOut(s); this.slots.delete(i); }
    this.base = this.cur; this.pull = 0; this.rail.style.transform = this.railAt(0);
    for (const i of keep) this.setSlot(i);
    this.mark(); this.near();
  }
  /** A page's slot taken out, its pictures' memory given back with it. */
  private takeOut(s: HTMLElement): void { s.remove(); this.dropCopies(s); }
  private dropCopies(el: HTMLElement): void { el.querySelectorAll<HTMLCanvasElement>('canvas.cm-fit').forEach(letGo); }
  /** Pages leafed past are let go though none has come to rest. */
  private shed(): void { let n = 0; for (const [i, s] of this.slots) if (Math.abs(i - this.cur) > NEAR + 1) { this.takeOut(s); this.slots.delete(i); n++; } if (n) this.near(); }
  /** The source told which pages have a slot now (it gives pictures for those alone). */
  private near(): void {
    const pages = [...this.slots.keys()].map((i) => this.items[i]).filter((x): x is PageItem => x?.kind === 'page').flatMap((x) => x.parts.map((q) => q.pg.index));
    this.host.source.keepNear(pages.length ? pages : [this.page], 0);
  }
  private setSlot(i: number): void {
    const s = this.slotFor(i), at = String(i - this.base), a = this.axis(); if (s.dataset.at === at) return; s.dataset.at = at;
    s.style.transform = `translate(${(i - this.base) * a.x * 100}%, ${(i - this.base) * a.y * 100}%)`;
  }
  /** Which page is the current one. (Those beside the screen, decoded ahead, are not shown: kept out of what assistive technology reads.) */
  private mark(): void { for (const [i, s] of this.slots) { s.classList.toggle('cm-current', i === this.cur); s.setAttribute('aria-hidden', String(i !== this.cur)); } }
  private readSize(): void { this.W = this.el.clientWidth || 1; this.H = this.el.clientHeight || 1; }

  /* ---- the rail */
  /** The way the pages lie on the screen (+1: the next to the right, or below), and how long a page is along it. */
  private get sign(): number { const a = this.axis(); return a.x || a.y; }
  private get span1(): number { return this.mode === 3 ? this.H : this.W; }
  /** The rail with the current item `d` px off its place. */
  private railAt(d: number): string {
    const p = (this.base - this.cur) * this.sign * 100; if (!p && !d) return 'none';
    const at = `calc(${p}% + ${Math.round(d * 100) / 100}px)`; return this.mode === 3 ? `translate3d(0, ${at}, 0)` : `translate3d(${at}, 0, 0)`;
  }
  /** Everything stands: no finger on the pages, no slide under way, the host told of every turn. */
  get idle(): boolean { return !this.glide && !this.held && !this.untold; }
  /** How far the current item is off its place at this moment (worked out: nothing is read from the page). */
  private off(): number {
    const g = this.glide; if (!g) return this.pull; const t0 = typeof g.a.startTime === 'number' ? g.a.startTime : g.t0;
    const t = Math.min(1, Math.max(0, (performance.now() - t0) / g.ms)); return g.from * (1 - t) ** 3;
  }
  private stopGlide(): void { const g = this.glide; if (!g) return; this.glide = null; clearTimeout(g.timer); g.a.onfinish = null; g.a.cancel(); }
  private setPull(d: number): void {
    this.pull = d; if (this.rail) this.rail.style.transform = this.railAt(d);
  }
  /** On to the current item's place from `d` px off it, at `speed` px a ms (0: a tap's slide): handed to the compositor whole. */
  private settle(d: number, speed = 0): void {
    const rail = this.rail; if (!rail) return; this.stopGlide(); this.held = false; d = Math.max(-NEAR, Math.min(NEAR, d / this.span1)) * this.span1; this.setPull(0);
    if (Math.abs(d) < 0.5 || typeof rail.animate !== 'function') { this.soonRest(); return; }
    const ms = speed ? Math.min(TURN_MOST, Math.max(TURN_LEAST, (3 * Math.abs(d)) / Math.abs(speed))) : (TURN_MS / 2) * (1 + Math.min(1, Math.abs(d) / this.span1));
    const a = rail.animate([{ transform: this.railAt(d) }, { transform: this.railAt(0) }], { duration: ms, easing: EASE });
    // (A page out of sight is told of no animation's end: the timer.)
    const g = { a, from: d, ms, t0: performance.now(), timer: window.setTimeout(() => this.rest(), ms + 300) }; this.glide = g; a.onfinish = () => { if (this.glide === g) this.rest(); };
  }
  /** A turn without a slide: the rest is done once the page is on the screen. */
  private soonRest(): void {
    clearTimeout(this.telling); let done = false; const go = (): void => { if (done || this.disposed) return; done = true; if (!this.glide && !this.held) this.rest(); };
    requestAnimationFrame(() => { this.telling = window.setTimeout(go, 0); }); this.telling = window.setTimeout(go, 80);
  }
  /** The pages stand: what a turn needs done is done now, one part after another. */
  private rest(): void {
    if (this.disposed || !this.rail) return; this.stopGlide(); clearTimeout(this.ahead); this.ahead = 0;
    this.placeSlots(); this.refit(); if (this.entering) { this.entering = false; this.landscape(this.forward); }
    clearTimeout(this.telling); this.telling = window.setTimeout(() => { if (!this.glide && !this.held) this.flush(); }, 0);
  }
  /** What the host was not told of yet, told now (it is being left, or something is asked of the place read). */
  flush(): void {
    if (this.disposed || this.strip) return; if (this.untold) this.emit();
    if (this.later && this.idle) this.refresh();
  }
  /** The slide ended at once, everything told. */
  private still(): void { if (this.strip || !this.rail || (this.idle && !this.later)) return; this.stopGlide(); this.held = false; this.pull = 0; this.placeSlots(); this.refit(); this.flush(); }
  /** The current piece's zoom as it starts: scale 1, at the start edge. */
  private startPosition(forward: boolean): void {
    const it = this.items[this.cur]; if (it?.kind !== 'page') { this.bw = this.bh = 0; return; }
    const b = this.baseSize(it); this.bw = b.w; this.bh = b.h; this.z = 1;
    this.byHand = false; const { H } = this;
    this.x = this.startX(b.w, forward); this.y = b.h > H ? (forward || this.mode !== 3 ? 0 : H - b.h) : (H - b.h) / 2;
  }
  private curBox(): HTMLElement | null { return this.slots.get(this.cur)?.querySelector<HTMLElement>('.cm-piece') ?? null; }
  private clamp(): void {
    const { W, H } = this, dw = this.bw * this.z, dh = this.bh * this.z;
    this.x = dw <= W ? (W - dw) / 2 : Math.min(0, Math.max(W - dw, this.x));
    this.y = dh <= H ? (H - dh) / 2 : Math.min(0, Math.max(H - dh, this.y));
  }
  private applyZoom(animate: boolean, ms = this.o.zoomMs ?? ZOOM_MS): void {
    const box = this.curBox(); if (!box) return;
    box.style.transition = animate && ms ? `transform ${ms}ms cubic-bezier(.45,0,.55,1)` : 'none';
    box.style.transformOrigin = '0 0';
    box.style.transform = `translate(${this.x}px, ${this.y}px) scale(${this.z})`;
    this.el.classList.toggle('cm-zoomed', this.z > 1.01);
  }
  /** Zoomed in by the reader himself (not a wide page grown to the screen's height by itself). */
  private byHand = false; private sharpTimer = 0;
  private zoomTo(z: number, cx: number, cy: number, animate: boolean, max = PAGED_MAX): void {
    const r = this.el.getBoundingClientRect(); const px = cx - r.left, py = cy - r.top;
    z = Math.min(max, Math.max(1, z));
    this.x = px - ((px - this.x) * z) / this.z; this.y = py - ((py - this.y) * z) / this.z; this.z = z;
    this.byHand = z > 1.01; this.clamp(); this.applyZoom(animate);
    this.crisp(120);
  }
  private crisp(ms: number): void { clearTimeout(this.sharpTimer); this.sharpTimer = window.setTimeout(() => this.sharpen(this.slots.get(this.cur), this.z), ms); }
  /** Zoomed in, by a step of the zoom (buttons, keys): about the screen's middle. */
  zoomBy(d: number): void {
    const r = this.el.getBoundingClientRect();
    if (this.strip) { this.setStripZoom(this.stripZ + d, r.left + r.width / 2, r.top + r.height / 2); return; }
    this.zoomTo(this.z + d, r.left + r.width / 2, r.top + r.height / 2, true, PAGED_MAX);
  }
  /** Whether the current page can move further `dir` (+1 toward the next page's side) along the reading axis. */
  private canPan(dir: 1 | -1): boolean {
    const { W, H } = this, dw = this.bw * this.z, dh = this.bh * this.z;
    if (this.mode === 3) return dir > 0 ? this.y > H - dh + 1 : this.y < -1;
    // (Onward is to the right in a left-to-right book: the page moves left — its right part comes in.)
    const toRight = (dir > 0) !== this.rtl;
    return toRight ? this.x > W - dw + 1 : this.x < -1;
  }
  private pan(dir: 1 | -1): void {
    const { W, H } = this;
    if (this.mode === 3) this.y -= dir * H;
    else { const toRight = (dir > 0) !== this.rtl; this.x += toRight ? -W : W; }
    this.clamp(); this.applyZoom(true, 250);
  }
  /** Whether the current page shows more than the screen (zoomed in, or fitted larger than it). */
  private larger(): boolean { return this.bw * this.z > this.W + 1 || this.bh * this.z > this.H + 1; }
  /** A step through the book as a tap, key or button asks it: zoomed in, the page moved first (navigate by pan). */
  step(dir: 1 | -1, o: { pan?: boolean } = {}): void {
    if (this.strip) { this.stripStep(dir); return; }
    if ((o.pan ?? true) && this.o.navPan && this.larger() && this.canPan(dir)) { this.pan(dir); return; }
    if (!this.items[this.cur + dir] && this.later) this.still();
    if (!this.items[this.cur + dir]) { this.edge(dir); return; }
    this.turn(dir, this.o.transitions && !this.atOnce);
  }
  /** On down (or back up) the book: a page taller than the screen first moves by most of a screen, then the page is turned —
   *  back to the foot of the one before. (The wheel, ↓ ↑, Space, the volume keys.) */
  scroll(dir: 1 | -1): void {
    if (!this.strip && this.items[this.cur]?.kind === 'page' && this.down(dir * this.H * 0.85, true)) return;
    const was = this.cur; this.step(dir);
    if (dir < 0 && this.cur !== was && !this.strip) this.foot();
  }
  /** The page moved up or down by `by` where there is more of it that way (false: there is not). */
  private down(by: number, animate: boolean): boolean {
    const y = this.y; this.y -= by; this.clamp(); if (Math.abs(this.y - y) < 1) { this.y = y; return false; }
    this.applyZoom(animate, 250); return true;
  }
  private foot(): void { const { H } = this; if (this.bh > H + 1) { this.y = H - this.bh; this.applyZoom(false); } }
  /** Go to a page (0-based). */
  goTo(page: number, offset = 0): void {
    if (this.strip) { this.stripToPage(page, offset); return; }
    this.goItem(page);
  }
  /** The strip moved on by itself, by so many CSS px (parts of one are kept). False: it is at its end. */
  creep(dy: number): boolean {
    const sc = this.scroller; if (!sc) return false; this.crept += dy; const by = Math.trunc(this.crept); if (!by) return true; this.crept -= by;
    if (sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 1) return false; this.aim = null; this.stand(sc.scrollTop + by); return true;
  }
  private crept = 0;
  goFirst(): void { if (this.strip) this.stripGo(0); else this.goItem(() => 0); }
  goLast(): void { if (this.strip) this.stripGo(this.items.length); else this.goItem(() => this.items.length - 1); }
  /** The last page, its end at the foot of the screen: where one comes in from the volume after. */
  goEnd(): void {
    if (!this.strip || !this.scroller) { this.goItem(() => this.itemOfLast()); return; }
    const { top, h } = this.span(this.total - 1); this.aim = null; this.stand(Math.max(0, top + h - this.scroller.clientHeight)); this.syncStrip();
  }
  private itemOfLast(): number { let r = 0; this.items.forEach((it, i) => { if (it.kind === 'page') r = i; }); return r; }
  /** To a page (or an item) at once, wherever it lies: everything done and told before it returns. */
  private goItem(to: number | (() => number)): void {
    this.still(); const i = Math.max(0, Math.min(this.items.length - 1, typeof to === 'number' ? this.itemOfPage(to) : to())); if (i === this.cur) return;
    this.forward = i > this.cur; this.cur = i; this.placeSlots(); this.startPosition(this.forward); this.applyZoom(false); this.refit(); this.landscape(this.forward); this.emit();
  }
  /** One item on (or back) from the one aimed at, whether the pages stand, slide or are held by a finger; the page left keeps its zoom
   *  until it is out of sight. The slide begins before anything else is done; the host is told when it has ended (`rest`). */
  private turn(dir: 1 | -1, slide: boolean, speed = 0): void {
    const i = this.cur + dir, d = this.off() + dir * this.sign * this.span1; if (!this.items[i]) return;
    if (this.untold) this.passed.push(this.items[this.cur]); this.untold = this.entering = true; this.forward = dir > 0; this.cur = i; clearTimeout(this.landscapeTimer); clearTimeout(this.telling);
    this.settle(slide ? d : 0, speed);
    // (Someone who leafs on without letting a page come to rest: what lies ahead is asked for all the same, every now and then.
    // The slide is the compositor's by then: it does not wait for that.)
    if (this.passed.length && !this.midway) { const go = (): void => { if (this.held) { this.midway = window.setTimeout(go, 60); return; } this.midway = 0; if (!this.disposed && this.rail && this.untold) { this.emit(); this.shed(); } }; this.midway = window.setTimeout(go, MIDWAY_MS); }
    // (Pages turned faster than they come to rest: the one aimed at now, the one after it a moment later.)
    if (!this.slots.has(i)) { this.setSlot(i); this.near(); }
    if (this.items[i + dir] && !this.slots.has(i + dir) && !this.ahead) this.ahead = window.setTimeout(() => { this.ahead = 0; const n = this.cur + dir; if (!this.disposed && this.rail && this.items[n] && !this.slots.has(n)) { this.setSlot(n); this.near(); } }, 50);
    this.mark(); this.startPosition(this.forward); this.applyZoom(false);
  }
  /** Past the first or the last item: the host's (told first of the turns that led there). */
  private edge(dir: 1 | -1): void { this.flush(); this.host.onEdge?.(dir); }
  /** A turn made up for (a tap that a second touch has overtaken): without its slide. */
  private atOnce = false;
  /** The pages beside the current one at the size and edge they will be entered at. */
  private refit(): void { for (const [i, s] of this.slots) { const it = this.items[i]; if (i !== this.cur && it?.kind === 'page') { this.fitSlot(s, it); this.sharpen(s, 1); } } }
  /** The zoom at which the current page, a wide one shown whole, fills the height; 0 when it is none, or this is not wanted. */
  private wideZoom(): number {
    const it = this.items[this.cur]; if (!this.o.landscapeZoom || it?.kind !== 'page' || it.parts.length > 1 || this.o.scale !== 'fit') return 0;
    const sz = this.itemNat(it); return sz.w > sz.h && this.bh < this.H - 1 ? this.H / this.bh : 0;
  }
  /** Landscape zoom: a wide page shown whole eases in to fill the height, from the start edge. */
  private landscape(forward: boolean): void {
    clearTimeout(this.landscapeTimer);
    if (this.z !== 1 || !this.wideZoom()) return;
    const cur = this.cur;
    this.landscapeTimer = window.setTimeout(() => {
      if (this.disposed || this.cur !== cur || this.z !== 1) return;
      const { W } = this, z = this.wideZoom(); if (!z) return; const dw = this.bw * z;
      const zs = this.o.zoomStart; const side = zs === 'auto' ? (this.rtl ? 'right' : 'left') : zs;
      this.z = z; this.y = 0;
      this.x = side === 'center' ? (W - dw) / 2 : (side === 'left') === forward ? 0 : W - dw;
      this.clamp(); this.applyZoom(true); this.sharpen(this.slots.get(cur), z);
    }, 500);
  }

  private pagedGestures(): () => void {
    const el = this.el; const pts = new Map<number, { x: number; y: number }>(); let rect = { left: 0, top: 0, width: 1, height: 1 };
    let start = { x: 0, y: 0, at: 0 }; let moved = false; let pinch: { d: number; z: number } | null = null;
    let drag = 0; let dragging = false; let way: { t: number; at: number }[] = []; let pressed = false; let upAt = -1e4; const press = this.patience(), wait = this.patience();
    const dist = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    const mid = () => { const [a, b] = [...pts.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
    const along = (e: { clientX: number; clientY: number }) => (this.mode === 3 ? e.clientY : e.clientX);
    /** (One write a frame: the browser gives one move for each frame, the ones between are only for the speed. Nothing that way: the
     *  page gives a little, no more.) */
    const setDrag = (d: number) => { drag = d; this.held = true; this.setPull(this.items[this.cur + (d * this.sign < 0 ? 1 : -1)] ? d : d * 0.3); };
    const back = () => { dragging = false; grab = 0; if (this.held) this.settle(this.pull); };
    /** How fast the finger went at the end (px a ms), over the last tenth of a second; none when it had come to a stop. (Always between
     *  two places at least: a phone short of time tells of a whole swipe in one move, longer than that after the touch.) */
    const speed = (t: number): number => {
      const last = way[way.length - 1]; if (!last || t - last.t > 60) return 0; const near = way.findIndex((x) => last.t - x.t <= 100), first = way[Math.max(0, Math.min(near, way.length - 2))]; return last.t - first.t < 1 ? 0 : (last.at - first.at) / (last.t - first.t);
    };
    /** How far the current page was from its place when it was touched: a page touched while it still slides is taken from where it is. */
    let grab = 0;
    /** What was taken off the finger's way when its swipe began: counted again when it is asked whether it was a flick. */
    let slop = 0;
    /** After a pinch the finger that stays moves the page it zoomed, and turns none until it is lifted. */
    let held = false; let at = { x: 0, y: 0 };
    /** A tap where a second one would zoom: done once it is sure none comes. */
    let tapped: { x: number; y: number; t: number } | null = null; let second = false;
    const tapNow = () => { wait.off(); const f = tapped; tapped = null; second = false; if (f) this.tap(f.x, f.y, rect); };
    const overtaken = () => { this.atOnce = true; tapNow(); this.atOnce = false; };
    /** The touch under way, what it was put on, and whether something there scrolls by itself (a card between chapters with more on it
     *  than fits): then the finger is the browser's to take. */
    let touch: { id: number; on: HTMLElement; scrolls: boolean } | null = null;
    /** A finger whose pointer the browser has taken away while its touch goes on: it is heard through the touch from there. */
    let astray: number | null = null;
    let button = false; const hold = (e: Finger) => { try { el.setPointerCapture(e.pointerId); } catch { /* gone */ } };
    const down = (e: PointerEvent) => {
      this.ptr = e.pointerType; const on = (e.target as HTMLElement).closest('button, a, input');
      if (e.pointerType === 'mouse' && (e.button !== 0 || on)) return;
      if (astray !== null) lose();
      // (On a button of a card between chapters, or of a lost page: a tap is the button's own, a swipe turns as anywhere else.)
      if (!on) hold(e); if (!pts.size) button = !!on;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 1) {
        const now = e.timeStamp || performance.now();
        if (tapped) {
          // (A second touch at the same spot in time: it decides. A touch elsewhere: the tap before it was one on its own, and is done first.)
          if (now - tapped.t < DOUBLE_TAP_MS && Math.hypot(e.clientX - tapped.x, e.clientY - tapped.y) < 40) { second = true; wait.off(); } else overtaken();
        }
        moved = false; dragging = false; held = false; drag = 0; grab = 0; slop = 0; start = { x: e.clientX, y: e.clientY, at: now }; way = [{ t: now, at: along(e) }];
        if (this.glide) { const d = this.off(); if (Math.abs(d) > this.span1 * 0.02) { this.stopGlide(); this.held = true; this.setPull(d); grab = drag = d; } }
        rect = el.getBoundingClientRect(); pressed = false; press.off();
        // (A touch right after another is quick tapping, no long press.)
        if (now - upAt > DOUBLE_TAP_MS && !button) press.on(550, () => { if (moved || pts.size !== 1) return; pressed = true; this.press(start.x, start.y); }, true);
      }
      if (pts.size === 2) { pinch = { d: dist() || 1, z: this.z }; at = mid(); held = true; moved = true; press.off(); if (second) overtaken(); back(); }
    };
    const move = (e: Finger) => {
      const p = pts.get(e.pointerId); if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
      if (pts.size >= 2 && pinch) { const m = mid(); this.x += m.x - at.x; this.y += m.y - at.y; at = m; this.zoomTo(pinch.z * (dist() / pinch.d), m.x, m.y, false); return; }
      if (!moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) > SLOP) {
        moved = true; press.off(); if (button) hold(e);
        // (A tap and at once a swipe: the tap is done, and the swipe goes on from it.)
        if (tapped) overtaken();
      }
      for (const x of e.getCoalescedEvents?.() ?? []) way.push({ t: x.timeStamp, at: along(x) }); if (way[way.length - 1].t < e.timeStamp) way.push({ t: e.timeStamp, at: along(e) }); if (way.length > 60) way.splice(0, 30);
      if (!moved) return;
      if (held) { if (this.larger()) { this.x += dx; this.y += dy; this.clamp(); this.applyZoom(false); } return; }
      const side = this.mode !== 3;
      if (dragging) { setDrag(drag + (side ? dx : dy)); return; }
      // (Zoomed in, or a page larger than the screen: the finger moves the page; past its edge along the reading
      // axis, the pages themselves — and they turn.)
      if (!grab && this.larger() && this.items[this.cur]?.kind === 'page') {
        const bx = this.x, by = this.y; this.x += dx; this.y += dy; this.clamp(); this.applyZoom(false);
        const left = side ? dx - (this.x - bx) : dy - (this.y - by);
        if (Math.abs(left) > 2 && Math.abs(side ? dx : dy) > Math.abs(side ? dy : dx)) { dragging = true; this.stopGlide(); setDrag(left); }
        return;
      }
      const main = along(e) - along({ clientX: start.x, clientY: start.y }), cross = side ? e.clientY - start.y : e.clientX - start.x;
      // (The page starts to move where the finger is seen to swipe, and not with a jump of that much.)
      if (Math.abs(main) >= Math.abs(cross)) { dragging = true; this.stopGlide(); slop = grab ? 0 : Math.min(SLOP, Math.abs(main)); setDrag(grab + main - Math.sign(main) * slop); }
    };
    const up = (e: Finger) => {
      const p = pts.get(e.pointerId); if (!p) return; const cut = e.type !== 'pointerup';
      // (Taken away, but by whom? The system ends the touch with it, in the same breath. The browser, for a scroll of its own, does not: the
      // finger is still there, and the swipe goes on with the touch. No tap comes of it any more.)
      if (cut && astray === null && touch && !touch.scrolls && pts.size === 1 && !held) { press.off(); if (!moved) pressed = true; astray = e.pointerId; return; }
      astray = null;
      if (!cut && pts.size === 1 && lifted(p, start, e)) move(e);
      pts.delete(e.pointerId); if (pts.size < 2) pinch = null;
      if (pts.size) return;
      press.off(); const now = e.timeStamp || performance.now(); upAt = now;
      // (Nothing more will be heard of it: what was heard decides, as if it had been lifted there. Not when a card was scrolled, nor when it
      // began at the screen's edge, as the system's own gestures do, or went across.)
      if (cut && (!dragging || touch?.scrolls || atRim() || across(p))) { back(); if (second) overtaken(); return; }
      if (dragging) {
        // (A swipe toward the next page's side is a drag against the axis: −. A page taken in the middle of its slide goes on to
        // its place, unless the finger took it well past that.)
        const size = this.span1, v = speed(now), dirOf = (d: number) => (d * this.sign < 0 ? 1 : -1) as 1 | -1;
        // (But a swipe of its own, far and quick from end to end, is one wherever that page was: the last of its way alone says too little
        // when a phone short of time tells late of where the finger was lifted.)
        const by = drag - grab, quick = Math.abs(by) / Math.max(1, now - start.at) >= FLING; const far = Math.abs(by) > size * FAR && (quick || (drag * by > 0 && Math.abs(drag) > size * 0.1)), flick = Math.abs(v) >= FLING && Math.abs(by) + slop > FLING_PX;
        // (Dragged one way and flicked back: it stays.)
        const dir = flick ? (grab || dirOf(v) === dirOf(drag) ? dirOf(v) : 0) : far ? dirOf(by) : 0;
        dragging = false; grab = 0;
        if (dir && this.items[this.cur + dir]) this.turn(dir, true, flick ? v : 0);
        else { this.settle(this.pull, flick && !dir ? v : 0); if (dir && !cut) this.edge(dir); }
        return;
      }
      if (grab) back();
      if (moved || pressed || button || now - start.at > 500) { if (second) overtaken(); return; }
      // A tap. In a zone that turns it is done at once, so that quick taps are quick turns. Where none lies (the middle), and anywhere
      // on a page he zoomed in, a second one zooms (in to 2× at that spot, or back out), and one alone is done once it is sure that
      // none comes — counted from the first touch, as the system counts it. (Between chapters there is nothing to zoom.)
      if (second) {
        wait.off(); tapped = null; second = false;
        if (this.z > 1.01) { this.startPosition(true); this.applyZoom(true); this.crisp(ZOOM_MS + 100); } else this.zoomTo(2, e.clientX, e.clientY, true);
        return;
      }
      const twice = this.o.tapZoom !== false && this.items[this.cur]?.kind === 'page' && (this.byHand || !this.zoneAt(e.clientX, e.clientY, rect));
      tapped = { x: e.clientX, y: e.clientY, t: start.at };
      if (twice) wait.on(Math.max(40, DOUBLE_TAP_MS - (now - start.at)), tapNow); else tapNow();
    };
    const atRim = (): boolean => Math.min(start.x, start.y, innerWidth - start.x, innerHeight - start.y) < RIM;
    const across = (p: { x: number; y: number }): boolean => { const x = Math.abs(p.x - start.x), y = Math.abs(p.y - start.y); return this.mode === 3 ? x * 1.5 > y : y * 1.5 > x; };
    /** The finger that went on without its pointer is given up: the page goes back. */
    const lose = () => { const id = astray; astray = null; if (id !== null) pts.delete(id); press.off(); back(); if (second) overtaken(); };
    // The touches beside the pointers. `touch-action: none` alone does not keep the browser from taking a finger. When one is put down while
    // the page is still busy with the lift of the one before, the browser may get the two answers in the wrong order: «none» for the new
    // finger first, then the end of the old one, with which it forgets what may be done with a finger (Chromium 113, seen in its trace:
    // SetTouchActionFromMain, TouchEnd handled, ResetTouchAction). It then scrolls, though nothing here does, and cancels the pointer. A
    // move that the page takes for itself never becomes a scroll.
    const ours = (): boolean => (touch?.scrolls ? dragging && this.mode !== 3 : !button || moved);
    const touched = (e: TouchEvent) => {
      const on = e.type === 'touchmove'; if (on && e.cancelable && ours()) e.preventDefault();
      const id = touch?.id, t = [...e.changedTouches].find((x) => x.identifier === id);
      if (t && astray !== null) { const at = { type: on ? 'pointermove' : e.type === 'touchend' ? 'pointerup' : 'pointercancel', pointerId: astray, clientX: t.clientX, clientY: t.clientY, timeStamp: e.timeStamp }; if (on) move(at); else up(at); }
      if (!on && (t || !e.touches.length)) leave();
    };
    // (The page it was put on is let go of meanwhile: the touch is told to that all the same, and to nothing else.)
    const apart = (e: TouchEvent) => { if (!el.contains(e.target as Node)) touched(e); };
    const HEARD = ['touchmove', 'touchend', 'touchcancel'] as const;
    const leave = () => { for (const k of HEARD) touch?.on.removeEventListener(k, apart); touch = null; };
    const touching = (e: TouchEvent) => {
      if (e.touches.length > 1) { if (astray !== null) lose(); return; }
      leave(); const on = e.target as HTMLElement; let scrolls = false;
      if (on.closest('.cm-between')) for (let x: HTMLElement | null = on; x && x !== el && !scrolls; x = x.parentElement) scrolls = x.scrollHeight > x.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(x).overflowY);
      touch = { id: e.changedTouches[0].identifier, on, scrolls }; for (const k of HEARD) on.addEventListener(k, apart, { passive: false });
    };
    // The wheel: zoomed in, it moves the page; with Ctrl, zooms; else a page for each group of notches.
    let wheelAt = -1000;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey) { this.zoomTo(this.z * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX, e.clientY, false); return; }
      // (By when the notch was turned: a page busy with a picture gets to them late, and one group would turn several.)
      const now = e.timeStamp || performance.now(); const fresh = now - wheelAt > 250; wheelAt = now; const dir = (e.deltaY || e.deltaX) > 0 ? 1 : -1;
      if (this.larger() && this.items[this.cur]?.kind === 'page') {
        // (A page as tall as the screen but wider: the wheel goes along it the way it is read.)
        const x = this.x; const wide = this.bh * this.z <= this.H + 1 && !e.deltaX;
        this.x -= wide ? e.deltaY * (this.rtl ? -1 : 1) : e.deltaX; this.clamp();
        if (this.down(wide ? 0 : e.deltaY, false)) return;
        if (Math.abs(this.x - x) >= 1) { this.applyZoom(false); return; }
      }
      // (At its edge: a fresh turn of the wheel goes to the next page.)
      if (!fresh || Math.abs(e.deltaY) + Math.abs(e.deltaX) < 1) return;
      const was = this.cur; this.step(dir, { pan: false }); if (dir < 0 && this.cur !== was) this.foot();
    };
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('touchstart', touching, { passive: true }); for (const k of HEARD) el.addEventListener(k, touched, { passive: false });
    el.addEventListener('wheel', wheel, { passive: false });
    // (A mouse's right click is the page's menu on a computer; a finger's long press is told by the timer above.)
    const noMenu = (e: MouseEvent) => { e.preventDefault(); if (this.ptr === 'mouse') this.press(e.clientX, e.clientY); }; el.addEventListener('contextmenu', noMenu);
    return () => { wait.off(); press.off(); el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); leave(); el.removeEventListener('touchstart', touching); for (const k of HEARD) el.removeEventListener(k, touched); el.removeEventListener('wheel', wheel); el.removeEventListener('contextmenu', noMenu); };
  }
  private ptr = 'touch';
  /** A wait that ends only when the page has heard what the finger did meanwhile: in a page with much to do a timer's end comes
   *  before the touches that waited. So where it ends late — or `always`, for a movement waits for the next frame in any page — it
   *  goes on until frames follow each other closely again (each brings what waited), or for so many of them. */
  private patience(): { on: (ms: number, then: () => void, always?: boolean) => void; off: () => void } {
    let timer = 0, frame = 0; const off = (): void => { clearTimeout(timer); cancelAnimationFrame(frame); };
    const heard = (then: () => void, left: number, last = 0): void => { frame = requestAnimationFrame(() => { const now = performance.now(); if ((last && now - last < 60) || !left) then(); else heard(then, left - 1, now); }); };
    return { off, on: (ms, then, always = false) => { off(); const due = performance.now() + ms; timer = window.setTimeout(() => { if (always || performance.now() - due > 30) heard(then, 10); else then(); }, ms); } };
  }
  /** A long press (or a right click) at a point: the page's part under it, told. */
  private press(x: number, y: number): void {
    if (this.disposed || this.o.longPress === false) return;
    const el = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>('.cm-part');
    let part: Part | undefined;
    if (el) { const at = el.closest<HTMLElement>('[data-item]'); const it = at ? this.items[Number(at.dataset.item)] : undefined; if (it?.kind === 'page') part = it.parts[Number(el.dataset.i)]; }
    if (!part) { const it = this.items[this.cur]; if (it?.kind === 'page') part = it.parts[0]; }
    if (!part) return;
    this.el.dispatchEvent(new CustomEvent('kr:comic-longpress', { detail: { page: part.page }, bubbles: true }));
    this.host.onLongPress?.({ page: part.page, piece: part.piece, x, y });
  }

  private zoneAt(cx: number, cy: number, r: { left: number; top: number; width: number; height: number }): ReturnType<typeof hitZone> { return hitZone(this.zones(), (cx - r.left) / r.width, (cy - r.top) / r.height); }
  /** A tap at a point of the screen: its zone's step, or the bars. */
  tap(cx: number, cy: number, r: { left: number; top: number; width: number; height: number } = this.el.getBoundingClientRect()): void {
    if (this.disposed) return;
    const a = this.zoneAt(cx, cy, r);
    if (!a) { this.host.onMenu(); return; }
    this.step(stepOf(a, this.rtl));
  }
  /** The zones in force (for the overlay, the tests). */
  zones(): ReturnType<typeof zonesOf> { return zonesOf(this.o.zones, isHorizontal(this.mode), this.o.invert); }

  /* ------------------------------------------------------------ strip */
  private estimate(): number {
    // (A page not measured yet: as tall as the measured ones are on average for their width — a manga page's
    // shape when none is.)
    let n = 0, sum = 0; for (const p of this.host.source.pages) if (p.width && p.height) { n++; sum += p.height / p.width; }
    return n ? sum / n : 1.42;
  }
  private itemHeight(i: number, W: number, H: number, guess: number): number {
    const it = this.items[i];
    if (it.kind !== 'page') return Math.round(Math.max(H * 0.6, this.host.room ?? 0));
    const pg = this.host.source.pages[it.page];
    const sz = pg.width && pg.height ? pieceSize(it.parts[0].piece, { w: pg.width, h: pg.height }) : null;
    return Math.max(40, Math.round(W * (sz ? sz.h / sz.w : guess)));
  }
  /** The strip's pictures' width as drawn: the screen's, less the side padding, times the zoom. */
  private stripPad(): number { return Math.min(25, Math.max(0, this.o.padding ?? 0)) / 100; }
  /** The strip's width at 1×, its side padding in it: the screen's (without the scroll bar), but on a wide one no more than
   *  leaves the pictures 900 px — a page across a whole computer screen is blown up past its own size and seen a quarter at a time. */
  private stripWide(): number { const W = this.scroller?.clientWidth || this.el.clientWidth || 360; const most = this.o.stripMax ?? STRIP_WIDE; return W > 1024 && most ? Math.min(W, most / (1 - 2 * this.stripPad())) : W; }
  private contentWidth(): number { return this.stripWide() * this.stripZ * (1 - 2 * this.stripPad()); }
  /** Whether a page is drawn as slices: taller than 4096 px at the strip's width (at 1×), or too many pixels for one
   *  decode — drawn by parts, lazily, so nothing is blank or downscaled. */
  private sliced(page: number, across = this.el.clientWidth): boolean {
    const pg = this.host.source.pages[page]; if (!pg.width || !pg.height) return false;
    const wide1 = (across || 360) * (1 - 2 * this.stripPad());
    return (wide1 * pg.height) / pg.width > SLICE_AT || pg.width * pg.height > 24e6;
  }
  private sliceHeight(w: number): number { return Math.max(256, Math.min(4096, Math.floor(4e6 / Math.max(1, w)))); }
  private buildStrip(offset: number): void {
    const sc = document.createElement('div'); sc.className = 'cm-scroll';
    const list = document.createElement('div'); list.className = 'cm-list';
    sc.append(list); this.el.append(sc); this.scroller = sc; this.list = list;
    this.el.classList.toggle('cm-gap', this.mode === 5);
    this.blocks = this.items.map((it, i) => { const b = this.blockFor(it, i); list.append(b); return b; });
    this.stripZ = 1; this.lastStripItem = -1; this.measureStrip(false);
    this.stripToPage(this.page, offset);
    this.thrown = false; const onScroll = () => { if (sc.scrollTop !== this.put) this.scrolled = performance.now(); if (this.aim !== null) this.glides(); cancelAnimationFrame(this.raf); this.raf = requestAnimationFrame(() => this.syncStrip()); };
    // (A finger or the wheel takes the strip over from a glide.)
    const taken = (e: Event) => { this.caught = this.thrown && this.aim === null && (e as PointerEvent).pointerType === 'touch' && (e.timeStamp || performance.now()) - this.scrolled < 60; this.left = this.aim; this.aim = null; };
    // (The browser takes a finger away from the page as it begins to scroll by it.)
    const byHand = () => { this.thrown = true; };
    sc.addEventListener('pointercancel', byHand); sc.addEventListener('scroll', onScroll, { passive: true }); sc.addEventListener('pointerdown', taken); sc.addEventListener('wheel', taken, { passive: true });
    const off = this.stripGestures();
    this.offGestures = () => { sc.removeEventListener('pointercancel', byHand); sc.removeEventListener('scroll', onScroll); sc.removeEventListener('pointerdown', taken); sc.removeEventListener('wheel', taken); off(); };
    this.syncStrip();
  }
  private onScreen = new Set<HTMLElement>();
  private blockFor(it: Item, i: number): HTMLElement {
    const b = document.createElement('div'); b.className = 'cm-block cm-away'; b.dataset.item = String(i);
    if (it.kind === 'page') b.dataset.page = String(it.page);
    else { b.classList.add('cm-between'); const inner = this.wordsOf(it); if (inner) b.append(inner); }
    return b;
  }
  /** Every block's height from what is known now; what is on the screen kept where it is. */
  private measureStrip(keep = true): void {
    const sc = this.scroller; if (!sc) return;
    const full = this.stripWide() * this.stripZ; const W = this.contentWidth(); const gap = this.mode === 5 ? (this.o.gap ?? GAP) * this.stripZ : 0;
    const H = this.el.clientHeight || 600, guess = this.estimate();
    const was = this.heights; const heights = this.items.map((_, i) => this.itemHeight(i, W, H, guess));
    // (Held by a page on the screen whose height stays: a page above it, still empty, finds its height without pushing it.)
    const turned = full !== this.wide; this.wide = full;
    const hold = keep && was.length ? this.hold((i) => Math.abs(heights[i] - was[i]) < 1, turned) : null;
    // (Narrower than the screen when zoomed out: centred.)
    this.list!.style.width = `${full}px`; this.list!.style.paddingInline = `${(full - W) / 2}px`; this.list!.style.boxSizing = 'border-box'; this.list!.style.marginInline = full < (this.el.clientWidth || 360) ? 'auto' : '0';
    this.heights = heights; this.guessed = new Set(this.items.flatMap((it, i) => (it.kind === 'page' && !this.host.source.pages[it.page].width ? [i] : [])));
    this.blocks.forEach((b, i) => { if (was[i] !== heights[i]) b.style.height = `${heights[i]}px`; const m = i < this.blocks.length - 1 ? `${gap}px` : '0px'; if (b.style.marginBottom !== m) b.style.marginBottom = m; });
    if (hold) this.restore(hold);
  }
  private wide = 0;
  /** Items whose height is a guess. */
  private guessed = new Set<number>();
  /** The strip's place, held by the first item on the screen that `sure` says will not change; failing that by the page shown
   *  (none measured yet). `turned` (the screen's width is another): by the one at the top edge. */
  private hold(sure: (i: number) => boolean, turned = false): Hold | null {
    const sc = this.scroller; if (!sc || !this.heights.length) return null;
    const tops = this.tops(), y0 = sc.scrollTop, y1 = y0 + sc.clientHeight; const seen: number[] = [];
    for (let i = 0; i < tops.length && tops[i] < y1; i++) if (tops[i] + this.heights[i] > y0) seen.push(i);
    const i = turned ? seen[0] : seen.find(sure) ?? (seen.includes(this.cur) ? this.cur : seen[0]); if (i === undefined) return null;
    const it = this.items[i]; const d = tops[i] - y0;
    return { key: this.keys[i], page: it.kind === 'page' ? it.parts[0].pg.index : -1, f: d < 0 ? -d / this.heights[i] : 0, d: Math.max(0, d) };
  }
  private restore(at: Hold): void {
    const sc = this.scroller; if (!sc) return;
    const i = this.findKey(at.key) ?? this.itemOfPage(Math.max(0, at.page));
    const to = Math.max(0, Math.min(sc.scrollHeight - sc.clientHeight, this.tops()[i] - at.d + at.f * this.heights[i]));
    // (Not touched when nothing moved: setting the place, even the same one, stops a scroll that is gliding.)
    const by = to - sc.scrollTop; if (Math.abs(by) < 1) return;
    this.stand(to);
    if (this.aim !== null) { this.aim += by; sc.scrollTo({ top: this.aim, behavior: 'smooth' }); }
  }
  /** Where a step's glide is going (none: null). */
  private aim: number | null = null; private aimTimer = 0;
  /** … as it was when a finger came down: a tap in the middle of a step's glide counts on from there. */
  private left: number | null = null;
  /** The strip was gliding on from a fling when it was touched. */
  private caught = false;
  /** When the strip last moved, and whether a finger set it going: only then is a touch that comes right after there to stop it. */
  private scrolled = 0; private thrown = false;
  /** The strip put at a place, and where that was: its own move is no glide, and a touch right after it is a tap like any other. */
  private stand(y: number): void { const sc = this.scroller!; sc.scrollTop = y; this.put = sc.scrollTop; }
  private put = -1;
  private tops(): number[] { const gap = this.mode === 5 ? (this.o.gap ?? GAP) * this.stripZ : 0; const out: number[] = []; let y = 0; for (const h of this.heights) { out.push(y); y += h + gap; } return out; }

  /** Where a page begins in the strip and how tall it is (its halves together, when it is split). */
  private span(page: number): { top: number; h: number } {
    const tops = this.tops(); let a = -1, b = -1;
    this.items.forEach((it, i) => { if (it.kind === 'page' && it.parts[0].pg.index === page) { if (a < 0) a = i; b = i; } });
    return a < 0 ? { top: 0, h: 1 } : { top: tops[a], h: Math.max(1, tops[b] + this.heights[b] - tops[a]) };
  }
  /** The strip with its top edge at `offset` of a page's height (below 0: the page begins that far down the screen). */
  private stripToPage(page: number, offset: number): void {
    const sc = this.scroller; if (!sc) return;
    const { top, h } = this.span(Math.max(0, Math.min(this.total - 1, page)));
    this.aim = null; this.stand(Math.max(0, Math.min(sc.scrollHeight - sc.clientHeight, top + offset * h)));
    this.syncStrip();
  }
  /** The strip at the top of an item (past the last: at its very end). */
  private stripGo(i: number): void {
    const sc = this.scroller; if (!sc) return;
    const max = sc.scrollHeight - sc.clientHeight;
    this.aim = null; this.stand(i >= this.items.length ? max : Math.min(max, this.tops()[Math.max(0, i)]));
    this.syncStrip();
  }
  private stripStep(dir: 1 | -1): void {
    const sc = this.scroller; if (!sc) return;
    // (As the reference reader scrolls its strip: three quarters of the screen — on from where a glide under way is going.)
    const from = this.aim ?? sc.scrollTop; const to = Math.max(0, Math.min(sc.scrollHeight - sc.clientHeight, from + sc.clientHeight * 0.75 * dir));
    if (Math.abs(to - from) < 2) { this.host.onEdge?.(dir); return; }
    // (From here on it moves by its own step, unless it is still gliding on from a fling.)
    if (performance.now() - this.scrolled >= 60) this.thrown = false;
    if (this.o.transitions) { this.aim = to; this.glides(); sc.scrollTo({ top: to, behavior: 'smooth' }); } else { this.stand(to); this.syncStrip(); }
  }
  /** A glide is over when the strip has not moved for a moment. */
  private glides(): void { clearTimeout(this.aimTimer); this.aimTimer = window.setTimeout(() => { this.aim = null; }, 200); }
  /** The pictures near the screen put in, the others taken out; the item shown told. */
  private syncStrip(): void {
    const sc = this.scroller; if (!sc || this.disposed) return;
    const margin = sc.clientHeight, across = this.el.clientWidth; let tops: number[] = [], y0 = 0, y1 = 0, first = 0, last = 0;
    const look = () => {
      tops = this.tops(); y0 = sc.scrollTop; y1 = y0 + margin;
      first = 0; while (first + 1 < tops.length && tops[first + 1] <= y0 - margin) first++;
      last = first; while (last + 1 < tops.length && tops[last + 1] < y1 + margin) last++;
    };
    look();
    // (The size of one of these came since the strip was measured: its place is made right before its picture stands in it.)
    for (let i = first; i <= last; i++) { const it = this.items[i]; if (this.guessed.has(i) && it.kind === 'page' && this.host.source.pages[it.page].width) { this.measureStrip(); look(); break; } }
    const want = new Set<number>(); for (let i = first; i <= last; i++) want.add(i);
    const pages: number[] = [];
    this.blocks.forEach((b, i) => {
      const it = this.items[i]; if (it.kind !== 'page') return;
      const has = b.firstElementChild as HTMLElement | null;
      if (want.has(i)) {
        pages.push(it.page); if (!has) this.fillBlock(b, it);
        if (this.sliced(it.page, across)) this.syncSlices(b, it, tops[i], this.heights[i], y0, y1, margin);
      } else if (has) { this.dropSlices(b); b.replaceChildren(); this.sliceBlobs.delete(this.idOf(it.page)); }
    });
    this.host.source.keepNear(pages.length ? pages : [this.page], 0);
    // (What turns in a place off the screen stands still: it would keep the page busy, frame after frame, all the while one reads.)
    const on = new Set<HTMLElement>(); for (let i = first; i <= last; i++) if (tops[i] < y1 && tops[i] + this.heights[i] > y0) on.add(this.blocks[i]);
    for (const b of this.onScreen) if (!on.has(b)) b.classList.add('cm-away'); for (const b of on) if (!this.onScreen.has(b)) b.classList.remove('cm-away'); this.onScreen = on;
    // The item shown: the one across the screen's middle (the last at the very end).
    const mid = y0 + margin / 2; let cur = 0; while (cur + 1 < tops.length && tops[cur + 1] <= mid) cur++;
    if (y0 >= sc.scrollHeight - margin - 2) cur = this.items.length - 1;
    if (y0 <= 1) cur = 0;
    // (At the very top the volume's first page counts — not the page before the volume — unless it is all one sees.)
    if (cur === 0 && this.items[0]?.kind === 'before' && tops[1] !== undefined && tops[1] < y0 + margin / 2) cur = 1;
    if (cur !== this.cur || this.lastStripItem < 0) { this.cur = cur; this.lastStripItem = cur; this.emit(); }
    else this.emitOffset();
  }
  private fillBlock(b: HTMLElement, it: PageItem): void {
    const known = this.host.source.pages[it.page];
    if (!(known.width && known.height)) {
      // (Its size first — from the header — so a very tall picture is never decoded whole to find out it is one.)
      const p = it.page; const arrived = this.waiting(b, p); let why: unknown;
      void this.host.source.size(p).catch((e: unknown) => { why = e; }).then(() => {
        arrived(); if (this.disposed || !b.isConnected) return;
        // (No size to be had: a page that cannot be read — said once, not asked for again and again.)
        if (!(known.width && known.height)) { if (!b.firstElementChild) this.fail(b, known, why ?? new Error('unreadable')); return; }
        this.measureStrip(); this.syncStrip();
      });
      return;
    }
    if (this.sliced(it.page)) {
      // (A very tall picture: a slot for each slice; the pictures come into them as they near the screen.)
      const pg = this.host.source.pages[it.page]; const sh = this.sliceHeight(pg.width!); const n = Math.ceil(pg.height! / sh);
      const box = document.createElement('div'); box.className = 'cm-piece cm-sliced'; box.dataset.page = String(it.page); box.style.width = '100%'; box.style.height = '100%';
      for (let j = 0; j < n; j++) { const slot = document.createElement('div'); slot.className = 'cm-slice'; slot.dataset.slice = String(j); const top = j * sh, hh = Math.min(sh, pg.height! - top); slot.style.top = `${(top / pg.height!) * 100}%`; slot.style.height = `${(hh / pg.height!) * 100}%`; box.append(slot); }
      const part = document.createElement('div'); part.className = 'cm-part'; part.dataset.page = String(it.page); part.dataset.k = '0'; part.dataset.i = '0'; part.style.cssText = 'left:0;top:0;width:100%;height:100%'; part.append(...box.childNodes); box.append(part);
      b.append(box);
      return;
    }
    const box = this.pieceEl(it, true); box.style.width = '100%'; box.style.height = '100%';
    b.append(box);
  }
  /** The slices near the screen drawn, the others let go. */
  private syncSlices(b: HTMLElement, it: PageItem, top: number, hBlock: number, y0: number, y1: number, margin: number): void {
    const pg = this.host.source.pages[it.page]; const sh = this.sliceHeight(pg.width!);
    b.querySelectorAll<HTMLElement>('.cm-slice').forEach((slot) => {
      const j = Number(slot.dataset.slice); const a = top + ((j * sh) / pg.height!) * hBlock, z = a + (Math.min(sh, pg.height! - j * sh) / pg.height!) * hBlock;
      const near = z > y0 - margin && a < y1 + margin; const has = !!slot.firstElementChild || slot.dataset.busy === '1';
      if (near && !has) void this.drawSlice(pg, j, slot);
      else if (!near && has) this.dropSlice(slot);
    });
  }
  private dropSlices(b: HTMLElement): void { b.querySelectorAll<HTMLElement>('.cm-slice').forEach((s) => this.dropSlice(s)); }
  private dropSlice(slot: HTMLElement): void {
    const c = slot.firstElementChild as HTMLCanvasElement | null; slot.dataset.busy = '0'; slot.dataset.gone = String(Number(slot.dataset.gone ?? 0) + 1);
    if (c) { this.slicePx -= c.width * c.height; c.remove(); letGo(c); }
  }
  /** One slice: its rectangle of the picture cut out and drawn at its own size on a canvas (beside the page: beside.ts) — one
   *  at a time, and none that the strip has passed meanwhile. */
  private drawSlice(pg: ComicPage, j: number, slot: HTMLElement): Promise<void> {
    slot.dataset.busy = '1'; const stamp = slot.dataset.gone ?? '0';
    const run = async () => {
      if (this.disposed || slot.dataset.busy !== '1' || (slot.dataset.gone ?? '0') !== stamp || !slot.isConnected) return;
      const id = pg.id ?? pg.index; const sh = this.sliceHeight(pg.width!); const y = j * sh, hh = Math.min(sh, pg.height! - y);
      let blob = this.sliceBlobs.get(id); if (!blob) { blob = pg.blob(); this.sliceBlobs.set(id, blob); }
      try {
        const b = await blob; const over = () => this.disposed || slot.dataset.busy !== '1' || (slot.dataset.gone ?? '0') !== stamp || !slot.isConnected; if (over()) return;
        let c = await sliceBeside(b, pg.width!, pg.height!, y, hh, () => { if (slot.isConnected && slot.firstElementChild) { this.dropSlice(slot); this.syncStrip(); } });
        if (!c && !over()) { const bmp = await createImageBitmap(b, 0, y, pg.width!, hh); if (!over()) { c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; c.getContext('2d')!.drawImage(bmp, 0, 0); } bmp.close(); }
        if (!c) return; if (over()) { letGo(c); return; }
        c.className = 'cm-slice-img'; slot.append(c); slot.dataset.busy = '0'; this.slicePx += c.width * c.height; this.slicePeakPx = Math.max(this.slicePeakPx, this.slicePx); this.sliceDrawn++;
      } catch (why) { slot.dataset.busy = '0'; const b = slot.closest<HTMLElement>('.cm-block'); if (b && !this.disposed) { this.dropSlices(b); b.replaceChildren(); this.fail(b, pg, why); } }
    };
    const next = this.sliceQ.then(run, run); this.sliceQ = next; return next;
  }
  private setStripZoom(z: number, cx: number, cy: number): void {
    const sc = this.scroller; if (!sc) return;
    // (Zooming out shrinks the strip to half the width, as the reference reader's does, unless that is turned off.)
    z = Math.min(STRIP_MAX, Math.max(this.o.noZoomOut ? 1 : 0.5, z)); if (Math.abs(z - this.stripZ) < 0.001) return;
    // (About the point itself: the page under it and how far across and down it — the pages between volumes do not grow.)
    const r = sc.getBoundingClientRect(); const px = cx - r.left, py = cy - r.top; const W = this.stripWide(), S = sc.clientWidth;
    const y = sc.scrollTop + py; const tops = this.tops(); let i = 0; while (i + 1 < tops.length && tops[i + 1] <= y) i++;
    const fy = (y - tops[i]) / (this.heights[i] || 1); const room = () => Math.max(0, (S - W * this.stripZ) / 2);
    const fx = (sc.scrollLeft + px - room()) / (W * this.stripZ);
    this.stripZ = z; this.aim = null; this.measureStrip(false);
    sc.scrollLeft = fx * W * z + room() - px; this.stand(this.tops()[i] + fy * this.heights[i] - py);
    this.el.classList.toggle('cm-zoomed', z > 1.01);
    this.syncStrip();
  }
  private stripGestures(): () => void {
    const sc = this.scroller!; const pts = new Map<number, { x: number; y: number }>();
    let start = { x: 0, y: 0, at: 0 }; let moved = false; let pressed = false; const press = this.patience(), wait = this.patience();
    /** A tap where a second one would zoom, and that second one under way: as on a page, by when the finger was there and not by when the page heard of it. */
    let tapped: { x: number; y: number; t: number } | null = null; let second = false;
    const tapNow = () => { wait.off(); const f = tapped; tapped = null; second = false; if (f) this.tap(f.x, f.y); };
    // (Two fingers are followed by touch events: the browser takes the pointers away as soon as it scrolls.)
    let pinch: { d: number; z: number } | null = null;
    const two = (e: TouchEvent) => { const [a, b] = [e.touches[0], e.touches[1]]; return { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1, x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 }; };
    const touch = (e: TouchEvent) => {
      if (e.touches.length !== 2 || !this.o.stripZoom) { pinch = null; return; }
      const t = two(e); if (!pinch) { pinch = { d: t.d, z: this.stripZ }; moved = true; press.off(); return; }
      this.setStripZoom(pinch.z * (t.d / pinch.d), t.x, t.y);
    };
    const down = (e: PointerEvent) => {
      this.ptr = e.pointerType;
      if ((e.target as HTMLElement).closest('button, a, input')) return;
      // (On the scroll bar: not the pages.)
      const r = sc.getBoundingClientRect(); if (e.clientX - r.left >= sc.clientWidth || e.clientY - r.top >= sc.clientHeight) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 1) {
        const now = e.timeStamp || performance.now();
        if (tapped) { if (now - tapped.t < DOUBLE_TAP_MS && Math.hypot(e.clientX - tapped.x, e.clientY - tapped.y) < 40) { second = true; wait.off(); } else tapNow(); }
        // (A touch that stops the strip as it glides on from a fling is that, not a tap.)
        moved = this.caught; pressed = false; start = { x: e.clientX, y: e.clientY, at: now }; press.off();
        if (!second) press.on(550, () => { if (moved || pts.size !== 1) return; pressed = true; this.press(start.x, start.y); }, true);
      }
      if (pts.size === 2) { moved = true; press.off(); if (second) tapNow(); }
    };
    const move = (e: PointerEvent) => {
      const p = pts.get(e.pointerId); if (!p) return; p.x = e.clientX; p.y = e.clientY;
      if (!moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) > SLOP) { moved = true; press.off(); if (second) tapNow(); }
    };
    const up = (e: PointerEvent) => {
      const p = pts.get(e.pointerId); if (!p) return; if (e.type === 'pointerup' && lifted(p, start, e)) move(e);
      pts.delete(e.pointerId); if (pts.size) return; press.off();
      const now = e.timeStamp || performance.now(); if (e.type === 'pointercancel' || moved || pressed || now - start.at > 500) { if (second) tapNow(); return; }
      const cx = e.clientX, cy = e.clientY;
      // (A zone that moves on acts at once, as on a page: the double tap is the middle's — and anywhere once zoomed in.)
      if (this.stripZ <= 1.01 && this.zoneAt(cx, cy, this.el.getBoundingClientRect())) { tapNow(); if (this.left !== null) { this.aim = this.left; this.glides(); } this.tap(cx, cy); return; }
      if (second && this.o.stripZoom) {
        wait.off(); tapped = null; second = false;
        this.setStripZoom(this.stripZ > 1.01 ? 1 : 2, cx, cy);
        return;
      }
      if (tapped) tapNow(); tapped = { x: cx, y: cy, t: start.at };
      wait.on(this.o.stripZoom ? Math.max(40, DOUBLE_TAP_MS - (now - start.at)) : 0, tapNow);
    };
    const wheel = (e: WheelEvent) => { if (!e.ctrlKey) return; e.preventDefault(); this.setStripZoom(this.stripZ * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX, e.clientY); };
    sc.addEventListener('pointerdown', down); sc.addEventListener('pointermove', move); sc.addEventListener('pointerup', up); sc.addEventListener('pointercancel', up);
    sc.addEventListener('wheel', wheel, { passive: false });
    const touches = ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const; for (const k of touches) sc.addEventListener(k, touch, { passive: true });
    const noMenu = (e: MouseEvent) => { e.preventDefault(); if (this.ptr === 'mouse') this.press(e.clientX, e.clientY); }; sc.addEventListener('contextmenu', noMenu);
    return () => { wait.off(); press.off(); sc.removeEventListener('pointerdown', down); sc.removeEventListener('pointermove', move); sc.removeEventListener('pointerup', up); sc.removeEventListener('pointercancel', up); sc.removeEventListener('wheel', wheel); for (const k of touches) sc.removeEventListener(k, touch); sc.removeEventListener('contextmenu', noMenu); };
  }

  /* ------------------------------------------------------------ both */
  private relayout(): void {
    if (this.disposed) return;
    if (this.strip) { this.measureStrip(); this.syncStrip(); return; }
    // (Of no size: it is out of sight for a moment, and comes back as it was.)
    if (!this.el.clientWidth || !this.el.clientHeight) return;
    const { W, H } = this, at = this.spot(); this.readSize(); if (W === this.W && H === this.H) return; if (this.glide) this.rest();
    // (The screen turned on its side: the pairing «on wide screens» may be on, or off, now.)
    if (this.pairing() !== this.builtPairing) { this.build(this.page); return; }
    for (const [i, s] of this.slots) { const it = this.items[i]; if (it?.kind === 'page') { this.fitSlot(s, it); if (i !== this.cur) this.sharpen(s, 1); } }
    this.putBack(at); this.sharpen(this.slots.get(this.cur), this.z);
  }
  /** Where the screen begins in the current page, in parts of the page's height (the strip; 0 one page per screen). The
   *  current page is the one across the screen's middle: below 0, it begins that far down the screen. */
  offset(): number {
    if (!this.strip || !this.scroller) return 0;
    const { top, h } = this.span(this.page); return Math.round(((this.scroller.scrollTop - top) / h) * 1e5) / 1e5;
  }
  private emit(): void {
    clearTimeout(this.midway); this.midway = 0;
    // (Only what is still among the pages: chapters far from the one read are let go.)
    const src = this.host.source.pages, passed = this.passed.splice(0).map((x) => ({ kind: x.kind, pages: x.kind === 'page' ? [...new Set(x.parts.filter((q) => src[q.pg.index] === q.pg).map((q) => q.pg.index))] : [] })).filter((x) => x.kind !== 'page' || x.pages.length); this.untold = false;
    const it = this.items[this.cur]; const at = this.starts.at[this.cur] ?? 0;
    const shown = it?.kind === 'page' ? at + 1 : Math.max(1, this.starts.at[this.cur] ?? this.starts.total);
    this.host.onChange({ item: this.cur, page: this.page, kind: it?.kind ?? 'page', total: this.total, offset: this.offset(), shown, shownEnd: it?.kind === 'page' ? at + it.parts.length : shown, shownTotal: this.starts.total, passed });
    const b = this.borders.get(this.idOf(this.page)); if (b) this.host.onBackground?.(b.edge);
  }
  /** The borders measured for a page (for the tests and the page's menu), if they were. */
  borderOf(page: number): Border | undefined { return this.borders.get(this.idOf(page)); }
  /** The pieces shown for a page now (for the tests): its crop rectangle and turn, one per shown part. */
  piecesOf(page: number): Part[] { return this.items.flatMap((i) => (i.kind === 'page' ? i.parts.filter((x) => x.page === page) : [])); }
  /** Pictures drawn as slices now: live, most at once, pixels now and at most (for the tests). */
  sliceStats(): { live: number; px: number; peakPx: number; drawn: number } { return { live: this.el.querySelectorAll('.cm-slice > canvas').length, px: this.slicePx, peakPx: this.slicePeakPx, drawn: this.sliceDrawn }; }
  private emitOffset(): void { /* (the place within the page is read when it is saved) */ }
  /** Pictures that hold a decoded image now (for tests): the viewer's <img> elements with a picture. */
  decoded(): number { return this.el.querySelectorAll('img.cm-img[src]').length; }
  /** The drawn size and place of the current page (for tests). */
  drawn(): { w: number; h: number; x: number; y: number; z: number } {
    if (this.strip) { const b = this.blocks[this.cur]; const r = b?.getBoundingClientRect(); return { w: r?.width ?? 0, h: r?.height ?? 0, x: 0, y: 0, z: this.stripZ }; }
    return { w: this.bw * this.z, h: this.bh * this.z, x: this.x, y: this.y, z: this.z };
  }
  dispose(): void {
    if (this.disposed) return; this.disposed = true;
    clearTimeout(this.landscapeTimer); this.stopGlide(); for (const x of [this.telling, this.ahead, this.midway, this.sharpTimer]) clearTimeout(x); cancelAnimationFrame(this.raf); clearTimeout(this.rebuildTimer); clearTimeout(this.aimTimer); this.sizing++;
    this.offGestures?.(); this.cleanups.splice(0).forEach((f) => f());
    this.dropSlices(this.el); this.dropCopies(this.el); this.el.remove();
  }
}
