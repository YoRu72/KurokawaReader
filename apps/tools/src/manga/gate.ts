// The one place the library asks what may be shown (policy.ts decides): a work of the reader's own is shown whatever is
// always left out elsewhere, and one for adults is not there at all while they are switched off.
import { mayShow, type Place } from './policy';
import type { Work } from './types';

export type Shown = Pick<Work, 'adult' | 'origin' | 'format' | 'longStrip' | 'genres'>;
export const mayKeep = (w: Shown, place: Place = 'library'): boolean => mayShow({ adult: w.adult, origin: w.origin, format: w.format, longStrip: w.longStrip, tags: w.genres, mine: true }, place);
