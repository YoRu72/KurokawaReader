// A computer's seek-step buttons (another player's): a numbered arrow that seeks its step (back or forward) and nudges;
// held 380 ms or right-clicked, its menu — a frame, the short step, the long step, each with its keys — and, behind
// the cog, the three steps changed (1, 3, 5, 10, 15, 30, 60, 90 s). Escape closes the menu alone.
import { h } from '../../ui/dom';
import { t, localDigits } from '../../i18n';
import { getPrefs, updatePrefs, SEEK_STEP_OPTIONS, type PlayerPrefs } from '../prefs';
import { pcIcon } from './icons';
import { customIcon } from '../iconStore';
import { keyCaps, type Tips } from './tooltip';
import type { PlayerApi } from '../core';
import { zoomOf } from '../../ui/zoomOf';

export { SEEK_STEP_OPTIONS };
const HOLD_MS = 380;
/** A step kept only when it is one of the choices. */
export const sanitizeSeekStep = (v: unknown, fallback: number): number => ((SEEK_STEP_OPTIONS as readonly number[]).includes(v as number) ? (v as number) : fallback);
/** The next choice up or down from `v`, kept within the list. */
export function nudgeStep(v: number, dir: 1 | -1, opts: readonly number[] = SEEK_STEP_OPTIONS): number {
  const i = opts.indexOf(v); if (i >= 0) return opts[Math.min(opts.length - 1, Math.max(0, i + dir))];
  const n = dir > 0 ? opts.find((o) => o > v) : [...opts].reverse().find((o) => o < v);
  return n ?? (dir > 0 ? opts[opts.length - 1] : opts[0]);
}
type StepKey = 'seekStepBack' | 'seekStepFwd' | 'seekStepShort' | 'seekStepLong';
const DEF: Record<StepKey, number> = { seekStepBack: 10, seekStepFwd: 10, seekStepShort: 3, seekStepLong: 60 };
const step = (k: StepKey, p: PlayerPrefs = getPrefs()): number => sanitizeSeekStep(p[k], DEF[k]);

export function seekStepButton(api: PlayerApi, dir: 'back' | 'forward', tips: Tips): HTMLElement {
  const back = dir === 'back'; const sign = back ? -1 : 1; const mine: StepKey = back ? 'seekStepBack' : 'seekStepFwd';
  const word = () => t(back ? 'back' : 'pcxForward');
  const img = h('img', { class: 'pcx-step-img', width: '30', height: '30', alt: '', draggable: 'false' }) as HTMLImageElement;
  const btn = h('button', { type: 'button', class: 'pcx-step', 'data-dir': dir, 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, img) as HTMLButtonElement;
  const wrap = h('div', { class: 'pcx-step-wrap' }, btn);
  // (A step with no numbered picture: the plain arrow and the number over it.)
  img.addEventListener('error', () => { if (img.dataset.plain) return; img.dataset.plain = '1'; img.width = img.height = 34; img.src = `player-icons/seek-${dir}.svg`; btn.append(h('span', { class: 'pcx-step-n' }, String(step(mine)))); });
  const paint = () => { const n = step(mine); delete img.dataset.plain; btn.querySelector('.pcx-step-n')?.remove(); img.width = img.height = 30; img.src = customIcon(`seek-${dir === 'back' ? 'back' : 'forward'}`) ?? `player-icons/seek-${dir}-${n}.png`;
    btn.setAttribute('aria-label', `${t(back ? 'pcxBackN' : 'pcxFwdN', { n: localDigits(n) })}. ${t('pcxMoreOptions')}`); };
  paint();
  tips.tip(btn, { label: () => t(back ? 'pcxBackN' : 'pcxFwdN', { n: localDigits(step(mine)) }), keys: () => (back ? 'seekBack' : 'seekFwd'), sub: () => t('pcxMoreOptions') });
  const nudge = () => { if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || !img.animate) return; img.animate([{ transform: 'rotate(0deg)' }, { transform: `rotate(${back ? -40 : 40}deg)`, offset: 0.4 }, { transform: 'rotate(0deg)' }], { duration: 460, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' }); };

  let menu: HTMLElement | null = null; let editing = false; let holdT = 0; let claimed = false;
  const offs: (() => void)[] = [];
  const close = () => { if (!menu) return; menu.remove(); menu = null; editing = false; offs.splice(0).forEach((f) => f()); btn.setAttribute('aria-expanded', 'false'); btn.classList.remove('open'); api.holdChrome(false); };
  const draw = () => {
    if (!menu) return;
    const set = (k: StepKey, d: 1 | -1) => { updatePrefs({ [k]: nudgeStep(step(k), d) } as Partial<PlayerPrefs>); paint(); draw(); };
    const cog = h('button', { type: 'button', class: 'pcx-menu-cog' + (editing ? ' on' : ''), 'aria-pressed': String(editing), 'aria-label': t(editing ? 'done' : 'pcxChangeSteps'), title: t(editing ? 'done' : 'pcxChangeSteps'), onclick: () => { editing = !editing; draw(); } }, pcIcon(editing ? 'check' : 'settings2', 15, editing ? 2.4 : 2.2));
    const head = h('div', { class: 'pcx-menu-head' }, h('span', { class: 'pcx-menu-word', dir: 'auto' }, word()), cog);
    const rows: HTMLElement[] = editing
      ? ([[mine, 'pcxSeekStep'], ['seekStepShort', 'pcxShortSeek'], ['seekStepLong', 'pcxLongSeek']] as [StepKey, string][]).map(([k, label]) => { const v = step(k);
        const sb = (d: 1 | -1) => h('button', { type: 'button', class: 'pcx-stepper', 'aria-label': t(d < 0 ? 'pcxShorter' : 'pcxLonger'), disabled: d < 0 ? v <= SEEK_STEP_OPTIONS[0] : v >= SEEK_STEP_OPTIONS[SEEK_STEP_OPTIONS.length - 1], onclick: () => set(k, d) }, pcIcon(d < 0 ? 'minus' : 'plus', 14, 2.4));
        return h('div', { class: 'pcx-menu-edit', 'data-step': k }, h('span', { class: 'pcx-menu-label', dir: 'auto' }, t(label as 'pcxSeekStep')), sb(-1), h('span', { class: 'pcx-menu-val' }, t('pcxNs', { n: localDigits(v) })), sb(1)); })
      : ([
        [t(back ? 'frameBack' : 'frameForward'), back ? 'frameBack' : 'frameFwd', () => api.frameStep(sign)],
        [t('pcxNSeconds', { n: localDigits(step('seekStepShort')) }), back ? 'seekBackShort' : 'seekFwdShort', () => api.seekBy(sign * step('seekStepShort'))],
        [t('pcxNSeconds', { n: localDigits(step('seekStepLong')) }), back ? 'seekBackLong' : 'seekFwdLong', () => api.seekBy(sign * step('seekStepLong'))],
      ] as [string, string, () => void][]).map(([label, key, run]) => h('button', { type: 'button', role: 'menuitem', class: 'pcx-menu-item', onclick: () => { run(); nudge(); close(); } }, h('span', { class: 'pcx-menu-label', dir: 'auto' }, label), keyCaps(key)));
    menu.replaceChildren(head, ...rows);
  };
  const open = () => {
    if (menu) return; tips.hide(); menu = h('div', { class: 'pcx-menu pcx-step-menu', role: 'menu', dir: document.documentElement.dir || 'ltr' }); wrap.append(menu); draw();
    // (Kept 8 px inside the window: moved sideways from over the button where it would run off.)
    { const w = wrap.getBoundingClientRect(); const z = zoomOf(menu); const mw = menu.offsetWidth * z; const r = { left: w.left + w.width / 2 - mw / 2, right: w.left + w.width / 2 + mw / 2 }; const dx = r.left < 8 ? 8 - r.left : r.right > window.innerWidth - 8 ? window.innerWidth - 8 - r.right : 0; menu.style.setProperty('--dx', `${Math.round(dx / z)}px`); }
    btn.setAttribute('aria-expanded', 'true'); btn.classList.add('open'); api.holdChrome(true);
    const onDoc = (e: PointerEvent) => { if (!wrap.contains(e.target as Node)) close(); };
    // (Escape caught first and stopped: closing the menu never also leaves the player.)
    const onKey = (e: KeyboardEvent) => { if (e.key !== 'Escape') return; e.preventDefault(); e.stopImmediatePropagation(); close(); };
    window.addEventListener('pointerdown', onDoc); window.addEventListener('keydown', onKey, true);
    offs.push(() => window.removeEventListener('pointerdown', onDoc), () => window.removeEventListener('keydown', onKey, true));
  };
  const cancel = () => { window.clearTimeout(holdT); holdT = 0; };
  btn.addEventListener('pointerdown', (e) => { if (e.button !== 0 || menu) return; claimed = false; cancel(); holdT = window.setTimeout(() => { holdT = 0; claimed = true; open(); btn.blur(); }, HOLD_MS); });
  btn.addEventListener('pointerup', () => { if (claimed) { claimed = false; return; } if (holdT) { cancel(); api.seekBy(sign * step(mine)); nudge(); } });
  btn.addEventListener('pointerleave', cancel); btn.addEventListener('pointercancel', cancel);
  btn.addEventListener('contextmenu', (e) => { e.preventDefault(); open(); btn.blur(); });
  // (The keyboard: Enter / Space seek the step; the menu key opens the menu.)
  btn.addEventListener('click', (e) => { if (e.detail === 0) { api.seekBy(sign * step(mine)); nudge(); } });
  btn.addEventListener('keydown', (e) => { if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); open(); } });
  return wrap;
}
