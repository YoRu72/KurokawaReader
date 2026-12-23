// Settings on a phone (and a tablet): long explanations folded to two lines behind «More», and an add-on as one row —
// icon, name, a line of its state — whose tap opens its own page (what it is, its options, Remove), so the list reads as
// a list. The rows' cards are CSS (styles/phonelook.css); a computer keeps its own (settingsPc.ts).
import { h, icon, openSheet, clampable } from '../ui/dom';
import { t } from '../i18n';

/** Folds the page's long explanations, those drawn later too; ends with the page. */
export function foldHints(body: HTMLElement): () => void {
  let due = 0;
  const fold = () => {
    due = 0; if (document.documentElement.classList.contains('pc')) return;
    for (const e of Array.from(body.querySelectorAll<HTMLElement>(':is(.row, .switch-row) > :is(span, .grow) > small:not(.clamp, .addon-ver), .card p.hint:not(.clamp, .sheet *)'))) {
      // (Words only: one with a button or a link in it stays whole, and a short one needs no fold.)
      if (e.firstElementChild || (e.textContent ?? '').length < 110) continue;
      const [, more] = clampable(e, t('more'), t('showLess'), 2); e.after(more);
      // (In a switch's row the button is not the switch.)
      more.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); });
    }
  };
  const mo = new MutationObserver(() => { due ||= requestAnimationFrame(fold); });
  mo.observe(body, { childList: true, subtree: true }); fold();
  return () => { mo.disconnect(); if (due) cancelAnimationFrame(due); };
}

export interface AddonLook {
  id: string; icon: string; name: string; desc: string;
  /** Its version and what is waiting or went wrong (drawn anew each time it is asked for). */
  line: () => HTMLElement | null;
  includes: string; on: boolean;
  /** «Install», «Update» or «Remove», working — null where there is nothing to do (a part of the app). */
  act: HTMLButtonElement | null; actInRow: boolean;
  /** Its options as a sheet: the note goes on top. Null: it has none. */
  options: ((note: Node) => { body: HTMLElement; close: () => void }) | null;
}

/** (An Arabic sentence that begins with a Latin name is still right-to-left.) */
const way = (x: string) => (/[\u0600-\u06ff]/.test(x) ? 'rtl' : 'auto');

/** An add-on's row. What the list is for — installing, updating — stays in the row; the rest is on the add-on's page. */
export function addonRow(a: AddonLook): HTMLElement {
  const open = () => {
    const note = h('div', { class: 'addon-about' }, h('p', { class: 'hint', dir: way(a.desc) }, a.desc), a.line(), a.includes ? h('small', { class: 'src' }, a.includes) : null);
    const sh = a.options ? a.options(note) : openSheet(a.name, t('close')); if (!a.options) sh.body.append(note);
    if (a.act && !a.act.disabled) sh.body.append(h('div', { class: 'lk-card' }, h('button', { type: 'button', class: 'lk-row addon-act' + (a.on && !a.actInRow ? ' danger' : ''), onclick: () => { sh.close(); a.act!.click(); } }, icon(a.on ? (a.actInRow ? 'refresh' : 'trash') : 'download'), h('span', { class: 'grow' }, a.act.textContent ?? ''))));
  };
  const row = h('div', { class: 'addon-row one', dataset: { id: a.id, keys: a.desc } }, icon(a.icon),
    h('div', { class: 'grow' }, h('b', { dir: 'auto' }, a.name), a.on ? a.line() : h('small', { class: 'src addon-one', dir: way(a.desc) }, a.desc)),
    h('button', { type: 'button', class: 'addon-open', 'aria-label': a.name, 'aria-haspopup': 'dialog', onclick: open }),
    a.actInRow && a.act ? h('div', { class: 'row-btns' }, a.act) : h('span', { class: 'lk-go' }, icon('chevronRight')));
  return row;
}
