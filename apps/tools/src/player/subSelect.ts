// (PLY2) The subtitles on screen as a list of slots — the engine's two (mpv's sid and secondary-sid, or the page's
// track and its second line) — and what one tap on a track row does to them, as the reference player's track sheet:
// a row is a check box; tapping a ticked one unticks it (the second moves up when the first goes), tapping another
// fills the free slot, and when every slot is taken the first is replaced. Pure, tested alone.
export interface Slot { k: 'mpv' | 'page'; id: number | string }
export const sameSlot = (a: Slot | undefined, b: Slot | undefined): boolean => !!a && !!b && a.k === b.k && a.id === b.id;
export function toggleSlots(on: Slot[], tap: Slot, max: number): Slot[] {
  const m = Math.max(1, Math.min(2, max)); const cur = on.slice(0, m);
  if (cur.some((x) => sameSlot(x, tap))) return cur.filter((x) => !sameSlot(x, tap));
  if (cur.length < m) return [...cur, tap];
  return [tap, ...cur.slice(1)];
}
