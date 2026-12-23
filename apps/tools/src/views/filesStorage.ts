// The storage page: how much is used and by what, as one bar with its key; the lists worth going through to free room;
// and the folders as a map — each a rectangle as big as what it holds, walked into by a tap — with the same folders and
// files as a list under it (for the eye that wants the numbers, and for a screen reader). All from the file index; on a
// phone without it the folders are walked once, as long as the reader waits for it.
import { h, icon, iconButton } from '../ui/dom';
import { t, formatBytes, countFiles, countItems, localDigits, getLang } from '../i18n';
import { askIndex, indexStatus } from './filesIndex';
import type { Entry } from './files';
import { nameParts, placeName } from './filesNames';
import { KIND, about, act, keepWalk, kindWord, lastWalk, sayBox, splitBar, storageOf, storages, summary, type Page, type PageHost, type PageRoot, type Report } from './filesPages';
import { shares, type ShareKind } from './filesShares';
import { tiles } from './treemap';

type Child = Entry & { kind?: string; files?: number };
interface Inside { known: boolean; sure: boolean; total: { size: number; files: number }; entries: Child[]; more: { size: number; files: number; folders: number } }
const TIDY: [page: string, ic: string, word: string][] = [['big', 'arrowDown', 'filesLargestFiles'], ['dups', 'copy', 'fpTwins'], ['old', 'history', 'fpOld'], ['shots', 'images', 'filesScreenshots'], ['temp', 'timer', 'filesLeftovers'], ['apks', 'apps', 'filesInstallers']];
const slash = (p: string) => p.replace(/\/+$/, '');

export function storagePage(scope: string, host: PageHost): Page {
  let dead = false; let turn = 0; let timer = 0; let places: PageRoot[] = []; let root: PageRoot | undefined; let at = ''; let rep: Report | null = null; let inside: Inside | null = null; let stopWalk: (() => void) | null = null;
  const chips = h('div', { class: 'fp-chips', role: 'tablist', 'aria-label': t('filesStorages'), hidden: true }); const top = h('section', { class: 'fp-sec fp-sum' }), tidy = h('section', { class: 'fp-sec' }), map = h('section', { class: 'fp-sec fp-mapsec' });
  const el = h('div', { class: 'fp-storage' }, chips, top, tidy, map);
  const kindOf = (e: Child): ShareKind => (e.kind && e.kind in KIND ? (e.kind as ShareKind) : 'other');

  const drawChips = () => { chips.hidden = places.length < 2; chips.replaceChildren(...places.map((r) => h('button', { type: 'button', role: 'tab', class: 'chip' + (r === root ? ' on' : ''), 'aria-selected': String(r === root), onclick: () => { if (r === root) return; root = r; at = r.path; rep = null; inside = null; void load(); } }, icon('storage'), h('span', { dir: 'auto' }, r.name)))); };
  const drawTop = () => {
    if (!root) return; const sure = !!rep && rep.sure !== false; const s = shares(root.total, root.free, rep?.kinds ?? null);
    top.replaceChildren(
      h('div', { class: 'fp-figure' }, h('b', null, formatBytes(s.used)), h('span', null, root.total ? t('fpUsedOf', { total: formatBytes(root.total) }) : rep ? countItems(rep.files) : ''), root.free !== undefined && root.total ? h('span', { class: 'fp-free' }, t('fpFree', { n: formatBytes(root.free) })) : null),
      splitBar(s.parts, 'big'),
      ...(rep ? [h('ul', { class: 'fp-key' }, ...s.parts.map((p) => { const body = [h('i', { class: `k-${p.kind}` }), h('span', null, kindWord(p.kind)), h('b', null, about(sure || p.kind === 'system', formatBytes(p.size)))]; return h('li', null, p.kind in KIND && !['system', 'used', 'other'].includes(p.kind) ? h('button', { type: 'button', onclick: () => host.page(p.kind) }, ...body) : h('span', { class: 'fp-key-off' }, ...body)); }))] : []),
      ...(rep && !sure ? [h('p', { class: 'fp-line', role: 'status' }, h('span', { class: 'fp-busy' }, h('i', { class: 'spinner tiny' }), t('fpCounting')))] : []));
  };
  const drawTidy = () => {
    if (!rep || !root) { tidy.replaceChildren(); return; } const r = rep; const sum = (l: Entry[]) => l.reduce((a, e) => a + Math.max(0, e.size), 0);
    const say: Record<string, string> = { big: r.largest[0] ? t('fpUpTo', { n: formatBytes(r.largest[0].size) }) : '', dups: t('fpDupsSub'), old: `${formatBytes(r.oldSize ?? sum(r.old))} · ${countFiles(r.oldCount ?? r.old.length)}`, shots: `${formatBytes(r.screenshotsSize)} · ${countFiles(r.screenshotsCount)}`, temp: `${formatBytes(r.tempSize)} · ${countFiles(r.tempCount)}`, apks: `${formatBytes(r.apksSize ?? sum(r.apks))} · ${countFiles(r.apksCount ?? r.apks.length)}` };
    const has: Record<string, boolean> = { big: r.largest.length > 0, dups: r.files > 1 && (!!host.plug() || !!host.hash), old: r.old.length > 0, shots: r.screenshotsCount > 0, temp: r.tempCount > 0, apks: r.apks.length > 0 };
    tidy.replaceChildren(h('div', { class: 'fp-h' }, h('h3', null, t('fpTidy'))), h('div', { class: 'fp-card' }, ...TIDY.filter(([k]) => has[k]).map(([k, ic, w]) => h('div', { class: 'fp-row' }, h('button', { type: 'button', class: 'fp-row-main', 'data-k': k, onclick: () => host.page(k, root!.path) }, h('span', { class: 'fp-ic' }, icon(ic)), h('span', { class: 'grow files-main' }, h('span', null, t(w as 'filesOldFiles')), h('small', { class: 'src' }, say[k])), icon('chevronRight'))))));
  };
  /** The map's name for a place, cut in its middle; bidi kept to itself. */
  const label = (name: string, dir: boolean) => { const np = nameParts(name, dir); return h('bdi', { class: 'mid', dir: np.dir }, h('span', { class: 'mid-head' }, np.head), h('span', { class: 'mid-tail' }, np.tail)); };
  const enter = (p: string) => { at = p; inside = null; drawMap(); void askInside(turn).then(() => map.querySelector<HTMLElement>('.fp-map-up, .fp-tm button')?.focus({ preventScroll: true })); };
  const up = (): boolean => { if (!root || at === root.path || !at.startsWith(slash(root.path))) return false; enter(at.replace(/\/[^/]*$/, '') || '/'); return true; };
  const drawMap = () => {
    if (!root || !rep) { map.replaceChildren(); return; } const deep = at !== root.path; const pc = document.documentElement.classList.contains('pc');
    const head = h('div', { class: 'fp-h fp-map-h' }, deep ? iconButton('back', t('filesUpRow'), () => { up(); }) : null, h('h3', { dir: 'auto' }, deep ? placeName(at) : t('fpFolders')), inside ? h('span', { class: 'src' }, about(inside.sure, formatBytes(inside.total.size))) : null, h('button', { type: 'button', class: 'btn text small', onclick: () => host.go(at) }, t('fpOpenFolder')));
    head.querySelector('.icon-btn')?.classList.add('fp-map-up');
    if (!inside) { map.replaceChildren(head, h('div', { class: 'fp-tm wait' }, h('div', { class: 'spinner small' }))); return; }
    const got = inside; if (!got.entries.length) { map.replaceChildren(head, sayBox('folder', !got.sure ? t('fpCounting') : got.known ? t('folderEmpty') : t('fpNotCounted'))); return; }
    const w = Math.max(200, Math.round(map.clientWidth || el.clientWidth || 360)), ht = pc ? 380 : 260; const cells = tiles(got.entries, w, ht, { most: pc ? 24 : 12, minPart: pc ? 0.008 : 0.022, extra: got.more.size, rtl: getLang() === 'ar' }); const all = got.total.size || 1; const pct = (n: number) => { const p = (n / all) * 100; return localDigits(p < 1 ? '<1%' : `${Math.round(p)}%`); };
    const tm = h('div', { class: 'fp-tm', style: { height: `${ht}px` }, role: 'group', 'aria-label': t('fpMapLabel', { name: `\u2068${deep ? placeName(at) : root.name}\u2069` }) }, ...cells.map((c) => {
      const e = c.items[0]; const box = { insetInlineStart: 'auto', left: `${((c.x / w) * 100).toFixed(3)}%`, top: `${((c.y / ht) * 100).toFixed(3)}%`, width: `${((c.w / w) * 100).toFixed(3)}%`, height: `${((c.h / ht) * 100).toFixed(3)}%` }; const size = c.w * c.h; const cls = c.w < 58 || c.h < 34 ? ' tight' : size > 24_000 && c.h > 74 ? ' wide' : '';
      if (c.rest) return h('span', { class: 'fp-cell rest' + cls, style: box, title: `${t('fpRest')} · ${formatBytes(c.size)}` }, h('span', null, h('b', null, t('fpRest')), h('small', null, formatBytes(c.size))));
      const say = `${e.name} · ${formatBytes(e.size)} · ${pct(e.size)}`;
      return h('button', { type: 'button', class: `fp-cell ${e.dir ? 'dir' : `file k-${kindOf(e)}`}${cls}`, style: box, title: say, 'aria-label': say, onclick: (ev: Event) => (e.dir ? enter(e.path) : host.menu(e, ev)) }, h('span', null, cls === ' wide' ? icon(e.dir ? 'folder' : KIND[kindOf(e)][0]) : null, h('b', null, label(e.name, e.dir)), h('small', null, formatBytes(e.size))));
    }));
    const big = got.entries[0]?.size || 1; const rows = got.entries.slice(0, 60);
    map.replaceChildren(head, tm, h('ul', { class: 'fp-inside' }, ...rows.map((e) => h('li', null, h('button', { type: 'button', class: 'fp-in', onclick: (ev: Event) => (e.dir ? enter(e.path) : host.menu(e, ev)) }, h('span', { class: `fp-ic ${e.dir ? '' : `k-${kindOf(e)}`}` }, icon(e.dir ? 'folder' : KIND[kindOf(e)][0])), h('span', { class: 'grow' }, h('span', { class: 'fp-in-top' }, label(e.name, e.dir), h('b', null, formatBytes(e.size))), h('span', { class: 'fp-share' }, h('i', { style: { width: `${Math.max(1, (e.size / big) * 100).toFixed(1)}%` } })), h('small', { class: 'src' }, [e.dir && e.files !== undefined ? countFiles(e.files) : '', pct(e.size)].filter(Boolean).join(' · '))))))),
      got.entries.length > rows.length || got.more.files ? h('p', { class: 'fp-line' }, h('button', { type: 'button', class: 'btn text small', onclick: () => host.go(at) }, t('fpOpenFolder'))) : h('span', { hidden: true }));
  };
  const askInside = async (my: number) => { const want = at; const r = await askIndex<Inside>('children', { path: want, limit: 200 }); if (dead || my !== turn || at !== want) return; if (r?.known) inside = r; else if (r) inside = inside ?? { known: false, sure: rep?.sure !== false, total: { size: 0, files: 0 }, entries: [], more: { size: 0, files: 0, folders: 0 } }; if (inside) drawMap(); };

  // ---- without the index: the phone's own walk, its folders the largest it found (no map: it kept no tree)
  const walk = async (my: number, r: PageRoot): Promise<void> => {
    const pl = host.plug()!; const old = () => dead || my !== turn; let off: { remove(): void } | null = null; const line = h('span', { class: 'fp-busy', dir: 'auto' }, h('i', { class: 'spinner tiny' }), t('fpCounting')); const stop = h('button', { type: 'button', class: 'btn text small', onclick: () => void pl.filesAnalyzeStop() }, t('fpStop'));
    stopWalk = () => { void pl.filesAnalyzeStop(); }; tidy.replaceChildren(h('p', { class: 'fp-line', role: 'status' }, line, stop));
    try { off = await pl.addListener('files', (d) => { if (d.id === 'analyze' && d.status === 'progress' && !old()) line.lastChild!.textContent = `${t('fpCounting')} ${countItems(d.files ?? 0)}`; }); const got = await pl.filesAnalyze({ path: r.path }); if (old()) return; keepWalk(r.path, got); rep = got; drawTop(); drawTidy(); drawFolders(got); }
    catch (e) { if (!old()) tidy.replaceChildren(sayBox('alert', t('fpNotCounted'), String((e as Error)?.message ?? e), act('refresh', t('tryAgain'), () => void load()))); }
    finally { off?.remove(); if (!old()) stopWalk = null; }
  };
  const drawFolders = (r: Report) => { const l = r.folders.filter((f) => f.path !== root!.path).sort((a, b) => b.size - a.size).slice(0, 40); const big = l[0]?.size || 1; map.replaceChildren(...(l.length ? [h('div', { class: 'fp-h' }, h('h3', null, t('filesBiggestFolders'))), h('ul', { class: 'fp-inside' }, ...l.map((f) => h('li', null, h('button', { type: 'button', class: 'fp-in', onclick: () => host.go(f.path) }, h('span', { class: 'fp-ic' }, icon('folder')), h('span', { class: 'grow' }, h('span', { class: 'fp-in-top' }, label(placeName(f.path) || f.path, true), h('b', null, formatBytes(f.size))), h('span', { class: 'fp-share' }, h('i', { style: { width: `${Math.max(1, (f.size / big) * 100).toFixed(1)}%` } })), h('small', { class: 'src' }, countFiles(f.count)))))))] : [])); };

  const load = async (): Promise<Entry[]> => {
    const my = ++turn; const old = () => dead || my !== turn; window.clearTimeout(timer);
    const all = storages(host.roots()).filter((r) => r.readable !== false);
    // (A computer's index looks over the folders chosen for it, not whole drives: those are its storages here.)
    if (!host.plug()) { const st = await askIndex<{ roots?: { path: string }[] }>('status', {}); if (old()) return []; places = (st?.roots ?? []).map((r) => { const drive = all.find((x) => slash(x.path) === slash(r.path)); return { kind: 'folder', name: placeName(r.path) || r.path, readable: true, ...drive, path: r.path }; }); }
    else places = all;
    if (!places.length) { chips.hidden = true; tidy.replaceChildren(); map.replaceChildren(); top.replaceChildren(host.plug() ? sayBox('storage', t('filesNoStorage'), '', act('refresh', t('tryAgain'), () => host.again())) : sayBox('chart', t('fpNoFolders'), t('fpNoFoldersSub'), host.everywhere ? act('folderPlus', t('fpChooseFolders'), () => host.everywhere!(), 'primary') : null)); return []; }
    if (!root || !places.some((r) => r.path === root!.path)) { root = storageOf(scope || places[0].path, places) ?? places[0]; at = scope && scope !== root.path && scope.startsWith(`${slash(root.path)}/`) ? scope : root.path; } else root = places.find((r) => r.path === root!.path);
    const here = root!; drawChips(); drawTop();
    if (!rep) tidy.replaceChildren(h('p', { class: 'fp-line', role: 'status' }, h('span', { class: 'fp-busy' }, h('i', { class: 'spinner tiny' }), t('fpCounting'))));
    const ask = async (n: number): Promise<void> => {
      const r = await summary(here.path, { rows: 1 }); if (old()) return;
      if (!r) {
        const st = await indexStatus(); if (old()) return;
        // (Its first walk not yet at this storage: a moment.)
        if (st && !st.off && st.open !== false && n < 60) { timer = window.setTimeout(() => void ask(n + 1), Math.min(8000, 700 * 1.4 ** n)); return; }
        if (host.plug()) { const w = lastWalk(here.path); if (w && n === 0 && rep === null) { rep = w; drawTop(); drawTidy(); drawFolders(w); } else await walk(my, here); }
        else tidy.replaceChildren(sayBox('alert', t('fpNotCounted'), '', act('refresh', t('tryAgain'), () => void load())));
        return;
      }
      rep = r; drawTop(); drawTidy(); if (!inside) drawMap(); await askInside(my); if (old()) return;
      if (r.sure === false && n < 200) timer = window.setTimeout(() => void ask(n + 1), Math.min(15_000, 1500 * 1.4 ** n));
    };
    void ask(0); return [];
  };
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { if (el.clientWidth !== wide) { wide = el.clientWidth; if (inside) drawMap(); } }) : null; let wide = 0; ro?.observe(el);
  return { el, list: false, load, back: up, dispose: () => { dead = true; turn++; window.clearTimeout(timer); stopWalk?.(); ro?.disconnect(); } };
}
