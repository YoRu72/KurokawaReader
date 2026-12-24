// Pages drawn whole each time one of their parts comes (a title opens with a dozen answers on their way: its notes, how
// far it was watched, the episodes' pictures, what is on the disk…). Drawn for each, a slow phone spends its first
// seconds building the same hundred rows again and again. Those that have come by the next frame are drawn together;
// where one drawing is itself long, the next is put off by as much again, so that taps and scrolling get their turn.
export interface Gathered {
  /** Draw soon, with whatever else comes until then; `then` runs right after that drawing. */
  soon: (then?: () => void) => void;
  /** Told by the drawing itself as it starts: what waited is in it, no second one is needed. */
  began: () => void;
}
const MAX_WAIT = 250;
export function gather(draw: () => void, live: () => boolean): Gathered {
  let frame = 0; let timer = 0; let cost = 0; let after: (() => void)[] = [];
  const run = (): void => {
    frame = 0; if (!live()) { after = []; return; }
    const fs = after; after = []; const at = performance.now(); draw(); cost = performance.now() - at; for (const f of fs) f();
  };
  const ask = (): void => { timer = 0; frame = requestAnimationFrame(run); };
  return {
    soon: (then) => { if (then) after.push(then); if (frame || timer) return; if (cost > 24) timer = window.setTimeout(ask, Math.min(MAX_WAIT, cost)); else ask(); },
    began: () => { if (after.length || (!frame && !timer)) return; cancelAnimationFrame(frame); clearTimeout(timer); frame = timer = 0; },
  };
}
