// The paste bar (Android; Settings › Downloads): coming back with a link or a magnet copied, a small bar offers to add
// it. The clipboard itself is read only when «Add» is tapped — until then only what the system says about it is looked
// at (downloads/clipHint.ts). Off while «Watch the clipboard» reads it by itself.
import { h, icon, toast } from './dom';
import { t } from '../i18n';
import { placePill, swipeAway } from './pill';
import { getSettings } from '../settings';
import { ktPlugin, clipboardText } from '../native';
import { parseRoute } from '../router';
import { clipOffer, type ClipHint } from '../downloads/clipHint';

const SEEN = 'kt.pasteBar.at'; const STAYS = 12_000;
type Plug = { clipHint?(): Promise<ClipHint> };
let bar: HTMLElement | null = null; let tick = 0; let wired = false; let leftAt = 0;
const hide = (): void => { window.clearInterval(tick); bar?.remove(); bar = null; };

export function showPasteBar(kind: 'link' | 'maybe', add: (text: string) => void): void {
  hide(); const gone = Date.now() + STAYS;
  const el = bar = h('div', { class: 'toast with-action undo-snack paste-bar', role: 'status' }, icon(kind === 'link' ? 'link' : 'paste'),
    h('span', { class: 'grow' }, kind === 'link' ? t('pbLink') : t('pbText')),
    h('button', { type: 'button', class: 'toast-act', onclick: async () => { hide(); const text = (await clipboardText()).trim(); const { parseSources } = await import('../engine'); if (parseSources(text).length) add(text); else toast(t('pbNone'), 'info', 4000); } }, t('pbAdd')),
    h('button', { type: 'button', class: 'toast-x', 'aria-label': t('dismiss'), title: t('dismiss'), onclick: hide }, icon('close')));
  swipeAway(el, hide); document.body.append(el); placePill(el); requestAnimationFrame(() => placePill(el));
  tick = window.setInterval(() => { if (!el.isConnected || Date.now() > gone) hide(); else placePill(el); }, 250);
}
export function startPasteBar(add: (text: string) => void): void {
  const p = ktPlugin() as unknown as Plug | null; if (wired || !p?.clipHint) return; wired = true;
  const look = async (): Promise<void> => {
    const s = getSettings(); if (s.pasteBar === false || s.clipboardWatch || document.visibilityState !== 'visible' || document.querySelector('.sheet, .kt-player:not(.kt-mini), .undo-snack')) return;
    // (Android says it only once the window has the focus.)
    await new Promise((r) => setTimeout(r, 700)); const c = await p.clipHint!().catch(() => null); const last = Number(localStorage.getItem(SEEN) ?? 0);
    const k = clipOffer(c, { leftAt, now: Date.now(), lastAt: last, onDownloads: parseRoute().name === 'downloads' }); if (!k) return;
    try { localStorage.setItem(SEEN, String(c!.at)); } catch { /* full */ } showPasteBar(k, add);
  };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { leftAt = Date.now(); hide(); } else void look(); }); void look();
}
