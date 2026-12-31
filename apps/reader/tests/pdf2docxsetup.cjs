// node tests/pdf2docxsetup.cjs: PDF → Word («Easy to edit») gives back what the pages were set by, not where their words happen to stand.
// Untagged files, made up here with the standard fonts:
// 1. A paper of three pages: its abstract, narrower on both sides and justified, is one paragraph set in on both sides, though its first lines stand like centred
//    ones; its page numbers, two points and a half higher on the left-hand pages, are the foot's field and not in the text; and the whole is one section.
// 2. A list of fees: dots lead to «120.00» as to «35.50», each number whole after one tab; no contents, as its numbers count no pages.
// 3. A contents of two levels: the outer is Word's first though it has fewer entries; the entries, which a browser stands on whole pixels, have one distance, their
//    style's; and one page far from full says nothing of the margin at the foot.
// 4. A picture at the head of one page of a running text is on that page alone: it hangs from its text, in no head part and with no section of its own.
// 5. A numbered list over two pages is one list, an item the page's end cuts one item.
// With soffice on the PATH: as many pages as the PDF has. (KR_DIST=<dir> runs it against another build; KR_SETUP_SAVE=<dir> keeps the files.)
const { ok, prose, wrap, book, save, run } = require('./pdf2docx/drive.cjs'); const { textOf, letters, sections } = require('./pdf2docx/said.cjs');

async function paper() {
  const { doc, f, fb, para, mid, sheet } = await book(), abstract = prose(3, 110), body = Array.from({ length: 11 }, (_x, i) => prose(20 + i, 150));
  let p = sheet(), n = 1; mid(p, 'On the Lamps of Two Harbours', 760, 17, fb); let y = para(p, wrap(abstract, f, 11, 391), { x: 102, y: 720, w: 391 }) - 12;
  const turn = () => { mid(p, String(n), n % 2 ? 40 : 42.5, 10); };
  for (const t of body) { const lines = wrap(t, f, 11, 451); let from = 0; for (let i = 0; i < lines.length; i++) { const at = y - (i - from) * 14; if (at < 72) { para(p, lines.slice(from, i), { y, last: false }); turn(); p = sheet(); n++; y = 770; from = i; } } y = para(p, lines.slice(from), { y }) - 6; }
  turn(); return { file: await save(doc, 'paper'), abstract, pages: n };
}
async function fees() {
  const { doc, f, para, sheet } = await book(), p = sheet(), rows = [['Filing of a deed', '120.00'], ['A copy of it', '35.50'], ['Search of the books', '18.25'], ['Seal', '7.00'], ['In all', '180.75']];
  let y = para(p, wrap(prose(5, 60), f, 11, 451), { y: 760 }) - 10;
  for (const [what, much] of rows) { const x1 = 72 + f.widthOfTextAtSize(what, 11) + 3, x2 = 523 - f.widthOfTextAtSize(much, 11); p.drawText(what, { x: 72, y, size: 11, font: f }); p.drawText('.'.repeat(Math.floor((x2 - x1 - 3) / f.widthOfTextAtSize('.', 11))), { x: x1, y, size: 11, font: f }); p.drawText(much, { x: x2, y, size: 11, font: f }); y -= 16; }
  para(p, wrap(prose(6, 60), f, 11, 451), { y: y - 10 }); return { file: await save(doc, 'fees'), rows, pages: 1 };
}
async function contents() {
  const { doc, f, fb, para, sheet } = await book(), p = sheet(), all = []; p.drawText('Contents', { x: 72, y: 752.25, size: 20, font: fb });
  let n = 1; for (let c = 1; c < 6; c++) { all.push([1, `${c} ${prose(c, 3).slice(0, -1)}`, n]); for (let s = 1; s < 4; s++) all.push([2, `${c}.${s} ${prose(c * 5 + s, 4).slice(0, -1)}`, n += 2]); n += 3; }
  // (One distance, 16.8 points, each line on a whole pixel: three quarters of a point.)
  all.forEach(([lvl, t, at], i) => { const y = Math.round((720 - i * 16.8) / 0.75) * 0.75, x = lvl === 1 ? 72 : 90, no = String(at), x1 = x + f.widthOfTextAtSize(t, 12) + 3, x2 = 523 - f.widthOfTextAtSize(no, 12); p.drawText(t, { x, y, size: 12, font: f }); p.drawText('.'.repeat(Math.floor((x2 - x1 - 3) / f.widthOfTextAtSize('.', 12))), { x: x1, y, size: 12, font: f }); p.drawText(no, { x: x2, y, size: 12, font: f }); });
  const q = sheet(); q.drawText('1 The lamps', { x: 72, y: 752.25, size: 20, font: fb }); let y = 715; for (let i = 0; i < 3; i++) y = para(q, wrap(prose(40 + i, 70), f, 12, 451), { y, size: 12, step: 16.5 }) - 8;
  return { file: await save(doc, 'contents'), all, pages: 2 };
}
const DOT = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFElEQVR4nGNkYPjPwMDAxAADCBYADkoBA5HX8/kAAAAASUVORK5CYII=', 'base64');
async function drawn() {
  const { doc, f, para, sheet } = await book(), pic = await doc.embedPng(DOT), body = Array.from({ length: 12 }, (_x, i) => prose(60 + i, 150)), words = ['', '', '', '']; let p = sheet(), y = 740, n = 1;
  for (const t of body) { const lines = wrap(t, f, 11, 451); let from = 0; for (let i = 0; i < lines.length; i++) { if (y - (i - from) * 14 < 72) { para(p, lines.slice(from, i), { y, last: false }); p = sheet(); n++; y = 740; from = i; if (n === 2) p.drawImage(pic, { x: 420, y: 765, width: 90, height: 45 }); } words[n] += letters(lines[i]); } y = para(p, lines.slice(from), { y }) - 6; }
  return { file: await save(doc, 'drawn'), pages: n, words };
}
async function items() {
  const { doc, f, para, sheet } = await book(), all = Array.from({ length: 16 }, (_x, i) => prose(80 + i, i === 8 ? 44 : 17 + (i * 5) % 12)); const over = all.slice(0, 8).reduce((k, t) => k + wrap(t, f, 11, 427).length, 2) * 14 + 10, head = wrap(prose(7, 90), f, 11, 451);
  // (So far down that the page ends after the ninth item's second line.)
  let p = sheet(), y = para(p, head, { y: 72 + over + (head.length - 1) * 14 }) - 10, n = 1, cut = 0;
  all.forEach((t, k) => { const lines = wrap(t, f, 11, 427); lines.forEach((l, i) => { if (y < 71) { p = sheet(); n++; y = 770; if (i) cut = k + 1; } if (!i) p.drawText(`${k + 1}.`, { x: 72, y, size: 11, font: f }); p.drawText(l, { x: 96, y, size: 11, font: f }); y -= 14; }); });
  para(p, wrap(prose(8, 60), f, 11, 451), { y: y - 10 }); return { file: await save(doc, 'items'), all, pages: n, cut };
}

run([paper, fees, contents, drawn, items], (made, out) => {
  const ind = (d, b, side) => +(d.of(b.xml, new RegExp(`<w:ind [^>]*w:${side}="(-?\\d+)"`))?.[1] ?? 0), jc = (d, b) => d.of(b.xml, /<w:jc w:val="(\w+)"/)?.[1], style = (b) => /<w:pStyle w:val="([^"]+)"/.exec(b.xml)?.[1] ?? '';
  { const d = out.paper, whole = d.blocks.find((b) => letters(textOf(b.xml)) === letters(made.paper.abstract)), at = whole && [ind(d, whole, 'start'), ind(d, whole, 'end'), jc(d, whole)];
    ok(`1. the abstract is one paragraph, set in on both sides and justified (${JSON.stringify(at ?? 'torn')})`, !!at && Math.abs(at[0] - 600) < 30 && Math.abs(at[1] - 600) < 30 && at[2] === 'both');
    ok('1. no page number stands in the text', !d.blocks.some((b) => /^\d+$/.test(letters(textOf(b.xml))))); ok('1. the foot has it as a field', Object.entries(d.parts).some(([n, x]) => n.includes('footer') && /PAGE/.test(x)));
    ok(`1. the paper is one section (${sections(d.xml).length})`, sections(d.xml).length === 1); }
  { const d = out.fees, rows = made.fees.rows.map(([what, much]) => d.blocks.find((b) => letters(textOf(b.xml)) === letters(what + much)));
    ok(`2. each fee is a line of its own, its number whole after one tab that dots lead to (${rows.map((b) => (b ? (b.xml.match(/<w:tab\/>/g) ?? []).length : 'lost')).join(' ')})`, rows.every((b, i) => b && (b.xml.match(/<w:tab\/>/g) ?? []).length === 1 && d.of(b.xml, /w:leader="(\w+)"/)?.[1] === 'dot' && textOf(b.xml.slice(b.xml.indexOf('<w:tab/>'))).trim() === made.fees.rows[i][1]));
    ok('2. and none is an entry of a contents', rows.every((b) => b && !/^TOC/.test(style(b)))); }
  { const d = out.contents, es = made.contents.all.map(([, t, n]) => d.blocks.find((b) => letters(textOf(b.xml)) === letters(t + n)));
    ok('3. every entry is a line of its own', es.every(Boolean)); ok(`3. the outer level is Word's first, the inner its second (${[...new Set(es.map((b, i) => `${made.contents.all[i][0]}:${b && style(b)}`))].join(' ')})`, es.every((b, i) => b && style(b) === `TOC${made.contents.all[i][0]}`));
    ok(`3. they stand at one distance, their style's (${es.slice(1).filter((b) => b && /<w:spacing /.test(b.xml)).length} have one of their own)`, es.slice(1).every((b) => b && !/<w:spacing /.test(b.xml)));
    const foot = +(/<w:pgMar [^>]*w:bottom="(\d+)"/.exec(d.xml)?.[1] ?? 0) / 20; ok(`3. the foot's margin is one a page has, not what the contents left free (${foot} pt)`, foot > 12 && foot < 110); }
  { const d = out.drawn, b = d.blocks.find((x) => x.xml.includes('<w:drawing>')), from = b ? letters(textOf(b.xml.slice(b.xml.indexOf('<w:drawing>')))) : '';
    ok(`4. the picture hangs from words of its page («${from.slice(0, 40)}…»)`, !!b && /<wp:anchor /.test(b.xml) && from.length > 40 && made.drawn.words[2].includes(from.slice(0, 40)));
    ok('4. no head part shows it', !Object.values(d.parts).some((x) => /<w:drawing>|<w:pict>/.test(x))); ok(`4. and the text is one section (${sections(d.xml).length})`, sections(d.xml).length === 1); }
  { const d = out.items, es = made.items.all.map((t) => d.blocks.find((b) => letters(textOf(b.xml)) === letters(t))), ids = new Set(es.map((b) => b && /<w:numId w:val="(\d+)"/.exec(b.xml)?.[1]));
    ok(`5. each item is one, also the ${made.items.cut}th, which the page's end cuts (lost: ${es.map((b, i) => (b ? '' : i + 1)).filter(Boolean).join(' ') || 'none'})`, made.items.cut > 0 && es.every(Boolean)); ok(`5. all of them one list (${[...ids].join(' ')})`, ids.size === 1 && !ids.has(undefined)); }
});
