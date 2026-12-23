// Which kinds of extra information the reader wants (Settings → Anime → Information): all of them until switched off.
import { getSettings } from '../../settings';
export type InfoKind = 'themes' | 'best' | 'local' | 'score';
export const INFO_KINDS: InfoKind[] = ['themes', 'best', 'local', 'score'];
export const infoOn = (k: InfoKind): boolean => { try { return !(getSettings().animeInfoOff ?? []).includes(k); } catch { return true; } };
