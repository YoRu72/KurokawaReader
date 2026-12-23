// Fonts already on the device in a folder of the reader's choosing — the one another app fills, a folder of downloads:
// each family with a line drawn in it, taken one by one or all together. The files stay where they are; what is taken
// is a copy among the reader's fonts. The folder is remembered where the device lets it be opened again.
import { h, icon, openSheet, toast } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { fontsSync } from '../fonts';
import { pickFolder } from '../ui/scan';
import { isBroken, type FontFacts } from '../../../../shared/font-ts/facts';
import { isBlocked, normFamily } from '../../../../shared/font-ts/normalise';
import { findPrefs, setFindPrefs } from './engine';
import { handsOf, keepFont, normsOf, pickFaces, readFont, wholeScripts } from './keep';
import { btn, empty, licenceWord, place, ring, rowOf, said, sample, sizeWord, weightsWord, type Rows } from './bits';

interface One { name: string; size: number; facts: FontFacts; read(): Promise<File> }
interface Family { key: string; name: string; files: One[]; /** What taking it weighs. */ size?: number; state?: 'taking' | 'here' | 'broken' }
const EXTS = ['ttf', 'otf', 'ttc', 'woff', 'woff2']; const PAGE = 30; const BIG = 40 << 20;
export function folderSheet(after: () => void): void {
  const sh = openSheet(t('ffFolderTitle'), t('close'), { stack: true, onClose: () => { gone = true; for (const f of faces) document.fonts.delete(f); after(); } }); sh.el.classList.add('ff-sheet', 'ff-folder');
  let gone = false; let run = 0; const faces = new Set<FontFace>(); let list: Family[] = []; let bad = 0; let read = 0, total = 0; let where = ''; let shown = PAGE; let seq = 0; let state: 'none' | 'asking' | 'reading' | 'done' | 'lost' = 'none';
  let mine = new Set<string>(); const have = (key: string): boolean => mine.has(key); const rows: Rows = new Map(); let all = false; const worn = new Map<string, Promise<string | null>>();
  async function open(again?: { uri: string; name: string }): Promise<void> {
    const me = ++run; state = 'asking'; draw(); const r = await pickFolder(EXTS, again).catch(() => null); if (gone || me !== run) return;
    if (!r) { state = again ? 'lost' : list.length ? 'done' : 'none'; draw(); return; }
    if (r.key) setFindPrefs({ folder: { uri: r.key, name: r.folderName } }); where = r.folderName; list = []; rows.clear(); worn.clear(); shown = PAGE; mine = new Set(fontsSync().filter((f) => !f.damaged).flatMap((f) => [...normsOf(f), normFamily(f.name)])); bad = 0; read = 0; const files = r.files.filter((f) => EXTS.includes(f.name.split('.').pop()?.toLowerCase() ?? '')).slice(0, 1500); total = files.length; state = 'reading'; draw(); let told = 0;
    for (const f of files) {
      if (gone || me !== run) return; read++;
      try { if (f.size > BIG) throw new Error('big'); const file = await f.read(); const { facts } = await readFont(new Uint8Array(await file.arrayBuffer())); if (isBroken(facts.damage)) { bad++; continue; } const name = facts.family || f.name.replace(/\.[a-z0-9]+$/i, ''); if (isBlocked(name)) continue;
        const key = normFamily(name) || name.toLowerCase(); let x = list.find((y) => y.key === key); if (!x) { x = { key, name, files: [], ...(have(key) ? { state: 'here' as const } : {}) }; list.push(x); } x.files.push({ name: f.name, size: file.size, facts, read: f.read }); x.size = undefined; } catch { bad++; }
      if (Date.now() - told > 250) { told = Date.now(); draw(); await new Promise((go) => setTimeout(go)); }
    }
    list.sort((a, b) => Number(a.state === 'here') - Number(b.state === 'here') || a.name.localeCompare(b.name)); state = 'done'; draw();
  }
  /** A line drawn in it, once its row is made: from the file read again, held only while the sheet is open. */
  const wear = (x: Family): Promise<string | null> => { let p = worn.get(x.key); if (!p) { p = (async () => { const one = pickFaces(x.files)[0]; if (!one) return null; const css = `FF-${++seq}`; const { bytes } = await readFont(new Uint8Array(await (await one.read()).arrayBuffer())); const f = new FontFace(css, bytes.slice().buffer as ArrayBuffer); await f.load(); if (gone) return null; faces.add(f); document.fonts.add(f); return css; })().catch(() => null); worn.set(x.key, p); } return p; };
  async function take(x: Family): Promise<boolean> {
    if (x.state === 'taking' || x.state === 'here') return x.state === 'here'; x.state = 'taking'; draw(); const files = await Promise.all(pickFaces(x.files).map(async (f) => ({ name: f.name, bytes: new Uint8Array(await (await f.read()).arrayBuffer()) }))).catch(() => []);
    const r = files.length ? await keepFont(files, { from: where }).catch(() => ({ state: 'broken' as const })) : { state: 'broken' as const }; x.state = r.state === 'broken' ? 'broken' : 'here'; draw(); return x.state === 'here';
  }
  async function takeAll(): Promise<void> { if (all) return; all = true; draw(); let n = 0; for (const x of [...list]) { if (gone) return; if (!x.state || x.state === 'broken') n += Number(await take(x)); } all = false; draw(); if (n) toast(t('ffAddedN', { n: localDigits(n) })); }
  const sizeOf = (x: Family): number => (x.size ??= pickFaces(x.files).reduce((a, f) => a + f.size, 0));
  const row = (x: Family): HTMLElement => {
    const line = h('div', { class: 'ff-line' }); const hands = handsOf([...new Set(x.files.flatMap((f) => wholeScripts(f.facts)))]); void wear(x).then((css) => { if (css && line.isConnected) line.replaceChildren(sample(css, hands)); });
    return h('div', { class: 'ff-row', 'data-family': x.name }, h('div', { class: 'ff-row-text' }, h('b', { dir: 'auto' }, x.name), h('small', null, said(weightsWord(new Set(x.files.map((f) => f.facts.weight)).size), sizeWord(sizeOf(x)), licenceWord(x.files[0].facts.licenceKind)))), line,
      h('div', { class: 'ff-acts' }, x.state === 'here' ? h('span', { class: 'ff-have' }, icon('check'), t('ffInMine')) : x.state === 'taking' ? h('span', { class: 'ff-coming' }, ring(), t('ffTaking')) : btn('plus', t(x.state === 'broken' ? 'tryAgain' : 'ffTake'), 'ff-take', () => void take(x))));
  };
  const headAt = h('div'), topAt = h('div'), box = h('div', { class: 'ff-list' });
  function draw(): void {
    if (gone) return; const p = findPrefs().folder; const left = list.filter((x) => x.state !== 'here'); const pick = (cls = ''): HTMLElement => btn('folder', t(where || state === 'lost' ? 'ffOtherFolder' : 'ffPickFolder'), 'ff-pick', () => void open(), cls);
    if (state === 'none') { sh.body.replaceChildren(empty('folder', t('ffFolderNone'), t('ffFolderLine'), pick('primary'))); return; }
    if (state === 'lost') { sh.body.replaceChildren(empty('folder', t('ffFolderLost', { name: p?.name ?? '' }), '', btn('refresh', t('tryAgain'), 'ff-again', () => void open(p)), pick('primary'))); return; }
    const busy = state === 'asking' || state === 'reading';
    const head = h('div', { class: 'ff-status', role: 'status' }, busy ? ring() : null, h('span', null, busy ? (total ? t('ffReadN', { n: localDigits(read), m: localDigits(total) }) : t('ffLooking')) : said(where, t('ffFoundN', { n: localDigits(list.length) }), bad ? t('ffBadN', { n: localDigits(bad) }) : '')));
    if (!list.length && !busy) { sh.body.replaceChildren(empty('folder', t('ffFolderEmpty', { name: where }), bad ? t('ffBadN', { n: localDigits(bad) }) : '', pick('primary'))); return; }
    const top = h('div', { class: 'ff-acts ff-top' }, !busy && !all && left.length > 1 ? btn('plus', t('ffTakeAll', { n: localDigits(left.length), size: sizeWord(left.reduce((a, x) => a + sizeOf(x), 0)) }), 'ff-take-all', () => void takeAll(), 'primary') : null, busy || all ? null : pick('outlined'));
    const more = list.length - shown; if (box.parentElement !== sh.body) sh.body.replaceChildren(headAt, topAt, box); headAt.replaceChildren(head); topAt.replaceChildren(top); topAt.hidden = !top.childElementCount;
    place(box, [...list.slice(0, shown).map((x) => rowOf(rows, x.key, JSON.stringify([x.state, x.files.length]), () => row(x))), more > 0 ? btn(null, t('ffMoreN', { n: localDigits(more) }), 'ff-more', () => { shown += PAGE; draw(); }, 'outlined') : null]);
  }
  const had = findPrefs().folder; if (had) void open(had); else draw();
}
