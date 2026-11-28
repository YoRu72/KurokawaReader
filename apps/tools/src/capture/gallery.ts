// Capture — the gallery of everything saved: All / Stills / Grids / GIFs, by episode, sorted by date or name, found by
// file name; the large view (the keyboard on a computer, a swipe on a phone) with each picture's details, delete
// (asked first) and its folder. It reads the save folders of the batches it remembers: a picture moved or deleted
// outside the app is quietly left off.
import { h, icon, pickButton } from '../ui/dom';
import { t, countLabel } from '../i18n';
import { captureIO } from './io';
import { getLib, onLib, setLib, stillThere } from './live';
import { galleryList, dropMissing, type GalleryKind, type GalleryQuery } from './library';
import { itemUrl, dirOf, baseOf, isWeb } from './ops';
import { timeLabel } from './job';
import { openViewer } from './viewer';

const isPc = () => document.documentElement.classList.contains('pc');
const KEY = 'kt.capture.gallery';

export function galleryPane(): HTMLElement & { dispose(): void } {
  let q: GalleryQuery = { kind: 'all', sort: 'date' }; try { q = { ...q, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<GalleryQuery>), q: '' }; } catch { /* the default */ }
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify({ kind: q.kind, sort: q.sort, desc: q.desc })); } catch { /* private */ } };
  const chips = h('div', { class: 'chips filter-chips cap-gal-chips', role: 'group', 'aria-label': t('capGalleryKind') });
  const controls = h('div', { class: 'cap-gal-controls' });
  const grid = h('div', { class: 'cap-res-tiles cap-gal-tiles' });
  const count = h('p', { class: 'src cap-gal-count', 'aria-live': 'polite' });
  const root = h('div', { class: 'cap-gallery' }, chips, controls, count, grid) as unknown as HTMLElement & { dispose(): void };
  const search = h('input', { type: 'search', class: 'cap-text cap-gal-search', dir: 'auto', 'aria-label': t('capGallerySearch'), placeholder: t('capGallerySearch'), oninput: () => { q = { ...q, q: search.value }; drawGrid(); } }) as HTMLInputElement;
  const drawChips = () => chips.replaceChildren(...([['all', t('capGalAll')], ['still', t('capStills')], ['grid', t('capGrids')], ['gif', t('capGifs')], ['clip', t('capClips')]] as [GalleryKind, string][]).map(([k, l]) => h('button', { type: 'button', class: 'chip' + (q.kind === k ? ' on' : ''), 'aria-pressed': String(q.kind === k), 'data-kind': k, onclick: () => { q = { ...q, kind: k }; keep(); drawChips(); drawGrid(); } }, l)));
  const drawControls = () => {
    const eps = getLib().episodes.filter((e) => e.batches.length);
    const epPick = pickButton(t('capGalEpisode'), [['', t('capGalAllEpisodes')], ...eps.map((e) => [e.id, e.name] as [string, string])], q.ep && eps.some((e) => e.id === q.ep) ? q.ep : '', (v) => { q = { ...q, ep: v || undefined }; drawGrid(); }, t('close'));
    const sortPick = pickButton(t('capGalSort'), [['date-desc', t('capGalNewest')], ['date-asc', t('capGalOldest')], ['name-asc', t('capGalByName')]], `${q.sort}-${(q.desc ?? q.sort === 'date') ? 'desc' : 'asc'}`, (v) => { const [s, d] = v.split('-'); q = { ...q, sort: s as 'date', desc: d === 'desc' }; keep(); drawGrid(); }, t('close'));
    controls.replaceChildren(search, h('div', { class: 'cap-gal-picks' }, epPick, sortPick));
  };
  const urls = new Map<string, Promise<string | null>>();
  function drawGrid(): void {
    const list = galleryList(getLib(), q); const shown = list.slice(0, 400);
    const allB = q.kind === 'all' || q.kind === 'still' ? getLib().episodes.filter((e) => !q.ep || e.id === q.ep).flatMap((e) => e.batches.filter((b) => b.all).map((b) => ({ e, b }))) : [];
    count.textContent = countLabel(list.length);
    grid.replaceChildren(...shown.map((x, i) => {
      const im = (x.kind === 'clip' ? h('video', { muted: true, preload: 'metadata', playsinline: true }) : h('img', { alt: '', loading: 'lazy' })) as HTMLImageElement; let u = urls.get(x.path); if (!u) { u = itemUrl(x.path); urls.set(x.path, u); } void u.then((s) => { if (s) im.src = x.kind === 'clip' ? `${s}#t=0.1` : s; });
      return h('button', { type: 'button', class: 'cap-rtile', 'data-kind': x.kind, 'aria-label': x.name, title: x.name, onclick: () => openViewer(shown.map((y) => ({ path: y.path, name: y.name, kind: y.kind, t: y.t, end: y.end })), i, { onGone: () => drawGrid() }) },
        im, x.kind === 'clip' ? h('span', { class: 'cap-clipmark', 'aria-hidden': 'true' }, icon('play')) : null, h('span', { class: 'cap-time', dir: 'ltr' }, x.t !== undefined ? timeLabel(x.t) : x.kind === 'grid' ? t('capGrid') : 'GIF'));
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
