// (S23) The auto-sync verdict over the player: after a sync nobody asked for in the panel (the automatic one when a
// subtitle comes on, or lining up with another subtitle on a stream), a chip at the top of the picture says what
// happened — «Checking the subtitle timing» while it runs, then «Subtitles synced» (by how much, with Looks right /
// Still off → Try again · Sync manually · Undo), «Subtitles may be off» (the best guess, Sync · Sync manually),
// «Different subtitle version» (Find more · Keep anyway), «Couldn't auto-sync» / «Sync is unavailable right now»
// (Try again · Sync manually). The chip opens and closes its card; it goes by itself (syncBarMath.ts dwellFor), held
// while the pointer or focus is on it. Its words follow the language; its card is mirrored in Arabic.
import { h } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { pcIcon } from './pc/icons';
import { dwellFor, type VerdictPhase } from './syncBarMath';

export interface VerdictHost {
  /** The move made or offered (s). */ by?: number; /** Lined up with this subtitle (S12), not with the sound. */ matched?: string;
  applyOffer(): void; retry(): void; manual(): void; undo(): void; feedback(up: boolean): void; findMore?(): void;
}
let el: HTMLElement | null = null; let timer = 0;
export function hideVerdict(): void { window.clearTimeout(timer); el?.remove(); el = null; }
export function showVerdict(root: HTMLElement, phase: VerdictPhase, host: VerdictHost): void {
  hideVerdict();
  let thumb: 'up' | 'down' | null = null; let held = false; let open = phase === 'synced' || phase === 'offer' || phase === 'wrong';
  const shift = host.by !== undefined && Math.abs(host.by) >= 0.05 ? `${host.by > 0 ? '+' : '−'}${localDigits(Math.abs(host.by).toFixed(1))}s` : '';
  const label = phase === 'analyzing' ? t('svAnalyzing') : phase === 'synced' ? (host.matched ? t('svMatched', { name: host.matched }) : t('svSynced')) : phase === 'offer' ? t('psMaybeOff') : phase === 'wrong' ? t('psWrongVersion') : phase === 'declined' ? t('svDeclined') : t('psSyncUnavailable');
  const lead = phase === 'analyzing' ? h('span', { class: 'kt-sv-spin' }, pcIcon('loader', 15, 2.4)) : phase === 'synced' ? h('span', { class: 'kt-sv-ok' }, pcIcon('check', 13, 2.6)) : h('i', { class: `kt-sv-dot ${phase}` });
  const chip = h('button', { type: 'button', class: 'kt-sv-chip', 'aria-expanded': phase === 'analyzing' ? undefined : String(open) }, lead, h('span', { class: 'kt-sv-label', role: 'status', 'aria-live': 'polite', dir: 'auto' }, label), phase === 'analyzing' ? null : pcIcon('chevronDown', 14, 2.2));
  const card = h('div', { class: 'kt-sv-card', dir: document.documentElement.dir || 'ltr' });
  const btn = (text: string, fn: () => void, primary = false, ic?: 'wand' | 'rotateCcw') => h('button', { type: 'button', class: 'kt-sv-btn' + (primary ? ' primary' : ''), onclick: fn }, ic ? pcIcon(ic, 14, 2.2) : null, h('span', { dir: 'auto' }, text));
  const shiftEl = () => (shift ? h('b', { dir: 'ltr' }, shift) : null);
  const body = (): HTMLElement[] => {
    if (phase === 'synced') {
      if (thumb === 'up') return [h('p', { class: 'kt-sv-ack', role: 'status' }, pcIcon('check', 14, 2.4), t('psThanks'))];
      if (thumb === 'down') return [h('p', null, h('b', null, t('psNotRight'))), h('div', { class: 'kt-sv-acts' }, btn(t('subsTryAgain'), () => { hideVerdict(); host.retry(); }, true, 'wand'), btn(t('psSyncManually'), () => { hideVerdict(); host.manual(); }), btn(t('undo'), () => { hideVerdict(); host.undo(); }, false, 'rotateCcw'))];
      const vote = (up: boolean) => h('button', { type: 'button', class: 'kt-sv-thumb' + (up ? '' : ' bad'), 'aria-label': up ? t('psLooksRight') : t('psStillOff'), title: up ? t('psLooksRight') : t('psStillOff'), onclick: () => { thumb = up ? 'up' : 'down'; host.feedback(up); draw(); arm(); } }, pcIcon(up ? 'thumbsUp' : 'thumbsDown', 16, 2.2));
      return [h('div', { class: 'kt-sv-vrow' }, h('p', { class: 'grow', dir: 'auto' }, shift ? `${t('psAdjustedBy')} ` : t('psAligned'), shiftEl()), vote(true), vote(false))];
    }
    if (phase === 'wrong') return [h('p', { dir: 'auto' }, t('psWrongHint')), h('div', { class: 'kt-sv-acts' }, ...(host.findMore ? [btn(t('psFindMore'), () => { hideVerdict(); host.findMore!(); }, true, 'wand')] : []), btn(t('psKeep'), () => hideVerdict()))];
    if (phase === 'offer') return [h('p', { dir: 'auto' }, shift ? `${t('psBestGuess')} ` : '', shiftEl(), shift ? '. ' : '', t('psApplyNudge')), h('div', { class: 'kt-sv-acts' }, btn(t('psSync'), () => { hideVerdict(); host.applyOffer(); }, true, 'wand'), btn(t('psSyncManually'), () => { hideVerdict(); host.manual(); }))];
    return [h('p', { dir: 'auto' }, phase === 'error' ? t('psSyncUnavailable') : t('psCouldntSync')), h('div', { class: 'kt-sv-acts' }, btn(t('subsTryAgain'), () => { hideVerdict(); host.retry(); }, true, 'wand'), btn(t('psSyncManually'), () => { hideVerdict(); host.manual(); }))];
  };
  const close = h('button', { type: 'button', class: 'kt-sv-x', 'aria-label': t('svDismiss'), title: t('svDismiss'), onclick: () => hideVerdict() }, pcIcon('x', 14, 2.2));
  const draw = () => { card.hidden = !open || phase === 'analyzing'; card.replaceChildren(close, ...body()); chip.setAttribute('aria-expanded', String(open)); };
  if (phase !== 'analyzing') chip.onclick = () => { open = !open; draw(); };
  const me = h('div', { class: 'kt-sv', dataset: { phase } }, chip, card); el = me;
  const arm = () => { window.clearTimeout(timer); const ms = dwellFor(phase, thumb); if (ms == null || held) return; timer = window.setTimeout(() => { if (el === me) hideVerdict(); }, ms); };
  me.addEventListener('pointerenter', () => { held = true; arm(); }); me.addEventListener('pointerleave', () => { held = false; arm(); });
  me.addEventListener('focusin', () => { held = true; arm(); }); me.addEventListener('focusout', () => { held = false; arm(); });
  draw(); root.append(me); arm();
}
