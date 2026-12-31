// What a Word file says, read as Word reads it: for the tests that ask page by page. In the result to edit an unbroken
// text is one section, however many pages of the PDF it fills, and what all paragraphs of a kind share stands in their
// style: neither a section nor a paragraph's own properties tell it all.
const TEXT = /<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g;
const plain = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const textOf = (xml) => plain([...xml.matchAll(TEXT)].map((m) => m[1]).join(''));
const letters = (s) => s.replace(/[\s\u00a0\u00ad]+/g, '');

/** The body's paragraphs and tables in order, each with the number of the section it stands in. */
function blocks(xml) {
  const body = xml.slice(xml.indexOf('<w:body>') + 8, xml.lastIndexOf('</w:body>')), out = []; let depth = 0, from = 0, sect = 0;
  for (const m of body.matchAll(/<(\/?)w:(?:p|tbl)(?=[ >/])[^>]*?(\/?)>/g)) {
    if (m[1]) depth--; else { if (!depth) from = m.index; if (!m[2]) depth++; }
    if (!depth) { const x = body.slice(from, m.index + m[0].length); out.push({ xml: x, sect }); if (x.includes('<w:sectPr')) sect++; }
  }
  return out;
}
const sections = (xml) => [...xml.matchAll(/<w:sectPr(?: [^>]*)?>[\s\S]*?<\/w:sectPr>/g)].map((m) => m[0]);

/** What stands on each page: the blocks from the one its first words are in to the one the next page's are in; a paragraph
 *  that runs over a page's end is on both. `firsts`: the words each page begins with, as many as tell it from the others — or all it has ('' for a
 *  page without text: no blocks). */
function pagesOf(xml, firsts) {
  const bs = blocks(xml), at = []; let all = ''; for (const b of bs) { at.push(all.length); all += letters(textOf(b.xml)); } at.push(all.length);
  const holds = (k) => { let i = 0; while (i + 1 < bs.length && at[i + 1] <= k) i++; return i; };
  const starts = []; let k = 0; for (const f of firsts) { if (!f) { starts.push(null); continue; } const j = all.indexOf(letters(f), k); starts.push(j < 0 ? -1 : j); if (j >= 0) k = j + letters(f).length; }
  return starts.map((s, i) => {
    if (s === null || s < 0) return { missing: s !== null, blocks: [], text: '', runsOn: false };
    const next = starts.slice(i + 1).find((x) => x !== null && x >= 0) ?? all.length, a = holds(s), z = next === all.length ? bs.length - 1 : holds(next) - (at[holds(next)] === next ? 1 : 0);
    return { missing: false, blocks: bs.slice(a, z + 1), /** its own letters */ text: all.slice(s, next), /** begun in the middle of a paragraph */ runsOn: at[a] !== s };
  });
}

/** A property of a paragraph as Word finds it: the run's or the paragraph's own, or else its style's, or that of the style it is
 *  based on, or the document's. `re` captures its value. */
const asked = (styles) => {
  const by = new Map([...styles.matchAll(/<w:style [^>]*w:styleId="([^"]+)"[\s\S]*?<\/w:style>/g)].map((m) => [m[1], m[0]])), rest = /<w:docDefaults>[\s\S]*?<\/w:docDefaults>/.exec(styles)?.[0] ?? '';
  return (p, re, run) => {
    const own = re.exec(run ?? p); if (own) return own;
    for (let s = /<w:pStyle w:val="([^"]+)"/.exec(p)?.[1], n = 0; s && n < 12; s = /<w:basedOn w:val="([^"]+)"/.exec(by.get(s) ?? '')?.[1], n++) { const v = re.exec(by.get(s) ?? ''); if (v) return v; }
    return re.exec(rest);
  };
};

/** Whether a page must start at a block, by the document's own word: a break before it, its own or its style's, or a section of the next page. */
const begins = (xml, styles) => {
  const bs = blocks(xml), ss = sections(xml), of = asked(styles);
  return (b) => { const i = bs.findIndex((x) => x === b || x.xml === b.xml), p = b.xml; return !!of(p.replace(/<w:tbl>[\s\S]*/, ''), /<w:pageBreakBefore\/>/) || /<w:pageBreakBefore\/>/.test(bs[i - 1]?.xml ?? '') || (i > 0 && bs[i - 1].sect !== b.sect && !/<w:type w:val="continuous"\/>/.test(ss[b.sect])); };
};

/** The head and the foot Word shows on each page: those of the section its first words stand in; its first page's own («Different first page»), the
 *  even pages', or the others'. With the number the page has, and what its section says of numbers. */
async function headsOf(zip, firsts) {
  const read = async (f) => (zip.file(f) ? zip.file(f).async('string') : ''), xml = await read('word/document.xml'), rels = await read('word/_rels/document.xml.rels'), evens = (await read('word/settings.xml')).includes('<w:evenAndOddHeaders/>'), ss = sections(xml);
  const target = (id) => (new RegExp(`Id="${id}"[^>]*Target="([^"]+)"`).exec(rels) || new RegExp(`Target="([^"]+)"[^>]*Id="${id}"`).exec(rels) || [])[1];
  const part = async (s, kind, type) => { const ref = [...s.matchAll(new RegExp(`<w:${kind}Reference [^>]*>`, 'g'))].map((m) => m[0]).find((r) => r.includes(`w:type="${type}"`)), id = ref && /r:id="([^"]+)"/.exec(ref)[1]; return id ? read('word/' + target(id)) : ''; };
  const out = [], bs = blocks(xml), bare = (k) => k < ss.length && !bs.some((b) => b.sect === k && letters(textOf(b.xml))); let last = -1, number = 0;
  for (const p of pagesOf(xml, firsts)) {
    // (A page without text: the next section, where that has none.)
    const sect = p.blocks[0] ? (p.runsOn && p.blocks[1] && p.blocks[0].xml.includes('<w:sectPr') ? p.blocks[1].sect : p.blocks[0].sect) : bare(last + 1) ? last + 1 : Math.max(0, last), s = ss[sect] ?? '', first = sect !== last, start = first ? /<w:pgNumType[^>]*w:start="(\d+)"/.exec(s)?.[1] : undefined;
    number = start !== undefined ? +start : number + 1; last = sect;
    const type = first && s.includes('<w:titlePg/>') ? 'first' : evens && number % 2 === 0 ? 'even' : 'default';
    out.push({ ...p, sect, number, type, fmt: /<w:pgNumType[^>]*w:fmt="(\w+)"/.exec(s)?.[1], header: await part(s, 'header', type), footer: await part(s, 'footer', type) });
  }
  return out;
}

module.exports = { textOf, letters, blocks, sections, pagesOf, asked, begins, headsOf };
