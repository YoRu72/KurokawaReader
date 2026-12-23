// Files' Home: a field to search from, the storages with what fills them, the kinds of file, the folders gone to most,
// what is new, and the places that are no folder — the network, the bin, the apps. Each part draws as soon as it is
// known and the parts before it stay where they are; what was known last time shows at once, then is asked again.
import { h, icon, iconButton, openSheet, onLongPress } from '../ui/dom';
import { t, formatBytes, countItems, localDigits } from '../i18n';
import { reorderList } from '../ui/reorder';
import { hasIndex, askIndex, indexStatus } from './filesIndex';
import { RECENT, type Entry } from './files';
import { kindOfFile } from './taskFiles';
import { folderIcon } from './filesGlyph';
import { nameParts, placeName, readablePath } from './filesNames';
import { KIND, about, act, sayBox, splitBar, storages, summary, type Page, type PageHost, type PageRoot, type Report } from './filesPages';
import { shares, type ShareKind } from './filesShares';

interface Quick { path: string; name: string; ic: string }
const known = new Map<string, Report>(); let news: Entry[] | null = null; let quickNow: Quick[] | null = null; let binNow: { n: number; size: number } | null = null;
const QUICK = 'kt.files.quick';
interface Kept { order: string[]; off: string[] }
const kept = (): Kept => { try { const v = JSON.parse(localStorage.getItem(QUICK) ?? '{}') as Partial<Kept>; const l = (x: unknown) => (Array.isArray(x) ? x.filter((y): y is string => typeof y === 'string') : []); return { order: l(v.order), off: l(v.off) }; } catch { return { order: [], off: [] }; } };
const keep = (k: Kept) => { try { localStorage.setItem(QUICK, JSON.stringify(k)); } catch { /* none */ } };
const KINDS: ShareKind[] = ['image', 'video', 'audio', 'doc', 'archive', 'apk'];
const cut = (name: string, dir = false): HTMLElement => { const np = nameParts(name, dir); return h('bdi', { class: 'mid', dir: np.dir, title: name }, h('span', { class: 'mid-head' }, np.head), h('span', { class: 'mid-tail' }, np.tail)); };

export function homePage(host: PageHost): Page {
  const phone = !!host.plug(); let dead = false; let turn = 0; let timer = 0;
  const box = (cls: string) => h('section', { class: `fx-sec ${cls}`, hidden: true });
  const access = box('fx-access'), stores = box('fx-stores'), kinds = box('fx-kindsec'), quick = box('fx-quicksec'), fresh = box('fx-newsec'), last = box('fx-lastsec'), places = box('fx-placesec');
  const canSearch = phone || hasIndex();
  const el = h('div', { class: 'fx-home' }, canSearch ? h('button', { type: 'button', class: 'fx-field fx-gosearch', onclick: () => host.page('find') }, icon('search'), h('span', null, t('fpFindHint'))) : null, access, stores, kinds, quick, fresh, last, places);
  const put = (sec: HTMLElement, ...kids: (HTMLElement | null)[]) => { sec.replaceChildren(...kids.filter((x): x is HTMLElement => !!x)); sec.hidden = !sec.childElementCount; };
  const head = (title: string, tail: HTMLElement | null = null) => h('div', { class: 'fx-h' }, h('h3', null, title), tail);

  // ---- the storages: how full, and with what; the button at the end shows what takes the room
  const drawStores = (list: PageRoot[]) => put(stores, ...list.map((r) => {
    const rep = known.get(r.path); const s = shares(r.total, r.free, rep ? rep.kinds : null); const full = r.total && r.free !== undefined && r.free / r.total < 0.05;
    return h('div', { class: 'fx-store' + (full ? ' full' : '') },
      h('button', { type: 'button', class: 'fx-store-main', onclick: () => (r.readable ? host.go(r.path) : host.askAccess()) },
        h('span', { class: 'fx-ic' }, icon(r.kind === 'sd' ? 'disc' : 'storage')),
        h('span', { class: 'grow' }, h('b', { dir: 'auto' }, r.name), r.total ? h('small', null, t('filesFreeOf', { free: formatBytes(r.free ?? 0), total: formatBytes(r.total) })) : rep ? h('small', null, `${formatBytes(rep.total)} · ${countItems(rep.files)}`) : null),
        h('span', { class: 'fx-store-pct' }, r.total && r.free !== undefined ? localDigits(`${Math.round(((r.total - r.free) / r.total) * 100)}%`) : '')),
      s.total ? splitBar(s.parts) : null,
      phone || hasIndex() ? iconButton('chart', `${t('filesStoragePage')} — ${r.name}`, () => host.page('storage', r.path)) : null);
  }));
  const drawKinds = (list: PageRoot[]) => {
    if (!phone && !hasIndex()) return; const reps = list.map((r) => known.get(r.path)).filter((x): x is Report => !!x); const sum = (k: string) => reps.reduce((a, r) => a + (r.kinds.find((x) => x.kind === k)?.size ?? 0), 0); const sure = reps.every((r) => r.sure !== false);
    put(kinds, h('div', { class: 'fx-kinds' }, ...KINDS.map((k) => h('button', { type: 'button', class: `fx-kind k-${k}`, onclick: () => host.page(k) }, h('span', { class: 'fx-ic' }, icon(KIND[k][0])), h('span', null, t(KIND[k][1] as 'filesKindOther')), reps.length ? h('small', null, about(sure, formatBytes(sum(k)))) : null))));
  };

  // ---- the folders gone to most: the usual ones that are there and the favourites, in the reader's own order
  const usual = async (list: PageRoot[]): Promise<Quick[]> => {
    const out: Quick[] = []; const add = (path: string, name: string, ic: string) => { if (!out.some((x) => x.path === path)) out.push({ path, name, ic }); };
    if (phone) {
      const base = list[0]?.path; if (!base) return out; const there = async (...ps: string[]) => { for (const p of ps) { const r = await host.stat(`${base}/${p}`); if (r?.exists && r.dir !== false) return `${base}/${p}`; } return ''; };
      const found = await Promise.all([there('Download', 'Downloads'), there('DCIM/Camera', 'DCIM'), there('Pictures/Screenshots', 'DCIM/Screenshots'), there('Documents'), there('Movies'), there('Music')]);
      const words: [string, string][] = [[t('filesPlaceDownloads'), 'download'], [t('fpCamera'), 'camera'], [t('filesScreenshots'), 'images'], [t('filesKindDocs'), 'file'], [t('fpMovies'), 'film'], [t('filesKindMusic'), 'music']];
      found.forEach((p, i) => { if (p) add(p, words[i][0], words[i][1]); });
      for (const r of host.roots()) if (r.kind === 'app') add(r.path, r.name, 'download');
    } else for (const [k, ic] of [['home', 'user'], ['desktop', 'layout'], ['downloads', 'download'], ['documents', 'file']]) for (const r of host.roots()) if (r.kind === k) add(r.path, r.name, ic);
    for (const b of host.bookmarks()) add(b.path, b.name, 'star');
    return out;
  };
  const ordered = (list: Quick[], all = false): Quick[] => { const k = kept(); const at = (q: Quick) => { const i = k.order.indexOf(q.path); return i < 0 ? 1000 : i; }; return list.filter((q) => all || !k.off.includes(q.path)).map((q, i) => [q, i] as const).sort((a, b) => at(a[0]) - at(b[0]) || a[1] - b[1]).map(([q]) => q); };
  const drawQuick = () => { if (!quickNow?.length) { put(quick); return; } const show = ordered(quickNow); put(quick, head(t('fpQuick'), iconButton('pen', t('fpQuickEdit'), () => editQuick())), show.length ? h('div', { class: 'fx-quick' }, ...show.map((q) => h('button', { type: 'button', class: 'fx-tile', title: readablePath(q.path), onclick: () => host.go(q.path) }, h('span', { class: 'fx-ic' }, icon(q.ic)), h('span', { class: 'fx-tile-name' }, cut(q.name, true))))) : null); };
  const editQuick = () => {
    const sh = openSheet(t('fpQuick'), t('done'), { onClose: () => drawQuick() }); const k = kept(); let list = ordered(quickNow ?? [], true); const save = () => { k.order = list.map((q) => q.path); keep(k); drawQuick(); };
    const ro = reorderList({ move: (key, to) => { const i = list.findIndex((q) => q.path === key); const [q] = list.splice(i, 1); list.splice(to, 0, q); save(); rows(); }, moveLabel: (l) => `${t('fpMove')} \u2068${l}\u2069`, listClass: 'fx-ro' });
    const rows = () => ro.set(list.map((q) => ({ key: q.path, label: q.name, body: [h('span', { class: 'fx-ic' }, icon(q.ic)), h('span', { class: 'grow files-main' }, h('span', { dir: 'auto' }, q.name), h('small', { class: 'src', dir: 'ltr' }, q.path))],
      tail: [h('input', { type: 'checkbox', role: 'switch', checked: !k.off.includes(q.path), 'aria-label': q.name, onchange: (e: Event) => { k.off = k.off.filter((x) => x !== q.path); if (!(e.target as HTMLInputElement).checked) k.off.push(q.path); save(); } }), ...(q.ic === 'star' ? [iconButton('close', `${t('delete')} \u2068${q.name}\u2069`, () => { host.saveBookmarks(host.bookmarks().filter((b) => b.path !== q.path)); quickNow = (quickNow ?? []).filter((x) => x !== q); list = list.filter((x) => x !== q); save(); rows(); })] : [])] })));
    rows(); sh.body.append(ro.el);
  };

  // ---- what is new
  const drawNews = () => {
    const l = (news ?? []).slice(0, 20); if (!l.length) { put(fresh); return; }
    put(fresh, head(t('filesRecent'), h('button', { type: 'button', class: 'btn text small', onclick: () => host.page('recent') }, t('seeAll'))), h('div', { class: 'fx-strip' }, ...l.map((e) => {
      const k = kindOfFile(e.name); const pic = h('span', { class: 'fx-thumb files-ic' }, icon(k === 'image' ? 'images' : k === 'video' ? 'film' : k === 'audio' ? 'music' : /\.apk$/i.test(e.name) ? 'apps' : 'file')); if (k === 'image' || k === 'video' || /\.apk$/i.test(e.name)) host.thumb(pic, e);
      const b = h('button', { type: 'button', class: 'fx-new', onclick: () => host.open(e) }, pic, h('span', { class: 'fx-new-name' }, cut(e.name))); onLongPress(b, (ev) => host.menu(e, ev)); return b;
    })));
  };
  const drawLast = () => { let l: string[] = []; try { l = (JSON.parse(localStorage.getItem(RECENT) ?? '[]') as string[]).filter((p) => !host.roots().some((r) => r.path === p) && !quickNow?.some((q) => q.path === p)).slice(0, 6); } catch { /* none */ }
    put(last, ...(l.length ? [head(t('fmRecentFolders')), h('div', { class: 'fx-chips flow' }, ...l.map((p) => h('button', { type: 'button', class: 'chip', title: readablePath(p), onclick: () => host.go(p) }, folderIcon(placeName(p)), h('bdi', null, placeName(p) || p))))] : [])); };

  // ---- the places that are no folder of this device
  const row = (ic: string, name: string, sub: string, run: () => void, tail: HTMLElement | null = null) => h('div', { class: 'fx-row' }, h('button', { type: 'button', class: 'fx-row-main', onclick: run }, h('span', { class: 'fx-ic' }, icon(ic)), h('span', { class: 'grow files-main' }, h('span', { dir: 'auto' }, name), sub ? h('small', { class: 'src', dir: 'auto' }, sub) : null), tail ? null : icon('chevronRight')), tail);
  const drawPlaces = () => { const rows = [
    ...host.remotes().map((c) => row('wifi', c.name, [c.kind.toUpperCase(), c.host].filter(Boolean).join(' · '), () => host.go(`remote://${c.id}`), iconButton('more', `${t('more')} — ${c.name}`, () => host.netMenu(c)))),
    ...(host.canNet() ? [row('plus', t('remoteAdd'), host.remotes().length ? '' : t('fpNetKinds'), () => host.addNet())] : []),
    ...(host.roots().filter((r) => r.kind === 'saf' || r.kind === 'root').map((r) => row('folder', r.name, '', () => host.go(r.path)))),
    ...(phone ? [row('trash', t('filesTrash'), binNow ? (binNow.n ? `${countItems(binNow.n)} · ${formatBytes(binNow.size)}` : t('fpBinEmpty')) : '', () => host.trash())] : []),
    ...(host.canApps() ? [row('apps', t('appsTitle'), t('appsHint'), () => host.go('apps://'))] : [])]; put(places, ...(rows.length ? [head(t('fpPlaces')), h('div', { class: 'fx-card' }, ...rows)] : [])); };

  const load = async (): Promise<Entry[]> => {
    const my = ++turn; const old = () => dead || my !== turn; window.clearTimeout(timer); const list = storages(host.roots());
    put(access, host.access() ? null : h('div', { class: 'fx-ask' }, h('span', { class: 'fx-ic' }, icon('key')), h('span', { class: 'grow' }, h('b', null, t('filesAccessTitle')), h('small', null, t('filesAccessHint'))), h('button', { type: 'button', class: 'btn primary small', onclick: () => host.askAccess() }, t('filesAccessAllow'))));
    if (!list.length) { put(stores, sayBox('storage', t('filesNoStorage'), '', act('refresh', t('tryAgain'), () => host.again()))); put(kinds); } else { drawStores(list); drawKinds(list); }
    drawQuick(); drawNews(); drawLast(); drawPlaces();
    const ask = async (n: number): Promise<void> => {
      const reps = await Promise.all(list.map((r) => summary(r.path))); if (old()) return; let wait = false;
      reps.forEach((r, i) => { if (r) { known.set(list[i].path, r); if (r.sure === false) wait = true; } }); if (reps.some(Boolean)) { drawStores(list); drawKinds(list); }
      // (A storage its first walk has not reached yet is not known at all: asked again as long as the index is at work.)
      if (!wait && reps.some((r) => !r)) { const st = await indexStatus(); if (old()) return; wait = st?.busy === true; }
      if (wait && n < 60) timer = window.setTimeout(() => void ask(n + 1), Math.min(15_000, 1500 * 1.4 ** n));
    };
    void ask(0);
    void usual(list).then((q) => { if (old()) return; quickNow = q; drawQuick(); drawLast(); });
    void (async () => { const pl = host.plug(); const r = pl ? await pl.filesCollection({ kind: 'recent', limit: 24 }) : await askIndex<{ entries?: Entry[] }>('search', { text: '', kinds: ['image', 'video', 'audio', 'doc', 'archive'], sort: 'date', desc: true, hidden: false, limit: 24 }); if (old() || !r) return; news = (r.entries ?? []).filter((e) => !e.dir); drawNews(); })().catch(() => undefined);
    void host.plug()?.filesTrashList().then((r) => { if (old()) return; const l = r?.items ?? []; binNow = { n: l.length, size: l.reduce((a, x) => a + Math.max(0, x.size || 0), 0) }; drawPlaces(); }).catch(() => undefined);
    return [];
  };
  return { el, list: false, load, dispose: () => { dead = true; turn++; window.clearTimeout(timer); } };
}
