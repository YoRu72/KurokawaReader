// What a tagged PDF says its text is. Word («Save as PDF»), and the other Office programs, write the document's
// structure into the file: every piece of text stands in a numbered marked content (its MCID), and a tree says
// which paragraph, heading, footnote, list item or table cell each number belongs to — one element for a paragraph
// or a note even when a page break cuts it. PDF → DOCX reads its paragraphs and notes from there instead of guessing
// them from where the lines stand (the guessing stays, for a page with no tags or with tags that miss its text).
// What the tree does not tell: alignment, sizes, a list's marks, which raised number names which note.

/** What one piece of text is. `el` names the block it belongs to (a paragraph, a heading, a list item's own
 *  paragraph): the same name on every page the block runs over. */
export type Tag = {
  el: string; role: string;
  /** Its place in the page's reading order. */
  order: number;
  /** A heading's level: 0 the title, else 1–6. */
  head?: number;
  /** The footnote or endnote it stands in; `end`: an endnote, by the file's word; `lbl`: its paragraph begins with the note's
   *  mark, an element of its own. */
  note?: string; end?: boolean; lbl?: boolean;
  /** The table cell it stands in: its table, its row, the cell's place in the row and how many the row has. */
  cell?: { table: string; row: string; at: number; of: number };
  /** The list item it stands in. */
  item?: { list: string; li: string; depth: number };
  toc?: boolean;
  /** The file's own text for it (/ActualText), or a picture's description. */
  alt?: string;
};
/** A page's marked contents by their number. */
export type PageTags = Map<number, Tag>;

type Node = { role?: string; krS?: string; krId?: string; krOffice?: boolean; alt?: string; type?: string; id?: string; children?: Node[] };
type Ctx = Omit<Tag, 'order'> & { li?: { id: string; body?: string }; mark?: { id?: string; done?: boolean } };

/** The page's tags, or null when the file has none that can be relied on: only Office's are read — known by the
 *  names their role map always has — whose exports tag every paragraph as the document has it. */
export async function readTags(page: { getStructTree(): Promise<unknown>; pageNumber: number }): Promise<PageTags | null> {
  let root: Node | null = null;
  try { root = await page.getStructTree() as Node | null; } catch { return null; }
  return root?.krOffice ? tagsOf(root, `p${page.pageNumber}`) : null;
}

export function tagsOf(root: Node, page: string): PageTags | null {
  const out: PageTags = new Map(); let n = 0, anon = 0;
  const idOf = (e: Node) => e.krId ?? `${page}:${++anon}`;
  const walk = (e: Node, c: Ctx): void => {
    const role = e.role ?? '';
    let x = c;
    const head = e.krS === 'Title' ? 0 : /^H[1-6]$/.test(role) ? +role[1] : role === 'H' ? 1 : undefined;
    if (head !== undefined) x = { ...c, el: idOf(e), role, head };
    else if (role === 'Note' || e.krS === 'Endnote') x = { ...c, el: idOf(e), role, note: '', head: undefined, cell: undefined, item: undefined, li: undefined, ...(e.krS === 'Endnote' ? { end: true } : {}), mark: {} };
    else if (role === 'L') { const id = idOf(e); x = { ...c, item: { list: id, li: '', depth: (c.item?.depth ?? 0) + 1 }, li: undefined }; }
    else if (role === 'LI') { const id = idOf(e); x = { ...c, el: id, role, item: { list: c.item?.list ?? id, li: id, depth: c.item?.depth ?? 1 }, li: { id } }; }
    // (An item's mark, its body and the body's first paragraph are one paragraph of the document.)
    else if ((role === 'LBody' || role === 'Lbl') && c.li) x = { ...c, el: c.li.id, role: 'LI' };
    // (So are a note's mark, where it is an element of its own, and the paragraph after it.)
    else if (role === 'Lbl' && c.mark && !c.li) { c.mark.id = c.el; x = { ...c, lbl: true }; }
    else if (role === 'TOCI') x = { ...c, el: idOf(e), role, toc: true };
    else if (role === 'TD' || role === 'TH') x = { ...c, el: idOf(e), role };
    else if (/^(P|Caption|BlockQuote|Quote|Code|Formula|BibEntry)$/.test(role) && !c.toc) {
      const id = idOf(e);
      if (c.li && (c.li.body ??= id) === id) x = { ...c, el: c.li.id, role: 'LI' };
      else if (c.mark?.id && !c.mark.done) { c.mark.done = true; x = { ...c, el: c.mark.id, role }; } else x = { ...c, el: id, role, head: undefined };
    }
    if (x.note === '') x = { ...x, note: x.el };
    if (e.alt !== undefined) x = { ...x, alt: e.alt };
    const kids = e.children ?? [];
    if (role === 'Table') {
      const table = idOf(e);
      const rows = kids.flatMap((k) => (/^T(Head|Body|Foot)$/.test(k.role ?? '') ? k.children ?? [] : [k])).filter((k) => k.role === 'TR');
      for (const r of rows) {
        const row = idOf(r); const cells = (r.children ?? []).filter((k) => k.role === 'TD' || k.role === 'TH');
        cells.forEach((k, at) => walk(k, { ...x, item: undefined, li: undefined, cell: { table, row, at, of: cells.length } }));
        // (Text the row holds outside its cells — a few files have some — is the row's.)
        for (const k of r.children ?? []) if (!cells.includes(k)) walk(k, { ...x, el: row, role: 'TR' });
      }
      return;
    }
    for (const k of kids) {
      if (k.type) { const m = /_mc(\d+)$/.exec(k.id ?? ''); if (m && x.el) { const { li: _li, mark: _mark, ...tag } = x; out.set(+m[1], { ...tag, order: n++ }); } }
      else walk(k, x);
    }
  };
  walk(root, { el: '', role: '' });
  return out.size ? out : null;
}
