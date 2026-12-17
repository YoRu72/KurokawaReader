// The phone's gesture indicators over the picture: the swipe-seek card (how far, where to of how long, the chapter
// n/N and a small bar), the double-tap feedback on the tapped side — a capsule with a chevron and «+10s» that bounces on
// each tap, a new chevron sliding into it each time (another player's default); or the half ovals with three
// triangles; or only the time it lands on and [±delta] at the top —, a pill at the top for the held speed or the zoom,
// and the chip of a locked speed that stays, a tap on it setting the speed back. Times and bars read left to right in every language. Its
// style is injected the first time a phone player opens.
import { h } from '../../ui/dom';
import { localDigits } from '../../i18n';

const CSS = `
.kt-hseek { position: absolute; top: 16%; left: 50%; transform: translateX(-50%); z-index: 5; min-width: 168px; padding: 10px 18px 12px; box-sizing: border-box; border-radius: 16px; background: rgb(0 0 0 / .62); color: #fff; display: flex; flex-direction: column; align-items: center; gap: 4px; pointer-events: none; font-family: var(--font-ui); font-variant-numeric: tabular-nums; }
.kt-hseek[hidden], .kt-hpill[hidden], .kt-dtap[hidden], .kt-hseek-ch[hidden] { display: none; }
.kt-hseek-d { font: 700 26px/1.1 var(--font-ui); }
.kt-hseek-t { font: 600 14px/1.2 var(--font-ui); opacity: .85; }
.kt-hseek-ch { font: 600 12px/1.2 var(--font-ui); opacity: .75; max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.kt-hseek-bar { position: relative; width: 132px; height: 4px; margin-top: 4px; border-radius: 2px; background: rgb(255 255 255 / .25); overflow: hidden; }
.kt-hseek-bar i { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 2px; background: var(--kt-accent, var(--md-primary)); }
.kt-dtap { position: absolute; top: 0; bottom: 0; z-index: 3; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; pointer-events: none; background: rgb(255 255 255 / .2); color: #fff; font: 700 16px var(--font-ui); font-variant-numeric: tabular-nums; }
.kt-dtap.left { left: 0; border-radius: 0 50% 50% 0 / 0 50% 50% 0; } .kt-dtap.right { right: 0; border-radius: 50% 0 0 50% / 50% 0 0 50%; }
.kt-dtap-tri { display: flex; } .kt-dtap.back .kt-dtap-tri { transform: rotate(180deg); }
.kt-dtap-tri svg { width: 16px; height: 20px; fill: #fff; opacity: 0; animation: kt-dtap-tri 900ms linear infinite; }
.kt-dtap-tri svg:nth-child(2) { animation-delay: 150ms; } .kt-dtap-tri svg:nth-child(3) { animation-delay: 300ms; }
@keyframes kt-dtap-tri { 0% { opacity: 0; } 16.7% { opacity: 1; } 50% { opacity: 1; } 66.7% { opacity: 0; } 100% { opacity: 0; } }
.kt-hpill { position: absolute; top: max(14px, calc(var(--safe-top, 0px) + 10px)); left: 50%; transform: translateX(-50%); z-index: 6; padding: 8px 16px; border-radius: 999px; background: rgb(0 0 0 / .62); color: #fff; font: 700 15px/1.2 var(--font-ui); font-variant-numeric: tabular-nums; pointer-events: none; white-space: nowrap; text-align: center; }
.kt-hpill-l { display: block; }
.kt-hpill.kt-say { white-space: normal; max-width: min(80vw, 560px); font-weight: 600; }
.kt-dtap.capsule, .kt-dtap.capsule.back { background: none; border-radius: 0; }
.kt-dtap-cap { display: flex; align-items: center; gap: 8px; height: 48px; min-width: 96px; box-sizing: border-box; padding: 0 12px; border-radius: 999px; background: rgb(0 0 0 / .55); color: #fff; font: 800 18px/1 var(--font-ui); font-variant-numeric: tabular-nums; white-space: nowrap; animation: kt-dtap-in 150ms ease-out; }
@keyframes kt-dtap-in { from { opacity: 0; transform: scale(.8); } }
.kt-dtap-chev { position: relative; display: inline-flex; width: 28px; height: 28px; }
.kt-dtap-chev svg { position: absolute; inset: 0; width: 28px; height: 28px; fill: none; stroke: #fff; stroke-width: 2.6; stroke-linecap: round; stroke-linejoin: round; }
.kt-dtap-chev .run { animation: kt-dtap-run 250ms linear forwards; }
.kt-dtap.back .kt-dtap-chev .run { animation-name: kt-dtap-run-back; }
@keyframes kt-dtap-run { from { transform: translateX(-15px); opacity: 1; } to { transform: none; opacity: 0; } }
@keyframes kt-dtap-run-back { from { transform: translateX(15px); opacity: 1; } to { transform: none; opacity: 0; } }
.kt-dtap-n.no-time { display: none; }
.kt-dtap-top { position: absolute; top: max(14px, calc(var(--safe-top, 0px) + 10px)); left: 50%; transform: translateX(-50%); z-index: 6; display: flex; gap: 8px; align-items: baseline; padding: 8px 16px; border-radius: 999px; background: rgb(0 0 0 / .62); color: #fff; font: 700 18px/1.2 var(--font-ui); font-variant-numeric: tabular-nums; pointer-events: none; white-space: nowrap; }
.kt-dtap-top small { font: 600 14px/1.2 var(--font-ui); opacity: .85; }
.kt-dtap-top[hidden], .kt-hchip[hidden] { display: none; }
.kt-hchip { position: absolute; top: max(14px, calc(var(--safe-top, 0px) + 10px)); left: 50%; transform: translateX(-50%); z-index: 6; display: inline-flex; align-items: center; gap: 8px; min-height: 48px; box-sizing: border-box; padding: 0 8px 0 16px; border: 0; border-radius: 999px; background: rgb(0 0 0 / .62); color: #fff; font: 700 15px/1.2 var(--font-ui); font-variant-numeric: tabular-nums; white-space: nowrap; cursor: pointer; }
.kt-player:not(.hide-ui) > .kt-hchip { top: calc(var(--kt-top-end, 64px) + 8px); }
/* (With the controls shown, a pill — the subtitle hint, a speed — sits under the top bar, never over the title; under the chip when it shows.) */
.kt-player:not(.hide-ui) > .kt-hpill { top: calc(var(--kt-top-end, 64px) + 8px); }
.kt-player:not(.hide-ui):has(> .kt-hchip:not([hidden])) > .kt-hpill { top: calc(var(--kt-top-end, 64px) + 64px); }
.kt-hchip-t { display: inline-flex; gap: 6px; align-items: baseline; }
.kt-hchip-x { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 50%; background: rgb(255 255 255 / .18); }
.kt-hchip svg { width: 18px; height: 18px; fill: none; stroke: #fff; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
@media (prefers-reduced-motion: reduce) { .kt-dtap-cap, .kt-dtap-chev .run { animation: none; } }
`;

/** m:ss or h:mm:ss. */
const clock = (s: number): string => { const a = Math.max(0, Math.round(s)); const hh = Math.floor(a / 3600), m = Math.floor((a % 3600) / 60), x = a % 60; return hh ? `${hh}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`; };
const svg = (d: string, box = '0 0 24 24'): SVGSVGElement => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', box); s.setAttribute('aria-hidden', 'true'); const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); s.append(p); return s; };
/** A chevron pointing the seek's way (left: back). */
const chev = (back: boolean): SVGSVGElement => svg(back ? 'M15 5 L8 12 L15 19' : 'M9 5 L16 12 L9 19');
const tri = (): SVGSVGElement => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 16 20'); const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', 'M2 2 L14 10 L2 18 Z'); s.append(p); return s; };

export interface PhoneHud {
  /** The swipe-seek card: where it lands, from where, of how long; the chapter there as n/N and its name. */
  seek(to: number, from: number, duration: number, chapter?: { n: number; of: number; title: string } | null): void;
  /** The swipe let go (or cancelled): the card goes. */
  seekDone(): void;
  /** The double-tap feedback on the tapped side (-1 left, 1 right), the seek so far in seconds (its sign the way); null
   *  hides it. `look`: a capsule (the default), the half ovals, or the landing time at the top (`to`: where it lands);
   *  `time`: the seconds shown in the ovals. Each call is a tap: the capsule bounces, a chevron slides in. */
  taps(side: number, total: number | null, o?: { look?: 'capsule' | 'oval' | 'top'; time?: boolean; to?: number }): void;
  /** The chip of a locked speed, kept on screen; a tap on it calls `reset`. null hides it. */
  chip(text: string | null, reset?: () => void, label?: string): void;
  /** The pill at the top (the held speed, the zoom); null hides it; `ms` hides it by itself after that long. */
  pill(text: string | null, ms?: number): void;
  /** A word said for a moment in the same place (a step, a choice made, a key's result), read in its own direction. */
  say(text: string, ms: number): void;
  dispose(): void;
}

export function phoneHud(root: HTMLElement, area: () => number): PhoneHud {
  if (!document.getElementById('kt-phone-hud-css')) document.head.append(h('style', { id: 'kt-phone-hud-css' }, CSS));
  const d = h('b', { class: 'kt-hseek-d' }); const tm = h('span', { class: 'kt-hseek-t' }); const ch = h('span', { class: 'kt-hseek-ch', dir: 'auto', hidden: true }); const fill = h('i');
  const card = h('div', { class: 'kt-hseek', dir: 'ltr', role: 'status', hidden: true }, d, tm, ch, h('span', { class: 'kt-hseek-bar' }, fill));
  const amount = h('span', { class: 'kt-dtap-n', dir: 'ltr' });
  const triRow = h('span', { class: 'kt-dtap-tri' }, tri(), tri(), tri());
  const oval = h('div', { class: 'kt-dtap', 'aria-hidden': 'true', hidden: true }, triRow, amount);
  const pillEl = h('div', { class: 'kt-hpill', dir: 'auto', role: 'status', hidden: true });
  const capText = h('span', { class: 'kt-dtap-t', dir: 'ltr' }); const capChev = h('span', { class: 'kt-dtap-chev' }); const cap = h('span', { class: 'kt-dtap-cap', dir: 'ltr' });
  const topTime = h('b'); const topDelta = h('small'); const topEl = h('div', { class: 'kt-dtap-top', dir: 'ltr', role: 'status', hidden: true }, topTime, topDelta);
  let chipReset: (() => void) | null = null; const chipText = h('span', { class: 'kt-hchip-t', dir: 'ltr' });
  const chipEl = h('button', { type: 'button', class: 'kt-hchip', dir: 'ltr', hidden: true, onpointerdown: (e: Event) => e.stopPropagation(), onclick: (e: Event) => { e.stopPropagation(); chipReset?.(); } }, chipText, h('span', { class: 'kt-hchip-x' }, svg('M6 6 L18 18 M18 6 L6 18')));
  root.append(card, oval, pillEl, topEl, chipEl);
  let pillTimer = 0; let lastTotal: number | null = null; let lastLook = '';
  const still = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches || root.classList.contains('reduce-motion');
  return {
    seek(to, from, duration, chapter) {
      const delta = to - from; d.textContent = localDigits(`${delta >= 0 ? '+' : '−'}${clock(Math.abs(delta))}`);
      tm.textContent = localDigits(duration > 0 ? `${clock(to)} / ${clock(duration)}` : clock(to));
      ch.hidden = !chapter; if (chapter) ch.textContent = `${localDigits(`${chapter.n}/${chapter.of}`)}${chapter.title ? ` · ${chapter.title}` : ''}`;
      fill.style.width = `${duration > 0 ? Math.max(0, Math.min(1, to / duration)) * 100 : 0}%`; card.hidden = false;
    },
    seekDone() { card.hidden = true; },
    taps(side, total, o = {}) {
      if (total === null) { oval.hidden = true; topEl.hidden = true; lastTotal = null; return; }
      // (The way is the seek's, not the side's: with «Swap left and right taps» the left side goes on.)
      const look = o.look ?? 'capsule'; const left = side < 0; const back = total < 0; const fresh = lastTotal === null || look !== lastLook || (lastTotal < 0) !== back; lastLook = look;
      const sign = `${total >= 0 ? '+' : '−'}`; lastTotal = total;
      if (look === 'top') {
        // (Both looks off, as another player has it: where it lands and by how much, at the top.)
        oval.hidden = true; window.clearTimeout(pillTimer); pillEl.hidden = true; topTime.textContent = localDigits(clock(o.to ?? 0)); topDelta.textContent = localDigits(`[${sign}${clock(Math.abs(total))}]`); topEl.hidden = false; return;
      }
      topEl.hidden = true;
      oval.className = `kt-dtap ${left ? 'left' : 'right'}${back ? ' back' : ''}${look === 'capsule' ? ' capsule' : ''}`; oval.style.width = `${Math.round(area() * 100)}%`;
      if (look === 'capsule') {
        capText.textContent = `${back ? '−' : '+'}${localDigits(Math.abs(total))}s`;
        if (fresh || !capChev.firstChild) { capChev.replaceChildren(chev(back)); cap.replaceChildren(...(back ? [capChev, capText] : [capText, capChev])); oval.replaceChildren(cap); }
        if (!still()) {
          // (Each tap: a chevron slides in and fades, the capsule grows to 1.15 and back.)
          const run = chev(back); run.classList.add('run'); run.addEventListener('animationend', () => run.remove()); capChev.append(run);
          if (!fresh) cap.animate?.([{ transform: 'scale(1)' }, { transform: 'scale(1.15)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: 250, easing: 'ease-out' });
        }
      } else {
        if (fresh || oval.firstChild === cap) oval.replaceChildren(triRow, amount);
        amount.textContent = `${sign}${localDigits(Math.abs(total))}s`; amount.classList.toggle('no-time', o.time === false);
        if (!fresh && !still()) amount.animate?.([{ transform: 'scale(1)' }, { transform: 'scale(1.2)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: 250, easing: 'ease-out' });
      }
      oval.hidden = false;
    },
    chip(text, reset, label) { chipReset = reset ?? null; if (text === null) { chipEl.hidden = true; return; } chipText.replaceChildren(...text.split(' · ').map((x, i) => h('span', { dir: i ? 'auto' : 'ltr' }, x))); if (label) chipEl.setAttribute('aria-label', label); chipEl.hidden = false; },
    pill(text, ms) { window.clearTimeout(pillTimer); pillEl.classList.remove('kt-say'); if (text === null) { pillEl.hidden = true; return; } pillEl.replaceChildren(...text.split('\n').map((l, i) => h('span', { class: 'kt-hpill-l', dir: i ? 'auto' : 'ltr' }, l))); pillEl.hidden = false; if (ms) pillTimer = window.setTimeout(() => { pillEl.hidden = true; }, ms); },
    say(text, ms) { window.clearTimeout(pillTimer); pillEl.replaceChildren(h('span', { class: 'kt-hpill-l', dir: 'auto' }, text)); pillEl.classList.add('kt-say'); pillEl.hidden = false; pillTimer = window.setTimeout(() => { pillEl.hidden = true; }, ms); },
    dispose() { window.clearTimeout(pillTimer); },
  };
}
