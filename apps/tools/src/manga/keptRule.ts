// The rule for everything the device keeps of works only to have it at once (catalogue.ts kept, keptRows.ts).
// Written down: never less than what stood there before; and of a work that is never shown only that it is one, by its
// numbers, so that nobody has to be asked again before it is barred. Read back: as it would be if it were asked for today.
// An extension that is not there any more has said nothing, and one that is for adults by now was for adults then.
import type { EngineSource } from './engine';
import { isNever } from './policy';
import { forAdults } from './rated';
import { gradeOf, GRADES, markedAs } from './sourceMarks';
import type { WorkFacts } from './types';

/* ---------- what is written ---------- */
const blank = (v: unknown): boolean => v === undefined || v === null || v === '' || v === 'unknown' || (Array.isArray(v) && !v.length);
/** The new answer, and in its gaps what was said before: a site that is half down has taken nothing back. */
export function fuller<T extends object>(now: T, was: T): T { const out = { ...now }; for (const k of Object.keys(was) as (keyof T)[]) if (blank(out[k]) && !blank(was[k])) out[k] = was[k]; return out; }
/** All that stays of an entry that is never shown. */
export const verdictOf = (f: Pick<WorkFacts, 'from' | 'at' | 'ids'>): WorkFacts => ({ from: f.from, at: f.at, ids: f.ids, titles: [], authors: [], synopses: [], adult: true, rating: 'explicit', young: 'never' });
export const isVerdict = (f: Pick<WorkFacts, 'titles' | 'young'>): boolean => f.young === 'never' && !f.titles.length;
/** An entry as it may be written down. */
export const factsKept = (f: WorkFacts): WorkFacts => (isVerdict(f) || !isNever(f) ? f : verdictOf(f));

/* ---------- what is read back ---------- */
/** The extension a record speaks of, for whom it is by the stricter of what was said then and what is known now. Null: it is
 *  not there any more. (Before the engine has told, by what it said the last time.) */
export function sourceNow<S extends Pick<EngineSource, 'id' | 'warning'>>(s: S): S | null {
  const m = markedAs(s.id); if (m === 'gone') return null; return m && gradeOf(m.warning) > gradeOf(s.warning) ? { ...s, warning: m.warning } : s;
}
/** It was for adults, or had both, when it said this, and is not by now: whether the work itself is, only it can say, so it is
 *  asked again before its age, and until then the stricter word counts. */
export const milder = (s: Pick<EngineSource, 'id' | 'warning'>): boolean => { const m = markedAs(s.id); return !!m && m !== 'gone' && gradeOf(m.warning) < gradeOf(s.warning); };
/** What it said of a work, from the time when it was still for everybody (facts.ts sourceFacts: of its page itself this is
 *  read anew). That it called something harmless then says nothing of a source that has both. */
export function restated(f: WorkFacts, w: EngineSource['warning']): WorkFacts {
  if (w === GRADES[0]) return f; if (w === GRADES[2]) return { ...f, adultSite: true, ...(f.ref ? { ref: { ...f.ref, adult: true } } : {}) };
  return forAdults(f.rating) || f.adultSite ? f : { ...f, rating: undefined, ...(f.ref ? { ref: { ...f.ref, mixed: true } } : {}) };
}
