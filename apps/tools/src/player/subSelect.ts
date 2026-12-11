// (PLY2) The subtitles on screen as a list of slots — the engine's two (mpv's sid and secondary-sid, or the page's
// track and its second line): the first the main subtitle, the second the second subtitle (S9, secondSub.ts).
export interface Slot { k: 'mpv' | 'page'; id: number | string }
export const sameSlot = (a: Slot | undefined, b: Slot | undefined): boolean => !!a && !!b && a.k === b.k && a.id === b.id;
