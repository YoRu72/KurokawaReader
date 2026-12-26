import type { EngineSource } from './engine';
import { isNever } from './policy';
import { forAdults } from './rated';
import { gradeOf, GRADES, markedAs } from './sourceMarks';
import type { WorkFacts } from './types';

const blank = (v: unknown): boolean => v === undefined || v === null || v === '' || v === 'unknown' || (Array.isArray(v) && !v.length);
export function fuller<T extends object>(now: T, was: T): T { const out = { ...now }; for (const k of Object.keys(was) as (keyof T)[]) if (blank(out[k]) && !blank(was[k])) out[k] = was[k]; return out; }
export const verdictOf = (f: Pick<WorkFacts, 'from' | 'at' | 'ids'>): WorkFacts => ({ from: f.from, at: f.at, ids: f.ids, titles: [], authors: [], synopses: [], adult: true, rating: 'explicit', young: 'never' });
export const isVerdict = (f: Pick<WorkFacts, 'titles' | 'young'>): boolean => f.young === 'never' && !f.titles.length;
export const factsKept = (f: WorkFacts): WorkFacts => (isVerdict(f) || !isNever(f) ? f : verdictOf(f));

export function sourceNow<S extends Pick<EngineSource, 'id' | 'warning'>>(s: S): S | null {
  const m = markedAs(s.id); if (m === 'gone') return null; return m && gradeOf(m.warning) > gradeOf(s.warning) ? { ...s, warning: m.warning } : s;
}
export const milder = (s: Pick<EngineSource, 'id' | 'warning'>): boolean => { const m = markedAs(s.id); return !!m && m !== 'gone' && gradeOf(m.warning) < gradeOf(s.warning); };
export function restated(f: WorkFacts, w: EngineSource['warning']): WorkFacts {
  if (w === GRADES[0]) return f; if (w === GRADES[2]) return { ...f, adultSite: true, ...(f.ref ? { ref: { ...f.ref, adult: true } } : {}) };
  return forAdults(f.rating) || f.adultSite ? f : { ...f, rating: undefined, ...(f.ref ? { ref: { ...f.ref, mixed: true } } : {}) };
}
