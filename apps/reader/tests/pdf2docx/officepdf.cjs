// A left-to-right PDF tagged as Office programs tag theirs (tests/pdf2docxpages.cjs), in a standard font: pages of items, each
// { text, path: [[role, name], …] (the elements it stands in; one name is one element, whatever pages it is on), x, y (its first
// line's; without it, under the item before), size, width, justify, part: [from, to] (these of its lines only), gap, h }.
// bare: in no element, as another program stamps a page ('Artifact': an artifact); { xs, ys }: a table's rules. A word may end in a raised mark: «word{a}». All of it is made up.
const { PDFDocument, PDFName, StandardFonts } = require('pdf-lib');
const ROLES = { Footnote: 'Note', Endnote: 'Note', Textbox: 'Sect', Header: 'Sect', Footer: 'Sect', InlineShape: 'Sect', Workbook: 'Document', Slide: 'Slide', Title: 'H1' };
const split = (w) => { const m = /^(.*)\{(.+)\}$/.exec(w); return m ? [m[1], m[2]] : [w, '']; };

async function officePdf(pages, { w = 420, h = 595 } = {}) {
  const doc = await PDFDocument.create(), ctx = doc.context, font = await doc.embedFont(StandardFonts.Helvetica);
  const wide = (t, size) => font.widthOfTextAtSize(t, size);
  const root = ctx.nextRef(), top = ctx.nextRef(), kids = [], nums = [], made = new Map();
  pages.forEach((items, k) => {
    const page = doc.addPage([w, h]), elems = []; let ops = '', id = 0, below = h - 70;
    for (const it of items) {
      if (it.xs) { const [x0, x1, y1, y0] = [it.xs[0], it.xs.at(-1), it.ys[0], it.ys.at(-1)]; ops += `/Artifact BMC q 0.5 w ${it.xs.map((x) => `${x} ${y0} m ${x} ${y1} l S`).join(' ')} ${it.ys.map((y) => `${x0} ${y} m ${x1} ${y} l S`).join(' ')} Q EMC\n`; continue; }
      let over = { ref: top, kids };
      for (const [role, name] of it.bare ? [] : it.path ?? [['P', it.text]]) {
        const key = `${role} ${name}`; let e = made.get(key);
        if (!e) { e = { role, ref: ctx.nextRef(), over: over.ref, kids: [], page: page.ref }; over.kids.push(e.ref); made.set(key, e); }
        over = e;
      }
      const size = it.size ?? 11, x = it.x ?? 60, width = it.width ?? w - 120, lead = size * 1.3, sp = wide(' ', size), small = size * 0.6;
      const long = (t) => { const [a, b] = split(t); return wide(a, size) + (b ? wide(b, small) : 0); };
      const lines = [[]]; let at = 0;
      for (const t of it.text.split(' ')) { const n = long(t); if (at && at + sp + n > width) { lines.push([]); at = 0; } lines[lines.length - 1].push(t); at += (at ? sp : 0) + n; }
      let y = it.y ?? below - (it.gap ?? 0) - lead;
      const [from, to] = it.part ?? [0, lines.length];
      const show = (t, gx, gy, sz, more) => { if (it.bare) { const s = `BT /F1 ${sz.toFixed(2)} Tf 0 Tw 1 0 0 1 ${gx.toFixed(3)} ${gy.toFixed(3)} Tm ${font.encodeText(t)} Tj ET`; ops += it.bare === 'Artifact' ? `/Artifact BMC ${s} EMC\n` : `${s}\n`; return; } ops += `/${over.role} <</MCID ${id}>> BDC BT /F1 ${sz.toFixed(2)} Tf ${more.toFixed(3)} Tw 1 0 0 1 ${gx.toFixed(3)} ${gy.toFixed(3)} Tm ${font.encodeText(t)} Tj ET EMC\n`; over.kids.push(ctx.obj({ Type: 'MCR', Pg: page.ref, MCID: id++ })); elems.push(over.ref); };
      for (let i = from; i < Math.min(to, lines.length); i++) {
        const ws = lines[i], more = it.justify && i < lines.length - 1 && ws.length > 1 ? (width - ws.reduce((a, t) => a + long(t), 0) - sp * (ws.length - 1)) / (ws.length - 1) : 0;
        let gx = x, run = '';
        const flush = () => { if (run) show(run, gx - wide(run, size) - more * (run.split(' ').length - 1), y, size, more); run = ''; };
        ws.forEach((t, j) => {
          const [a, b] = split(t), said = `${j ? ' ' : ''}${a}`; run += said; gx += wide(said, size) + (j ? more : 0);
          if (b) { flush(); show(b, gx, y + size * 0.35, small, 0); gx += wide(b, small); }
        });
        flush(); below = y; y -= lead;
      }
    }
    page.node.setFontDictionary(PDFName.of('F1'), font.ref); page.node.set(PDFName.of('Contents'), ctx.register(ctx.flateStream(ops)));
    page.node.set(PDFName.of('StructParents'), ctx.obj(k)); nums.push(k, ctx.obj(elems));
  });
  for (const e of made.values()) ctx.assign(e.ref, ctx.obj({ Type: 'StructElem', S: e.role, P: e.over, Pg: e.page, K: e.kids }));
  ctx.assign(top, ctx.obj({ Type: 'StructElem', S: 'Document', P: root, K: kids }));
  ctx.assign(root, ctx.obj({ Type: 'StructTreeRoot', RoleMap: ROLES, K: [top], ParentTree: { Nums: nums }, ParentTreeNextKey: pages.length }));
  doc.catalog.set(PDFName.of('StructTreeRoot'), root); doc.catalog.set(PDFName.of('MarkInfo'), ctx.obj({ Marked: true }));
  return doc.save({ useObjectStreams: false });
}
module.exports = { officePdf };
