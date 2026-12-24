// Guided live sync (S6): a card at the side of the picture listing the subtitle's lines around now, the one on screen
// marked. Play; when a line is HEARD, press its «Heard now» (or Shift+H for the line on screen): the subtitle moves so
// that line shows now. A second line far from the first (3 s or more) also fixes a drift (a subtitle made for another
// frame rate); two too close, or a drift past 5 %, keep the latest alone, and say why. ±0.1 s nudges on top. Done keeps
// it (this video remembers it); Cancel puts back what was there. textSync.ts does the sums.
// (S6b) A line found by its words (the search lists every line that holds them; «Jump to now» back to the lines
// around now), «Jump here» plays from a line, «Fix one section» moves only the lines from one tapped line to another
// (the first line, the last, then «Heard now» on one inside it as it plays) — shown at once through the player's
// preview of the lines —, and «Save as a new subtitle» keeps the corrected lines as a track of their own, «Synced
// (SRT) · name», chosen with no delay. A section fixed needs the track: Done then saves it too. A styled subtitle is
// fixed whole (its sections would need its renderer to preview); it is saved as a styled file, re-timed.
import { h } from '../../ui/dom';
import { pushLayer } from '../../ui/backstack';
import { t, localDigits } from '../../i18n';
import { addPoint, evaluatePoints, timingOf, lineAt, deltaFn, putSection, shownCues, findLines, plainLine, type SyncPoint, type Section } from '../textSync';
import { pcIcon } from './icons';
import type { PlayerApi } from '../core';

export interface LiveSyncHost {
  /** The lines of the subtitle on now (its own times), or null when none can be read. */ cues(): { start: number; end: number; text: string }[] | null;
  timing(): { delay: number; rate: number }; setTiming(delay: number, rate: number, keep: boolean): void;
  /** (S6b) The lines shown instead of the track's own (shown times, no delay), or the track's own again (null). */ preview?(cues: { start: number; end: number; text: string }[] | null): void;
  /** A styled track (sections not offered). */ styled?(): boolean;
  /** Keep the corrected lines as a new track (`map`: own time → shown time; `shown`: the lines so): its name, or null. */
  save?(map: (t: number) => number, shown: { start: number; end: number; text: string }[]): Promise<string | null>;
  toast?(msg: string): void;
}
// (Held with its player's root: one left by a player that went away — next episode, Back — is closed, not kept.)
let cur: { root: HTMLElement; close(keep: boolean): void; heard(): void } | null = null;
const stale = (api: PlayerApi): void => { if (cur && !(cur.root === api.root && api.root.isConnected)) cur.close(false); };
export const closeLiveSync = (): void => cur?.close(false);
/** Shift+H: the line on screen is heard now (the card opened when it is not). */
export function heardNow(api: PlayerApi, host: LiveSyncHost): void { stale(api); if (!cur) openLiveSync(api, host); cur?.heard(); }
export function openLiveSync(api: PlayerApi, host: LiveSyncHost): void {
  stale(api); if (cur) return; const cues = host.cues(); const was = host.timing();
  const card = h('div', { class: 'pcx-ls', role: 'dialog', 'aria-label': t('psLiveSync'), dir: document.documentElement.dir || 'ltr' });
  if (!cues?.length) { card.append(h('header', { class: 'pcx-ls-head' }, h('b', null, t('psLiveSync')), h('button', { type: 'button', class: 'pcx-pop-close', 'aria-label': t('close'), onclick: () => close(false) }, pcIcon('x', 14, 2.2))), h('p', { class: 'pcx-pop-note', dir: 'auto' }, t('psLiveNoLines'))); }
  let points: SyncPoint[] = []; let nudge = 0; let secs: Section[] = [];
  let sectionMode = false; let range: { lo: number; hi: number | null } | null = null; let query = '';
  const styled = !!host.styled?.();
  // (A line's shown time: the points and nudge — or, before any point, the timing the card opened with and the nudge.)
  const base = (t0: number) => (points.length ? t0 + deltaFn(points, nudge)(t0) : was.rate * t0 + was.delay + nudge);
  const shown = () => shownCues(cues ?? [], base, secs);
  const apply = () => {
    if (secs.length && host.preview) { host.preview(shown()); host.setTiming(0, 1, false); }
    else { host.preview?.(null); const tm = points.length ? timingOf(points, nudge) : { delay: was.delay + nudge, rate: was.rate }; host.setTiming(tm.delay, tm.rate, false); }
    shownFrom = -2; paint();
  };
  const heardLine = (i: number) => {
    if (!cues?.[i]) return; const at = api.video.currentTime;
    // (A section chosen: only its lines move — by what this one heard asks, beyond the whole subtitle's timing.)
    if (sectionMode && range && range.hi !== null) { const lo = Math.min(range.lo, range.hi), hi = Math.max(range.lo, range.hi); secs = putSection(secs, { lo, hi, off: Math.round((at - base(cues[i].start)) * 1000) / 1000 }); range = null; sectionMode = false; secBtn.classList.remove('on'); secBtn.setAttribute('aria-pressed', 'false'); apply(); return; }
    points = addPoint(points, { t: cues[i].start, at }); nudge = 0; apply();
  };
  const pickRow = (i: number) => { if (!sectionMode) return; if (!range || range.hi !== null) range = { lo: i, hi: null }; else range = { lo: range.lo, hi: i }; shownFrom = -2; paint(); };
  const list = h('div', { class: 'pcx-ls-list' }); const state = h('p', { class: 'pcx-ls-state', 'aria-live': 'polite' }); const warn = h('p', { class: 'pcx-ls-warn', 'aria-live': 'polite' });
  const nv = h('span', { class: 'pcx-delay-v', dir: 'ltr' });
  const search = h('input', { type: 'search', class: 'pcx-ls-q', dir: 'auto', placeholder: t('lsSearch'), 'aria-label': t('lsSearch'), oninput: () => { query = search.value; shownFrom = -2; paint(); } }) as HTMLInputElement;
  // (Typing in the search is not the player's keys.)
  search.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); });
  const jumpNow = h('button', { type: 'button', class: 'pcx-sp-use pcx-ls-now', hidden: true, onclick: () => { query = ''; search.value = ''; shownFrom = -2; paint(); } }, pcIcon('arrowDown', 13, 2.6), t('lsJumpNow'));
  const secBtn = h('button', { type: 'button', class: 'pcx-sp-use ghost pcx-ls-sec', 'aria-pressed': 'false', disabled: styled || !host.preview, title: styled ? t('lsSecStyled') : t('lsSection'), onclick: () => { sectionMode = !sectionMode; range = null; secBtn.classList.toggle('on', sectionMode); secBtn.setAttribute('aria-pressed', String(sectionMode)); shownFrom = -2; paint(); } }, pcIcon('scissors', 13, 2.2), t('lsSection')) as HTMLButtonElement;
  const resetBtn = h('button', { type: 'button', class: 'pcx-sp-use ghost pcx-ls-reset', onclick: () => { points = []; nudge = 0; secs = []; range = null; host.preview?.(null); host.setTiming(was.delay, was.rate, false); shownFrom = -2; paint(); } });
  let shownFrom = -1; let shownKey = '';
  const hilite = (text: string): (string | HTMLElement)[] => {
    const w = query.trim().toLocaleLowerCase(); if (!w) return [text]; const low = text.toLocaleLowerCase(); const out: (string | HTMLElement)[] = []; let i = 0;
    for (let k = low.indexOf(w); k >= 0; k = low.indexOf(w, i)) { if (k > i) out.push(text.slice(i, k)); out.push(h('mark', null, text.slice(k, k + w.length))); i = k + w.length; }
    if (i < text.length) out.push(text.slice(i)); return out;
  };
  const paint = () => {
    if (!cues?.length) return;
    const sh = shown(); const i = Math.max(0, lineAt(sh, api.video.currentTime));
    const found = query.trim() ? findLines(cues, query) : null;
    const key = found ? `q:${query}:${i}` : `w:${i}`;
    if (shownFrom === -2 || key !== shownKey) {
      shownFrom = i; shownKey = key; const from = Math.max(0, i - 2);
      const idxs = found ?? cues.slice(from, from + 7).map((_, k) => from + k);
      const lo = range ? Math.min(range.lo, range.hi ?? range.lo) : -1, hi = range ? Math.max(range.lo, range.hi ?? range.lo) : -1;
      list.replaceChildren(...(found && !found.length ? [h('p', { class: 'pcx-pop-note', dir: 'auto' }, t('lsNoMatch'))] : idxs.map((idx) => { const c = cues[idx];
        const inSec = secs.some((s) => idx >= s.lo && idx <= s.hi);
        return h('div', { class: 'pcx-ls-row' + (idx === i ? ' now' : '') + (idx >= lo && idx <= hi ? ' range' : '') + (inSec ? ' fixed' : '') + (sectionMode ? ' pick' : ''), dataset: { i: String(idx) }, onclick: (e: Event) => { if ((e.target as HTMLElement).closest('button')) return; pickRow(idx); } },
          h('span', { class: 'pcx-ls-time', dir: 'ltr' }, fmt(sh[idx].start)), h('span', { class: 'pcx-ls-text', dir: 'auto' }, ...hilite(plainLine(c.text))),
          h('button', { type: 'button', class: 'pcx-ls-jump', 'aria-label': t('lsJump'), title: t('lsJump'), onclick: () => { api.video.currentTime = Math.max(0, sh[idx].start - 0.2); query = ''; search.value = ''; shownFrom = -2; paint(); } }, pcIcon('play', 12, 2.4)),
          h('button', { type: 'button', class: 'pcx-sp-use', onclick: () => heardLine(idx) }, t('psHeardNow'))); })));
    }
    jumpNow.hidden = !found;
    state.textContent = sectionMode ? (!range ? t('lsSecFirst') : range.hi === null ? t('lsSecLast') : t('lsSecHear')) : points.length === 0 ? t('psLiveStep1') : points.length === 1 ? t('psLiveStep2') : t('psLiveStep3');
    const ev = evaluatePoints(points); warn.textContent = ev.gapSec !== null ? t('psLiveTooClose', { s: localDigits(ev.gapSec) }) : ev.slopePct !== null ? t('psLiveTooSteep', { p: localDigits(ev.slopePct) }) : ''; warn.hidden = !warn.textContent;
    const tm = points.length ? timingOf(points, nudge) : { delay: was.delay + nudge, rate: was.rate };
    nv.textContent = `${tm.delay > 0 ? '+' : tm.delay < 0 ? '−' : ''}${localDigits(Math.abs(tm.delay).toFixed(2))} s${Math.abs(tm.rate - 1) > 1e-5 ? ` · ×${localDigits(tm.rate.toFixed(4))}` : ''}`;
    resetBtn.replaceChildren(pcIcon('rotateCcw', 12, 2.2), secs.length ? t('lsSecCount', { n: localDigits(secs.length) }) : t('reset'));
  };
  const fmt = (s: number) => { const v = Math.max(0, s); const m = Math.floor(v / 60); return localDigits(`${m}:${String(Math.floor(v % 60)).padStart(2, '0')}`); };
  const nb = (d: number) => h('button', { type: 'button', class: 'pcx-delay-step', dir: 'ltr', onclick: () => { nudge = Math.round((nudge + d) * 100) / 100; apply(); } }, `${d > 0 ? '+' : '−'}${localDigits('0.1')}s`);
  const save = async (): Promise<boolean> => {
    if (!host.save || !cues?.length) return false; const name = await host.save((t0) => base(t0), shown());
    if (!name) return false; host.toast?.(t('lsSaved', { name })); return true;
  };
  if (cues?.length) card.append(
    h('header', { class: 'pcx-ls-head' }, pcIcon('audioLines', 15, 2.2), h('b', { class: 'grow' }, t('psLiveSync')), nv),
    state, warn, h('div', { class: 'pcx-ls-qrow' }, pcIcon('search', 14, 2.2), search, jumpNow), list,
    h('div', { class: 'pcx-delay-steps', dir: 'ltr' }, nb(-0.1), h('i'), nb(0.1)),
    h('div', { class: 'pcx-ls-tools' }, secBtn, ...(host.save ? [h('button', { type: 'button', class: 'pcx-sp-use ghost pcx-ls-save', onclick: () => { void save().then((ok) => { if (ok) close(true, true); }); } }, pcIcon('save', 12, 2.2), t('lsSave'))] : [])),
    h('div', { class: 'pcx-ls-foot' }, resetBtn, h('span', { class: 'grow' }),
      h('button', { type: 'button', class: 'pcx-sp-use ghost', onclick: () => close(false) }, t('cancel')), h('button', { type: 'button', class: 'pcx-sp-use pcx-ls-done', onclick: () => { if (secs.length && host.save) void save().then((ok) => close(true, ok)); else close(true); } }, pcIcon('check', 12, 2.6), t('psDone'))));
  const tick = window.setInterval(() => { if (!card.isConnected) { close(false); return; } paint(); }, 250);
  const onKey = (e: KeyboardEvent) => { if (e.key !== 'Escape') return; e.preventDefault(); e.stopImmediatePropagation(); close(false); };
  window.addEventListener('keydown', onKey, true);
  /** keep: the timing stays (this video remembers it); saved: a new track took it (its own timing set by the host). */
  function close(keep: boolean, saved = false) {
    if (!cur) return; cur = null; unLayer(); window.clearInterval(tick); window.removeEventListener('keydown', onKey, true); card.remove(); api.holdChrome(false, 'panel');
    if (saved) return; host.preview?.(null);
    const tm = host.timing(); if (keep && !secs.length) host.setTiming(tm.delay, tm.rate, true); else host.setTiming(was.delay, was.rate, false);
  }
  const unLayer = pushLayer({ kind: 'menu', name: 'player live sync', back: () => { close(false); return true; }, on: () => card.isConnected });
  cur = { root: api.root, close, heard: () => { if (!cues?.length) return; const i = lineAt(shown(), api.video.currentTime); if (i >= 0) heardLine(i); } };
  api.root.append(card); api.holdChrome(true, 'panel'); paint();
}
