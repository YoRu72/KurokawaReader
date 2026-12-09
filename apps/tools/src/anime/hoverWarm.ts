// A show's card pointed at with a mouse (or reached with the keyboard) for a moment warms its page: the show asked for
// ahead, through the one AniList queue (anilist.ts warmMedia: only when AniList is free, a few a minute, behind every
// screen's request), so the page opens from it. Leaving the card before FETCH_INTENT_MS asks nothing; leaving it while
// the request still waits in the queue drops it.
import { warmMedia } from '../anilist';

const FETCH_INTENT_MS = 150;
const SEL = '.anime-card, .dc-poster, .dc-cont';
const finePointer = (): boolean => { try { return matchMedia('(hover: hover) and (pointer: fine)').matches; } catch { return false; } };
/** The show a card opens («123», or a continue card's «p123» / «n123»), or none. */
const idOf = (el: Element): number => { const m = /^[pn]?(\d+)$/.exec(el.getAttribute('data-key') ?? ''); return m ? Number(m[1]) : 0; };

/** Watches the cards inside `root`; returns what stops it. */
export function hoverWarm(root: HTMLElement): () => void {
  let card: Element | null = null; let timer = 0; let ctl: AbortController | null = null;
  const leave = (): void => { window.clearTimeout(timer); timer = 0; ctl?.abort(); ctl = null; card = null; };
  const enter = (el: Element): void => {
    if (el === card) return; leave(); const id = idOf(el); if (!id) return;
    card = el; const c = ctl = new AbortController();
    timer = window.setTimeout(() => { timer = 0; if (document.visibilityState === 'visible' && el.isConnected) void warmMedia(id, c.signal); }, FETCH_INTENT_MS);
  };
  const over = (e: PointerEvent): void => { if (e.pointerType !== 'mouse' || e.buttons !== 0 || !finePointer()) return; const el = (e.target as Element | null)?.closest?.(SEL); if (el && root.contains(el)) enter(el); };
  const out = (e: PointerEvent): void => { if (card && !card.contains(e.relatedTarget as Node | null)) leave(); };
  const focus = (e: FocusEvent): void => { const el = (e.target as Element | null)?.closest?.(SEL); if (el && el.matches(':focus-visible')) enter(el); };
  const blur = (e: FocusEvent): void => { if (card && !card.contains(e.relatedTarget as Node | null)) leave(); };
  root.addEventListener('pointerover', over); root.addEventListener('pointerout', out); root.addEventListener('focusin', focus); root.addEventListener('focusout', blur);
  return () => { leave(); root.removeEventListener('pointerover', over); root.removeEventListener('pointerout', out); root.removeEventListener('focusin', focus); root.removeEventListener('focusout', blur); };
}
