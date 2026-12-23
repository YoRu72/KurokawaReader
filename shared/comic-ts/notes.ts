// A passing note («Added 3 files») never lies on a reader's controls: it stands above whatever it would cover, and goes
// down again when the bars leave. For the manga reader (Tools) and the comic viewer (Reader); no imports.
export interface Box { top: number; bottom: number; left: number; right: number }
/** Air between the note and what is under it. */
export const GAP = 12;
/** How far down the note's lower edge may be; null: it is in nobody's way where it is. (A thing with no room above it, a
 *  panel as high as the screen, cannot be kept clear of so.) */
export function clearOf(note: Box, things: readonly Box[], gap = GAP): number | null {
  const tall = note.bottom - note.top, all = things.filter((x) => x.top - gap - tall >= 8); let bottom = note.bottom;
  for (let i = 0; i <= all.length; i++) {
    const t = all.find((x) => x.left < note.right && x.right > note.left && x.top - gap < bottom && x.bottom + gap > bottom - tall);
    if (!t) return bottom === note.bottom ? null : bottom; bottom = t.top - gap;
  }
  return null;
}
const shown = (e: HTMLElement): boolean => { if (e.hidden || !e.getClientRects().length) return false; const s = getComputedStyle(e); return s.visibility !== 'hidden' && s.display !== 'none'; };
/** Where it is laid, not where its coming in (a transform) has it now. */
const laid = (e: HTMLElement): Box => { const r = e.getBoundingClientRect(); return { top: e.offsetTop, bottom: e.offsetTop + e.offsetHeight, left: r.left, right: r.right }; };
/** Keeps one note clear of `things` for as long as it shows; bars that come or go move it. `null` from `things`: it is
 *  placed by somebody else now. */
export function standClear(note: HTMLElement, things: () => readonly HTMLElement[] | null, shows: () => boolean = () => note.isConnected): () => void {
  let own = note.style.bottom, mine = own; const put = (v: string): void => { if (note.style.bottom !== v) note.style.bottom = v; };
  const place = (): void => {
    const all = things(); if (!all) return; if (note.style.bottom !== mine) own = note.style.bottom; put(own);   // (measured where it would be by itself)
    const to = clearOf(laid(note), all.filter((x) => x !== note && !note.contains(x) && shown(x)).map((x) => x.getBoundingClientRect())); put(mine = to === null ? own : `${Math.round(innerHeight - to)}px`);
  };
  const end = (): void => { clearInterval(tick); if (note.style.bottom === mine) put(own); }; const tick = window.setInterval(() => { if (shows()) place(); else end(); }, 120); place(); return end;
}
/** Every note that comes up on the page, whoever says it, until the returned function is called. */
export function watchNotes(which: string, things: () => readonly HTMLElement[] | null): () => void {
  const mine = new Map<Element, () => void>(); const take = (n: Node): void => { if (n instanceof HTMLElement && n.matches(which) && !mine.has(n)) mine.set(n, standClear(n, things)); };
  const seen = new MutationObserver((list) => { for (const m of list) { m.addedNodes.forEach(take); m.removedNodes.forEach((n) => mine.delete(n as Element)); } }); seen.observe(document.body, { childList: true });
  document.body.querySelectorAll(`:scope > :is(${which})`).forEach(take); return () => { seen.disconnect(); for (const end of mine.values()) end(); mine.clear(); };
}
