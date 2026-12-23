// The row primitive's name (UIHUNT2 «missing-label»): a setting row (.row, .switch-row, .field…) shows its name in its own
// first text — `h('div', { class: 'row' }, h('span', null, name, hint), control)` — but a slider, a field or a list in
// it was not tied to that name, so a screen reader read it nameless. Tied here, for every such row of the app, when it is
// put in the page: the control is named by the row's first text (aria-labelledby), unless it has a name of its own.
const ROWS = '.row, .switch-row, .field, .set-row, .kt-set-row, .cut-end';
const CTRL = 'input:not([type=hidden]):not([type=file]), select, textarea';
let n = 0;
// (`labels` last, and only for one a label can point at: it looks through the whole page each time.)
function named(c: HTMLElement): boolean {
  return !!(c.getAttribute('aria-label') || c.getAttribute('aria-labelledby') || c.getAttribute('title') || c.closest('label') || (c.id && (c as HTMLInputElement).labels?.length));
}
function tie(c: HTMLElement): void {
  if (named(c)) return; const row = c.closest(ROWS); if (!row) return;
  const lab = [...row.querySelectorAll<HTMLElement>(':scope > span, :scope > div > span, :scope > b, :scope > h4, :scope > .name, :scope > .grow')].find((x) => !x.contains(c) && (x.textContent ?? '').trim());
  if (!lab) return; if (!lab.id) lab.id = `kt-rl-${++n}`; c.setAttribute('aria-labelledby', lab.id);
}
let wired = false;
export function wireRowLabels(): void {
  if (wired || typeof document === 'undefined') return; wired = true;
  const scan = (x: Node) => { if (!(x instanceof Element)) return; if (x.matches(CTRL)) tie(x as HTMLElement); x.querySelectorAll<HTMLElement>(CTRL).forEach(tie); };
  new MutationObserver((ms) => { for (const m of ms) m.addedNodes.forEach(scan); }).observe(document.documentElement, { childList: true, subtree: true });
  scan(document.documentElement);
}
