// The profile font: the font one's own AniList profile page is shown in, in this app (AniList has no such field, so it
// is a setting of the app's — settings.profileFont — and travels in the settings backup). A Google Fonts family, asked
// for as its stylesheet while the page is shown and let go when it closes; the app's fonts stay after it, so Arabic
// and CJK keep theirs, and a family that does not load leaves the app's font. Other people's profiles are untouched.
// Loaded with the profile, only when one's own page has a font or the sheet is opened.
import { h, openSheet, toast } from '../ui/dom';
import { t } from '../i18n';
import { getSettings, updateSettings } from '../settings';

export const SUGGESTED_FONTS = ['Inter', 'Fraunces', 'Poppins', 'Space Grotesk', 'Playfair Display', 'DM Serif Display', 'JetBrains Mono', 'Lora'];
const FONT_RE = /^[A-Za-z0-9 ]{1,48}$/;
export const validFont = (v: string): boolean => FONT_RE.test(v);
/** A family never offered nor used in the app. */
const notOffered = (v: string): boolean => /^amiri\b/i.test(v.trim());
export const fontHref = (f: string): string => `https://fonts.googleapis.com/css2?family=${encodeURIComponent(f)}:wght@400;500;600;700&display=swap`;

/** The family set on a profile page (its stylesheet added to the page; none: the app's font again). Gives back what
 *  lets it go — the page's dispose calls it. A stylesheet that does not load leaves the app's font. */
export function applyFont(v: HTMLElement, family: string | undefined, onFail?: () => void): () => void {
  document.querySelectorAll('link[data-ap-font]').forEach((l) => l.remove());
  const f = (family ?? '').trim();
  const off = () => { v.classList.remove('ap-font'); v.style.removeProperty('--ap-font'); };
  if (!f || !validFont(f) || notOffered(f)) { off(); return () => undefined; }
  const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = fontHref(f); l.crossOrigin = 'anonymous'; l.dataset.apFont = f;
  // (The page may be put away whole under the next one and come back — main.ts —: its stylesheet goes and comes with it.)
  const place = () => { if (!v.isConnected) l.remove(); else if (!l.isConnected) document.head.append(l); };
  const seen = new ResizeObserver(place); seen.observe(v);
  l.onerror = () => { seen.disconnect(); l.remove(); off(); onFail?.(); };
  place();
  v.style.setProperty('--ap-font', `"${f}"`); v.classList.add('ap-font');
  return () => { seen.disconnect(); l.remove(); off(); };
}

/** The sheet: the family (a text field) and the suggestions; Save, or the app's font. */
export function fontSheet(onChange: (family: string | undefined) => void): void {
  const sh = openSheet(t('apFont'), t('close')); sh.el.classList.add('ap-panel', 'apfo-sheet');
  const input = h('input', { type: 'text', id: 'apfo-input', maxlength: '48', placeholder: 'Space Grotesk', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false', dir: 'ltr', 'aria-describedby': 'apfo-hint apfo-err' }) as HTMLInputElement; input.value = getSettings().profileFont ?? '';
  const err = h('p', { class: 'apfo-err', id: 'apfo-err', role: 'alert', hidden: true });
  const chips = h('div', { class: 'apfo-chips', role: 'group', 'aria-label': t('apFontSuggested') });
  const draw = () => chips.replaceChildren(...SUGGESTED_FONTS.map((f) => h('button', { type: 'button', class: 'chip' + (input.value.trim() === f ? ' on' : ''), 'aria-pressed': String(input.value.trim() === f), dir: 'ltr', onclick: () => { input.value = f; err.hidden = true; draw(); } }, f)));
  input.addEventListener('input', () => { err.hidden = true; draw(); });
  draw();
  const save = (value: string) => {
    const f = value.trim();
    const bad = f && !validFont(f) ? t('apFontBad') : f && notOffered(f) ? t('apFontNotOffered') : '';
    if (bad) { err.textContent = bad; err.hidden = false; input.focus(); return; }
    updateSettings({ profileFont: f || undefined }); sh.close(); onChange(f || undefined); toast(t('apFontSaved'));
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(input.value); } });
  sh.body.append(h('p', { class: 'ap-sheet-txt' }, t('apFontBody')),
    h('div', { class: 'field' }, h('label', { for: 'apfo-input' }, t('apFont')), input, h('span', { class: 'hint', id: 'apfo-hint' }, t('apFontHint'))), err,
    h('p', { class: 'apfo-sub' }, t('apFontSuggested')), chips);
  sh.actions.append(h('div', { class: 'ap-two' },
    h('button', { type: 'button', class: 'btn apfo-app', onclick: () => save('') }, t('apFontApp')),
    h('button', { type: 'button', class: 'btn ap-follow apfo-save', onclick: () => save(input.value) }, t('apSave'))));
}
