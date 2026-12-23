// The lists that free room, each a page over the pane's own list (its choosing, its menus, its delete): the largest files,
// the ones not touched in a year, screenshots, what downloads and apps left behind, and installers. From the file index,
// else from the phone's own walk; the line over them says how many there are and what they take together.
import { h } from '../ui/dom';
import { t, formatBytes, countFiles, formatDateShort } from '../i18n';
import type { Entry } from './files';
import { joinMeta } from './filesNames';
import { about, act, keepWalk, lastWalk, sayBox, storageOf, storages, summary, whereIs, type Page, type PageHost, type Report } from './filesPages';

const part = (kind: string, r: Report): { list: Entry[]; size: number; count: number } => {
  const sum = (l: Entry[]) => l.reduce((a, e) => a + Math.max(0, e.size), 0);
  switch (kind) {
    case 'old': return { list: r.old, size: r.oldSize ?? sum(r.old), count: r.oldCount ?? r.old.length };
    case 'shots': return { list: r.screenshots, size: r.screenshotsSize, count: r.screenshotsCount };
    case 'temp': return { list: r.temp, size: r.tempSize, count: r.tempCount };
    case 'apks': return { list: r.apks, size: r.apksSize ?? sum(r.apks), count: r.apksCount ?? r.apks.length };
    default: return { list: r.largest, size: sum(r.largest), count: r.largest.length };
  }
};
export function heavyPage(kind: string, scope: string, host: PageHost): Page {
  let dead = false; let turn = 0; let timer = 0; let walking = false; let got: Entry[] = []; let failed = ''; let busy = true; let first = true;
  const line = h('p', { class: 'fp-line', role: 'status', hidden: true }); const el = h('div', { class: 'fp-heavy' }, line);
  const show = (r: Report) => {
    const p = part(kind, r); got = p.list; busy = false; line.hidden = !got.length;
    line.replaceChildren(h('b', null, about(r.sure !== false, formatBytes(p.size))), h('span', null, countFiles(p.count)), h('span', { class: 'grow' }), h('button', { type: 'button', class: 'btn text small', onclick: () => host.select(host.picked().size >= got.length ? [] : got.map((e) => e.path)) }, t('filesSelectAll')));
    return got;
  };
  const load = async (): Promise<Entry[]> => {
    const my = ++turn; const old = () => dead || my !== turn; window.clearTimeout(timer); failed = ''; busy = !got.length; const path = scope || storages(host.roots())[0]?.path || ''; if (!path) { busy = false; return []; }
    const r = await summary(path, { rows: 1000 }); if (old()) return got;
    if (r) { if (r.sure === false) timer = window.setTimeout(() => { void load().then((l) => { if (!dead) host.rows(l, false); }); }, 4000); return show(r); }
    const pl = host.plug(); if (!pl) { busy = false; failed = t('fpNotCounted'); return []; }
    const had = first ? lastWalk(path) : null; first = false; if (had) return show(had);
    try { walking = true; const w = await pl.filesAnalyze({ path }); if (old()) return got; keepWalk(path, w); return show(w); } catch (e) { busy = false; if (!old()) failed = String((e as Error)?.message ?? e); return []; } finally { walking = false; }
  };
  return {
    el, list: true, load, end: (e) => formatBytes(e.size),
    meta: (e) => joinMeta([document.documentElement.classList.contains('pc') ? '' : e.size >= 0 && !host.root.querySelector('.files-list.dense') ? formatBytes(e.size) : '', whereIs(e.path, host.roots()), e.mtime > 0 && !document.documentElement.classList.contains('pc') ? formatDateShort(e.mtime) : '']),
    empty: () => (failed ? sayBox('alert', t('fpNotCounted'), failed === t('fpNotCounted') ? '' : failed, act('refresh', t('tryAgain'), () => host.again())) : busy ? h('div', { class: 'fp-say', role: 'status' }, h('div', { class: 'spinner small' }), h('b', null, t('fpCounting'))) : sayBox('check', t('filesNothingHere'), t('fpNothingSub', { name: `\u2068${storageOf(scope, host.roots())?.name ?? ''}\u2069` }))),
    dispose: () => { dead = true; turn++; window.clearTimeout(timer); if (walking) void host.plug()?.filesAnalyzeStop(); },
  };
}
