// Settings → Appearance → «Interface font»: the font pairs as tiles (a heading word in the pair's display face, a line
// in its text face), the fonts of the reader's own (the app's fonts) with their remove, and a tile to add one. A font
// that does not load is marked, never taken. theme/uiFont.ts applies the choice.
import { h, icon, iconButton, openSheet, toast } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import { db } from '../db';
import { UI_PAIRS, pairOf, loadPairCss, type UiPair } from '../theme/uiFont';

const SPECIMEN = 'The quick brown fox jumps over the lazy dog';
const CSS = `
.kt-uif-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px; margin-top: 10px; }
.kt-uif-tile { position: relative; display: flex; flex-direction: column; gap: 8px; min-width: 0; padding: 14px; border: 1px solid color-mix(in srgb, var(--md-on-surface) 14%, transparent); border-radius: var(--sh-md, 14px); background: var(--md-surface-container, transparent); color: var(--md-on-surface); font: inherit; text-align: start; cursor: pointer; }
.kt-uif-tile:hover { border-color: color-mix(in srgb, var(--md-on-surface) 38%, transparent); }
.kt-uif-tile:focus-visible { outline: 2px solid var(--md-primary); outline-offset: 2px; }
.kt-uif-tile[aria-checked='true'] { border-color: var(--md-primary); box-shadow: inset 0 0 0 1px var(--md-primary); }
.kt-uif-tile .kt-uif-head { display: flex; align-items: center; gap: 6px; font-weight: 600; font-size: 14px; padding-inline-end: 34px; }
.kt-uif-tile .kt-uif-head svg { flex: none; width: 18px; height: 18px; color: var(--md-primary); }
.kt-uif-word, .kt-uif-line { text-align: match-parent; }
.kt-uif-word { font-size: 26px; font-weight: 500; line-height: 1.05; letter-spacing: -.01em; overflow-wrap: anywhere; }
.kt-uif-line { font-size: 14px; line-height: 1.4; color: var(--md-on-surface-variant, inherit); }
.kt-uif-blurb { font-size: 12.5px; color: var(--md-on-surface-variant, inherit); opacity: .85; }
.kt-uif-tile .kt-uif-del { position: absolute; top: 6px; inset-inline-end: 6px; }
.kt-uif-tile.broken { border-color: var(--md-error, #d32f2f); }
.kt-uif-tile.broken .kt-uif-blurb { color: var(--md-error, #d32f2f); opacity: 1; }
.kt-uif-add { align-items: center; justify-content: center; text-align: center; border-style: dashed; min-height: 120px; }
.kt-uif-add svg { width: 22px; height: 22px; }
`;

/** A font of the app's fonts loaded under a face of its own for its tile; false when it does not load. */
const tileFaces = new Map<string, Promise<boolean>>();
function tileFace(id: string): Promise<boolean> {
  let p = tileFaces.get(id);
  if (!p) { p = (async () => { const b = await db.getFile(`font:${id}`); if (!b) return false; const f = new FontFace(`KT UIP ${id}`, await b.arrayBuffer()); await f.load(); document.fonts.add(f); return true; })().catch(() => false); tileFaces.set(id, p); }
  return p;
}

/** The name a pair is shown by. */
export const pairName = (p: UiPair): string => (p.id === 'default' ? t('uifDefault') : p.id === 'system' ? t('uifSystem') : p.name);
const BLURB: Record<string, Parameters<typeof t>[0]> = { default: 'uifBlurbDefault', 'sentient-switzer': 'uifBlurbSentient', 'fraunces-inter': 'uifBlurbFraunces', 'general-sans': 'uifBlurbGeneral', 'cabinet-switzer': 'uifBlurbCabinet', plex: 'uifBlurbPlex', 'plus-jakarta': 'uifBlurbJakarta', system: 'uifBlurbSystem' };

/** The current choice in a few words (the row's button). */
export function uiFontNow(): string { const s = getSettings(); return s.uiFontOwn ? s.uiFontOwn : pairName(pairOf(s.uiFontPair)); }

export function openUiFontSheet(changed: () => void): void {
  if (!document.getElementById('kt-uif-css')) document.head.append(h('style', { id: 'kt-uif-css' }, CSS));
  const sh = openSheet(t('uifRow'), t('close')); sh.el.classList.add('p12-solid');
  UI_PAIRS.forEach(loadPairCss);
  const grid = h('div', { class: 'kt-uif-grid', role: 'radiogroup', 'aria-label': t('uifRow') });
  const file = h('input', { type: 'file', hidden: true, accept: '.ttf,.otf,.woff,.woff2', onchange: async (e: Event) => {
    const fs = Array.from((e.target as HTMLInputElement).files ?? []); (e.target as HTMLInputElement).value = ''; if (!fs.length) return;
    const F = await import('../player/fonts'); const before = new Set((await F.library()).map((x) => x.id)); const n = await F.addFonts(fs);
    if (!n) { toast(t('uifNotFont'), 'error'); return; }
    const added = (await F.library()).find((x) => !before.has(x.id)); toast(t('fontsAdded', { n: localDigits(n) }));
    if (added?.families[0]) await pickOwn(added.id, added.families[0]); else void draw();
  } }) as HTMLInputElement;
  const pick = (id: string) => { updateSettings({ uiFontPair: id === 'default' ? undefined : id, uiFontOwn: undefined }); changed(); void draw(); };
  const pickOwn = async (id: string, fam: string) => {
    if (!(await tileFace(id))) { toast(t('fontBrokenHint'), 'error'); void draw(); return; }
    updateSettings({ uiFontOwn: fam }); changed(); void draw();
  };
  const tile = (on: boolean, head: string, word: string, line: string, blurb: string, faces: { display: string; sans: string }, onclick: () => void, extra?: HTMLElement, broken = false) =>
    h('div', { class: 'kt-uif-tile' + (broken ? ' broken' : ''), role: 'radio', tabindex: 0, 'aria-checked': String(on), title: broken ? t('fontBrokenHint') : '', onclick, onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onclick(); } } },
      h('span', { class: 'kt-uif-head' }, on ? icon('check') : null, h('span', { dir: 'auto' }, head)),
      h('span', { class: 'kt-uif-word', dir: 'ltr', style: { fontFamily: faces.display } }, word),
      h('span', { class: 'kt-uif-line', dir: 'ltr', style: { fontFamily: faces.sans } }, line),
      h('small', { class: 'kt-uif-blurb', dir: 'auto' }, blurb), extra ?? null);
  const draw = async () => {
    const s = getSettings(); const cur = pairOf(s.uiFontPair).id; const own = s.uiFontOwn ?? '';
    const F = await import('../player/fonts'); const lib = await F.library();
    const ok = new Map(await Promise.all(lib.map(async (x) => [x.id, await tileFace(x.id)] as const)));
    grid.replaceChildren(
      ...UI_PAIRS.map((p) => { const app = "'Inter', 'Sultan', sans-serif"; return tile(!own && cur === p.id, pairName(p), 'Kurokawa', SPECIMEN, t(BLURB[p.id]), { display: p.display || app, sans: p.sans || app }, () => pick(p.id)); }),
      ...lib.filter((x) => x.families[0]).map((x) => { const fam = x.families[0]; const good = ok.get(x.id) === true; const face = good ? `"KT UIP ${x.id}", var(--font-ui)` : 'var(--font-ui)';
        return tile(own.toLowerCase() === fam.toLowerCase(), fam, 'Kurokawa', SPECIMEN, good ? t('uifOwnBlurb') : t('fontBrokenHint'), { display: face, sans: face }, () => void pickOwn(x.id, fam),
          h('span', { class: 'kt-uif-del' }, iconButton('trash', t('remove'), (ev) => { ev.stopPropagation(); if (getSettings().uiFontOwn?.toLowerCase() === fam.toLowerCase()) { updateSettings({ uiFontOwn: undefined }); changed(); } void F.removeFontWithUndo(x, () => void draw()); })), !good); }),
      h('button', { type: 'button', class: 'kt-uif-tile kt-uif-add', 'data-act': 'uif-add', onclick: () => file.click() }, icon('plus'), h('b', null, t('uifUpload')), h('small', { class: 'kt-uif-blurb' }, t('uifUploadHint'))),
    );
  };
  sh.body.replaceChildren(h('p', { class: 'hint' }, t('uifHint')), grid, file);
  void draw();
}
