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
/* A tool of a page's title bar named by the same tooltip, under it: after a short wait for the pointer, at once for the
   keyboard. One whose name is written beside it (styles/desk.css) needs none. Its own title, the browser's slower
   tooltip, is set aside while ours shows, so the name is not shown twice. */
let barTimer = 0; let barOn: HTMLElement | null = null;
const barTool = (e: Event): HTMLElement | null => {
  const b = (e.target as HTMLElement | null)?.closest?.<HTMLElement>('.view > .topbar .icon-btn[aria-label]') ?? null;
  return b && getComputedStyle(b, '::after').content === 'none' ? b : null;
};
function hideBarTip(): void {
  clearTimeout(barTimer); if (!barOn) return;
  if (barOn.dataset.tipTitle !== undefined) { barOn.title = barOn.dataset.tipTitle; delete barOn.dataset.tipTitle; }
  barOn = null; hideTip();
}
function showBarTip(b: HTMLElement): void {
  if (!b.isConnected) return; barOn = b;
  if (b.title) { b.dataset.tipTitle = b.title; b.removeAttribute('title'); }
  const el = tipEl(); el.textContent = b.getAttribute('aria-label') ?? ''; const r = b.getBoundingClientRect(); const w = el.offsetWidth;
  el.style.right = ''; el.style.top = `${Math.round(r.bottom + 8)}px`;
  el.style.left = `${Math.round(Math.max(8, Math.min(document.documentElement.clientWidth - w - 8, r.left + r.width / 2 - w / 2)))}px`;
  el.classList.add('on');
}
let barWired = false;
function wireBarTips(): void {
  if (barWired) return; barWired = true;
  document.addEventListener('pointerover', (e) => { const b = barTool(e); if (b === barOn) return; hideBarTip(); if (b) { barOn = b; if (b.title) { b.dataset.tipTitle = b.title; b.removeAttribute('title'); } barTimer = window.setTimeout(() => showBarTip(b), 450); } }, { passive: true });
  document.addEventListener('focusin', (e) => { const b = barTool(e); hideBarTip(); if (b && b.matches(':focus-visible')) showBarTip(b); });
  for (const ev of ['focusout', 'pointerdown', 'scroll', 'keydown']) document.addEventListener(ev, (e) => { if (barOn && !(ev === 'keydown' && (e as KeyboardEvent).key === 'Tab')) hideBarTip(); }, { capture: true, passive: true });
}
export function startPcShell(nav: HTMLElement): void {
  wireBarTips();
  if (!wired.has(nav)) {
    wired.add(nav);
    const of = (e: Event) => (e.target as HTMLElement | null)?.closest?.<HTMLElement>('[data-tip]') ?? null;
    nav.addEventListener('pointerover', (e) => { const b = of(e); if (b) showTip(b); });
    nav.addEventListener('pointerleave', hideTip);
    nav.addEventListener('focusin', (e) => { const b = of(e); if (b && b.matches(':focus-visible')) showTip(b); else hideTip(); });
    nav.addEventListener('focusout', hideTip);
    nav.addEventListener('click', hideTip);
    nav.addEventListener('scroll', hideTip, { passive: true });
    // (A right-click on a place: its pages and its own place in the menu — Downloads has its quick list, main.ts.)
    nav.addEventListener('contextmenu', (e) => {
      const b = (e.target as HTMLElement | null)?.closest?.<HTMLElement>('[data-dest]'); if (!b || b.dataset.dest === 'downloads') return; e.preventDefault(); hideTip();
      void import('./railMenu').then((m) => m.railMenu(b.dataset.dest!, [...nav.querySelectorAll<HTMLElement>('[data-dest]')].map((x) => x.dataset.dest!), e));
    });
  }
  if (!keysOn) { keysOn = true; void import('./pcKeys').then((m) => m.startPcKeys()); window.addEventListener('resize', hideTip, { passive: true }); window.addEventListener('hashchange', hideTip); }
}
