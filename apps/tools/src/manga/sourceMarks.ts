import type { EngineSource } from './engine';

export type Mark = Pick<EngineSource, 'id' | 'lang' | 'warning' | 'ownServer' | 'supported'>;
export const GRADES = ['safe', 'mixed', 'adult'] as const; export const gradeOf = (w: EngineSource['warning'] | undefined): number => GRADES.indexOf(w ?? 'safe');
type Row = [lang: string, grade: number, bits: number]; const OWN = 1, LAME = 2, GONE = 4;
const KEY = 'kt.manga.extMarks', MAX = 400;
let told: Map<string, EngineSource> | null = null, book: Record<string, Row> | null = null; const ears = new Set<() => void>(), owed = new Set<string>();
const load = (): Record<string, Row> => { if (!book) { book = {}; try { const j: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}'); if (j && typeof j === 'object') for (const [id, r] of Object.entries(j)) if (Array.isArray(r) && GRADES[r[1] as number]) book[id] = r as Row; } catch { } } return book; };
const save = (): void => { try { localStorage.setItem(KEY, JSON.stringify(load())); } catch { } };
const rowOf = (s: EngineSource | undefined, had?: Row): Row => (s ? [s.lang, gradeOf(s.warning), (s.ownServer ? OWN : 0) | (s.supported ? 0 : LAME)] : [had?.[0] ?? '', had?.[1] ?? 0, (had?.[2] ?? 0) | GONE]);

export function sourcesTold(list: readonly EngineSource[]): void {
  if (!list.length && !told) return; told = new Map(list.map((s) => [s.id, s])); const b = load(); let news = false;
  for (const [id, had] of Object.entries(b)) { const now = rowOf(told.get(id), had); if (now.join() !== had.join()) { b[id] = now; news = true; } }
  const lost = [...owed].filter((id) => told!.has(id) && !b[id]); owed.clear(); if (lost.length) rememberSources(lost); else if (news) save(); if (news || lost.length) for (const f of [...ears]) f();
}
export const sourcesKnown = (): boolean => !!told;
export function rememberSources(ids: Iterable<string>): void {
  if (!told) { for (const id of ids) if (!load()[id]) owed.add(id); return; } const b = load(); let news = false; for (const id of new Set(ids)) { const s = told.get(id); if (!s) continue; const now = rowOf(s); if (b[id]?.join() !== now.join()) { delete b[id]; b[id] = now; news = true; } }
  if (!news) return; for (const k of Object.keys(b).slice(0, Math.max(0, Object.keys(b).length - MAX))) delete b[k]; save();
}
export function forgetMarks(ids: readonly string[]): void { const b = load(); let some = false; for (const id of ids) { owed.delete(id); if (b[id]) { delete b[id]; some = true; } } if (some) save(); }
export function markedAs(id: string): Mark | 'gone' | undefined {
  if (told) return told.get(id) ?? 'gone'; const r = load()[id]; return !r ? undefined : r[2] & GONE ? 'gone' : { id, lang: r[0], warning: GRADES[r[1]], ownServer: !!(r[2] & OWN), supported: !(r[2] & LAME) };
}
export function onMarks(f: () => void): () => void { ears.add(f); return () => { ears.delete(f); }; }
