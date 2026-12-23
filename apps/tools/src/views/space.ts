// «Free up space» (#/space, from Downloads and Settings › Watched episodes): what each show holds on this device, and
// the watched episodes removed — one, a show's, or all of them — with Undo. The files go only when the chance to undo is
// over; the titles stay in the library.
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
import css from '../styles/space.css' with { type: 'text' };

// (Out of sight while they can be put back — the page left and opened again meanwhile too —, and the page now open.)
const away = new Set<string>(); let page: { draw: () => void; reload: () => Promise<void> } | null = null;
const sum = (xs: { size: number }[]): number => xs.reduce((n, x) => n + x.size, 0);
export function spaceView(): HTMLElement & { dispose?: () => void } {
  if (!document.getElementById('spc-css')) document.head.append(h('style', { id: 'spc-css' }, css as string));
  const head = h('div', { class: 'spc-head' }); const list = h('ul', { class: 'spc-list', role: 'list' }); const body = h('div', { class: 'body spc-body' }, head, list);
  const root = h('div', { class: 'view space-view' }, h('header', { class: 'topbar' }, iconButton('back', t('back'), () => back('/')), h('div', { class: 'title' }, h('span', null, t('spcTitle')))), body) as HTMLElement & { dispose?: () => void };
  let all: DevEp[] | null = null; let free = -1; let gone = false; let kept = false; const open = new Set<string>();

  const remove = (eps: DevEp[]) => {
    if (!eps.length) return; for (const e of eps) away.add(e.path); draw(); const undo = () => { for (const e of eps) away.delete(e.path); page?.draw(); };
    offerUndo(t('spcRemoved', { n: countEpisodes(eps.length), size: formatBytes(sum(eps)) }), undo, undefined, { ms: 9000, commit: async () => {
      const bad = await removeEps(eps); if (bad) toast(t('spcFailed', { n: localDigits(bad) }), 'error', 5000);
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
    const here = all.filter((e) => !away.has(e.path)); const shows = byShow(here); const bytes = sum(here); const watched = here.filter((e) => e.watched); const wb = sum(watched); const sweep = here.filter(sweepable);
    if (!here.length) { head.replaceChildren(); list.replaceChildren(empty('storage', t('scnNoEps'), t('spcEmptyHint'))); return; }
    const total = free >= 0 ? bytes + free : bytes; const w = (n: number) => `${((n / Math.max(1, total)) * 100).toFixed(1)}%`;
    head.replaceChildren(h('div', { class: 'spc-sum' },
      h('div', { class: 'spc-big' }, h('b', null, formatBytes(bytes)), h('span', null, t('spcHeld'))),
      h('div', { class: 'spc-total', 'aria-hidden': 'true' }, h('i', { class: 'w', style: { inlineSize: w(wb) } }), h('i', { class: 'u', style: { inlineSize: w(bytes - wb) } })),
      h('div', { class: 'spc-key' }, wb ? h('span', { class: 'w' }, `${t('spcWatched')} ${formatBytes(wb)}`) : null, h('span', { class: 'u' }, `${t('spcNotWatched')} ${formatBytes(bytes - wb)}`), free >= 0 ? h('span', { class: 'f' }, `${t('spcFree')} ${formatBytes(free)}`) : null),
      sweep.length ? h('button', { type: 'button', class: 'btn primary spc-go', onclick: () => remove(sweep) }, icon('trash'), t('spcRemoveAll', { size: formatBytes(sum(sweep)) })) : null,
      // (Said only where it holds: a series or film is put on the watchlist; an anime is kept by its AniList list.)
      !watched.length ? h('p', { class: 'hint' }, t('spcNoneWatched')) : sweep.length && sweep.every((e) => (e.kind === 'anime' ? kept : !!e.imdbId)) ? h('p', { class: 'hint' }, t('spcKeeps')) : null));
    list.replaceChildren(...shows.map((g) => showRow(g, shows[0].bytes)));
  };
  const load = async () => {
    failed = ''; all = null; draw();
    try { const [l, f] = await Promise.all([onDevice({ fresh: true }), freeSpaceAt(getSettings().downloadDir || '')]); if (gone) return; all = l; free = f; } catch (e) { failed = String((e as Error).message ?? e); }
    draw();
  };
  const reload = async () => { all = await onDevice({ fresh: true }).catch(() => all); free = await freeSpaceAt(getSettings().downloadDir || ''); };
  const me = page = { draw, reload }; void import('../anilist').then((al) => { kept = al.linked(); if (all) draw(); }).catch(() => undefined); void load();
  root.dispose = () => { gone = true; if (page === me) page = null; };
  return root;
}
