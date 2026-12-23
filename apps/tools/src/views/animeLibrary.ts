// Anime › Library: the user's own titles (anime/myLibrary.ts) — kept with their status and progress whether or not
// there are files of them, the same as his AniList list when he is signed in —, by status; what to go on with from the
// device, and the files found on it that belong to no title yet.
import { h, icon, openSheet, debounce } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { navigate } from '../router';
import { getSettings } from '../settings';
import { nativePlatform } from '../native';
import { isPc } from './libraryUi';
import * as al from '../anilist';
import type { Anime } from '../anilist';
import * as L from '../anime/myLibrary';
import type { LibFile, LibShow } from '../anime/library';
import { coverOf } from '../anime/covers';
import { skeletonRows } from '../ui/cards';
import { oneLine } from '../ui/phoneHeader';
import { titleMenu } from '../ui/titleMenu';
import { animeCard, fmtFormat, itemOf, playLocal, titleOf } from './anime';
import { vgrid, type VGridEl } from '../ui/vgrid';
import { STATUSES, statusWord } from './libActions';
import { failBlock, slowFault } from './animeNet';
import { netReason } from '../ui/netReason';

type Which = 'ALL' | L.LibStatus;
const PICK = 'kt.anime.libStatus';
/** A title of the library as a card shows it (what AniList says of it more, when it is known). */
const asAnime = (e: L.LibEntry, m?: Anime): Anime => ({ ...(m ?? { id: e.id, title: e.name, cover: e.cover, format: e.format, episodes: e.eps, seasonYear: e.year, synonyms: [], genres: [], isAdult: false, url: '' }), entry: { status: e.status, progress: e.progress, score: e.score ?? 0 } });

export async function libraryTab(body: HTMLElement, alive: () => boolean): Promise<void> {
  const native = nativePlatform() === 'android' || isPc(); const lib = native ? await import('../anime/library') : null; if (!alive()) return;
  let which = ((): Which => { try { return (localStorage.getItem(PICK) as Which | null) ?? 'ALL'; } catch { return 'ALL'; } })();
  let files = new Map<number, Map<number, LibFile>>(); let unmatched: LibShow[] = []; let media = new Map<number, Anime>(); const fileNames = new Map<number, string>();
  const chips = oneLine(h('div', { class: 'chip-row wrap list-status', role: 'group', 'aria-label': t('animeStatus') })); const note = h('div', { class: 'lib-sync lib-part', role: 'status' }); const cont = h('div', { class: 'lib-part' }); const box = h('div', { class: 'lib-titles' }); const loose = h('div', { class: 'lib-part' }); const status = h('small', { class: 'src' });
  const addDir = async () => { const d = window.kurokawaTools as unknown as { pickDir?(): Promise<string | null> } | undefined; let p: string | null | undefined = await d?.pickDir?.(); if (!d?.pickDir) p = prompt(t('libraryAddDirAsk'), '/storage/emulated/0/') ?? ''; if (p) { lib!.addLibraryDir(p); void scan(true); } };
  body.append(chips, note, cont, box, loose, ...(lib ? [h('div', { class: 'row-actions wrap lib-head' }, h('button', { type: 'button', class: 'btn tonal small', onclick: () => void scan(true) }, icon('refresh'), t('libraryRescan')), h('button', { type: 'button', class: 'btn text small', onclick: () => void addDir() }, icon('folder'), t('libraryAddDir')), status)] : []));

  const extra = (a: Anime): HTMLElement | null => {
    const eps = files.get(a.id); if (!eps) return null; const aired = a.nextAiring ? a.nextAiring.episode - 1 : a.status === 'FINISHED' ? a.episodes ?? 0 : 0;
    let missing = 0; for (let e = (a.entry?.progress ?? 0) + 1; e <= aired; e++) if (!eps.has(e)) missing++;
    return h('span', { class: 'anime-facts' }, [t('libraryOnDisk', { n: localDigits(eps.size) }), missing ? t('libraryMissing', { n: localDigits(missing) }) : ''].filter(Boolean).join(' · '));
  };
  const asFile = (id: number): Anime => ({ id, title: fileNames.get(id) ?? '', synonyms: [], genres: [], isAdult: false, url: '' });
  const card = (a: Anime) => animeCard(a, extra(a));
  const draw = (): void => {
    if (!alive()) return; const all = L.all();
    const count = (w: Which) => (w === 'ALL' ? all.length : all.filter((e) => e.status === w).length);
    if (which !== 'ALL' && !count(which)) which = 'ALL';
    chips.replaceChildren(...(['ALL', ...STATUSES] as Which[]).filter((w) => w === 'ALL' || count(w)).map((w) => h('button', { type: 'button', class: 'chip small' + (which === w ? ' on' : ''), 'aria-pressed': String(which === w), dataset: { status: w }, onclick: () => { which = w; try { localStorage.setItem(PICK, w); } catch { /* none */ } draw(); } }, w === 'ALL' ? t('malAll') : statusWord(w), h('span', { class: 'chip-count' }, localDigits(count(w))))));
    chips.hidden = !all.length;
    // (What the account has not been told yet, or that there is none to tell.)
    const n = al.linked() ? L.unsent() : 0;
    note.replaceChildren(...(al.linked() ? (n ? [h('p', { class: 'hint' }, icon('clock'), t('libWaiting', { n: localDigits(n) }))] : []) : [h('p', { class: 'hint lib-signin' }, h('span', null, t('libSignIn')), h('button', { type: 'button', class: 'btn text small', onclick: () => void import('./anilistLink').then((m) => m.anilistSignIn(() => draw())) }, t('anilistSignInWith')))]));
    const shown = all.filter((e) => which === 'ALL' || e.status === which).sort((a, b) => b.at - a.at || a.name.localeCompare(b.name)).map((e) => asAnime(e, media.get(e.id)));
    const was = box.firstElementChild as VGridEl<Anime> | null;
    if (!shown.length) box.replaceChildren(h('div', { class: 'empty' }, h('div', { class: 'glyph' }, icon('library')), h('h2', null, t('libEmptyTitle')), h('p', null, t(isPc() ? 'libEmpty' : 'libEmptyTap')), h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn primary', onclick: () => navigate('/anime?tab=search') }, icon('search'), t('search')))));
    else if (was?.vg) was.vg.set(shown, card); else box.replaceChildren(vgrid(shown, { cls: 'anime-grid kc-grid', card }));
    // What to go on with: titles being watched whose next episode is on the device.
    const go = all.filter((e) => files.has(e.id) && (e.status === 'CURRENT' || e.status === 'REPEATING' || e.status === 'PAUSED' || (e.status === 'PLANNING' && e.src !== 'al'))).sort((a, b) => b.at - a.at).flatMap((e) => {
      const next = e.progress + 1; const f = files.get(e.id)!.get(next); if (!f) return []; const a = asAnime(e, media.get(e.id));
      return [titleMenu(h('button', { type: 'button', class: 'cont-card', onclick: () => void playLocal(a, next, f.path, f.name) }, coverOf(a) ? h('img', { src: coverOf(a), alt: '', loading: 'lazy' }) : h('span', { class: 'sched-noimg' }), h('span', { class: 'grow' }, h('span', { class: 'anime-title', dir: 'auto' }, titleOf(a)), h('small', { class: 'src' }, t('episodeN', { n: next }))), icon('play')), itemOf(a))];
    });
    cont.replaceChildren(...(go.length ? [h('h3', { class: 'lib-h' }, t('continueWatching')), h('div', { class: 'cont-row' }, ...go)] : []));
    // (Files of a title the user took out of his library stay reachable here, by hand.)
    // (By the files' own name while the catalogue has not told theirs — it is away, or they are not in it any more.)
    const out = [...files].filter(([id]) => !L.entry(id));
    loose.replaceChildren(...(out.length ? [h('h3', { class: 'lib-h' }, t('libFilesOnly')), ...out.map(([id, eps]) => { const a = media.get(id) ?? asFile(id); return titleMenu(h('button', { type: 'button', class: 'result-row lib-out', onclick: () => navigate(`/anime/${id}`) }, icon('film'), h('span', { class: 'grow' }, h('span', { class: 'result-title', dir: 'auto' }, titleOf(a)), h('small', { class: 'src' }, t('libraryFiles', { n: localDigits(eps.size) })))), itemOf(a)); })] : []),
      ...(unmatched.length ? [h('h3', { class: 'lib-h' }, t('libraryUnmatched')), ...unmatched.map((g) => h('div', { class: 'result-row' }, icon('film'), h('span', { class: 'grow' }, h('span', { class: 'result-title', dir: 'auto' }, g.title), h('small', { class: 'src' }, t('libraryFiles', { n: localDigits(g.files.length) }))), h('button', { type: 'button', class: 'btn tonal small', onclick: () => matchSheet(g.key, g.title, () => void scan(true)) }, t('libraryMatch'))))] : []));
  };
  const scan = async (refresh = false) => {
    if (!lib) return; status.textContent = '';
    if (!L.all().length) loose.replaceChildren(skeletonRows(3));
    try {
      const r = await lib.library(refresh, (w) => { status.textContent = t(w === 'scan' ? 'libraryScanning' : 'libraryMatching'); }); if (!alive()) return;
      unmatched = r.unmatched; files = new Map();
      for (const g of r.shows) { if (!fileNames.has(g.anilistId!)) fileNames.set(g.anilistId!, g.title); const m = files.get(g.anilistId!) ?? new Map<number, LibFile>(); for (const [ep, f] of lib.episodesOf(g)) if (!m.has(ep)) m.set(ep, f); files.set(g.anilistId!, m); }
      status.textContent = t('libraryCount', { shows: localDigits(files.size), files: localDigits(r.shows.reduce((n, g) => n + g.files.length, 0) + unmatched.reduce((n, g) => n + g.files.length, 0)) });
      const ids = [...files.keys()]; draw(); if (ids.length) media = new Map((await al.mediaMany(ids).catch(() => [] as Anime[])).map((m) => [m.id, m])); if (!alive()) return;
      // (What the account says of them, read just now: the whole list may not be here yet.)
      if (al.linked()) for (const [id, m] of media) { const l = L.entry(id); if (m.entry && (l ? !l.base || l.progress < m.entry.progress : !L.store().hidden[id])) { al.forgetMedia(id); L.noteRemote({ id, name: m.title, cover: m.cover, year: m.seasonYear, eps: m.episodes ?? undefined, format: m.format, status: m.entry.status, progress: m.entry.progress, score: m.entry.score, at: l?.at ?? Date.now() }); } }
      L.noteFiles(ids.map((id) => { const m = media.get(id); return { id, name: m?.title ?? r.shows.find((g) => g.anilistId === id)!.title, cover: m?.cover, year: m?.seasonYear, eps: m?.episodes ?? undefined, format: m?.format }; }));
    } catch (e) { status.textContent = netReason(e); }
    draw();
  };
  const onLib = (): void => { if (!alive() || !body.contains(box)) { window.removeEventListener('kt-anime-library', onLib); return; } draw(); };
  window.addEventListener('kt-anime-library', onLib);
  draw(); void scan();
  if (al.linked()) void import('../anime/libSync').then((m) => m.syncIfOld(60_000)).then(() => { if (alive()) draw(); });
}
/** A group of files matched to a show by hand. */
function matchSheet(key: string, title: string, done: () => void): void {
  const sh = openSheet(t('libraryMatch'), t('close'));
  const input = h('input', { type: 'search', class: 'search-input', value: title, dir: 'auto' }) as HTMLInputElement; const out = h('div');
  // (The last words asked for are the ones shown; ten seconds without an answer are said, with «Try again».)
  let runs = 0; let ctl: AbortController | null = null; const words = () => input.value.trim();
  const run = async () => {
    const mine = ++runs; ctl?.abort(); const c = ctl = new AbortController(); const q = words(); const live = () => mine === runs && sh.el.isConnected; if (!q) { out.replaceChildren(); return; }
    out.replaceChildren(h('div', { class: 'spinner small' })); const slow = window.setTimeout(() => { if (live()) out.replaceChildren(failBlock(slowFault(), () => void run())); }, al.scaled(10000));
    try {
      const r = (await al.searchBy({ q, adult: getSettings().animeAdult }, 1, { signal: c.signal })).media.filter((a) => a.id > 0).slice(0, 25); if (!live()) return;
      out.replaceChildren(...(r.length ? r.map((a) => h('button', { type: 'button', class: 'result-row', onclick: () => { void import('../anime/library').then((m) => { m.setMatch(key, a.id); sh.close(); done(); }); } }, a.cover ? h('img', { class: 'mini-cover', src: a.cover, alt: '' }) : icon('film'), h('span', { class: 'grow' }, h('span', { class: 'result-title', dir: 'auto' }, titleOf(a)), h('small', { class: 'src' }, [a.format ? fmtFormat(a.format) : '', a.seasonYear ? localDigits(a.seasonYear) : ''].filter(Boolean).join(' · '))))) : [h('p', { class: 'empty small' }, t('noResults'))]));
    } catch (e) { if (live() && al.faultKind(e) !== 'cancelled') out.replaceChildren(failBlock(e, () => void run())); } finally { window.clearTimeout(slow); }
  };
  input.addEventListener('input', debounce(() => void run(), 400));
  sh.body.append(h('form', { class: 'search-form', onsubmit: (e: Event) => { e.preventDefault(); void run(); } }, input), out); void run();
}
