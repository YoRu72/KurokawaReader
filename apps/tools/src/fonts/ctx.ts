// What the parts of the Fonts page share: the fonts read, the user's sample line, the faces drawn, the fonts put side by
// side, and the way from one part to another.
import type { Shelf, ShelfFont } from '../player/fontNet/shelf';
import type { FoundFont } from '../player/fontNet/search';
import type { Tried } from '../player/fontNet/tryout';
import type { Family } from './families';
import type { Samples } from './samples';
import type { Faces } from './faces';

export type Tab = 'mine' | 'find' | 'needed';
/** What is opened: a family of the device, or a font tried and not kept. */
export type Subject = { key: string } | { tried: Tried; found?: FoundFont };
/** One of the fonts side by side (four at most). */
export interface Side { id: string; name: string; /** On the device: the file it is drawn from. */ font?: ShelfFont; /** Tried: the CSS family it wears. */ css?: string; scripts: string[] }
export const SIDES = 4;
export interface Ctx {
  root: HTMLElement; signal: AbortSignal; faces: Faces; pc(): boolean;
  shelf(): Shelf | null; families(): Family[]; /** Read again (a font came or went). */ reload(): Promise<void>;
  samples(): Samples; setSamples(s: Samples): void;
  tab(): Tab; go(tab: Tab, o?: { q?: string; asked?: string }): void;
  open(s: Subject | null, from?: HTMLElement): void; opened(): Subject | null;
  sides: Side[]; toggleSide(s: Side): void;
  /** What this device can do with a font of the app's (keepNative.ts), and whether it has a share sheet. */ mode: 'phone' | 'windows' | null; shares: boolean;
  /** Everything on screen drawn again. */ redraw(): void;
}
/** One part of the page. */
export interface Part { el: HTMLElement; draw(): void; /** It came to the front. */ shown?(o?: { q?: string; asked?: string }): void; /** A key on a computer; true: taken. */ key?(e: KeyboardEvent): boolean; dispose?(): void }
