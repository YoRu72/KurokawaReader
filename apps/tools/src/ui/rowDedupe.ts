// The home rows without repeats: a title one row shows is not shown again in the rows after it (the page's order is the
// order rows claim titles in), and the hero's titles stay out of the rows below it. A row left too short by that takes
// back titles others hold, so no row ever shrinks under `min` (16) when its catalogue has that many. A ranked row (its
// numerals are its order) keeps its whole list and only claims it.
export const MIN_ROW = 16;
export interface DedupeRow<T> { key: string; items: T[]; /** keep the whole list (a ranked row) */ keep?: boolean }

export function dedupeRows<T>(rows: DedupeRow<T>[], id: (x: T) => string, hero: Iterable<string> = [], o: { min?: number; usable?: (x: T) => boolean } = {}): Map<string, T[]> {
  const min = o.min ?? MIN_ROW; const usable = o.usable ?? (() => true);
  const guarded = new Set(hero); const seen = new Set(guarded); const out = new Map<string, T[]>();
  for (const r of rows) {
    if (r.keep) { const all = r.items.filter(usable); for (const x of all) seen.add(id(x)); out.set(r.key, all); continue; }
    const taken: T[] = []; const mine = new Set<string>();
    const take = (x: T) => { taken.push(x); mine.add(id(x)); };
    for (const x of r.items) { if (!usable(x)) continue; const k = id(x); if (seen.has(k) || mine.has(k)) continue; seen.add(k); take(x); }
    // (Too short: titles other rows hold come back first, the hero's last.)
    for (const pass of [false, true]) for (const x of r.items) { if (taken.length >= min) break; const k = id(x); if (!usable(x) || mine.has(k) || (!pass && guarded.has(k))) continue; take(x); }
    // (Back in the catalogue's own order.)
    const at = new Map(r.items.map((x, i) => [id(x), i])); taken.sort((a, b) => (at.get(id(a)) ?? 0) - (at.get(id(b)) ?? 0));
    out.set(r.key, taken);
  }
  return out;
}
