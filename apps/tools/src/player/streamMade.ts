// Which downloads a stream made (an episode watched now, not one the user started): this device's list and the marker the
// download carries from its creation. Small, for the start: the question about them is streamKeep.ts.
import type { Task } from '../engine/types';

const MADE = 'kt.stream.made';
export const readMade = (): string[] => { try { const v = JSON.parse(localStorage.getItem(MADE) ?? '[]') as unknown; return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(-200) : []; } catch { return []; } };
export const writeMade = (ids: string[]): void => { try { localStorage.setItem(MADE, JSON.stringify(ids.slice(-200))); } catch { /* full */ } };
/** Made by a stream only when both say so: this device's list (kept in step by markMade/unmark) and the marker the download carries from the moment it was created. Anything older is never touched. */
export const isMade = (id: string, x?: Task): boolean => readMade().includes(id) && (!x || (x.meta as { streamMade?: boolean } | undefined)?.streamMade === true);
