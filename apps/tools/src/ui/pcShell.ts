// The computer's shell around the pages: the menu's tooltip — one, shown beside a button of the floating rail (or of
// the panel folded to its icons) while the pointer is on it or the keyboard focus is in it, at the inline end, mirrored
// right-to-left — and the keys every page shares (ui/pcKeys.ts).
const tipEl = (): HTMLElement => {
  let el = document.querySelector<HTMLElement>('body > .kt-tip');
  if (!el) { el = document.createElement('div'); el.className = 'kt-tip'; el.setAttribute('role', 'tooltip'); el.id = 'kt-tip'; el.setAttribute('aria-hidden', 'true'); document.body.append(el); }
  return el;
};
/** Whether the menu shows no names now: the floating rail, or the panel folded to its icons. */
const iconsOnly = (): boolean => { const d = document.documentElement; return d.classList.contains('pc') && (d.dataset.menu === 'rail' || d.classList.contains('rail-mini')); };
let wired = new WeakSet<HTMLElement>(); let keysOn = false;
export function hideTip(): void { document.querySelector('body > .kt-tip')?.classList.remove('on'); }
export function showTip(b: HTMLElement): void {
  const text = b.dataset.tip; if (!text || !iconsOnly() || !b.isConnected) { hideTip(); return; }
  const el = tipEl(); el.textContent = text; const r = b.getBoundingClientRect(); const rtl = getComputedStyle(b).direction === 'rtl';
  el.style.top = `${Math.round(r.top + r.height / 2 - el.offsetHeight / 2)}px`;
  if (rtl) { el.style.left = ''; el.style.right = `${Math.round(document.documentElement.clientWidth - r.left + 12)}px`; } else { el.style.right = ''; el.style.left = `${Math.round(r.right + 12)}px`; }
  el.classList.add('on');
}
export function startPcShell(nav: HTMLElement): void {
  if (!wired.has(nav)) {
    wired.add(nav);
    const of = (e: Event) => (e.target as HTMLElement | null)?.closest?.<HTMLElement>('[data-tip]') ?? null;
    nav.addEventListener('pointerover', (e) => { const b = of(e); if (b) showTip(b); });
    nav.addEventListener('pointerleave', hideTip);
    nav.addEventListener('focusin', (e) => { const b = of(e); if (b && b.matches(':focus-visible')) showTip(b); else hideTip(); });
    nav.addEventListener('focusout', hideTip);
    nav.addEventListener('click', hideTip);
    nav.addEventListener('scroll', hideTip, { passive: true });
  }
  if (!keysOn) { keysOn = true; void import('./pcKeys').then((m) => m.startPcKeys()); window.addEventListener('resize', hideTip, { passive: true }); window.addEventListener('hashchange', hideTip); }
}
