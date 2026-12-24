// Capture — the gallery of everything saved: All / Stills / Grids / GIFs, by episode, sorted by date or name, found by
// file name; the large view (the keyboard on a computer, a swipe on a phone) with each picture's details, delete
// (asked first) and its folder. It reads the save folders of the batches it remembers: a picture moved or deleted
// outside the app is quietly left off.
import { h, icon, pickButton } from '../ui/dom';
import { gifHere, openGif } from '../gif/open';
import { t, countLabel, countNum, getLang } from '../i18n';
import { captureIO } from './io';
import { getLib, onLib, setLib, stillThere } from './live';
import { galleryList, dropMissing, type GalleryKind, type GalleryQuery } from './library';
import { itemUrl, dirOf, baseOf, isWeb } from './ops';
import { timeLabel } from './job';
import { openViewer, confirmDelete } from './viewer';
import { videoTile } from '../ui/videoStill';
import { selectionBar } from './selbar';
import { saveSelection } from './saveTo';

const isPc = () => document.documentElement.classList.contains('pc');
const KEY = 'kt.capture.gallery';

export function galleryPane(): HTMLElement & { dispose(): void } {
  let q: GalleryQuery = { kind: 'all', sort: 'date' }; try { q = { ...q, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<GalleryQuery>), q: '' }; } catch { /* the default */ }
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify({ kind: q.kind, sort: q.sort, desc: q.desc })); } catch { /* private */ } };
  const chips = h('div', { class: 'chips filter-chips cap-gal-chips', role: 'group', 'aria-label': t('capGalleryKind') });
  const controls = h('div', { class: 'cap-gal-controls' });
  const grid = h('div', { class: 'cap-res-tiles cap-gal-tiles' });
  const count = h('p', { class: 'src cap-gal-count', 'aria-live': 'polite' });
  // (Tools 0.24: a selection — «Make a GIF» of the stills chosen, «Make a grid» of the pictures chosen.)
  let selecting = false; let saving = false; const picked: string[] = []; const selbar = h('div', { class: 'cap-gal-selbar', hidden: true });
  const root = h('div', { class: 'cap-gallery' }, chips, controls, selbar, count, grid) as unknown as HTMLElement & { dispose(): void };
  const drawSel = () => {
    selbar.hidden = !selecting; if (!selecting) { selbar.replaceChildren(); return; }
    const all = galleryList(getLib(), { kind: 'all', sort: 'date' }); const sel = picked.map((p) => all.find((x) => x.path === p)).filter((x): x is NonNullable<typeof x> => !!x);
    const stills = sel.filter((x) => x.kind === 'still'); const pics = sel.filter((x) => x.kind === 'still' || x.kind === 'grid');
    const web = captureIO().kind === 'web';
    const done = () => { selecting = false; picked.length = 0; drawSel(); drawControls(); drawGrid(); };
    const bar = selectionBar({ count: t('capSelected', { n: getLang() === 'ar' ? countNum(sel.length) : String(sel.length) }), onDone: done, extraClass: 'cap-gal-selbar-in',
      actions: [
        { key: 'save', icon: 'download', label: web ? t('capSaveZip') : t('capSaveTo'), disabled: !sel.length || saving, run: () => void (async () => { saving = true; drawSel(); try { await saveSelection(sel.map((x) => x.path), (x) => { count.textContent = x || countLabel(galleryList(getLib(), q).length); }); } finally { saving = false; drawSel(); } })() },
        { key: 'make-grid', icon: 'grid', label: t('capMakeGrid'), disabled: !pics.length, run: () => void import('./gridtool').then((m) => m.openGridTool({ items: pics.map((x) => ({ path: x.path, name: x.name, t: x.t })), name: pics[0]?.epName.replace(/\.[^.]+$/, ''), dir: pics[0] && !isWeb(pics[0].path) ? dirOf(pics[0].path) : undefined })) },
        ...(web ? [] : [{ key: 'make-gif', icon: 'images', label: t('framesGifMake'), disabled: stills.length < 2, run: () => { if (gifHere()) { void openGif({ files: stills.map((x) => x.path), name: stills[0].epName.replace(/\.[^.]+$/, '') }, t('gifMakeWhy')); return; } void import('./framesGif').then((m) => m.openFramesGif({ items: stills.map((x) => ({ path: x.path, name: x.name, t: x.t })), epId: stills.every((x) => x.ep === stills[0].ep) ? stills[0].ep : undefined, name: stills[0]?.epName.replace(/\.[^.]+$/, ''), dir: stills[0] && !isWeb(stills[0].path) ? dirOf(stills[0].path) : undefined })); } }])],
      del: { disabled: !sel.length || saving, run: () => void (async () => { const ps = sel.map((x) => x.path); if (await confirmDelete(ps.length)) { const { deleteItems } = await import('./ops'); await deleteItems(ps); picked.length = 0; drawSel(); drawGrid(); } })() } });
    selbar.replaceChildren(bar);
  };
  const search = h('input', { type: 'search', class: 'cap-text cap-gal-search', dir: 'auto', 'aria-label': t('capGallerySearch'), placeholder: t('capGallerySearch'), oninput: () => { q = { ...q, q: search.value }; drawGrid(); } }) as HTMLInputElement;
  const drawChips = () => chips.replaceChildren(...([['all', t('capGalAll')], ['still', t('capStills')], ['grid', t('capGrids')], ['gif', t('capGifs')], ['clip', t('capClips')], ['pic', t('lkGalLinks')]] as [GalleryKind, string][]).map(([k, l]) => h('button', { type: 'button', class: 'chip' + (q.kind === k ? ' on' : ''), 'aria-pressed': String(q.kind === k), 'data-kind': k, onclick: () => { q = { ...q, kind: k }; keep(); drawChips(); drawGrid(); } }, l)));
  const drawControls = () => {
    const eps = getLib().episodes.filter((e) => e.batches.length);
    const epPick = pickButton(t('capGalEpisode'), [['', t('capGalAllEpisodes')], ...eps.map((e) => [e.id, e.name] as [string, string])], q.ep && eps.some((e) => e.id === q.ep) ? q.ep : '', (v) => { q = { ...q, ep: v || undefined }; drawGrid(); }, t('close'));
    const sortPick = pickButton(t('capGalSort'), [['date-desc', t('capGalNewest')], ['date-asc', t('capGalOldest')], ['name-asc', t('capGalByName')]], `${q.sort}-${(q.desc ?? q.sort === 'date') ? 'desc' : 'asc'}`, (v) => { const [s, d] = v.split('-'); q = { ...q, sort: s as 'date', desc: d === 'desc' }; keep(); drawGrid(); }, t('close'));
    const selBtn = h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'gal-select', 'aria-pressed': String(selecting), onclick: () => { selecting = !selecting; picked.length = 0; drawSel(); drawControls(); drawGrid(); } }, icon('check'), h('span', null, t('capSelect')));
    const linkBtn = h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'gal-link', onclick: () => void import('../links/sheet').then((m) => m.openLinkSheet({ target: 'capture' })) }, icon('link'), h('span', null, t('lkAction')));
    controls.replaceChildren(search, h('div', { class: 'cap-gal-picks' }, epPick, sortPick, selBtn, linkBtn));
  };
  const urls = new Map<string, Promise<string | null>>();
  function drawGrid(): void {
    const list = galleryList(getLib(), q); const shown = list.slice(0, 400);
    const allB = q.kind === 'all' || q.kind === 'still' ? getLib().episodes.filter((e) => !q.ep || e.id === q.ep).flatMap((e) => e.batches.filter((b) => b.all).map((b) => ({ e, b }))) : [];
    count.textContent = countLabel(list.length);
    grid.replaceChildren(...shown.map((x, i) => {
      // (A clip: its still — videoStill.ts: the phone's or mpv's own frame, never a <video> there.)
      const urlOf = () => { let u = urls.get(x.path); if (!u) { u = itemUrl(x.path); urls.set(x.path, u); } return u; };
      const im = x.kind === 'clip' ? videoTile(x.path, urlOf, 320) : h('img', { alt: '', loading: 'lazy' }) as HTMLImageElement; if (x.kind !== 'clip') void urlOf().then((s) => { if (s) (im as HTMLImageElement).src = s; });
      const on = picked.includes(x.path);
      return h('button', { type: 'button', class: 'cap-rtile' + (selecting && on ? ' picked' : ''), 'data-kind': x.kind, 'data-path': x.path, 'aria-label': x.name, title: x.name, 'aria-pressed': selecting ? String(on) : null, onclick: (e: Event) => { if (selecting) { const k = picked.indexOf(x.path); if (k >= 0) picked.splice(k, 1); else picked.push(x.path); (e.currentTarget as HTMLElement).classList.toggle('picked', k < 0); (e.currentTarget as HTMLElement).setAttribute('aria-pressed', String(k < 0)); drawSel(); return; } openViewer(shown.map((y) => ({ path: y.path, name: y.name, kind: y.kind, t: y.t, end: y.end, from: y.from })), i, { onGone: () => drawGrid() }); } },
        im, x.kind === 'clip' ? h('span', { class: 'cap-clipmark', 'aria-hidden': 'true' }, icon('play')) : null, h('span', { class: 'cap-time', dir: x.kind === 'pic' ? 'auto' : 'ltr' }, x.t !== undefined ? timeLabel(x.t) : x.kind === 'grid' ? t('capGrid') : x.kind === 'pic' ? (x.from?.author || t('lkGalLinks')) : 'GIF'));
    }), ...allB.map(({ e, b }) => h('div', { class: 'cap-res-all' }, icon('images'), h('span', { class: 'grow', dir: 'auto' }, `${e.name} — ${t('capAllBatch', { n: countLabel(b.count ?? 0) })}`), isPc() ? h('button', { type: 'button', class: 'btn tonal small', onclick: () => void captureIO().open(b.dir).catch(() => undefined) }, icon('folder'), h('span', null, t('openFolder'))) : null)),
      ...(list.length || allB.length ? [] : [h('div', { class: 'empty cap-empty' }, h('div', { class: 'glyph' }, icon('images')), h('p', null, t('capGalleryEmpty')))]));
  }
  // (The save folders read: what is no longer there is dropped from the list.)
  const verify = async () => {
    const io = captureIO(); if (io.kind === 'web') return; const present = new Set<string>(); const byDir = new Map<string, string[]>();
    for (const e of getLib().episodes) for (const b of e.batches) for (const p of b.all ? [b.dir] : b.items.map((x) => x.path)) { if (isWeb(p)) { present.add(p); continue; } const d = dirOf(p); (byDir.get(d) ?? byDir.set(d, []).get(d)!).push(p); }
    for (const [d, ps] of byDir) {
      const names = new Set(await io.names(d));
      // (A folder that lists nothing may be one this side cannot list: each file asked about instead, unknown kept.)
      if (!names.size) { for (const p of await stillThere(ps)) present.add(p); continue; }
      for (const p of ps) if (names.has(baseOf(p))) present.add(p);
    }
    const next = dropMissing(getLib(), present); if (next !== getLib()) setLib(next);
  };
  const off = onLib(() => { if (root.isConnected) { drawControls(); drawGrid(); } });
  root.dispose = () => { off(); };
  drawChips(); drawControls(); drawGrid(); void verify();
  return root;
}
