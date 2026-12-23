// My fonts: each with a line of the book being read (or of the reader's language), what it is, the letters it is used
// for — in this book or in all — and a way to take it off. A file that is damaged says so and is never drawn.
import { h, icon, iconButton, toast } from '../ui/dom';
import { t, localDigits, dateLocale } from '../i18n';
import { addFontFromFile, facesSync, fontsSync, listFonts, onFontsChange, removeFont, wearFont, type CustomFont } from '../fonts';
import { getSettings, resetSetting, updateSettings, type VisualSettings } from '../settings';
import { canPickFolder } from '../ui/scan';
import { describeFont, keepFont } from './keep';
import { btn, empty, place, rowOf, handWord, inForce, licenceWord, pageText, putInForce, said, sample, scopeField, scopeNow, scriptsHands, sizeWord, weightsWord, type Ctx, type Part, type Rows } from './bits';

/** Rows at once: a font is read and put in the page only when its row is made. */
const PAGE = 24;
export function minePart(c: Ctx): Part {
  const files = h('input', { type: 'file', accept: '.ttf,.otf,.ttc,.woff,.woff2,font/*', multiple: true, hidden: true }) as HTMLInputElement; const top = h('div', { class: 'ff-acts ff-top' }); const scope = h('div', { class: 'ff-scope-box' }); const list = h('div', { class: 'ff-list' });
  const el = h('div', { class: 'ff-part' }, top, scope, files, list); let reading = false; let gone = false; let shown = PAGE; let frame = 0; const rows: Rows = new Map();
  files.addEventListener('change', async () => {
    let n = 0; for (const f of [...(files.files ?? [])]) { const r = await keepFont([{ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }]).catch(() => ({ state: 'broken' as const })); if (r.state === 'broken') toast(t('ffDamagedFile', { name: f.name }), 'error', 5000); else n++; }
    files.value = ''; if (n) toast(t('ffAddedN', { n: localDigits(n) })); draw();
  });
  const row = (f: CustomFont): HTMLElement => {
    const faces = facesSync(f.id); const hands = scriptsHands(f); void wearFont(f.id); const size = faces.reduce((a, x) => a + x.size, 0); const day = f.at ? new Date(f.at).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) : '';
    return h('div', { class: 'ff-row', 'data-font': f.id },
      h('div', { class: 'ff-row-text' }, h('b', { dir: 'auto' }, f.name), h('small', { title: f.licence ?? null }, said(faces.some((x) => x.weights) ? t('ffVariable') : weightsWord(faces.length), sizeWord(size), licenceWord(f.licenceKind), f.from, day))),
      f.damaged ? h('p', { class: 'ff-note bad' }, t('ffDamaged')) : sample(f.family, hands),
      h('div', { class: 'ff-acts' }, f.damaged ? null : h('small', { class: 'ff-why', 'aria-hidden': 'true' }, t('ffFor')), h('div', { class: 'ff-hands', role: 'group', 'aria-label': t('ffFor') }, ...(f.damaged ? [] : hands).map((x) => { const on = inForce(f.id, x); return h('button', { type: 'button', class: 'chip' + (on ? ' on' : ''), 'data-hand': x, 'aria-pressed': String(on), onclick: () => { putInForce(on ? null : f.id, [x]); draw(); } }, on ? icon('check') : null, handWord(x)); })),
        iconButton('trash', t('ffRemove', { name: f.name }), () => void remove(f))));
  };
  /** Taken off, with a way back: its files, and where it was in force. */
  async function remove(f: CustomFont): Promise<void> {
    const was: Partial<VisualSettings> = {}; for (const k of ['latinFont', 'arabicFont', 'cjkFont'] as const) if (getSettings()[k] === `custom:${f.id}`) { Object.assign(was, { [k]: getSettings()[k] }); resetSetting(k); }
    const back = await removeFont(f.id); if (!gone) draw();
    toast(t('fontRemoved'), 'info', { ms: 8000, action: { label: t('undo'), run: () => void back().then(() => { if (Object.keys(was).length) updateSettings(was); if (!gone) draw(); }) } });
  }
  function draw(): void {
    const l = [...fontsSync()].sort((a, b) => (b.at ?? 0) - (a.at ?? 0) || a.name.localeCompare(b.name));
    top.replaceChildren(btn('plus', t('ffAddFile'), 'ff-file', () => files.click()), ...(canPickFolder() ? [btn('folder', t('ffFolder'), 'ff-folder', () => void import('./folder').then((m) => m.folderSheet(() => draw())))] : []));
    const s = l.length ? scopeField(draw) : null; scope.replaceChildren(...(s ? [h('small', { class: 'ff-why' }, t('ffUsedIn')), s] : []));
    if (!l.length) { list.replaceChildren(empty('type', t('ffMineNone'), t('ffMineNoneLine'), btn('search', t('ffFind'), 'ff-go-find', () => c.go('find'), 'primary'))); return; }
    const forWhom = scopeNow(); const line = pageText(); const more = l.length - shown;
    place(list, [...l.slice(0, shown).map((f) => rowOf(rows, f.id, JSON.stringify([f, facesSync(f.id).length, scriptsHands(f).map((x) => inForce(f.id, x)), forWhom, line]), () => row(f))), more > 0 ? btn(null, t('ffMoreN', { n: localDigits(more) }), 'ff-more', () => { shown += PAGE; draw(); }, 'outlined') : null]); void read(l);
  }
  /** Files added before they were read for what they are: read now, one after another. */
  async function read(l: CustomFont[]): Promise<void> {
    if (reading) return; const todo = l.filter((f) => !f.scripts); if (!todo.length) return; reading = true;
    for (const f of todo) { if (gone) break; await describeFont(f).catch(() => undefined); await new Promise((r) => setTimeout(r)); } reading = false; if (!gone) draw();
  }
  // (Many at once — a folder taken over in the sheet above —: drawn once.)
  const off = onFontsChange(() => { if (el.isConnected && !frame) frame = window.setTimeout(() => { frame = 0; if (!gone && el.isConnected) draw(); }, 120); });
  return { el, draw: () => { draw(); void listFonts().then(draw); }, dispose: () => { gone = true; window.clearTimeout(frame); off(); } };
}
