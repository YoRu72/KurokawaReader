import type { Work } from './types';

const HOUR = 36e5, DAY = 24 * HOUR; type Status = Work['status'];
export const factsAge = (s: Status): number => DAY * (s === 'finished' || s === 'cancelled' ? 90 : s === 'hiatus' ? 30 : s === 'upcoming' ? 4 : 14);
export const listAge = (s: Status, mine: boolean): number => (s === 'finished' || s === 'cancelled' ? (mine ? 30 * DAY : DAY) : !mine ? HOUR : s === 'hiatus' ? 3 * DAY : 12 * HOUR);
export const noneAge = (s: Status, mine: boolean, some: boolean): number => (mine && some ? (s === 'finished' || s === 'cancelled' ? 90 : 30) : 7) * DAY;
