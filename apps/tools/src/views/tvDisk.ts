// «On this device» in TV & Movies: the films and series found in the chosen folders (tv/disk.ts), each on its own page
// — a tab with all of them, what was not recognised put right by hand, the folders —, and a title page's own card: its
// files, the best version first, played straight from the disk with the episodes after it in line.
import { h, icon, iconButton, openSheet, debounce, toast } from '../ui/dom';
import { menuCards } from './menuCards';
import { t, localDigits, formatBytes } from '../i18n';
import { navigate } from '../router';
import { ktPlugin } from '../native';
import { offerUndo } from '../ui/undo';
import { vgrid } from '../ui/vgrid';
import { skeletonGrid } from '../ui/cards';
import * as D from '../tv/disk';
import type { DiskFile, DiskTitle } from '../tv/disk';
import { factsOf } from '../tv/diskVersions';
import * as cm from '../tv/cinemeta';
import * as lib from '../tv/library';
import { tvCard } from './tv';

type Page = { id: string; type: string; name: string; poster?: string };
const two = (n: number) => String(n).padStart(2, '0');
const se = (f: { season?: number; episode?: number }) => `S${localDigits(f.season ?? 1)}E${localDigits(f.episode ?? 0)}`;
const folderOf = (p: string) => p.slice(0, Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'))) || p;
const nameOf = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;
/** What a version is, in a few words: «4K · HDR10 · Remux · 24 GB». */
export function versionWords(f: DiskFile): string {
  const x = factsOf(f); const src = x.source === 'Other' ? '' : x.source === 'REMUX' ? 'Remux' : x.source; const cut = { extended: t('dskExtended'), directors: t('dskDirectors'), theatrical: t('dskTheatrical'), unrated: t('dskUnrated'), remastered: t('dskRemastered'), imax: 'IMAX' }[x.cut ?? 'imax'];
  return [x.label ? localDigits(x.label) : '', x.hdr ?? '', src, x.cut ? cut : '', formatBytes(f.size)].filter(Boolean).join(' · ');
}

// ---- playing
/** Which of these are no longer there (none, where it cannot be asked). */
async function goneOf(fs: DiskFile[]): Promise<Set<string>> { const N = await import('../downloads/net'); const x = await N.existing(fs.map((f) => f.path)).catch(() => undefined); return new Set(x ? fs.filter((_, i) => x[i] === false).map((f) => f.path) : []); }
/** A file of the disk played in the app's player (or the one chosen), the title's other files after it in line, its
 *  subtitles with it whatever their names. False when it is gone (deleted, its drive taken out): said, unless `quiet`. */
export async function playDisk(m: Page, f: DiskFile, files: DiskFile[], quiet = false): Promise<boolean> {
  const F = await import('../player/files'); const gone = await goneOf(files.includes(f) ? files : [f, ...files]); const url = gone.has(f.path) ? null : await F.localFileUrl(f.path).catch(() => null); if (gone.size) await D.forget([...gone]);
  if (!url) { if (!quiet) toast(t('dskGone'), 'error', 5000); return false; } const all = files.filter((x) => !gone.has(x.path));
  D.rememberVersion(m.id, f);
  const meta = (x: DiskFile) => ({ title: m.name, imdbId: m.id, ...(x.episode !== undefined ? { season: x.season ?? 1, episode: x.episode } : {}), cover: m.poster });
  const label = (x: DiskFile) => (x.episode !== undefined ? `${m.name} · S${two(x.season ?? 1)}E${two(x.episode)}` : m.name);
  // (The player finds by itself those that begin with the file's name: only the others are handed to it.)
  for (const x of all) { const stem = nameOf(x.path).replace(/\.[^.]+$/, '').toLowerCase(); const more = (x.subs ?? []).filter((s) => !nameOf(s).toLowerCase().startsWith(stem)).slice(0, 24); if (more.length) F.addFetchedSiblings(x.path, more); }
  const line = f.episode !== undefined ? [...D.byEpisode(all).entries()].sort(([a], [b]) => { const [s, e] = a.split(':').map(Number), [s2, e2] = b.split(':').map(Number); return s - s2 || e - e2; }).map(([, v]) => (v.includes(f) ? f : D.preferred(m.id, v)!)).filter((x, i, xs) => xs.indexOf(x) === i)
    : f.part ? all.filter((x) => x.part && folderOf(x.path) === folderOf(f.path)).sort((a, b) => a.part! - b.part!) : [f];
  const playlist = line.length > 1 ? line.map((x) => ({ url: x === f ? url : `kt-local:${x.path}`, name: label(x), localPath: x.path, meta: meta(x) as never })) : undefined;
  const { openPlayer } = await import('./player'); await openPlayer(url, label(f), { localPath: f.path, meta: meta(f) as never, playlist: playlist ?? [{ url, name: label(f), localPath: f.path, meta: meta(f) as never }] });
  return true;
}
/** Played from the disk when it is there (the title page's «Watch», the player's next episode): false when it is not. */
export async function playIfHere(m: Page, season?: number, episode?: number): Promise<boolean> {
  // (The best version gone: the next one; none left: false, and it is looked for on the net.)
  for (;;) {
    const files = await D.filesOf(m.id); const v = episode !== undefined ? D.byEpisode(files).get(`${season ?? 1}:${episode}`) : D.versionsOf(files); const f = v?.length ? D.preferred(m.id, v) : undefined;
    if (!f) return false; if (await playDisk(m, f, files, true)) return true; await D.forget([f.path]);
  }
}

// ---- the title page's card
/** The card, or null when nothing of this title is on the disk. */
export function diskCard(m: Page, files: DiskFile[], changed: () => void): HTMLElement | null {
  if (!files.length) return null;
  const card = h('section', { class: 'card srv-card dsk-card' }, h('div', { class: 'card-head' }, h('h3', null, icon('storage'), t('dskOnThis')), h('span', { class: 'grow' }), iconButton('more', t('more'), (ev) => menu(ev))));
  const menu = (ev: Event) => {
    const { row } = menuCards(openSheet(m.name, t('close'), { at: ev })).card();
    row('folder', t('dskShowFolder'), () => navigate(`/files?p=${encodeURIComponent(folderOf(files[0].path))}`));
    row('pencil', t('dskWrongTitle'), () => fixSheet({ key: m.id, keys: [...new Set(files.map((f) => f.key))], type: m.type === 'movie' ? 'movie' : 'series', title: m.name, files, at: 0 }, changed));
  };
  const line = (f: DiskFile) => h('div', { class: 'srv-row dsk-row' }, h('span', { class: 'grow' }, h('b', { dir: 'auto' }, versionWords(f)), h('small', { class: 'src dsk-file', dir: 'ltr', title: f.path }, f.name)),
    h('button', { type: 'button', class: 'btn tonal dsk-play', 'aria-label': `${t('play')} · ${versionWords(f)}`, onclick: () => void playDisk(m, f, files) }, icon('play')));
  if (m.type === 'movie') {
    const all = D.versionsOf(files); const best = D.preferred(m.id, all)!; const vs = [best, ...all.filter((f) => f !== best)]; const shown = vs.slice(0, 3);
    card.append(...shown.map(line));
    if (vs.length > shown.length) card.append(h('button', { type: 'button', class: 'btn text small', onclick: (e: Event) => { (e.currentTarget as HTMLElement).replaceWith(...vs.slice(3).map(line)); } }, t('dskAllVersions', { n: localDigits(vs.length) })));
    return card;
  }
  const eps = D.byEpisode(files); const keys = [...eps.keys()].sort((a, b) => { const [s, e] = a.split(':').map(Number), [s2, e2] = b.split(':').map(Number); return (s || 999) - (s2 || 999) || e - e2; });
  if (!keys.length) { card.append(...files.slice(0, 3).map(line)); return card; }
  // (The next one to watch has its button first on the page already — it plays from here when it is here: here, any of them.)
  card.append(h('div', { class: 'srv-row dsk-row' }, h('span', { class: 'grow' }, h('b', null, t('dskEpsN', { n: localDigits(keys.length) })), h('small', { class: 'src' }, formatBytes(files.reduce((n, f) => n + f.size, 0)))), h('button', { type: 'button', class: 'btn tonal dsk-choose', onclick: () => episodesSheet(m, files, changed) }, icon('list'), t('srvChoose'))));
  return card;
}
/** Every episode of a show on the disk, season by season, each version on a line of its own. */
function episodesSheet(m: Page, files: DiskFile[], changed: () => void): void {
  const sh = openSheet(m.name, t('close')); sh.el.classList.add('dsk-eps'); const eps = D.byEpisode(files); const seasons = [...new Set([...eps.keys()].map((k) => Number(k.split(':')[0])))].sort((a, b) => (a || 999) - (b || 999));
  sh.body.append(...seasons.flatMap((s) => [h('h4', { class: 'lib-h' }, s === 0 ? t('tvSpecials') : t('tvSeasonN', { n: localDigits(s) })),
    ...[...eps.entries()].filter(([k]) => Number(k.split(':')[0]) === s).sort(([a], [b]) => Number(a.split(':')[1]) - Number(b.split(':')[1])).flatMap(([k, vs]) => vs.map((f, i) => {
      const e = Number(k.split(':')[1]); const seen = lib.isSeen(`${m.id}:${k}`);
      return h('div', { class: 'dsk-ep' + (seen ? ' seen' : '') }, h('button', { type: 'button', class: 'video-row srv-ep', onclick: () => { sh.close(); void playDisk(m, f, files); } }, h('span', { class: 'ep-num' }, i ? '' : localDigits(e)), h('span', { class: 'grow' }, h('b', null, i ? t('dskOtherVersion') : t('episodeN', { n: e })), h('small', { class: 'src' }, versionWords(f)), h('small', { class: 'src dsk-file', dir: 'ltr' }, f.name)), icon('play')),
        iconButton('pencil', t('dskFixFile'), () => fileSheet(m, f, () => { sh.close(); changed(); })));
    }))]));
}

// ---- put right by hand
const typeWord = (m: { type: string; releaseInfo?: string; year?: string }) => [m.type === 'movie' ? t('tvFilm') : t('tvSeries'), localDigits(m.releaseInfo ?? m.year ?? '')].filter(Boolean).join(' · ');
/** The catalogue searched as it is typed; a tap picks. */
function titleSearch(start: string, pick: (m: cm.TvMeta) => void): HTMLElement {
  const input = h('input', { type: 'search', class: 'search-input', value: start, dir: 'auto', placeholder: t('tvSearchHint'), enterkeyhint: 'search' }) as HTMLInputElement; const out = h('div', { class: 'dsk-found', 'aria-live': 'polite' }); let my = 0;
  const run = async () => {
    const q = input.value.trim(); const n = ++my; if (!q) { out.replaceChildren(); return; } out.replaceChildren(h('div', { class: 'spinner small' }));
    try { const r = await cm.searchSmart(q); if (n !== my) return; out.replaceChildren(...(r.metas.length ? r.metas.slice(0, 20).map((m) => h('button', { type: 'button', class: 'result-row', onclick: () => pick(m) }, m.poster ? h('img', { class: 'mini-cover', src: m.poster, alt: '', loading: 'lazy' }) : h('span', { class: 'mini-cover dsk-nopic' }, icon('film')), h('span', { class: 'grow' }, h('span', { class: 'result-title', dir: 'auto' }, m.name), h('small', { class: 'src' }, typeWord(m))))) : [h('p', { class: 'empty small' }, t('noResults'))])); }
    catch { if (n === my) out.replaceChildren(h('p', { class: 'empty small' }, t('dskSearchFailed'), ' ', h('button', { type: 'button', class: 'btn tonal small', onclick: () => void run() }, t('tryAgain')))); }
  };
  input.addEventListener('input', debounce(() => void run(), 400)); void run();
  return h('div', { class: 'dsk-search' }, h('form', { class: 'search-form', onsubmit: (e: Event) => { e.preventDefault(); void run(); } }, input), out);
}
const asMatch = (m: cm.TvMeta) => ({ id: m.id, type: m.type, name: m.name, poster: m.poster, year: m.releaseInfo ?? m.year });
/** A whole title's files put on the right page (or left out: a home video, a lecture). */
export function fixSheet(d: DiskTitle, done: () => void): void {
  const sh = openSheet(t('dskWhich'), t('close')); sh.el.classList.add('dsk-fix');
  sh.body.append(h('p', { class: 'src dsk-file', dir: 'ltr' }, d.files.length > 1 ? `${nameOf(folderOf(d.files[0].path))} · ${localDigits(d.files.length)}` : d.files[0]?.name ?? ''), titleSearch(d.match?.name ?? d.title, (m) => { sh.close(); void D.setTitle(d.keys, asMatch(m), d.files).then((undo) => { done(); offerUndo(t('dskMoved', { name: m.name }), () => void undo().then(done)); }); }));
  sh.actions.append(h('button', { type: 'button', class: 'btn text', onclick: () => { sh.close(); void D.setTitle(d.keys, 'out', d.files).then((undo) => { done(); offerUndo(t('dskLeftOut'), () => void undo().then(done)); }); } }, icon('eyeOff'), t('dskNotFilm')));
}
/** One file: another title, or another season and episode of this one. */
function fileSheet(m: Page, f: DiskFile, done: () => void): void {
  const sh = openSheet(t('dskFixFile'), t('close'), { stack: true }); sh.el.classList.add('dsk-fix'); let s = f.season ?? 1, e = f.episode ?? 1;
  const step = (label: string, get: () => number, set: (n: number) => void, min: number) => { const out = h('output', null, localDigits(get())); const go = (d: number) => { set(Math.max(min, get() + d)); out.textContent = localDigits(get()); }; return h('div', { class: 'row' }, h('span', null, label), h('div', { class: 'progress-ctl' }, iconButton('minus', `${label} −`, () => go(-1)), out, iconButton('plus', `${label} +`, () => go(1)))); };
  sh.body.append(h('p', { class: 'src dsk-file', dir: 'ltr' }, f.name), step(t('animeSeason'), () => s, (n) => { s = n; }, 0), step(t('dskEpisode'), () => e, (n) => { e = n; }, 0),
    h('button', { type: 'button', class: 'dest-row', onclick: () => { sh.close(); const w = openSheet(t('dskWhich'), t('close')); w.el.classList.add('dsk-fix'); w.body.append(h('p', { class: 'src dsk-file', dir: 'ltr' }, f.name), titleSearch('', (x) => { w.close(); void D.setFile(f.path, { match: asMatch(x) }).then(() => { toast(t('dskMoved', { name: x.name })); done(); }); })); } }, icon('film'), h('span', { class: 'grow' }, t('dskOtherTitle')), icon('chevronRight')));
  sh.actions.append(h('button', { type: 'button', class: 'btn primary', onclick: () => { sh.close(); void D.setFile(f.path, { season: s, episode: e }).then(() => { toast(t('dskMoved', { name: `${m.name} · ${se({ season: s, episode: e })}` })); done(); }); } }, t('save')));
}

// ---- the folders
async function access(): Promise<boolean> { const p = ktPlugin() as unknown as { filesAccess?(o: { ask?: boolean }): Promise<{ all: boolean }> } | null; if (!p?.filesAccess) return true; try { return (await p.filesAccess({})).all; } catch { return true; } }
async function addFolder(): Promise<boolean> { const { pickDir } = await import('./videosLocal'); const d = await pickDir(); if (!d) return false; D.addDir(d); return true; }
function accessRow(): HTMLElement { return h('div', { class: 'dsk-access' }, icon('key'), h('span', { class: 'grow' }, t('dskAccess')), h('button', { type: 'button', class: 'btn tonal small', onclick: () => void (ktPlugin() as unknown as { filesAccess?(o: { ask?: boolean }): Promise<unknown> } | null)?.filesAccess?.({ ask: true }) }, t('dskAllow'))); }
function foldersSheet(done: () => void): void {
  let touched = false; const sh = openSheet(t('dskFolders'), t('close'), { onClose: () => { if (touched) done(); } }); const box = h('div'); sh.body.append(box);
  const draw = async () => {
    const [base, ok, out] = [await D.downloadsDir(), await access(), await D.outCount()]; const dirs = D.chosenDirs();
    box.replaceChildren(...(ok ? [] : [accessRow()]),
      h('label', { class: 'row switch-row' }, h('span', null, t('dskWithDownloads'), base ? h('small', { class: 'src dsk-file' }, h('bdi', { dir: 'ltr' }, base)) : null), h('input', { type: 'checkbox', role: 'switch', checked: D.withDownloads(), onchange: (e: Event) => { touched = true; void import('../settings').then((S) => S.updateSettings({ tvDiskDownloads: (e.target as HTMLInputElement).checked })); } })),
      ...dirs.map((d) => h('div', { class: 'row dsk-dir' }, icon('folder'), h('span', { class: 'grow' }, h('b', { dir: 'auto' }, nameOf(d)), h('small', { class: 'src dsk-file' }, h('bdi', { dir: 'ltr' }, d))), iconButton('close', `${t('remove')} · ${nameOf(d)}`, () => { touched = true; D.dropDir(d); void draw(); }))),
      h('button', { type: 'button', class: 'btn tonal dsk-add', onclick: () => void addFolder().then((x) => { if (x) { touched = true; void draw(); } }) }, icon('folderPlus'), t('dskAddFolder')),
      ...(out ? [h('button', { type: 'button', class: 'btn text', onclick: () => { touched = true; void D.bringBack().then(draw); } }, icon('undo'), t('dskBringBack', { n: localDigits(out) }))] : []));
  };
  void draw();
}

// ---- the tab
const VIEW = 'kt.tv.diskView'; type ViewPref = { show: 'all' | 'movie' | 'series' | 'none'; sort: 'new' | 'title' };
export function diskTab(body: HTMLElement, live: () => boolean): () => void {
  let pref: ViewPref = { show: 'all', sort: 'new' }; try { pref = { ...pref, ...(JSON.parse(localStorage.getItem(VIEW) ?? '{}') as Partial<ViewPref>) }; } catch { /* first time */ } if (pref.show === 'none') pref.show = 'all';
  const say = h('span', { class: 'src dsk-say', role: 'status' }); const chips = h('div', { class: 'chip-row dsk-chips' }); const out = h('div'); const head = h('div', { class: 'dsk-head' }, say, h('span', { class: 'grow' }), h('button', { type: 'button', class: 'btn tonal small dsk-folders', onclick: () => foldersSheet(() => void read()) }, icon('folder'), t('dskFolders')), iconButton('refresh', t('libraryRescan'), () => void read()));
  body.append(head, chips, out); let busy = false; let all: DiskTitle[] = [];
  const count = () => { const un = all.filter((x) => !x.match).length; const n = all.length - un; say.textContent = all.length ? t('dskCount', { titles: localDigits(n), files: localDigits(all.reduce((k, x) => k + x.files.length, 0)) }) : ''; };
  const save = () => { try { localStorage.setItem(VIEW, JSON.stringify(pref)); } catch { /* full */ } };
  const words = (x: DiskTitle) => { if (x.type === 'movie') { const v = D.versionsOf(x.files); return v.length > 1 ? t('dskVersions', { n: localDigits(v.length) }) : versionWords(v[0] ?? x.files[0]); } return t('dskEpsN', { n: localDigits(D.byEpisode(x.files).size || x.files.length) }); };
  const card = (x: DiskTitle) => tvCard({ id: x.match!.id, type: x.type, name: x.match!.name, poster: x.match!.poster, year: x.match!.year }, h('span', { class: 'anime-facts dsk-words' }, words(x)));
  const row = (x: DiskTitle) => h('div', { class: 'result-row dsk-un' }, h('span', { class: 'mini-cover dsk-nopic' }, icon('film')), h('span', { class: 'grow' }, h('span', { class: 'result-title', dir: 'auto' }, x.title, x.year ? ` (${localDigits(x.year)})` : ''), h('small', { class: 'src dsk-file', dir: 'ltr' }, x.files.length > 1 ? nameOf(folderOf(x.files[0].path)) : x.files[0].name), x.files.length > 1 ? h('small', { class: 'src' }, t('libraryFiles', { n: localDigits(x.files.length) })) : null), h('button', { type: 'button', class: 'btn tonal small', onclick: () => fixSheet(x, () => void show()) }, t('dskChoose')));
  let gridEl: ReturnType<typeof vgrid<DiskTitle>> | null = null; let shownKey = ''; let shownKind = ''; const byName = new Intl.Collator(undefined, { numeric: true });
  const show = async () => {
    all = await D.titles(); if (!live()) return; const un = all.filter((x) => !x.match); const known = all.filter((x) => x.match); if (!busy) count();
    if (pref.show === 'none' && !un.length) pref.show = 'all';
    const chip = (k: ViewPref['show'], label: string, n: number) => h('button', { type: 'button', class: 'chip small' + (pref.show === k ? ' on' : ''), 'aria-pressed': String(pref.show === k), onclick: () => { pref.show = k; save(); void show(); } }, label, n ? h('span', { class: 'chip-n' }, localDigits(n)) : null);
    chips.replaceChildren(...(all.length ? [chip('all', t('tvAll'), 0), chip('movie', t('tvFilmsPl'), known.filter((x) => x.type === 'movie').length), chip('series', t('tvSeriesPl'), known.filter((x) => x.type === 'series').length), ...(un.length ? [chip('none', t('libraryUnmatched'), un.length)] : []), ...(all.length > 2 ? [h('span', { class: 'chip-sep' }), h('button', { type: 'button', class: 'chip small dsk-sort', onclick: () => { pref.sort = pref.sort === 'new' ? 'title' : 'new'; save(); void show(); } }, icon('sort'), t(pref.sort === 'new' ? 'dskRecent' : 'sortTitle'))] : [])] : []));
    if (!all.length) { shownKey = ''; gridEl = null; if (busy) { if (!out.querySelector('.kc-skel, .skel')) out.replaceChildren(skeletonGrid()); return; } out.replaceChildren(await emptyState()); return; }
    const grid = (xs: DiskTitle[], kind: 'cards' | 'rows') => {
      const key = xs.map((x) => `${x.key}:${x.files.length}`).join(); if (gridEl?.isConnected && shownKind === kind) { if (key !== shownKey) gridEl.vg?.set(xs); shownKey = key; return; }
      gridEl = kind === 'rows' ? vgrid(xs, { cls: 'dsk-rows', card: row, estimate: 72 }) : vgrid(xs, { cls: 'anime-grid kc-grid', card }); shownKind = kind; shownKey = key; out.replaceChildren(kind === 'rows' ? h('div', { class: 'dsk-list' }, gridEl) : gridEl);
    };
    if (pref.show === 'none') { grid(un, 'rows'); return; }
    const xs = known.filter((x) => pref.show === 'all' || x.type === pref.show).sort((a, b) => (pref.sort === 'title' ? byName.compare(a.title, b.title) : b.at - a.at));
    if (!xs.length) { gridEl = null; shownKey = ''; out.replaceChildren(busy ? skeletonGrid() : h('p', { class: 'empty small' }, un.length ? t('dskNoneKnown') : t('noResults'))); return; }
    grid(xs, 'cards');
  };
  const emptyState = async (): Promise<HTMLElement> => { const dirs = await D.scanDirs(); const ok = await access(); return h('div', { class: 'empty' }, h('div', { class: 'glyph' }, icon('storage')), h('h2', null, dirs.length && (await D.scannedAt()) ? t('dskNothing') : t('dskOnThis')), h('p', null, t('dskWhy')), ...(ok ? [] : [accessRow()]), h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn primary', onclick: () => void addFolder().then((x) => { if (x) void read(); }) }, icon('folderPlus'), t('dskAddFolder')))); };
  const read = async () => {
    if (busy) return; busy = true; head.classList.add('busy'); say.textContent = t('dskReading'); void show();
    try { await D.scan((s) => { if (live()) say.textContent = s.at === 'folders' ? t('dskReadingN', { n: localDigits(s.n) }) : t('dskMatchingN', { n: localDigits(s.n), of: localDigits(s.of) }); }); } catch (e) { toast(String((e as Error).message ?? e), 'error'); }
    busy = false; if (!live()) return; head.classList.remove('busy'); void show();
  };
  const heard = () => { if (live()) void show(); }; window.addEventListener('kt-tv-disk', heard);
  // (The first time too: the downloads folder is one of those read, when it may be.)
  void (async () => { const at = await D.scannedAt(); const may = !!(await D.scanDirs()).length && await access(); if (!live()) return; if (may && (D.scanning() || Date.now() - at > 10 * 60e3)) void read(); else await show(); })();
  return () => window.removeEventListener('kt-tv-disk', heard);
}
