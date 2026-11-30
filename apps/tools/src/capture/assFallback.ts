// Capture — Arabic lines whose font is not here drawn in the app's Uthman Taha Naskh (pure text work on an ASS
// file): a style whose font is missing and that some Arabic line uses gets that family; a line's own \fn naming a
// missing font, on an Arabic line, too. Every other line, and every font that is here, is left as it is.
export const UTHMAN_FAMILY = 'KFGQPC Uthman Taha Naskh';
const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

/** The ASS with Arabic text in missing fonts given `family`. `have`: the families available (any case). */
export function assArabicFallback(ass: string, have: Iterable<string>, family = UTHMAN_FAMILY): { ass: string; changed: string[] } {
  const hv = new Set([...have].map((x) => x.toLowerCase().trim())); hv.add(family.toLowerCase());
  const missing = (f: string) => !!f && !hv.has(f.replace(/^@/, '').trim().toLowerCase());
  const lines = ass.split(/\r?\n/); let sFmt: string[] = []; let dFmt: string[] = [];
  const arabicStyles = new Set<string>();
  for (const l of lines) {
    if (/^Format:/i.test(l) && /Fontname/i.test(l)) sFmt = l.slice(7).split(',').map((x) => x.trim().toLowerCase());
    else if (/^Format:/i.test(l) && /Text/i.test(l)) dFmt = l.slice(7).split(',').map((x) => x.trim().toLowerCase());
    else if (/^Dialogue:/i.test(l)) { const p = l.slice(9).split(','); const si = dFmt.indexOf('style'), ti = dFmt.indexOf('text'); const text = p.slice(ti >= 0 ? ti : 9).join(','); if (ARABIC.test(text.replace(/\{[^}]*\}/g, ''))) arabicStyles.add((p[si >= 0 ? si : 3] ?? '').trim().toLowerCase()); }
  }
  const changed = new Set<string>();
  const out = lines.map((l) => {
    if (/^Style:/i.test(l)) {
      const p = l.slice(6).split(','); const name = p[0].trim().toLowerCase(); const fi = sFmt.indexOf('fontname'); const at = fi >= 0 ? fi : 1; const f = (p[at] ?? '').trim();
      if (arabicStyles.has(name) && missing(f)) { changed.add(f); p[at] = (p[at].startsWith(' ') ? ' ' : '') + family; return 'Style:' + p.join(','); }
      return l;
    }
    if (/^Dialogue:/i.test(l) && /\\fn/.test(l)) {
      const p = l.slice(9).split(','); const ti = dFmt.indexOf('text'); const at = ti >= 0 ? ti : 9; const head = p.slice(0, at).join(','); const text = p.slice(at).join(',');
      if (!ARABIC.test(text.replace(/\{[^}]*\}/g, ''))) return l;
      const fixed = text.replace(/\\fn([^\\}]*)/g, (m, f: string) => (missing(f.trim()) ? (changed.add(f.trim()), `\\fn${family}`) : m));
      return `Dialogue:${head},${fixed}`;
    }
    return l;
  });
  return { ass: out.join('\n'), changed: [...changed] };
}
/** Whether a style's font is asked for by name at all (for telling the user which fonts were replaced). */
export const hasArabic = (s: string): boolean => ARABIC.test(s);
