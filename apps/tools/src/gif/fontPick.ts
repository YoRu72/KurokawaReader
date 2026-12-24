// GIF — the fonts for words over the picture: the app's own list (its main Arabic font, the ready-made ones, those the
// person added and those of the font folder), each written in itself, and a file added from here — for the whole app.
import { h, icon, openSheet, toast } from '../ui/dom';
import { t } from '../i18n';
import { ktPlugin } from '../native';
import { fontCss, loadFont } from './draw';

const SAMPLE = 'أبجد Abc 123';
export async function pickFont(cur: string, done: (font: string) => void): Promise<void> {
  const sh = openSheet(t('subFont'), t('close'), { stack: true }); sh.el.classList.add('gif-fonts'); const list = h('div', { class: 'dest-list', role: 'listbox', 'aria-label': t('subFont') }); const q = h('input', { type: 'search', class: 'search-input small', dir: 'auto', placeholder: t('fontsSearch'), 'aria-label': t('fontsSearch'), oninput: () => void draw() }) as HTMLInputElement;
  const F = await import('../player/fonts'); const SF = await import('../player/subFont'); const SP = await import('../player/subFontPick'); const R = await import('../player/fontResolve'); const { isBlocked } = await import('../../../../shared/font-ts/normalise'); await SF.refreshPlaceholder().catch(() => undefined);
  const file = h('input', { type: 'file', multiple: true, hidden: true, ...(ktPlugin() ? {} : { accept: '.ttf,.otf,.ttc,.otc' }), onchange: async (e: Event) => {
    const fs: File[] = []; for (const f of Array.from((e.target as HTMLInputElement).files ?? [])) if (await SP.woffFile(f)) toast(t('subFontWoffNo', { name: f.name }), 'error'); else fs.push(f); if (!fs.length) return;
    const r = await F.addFontsReport(fs); await F.toastAddReport(r); const fam = r.added[0]?.families[0]; if (fam) take(fam); else void draw();
  } }) as HTMLInputElement;
  const take = (font: string) => { sh.close(); done(font); };
  // (A font's face is fetched only when its row is seen: a folder may hold hundreds.)
  const seen = new IntersectionObserver((xs) => { for (const x of xs) if (x.isIntersecting) { seen.unobserve(x.target); const el = x.target as HTMLElement; void loadFont(el.dataset.font!).then(() => { el.querySelector<HTMLElement>('.gif-font-s')!.style.fontFamily = fontCss(el.dataset.font!, false, 16).replace(/^.*?px /, ''); }); } }, { root: null, rootMargin: '200px' });
  const row = (font: string, name: string): HTMLElement => { const el = h('button', { type: 'button', class: 'dest-row gif-font' + (font === cur ? ' on' : ''), role: 'option', 'aria-selected': String(font === cur), 'data-font': font, onclick: () => take(font) }, icon(font === cur ? 'check' : 'type'), h('span', { class: 'grow' }, h('small', { dir: 'auto' }, name), h('span', { class: 'gif-font-s', dir: 'auto' }, SAMPLE))); seen.observe(el); return el; };
  const draw = async (): Promise<void> => {
    const k = q.value.trim().toLowerCase(); const lib = (await F.library()).map((x) => x.families[0] ?? '').filter(Boolean); const folder = ((await F.folderIndex().catch(() => null)) ?? []).map((x) => x.families[0]).filter((x): x is string => !!x);
    const all: [string, string][] = [['', t('subFontBundled', { name: R.fontLabel(SF.placeholderFont()) })], [R.UTHMAN_SUB_FONT, R.UTHMAN_LABEL], ...SP.SUB_PRESETS.map((x): [string, string] => [x.fam, t(x.key)]), ...[...new Set([...lib, ...folder])].filter((x) => !isBlocked(x) && x !== R.UTHMAN_SUB_FONT).map((x): [string, string] => [x, x])];
    if (cur && !isBlocked(cur) && !all.some(([f]) => f === cur)) all.push([cur, cur]); const hits = all.filter(([f, n]) => !k || n.toLowerCase().includes(k) || f.toLowerCase().includes(k)).slice(0, 300); list.replaceChildren(...(hits.length ? hits.map(([f, n]) => row(f, n)) : [h('p', { class: 'hint' }, t('gifNoFont'))]));
  };
  sh.body.append(h('div', { class: 'gif-fontbar' }, q, h('button', { type: 'button', class: 'btn tonal', 'data-act': 'gif-font-add', onclick: () => file.click() }, icon('plus'), h('span', null, t('subFontAdd')))), file, list); await draw(); list.querySelector('.on')?.scrollIntoView({ block: 'center' });
}
