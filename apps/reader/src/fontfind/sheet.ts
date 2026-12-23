// The font sheet: Find, My fonts and — with a book open — This book. Loaded when it is opened.
import { h, openSheet } from '../ui/dom';
import { ensureStyle } from '../ui/lazycss';
import { t, localDigits } from '../i18n';
import { listFonts } from '../fonts';
import CSS_TEXT from './fontfind.lazy.css' with { type: 'text' };
import { lackCount, onOpenBook, openBook } from './open';
import { findPart } from './find';
import { minePart } from './mine';
import { bookPart } from './thisbook';
import { stopTrial } from './trial';
import type { Ctx, FontTab, Part } from './bits';
import { engine } from './engine';

export function fontSheet(first: FontTab = 'find', o: { q?: string; onClose?: () => void } = {}): void {
  ensureStyle('kr-fontfind-css', CSS_TEXT); stopTrial(); const parts = new Map<FontTab, Part>(); let tab: FontTab = first;
  const sh = openSheet(t('fonts'), t('close'), { onClose: () => { off(); stopTrial(); for (const p of parts.values()) p.dispose?.(); o.onClose?.(); } }); sh.el.classList.add('ff-sheet');
  const tabs = h('div', { class: 'segmented ff-tabs', role: 'tablist' }); const at = new Map<FontTab, number>(); const c: Ctx = { el: sh.el, close: () => sh.close(), go };
  sh.el.insertBefore(tabs, sh.body); sh.actions.remove();
  const make = (x: FontTab): Part => { let p = parts.get(x); if (!p) { p = x === 'find' ? findPart(c) : x === 'mine' ? minePart(c) : bookPart(c); parts.set(x, p); } return p; };
  const drawTabs = (): void => { const n = lackCount(); const l: [FontTab, string][] = [['find', t('ffFind')], ['mine', t('ffMine')], ...(openBook() ? [['book', n ? `${t('ffThisBook')} · ${localDigits(n)}` : t('ffThisBook')] as [FontTab, string]] : [])];
    tabs.replaceChildren(...l.map(([id, label]) => h('button', { type: 'button', role: 'tab', 'data-tab': id, 'aria-selected': String(id === tab), 'aria-pressed': String(id === tab), onclick: () => go(id) }, label))); };
  function go(x: FontTab, o2?: { q?: string }): void { at.set(tab, sh.body.scrollTop); tab = x === 'book' && !openBook() ? 'find' : x; drawTabs(); const p = make(tab); sh.body.replaceChildren(p.el); p.draw(); p.shown?.(o2); sh.body.scrollTop = o2 ? 0 : at.get(tab) ?? 0; }
  const off = onOpenBook(drawTabs); void listFonts().then(() => go(first, o.q ? { q: o.q } : undefined));
  // (The sources' lists renewed now and then, over Wi-Fi only: a search then finds without asking.)
  void engine().then((e) => e.renew()).catch(() => undefined);
}
