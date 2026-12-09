// A computer's speed and sleep-timer menu (another player's): its button — the gauge, the speed beside it when not
// 1×, the time left when a sleep timer runs, lit while either is set; the wheel over it ±0.25× (0.25–4×) when that is
// on — and its panel, 400 px: the speeds (0.75, 1, 1.25, 1.5, 2 and the reader's own) with a pin to make one the
// speed every video starts at, and the sleep timer (30 min, 1 hr and the reader's own; the end of this episode or of
// the next) with «Cancel timer» while one runs. «Customize» adds speeds (0.25–4×) and minutes (1 min – 24 hr, in
// minutes or hours) and takes the added ones away.
import { h } from '../../ui/dom';
import { t, localDigits } from '../../i18n';
import { getPrefs, updatePrefs } from '../prefs';
import { pcIcon } from './icons';
import type { Tips } from './tooltip';
import * as KT from '../keyTable';
import { openPop, popHead, type Pop } from './popover';
import { SPEED_MIN, SPEED_MAX, rateText } from './hud';
import type { PlayerApi, SleepMode, SleepState } from '../core';

export const CURATED_SPEEDS = [0.75, 1, 1.25, 1.5, 2];
export const CURATED_SLEEP = [30, 60];
const round2 = (v: number) => Math.round(v * 100) / 100;
/** The time left as «m:ss». */
export const formatRemaining = (ms: number): string => { const s = Math.max(0, Math.round(ms / 1000)); return localDigits(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`); };
const minutesLabel = (m: number) => (m >= 60 && m % 60 === 0 ? t('pcxHrN', { n: localDigits(m / 60) }) : t('minutesN', { n: localDigits(m) }));
/** The speed rows: the curated ones and the reader's, each once, slowest first. */
export function speedList(custom: number[]): { value: number; custom: boolean }[] {
  const m = new Map<number, boolean>(); for (const s of CURATED_SPEEDS) m.set(s, false); for (const s of custom) if (!m.has(s)) m.set(s, true);
  return [...m].map(([value, c]) => ({ value, custom: c })).sort((a, b) => a.value - b.value);
}
/** A speed typed: kept when it is a number in 0.25–4 not on the list yet. */
export function addableSpeed(raw: number, custom: number[]): number | null {
  const v = round2(raw); if (!Number.isFinite(v) || v < SPEED_MIN || v > SPEED_MAX || CURATED_SPEEDS.includes(v) || custom.includes(v)) return null; return v;
}
const sleepActive = (s: SleepState) => s.mode !== 'off';
const sleepShort = (s: SleepState): string | null => (s.mode === 'ep' ? t('pcxEndEp') : s.mode === 'ep2' ? t('pcxPlusEp', { n: localDigits(2) }) : s.remainingMs !== null ? formatRemaining(s.remainingMs) : null);

/** The menu's button, for the bar's `speed` place. */
export function speedButton(api: PlayerApi, tips: Tips): HTMLElement {
  const b = h('button', { type: 'button', class: 'pcx-btn pcx-speed', 'data-ctl': 'speed', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-label': t('pcxSpeedSleep'), onclick: () => api.sheet('speed') }) as HTMLButtonElement;
  const paint = () => {
    const r = api.speed(); const s = api.sleep(); const sl = sleepActive(s) ? sleepShort(s) : null; const off1 = Math.abs(r - 1) > 0.01;
    b.replaceChildren(pcIcon('gauge', 22, 1.9), ...(sl ? [h('span', { class: 'pcx-speed-v' }, pcIcon('clock', 11, 2.4), h('span', { dir: 'ltr' }, sl))] : off1 ? [h('span', { class: 'pcx-speed-v', dir: 'ltr' }, rateText(r))] : []));
    b.classList.toggle('lit', off1 || sleepActive(s));
  };
  tips.tip(b, { label: () => t('playbackSpeed'), keys: () => 'speedUp', sub: () => t('sleepTimer') });
  // (The wheel: never also the volume of the picture behind.)
  b.addEventListener('wheel', (e) => {
    if (!getPrefs().pcSpeedWheel || e.ctrlKey || e.metaKey || e.deltaY === 0) return;
    e.preventDefault(); e.stopPropagation();
    const cur = api.speed(); const next = round2(Math.min(SPEED_MAX, Math.max(SPEED_MIN, cur + (e.deltaY < 0 ? 0.25 : -0.25))));
    if (Math.abs(next - cur) > 0.001) api.setSpeed(next);
  }, { passive: false });
  api.video.addEventListener('ratechange', paint);
  // (The time left drawn each second while a timer runs.)
  const iv = window.setInterval(() => { if (!api.root.isConnected) { window.clearInterval(iv); return; } if (sleepActive(api.sleep())) paint(); }, 1000);
  paint(); (b as HTMLElement & { _paint?: () => void })._paint = paint;
  return b;
}

export function openSpeedMenu(api: PlayerApi, anchor: HTMLElement | null): Pop | null {
  let editing = false; let iv = 0;
  const repaintButton = () => (anchor as (HTMLElement & { _paint?: () => void }) | null)?._paint?.();
  return openPop(api, { id: 'speed', label: t('pcxSpeedSleep'), width: 400, cls: 'pcx-speedmenu', anchor,
    onClose: () => { window.clearInterval(iv); repaintButton(); },
    build: (pop) => {
      const done = () => { pop.close(); };
      const draw = () => {
        const p = getPrefs(); const rate = api.speed(); const s = api.sleep();
        // ---- speeds
        const speeds = speedList(p.pcSpeeds).map(({ value, custom }) => {
          const isDefault = Math.abs(value - (p.defaultSpeed ?? 1)) < 0.01;
          return row({ selected: Math.abs(value - rate) < 0.01, label: value === 1 ? t('pcxNormal') : rateText(value),
            pin: editing ? null : isDefault ? 'is' : () => { updatePrefs({ defaultSpeed: value }); draw(); },
            remove: editing && custom ? () => { updatePrefs({ pcSpeeds: getPrefs().pcSpeeds.filter((x) => x !== value) }); draw(); } : null,
            run: () => { api.setSpeed(value); done(); } });
        });
        if (editing) speeds.push(addInput(t('pcxEgSpeed'), null, (v) => { const ok = addableSpeed(v, getPrefs().pcSpeeds); if (ok === null) return false; updatePrefs({ pcSpeeds: [...getPrefs().pcSpeeds, ok] }); draw(); return true; }, '×'));
        // ---- the sleep timer
        const mins = new Map<number, boolean>(); for (const m of CURATED_SLEEP) mins.set(m, false); for (const m of p.pcSleepMins) if (!mins.has(m)) mins.set(m, true);
        const set = (m: SleepMode) => { api.setSleep(m); done(); };
        const sleeps = [...[...mins].sort((a, b) => a[0] - b[0]).map(([m, custom]) => {
          const sel = s.mode === m; return row({ selected: sel, label: minutesLabel(m), hint: sel && s.remainingMs !== null ? formatRemaining(s.remainingMs) : undefined,
            remove: editing && custom ? () => { updatePrefs({ pcSleepMins: getPrefs().pcSleepMins.filter((x) => x !== m) }); draw(); } : null, run: () => set(m) }); }),
          row({ selected: s.mode === 'ep', label: t('pcxSleepEp'), run: () => set('ep') }), row({ selected: s.mode === 'ep2', label: t('pcxSleepEp2'), run: () => set('ep2') })];
        if (editing) sleeps.push(addInput(t('pcxEgMinutes'), [t('pcxMin'), t('pcxHr')], (v) => { const m = Math.round(v); if (!Number.isFinite(m) || m < 1 || m > 1440 || getPrefs().pcSleepMins.includes(m)) return false; updatePrefs({ pcSleepMins: [...getPrefs().pcSleepMins, m] }); draw(); return true; }));
        else if (sleepActive(s)) sleeps.push(h('button', { type: 'button', class: 'pcx-pop-row pcx-pop-danger', onclick: () => set('off') }, h('span', { dir: 'auto' }, t('pcxCancelTimer'))));
        const custom = h('button', { type: 'button', class: 'pcx-pop-foot-btn' + (editing ? ' on' : ''), 'aria-pressed': String(editing), onclick: () => { editing = !editing; draw(); } }, pcIcon('settings2', 13, 2), h('span', null, editing ? t('done') : t('customizeBtn')));
        // (Typing in a box goes on in the same box once the lists are drawn again.)
        const typing = [...pop.el.querySelectorAll('.pcx-pop-input')].indexOf(document.activeElement as Element);
        pop.el.replaceChildren(
          h('div', { class: 'pcx-pop-cols two' },
            h('div', { class: 'pcx-pop-sec' }, popHead(t('playbackSpeed'), caps('speedDown', 'speedUp')), h('div', { class: 'pcx-pop-list', role: 'group', 'aria-label': t('playbackSpeed') }, ...speeds)),
            h('div', { class: 'pcx-pop-sec pcx-pop-border' }, popHead(t('sleepTimer')), h('div', { class: 'pcx-pop-list', role: 'group', 'aria-label': t('sleepTimer') }, ...sleeps))),
          h('div', { class: 'pcx-pop-foot' }, custom));
        if (typing >= 0) pop.el.querySelectorAll<HTMLElement>('.pcx-pop-input')[typing]?.focus();
        repaintButton();
      };
      draw();
      // (The time left in its row, each second.)
      iv = window.setInterval(() => { const s = api.sleep(); const el = pop.el.querySelector('.pcx-pop-row[aria-checked="true"] .pcx-pop-hint'); if (el && s.remainingMs !== null) el.textContent = formatRemaining(s.remainingMs); }, 1000);
    } });
}

/** Each action's first key, as one cap. */
function caps(...ids: string[]): HTMLElement { const box = h('span', { class: 'pcx-pop-caps', dir: 'ltr' }); for (const id of ids) { const k = KT.keyHint(id).split(' / ')[0]; if (k) box.append(h('kbd', { class: 'pcx-kbd' }, k)); } return box; }

interface RowSpec { selected: boolean; label: string; hint?: string; run(): void; pin?: 'is' | (() => void) | null; remove?: (() => void) | null }
function row(r: RowSpec): HTMLElement {
  const end = !!r.remove || !!r.pin;
  const main = h('button', { type: 'button', role: 'menuitemradio', 'aria-checked': String(r.selected), class: 'pcx-pop-row' + (r.selected ? ' sel' : ''), onclick: r.run },
    h('span', { class: 'pcx-pop-label', dir: /^[\d.,٠-٩٫×+\-\s]+$/.test(r.label) ? 'ltr' : 'auto' }, r.label), r.hint && !end ? h('span', { class: 'pcx-pop-hint', dir: 'ltr' }, r.hint) : null);
  const box = h('div', { class: 'pcx-pop-rowbox' }, main);
  if (r.remove) box.append(h('button', { type: 'button', class: 'pcx-pop-x', 'aria-label': t('pcxRemovePreset'), onclick: (e: Event) => { e.stopPropagation(); r.remove!(); } }, pcIcon('x', 13, 2.4)));
  else if (r.pin === 'is') box.append(h('span', { class: 'pcx-pop-pin is', role: 'img', 'aria-label': t('pcxDefaultSpeed') }, pcIcon('pin', 14, 2.4)));
  else if (r.pin) box.append(h('button', { type: 'button', class: 'pcx-pop-pin', 'aria-label': t('pcxSetDefaultSpeed'), title: t('pcxSetDefaultSpeed'), onclick: (e: Event) => { e.stopPropagation(); (r.pin as () => void)(); } }, pcIcon('pin', 14, 2.2)));
  return box;
}

/** The box a speed or a number of minutes is typed in; minutes or hours (×60) chosen beside it. */
function addInput(placeholder: string, units: [string, string] | null, add: (v: number) => boolean, suffix = ''): HTMLElement {
  let unit = 0;
  const input = h('input', { type: 'text', inputmode: 'decimal', class: 'pcx-pop-input', placeholder, 'aria-label': placeholder, dir: 'ltr', onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') submit(); } }) as HTMLInputElement;
  const submit = () => { const n = parseFloat(input.value.trim().replace(',', '.')); if (!Number.isFinite(n)) return; if (add(units && unit === 1 ? n * 60 : n)) input.value = ''; };
  const seg = units ? h('div', { class: 'pcx-pop-seg', role: 'radiogroup' }) : null;
  const drawSeg = () => seg?.replaceChildren(...units!.map((u, i) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(unit === i), class: unit === i ? 'on' : '', onclick: () => { unit = i; drawSeg(); } }, u)));
  drawSeg();
  return h('div', { class: 'pcx-pop-add' }, input, seg ?? h('span', { class: 'pcx-pop-suffix' }, suffix), h('button', { type: 'button', class: 'pcx-pop-addbtn', 'aria-label': t('pcxAddPreset'), onclick: submit }, pcIcon('plus', 15, 2.4)));
}
