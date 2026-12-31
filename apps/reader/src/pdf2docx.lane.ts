// A lane of the PDF → Word converter: a worker that reads some of the pages — its own copy of the document,
// parsed by a pdf.js worker of its own, each page laid out and its graphics drawn here (on an OffscreenCanvas) —
// while other lanes read others and the app's thread only puts the pages together (src/pdf2docx.ts,
// readInLanes). A long book on a phone with eight cores reads about three times as fast.
//
// The lane starts no worker itself: its pdf.js worker is started by the page (src/pdfjsport.worker.ts) and the two
// are joined by a MessageChannel whose end comes with 'open' — a worker cannot start a worker under Windows'
// WebView2. The document comes as the file itself (a Blob: nothing copied on the page), read here once and handed
// over whole to pdf.js's worker, which keeps the only copy.
//
// Every page comes out as it would on the app's thread. The fonts are named by what they are in the file (the
// font id pdf.js is patched to give, see scripts/patch-pdfjs.mjs), not by the order this copy met them; the
// glyph runs are all sent (the cap on them is applied where the pages come together, in page order); and what
// depends on earlier pages read elsewhere — a font of whole-word glyphs met on an earlier page — is told back
// so that the page can be read again when it mattered.
import type { FontInfo, PageModel, UseStore } from './pdf2docx';
import { GlyphRuns } from './glyphruns';
import type { GlyphUse } from './fontfix';

// What pdf.js and the converter ask of a document here: canvases (off the screen) and the fonts' face set.
const g = globalThis as unknown as { document?: unknown };
if (!g.document) {
  const proto = OffscreenCanvas.prototype as unknown as { toBlob?: (cb: (b: Blob | null) => void, type?: string, quality?: number) => void; convertToBlob(o?: { type?: string; quality?: number }): Promise<Blob> };
  proto.toBlob ??= function (this: typeof proto, cb, type, quality) { this.convertToBlob({ type, quality }).then(cb, () => cb(null)); };
  g.document = { createElement: (tag: string) => { if (tag !== 'canvas') throw new Error(`no <${tag}> in a worker`); return new OffscreenCanvas(1, 1); }, fonts: (self as unknown as { fonts?: unknown }).fonts };
}

type Job = { n: number; force?: string[] };
export type LaneIn = { t: 'open'; file: Blob; lane: number; port: MessagePort; edit?: boolean; printed?: boolean } | { t: 'page'; n: number; force?: string[] } | { t: 'word'; ids: string[] } | { t: 'close' };
export type LanePage = {
  t: 'page'; n: number; model: PageModel;
  /** Fonts this lane met first on this page: their ids and what is known of them. */
  fonts: [string, FontInfo][];
  /** The page's fonts in the order its text meets them. */
  pageFonts: string[];
  seqs: { rtl?: boolean; uses: [string, GlyphUse][] }[];
  gaps: [string, number[]][];
  /** How near each other each font's letters stand on this page (see kernpairs.ts). */
  pairs?: [string, [string, number][]][];
  /** Fonts whose space glyph this page draws (spaceEm). */
  drawn?: string[];
  wordFound: string[]; stickyMiss: string[];
};
/** `step`: how far the lane has gone in opening the document — for the app's thread, which gives up on a lane that
 *  falls silent before it is ready, and says where it stopped. */
export type LaneOut = { t: 'ready'; pages: number } | { t: 'step'; s: string } | LanePage | { t: 'error'; n?: number; message: string } | { t: 'closed' };

let pdfjs: typeof import('pdfjs-dist/legacy/build/pdf.mjs');
let doc: import('pdfjs-dist').PDFDocumentProxy | null = null;
let task: { destroy(): Promise<void> } | null = null;
let lane = 0;
const fonts = new Map<string, FontInfo>();
const idOf = new Map<string, string>(); // this copy's font name → the font's id
const forced = new Set<string>(); // ids of fonts of whole-word glyphs, met on earlier pages
let fresh: string[] = [];
const store: UseStore = { seqs: new GlyphRuns(), seen: new Map(), keepAll: true, onFont: (name, info, fo) => {
  const id = (fo as { krId?: string } | null)?.krId ?? `x${lane}:${name}`;
  idOf.set(name, id); fresh.push(name);
  if (forced.has(id)) info.wordFont = true;
} };
const queue: Job[] = [];
const asked = new Map<number, Promise<import('pdfjs-dist').PDFPageProxy>>();
let busy = false;
// (The result the conversion is for — «Easy to edit» or «Exact look» — as the page told it.)
let editMode = true, printedMode = false;
const post = (m: LaneOut, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

const force = (ids: string[]) => {
  for (const id of ids) forced.add(id);
  for (const [name, f] of fonts) if (forced.has(idOf.get(name) ?? '')) f.wordFont = true;
};

async function open(file: Blob, port: MessagePort): Promise<void> {
  // (Text kept as drawn is drawn with the PDF's own fonts, which pdf.js loads into the worker's font set.)
  if (!(self as unknown as { fonts?: unknown }).fonts || typeof (OffscreenCanvas.prototype as unknown as { convertToBlob?: unknown }).convertToBlob !== 'function') throw new Error('no fonts or canvas in workers here');
  const step = (s: string) => post({ t: 'step', s });
  step('started');
  const { loadPdfjs } = await import('./pdfjsload');
  pdfjs = await loadPdfjs();
  step('pdf.js loaded');
  const RES = new URL('./pdfjs/', import.meta.url).href;
  // (pdf.js's worker, started by the page, over the channel it gave: its failure to start is the page's to see.)
  port.addEventListener('messageerror', () => post({ t: 'error', message: 'pdf.js\'s worker for a lane: a message could not be read' }));
  const worker = new pdfjs.PDFWorker({ port } as unknown as ConstructorParameters<typeof pdfjs.PDFWorker>[0]);
  port.start();
  step('joined to its pdf.js worker');
  // (Read once here and handed over, not copied: pdf.js transfers a whole buffer to its worker.)
  const data = new Uint8Array(await file.arrayBuffer());
  const t = pdfjs.getDocument({ worker, data, fontExtraProperties: true, useSystemFonts: false, cMapUrl: `${RES}cmaps/`, cMapPacked: true, standardFontDataUrl: `${RES}standard_fonts/`, wasmUrl: `${RES}wasm/`, iccUrl: `${RES}iccs/` } as Parameters<typeof pdfjs.getDocument>[0]);
  task = t;
  step('opening the document');
  const d = await t.promise; doc = d;
  post({ t: 'ready', pages: d.numPages });
}

async function pump(): Promise<void> {
  if (busy || !doc) return;
  busy = true;
  const { analysePage, askAhead, nearPages, takePendingPngs, eachRunList, p2d } = await import('./pdf2docx');
  store.near ??= nearPages(doc.numPages, (n) => asked.get(n) ?? doc!.getPage(n));
  p2d.edit = editMode; p2d.printed = printedMode;
  try {
    while (queue.length) {
      const job = queue.shift()!;
      // The next pages asked now, read by pdf.js's worker while this one is laid out.
      for (const j of [job, ...queue.slice(0, 2)]) if (!asked.has(j.n)) asked.set(j.n, doc.getPage(j.n).then((pg) => { askAhead(pg); return pg; }));
      let page: import('pdfjs-dist').PDFPageProxy;
      try { page = await asked.get(job.n)!; } catch (e) { asked.delete(job.n); post({ t: 'error', n: job.n, message: String((e as Error)?.stack ?? e) }); continue; }
      asked.delete(job.n);
      // A page read again (a font of whole-word glyphs met on an earlier page elsewhere): read with exactly the
      // fonts known as such then — not the ones this lane found on later pages since.
      let restore: (() => void) | null = null;
      if (job.force) {
        for (const id of job.force) forced.add(id);
        const had = new Map([...fonts].map(([k, f]) => [k, !!f.wordFont]));
        for (const [name, f] of fonts) f.wordFont = forced.has(idOf.get(name) ?? '') || undefined;
        restore = () => { for (const [name, f] of fonts) f.wordFont = (had.get(name) || forced.has(idOf.get(name) ?? '') || f.wordFont) || undefined; };
      }
      const gapsBefore = new Map([...fonts].map(([k, f]) => [k, f.gaps?.length ?? 0])); const drawnBefore = new Map([...fonts].map(([k, f]) => [k, f.drawnSp ?? 0]));
      const wordBefore = new Set([...fonts].filter(([, f]) => f.wordFont).map(([k]) => k));
      fresh = []; store.seqs = new GlyphRuns(); store.pageFonts = []; store.stickyMiss = new Set(); store.pairs = undefined;
      let model: PageModel;
      try {
        model = await analysePage(pdfjs, page, fonts, true, store);
        await Promise.all(takePendingPngs());
      } catch (e) { restore?.(); post({ t: 'error', n: job.n, message: String((e as Error)?.stack ?? e) }); continue; }
      restore?.();
      const id = (name: string) => idOf.get(name) ?? `x${lane}:${name}`;
      // (Each run's font by its id in the file too, as the fonts are told, and that of a sign kept as drawn.)
      eachRunList(model, (runs) => { for (const r of runs) { if (r.fk) r.fk = id(r.fk); if (r.art) r.art = { ...r.art, font: id(r.art.font) }; } });
      const res: LanePage = {
        t: 'page', n: job.n, model,
        fonts: fresh.map((name) => { const { uses: _u, gaps: _g, wordFont: _w, ...info } = fonts.get(name)!; return [id(name), info as FontInfo]; }),
        pageFonts: store.pageFonts.map(id),
        seqs: Array.from({ length: store.seqs.length }, (_, si) => { const s = store.seqs.at(si); return { rtl: s.rtl, uses: s.map(([f, u]) => [id(f), u] as [string, GlyphUse]) }; }),
        gaps: [...fonts].flatMap(([k, f]) => { const was = gapsBefore.get(k) ?? 0; return (f.gaps?.length ?? 0) > was ? [[id(k), f.gaps!.slice(was)] as [string, number[]]] : []; }),
        pairs: [...(store.pairs as Map<string, Map<string, number>> | undefined) ?? []].map(([k, m]) => [id(k), [...m]]),
        drawn: [...fonts].filter(([k, f]) => (f.drawnSp ?? 0) > (drawnBefore.get(k) ?? 0)).map(([k]) => id(k)),
        wordFound: [...fonts].filter(([k, f]) => f.wordFont && !wordBefore.has(k)).map(([k]) => id(k)),
        stickyMiss: [...store.stickyMiss].map(id),
      };
      store.seqs = new GlyphRuns();
      // The pictures' bytes go over, not copied (each its own buffer).
      const bufs = new Set<ArrayBuffer>();
      const take = (u?: Uint8Array) => { if (u && u.byteLength && u.byteOffset === 0 && u.buffer.byteLength === u.byteLength) bufs.add(u.buffer as ArrayBuffer); };
      for (const p of model.pics) take(p.png);
      post(res, [...bufs]);
      page.cleanup();
    }
  } finally { busy = false; }
}

// (Anything that escapes is told, or the pages being put together would wait for it for ever.)
self.addEventListener('unhandledrejection', (e) => post({ t: 'error', message: String((e as PromiseRejectionEvent).reason?.stack ?? (e as PromiseRejectionEvent).reason) }));
self.onmessage = (e: MessageEvent<LaneIn>) => {
  const m = e.data;
  if (m.t === 'open') { lane = m.lane; editMode = m.edit !== false; printedMode = !!m.printed; open(m.file, m.port).catch((err) => post({ t: 'error', message: String((err as Error)?.stack ?? err) })); }
  else if (m.t === 'page') { queue.push({ n: m.n, force: m.force }); void pump(); }
  else if (m.t === 'word') force(m.ids);
  // (Told when done, so the page can end this worker and its pdf.js worker at once.)
  else if (m.t === 'close') { queue.length = 0; const end = () => { post({ t: 'closed' }); self.close(); }; if (task) void task.destroy().finally(end); else end(); }
};
