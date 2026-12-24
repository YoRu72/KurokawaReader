// How long what is known of a work holds. A work of the library stands on the device whole — facts, chapters, cover — and
// is drawn from there without asking anybody; only what is older than this is asked for again, behind the page, and at once
// when the reader says so. A work that ended hardly changes any more; one that runs is looked at by the check for new
// chapters anyway (updates.ts), and what that check hears counts as asked.
import type { Work } from './types';

const HOUR = 36e5, DAY = 24 * HOUR; type Status = Work['status'];
/** What the catalogues say of it: its names, story, tags, state. */
export const factsAge = (s: Status): number => DAY * (s === 'finished' || s === 'cancelled' ? 90 : s === 'hiatus' ? 30 : s === 'upcoming' ? 4 : 14);
/** What the extensions that have it list. `mine`: a work of the library. */
export const listAge = (s: Status, mine: boolean): number => (s === 'finished' || s === 'cancelled' ? (mine ? 30 * DAY : DAY) : !mine ? HOUR : s === 'hiatus' ? 3 * DAY : 12 * HOUR);
/** That an extension does not have it. (With somebody who has it, the others can wait.) */
export const noneAge = (s: Status, mine: boolean, some: boolean): number => (mine && some ? (s === 'finished' || s === 'cancelled' ? 90 : 30) : 7) * DAY;
