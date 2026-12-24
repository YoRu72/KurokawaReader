/** A button that repeats while held (after 0.4 s, every 70 ms); a tap is one step. */
export function holdRepeat(el: HTMLButtonElement, fn: () => void): HTMLButtonElement {
  // (Stops on a release anywhere, and once the button has left the page — a redraw can replace it while held.)
  let held = false; let tm = 0; let iv = 0;
  const stop = () => { window.clearTimeout(tm); window.clearInterval(iv); window.removeEventListener('pointerup', stop); window.removeEventListener('pointercancel', stop); };
  const step = () => { if (!el.isConnected) { stop(); return; } fn(); };
  el.addEventListener('click', () => { if (held) { held = false; return; } fn(); });
  el.addEventListener('pointerdown', () => { held = false; stop(); window.addEventListener('pointerup', stop); window.addEventListener('pointercancel', stop); tm = window.setTimeout(() => { if (!el.isConnected) { stop(); return; } held = true; fn(); iv = window.setInterval(step, 70); }, 400); });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) el.addEventListener(ev, stop);
  return el;
}
