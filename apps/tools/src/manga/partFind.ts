// The other parts of a work at one extension: a site that has every part as an entry of its own seldom ties them together,
// so what the catalogue lists and is not there yet is looked for by its own name, and the whole's name shows what came out
// since. Used by the chapters of a work (chapterFeed.ts) and by the check for new ones (partNews.ts). Asks through what it
// is given; decides nothing (works.ts does).
import { langTag } from './lang';
import { englishOf, type PartsKnown } from './partPlace';
import { partKey, type Part } from './parts';
import { normTitle, scriptOf, type Script } from './titles';

const SCRIPT: Record<string, Script> = { ja: 'cjk', zh: 'cjk', ko: 'hangul', ru: 'cyrillic', uk: 'cyrillic', ar: 'arabic' };
/** What a site in this language most likely calls it. */
export function partNameFor(p: Pick<Part, 'names'>, lang: string): string | undefined { const s = SCRIPT[langTag(lang).split('-')[0]]; return (s ? p.names.find((x) => scriptOf(x) === s) : /^en\b/i.test(lang) ? englishOf(p) : undefined) ?? p.names[0]; }
/** Whether the whole goes by the name of its first part, as what began as one booklet mostly does. */
export const firstIsWhole = (of: PartsKnown): boolean => { const whole = new Set(of.names.map(partKey)); return of.parts.length > 1 && of.parts[0].names.some((x) => whole.has(partKey(x))); };
/** The names to look by, in order: of the parts that are missing, each once. (Two letters find everything and nothing.) */
export function partQueries(of: PartsKnown, has: ReadonlySet<number>, lang: string, most: number): string[] {
  const seen = new Set(of.names.map(normTitle)), out: string[] = []; for (const p of of.parts) { const q = has.has(p.n) ? undefined : partNameFor(p, lang), k = q ? normTitle(q) : ''; if (!q || k.length < 3 || seen.has(k)) continue; seen.add(k); out.push(q); if (out.length >= most) break; } return out;
}
/** A few side by side, the answers in the order of what was asked; what goes wrong is in its place. `stop`: the rest is not asked. */
export async function few<T, R>(list: readonly T[], most: number, f: (x: T) => Promise<R>, stop: (e: unknown) => boolean = () => false): Promise<({ ok: R } | { error: unknown } | null)[]> {
  const out: ({ ok: R } | { error: unknown } | null)[] = list.map(() => null); let i = 0, over = false;
  await Promise.all(Array.from({ length: Math.min(most, list.length) }, async () => { while (i < list.length && !over) { const k = i++; try { out[k] = { ok: await f(list[k]) }; } catch (error) { out[k] = { error }; if (stop(error)) over = true; } } })); return out;
}
