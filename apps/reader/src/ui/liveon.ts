// A signal of the app's own (`onOpenBook`, `onDictChange`…: one function of a module) heard by a part of a page for as
// long as that part exists: heard once for the whole app, the parts held weakly. A part that takes itself off «at the
// next one, once it is gone» stays — with the page round it — until there is a next one, and there may be none all day.
type Fn = (...a: never[]) => void;
const heard = new Map<unknown, { refs: Set<WeakRef<Element>>; fns: WeakMap<Element, Fn> }>();
export function whileOn<F extends Fn>(el: Element, on: (fn: F) => unknown, fn: F): void {
  let reg = heard.get(on);
  if (!reg) { const fresh: { refs: Set<WeakRef<Element>>; fns: WeakMap<Element, Fn> } = { refs: new Set(), fns: new WeakMap() }; reg = fresh; heard.set(on, fresh); on(((...a: never[]) => { for (const r of [...fresh.refs]) { const e = r.deref(); if (!e) fresh.refs.delete(r); else fresh.fns.get(e)?.(...a); } }) as F); }
  if (reg.refs.size > 64) for (const r of [...reg.refs]) if (!r.deref()) reg.refs.delete(r);
  if (!reg.fns.has(el)) reg.refs.add(new WeakRef(el));
  reg.fns.set(el, fn);
}
