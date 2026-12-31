// The styles behind a Word document's look, worked back from its paragraphs. A page of a book has a dozen looks, not a
// thousand: the text, the text after a verse, a list's item, a note, a chapter's title. PDF → Word («Easy to edit») first
// writes every paragraph with its look on it (direct formatting: the indents, the spacing, the font on each run); this
// finds the few looks most of them share, makes them Word's own styles — its built-in names, which Word shows in the
// reader's language — and leaves on a paragraph only what differs from its style. Changing the book's font is then one
// change, as it was for its author.
// What is drawn does not change, but for a measure's last hair: an indent of 455 twips among many of 454 is 454.

/** A paragraph's look (twips; the line as "228|auto"), and the look most of its letters have. */
type Look = { wc: string; bidi: string; before: string; after: string; line: string; start: string; end: string; first: string; jc: string; fonts: string; b: string; i: string; color: string; sz: string };
const P_KEYS = ['wc', 'bidi', 'before', 'after', 'line', 'start', 'end', 'first', 'jc'] as const;
const R_KEYS = ['fonts', 'b', 'i', 'color', 'sz'] as const;
/** What a run or paragraph has that says nothing of it (the defaults of the document this writer makes). */
const PLAIN: Omit<Look, 'fonts'> = { wc: '1', bidi: '0', before: '0', after: '0', line: '240|auto', start: '0', end: '0', first: '0', jc: 'start', b: '0', i: '0', color: 'auto', sz: '20' };
/** What a style may be told by: how much a paragraph's look differs from it. */
const WEIGHT: Partial<Record<keyof Look, number>> = { fonts: 3, sz: 3, jc: 2, start: 1, end: 1, first: 1, line: 1, before: 0.5, b: 1, color: 1 };

type Kind = 'text' | 'item' | 'note' | 'verse' | `TOC${number}` | 'Title' | 'Heading1' | 'Heading2' | 'Heading3';
/** The names a kind's styles take, in Word's own list, the most used look first. */
const NAMES: Partial<Record<Kind, [string, string][]>> = {
  item: [['ListParagraph', 'List Paragraph']], note: [['FootnoteText', 'footnote text']], verse: [['Quote', 'Quote'], ['IntenseQuote', 'Intense Quote']],
  // (A contents' level is one kind each: brought up to date, its entries take the style of their heading's level.)
  ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`TOC${n}`, [[`TOC${n}`, `toc ${n}`]]])),
  Title: [['Title', 'Title']], Heading1: [['Heading1', 'heading 1']], Heading2: [['Heading2', 'heading 2']], Heading3: [['Heading3', 'heading 3']],
};
/** The text's looks: by whether a first line, or the whole paragraph, stands in. */
const TEXT_NAMES = {
  first: [['BodyTextFirstIndent', 'Body Text First Indent'], ['BodyTextFirstIndent2', 'Body Text First Indent 2']],
  start: [['BodyTextIndent', 'Body Text Indent'], ['BodyTextIndent2', 'Body Text Indent 2'], ['BodyTextIndent3', 'Body Text Indent 3']],
  none: [['BodyText', 'Body Text'], ['BodyText2', 'Body Text 2'], ['BodyText3', 'Body Text 3']],
} as Record<'first' | 'start' | 'none', [string, string][]>;

type Style = { id: string; name: string; kind: Kind; look: Look };
type Seen = { look: Look; kind: Kind; n: number; /** Of so many letters, all of them together. */ letters: number };

const val = (xml: string, re: RegExp, or: string) => re.exec(xml)?.[1] ?? or;
const RUN_LOOK = /<w:rFonts [^>]*\/>|<w:b(?:Cs)?(?: w:val="false")?\/>|<w:i(?:Cs)?(?: w:val="false")?\/>|<w:color [^>]*\/>|<w:szC?s? [^>]*\/>/g;
const runLook = (rpr: string) => ({ fonts: /<w:rFonts [^>]*\/>/.exec(rpr)?.[0] ?? '', b: rpr.includes('<w:b/>') ? '1' : '0', i: rpr.includes('<w:i/>') ? '1' : '0', color: val(rpr, /<w:color w:val="([^"]*)"/, 'auto'), sz: val(rpr, /<w:sz w:val="(\d+)"/, PLAIN.sz) });

/** Each paragraph of a piece of the document's XML that this writer wrote and that holds no other: where it is, its
 *  properties and the rest, and whether it stands in a verse's table. */
function* paragraphs(xml: string): Generator<{ from: number; to: number; ppr: string; rest: string; verse: boolean; table: boolean }> {
  let at = 0, tbl = xml.indexOf('<w:tbl>'), tblEnd = -1, verse = false;
  for (;;) {
    const p = xml.indexOf('<w:p>', at); if (p < 0) return;
    if (tbl >= 0 && p > tbl) { tblEnd = xml.indexOf('</w:tbl>', tbl); verse = xml.slice(tbl, tblEnd).includes('w:val="distribute"'); tbl = xml.indexOf('<w:tbl>', tblEnd); }
    const end = xml.indexOf('</w:p>', p), inner = xml.indexOf('<w:p>', p + 5);
    if (end < 0) return;
    at = p + 5;
    // (One holding text boxes: its look stays on it, and theirs on them — a chart's words are no body text, however many.)
    if (inner >= 0 && inner < end) { for (let b = xml.indexOf('<w:txbxContent>', at); b >= 0 && b < xml.indexOf('</w:p>', at); b = xml.indexOf('<w:txbxContent>', at)) at = xml.indexOf('</w:txbxContent>', b); continue; }
    at = end + 6;
    if (!xml.startsWith('<w:pPr>', p + 5)) continue;
    const q = xml.indexOf('</w:pPr>', p); if (q < 0 || q > end) continue;
    yield { from: p, to: at, ppr: xml.slice(p + 12, q), rest: xml.slice(q + 8, end), verse: p < tblEnd && verse, table: p < tblEnd };
  }
}

function lookOf(ppr: string, rest: string, count?: { letters: number }): Look | null {
  if (/<w:(?:framePr|sectPr)[ >]/.test(ppr)) return null;
  // The look most of its letters have, each of font and size together, bold and colour by themselves.
  const face = new Map<string, number>(), b = [0, 0], color = new Map<string, number>(); let all = 0;
  for (const m of rest.matchAll(/<w:rPr>((?:(?!<\/w:rPr>)[\s\S])*)<\/w:rPr>(?:<w:(?:tab|br)\/>)*<w:t(?: [^>]*)?>([^<]*)/g)) {
    const n = m[2].trim().length; if (!n) continue;
    const r = runLook(m[1]); if (!r.fonts) continue;
    const k = `${r.fonts}\n${r.sz}`; face.set(k, (face.get(k) ?? 0) + n); b[+r.b] += n; color.set(r.color, (color.get(r.color) ?? 0) + n); all += n;
  }
  if (!all) return null; if (count) count.letters = all;
  const most = <K,>(m: Map<K, number>) => [...m].sort((x, y) => y[1] - x[1])[0][0];
  const [fonts, sz] = most(face).split('\n'); const c = most(color);
  const sp = /<w:spacing [^>]*\/>/.exec(ppr)?.[0] ?? '', ind = /<w:ind [^>]*\/>/.exec(ppr)?.[0] ?? '';
  const hang = val(ind, /w:hanging="(-?\d+)"/, '');
  return {
    wc: ppr.includes('<w:widowControl w:val="false"/>') ? '0' : '1', bidi: ppr.includes('<w:bidi/>') ? '1' : '0',
    before: val(sp, /w:before="(-?\d+)"/, '0'), after: val(sp, /w:after="(-?\d+)"/, '0'), line: `${val(sp, /w:line="(\d+)"/, '240')}|${val(sp, /w:lineRule="(\w+)"/, 'auto')}`,
    start: val(ind, /w:start="(-?\d+)"/, '0'), end: val(ind, /w:end="(-?\d+)"/, '0'), first: hang ? String(-+hang) : val(ind, /w:firstLine="(-?\d+)"/, '0'),
    jc: val(ppr, /<w:jc w:val="(\w+)"/, 'start'), fonts, b: b[1] > b[0] ? '1' : '0', i: '0', color: c, sz,
  };
}
const kindOf = (ppr: string, note: boolean, verse: boolean): Kind => {
  const s = val(ppr, /<w:pStyle w:val="(\w+)"/, '');
  return s === 'Title' || s === 'Heading1' || s === 'Heading2' || s === 'Heading3' ? s : /^TOC[1-6]$/.test(s) ? s as Kind : verse ? 'verse' : note ? 'note' : ppr.includes('<w:numPr>') ? 'item' : 'text';
};

export class StyleFinder {
  private readonly seen = new Map<string, Seen>();
  private readonly counts: Record<'line' | 'before' | 'ind', Map<number, number>> = { line: new Map(), before: new Map(), ind: new Map() };
  private near = new Map<string, string>();
  styles: Style[] = [];

  /** Reads the looks of a piece of the body, or of a note. */
  read(xml: string, note: boolean): void {
    for (const p of paragraphs(xml)) {
      if (p.table && !p.verse) continue; // (a ruled table's cells keep theirs)
      const count = { letters: 0 }, look = lookOf(p.ppr, p.rest, count); if (!look) continue;
      const add = (m: Map<number, number>, v: string) => { m.set(+v, (m.get(+v) ?? 0) + 1); };
      if (look.line.endsWith('|auto')) add(this.counts.line, look.line.split('|')[0]);
      add(this.counts.before, look.before); for (const v of [look.start, look.end, look.first]) if (+v) add(this.counts.ind, v);
      const kind = kindOf(p.ppr, note, p.verse), k = kind + JSON.stringify(look);
      const s = this.seen.get(k); if (s) { s.n++; s.letters += count.letters; } else this.seen.set(k, { look, kind, n: 1, letters: count.letters });
    }
  }

  /** The styles: for each kind of paragraph the looks many share. */
  find(): void {
    // A measure's last hair: a value beside one far more used is that one. (What a line's spacing was typed as is told by the page's
    // lines, before: see pageSetup. A hundredth more on each of them is half a line on a page. And indents are settled before too: a
    // paragraph's lines are reckoned by them.)
    const snap = (what: 'line' | 'before' | 'ind', m: Map<number, number>, by: number) => {
      const top = [...m].sort((a, b) => b[1] - a[1]); const to = new Map<number, number>();
      for (const [v, n] of top) { if (to.has(v)) continue; to.set(v, v); for (const [w, k] of m) if (!to.has(w) && w && Math.abs(w - v) <= by && k <= n) to.set(w, v); }
      for (const [v, w] of to) this.near.set(`${what}${v}`, String(w));
    };
    snap('line', this.counts.line, 1);
    snap('before', this.counts.before, 3); snap('ind', this.counts.ind, 1);
    const kinds = new Map<Kind, Seen[]>();
    for (const s of this.seen.values()) { const x = { ...s, look: this.snapped(s.look) }; const l = kinds.get(x.kind); if (l) l.push(x); else kinds.set(x.kind, [x]); }
    const used = { first: 0, start: 0, none: 0 };
    for (const [kind, all] of kinds) {
      const total = all.reduce((n, s) => n + s.n, 0);
      const groups = new Map<string, Seen[]>();
      const keys = ['jc', 'start', 'end', 'first', 'fonts', 'sz', ...(kind === 'text' ? [] : ['b'])] as (keyof Look)[];
      for (const s of all) { const k = keys.map((x) => s.look[x]).join('\n'); const g = groups.get(k); if (g) g.push(s); else groups.set(k, [s]); }
      const size = (g: Seen[]) => g.reduce((n, s) => n + s.n, 0);
      const ranked = [...groups.values()].sort((a, b) => size(b) - size(a));
      // (The text's own look, which a heading's next paragraph takes, is the one most of its letters have, however few and long its paragraphs are.)
      if (kind === 'text') { const read = (g: Seen[]) => g.reduce((n, s) => n + s.letters, 0), main = ranked.reduce((a, b) => (read(b) > read(a) ? b : a)); ranked.splice(ranked.indexOf(main), 1); ranked.unshift(main); }
      const most = (g: Seen[], k: keyof Look) => { const m = new Map<string, number>(); for (const s of g) m.set(s.look[k], (m.get(s.look[k]) ?? 0) + s.n); return [...m].sort((a, b) => b[1] - a[1])[0][0]; };
      let named = 0;
      for (const g of ranked) {
        if (kind === 'verse' && g[0].look.jc === 'center') continue; // (the verse's number, between its halves)
        const n = size(g); if (named && (n < 3 || n < total * 0.02)) break;
        const look = Object.fromEntries([...P_KEYS, ...R_KEYS].map((k) => [k, most(g, k)])) as Look;
        // (A verse's or a page's own room over it is not its style's.)
        if (kind === 'verse') look.before = '0';
        let name: [string, string] | undefined;
        if (kind === 'text') {
          const how = +look.first > 0 && +look.start === 0 ? 'first' : +look.start !== 0 ? 'start' : 'none';
          name = TEXT_NAMES[how][used[how]]; if (name) used[how]++;
        } else name = NAMES[kind]![named];
        if (!name) { if (kind === 'text' && named < 8) continue; break; }
        named++; this.styles.push({ id: name[0], name: name[1], kind, look });
      }
    }
  }

  private snapped(l: Look): Look {
    const [v, rule] = l.line.split('|'); const ind = (x: string) => this.near.get(`ind${x}`) ?? x;
    return { ...l, line: rule === 'auto' ? `${this.near.get(`line${v}`) ?? v}|auto` : l.line, before: this.near.get(`before${l.before}`) ?? l.before, start: ind(l.start), end: ind(l.end), first: ind(l.first) };
  }

  /** A piece with its paragraphs in their styles. */
  write(xml: string, note: boolean): string {
    let out = '', at = 0;
    for (const p of paragraphs(xml)) {
      if (p.table && !p.verse) continue;
      const raw = lookOf(p.ppr, p.rest); if (!raw) continue;
      const kind = kindOf(p.ppr, note, p.verse), look = this.snapped(raw);
      const far = (s: Style) => Object.entries(WEIGHT).reduce((n, [k, w]) => n + (look[k as keyof Look] === s.look[k as keyof Look] ? 0 : w!), 0);
      const style = this.styles.filter((s) => s.kind === kind).sort((a, b) => far(a) - far(b))[0]; if (!style) continue;
      const s = style.look;
      let q = `<w:pStyle w:val="${style.id}"/>`;
      for (const x of ['<w:keepLines/>', '<w:pageBreakBefore/>']) if (p.ppr.includes(x)) q += x;
      if (look.wc !== s.wc) q += look.wc === '1' ? '<w:widowControl/>' : '<w:widowControl w:val="false"/>';
      const keep = (re: RegExp) => { q += re.exec(p.ppr)?.[0] ?? ''; };
      keep(/<w:numPr>[\s\S]*?<\/w:numPr>/); keep(/<w:pBdr>[\s\S]*?<\/w:pBdr>/); keep(/<w:tabs>[\s\S]*?<\/w:tabs>/);
      if (look.bidi !== s.bidi) q += look.bidi === '1' ? '<w:bidi/>' : '<w:bidi w:val="false"/>';
      const sp = `${look.after !== s.after ? ` w:after="${look.after}"` : ''}${look.before !== s.before ? ` w:before="${look.before}"` : ''}${look.line !== s.line ? ` w:line="${look.line.split('|')[0]}" w:lineRule="${look.line.split('|')[1]}"` : ''}`;
      if (sp) q += `<w:spacing${sp}/>`;
      // (A list's item that says no indents has its level's.)
      if (!(p.ppr.includes('<w:numPr>') && !p.ppr.includes('<w:ind '))) {
        // (One that says any says all: between it and its style stands its level, whose indents are neither's.)
        const all = p.ppr.includes('<w:numPr>');
        const ind = `${all || look.start !== s.start ? ` w:start="${look.start}"` : ''}${all || look.end !== s.end ? ` w:end="${look.end}"` : ''}${all || look.first !== s.first ? (+look.first < 0 ? ` w:hanging="${-+look.first}"` : ` w:firstLine="${look.first}"`) : ''}`;
        if (ind) q += `<w:ind${ind}/>`;
      }
      if (look.jc !== s.jc) q += `<w:jc w:val="${look.jc}"/>`;
      const mark = /<w:rPr>[\s\S]*?<\/w:rPr>$/.exec(p.ppr)?.[0] ?? '';
      const own = (r: string) => r.replace(/<w:rPr>((?:(?!<\/w:rPr>)[\s\S])*)<\/w:rPr>/g, (_m, x: string) => { const y = this.runOwn(x, s); return y ? `<w:rPr>${y}</w:rPr>` : ''; });
      out += `${xml.slice(at, p.from)}<w:p><w:pPr>${q}${own(mark)}</w:pPr>${own(p.rest)}</w:p>`; at = p.to;
    }
    return at ? out + xml.slice(at) : xml;
  }

  /** What a run's properties say that its paragraph's style does not. */
  private runOwn(x: string, s: Look): string {
    const r = runLook(x); if (!r.fonts) return x;
    let own = r.fonts === s.fonts ? '' : r.fonts;
    if (r.b !== s.b) own += r.b === '1' ? '<w:b/><w:bCs/>' : '<w:b w:val="false"/><w:bCs w:val="false"/>';
    if (r.i !== s.i) own += r.i === '1' ? '<w:i/><w:iCs/>' : '<w:i w:val="false"/><w:iCs w:val="false"/>';
    const color = r.color === s.color ? '' : `<w:color w:val="${r.color}"/>`, sz = r.sz === s.sz ? '' : `<w:sz w:val="${r.sz}"/><w:szCs w:val="${r.sz}"/>`;
    // (Each where it stood: the schema has an order.)
    const rest = x.replace(RUN_LOOK, (m) => (m.startsWith('<w:color') ? '\u0001' : m.startsWith('<w:sz ') ? '\u0002' : ''));
    const at = /^(?:<w:rStyle [^>]*\/>)?/.exec(rest)![0].length;
    let y = rest.slice(0, at) + own + rest.slice(at);
    y = y.includes('\u0001') ? y.replace('\u0001', color) : color ? y.replace(/(?=<w:(?:spacing|w|kern|position|highlight|u|shd|vertAlign|rtl|lang)[ /]|<w14:)|\u0002|$/, (m) => color + m) : y;
    return y.includes('\u0002') ? y.replace('\u0002', sz) : y;
  }

  /** The styles for styles.xml, by their id: what goes in w:pPr (after keepNext and the like, before the outline's level) and
   *  in w:rPr. */
  xml(): Map<string, { name: string; ppr: string; rpr: string; next?: string }> {
    const main = this.styles.find((s) => s.kind === 'text')?.id;
    return new Map(this.styles.map((s) => {
      const l = s.look, [line, rule] = l.line.split('|');
      return [s.id, {
        name: s.name, next: /^(?:Title|Heading)/.test(s.id) ? main : undefined,
        ppr: `${l.wc === '0' ? '<w:widowControl w:val="false"/>' : ''}${l.bidi === '1' ? '<w:bidi/>' : ''}<w:spacing w:before="${l.before}" w:after="${l.after}" w:line="${line}" w:lineRule="${rule}"/>${+l.start || +l.end || +l.first ? `<w:ind w:start="${l.start}" w:end="${l.end}" ${+l.first < 0 ? `w:hanging="${-+l.first}"` : `w:firstLine="${l.first}"`}/>` : ''}<w:jc w:val="${l.jc}"/>`,
        rpr: `${l.fonts}${l.b === '1' ? '<w:b/><w:bCs/>' : ''}${l.color === 'auto' ? '' : `<w:color w:val="${l.color}"/>`}<w:sz w:val="${l.sz}"/><w:szCs w:val="${l.sz}"/>`,
      }] as const;
    }));
  }
}
