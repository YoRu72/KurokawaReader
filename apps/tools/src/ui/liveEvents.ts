// A window event that keeps a part of a page current for as long as that part exists: one listener per event name for
// the whole app, the parts held weakly. A page built again and again (a settings page, a tab kept and let go) adds no
// listener of its own, so nothing piles up on the window (tests/hunt.cjs counts them); a part dropped from memory is
// forgotten by itself (its redraw is kept in a WeakMap under it, so the redraw never keeps it alive), and a part out
// of the page (a tab kept behind another) is skipped until it is shown again.
type Reg = { refs: Set<WeakRef<Element>>; fns: WeakMap<Element, () => void> };
const regs = new Map<unknown, Reg>();
function join(key: unknown, el: Element, fn: () => void, hear: (run: () => void) => unknown): void {
  let reg = regs.get(key);
  if (!reg) {
    const fresh: Reg = { refs: new Set(), fns: new WeakMap() }; reg = fresh; regs.set(key, fresh);
    hear(() => { for (const r of [...fresh.refs]) { const e = r.deref(); if (!e) fresh.refs.delete(r); else if (e.isConnected) fresh.fns.get(e)?.(); } });
  }
  if (reg.refs.size > 64) for (const r of [...reg.refs]) if (!r.deref()) reg.refs.delete(r);
  if (!reg.fns.has(el)) reg.refs.add(new WeakRef(el));
  reg.fns.set(el, fn);
}
export function whileAlive(el: Element, events: string[], fn: () => void): void { for (const name of events) join(name, el, fn, (run) => window.addEventListener(name, run)); }
/** The same for a signal of the app's own (`onAlerts`, `onPackNow`…: one function of a module): heard once for the app. A
 *  part that takes itself off «at the next one, once it is gone» stays, with all it draws, until there is a next one. */
export function whileOn(el: Element, on: (run: () => void) => unknown, fn: () => void): void { join(on, el, fn, on); }
