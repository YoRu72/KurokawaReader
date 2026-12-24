// "Back", the same everywhere — one stack every layer registers with. This part is the small register the first
// screen carries; the dispatcher that walks it (Android's back, the in-page arrows, a mouse's back button, Alt+←,
// Esc on a computer) is ui/backnav.ts, loaded once the app has started.
//
// THE RULE OF BACK, in this order; each press takes one step, and no screen has another way of its own:
//   1. what is open over the page, the newest first: a sheet or a menu, then a dialog, a viewer, an editor, a panel;
//      the player gives up its full screen, then its open panel, then itself (its controls never eat a press);
//   2. a selection;  3. a search or a filter;
//   4. a place inside the page that is not in the address (a tab of the page, a folder of a pane) — only as deep as
//      the reader went down in it, never above where the page was opened;
//   5. the history: where the link that opened this place was tapped (router.ts);
//   6. a place opened from nowhere (its tab taken up again, a cold start): what it is a page of, then its tab's top;
//   7. the start tab, the downloads;  8. out of the app, on a second press.
// The computer's ways are the same step: Alt+←, Backspace (outside a field), the mouse's back button, the arrow in the
// page. Escape is steps 1 to 3 only: it closes, and never leaves a page.
export type LayerKind = 'sheet' | 'menu' | 'dialog' | 'overlay' | 'player' | 'fullscreen' | 'editor' | 'selection' | 'search' | 'drill' | 'subpage' | 'view';
export interface Layer {
  kind: LayerKind;
  /** A step back: true when it went back; false lets the next layer take it; 'end': it covers everything and stays (the
   *  first-run steps, «Who is watching?» at the start), so nothing under it moves and the press counts as one to leave. */
  back: () => boolean | 'end';
  /** Whether it is there at all (a view kept out of the page answers false). */
  on?: () => boolean;
  /** A name for the tests and the audit. */
  name?: string;
}
export const layers: Layer[] = [];
/** A layer on the stack; the returned function takes it away (closed, left). */
export function pushLayer(l: Layer): () => void {
  layers.push(l);
  return () => { const i = layers.lastIndexOf(l); if (i >= 0) layers.splice(i, 1); };
}
/** A view's own step back (a place inside it): `fn` returns true when it went back. */
export const onBack = (fn: () => boolean | 'end', kind: LayerKind = 'view', name?: string): (() => void) => pushLayer({ kind, back: fn, name });
