// The phone's gesture indicators over the picture: the swipe-seek card (how far, where to of how long, the chapter
// n/N and a small bar), the double-tap ovals on the tapped side (three triangles running the seek's way and «+10s»),
// and a pill at the top for the held speed or the zoom. Times and bars read left to right in every language. Its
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
`;

/** m:ss or h:mm:ss. */
const clock = (s: number): string => { const a = Math.max(0, Math.round(s)); const hh = Math.floor(a / 3600), m = Math.floor((a % 3600) / 60), x = a % 60; return hh ? `${hh}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`; };
const tri = (): SVGSVGElement => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 16 20'); const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', 'M2 2 L14 10 L2 18 Z'); s.append(p); return s; };

export interface PhoneHud {
  /** The swipe-seek card: where it lands, from where, of how long; the chapter there as n/N and its name. */
  seek(to: number, from: number, duration: number, chapter?: { n: number; of: number; title: string } | null): void;
  /** The swipe let go (or cancelled): the card goes. */
  seekDone(): void;
  /** The double-tap oval on the tapped side (-1 left, 1 right), the seek so far in seconds (its sign the way); null hides it. */
  taps(side: number, total: number | null): void;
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
  const oval = h('div', { class: 'kt-dtap', 'aria-hidden': 'true', hidden: true }, h('span', { class: 'kt-dtap-tri' }, tri(), tri(), tri()), amount);
  const pillEl = h('div', { class: 'kt-hpill', dir: 'auto', role: 'status', hidden: true });
  root.append(card, oval, pillEl);
  let pillTimer = 0;
  return {
    seek(to, from, duration, chapter) {
      const delta = to - from; d.textContent = localDigits(`${delta >= 0 ? '+' : '−'}${clock(Math.abs(delta))}`);
      tm.textContent = localDigits(duration > 0 ? `${clock(to)} / ${clock(duration)}` : clock(to));
      ch.hidden = !chapter; if (chapter) ch.textContent = `${localDigits(`${chapter.n}/${chapter.of}`)}${chapter.title ? ` · ${chapter.title}` : ''}`;
      fill.style.width = `${duration > 0 ? Math.max(0, Math.min(1, to / duration)) * 100 : 0}%`; card.hidden = false;
    },
    seekDone() { card.hidden = true; },
    taps(side, total) {
      if (total === null) { oval.hidden = true; return; }
      oval.className = `kt-dtap ${side < 0 ? 'left' : 'right'}${total < 0 ? ' back' : ''}`; oval.style.width = `${Math.round(area() * 100)}%`;
      amount.textContent = `${total >= 0 ? '+' : '−'}${localDigits(Math.abs(total))}s`; oval.hidden = false;
    },
    pill(text, ms) { window.clearTimeout(pillTimer); pillEl.classList.remove('kt-say'); if (text === null) { pillEl.hidden = true; return; } pillEl.replaceChildren(...text.split('\n').map((l, i) => h('span', { class: 'kt-hpill-l', dir: i ? 'auto' : 'ltr' }, l))); pillEl.hidden = false; if (ms) pillTimer = window.setTimeout(() => { pillEl.hidden = true; }, ms); },
    say(text, ms) { window.clearTimeout(pillTimer); pillEl.replaceChildren(h('span', { class: 'kt-hpill-l', dir: 'auto' }, text)); pillEl.classList.add('kt-say'); pillEl.hidden = false; pillTimer = window.setTimeout(() => { pillEl.hidden = true; }, ms); },
    dispose() { window.clearTimeout(pillTimer); },
  };
}
