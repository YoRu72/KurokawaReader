// The families a subtitle names that this device cannot draw: the only ones ever asked of a source.
import { normFamily } from '../../../../../shared/font-ts/normalise';

/** The families a subtitle names that the app cannot supply (its stored fonts, the user's fonts folder, a computer's
 *  installed fonts), each once (by its normalised name), as the subtitle writes them. */
export async function missingFor(ass: string): Promise<string[]> {
  const F = await import('../fonts');
  const have = await F.availableFor(ass);
  for (const u of Object.values(have)) try { URL.revokeObjectURL(u); } catch { /* not one */ }
  // (Fonts embedded in the subtitle itself — its [Fonts] part — are there: never asked of a source.)
  const own = new Set((await import('../assFonts')).assSectionFonts(ass).flatMap((f) => F.familyNames(f.bytes)).map(normFamily));
  const seen = new Set<string>(); const out: string[] = [];
  for (const fam of F.fontsUsed(ass)) {
    const n = normFamily(fam); if (!n || seen.has(n)) continue; seen.add(n);
    if (!have[fam.toLowerCase()] && !own.has(n)) out.push(fam);
  }
  return out;
}
