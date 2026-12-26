import { mayShow, type Asked, type Place } from './policy';

export const mayKeep = (w: Asked, place: Place = 'library'): boolean => mayShow({ ...w, mine: true }, place);
