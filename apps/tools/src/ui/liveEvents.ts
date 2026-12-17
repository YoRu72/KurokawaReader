// A window event that keeps a part of a page current for as long as that part exists: one listener per event name for
// the whole app, the parts held weakly. A page built again and again (a settings page, a tab kept and let go) adds no
// listener of its own, so nothing piles up on the window (tests/hunt.cjs counts them); a part dropped from memory is
// forgotten by itself (its redraw is kept in a WeakMap under it, so the redraw never keeps it alive), and a part out
// of the page (a tab kept behind another) is skipped until it is shown again.
const byName = new Map<string, { refs: Set<WeakRef<Element>>; fns: WeakMap<Element, () => void> }>();

export function whileAlive(el: Element, events: string[], fn: () => void): void {
  for (const name of events) {
    let reg = byName.get(name);
    if (!reg) {
      const fresh = { refs: new Set<WeakRef<Element>>(), fns: new WeakMap<Element, () => void>() }; reg = fresh; byName.set(name, fresh);
      window.addEventListener(name, () => { for (const r of [...fresh.refs]) { const e = r.deref(); if (!e) fresh.refs.delete(r); else if (e.isConnected) fresh.fns.get(e)?.(); } });
    }
    if (reg.refs.size > 64) for (const r of [...reg.refs]) if (!r.deref()) reg.refs.delete(r);
    if (!reg.fns.has(el)) reg.refs.add(new WeakRef(el));
    reg.fns.set(el, fn);
  }
}
