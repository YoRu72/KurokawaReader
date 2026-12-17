// A controller's on-screen keyboard: A on a text field (or on it under the pointer) opens it at the bottom of the
// screen; the D-pad moves over its keys and A types one; X erases, Y types a space, B closes it. Two layouts, Latin and
// Arabic, the first the app's language's. The system's own keyboard is kept shut meanwhile (inputmode none). The
// keys go in as typing would: the field's value at its caret, then its «input» event; Search sends Enter.
import { h } from './dom';
import { t, getLang } from '../i18n';
import { KBD_ROWS, typeAt } from './padMap';

export type TextField = HTMLInputElement | HTMLTextAreaElement;
const TEXT_TYPES = /^(text|search|email|url|tel|password|number)$/i;
export const isTextField = (e: unknown): e is TextField => e instanceof HTMLTextAreaElement || (e instanceof HTMLInputElement && TEXT_TYPES.test(e.type || 'text'));

let open: { el: HTMLElement; input: TextField; mode: string | null } | null = null;
/** The keyboard on screen, if it is. */
export const keyboardEl = (): HTMLElement | null => (open && open.el.isConnected ? open.el : null);

/** One key into the field: a character, 'Backspace' or 'Enter'. */
export function typeInto(input: TextField, key: string): void {
  if (key === 'Enter') { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true })); input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', bubbles: true })); input.form?.requestSubmit?.(); return; }
  let start = input.value.length; let end = start;
  try { start = input.selectionStart ?? start; end = input.selectionEnd ?? start; } catch { /* a type with no selection */ }
  const n = typeAt(input.value, start, end, key);
  // (The prototype's setter, so a field that watches its value sees the change as typed.)
  Object.getOwnPropertyDescriptor(input instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype, 'value')?.set?.call(input, n.value);
  input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: key === 'Backspace' ? 'deleteContentBackward' : 'insertText', data: key === 'Backspace' ? null : key }));
  try { input.setSelectionRange(n.caret, n.caret); } catch { /* idem */ }
}

export function closeKeyboard(): void {
  const o = open; if (!o) return; open = null;
  if (o.mode === null) o.input.removeAttribute('inputmode'); else o.input.setAttribute('inputmode', o.mode);
  o.el.classList.remove('in'); window.setTimeout(() => o.el.remove(), 220);
  if (o.input.isConnected) o.input.focus({ preventScroll: true });
}

export function openKeyboard(input: TextField): void {
  if (open?.input === input && keyboardEl()) return; closeKeyboard();
  const mode = input.getAttribute('inputmode'); input.setAttribute('inputmode', 'none');
  let layout: 'latin' | 'arabic' = getLang() === 'ar' ? 'arabic' : 'latin';
  const press = (b: HTMLElement, key: string) => { b.classList.add('hit'); window.setTimeout(() => b.classList.remove('hit'), 120); typeInto(input, key); };
  const key = (k: string) => { const b = h('button', { type: 'button', class: 'pk-key' }, k); b.addEventListener('click', () => press(b, k)); return b; };
  const rows = h('div', { class: 'pk-rows' });
  const draw = () => rows.replaceChildren(h('div', { class: 'pk-row' }, ...'1234567890'.split('').map(key)), ...KBD_ROWS[layout].map((r) => h('div', { class: 'pk-row', lang: layout === 'arabic' ? 'ar' : 'en' }, ...[...r].map(key))));
  draw();
  const wide = (label: Node | string, cls: string, act: (b: HTMLElement) => void, aria?: string) => { const b = h('button', { type: 'button', class: `pk-key pk-wide ${cls}`, ...(aria ? { 'aria-label': aria } : {}) }, label); b.addEventListener('click', () => act(b)); return b; };
  const langBtn = wide(layout === 'arabic' ? 'ABC' : 'أبت', 'pk-lang', () => { layout = layout === 'arabic' ? 'latin' : 'arabic'; langBtn.textContent = layout === 'arabic' ? 'ABC' : 'أبت'; draw(); }, t('kbLayout'));
  const el = h('div', { class: 'pad-kbd', role: 'dialog', 'aria-label': t('kbTitle'), dir: 'ltr' }, rows,
    h('div', { class: 'pk-row' }, langBtn,
      wide(t('kbSpace'), 'pk-space', (b) => press(b, ' ')),
      wide('⌫', 'pk-bs', (b) => press(b, 'Backspace'), t('kbErase')),
      wide(t('search'), 'pk-enter', (b) => { press(b, 'Enter'); closeKeyboard(); }),
      wide(t('close'), 'pk-close', () => closeKeyboard())));
  document.body.append(el); open = { el, input, mode };
  requestAnimationFrame(() => el.classList.add('in'));
  el.querySelector<HTMLElement>('.pk-key')?.focus({ preventScroll: true });
  // (The field gone — the page left —: the keyboard with it.)
  const mo = new MutationObserver(() => { if (!input.isConnected || !el.isConnected) { mo.disconnect(); if (open?.el === el) closeKeyboard(); } });
  mo.observe(document.body, { childList: true, subtree: true });
}
/** A controller button while the keyboard is open: handled here (true) or not. */
export function keyboardButton(b: 'erase' | 'space' | 'close'): boolean {
  const o = open; if (!o || !keyboardEl()) return false;
  if (b === 'close') closeKeyboard(); else typeInto(o.input, b === 'erase' ? 'Backspace' : ' ');
  return true;
}
