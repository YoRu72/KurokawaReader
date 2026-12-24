// «Free up space» (#/space, from Downloads and Settings › Watched episodes): what each show holds on this device, and
// the watched episodes removed — one, a show's, or all of them — with Undo. The files go only when the chance to undo is
// over; the titles stay in the library. Manga chapters stand among the shows (views/spaceManga.ts).
import { h, icon, iconButton, toast } from '../ui/dom';
import { t, formatBytes, localDigits, countEpisodes } from '../i18n';
import { back, navigate } from '../router';
import { offerUndo } from '../ui/undo';
import { getSettings } from '../settings';
import { freeSpaceAt } from '../archives';
import { onDevice, playDev, byShow, type DevEp, type DevShow } from '../local/onDevice';
import { removeEps, sweepable } from '../local/removeEps';
import { epLabel } from './epLabel';
import { emptyPlace, type WayOn } from '../ui/emptyPlace';
import { hasManga } from '../anime/mangaIn';
import type { StageItem } from '../downloads/stageItems';
import type { SpaceManga } from './spaceManga';
import css from '../styles/space.css' with { type: 'text' };

// (Out of sight while they can be put back — the page left and opened again meanwhile too —, and the page now open.)
const away = new Set<string>(); let page: { draw: () => void; reload: () => Promise<void> } | null = null;
const sum = (xs: { size: number }[]): number => xs.reduce((n, x) => n + x.size, 0);
const sizeOf = (xs: readonly { bytes: number }[]): number => xs.reduce((n, x) => n + x.bytes, 0);
export function spaceView(): HTMLElement & { dispose?: () => void } {
  if (!document.getElementById('spc-css')) document.head.append(h('style', { id: 'spc-css' }, css as string));
  const head = h('div', { class: 'spc-head' }); const list = h('ul', { class: 'spc-list', role: 'list' }); const body = h('div', { class: 'body spc-body' }, head, list);
  const root = h('div', { class: 'view space-view' }, h('header', { class: 'topbar' }, iconButton('back', t('back'), () => back('/')), h('div', { class: 'title' }, h('span', null, t('spcTitle')))), body) as HTMLElement & { dispose?: () => void };
  let all: DevEp[] | null = null; let free = -1; let gone = false; let kept = false; const open = new Set<string>();
  let manga: SpaceManga | null = null; let offManga: (() => void) | undefined; let chaptersN = (n: number): string => localDigits(n);

  const remove = (eps: DevEp[], chapters: StageItem[] = []) => {
    if (!eps.length && !chapters.length) return; for (const e of eps) away.add(e.path); const out = chapters.length ? manga?.takeOut(chapters) : undefined; draw(); const undo = () => { for (const e of eps) away.delete(e.path); page?.draw(); };
    const n = [eps.length ? countEpisodes(eps.length) : '', chapters.length ? chaptersN(chapters.length) : ''].filter(Boolean).join(' · ');
    offerUndo(t('spcRemoved', { n, size: formatBytes(sum(eps) + sizeOf(chapters)) }), () => { out?.back(); undo(); }, undefined, { ms: 9000, commit: async () => {
      const bad = (eps.length ? await removeEps(eps) : 0) + ((await out?.commit().then(() => 0, () => chapters.length)) ?? 0); if (bad) toast(t('spcFailed', { n: localDigits(bad) }), 'error', 5000);
      await page?.reload(); undo();
    } });
  };
  const epRow = (e: DevEp): HTMLElement => h('li', { class: 'spc-ep' },
    h('button', { type: 'button', class: 'spc-ep-go', onclick: () => void playDev(e) }, h('span', { class: 'spc-ep-t', dir: 'auto' }, epLabel(e) || e.name), h('small', null, formatBytes(e.size), e.watched ? h('span', { class: 'spc-w' }, icon('check'), t('spcWatched')) : null)),
    iconButton('trash', `${t('remove')} — ${epLabel(e) || e.name}`, () => remove([e])));
  const showRow = (g: DevShow, max: number): HTMLElement => {
    const on = open.has(g.show); const id = `spc-${g.show.replace(/[^\w]/g, '_')}`;
    const page = g.anilistId ? `/anime/${g.anilistId}` : g.imdbId ? `/tv/${g.kind === 'film' ? 'movie' : 'series'}/${encodeURIComponent(g.imdbId)}` : '';
    return h('li', { class: 'spc-show' + (on ? ' open' : ''), 'data-show': g.show },
      h('button', { type: 'button', class: 'spc-main', 'aria-expanded': String(on), 'aria-controls': id, onclick: () => { if (on) open.delete(g.show); else open.add(g.show); draw(); root.querySelector<HTMLElement>(`[data-show="${CSS.escape(g.show)}"] .spc-main`)?.focus({ preventScroll: true }); } },
        g.cover ? h('img', { class: 'spc-cover', src: g.cover, alt: '', loading: 'lazy' }) : h('span', { class: 'spc-cover none' }, icon('film')),
        h('span', { class: 'spc-text' }, h('b', { dir: 'auto' }, g.title), h('small', null, [g.kind === 'film' ? '' : countEpisodes(g.eps.length), g.watched.length ? t('spcWatchedN', { n: localDigits(g.watched.length) }) : ''].filter(Boolean).join(' · ')),
          h('span', { class: 'spc-bar', 'aria-hidden': 'true' }, h('i', { style: { inlineSize: `${Math.max(2, (g.bytes / max) * 100).toFixed(1)}%` } }, h('i', { style: { inlineSize: `${((g.watchedBytes / Math.max(1, g.bytes)) * 100).toFixed(1)}%` } })))),
        h('span', { class: 'spc-size' }, formatBytes(g.bytes)), h('span', { class: 'spc-chev' }, icon('chevronDown'))),
      on ? h('div', { class: 'spc-in', id }, h('div', { class: 'spc-acts' },
        g.watched.length ? h('button', { type: 'button', class: 'btn tonal small', onclick: () => remove(g.watched) }, icon('trash'), t('spcRemoveShow', { size: formatBytes(g.watchedBytes) })) : null,
        page ? h('button', { type: 'button', class: 'btn text small', onclick: () => navigate(page) }, t('dlGoToShow')) : null), h('ul', { class: 'spc-eps', role: 'list' }, ...g.eps.map(epRow))) : null);
  };
  const empty = (ic: string, title: string, text: string, ...ways: WayOn[]) => h('li', { class: 'spc-empty' }, emptyPlace(ic, title, text, ...ways));
  let failed = '';
  const draw = () => {
    if (gone) return;
    if (failed) { head.replaceChildren(); list.replaceChildren(empty('alert', t('scnFailed'), failed, ['refresh', t('tryAgain'), () => void load()])); return; }
    if (!all) { head.replaceChildren(h('div', { class: 'spc-sum sk' })); list.replaceChildren(...Array.from({ length: 6 }, () => h('li', { class: 'spc-show sk' }))); return; }
    const here = all.filter((e) => !away.has(e.path)); const shows = byShow(here); const works = manga?.works() ?? []; const both = !!works.length; const read = works.flatMap((w) => w.read);
    const bytes = sum(here) + sizeOf(works); const watched = here.filter((e) => e.watched); const wb = sum(watched) + sizeOf(read); const sweep = here.filter(sweepable); const { go: old, stay } = manga?.sweep(works) ?? { go: [], stay: 0 };
    if (!here.length && !both) { head.replaceChildren(); list.replaceChildren(manga ? empty('storage', t('spcNothing'), t('spcEmptyAll')) : empty('storage', t('scnNoEps'), t('spcEmptyHint'))); return; }
    const total = free >= 0 ? bytes + free : bytes; const w = (n: number) => `${((n / Math.max(1, total)) * 100).toFixed(1)}%`;
    head.replaceChildren(h('div', { class: 'spc-sum' },
      h('div', { class: 'spc-big' }, h('b', null, formatBytes(bytes)), h('span', null, t(both ? 'spcHeldAll' : 'spcHeld'))),
      h('div', { class: 'spc-total', 'aria-hidden': 'true' }, h('i', { class: 'w', style: { inlineSize: w(wb) } }), h('i', { class: 'u', style: { inlineSize: w(bytes - wb) } })),
      h('div', { class: 'spc-key' }, wb ? h('span', { class: 'w' }, `${t(both ? 'spcDone' : 'spcWatched')} ${formatBytes(wb)}`) : null, h('span', { class: 'u' }, `${t(both ? 'spcNotDone' : 'spcNotWatched')} ${formatBytes(bytes - wb)}`), free >= 0 ? h('span', { class: 'f' }, `${t('spcFree')} ${formatBytes(free)}`) : null),
      sweep.length || old.length ? h('button', { type: 'button', class: 'btn primary spc-go', onclick: () => remove(sweep, old) }, icon('trash'), t(both ? 'spcRemoveDone' : 'spcRemoveAll', { size: formatBytes(sum(sweep) + sizeOf(old)) })) : null,
      // (Said only where it holds: a series or film is put on the watchlist; an anime is kept by its AniList list.)
      !watched.length && !read.length ? h('p', { class: 'hint' }, t(both ? 'spcNoneDone' : 'spcNoneWatched')) : (sweep.length || old.length) && sweep.every((e) => (e.kind === 'anime' ? kept : !!e.imdbId)) && old.every((x) => manga!.inLibrary(x)) ? h('p', { class: 'hint' }, t('spcKeeps')) : null,
      stay ? h('p', { class: 'hint spc-stay' }, t('spcStays', { n: localDigits(stay) })) : null));
    const max = Math.max(shows[0]?.bytes ?? 0, works[0]?.bytes ?? 0); const focus = (key: string) => root.querySelector<HTMLElement>(`[data-show="${CSS.escape(`manga:${key}`)}"] .spc-main`)?.focus({ preventScroll: true });
    const rows = [...shows.map((g) => ({ n: g.bytes, el: () => showRow(g, max) })), ...works.map((w) => { const id = `manga:${w.key}`; return { n: w.bytes, el: () => manga!.row(w, max, { open: open.has(id), toggle: () => { if (!open.delete(id)) open.add(id); draw(); focus(w.key); }, remove: (xs) => remove([], xs) }) }; })];
    list.replaceChildren(...rows.sort((a, b) => b.n - a.n).map((r) => r.el()));
  };
  const load = async () => {
    failed = ''; all = null; draw();
    // (Its chapters stand there when it can be asked; the shows are not kept waiting by a part that fails.)
    const chapters = hasManga() && !manga ? import('./spaceManga').then(async (m) => { const x = await m.spaceManga(); chaptersN = m.nChapters; return x; }).catch(() => null) : manga;
    try { const [l, f, m] = await Promise.all([onDevice({ fresh: true }), freeSpaceAt(getSettings().downloadDir || ''), chapters]); if (gone) return; all = l; free = f; if (m && m !== manga) { manga = m; offManga = m.on(() => draw()); } } catch (e) { failed = String((e as Error).message ?? e); }
    draw();
  };
  const reload = async () => { all = await onDevice({ fresh: true }).catch(() => all); await manga?.look(); free = await freeSpaceAt(getSettings().downloadDir || ''); };
  const me = page = { draw, reload }; void import('../anilist').then((al) => { kept = al.linked(); if (all) draw(); }).catch(() => undefined); void load();
  root.dispose = () => { gone = true; offManga?.(); if (page === me) page = null; };
  return root;
}
