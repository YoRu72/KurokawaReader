import { langTag } from './lang';
import { englishOf, type PartsKnown } from './partPlace';
import { partKey, type Part } from './parts';
import { normTitle, scriptOf, type Script } from './titles';

const SCRIPT: Record<string, Script> = { ja: 'cjk', zh: 'cjk', ko: 'hangul', ru: 'cyrillic', uk: 'cyrillic', ar: 'arabic' };
export function partNameFor(p: Pick<Part, 'names'>, lang: string): string | undefined { const s = SCRIPT[langTag(lang).split('-')[0]]; return (s ? p.names.find((x) => scriptOf(x) === s) : /^en\b/i.test(lang) ? englishOf(p) : undefined) ?? p.names[0]; }
export const firstIsWhole = (of: PartsKnown): boolean => { const whole = new Set(of.names.map(partKey)); return of.parts.length > 1 && of.parts[0].names.some((x) => whole.has(partKey(x))); };
export function partQueries(of: PartsKnown, has: ReadonlySet<number>, lang: string, most: number): string[] {
  const seen = new Set(of.names.map(normTitle)), out: string[] = []; for (const p of of.parts) { const q = has.has(p.n) ? undefined : partNameFor(p, lang), k = q ? normTitle(q) : ''; if (!q || k.length < 3 || seen.has(k)) continue; seen.add(k); out.push(q); if (out.length >= most) break; } return out;
}
export async function few<T, R>(list: readonly T[], most: number, f: (x: T) => Promise<R>, stop: (e: unknown) => boolean = () => false): Promise<({ ok: R } | { error: unknown } | null)[]> {
  const out: ({ ok: R } | { error: unknown } | null)[] = list.map(() => null); let i = 0, over = false;
  await Promise.all(Array.from({ length: Math.min(most, list.length) }, async () => { while (i < list.length && !over) { const k = i++; try { out[k] = { ok: await f(list[k]) }; } catch (error) { out[k] = { error }; if (stop(error)) over = true; } } })); return out;
}
