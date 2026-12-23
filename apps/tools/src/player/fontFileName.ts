/** A name (a font family's, a file's) as a file name every tool takes: other letters are marked by a sum of the whole
 *  name, so two Arabic or Japanese names do not both end as «_», one file written over the other. */
export function fontFileName(name: string): string {
  const plain = name.replace(/[^\w.-]+/g, '_'); if (/^[\x20-\x7e]*$/.test(name)) return plain;
  let h = 0x811c9dc5; for (const c of name) h = Math.imul(h ^ c.codePointAt(0)!, 0x01000193) >>> 0;
  const dot = plain.lastIndexOf('.'); const cut = dot > 0 ? dot : plain.length; return `${plain.slice(0, cut)}-${h.toString(16)}${plain.slice(cut)}`;
}
