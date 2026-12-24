// The Downloads place's quick list on a computer (D12, after Harbor's downloads popover): hovered or right-clicked, a
// small panel beside the sidebar with the latest eight downloads — each its progress, pause or resume and cancel while
// under way, Show in folder and Remove once over — and «See all». Phones keep their floating bar (ui/dlFloat.ts).
import { h, icon, iconButton, toast } from './dom';
import { pushLayer } from './backstack';
import { t, localDigits, countNum } from '../i18n';
import { navigate } from '../router';
import { getEngine, displayName } from '../engine';
import type { Task } from '../engine/types';

let open: { el: HTMLElement; anchor: HTMLElement; close: () => void } | null = null;
const UNDER_WAY = new Set(['downloading', 'metadata', 'checking', 'queued', 'paused']);
const err = (e: unknown) => toast(String((e as Error)?.message ?? e), 'error');

/** Opens (or keeps open) the panel by `anchor`. A hover waits a moment first, and the pointer must still be there. */
export function dlPopover(anchor: HTMLElement, e: Event): void {
  if (open?.anchor === anchor) return;
  if (e.type === 'pointerenter') { window.setTimeout(() => { if (anchor.matches(':hover') && open?.anchor !== anchor) show(anchor, true); }, 450); return; }
  show(anchor, false);
}

function show(anchor: HTMLElement, hovered: boolean): void {
  open?.close();
  const list = h('div', { class: 'dlp-list' });
  const el = h('div', { class: 'dl-popover', role: 'dialog', 'aria-label': t('navDownloads') },
    h('div', { class: 'dlp-head' }, h('b', { class: 'grow' }, t('navDownloads')), h('button', { type: 'button', class: 'btn text small dlp-all', onclick: () => { close(); navigate('/'); } }, t('dlSeeAll'))), list);
  const eng = getEngine();
  const row = (x: Task): HTMLElement => {
    const pct = x.total > 0 ? Math.min(100, Math.round((x.done / x.total) * 100)) : x.state === 'done' ? 100 : 0; const live = UNDER_WAY.has(x.state);
    const line = x.state === 'paused' ? t('statePaused') : x.state === 'done' ? t('stateDone') : x.state === 'failed' ? t('stateFailed') : x.state === 'seeding' ? t('stateSeeding') : `${localDigits(pct)}%`;
    const acts = live
      ? [x.state === 'paused' ? iconButton('play', t('resume'), () => void eng.resume(x.id).catch(err)) : iconButton('pause', t('pause'), () => void eng.pause(x.id).catch(err)),
        iconButton('close', t('cancel'), () => void import('../views/downloads').then((m) => m.removeWithUndo([x], t('tasksRemoved', { n: countNum(1) }))))]
      : [...(x.state === 'done' ? [iconButton('folder', t('showInFolder'), () => void import('../views/folder').then((m) => m.showInFolder(x)).catch(err))] : []),
        iconButton('trash', t('removeTask'), () => void import('../views/downloads').then((m) => m.removeWithUndo([x], t('tasksRemoved', { n: countNum(1) }))))];
    return h('div', { class: `dlp-row state-${x.state}`, dataset: { id: x.id } },
      h('button', { type: 'button', class: 'dlp-main grow', onclick: () => { close(); navigate(`/task/${encodeURIComponent(x.id)}`); } },
        h('span', { class: 'dlp-name', dir: 'auto' }, displayName(x)),
        live ? h('span', { class: 'dlp-bar' }, h('i', { style: { inlineSize: `${pct}%` } })) : null,
        h('small', { class: 'dlp-line' }, line)),
      h('span', { class: 'dlp-acts' }, ...acts));
  };
  const draw = (ts: Task[]) => {
    const latest = ts.filter((x) => x.meta?.kind !== 'trailer').sort((a, b) => Number(UNDER_WAY.has(b.state)) - Number(UNDER_WAY.has(a.state)) || b.addedAt - a.addedAt).slice(0, 8);
    list.replaceChildren(...(latest.length ? latest.map(row) : [h('p', { class: 'hint' }, t('downloadsEmptyTitle'))]));
  };
  const place = () => {
    // (Beside the sidebar's edge, level with the item.)
    const r = anchor.getBoundingClientRect(); const side = (anchor.closest('.nav-rail') ?? anchor).getBoundingClientRect(); const rtl = document.documentElement.dir === 'rtl';
    el.style.top = `${Math.max(8, Math.min(r.top, innerHeight - el.offsetHeight - 8))}px`;
    if (rtl) { el.style.right = `${Math.round(innerWidth - side.left + 8)}px`; el.style.left = ''; } else { el.style.left = `${Math.round(side.right + 8)}px`; el.style.right = ''; }
  };
  let leaveTm = 0;
  const away = () => { window.clearTimeout(leaveTm); leaveTm = window.setTimeout(() => { if (!el.matches(':hover') && !anchor.matches(':hover') && !el.contains(document.activeElement)) close(); }, 400); };
  const onDown = (e: PointerEvent) => { if (!el.contains(e.target as Node) && !anchor.contains(e.target as Node)) close(); };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); anchor.focus(); } };
  const off = eng.onChange((ts) => { draw(ts); place(); });
  function close(): void { if (open?.el !== el) return; open = null; off(); unLayer(); window.clearTimeout(leaveTm); el.remove(); document.removeEventListener('pointerdown', onDown, true); window.removeEventListener('keydown', onKey, true); window.removeEventListener('hashchange', close); anchor.removeEventListener('pointerleave', away); }
  const unLayer = pushLayer({ kind: 'menu', name: 'downloads popover', back: () => { close(); return true; }, on: () => el.isConnected });
  open = { el, anchor, close };
  document.body.append(el); void eng.list().then((ts) => { if (open?.el === el) { draw(ts); place(); } }).catch(() => undefined); place();
  document.addEventListener('pointerdown', onDown, true); window.addEventListener('keydown', onKey, true); window.addEventListener('hashchange', close);
  if (hovered) { anchor.addEventListener('pointerleave', away); el.addEventListener('pointerleave', away); el.addEventListener('pointerenter', () => window.clearTimeout(leaveTm)); }
  else el.querySelector<HTMLElement>('.dlp-all')?.focus();
}
