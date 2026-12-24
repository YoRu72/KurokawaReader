// The one place the library asks what may be shown (policy.ts decides): a work of the reader's own is shown whatever is
// always left out elsewhere, and one for adults is not there at all while they are switched off.
import { mayShow, type Asked, type Place } from './policy';

/** (The whole work, not only its mark: its keys, names and sources say who else spoke of it.) */
export const mayKeep = (w: Asked, place: Place = 'library'): boolean => mayShow({ ...w, mine: true }, place);
