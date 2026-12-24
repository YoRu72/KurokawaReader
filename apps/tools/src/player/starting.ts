// The player's first moment for a stream that is not ready yet (a release still being found, its details still coming,
// an online address still being asked for): the player's own black screen opens at once, from wherever the user is,
// with a back button, a spinner and a line that says what is happening. Back (the button, the system's back, the
// Escape key) stops the start cleanly and leaves the page exactly as it was. When the stream is ready the real player
// takes the screen (`handover`); its own guard (streamGuard.ts) goes on from there. A start that cannot be made shows
// the same sheet the guard shows — Try again, Back and, when there is another stream to choose, «Another stream».
import { h, icon, iconButton } from '../ui/dom';
import { standing } from '../ui/over';
import { t } from '../i18n';
import { pushLayer } from '../ui/backstack';
import { notePlayerOpen, playerClosed } from './returnTo';
import { openMenu } from './menu/host';

export interface Start {
  /** Back was pressed (or the start was closed): nothing more should be asked for. */
  readonly cancelled: boolean;
  /** What is happening now, and how far (0–100) when it is known. */
  status(text: string, pct?: number): void;
  /** The start could not be made: the sheet with Try again / Back (/ Another stream). */
  fail(why: string, o: { retry?: () => void; another?: () => void; /** The sheet's title (default: the stream stopped). */ title?: string; /** One more way out (a trailer's «Watch on YouTube»). */ extra?: { label: string; icon: string; run: () => void } }): void;
  /** The real player took over: this screen goes without a trace (no «back to the page»). */
  handover(): void;
  /** Closed from outside (nothing to tell the opener). */
  close(): void;
  /** A countdown (3-2-1) over the screen: true when it ran out, false when a key or a touch stopped it. */
  countdown(secs: number, text: (n: number) => string): Promise<boolean>;
}
export function openStart(o: { title: string; meta?: { anilistId?: number; episode?: number }; onCancel: () => void; /** The page's sheet put back when the start is left (the chooser the stream was picked in). */ after?: () => void }): Start {
  notePlayerOpen(o.meta);
  let gone = false; let handed = false; let cancelled = false; let failed = false; let sheetClose: (() => void) | null = null;
  const line = h('div', { class: 'kt-wait kt-start-line', role: 'status', 'aria-live': 'polite' }, t('streamStarting'));
  const bar = h('div', { class: 'kt-start-bar', hidden: true }, h('i'));
  const root = h('div', { class: 'player-view kt-player kt-start', role: 'dialog', 'aria-label': o.title },
    h('div', { class: 'kt-top' }, iconButton('back', t('back'), () => cancel()), h('span', { class: 'kt-title grow', dir: 'auto' }, o.title)),
    h('div', { class: 'kt-centre busy' }, line, bar),
    h('div', { class: 'kt-start-actions' }, h('button', { type: 'button', class: 'btn tonal', onclick: () => cancel() }, t('cancel'))));
  const unBack = pushLayer({ kind: 'player', name: 'player start', on: () => root.isConnected, back: () => { cancel(); return true; } });
  document.body.append(root); standing();
  function end() { if (gone) return; gone = true; sheetClose?.(); sheetClose = null; unBack(); root.remove(); standing(); }
  function cancel() { if (gone) return; cancelled = true; end(); o.onCancel(); playerClosed({ watched: false, meta: o.meta, at: location.hash }); o.after?.(); }
  return {
    get cancelled() { return cancelled || (gone && !handed); },
    status(text, pct) { if (gone) return; line.textContent = text; if (pct !== undefined && isFinite(pct)) { bar.hidden = false; (bar.firstChild as HTMLElement).style.width = `${Math.max(3, Math.min(100, Math.round(pct)))}%`; } },
    fail(why, a) {
      if (gone || sheetClose) return; failed = true; root.querySelector('.kt-centre')?.classList.remove('busy');
      // (The sheet put away without a choice — its close button, the scrim, Escape, Back — is Back: no dead black screen left behind.)
      let acted = false;
      const sh = openMenu(a.title ?? t('streamDeadTitle'), { stack: true, onClose: () => { sheetClose = null; if (!acted) cancel(); } }); sheetClose = sh.close; sh.body.classList.add('kt-problem');
      const act = (label: string, ic: string, cls: string, fn: () => void) => h('button', { type: 'button', class: `btn ${cls}`, onclick: () => { acted = true; sh.close(); fn(); } }, icon(ic), label);
      sh.body.append(h('p', { class: 'kt-problem-msg', dir: 'auto' }, why), h('div', { class: 'ext-error-actions' },
        ...(a.retry ? [act(t('streamRetry'), 'refresh', 'primary', () => { failed = false; root.querySelector('.kt-centre')?.classList.add('busy'); line.textContent = t('streamStarting'); a.retry!(); })] : []),
        ...(a.extra ? [act(a.extra.label, a.extra.icon, 'tonal', () => { const run = a.extra!.run; cancel(); run(); })] : []),
        act(t('streamBack'), 'back', 'tonal', () => cancel()),
        ...(a.another ? [act(t('streamAnother'), 'list', 'tonal', () => { cancelled = true; end(); o.onCancel(); playerClosed({ watched: false, meta: o.meta, at: location.hash }); a.another!(); })] : [])));
    },
    handover() { if (!failed) { handed = true; end(); } },
    countdown(secs, text) {
      return new Promise<boolean>((resolve) => {
        if (gone) { resolve(false); return; }
        let n = secs; const centre = root.querySelector('.kt-centre') as HTMLElement; centre.classList.remove('busy'); root.classList.add('counting');
        const big = h('b', { class: 'kt-count-big', 'aria-hidden': 'true' }, String(n)); const hint = h('small', { class: 'kt-count-hint' }, t('nextAnyInput'));
        line.textContent = text(n); centre.prepend(big); centre.append(hint);
        let timer = 0; let settled = false;
        const done = (v: boolean) => { if (settled) return; settled = true; window.clearInterval(timer); window.removeEventListener('keydown', onInput, true); window.removeEventListener('pointerdown', onInput, true); big.remove(); hint.remove(); root.classList.remove('counting'); centre.classList.add('busy');
          // (A press on Back is Back, not «choose another»: its click lands first.)
          if (v) resolve(true); else window.setTimeout(() => resolve(false), 300); };
        const onInput = () => done(false);
        window.addEventListener('keydown', onInput, true); window.addEventListener('pointerdown', onInput, true);
        timer = window.setInterval(() => { if (gone) { done(false); return; } n--; if (n <= 0) { done(true); return; } big.textContent = String(n); line.textContent = text(n); }, 1000);
      });
    },
    close() { end(); },
  };
}
