// One reorderable list for every place rows are put in order (the collections, a computer's home rows): each row
// moved by its handle three ways — dragged (mouse, pen or finger; the row follows, the others make room as it passes
// them, and it drops where it is let go), with
// Alt+↑ / Alt+↓ on the focused handle (the focus stays on it), or with its ↑ / ↓ buttons. Locked rows show a lock
// in place of the handle and never move, nor can another go above them. A short buzz on a phone when a drag starts
// and ends (and a longer one when a locked row is pressed). The caller keeps the order: `move(key, to)` and it draws
// the rows again (`set`).
import { h, icon, iconButton } from './dom';
import { reducedMotion, settle } from './drag';
import { slide } from './motion';
import { zoomOf } from './zoomOf';
import { t } from '../i18n';

export interface ReorderRow {
  key: string; label: string; locked?: boolean;
  /** A heading among the rows: not moved itself, and rows go past it (from one part of the list to the other). */ head?: boolean;
  /** The row's own parts, between the handle and the arrows. */ body: (Node | null | undefined)[];
  /** After the arrows (a switch, a delete). */ tail?: (Node | null | undefined)[];
  /** Under the row's line (another row of controls): the line is then wrapped in `lineClass`. */ below?: (Node | null | undefined)[];
}
export interface ReorderOpts {
  move: (key: string, to: number) => void;
  /** The handle's spoken name for a row. */ moveLabel: (label: string) => string;
  listClass?: string; rowClass?: string; lineClass?: string; handleClass?: string; lockedClass?: string;
  /** Said beside a locked row. */ lockedNote?: string;
}
export interface Reorder { el: HTMLElement; set(rows: ReorderRow[]): void }

const buzz = (ms: number) => { try { if (!document.documentElement.classList.contains('pc')) navigator.vibrate?.(ms); } catch { /* none */ } };

export function reorderList(o: ReorderOpts): Reorder {
  const el = h('div', { class: 'ro-list ' + (o.listClass ?? ''), role: 'list' });
  let rows: ReorderRow[] = [];
  const range = () => { const free = rows.map((r, i) => (r.locked || r.head ? -1 : i)).filter((i) => i >= 0); return { lo: free[0] ?? 0, hi: free[free.length - 1] ?? rows.length - 1 }; };
  const go = (key: string, to: number, focus: boolean) => {
    const from = rows.findIndex((r) => r.key === key); const { lo, hi } = range(); const dest = Math.max(lo, Math.min(hi, to));
    if (from < 0 || dest === from) return;
    o.move(key, dest);
    if (focus) requestAnimationFrame(() => el.querySelector<HTMLElement>(`[data-k="${CSS.escape(key)}"] .ro-handle`)?.focus());
  };
  // (A drag by the handle: the row follows the pointer; the others move aside to where they will be. Their places are
  // read once, when it starts: reading them again on every move laid the list out for each.)
  const drag = (e: PointerEvent, key: string) => {
    if (e.button !== 0) return; const handle = e.currentTarget as HTMLElement; const rowEl = handle.closest<HTMLElement>('.ro-row')!;
    const from = rows.findIndex((r) => r.key === key); const { lo, hi } = range();
    handle.setPointerCapture(e.pointerId); buzz(12); const y0 = e.clientY; let to = from;
    const others = [...el.children] as HTMLElement[]; const at = others.map((x) => x.getBoundingClientRect()); const top0 = el.getBoundingClientRect().top; const z = zoomOf(el);
    // (How far a row that is passed moves: the dragged row's height and the gap under or over it.)
    const near = at[from + 1] ?? at[from - 1]; const gap = near ? Math.max(0, from + 1 < at.length ? near.top - at[from].bottom : at[from].top - near.bottom) : 0; const step = at[from].height + gap;
    rowEl.classList.add('dragging'); el.classList.add('sorting');
    const mv = (ev: PointerEvent) => {
      const drift = el.getBoundingClientRect().top - top0;   // (the page scrolled under the pointer)
      rowEl.style.transform = `translateY(${(ev.clientY - y0 - drift) / z}px)`; to = from; const y = ev.clientY - drift;
      at.forEach((b, j) => { if (j === from || j < lo || j > hi) return; const mid = b.top + b.height / 2; if (j > from && y > mid) to = Math.max(to, j); if (j < from && y < mid) to = Math.min(to, j); });
      others.forEach((x, j) => { if (j === from) return; const by = j > from && j <= to ? -step : j < from && j >= to ? step : 0; const v = by ? `translateY(${by / z}px)` : ''; if (x.style.transform !== v) x.style.transform = v; });
    };
    const up = (ev: Event) => {
      handle.removeEventListener('pointermove', mv); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up);
      const home = () => { el.classList.remove('sorting'); others.forEach((x) => { if (x !== rowEl) x.style.transform = ''; }); if (reducedMotion()) { rowEl.classList.remove('dragging'); rowEl.style.transform = ''; } else settle(rowEl, { transform: '' }, 200, () => rowEl.classList.remove('dragging')); };
      if (ev.type !== 'pointerup' || to === from) { if (ev.type !== 'pointerup') el.classList.remove('sorting'); home(); return; }
      // (Drawn again by the caller, each row slides from where it is now — `set`. Should the caller keep the old order, all go back.)
      buzz(12); go(key, to, false); window.setTimeout(() => { if (rowEl.isConnected) home(); }, 400);
    };
    handle.addEventListener('pointermove', mv); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up);
  };
  const draw = () => {
    const { lo, hi } = range();
    el.replaceChildren(...rows.map((r, i) => {
      if (r.head) return h('div', { class: 'ro-head', role: 'listitem', 'data-k': r.key }, ...r.body);
      const cls = 'ro-row ' + (o.rowClass ?? '') + (r.locked ? ' ro-locked ' + (o.lockedClass ?? '') : '');
      let line: (Node | null | undefined)[];
      if (r.locked) {
        const lock = h('span', { class: 'ro-handle ro-lock ' + (o.handleClass ?? ''), 'aria-hidden': 'true' }, icon('lock'));
        lock.addEventListener('pointerdown', () => buzz(30));
        line = [lock, ...r.body, o.lockedNote ? h('small', { class: 'ro-note hl-note' }, o.lockedNote) : null, ...(r.tail ?? [])];
      } else {
        const handle = h('button', { type: 'button', class: 'icon-btn ro-handle ' + (o.handleClass ?? ''), 'aria-label': o.moveLabel(r.label), title: t('homeRowMoveHint') }, icon('menu'));
        handle.addEventListener('keydown', (e) => { if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return; e.preventDefault(); go(r.key, i + (e.key === 'ArrowUp' ? -1 : 1), true); });
        handle.addEventListener('pointerdown', (e) => drag(e, r.key));
        const upB = iconButton('arrowUp', t('moveUp'), () => go(r.key, i - 1, false)); upB.disabled = i <= lo; upB.classList.add('ro-up');
        const downB = iconButton('arrowDown', t('moveDown'), () => go(r.key, i + 1, false)); downB.disabled = i >= hi; downB.classList.add('ro-down');
        line = [handle, ...r.body, upB, downB, ...(r.tail ?? [])];
      }
      const kids = r.below?.length ? [h('div', { class: 'ro-line ' + (o.lineClass ?? '') }, ...line), ...r.below] : line;
      return h('div', { class: cls, role: 'listitem', 'data-k': r.key }, ...kids);
    }));
  };
  return { el, set(next) { const moved = rows.length > 0 && next.map((r) => r.key).join('\n') !== rows.map((r) => r.key).join('\n'); rows = next; el.classList.remove('sorting'); if (moved) slide(el, draw); else draw(); } };
}
