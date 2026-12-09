// Family names made comparable, so «Foo-Bold», «foo bold» and «FooBold» meet as one family: case, spaces, dashes and
// underscores, a vertical «@», marks and trailing style words (weights, slants) set aside. Suffixes that name a
// different cut — «MT», «Std», «Pro», «LT», a width such as «Condensed» — are kept: «Foo Pro» is not «Foo».

/** Trailing words that only name a face of the family. */
const STYLE = new Set(['regular', 'normal', 'book', 'roman', 'plain', 'bold', 'italic', 'oblique', 'slanted', 'light', 'thin', 'hairline', 'medium', 'heavy', 'black', 'semibold', 'demibold', 'extrabold', 'ultrabold', 'extralight', 'ultralight', 'semilight', 'extrablack', 'ultrablack', 'bolditalic', 'lightitalic', 'mediumitalic', 'blackitalic', 'it', 'bd', 'rg']);
/** Words that only qualify a style word before them («Extra Bold»). */
const QUALIFIER = new Set(['extra', 'ultra', 'semi', 'demi', 'super']);

/** The words of a name: split at spaces, dashes, underscores, dots and lower→upper case changes. */
function words(s: string): string[] {
  return s.trim().replace(/^@/, '').normalize('NFKD').replace(/\p{M}+/gu, '')
    .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').replace(/[\s\-_.,]+/g, ' ').trim().toLowerCase()
    .split(' ').map((w) => w.replace(/[^\p{L}\p{N}]+/gu, '')).filter(Boolean);
}
/** A family name as compared ('' for a name with no letters or digits — it never matches). */
export function normFamily(name: string): string {
  const w = words(name);
  let styled = false;
  while (w.length > 1) {
    const last = w[w.length - 1];
    if (STYLE.has(last) || /^[1-9]00$/.test(last) || /^w[1-9]$/.test(last)) { w.pop(); styled = true; continue; }
    if (styled && QUALIFIER.has(last)) { w.pop(); continue; }
    break;
  }
  return w.join('');
}
/** Whether two names are the same family once normalised. */
export const sameFamily = (a: string, b: string): boolean => { const x = normFamily(a); return !!x && x === normFamily(b); };

/** The families a subtitle names that the app cannot supply (its stored fonts, the user's fonts folder, a computer's
 *  installed fonts), each once (by its normalised name), as the subtitle writes them. */
export async function missingFor(ass: string): Promise<string[]> {
  const F = await import('../fonts');
  const have = await F.availableFor(ass);
  for (const u of Object.values(have)) try { URL.revokeObjectURL(u); } catch { /* not one */ }
  const seen = new Set<string>(); const out: string[] = [];
  for (const fam of F.fontsUsed(ass)) {
    const n = normFamily(fam); if (!n || seen.has(n)) continue; seen.add(n);
    if (!have[fam.toLowerCase()]) out.push(fam);
  }
  return out;
}
