// GIF — opened from elsewhere in the app (the player's Capture sheet, Capture's editor, the gallery): what to open is
// left here and the section shown, which takes it. Light on purpose: the callers load only this.
import { installed } from '../addons';
import { navigate } from '../router';
import type { Line } from './cues';

export interface GifAsk {
  /** One video or moving picture, or still pictures. */ files: string[]; name: string;
  /** The moments wanted, in the video's seconds. */ a?: number; b?: number;
  /** The lines shown with it, when the player had them. */ cues?: Line[];
}
let ask: GifAsk | null = null; const hear = new Set<() => void>();
/** What was asked for, once. */
export function takeGifAsk(): GifAsk | null { const x = ask; ask = null; return x; }
export const onGifAsk = (fn: () => void): (() => void) => { hear.add(fn); return () => hear.delete(fn); };
/** Whether the section is there (its links say what they do; without it they offer it). */
export const gifHere = (): boolean => installed('gif');
/** The GIF editor opened on this; the add-on offered first when it is not here. `leave`: what is in front of it goes,
 *  once it is sure. False: it was not wanted. */
export async function openGif(a: GifAsk, why: string, leave?: () => void): Promise<boolean> {
  if (!installed('gif') && !(await (await import('../addons/need')).needAddon('gif', why))) return false; leave?.(); ask = a; navigate('/gif'); for (const f of [...hear]) f(); return true;
}
