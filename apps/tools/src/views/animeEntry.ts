// One show: its cover and facts, the synopsis, the list entry (status, progress, score — written to AniList,
// kept and sent later when offline), relations, and the episodes — each found as a torrent through the
// providers and added as a download (in order, so it can play while it comes); a batch for the whole show.
import { h, icon, iconButton, toast, openSheet, pickButton, onLongPress } from '../ui/dom';
import { t, localDigits, countEpisodes, formatBytes, dateLocale, countResults } from '../i18n';
import { back, navigate } from '../router';
import { getSettings, updateSettings } from '../settings';
import { getEngine } from '../engine';
import * as al from '../anilist';
import { episodePic } from '../ui/discover';
import type { Anime, AlEntry } from '../anilist';
import { fmtUntil, titleOf, fmtFormat, statusName, tickCountdowns } from './anime';
import { buildQuery, searchAll, rank, releaseTags, providers, servesStreams, syncBuiltins, magnetOf, type TorrentResult, type ProviderEntry } from '../anime/providers';
import { parseFilename, matchesEpisode } from '../anime/anitomy';
import { ruleOf, saveRule, dropRule, downloadRange, downloadedEpisodes, fillersOf, checkRules, startAuto, type AutoRule } from '../anime/auto';
import type { Task } from '../engine/types';
import { coverOf } from '../anime/covers';
import { netLoad } from './animeNet';
import { ratingChip, advisoryLine, alertSwitch } from './tvExtras';
import { ratingValue } from '../tv/extras';
import { reviewIcon } from '../anime/reviewIcon';
import type { ShowNote } from '../anime/notes';

export function animeEntryView(id: number): HTMLElement & { dispose?: () => void } {
  const body = h('div', { class: 'body anime-entry' }, h('div', { class: 'center' }, h('div', { class: 'spinner' })));
  const title = h('div', { class: 'title' }, h('span', null, ''));
  const root = h('div', { class: 'view anime-entry-view' }, h('header', { class: 'topbar' }, iconButton('back', t('back'), () => back('/anime')), title, h('div', { class: 'topbar-actions' })), body) as HTMLElement & { dispose?: () => void };
  const ctl = new AbortController();
  let a: Anime | null = null; let gone = false; let range = -1; let have = new Map<number, Task>(); let disk = new Map<number, { path: string; name: string }>(); let fillers = new Set<number>(); let streams = 0; let art = new Map<number, al.EpisodeArt>();
  // (The user's notes on this show — loaded with its page, kept on the device — and the module that draws them.)
  let notes: ShowNote[] = []; let NV: typeof import('./animeNotes') | null = null;
  // (After an episode watched in the player: its row brought into view, and «Review it?» offered once.)
  let dropBar: (() => void) | null = null;
  const askReview = (ep: number) => {
    if (gone || !a || getSettings().animeAskReview === false || notes.some((x) => !x.review && x.ep === ep)) return;
    try { sessionStorage.removeItem('kt.anime.reviewAsk'); } catch { /* none */ }
    dropBar?.(); void import('./animeNotes').then((m) => { if (!gone) dropBar = m.reviewBar(ep, () => openNote(ep)); });
  };
  const pending = (key: string): { id: number; ep: number; at?: number } | null => { try { const x = JSON.parse(sessionStorage.getItem(key) ?? 'null'); return x && x.id === id ? x : null; } catch { return null; } };
  const onWatched = (e: Event) => { const d = (e as CustomEvent<{ id: number; ep: number }>).detail; if (d?.id === id) { if (NV) askReview(d.ep); focusEp(); } };
  window.addEventListener('kt-anime-watched', onWatched);
  const focusEp = () => { const f = pending('kt.anime.focusEp'); if (!f) return; requestAnimationFrame(() => { const row = body.querySelector<HTMLElement>(`.ep-row[data-ep="${f.ep}"]`); if (row) { row.scrollIntoView({ block: 'center' }); try { sessionStorage.removeItem('kt.anime.focusEp'); } catch { /* none */ } } }); };
  const notesChanged = () => void import('../anime/notes').then((N) => N.notesOf(id)).then((x) => { notes = x; if (!gone) draw(); });
  const openNote = (n: number) => void import('./animeNotes').then((m) => m.noteSheet(a!, n, notes.find((x) => !x.review && x.ep === n), notesChanged));
  const draw = () => {
    if (!a) return;
    const s = getSettings();
    (title.firstChild as HTMLElement).textContent = titleOf(a);
    const now = Date.now() / 1000;
    const fromSchedule = Math.max(0, ...(a.schedule ?? []).filter((x) => x.airingAt <= now).map((x) => x.episode));
    const airedCount = a.status === 'FINISHED' ? a.episodes ?? Math.max(fromSchedule, a.entry?.progress ?? 0) : a.nextAiring ? a.nextAiring.episode - 1 : a.status === 'NOT_YET_RELEASED' ? 0 : Math.max(fromSchedule, a.episodes ?? 0);
    const total = a.episodes ?? Math.max(airedCount, a.entry?.progress ?? 0);
    const facts = [a.format ? fmtFormat(a.format) : '', a.season ? `${t(({ WINTER: 'seasonWinter', SPRING: 'seasonSpring', SUMMER: 'seasonSummer', FALL: 'seasonFall' } as const)[a.season])} ${localDigits(a.seasonYear ?? '')}` : a.seasonYear ? localDigits(a.seasonYear) : '', a.episodes ? countEpisodes(a.episodes) : '', a.duration ? t('minutesEach', { n: a.duration }) : '', a.studioId ? '' : a.studio ?? ''].filter(Boolean).join(' · ');
    const head = h('section', { class: 'anime-head', style: a.color ? { '--cover-color': a.color } : undefined },
      a.banner ? h('img', { class: 'anime-banner', src: a.banner, alt: '' }) : null,
      h('div', { class: 'anime-head-row' }, h('button', { type: 'button', class: 'anime-cover big cover-btn', title: t('coverTitle'), 'aria-label': t('coverTitle'), onclick: () => void import('./animeNotes').then((m) => m.coverSheet(a!, () => draw())) }, coverOf(a) ? h('img', { src: coverOf(a), alt: '' }) : icon('film'), h('span', { class: 'cover-edit' }, icon('pen'))),
        h('div', { class: 'anime-head-text' }, h('h2', { dir: 'auto' }, titleOf(a)), a.titleNative && a.titleNative !== titleOf(a) ? h('p', { class: 'src', dir: 'auto' }, a.titleNative) : null, h('p', { class: 'anime-facts' }, facts, a.studio && a.studioId ? [' · ', h('a', { class: 'studio-link', href: `#/anime/studio/${a.studioId}?name=${encodeURIComponent(a.studio)}` }, a.studio)] : null),
          a.nextAiring ? h('p', { class: 'anime-next', dataset: { at: String(a.nextAiring.airingAt), ep: String(a.nextAiring.episode) } }, icon('clock'), h('span', { class: 'until' }, t('animeNextEp', { n: a.nextAiring.episode, t: fmtUntil(a.nextAiring.airingAt - now) }))) : null,
          a.isAdult ? advisoryLine(t('animeAdultAdvisory')) : null,
          h('div', { class: 'chips' }, ratingValue(a.score, 100) ? ratingChip(ratingValue(a.score, 100)!) : null, ...a.genres.slice(0, 6).map((g) => h('button', { type: 'button', class: 'chip small', onclick: () => navigate(`/anime?tab=search&genre=${encodeURIComponent(g)}`) }, g))))));
    // The list entry
    const e = a.entry;
    const track = h('section', { class: 'card anime-track' }, h('h3', null, t('tracking')),
      !al.linked() ? h('p', { class: 'hint' }, t('anilistLinkFirst'), ' ', h('button', { type: 'button', class: 'btn text small', onclick: () => void import('./anilistLink').then((m) => m.anilistSignIn(() => draw())) }, t('anilistSignInWith')))
        : h('div', { class: 'track-row' },
          pickButton(t('animeStatus'), al.AL_STATUSES.map((st) => [st, statusName(st)] as [al.AlStatus, string]), e?.status ?? 'CURRENT', (v) => void saveEntry({ ...(e ?? { progress: 0, score: 0 }), status: v, ...(v === 'COMPLETED' && a!.episodes ? { progress: a!.episodes, completedAt: e?.completedAt ?? al.today() } : {}), ...(v === 'CURRENT' && !e?.startedAt ? { startedAt: al.today() } : {}) }), t('close')),
          h('div', { class: 'progress-ctl' }, iconButton('minus', t('less'), () => e && e.progress > 0 && void saveEntry({ ...e, progress: e.progress - 1 })), h('span', { class: 'progress-num' }, `${localDigits(e?.progress ?? 0, 'prose')}${total ? ` / ${localDigits(total, 'prose')}` : ''}`), iconButton('plus', t('more'), () => void saveEntry({ ...(e ?? { status: 'CURRENT', progress: 0, score: 0, startedAt: al.today() }), progress: (e?.progress ?? 0) + 1 }))),
          e ? h('button', { type: 'button', class: 'btn text small', onclick: () => scoreSheet() }, icon('star'), e.score ? localDigits(e.score) : t('animeScore')) : h('button', { type: 'button', class: 'btn tonal small', onclick: () => void saveEntry({ status: 'PLANNING', progress: 0, score: 0 }) }, icon('bookmark'), t('animeAddToList')),
          e ? iconButton('trash', t('animeRemoveEntry'), () => void removeEntry()) : null));
    track.append(alertSwitch({ id: String(a.id), name: titleOf(a), kind: 'anime', keys: () => Array.from({ length: Math.max(0, airedCount) }, (_, i) => `1:${i + 1}`) }));
    track.append(h('div', { class: 'row-actions wrap' }, h('button', { type: 'button', class: 'btn tonal small col-add-btn', onclick: () => void import('./libraryUi').then((m) => m.addToCollectionSheet({ kind: 'anime', id: String(a!.id), name: titleOf(a!), poster: a!.cover, year: a!.seasonYear ? String(a!.seasonYear) : undefined, rating: a!.score ? (a!.score / 10).toFixed(1) : undefined })) }, icon('bookmarkAdd'), t('colAddTo'))));
    // Synopsis
    const syn = a.description ? h('section', { class: 'card anime-synopsis' }, h('h3', null, t('animeSynopsis')), h('p', { class: 'clamp', dir: 'auto', onclick: (ev: Event) => (ev.currentTarget as HTMLElement).classList.toggle('clamp') }, a.description.replace(/\r/g, '').replace(/[ \t]*\n(?:[ \t]*\n)+/g, '\n\n').trim())) : null;
    // Episodes
    const eps: HTMLElement[] = [];
    const sched = new Map((a.schedule ?? []).map((x) => [x.episode, x.airingAt]));
    const df = new Intl.DateTimeFormat(dateLocale('data'), { day: 'numeric', month: 'short' });
    const stream = (a.streaming ?? []).map((x, i, all) => ({ n: Number(/\b(?:Episode|Ep\.?|E)\s*(\d+)/i.exec(x.title)?.[1] ?? /(\d+)\s*$/.exec(x.title)?.[1] ?? (all.length === (a!.episodes ?? -1) ? i + 1 : NaN)), ...x }));
    const list = total || airedCount;
    const PAGE = 100; const pages = Math.ceil(list / PAGE);
    const nextUp = Math.min(list, Math.max(1, (e?.progress ?? 0) + 1));
    if (range < 0) range = Math.floor((nextUp - 1) / PAGE);
    const rangeChips = pages > 1 ? h('div', { class: 'chip-row wrap ep-ranges' }, ...Array.from({ length: pages }, (_, i) => h('button', { type: 'button', class: 'chip small' + (i === range ? ' on' : ''), onclick: () => { range = i; draw(); } }, `${localDigits(i * PAGE + 1, 'prose')}–${localDigits(Math.min(list, (i + 1) * PAGE), 'prose')}`))) : null;
    const from = pages > 1 ? range * PAGE + 1 : 1; const to = pages > 1 ? Math.min(list, (range + 1) * PAGE) : list;
    for (let n = from; n <= to; n++) {
      const aired = n <= airedCount || a.status === 'FINISHED'; const at = sched.get(n); const seen = !!e && n <= e.progress; const st0 = stream.find((x) => x.n === n); const ar = art.get(n);
      // (The streaming site's picture and title first, else ani.zip's — TheTVDB's — for the episodes the sites lack.)
      const st = st0 || ar ? { title: st0?.title || ar?.title, thumbnail: st0?.thumbnail || ar?.image } : undefined;
      const got = have.get(n); const filler = fillers.has(n); const noted = notes.some((x) => !x.review && x.ep === n);
      // («Hide spoilers»: past the next episode, no title and no picture.)
      const spoil = !!s.animeHideSpoilers && n > (e?.progress ?? 0) + 1;
      const epTitle = (!spoil && st?.title?.replace(/^Episode\s*\d+\s*[-–:]?\s*/i, '')) || t('episodeN', { n }); const onDisk = !got ? disk.get(n) : undefined;
      const rowEl = h('div', { class: 'ep-row' + (seen ? ' seen' : '') + (aired ? '' : ' future') + (got ? ' have' : ''), dataset: { ep: String(n) }, role: aired ? 'button' : undefined, tabindex: aired ? '0' : undefined,
        onclick: (ev: Event) => { if (!aired || (ev.target as Element).closest('button')) return; episodeSheet(a!, n, epTitle, st?.thumbnail, () => draw(), noted, () => openNote(n)); } },
        episodePic(spoil ? undefined : st?.thumbnail, localDigits(n, 'prose')),
        h('span', { class: 'grow' }, h('span', { class: 'ep-title', dir: 'auto' }, epTitle, onDisk ? h('span', { class: 'ep-badge have' }, t('onDisk')) : null, filler ? h('span', { class: 'ep-badge filler' }, t('filler')) : null, got ? h('span', { class: 'ep-badge have' }, got.state === 'done' ? t('downloaded') : t('downloading', { p: localDigits(got.total ? Math.round((got.done / got.total) * 100) : 0) })) : null), h('small', { class: 'src' }, at ? (aired ? df.format(new Date(at * 1000)) : fmtUntil(at - now)) : aired ? t('animeAired') : t('animeNotYet')),
          got && got.state !== 'done' ? h('div', { class: 'task-bar thin ep-prog' + (got.state === 'paused' || got.state === 'failed' ? ' paused' : '') }, h('i', { style: { width: `${got.total > 0 ? Math.round((got.done / got.total) * 100) : 2}%` } })) : null),
        onDisk ? iconButton('play', t('play'), () => void import('./anime').then((m) => m.playLocal(a!, n, onDisk.path, onDisk.name))) :
        got && got.state === 'done' ? iconButton('play', t('play'), () => void import('./player').then((m) => m.playTaskFile(got, got.files.length > 1 ? Math.max(0, got.files.findIndex((f) => /\.(mkv|mp4|webm|avi|mov|m4v)$/i.test(f.path))) : 0))) : aired ? iconButton('download', t('animeFindTorrents'), () => torrentSheet(a!, n)) : null,
        aired && streams && !(got && got.state === 'done') ? iconButton('play', t('streamWatch'), () => void import('./animeStream').then((m) => m.streamSheet(a!, n))) : null,
        aired ? (() => { const b = iconButton('more', t('reviewThisEp'), () => openNote(n)); b.replaceChildren(reviewIcon()); b.classList.add('ep-note-btn'); if (noted) { b.classList.add('on'); b.setAttribute('aria-pressed', 'true'); } return b; })() : null,
        al.linked() ? iconButton(seen ? 'check' : 'circle', seen ? t('animeSeen') : t('animeMarkSeen'), () => (seen && e ? unmark(e, n) : void saveEntry({ ...(e ?? { status: 'CURRENT', progress: 0, score: 0, startedAt: al.today() }), progress: seen ? n - 1 : n, ...(n === a!.episodes && !seen ? { status: 'COMPLETED', completedAt: al.today() } : {}) }))) : null);
      // (Held: the episode's options, among them deleting its download.)
      if (aired) onLongPress(rowEl, (ev) => episodeMenu(a!, n, epTitle, got, seen, al.linked() ? (to) => void saveEntry({ ...(e ?? { status: 'CURRENT', progress: 0, score: 0, startedAt: al.today() }), progress: to }) : null, () => draw(), ev, noted, () => openNote(n)));
      eps.push(rowEl);
    }
    const rule = ruleOf(a.id);
    const epsSec = h('section', { class: 'card anime-episodes' }, h('div', { class: 'card-head' }, h('h3', null, t('episodes')), h('div', { class: 'grow' }),
      // (The show's subtitles: its pack — a folder or an archive, each episode's file loaded when it plays — and the search.)
      h('button', { type: 'button', class: 'btn text small subs-btn', onclick: () => void import('./subPackSheet').then((m) => m.packSheet({ key: `al:${a!.id}`, title: titleOf(a!), anilistId: a!.id, lengths: list ? { '': list } : undefined })) }, icon('subtitles'), t('navSubs')),
      h('button', { type: 'button', class: 'btn tonal small', onclick: () => torrentSheet(a!, 0) }, icon('magnet'), a.format === 'MOVIE' ? t('animeFindTorrents') : t('animeBatch'))),
      a.format === 'MOVIE' || !list ? null : h('div', { class: 'row-actions wrap' }, h('button', { type: 'button', class: 'btn primary small', onclick: () => rangeSheet(a!, Math.max(1, (e?.progress ?? 0) + 1), Math.max(1, airedCount)) }, icon('download'), t('autoRange')),
        a.status === 'RELEASING' || a.status === 'NOT_YET_RELEASED' ? h('button', { type: 'button', class: 'btn small ' + (rule?.enabled ? 'tonal on' : 'text'), onclick: () => ruleSheet(a!, Math.max(1, airedCount + 1), () => draw()) }, icon('bell'), rule?.enabled ? t('autoOn') : t('autoOff')) : null), ...(rangeChips ? [rangeChips] : []), ...eps, ...(!list ? [h('p', { class: 'hint' }, t('animeNotYet'))] : []));
    // Relations, links
    const rel = a.relations?.filter((r) => ['PREQUEL', 'SEQUEL', 'SIDE_STORY', 'PARENT', 'ALTERNATIVE', 'SPIN_OFF', 'SOURCE', 'ADAPTATION'].includes(r.relation) && r.format !== 'MANGA' && r.format !== 'NOVEL') ?? [];
    const relSec = rel.length ? h('section', { class: 'card' }, h('h3', null, t('animeRelations')), h('div', { class: 'chips' }, ...rel.map((r) => h('button', { type: 'button', class: 'chip', onclick: () => navigate(`/anime/${r.id}`) }, h('small', null, relName(r.relation)), ' ', h('span', { dir: 'auto' }, r.title))))) : null;
    const links = [...(a.links ?? []).filter((l) => l.type === 'STREAMING').slice(0, 6), { site: 'AniList', url: a.url }, ...(a.idMal ? [{ site: 'MyAnimeList', url: `https://myanimelist.net/anime/${a.idMal}` }] : []), ...(a.trailer?.site === 'youtube' ? [{ site: t('tvTrailer'), url: `https://www.youtube.com/watch?v=${a.trailer.id}` }] : [])];
    const linkSec = h('section', { class: 'card' }, h('h3', null, t('animeLinks')), h('div', { class: 'chips' }, ...links.map((l) => h('a', { class: 'chip', href: l.url, target: '_blank', rel: 'noopener' }, icon('external'), l.site))));
    const notesSec = NV ? NV.notesCard(a, notes, notesChanged) : null;
    body.replaceChildren(...[head, track, syn, epsSec, notesSec, relSec, linkSec].filter((x): x is HTMLElement => !!x));
  };
  // (A save is never silent: «Saving…» when it takes a moment, then whether it was sent or kept to be sent.)
  const saveEntry = async (entry: AlEntry) => { if (!a) return; const slow = window.setTimeout(() => toast(t('animeSaving')), 400); try { const r = await al.saveOrQueue(a.id, entry, a.entry ?? null); a.entry = r.entry; draw(); toast(r.sent ? t('animeSaved') : t('animeQueued')); } catch (e) { toast(`AniList: ${(e as Error).message}`, 'error'); } finally { window.clearTimeout(slow); } };
  // (undo-redo) Unmarking episode n sets the progress to n − 1 — below the later episodes too. Shown at once, with the
  // progress it was in the Undo's line; sent to AniList only when the Undo is over (an Undo after sending would post a
  // second change, and its activity, where none was meant): Undo leaves AniList untouched and the entry exactly as it was.
  const unmark = (was: AlEntry, n: number) => {
    if (!a) return; const media = a; const next: AlEntry = { ...was, progress: n - 1 };
    const show = (x: AlEntry) => { media.entry = { ...x }; draw(); };
    show(next);
    void import('../ui/undo').then((u) => u.offerUndo(t('animeProgressSet', { to: localDigits(n - 1, 'prose'), from: localDigits(was.progress, 'prose') }), () => show(was), () => show(next), { commit: () => saveEntry(next) }));
  };
  const removeEntry = async () => { if (!a?.entry?.id) return; if (!(await askYes(t('animeRemoveEntryConfirm'), t('animeRemoveEntry')))) return; try { await al.remove(a.entry.id); a.entry = undefined; draw(); toast(t('animeRemoved')); } catch (e) { toast(`AniList: ${(e as Error).message}`, 'error'); } };
  const scoreSheet = () => {
    if (!a?.entry) return; const u = al.user()!; const max = al.scoreMax(u.scoreFormat); const step = al.scoreStep(u.scoreFormat);
    const sh = openSheet(t('animeScore'), t('close')); const out = h('output', null, localDigits(a.entry.score));
    const range = h('input', { type: 'range', min: '0', max: String(max), step: String(step), value: String(a.entry.score), oninput: () => { out.textContent = localDigits(Number(range.value)); } }) as HTMLInputElement;
    sh.body.append(h('div', { class: 'score-row' }, range, out));
    sh.actions.append(h('button', { type: 'button', class: 'btn primary', onclick: () => { sh.close(); void saveEntry({ ...a!.entry!, score: Number(range.value) }); } }, t('save')));
  };
  void al.episodeArt(id).then((x) => { art = x; if (x.size && a && !gone) draw(); });
  // (The show asked for with a time budget; a slow or failed answer is said, with «Try again», in place of the page.)
  netLoad<Anime>({ host: body, signal: ctl.signal, live: () => !gone, ask: (net, part) => al.media(id, { ...net, part } as al.HybridNet), show: (m) => { if (gone) return; a = m; draw(); void Promise.all([import('./animeNotes'), import('../anime/notes').then((N) => N.notesOf(id))]).then(([v, x]) => { NV = v; notes = x; if (gone) return; draw(); focusEp(); const ask = pending('kt.anime.reviewAsk'); if (ask && Date.now() - (ask.at ?? 0) < 10 * 60e3) askReview(ask.ep); }).catch(() => undefined); void import('../anime/library').then((l) => l.filesFor(m.id)).then((f) => { disk = f; if (f.size && !gone) draw(); }).catch(() => undefined); void downloadedEpisodes(m.id).then((x) => { have = x; if (!gone) draw(); }); void fillersOf(m).then((x) => { fillers = x; if (x.size && !gone) draw(); }).catch(() => undefined); void import('../anime/stream').then((st) => st.streamProviders()).then((x) => { streams = x.length; if (streams && !gone) draw(); }).catch(() => undefined); } });
  // Downloads of this show followed as they go: each episode's bar and percentage moved in place; the page
  // redrawn when one is added, finishes or fails.
  const offTasks = getEngine().onChange((ts) => {
    if (!a || gone) return; let redraw = false;
    for (const x of ts) {
      const m = x.meta as { anilistId?: number; episode?: number } | undefined; if (m?.anilistId !== a.id || !m.episode) continue;
      const had = have.get(m.episode); if (!had || had.state !== x.state) redraw = redraw || !had || x.state === 'done' || x.state === 'failed' || had.state === 'done';
      have.set(m.episode, x);
      const row = body.querySelector<HTMLElement>(`.ep-row[data-ep="${m.episode}"]`); if (!row) continue;
      const pct = x.total > 0 ? Math.round((x.done / x.total) * 100) : 0;
      const bar = row.querySelector<HTMLElement>('.ep-prog i'); if (bar) bar.style.width = `${Math.max(2, pct)}%`;
      const badge = row.querySelector<HTMLElement>('.ep-badge.have'); if (badge && x.state !== 'done') badge.textContent = t('downloading', { p: localDigits(pct) });
    }
    if (redraw) draw();
  });
  const tick = tickCountdowns(body);
  root.dispose = () => { gone = true; ctl.abort(); window.clearInterval(tick); offTasks(); window.removeEventListener('kt-anime-watched', onWatched); dropBar?.(); };
  return root;
}
/** A yes/no in the app's own sheet (a browser confirm() looks foreign and blocks). */
function askYes(text: string, yes: string): Promise<boolean> {
  return new Promise((res) => { const sh = openSheet(text, t('close')); sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => { sh.close(); res(false); } }, t('cancel')), h('button', { type: 'button', class: 'btn primary danger', onclick: () => { sh.close(); res(true); } }, yes)); });
}
const relName = (r: string): string => ({ PREQUEL: t('relPrequel'), SEQUEL: t('relSequel'), SIDE_STORY: t('relSide'), PARENT: t('relParent'), ALTERNATIVE: t('relAlternative'), SPIN_OFF: t('relSpinoff'), SOURCE: t('relSource'), ADAPTATION: t('relAdaptation') } as Record<string, string>)[r] ?? r;

/** The torrents of an episode (0: a batch or a movie): every provider asked at once, results ranked, one tap
 *  to download (in order, so it can play as it comes) with the show and episode remembered for tracking. */
/** A show's releases from every source, to pick one: to download (`mode` «download»), or to watch now (`stream`:
 *  played while it comes, and remembered — a batch goes on with the next episodes). */
export async function torrentSheet(a: Anime, episode: number, mode: 'download' | 'stream' = 'download'): Promise<void> {
  const sh = openSheet(episode ? `${titleOf(a)} · ${t('episodeN', { n: episode })}` : titleOf(a), t('close'));
  if (mode === 'stream') sh.body.append(h('p', { class: 'hint' }, t('chooseToWatchHint')), h('label', { class: 'switch-row small' }, h('span', { class: 'grow' }, t('watchAutoNext')), h('input', { type: 'checkbox', checked: !!getSettings().animeWatchAuto, onchange: (e: Event) => updateSettings({ animeWatchAuto: (e.target as HTMLInputElement).checked }) })));
  await syncBuiltins().catch(() => undefined);
  const ps = (await providers()).filter((p) => p.enabled && p.role !== 'stream' && servesStreams(p));
  if (!ps.length) { sh.body.append(h('div', { class: 'empty small' }, h('p', null, t('animeNoProviders')), h('button', { type: 'button', class: 'btn primary small', onclick: () => { sh.close(); navigate('/settings/anime'); } }, icon('puzzle'), t('animeProviders')))); return; }
  // (The releases source by source, as the stream list shows them — src/views/streamList.ts —: a group per source in
  // the sources' order, each ranked as the show's choices say; the best of them all first, on its own. A source's chip
  // shows that source alone.)
  const status = h('div', { class: 'chips provider-chips' });
  const states = new Map<string, { state: 'loading' | 'done' | 'failed'; error?: string; items: TorrentResult[] }>(); let onlySrc = ''; const provs: ProviderEntry[] = [...ps];
  const resetChips = () => { onlySrc = ''; for (const p of ps) states.set(p.id, { state: 'loading', items: [] }); status.replaceChildren(...ps.map((p) => h('span', { class: 'chip small busy', dataset: { id: p.id } }, h('span', { class: 'spinner tiny' }), p.name))); };
  const list = h('div', { class: 'torrent-list stream-list' });
  const { streamGroup } = await import('./streamList');
  const want = getSettings().animeQuality;
  const filterOn = h('label', { class: 'switch-row small' }, h('span', { class: 'grow' }, t('animeOnlyMatching')), h('input', { type: 'checkbox', checked: true, onchange: () => redraw() }));
  let qual = ''; let sort: 'rank' | 'seeds' | 'size' = 'rank';
  const tools = h('div', { class: 'chip-row wrap search-tools' });
  const drawTools = () => tools.replaceChildren(...['', '2160', '1080', '720', '480'].map((q) => h('button', { type: 'button', class: 'chip small' + (qual === q ? ' on' : ''), onclick: () => { qual = q; drawTools(); redraw(); } }, q ? `${q}p` : t('allQualities'))), h('span', { class: 'chip-sep' }),
    h('button', { type: 'button', class: 'chip small', onclick: () => { sort = sort === 'rank' ? 'seeds' : sort === 'seeds' ? 'size' : 'rank'; drawTools(); redraw(); } }, icon('sort'), t(sort === 'rank' ? 'sortBest' : sort === 'seeds' ? 'sortSeeds' : 'sortSize')));
  drawTools();
  // (The name the sources are asked for, changeable: when the show's own titles find nothing, any name typed.)
  const nameIn = h('input', { type: 'search', class: 'search-input', dir: 'auto', enterkeyhint: 'search', placeholder: t('searchByName') }) as HTMLInputElement;
  const altTitles = h('div', { class: 'chip-row wrap alt-titles' });
  const nameForm = h('form', { class: 'search-form torrent-name', onsubmit: (e: Event) => { e.preventDefault(); void run(nameIn.value.trim()); } }, nameIn, h('button', { type: 'submit', class: 'btn tonal small' }, icon('search'), t('search')));
  sh.body.append(nameForm, altTitles, status, tools, ...(episode ? [filterOn] : []), list);
  let all: TorrentResult[] = [];
  const row = (r: TorrentResult) => {
    const p = parseFilename(r.title);
    const bits = [r.resolution ?? p.resolution ?? '', r.size ? formatBytes(r.size) : '', `↑${localDigits(r.seeders)}`, r.type === 'best' ? t('animeBest') : r.type === 'batch' || p.batch ? t('animeBatch') : '', p.group ?? r.group ?? '', r.provider].filter(Boolean).join(' · ');
    const tags = releaseTags(r, t('relBestTag')).filter((x) => x.id !== 'res' && x.id !== 'match');
    const main = h('button', { type: 'button', class: `result-row acc-${r.accuracy}` + (r.type === 'best' ? ' best' : ''), onclick: () => void add(r) }, icon(mode === 'stream' ? 'play' : r.url ? 'link' : 'magnet'), h('span', { class: 'grow', dir: 'auto' }, h('span', { class: 'result-title' }, r.title), tags.length ? h('span', { class: 'rel-tags', dir: 'ltr' }, ...tags.map((x) => h('span', { class: 'rel-tag' + (x.good ? ' good' : '') + ` t-${x.id}` }, x.label))) : null, h('small', { class: 'src' }, bits)));
    if (r.url || !canPick()) return main;
    return h('div', { class: 'result-wrap' }, main, h('button', { type: 'button', class: 'icon-btn result-files', title: t('pickFilesTitle'), 'aria-label': t('pickFilesTitle'), onclick: () => void add(r, true) }, icon('list')));
  };
  const canPick = () => !!getEngine().torrentInfo && getEngine().can.pickFiles && !(getSettings().debridDefault && getSettings().addons.includes('debrid'));
  const redraw = () => {
    const only = episode && (filterOn.querySelector('input') as HTMLInputElement).checked;
    const keep = (r: TorrentResult) => (!only || r.accuracy === 'high' || matchesEpisode(parseFilename(r.title), episode)) && (!qual || (r.resolution ?? parseFilename(r.title).resolution ?? '').startsWith(qual));
    const order = (rs: TorrentResult[]) => { const x = rank(rs.filter(keep), want); return sort === 'seeds' ? [...x].sort((p, q) => q.seeders - p.seeders) : sort === 'size' ? [...x].sort((p, q) => q.size - p.size) : x; };
    status.querySelectorAll<HTMLElement>('.chip[data-id]').forEach((c) => c.classList.toggle('on', c.dataset.id === onlySrc));
    const shownPs = provs.filter((p) => !onlySrc || p.id === onlySrc);
    const best = rank(shownPs.flatMap((p) => states.get(p.id)?.items ?? []).filter(keep), want)[0];
    const groups = shownPs.map((p) => { const st = states.get(p.id) ?? { state: 'loading' as const, items: [] }; const rs = order(st.items); return streamGroup({ id: p.id, name: p.name, state: st.state, error: st.error, count: rs.length, rows: rs.slice(0, 60).map(row) }); });
    list.replaceChildren(...(best ? [streamGroup({ id: 'best', name: t('animeBest'), state: 'done', count: 1, rows: [row(best)], cls: 'stream-best' })] : []), ...groups);
    if (!all.some(keep) && !status.querySelector('.busy')) list.append(h('p', { class: 'empty small' }, t('noResults')));
  };
  /** One release added: a batch (or any torrent, when asked) shows its files first — this episode's ticked. */
  const add = async (r: TorrentResult, choose = false) => {
    try {
      const source = r.url ? { url: r.url, ...(r.headers ? { headers: r.headers } : {}) } : { magnet: magnetOf(r) }; const meta = { anilistId: a.id, title: titleOf(a), episode: episode || undefined, batch: !episode || undefined, cover: a.cover, provider: r.provider, hash: r.hash, fileIdx: r.fileIdx };
      if (mode !== 'stream' && !r.url && getSettings().debridDefault && getSettings().addons.includes('debrid')) { const { sendToDebrid } = await import('../debrid/transfers'); const d = await sendToDebrid(source, { meta }); toast(d.kind === 'cloud' ? t('debridSent', { name: d.name }) : t('taskAdded', { name: d.name }), 'info', 5000, { label: t('toastShow'), run: () => navigate('/') }); sh.close(); return; }
      if (mode === 'stream') {
        // (Watched now: the file chosen first when asked; played while it comes; the release remembered.)
        let pick = r;
        if (choose && !r.url && canPick()) { const { pickFiles } = await import('./pickFiles'); const got = await pickFiles(source, r.title, episode ? [episode] : []); if (got === null) return; if (got !== 'all' && got.length) pick = { ...r, fileIdx: got[0] }; }
        sh.close(); const w = await import('../anime/watch'); w.rememberPick(a.id, r); await w.watchEpisode(a, episode, `${titleOf(a)}${episode ? ` · ${t('episodeN', { n: episode })}` : ''}`, pick, () => void torrentSheet(a, episode, 'stream')); return;
      }
      let files: number[] | undefined = !r.url && r.fileIdx !== undefined && episode ? [r.fileIdx] : undefined;
      if (!r.url && canPick()) {
        const { pickFiles } = await import('./pickFiles');
        const got = await pickFiles(source, r.title, episode ? [episode] : []); if (got === null) return;
        files = got === 'all' ? undefined : got;
      }
      const tk = await getEngine().add({ source, name: r.url ? r.title : undefined, sequential: !!r.url, files, meta });
      void import('../anime/watch').then((w) => w.rememberPick(a.id, r));
      // (Downloaded in the background: the show's page stays; «Show» goes to the download.)
      void import('../ui/dlFloat').then((m) => m.downloadStarted(tk, r.title)); sh.close();
    } catch (e) { toast(t('taskFailed', { error: String((e as Error).message ?? e) }), 'error', 5000); }
  };
  const base = await buildQuery(a, episode); let token = 0;
  nameIn.value = base.titles[0] ?? '';
  altTitles.replaceChildren(...base.titles.slice(0, 6).map((n) => h('button', { type: 'button', class: 'chip small', dir: 'auto', onclick: () => { nameIn.value = n; void run(n); } }, n)));
  async function run(name: string): Promise<void> {
    const my = ++token; all = []; list.replaceChildren(); resetChips();
    // (The show's own titles at first; a name typed by hand replaces them, and the sources search by it.)
    const q = name && name !== base.titles[0] ? { ...base, titles: [name, ...base.titles.filter((x) => x !== name)], query: name } : base;
    await searchAll(q, (p: ProviderEntry, res) => {
      if (my !== token) return;
      const chip = status.querySelector<HTMLElement>(`[data-id="${CSS.escape(p.id)}"]`);
      if (chip) { chip.classList.remove('busy'); chip.querySelector('.spinner')?.remove(); if (res instanceof Error) { chip.classList.add('failed'); chip.title = res.message; chip.prepend(icon('alert')); chip.onclick = () => toast(`${p.name}: ${res.message}`, 'error', 6000); } else { chip.append(h('small', null, ` ${countResults(res.length)}`)); chip.setAttribute('role', 'button'); chip.tabIndex = 0; chip.onclick = () => { onlySrc = onlySrc === p.id ? '' : p.id; redraw(); }; } }
      if (!provs.some((x) => x.id === p.id)) provs.push(p);
      states.set(p.id, res instanceof Error ? { state: 'failed', error: res.message, items: [] } : { state: 'done', items: res });
      if (!(res instanceof Error)) { all = all.concat(res); redraw(); }
      else redraw();
    });
    if (my === token && !all.length) list.replaceChildren(h('div', { class: 'empty small' }, h('p', null, t('noResultsTryName')), h('button', { type: 'button', class: 'btn tonal small', onclick: () => { nameIn.focus(); nameIn.select(); } }, icon('pen'), t('searchByName')), h('button', { type: 'button', class: 'btn text small', onclick: () => { sh.close(); navigate(`/search?q=${encodeURIComponent(`${nameIn.value.trim() || titleOf(a)}${episode ? ` ${String(episode).padStart(2, '0')}` : ''}`)}`); } }, icon('magnet'), t('searchEverywhere'))));
  }
  await run('');
}

/** Episodes from–to in one go, with the show's choices (a batch download); optionally kept as a rule. */
function choiceFields(c: Pick<AutoRule, 'resolution' | 'group' | 'dub' | 'require' | 'avoid'>): HTMLElement[] {
  const res = h('div', { class: 'chip-row wrap' }); const drawRes = () => res.replaceChildren(...['', '2160', '1080', '720', '480'].map((q) => h('button', { type: 'button', class: 'chip small' + (c.resolution === q ? ' on' : ''), onclick: () => { c.resolution = q; drawRes(); } }, q ? `${q}p` : t('allQualities')))); drawRes();
  const dub = h('div', { class: 'chip-row wrap' }); const drawDub = () => dub.replaceChildren(...([['any', t('audioAny')], ['sub', t('audioSub')], ['dub', t('audioDub')]] as const).map(([k, l]) => h('button', { type: 'button', class: 'chip small' + (c.dub === k ? ' on' : ''), onclick: () => { c.dub = k; drawDub(); } }, l))); drawDub();
  const text = (label: string, k: 'group' | 'require' | 'avoid', ph: string) => h('label', { class: 'field' }, h('span', null, label), h('input', { type: 'text', dir: 'ltr', value: c[k], placeholder: ph, oninput: (e: Event) => { c[k] = (e.target as HTMLInputElement).value; } }));
  return [h('span', { class: 'label' }, t('animeQuality')), res, h('span', { class: 'label' }, t('audioPref')), dub, text(t('releaseGroup'), 'group', 'SubsPlease'), text(t('mustHave'), 'require', 'HEVC, 10bit'), text(t('mustNotHave'), 'avoid', 'CR, AAC')];
}
function rangeSheet(a: Anime, from: number, to: number): void {
  const sh = openSheet(`${titleOf(a)} · ${t('autoRange')}`, t('close'));
  const r0 = ruleOf(a.id); const c = { resolution: r0?.resolution ?? getSettings().animeQuality, group: r0?.group ?? '', dub: r0?.dub ?? 'any', require: r0?.require ?? '', avoid: r0?.avoid ?? '' } as Pick<AutoRule, 'resolution' | 'group' | 'dub' | 'require' | 'avoid'>;
  const num = (label: string, v: number, set: (n: number) => void) => h('label', { class: 'num-field' }, h('span', null, label), h('input', { type: 'number', min: '1', value: String(v), inputmode: 'numeric', onchange: (e: Event) => set(Math.max(1, Number((e.target as HTMLInputElement).value) || 1)) }));
  let skipFillers = false, skipHave = true, preferBatch = a.status === 'FINISHED', keep = false, review = getSettings().animeReview ?? true;
  const sw = (label: string, on: boolean, set: (v: boolean) => void) => h('label', { class: 'row switch-row' }, h('span', null, label), h('input', { type: 'checkbox', checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));
  sh.body.append(h('div', { class: 'num-row' }, num(t('fromEpisode'), from, (n) => { from = n; }), num(t('toEpisode'), to, (n) => { to = n; })), ...choiceFields(c),
    sw(t('skipFillers'), skipFillers, (v) => { skipFillers = v; }), sw(t('skipDownloaded'), skipHave, (v) => { skipHave = v; }), sw(t('preferBatch'), preferBatch, (v) => { preferBatch = v; }),
    ...(a.status === 'RELEASING' ? [sw(t('autoKeep'), keep, (v) => { keep = v; })] : []), sw(t('reviewPicks'), review, (v) => { review = v; updateSettings({ animeReview: v }); }));
  const go = h('button', { type: 'button', class: 'btn primary' }, icon('download'), t('autoRangeStart')) as HTMLButtonElement;
  sh.actions.append(go);
  go.addEventListener('click', async () => {
    if (to < from) [from, to] = [to, from];
    const log = h('div', { class: 'range-log' }); let stopped = false;
    sh.body.replaceChildren(h('p', { class: 'src' }, `${t('episodeN', { n: from })} – ${t('episodeN', { n: to })}`), log);
    sh.actions.replaceChildren(h('button', { type: 'button', class: 'btn tonal', onclick: () => { stopped = true; } }, t('stop')));
    if (keep) { saveRule({ anilistId: a.id, title: titleOf(a), cover: a.cover, ...c, next: to + 1, enabled: true }); startAuto(); }
    if (review && !(preferBatch && to - from >= 3)) { await reviewRange(sh, log, a, { from, to, choices: c, skipFillers, skipHave, preferBatch }, () => stopped); return; }
    const n = await downloadRange(a, { from, to, choices: c, skipFillers, skipHave, preferBatch }, (ep, state, title) => {
      log.prepend(h('div', { class: 'range-row s-' + state }, h('b', null, localDigits(ep)), h('span', { class: 'grow', dir: 'auto' }, state === 'added' || state === 'batch' ? title ?? '' : t(state === 'have' ? 'downloaded' : state === 'filler' ? 'filler' : 'autoNone'))));
    }, () => stopped);
    toast(t('autoRangeDone', { n: countEpisodes(n) })); sh.actions.replaceChildren(h('button', { type: 'button', class: 'btn primary', onclick: () => { sh.close(); } }, t('done')));
  });
}
/** The auto downloader for one show: new episodes fetched as they air, with these choices. */
function ruleSheet(a: Anime, next: number, changed: () => void): void {
  const sh = openSheet(`${titleOf(a)} · ${t('autoTitle')}`, t('close'));
  const r = ruleOf(a.id) ?? { anilistId: a.id, title: titleOf(a), cover: a.cover, resolution: getSettings().animeQuality, group: '', dub: 'any', require: '', avoid: '', next, enabled: true } as AutoRule;
  const c = { ...r };
  const from = h('input', { type: 'number', min: '1', value: String(r.next), inputmode: 'numeric', onchange: (e: Event) => { c.next = Math.max(1, Number((e.target as HTMLInputElement).value) || 1); } });
  const numF = (label: string, k: 'minSeeders' | 'maxSizeMb' | 'delayHours', hint?: string) => h('label', { class: 'num-field' }, h('span', null, label, hint ? h('small', { class: 'src' }, ` ${hint}`) : null), h('input', { type: 'number', min: '0', value: String(c[k] ?? ''), placeholder: '0', inputmode: 'numeric', onchange: (e: Event) => { const v = Number((e.target as HTMLInputElement).value); c[k] = v > 0 ? v : undefined; } }));
  const provIn = h('input', { type: 'text', dir: 'ltr', value: c.providers ?? '', placeholder: 'site-a, site-b', onchange: (e: Event) => { c.providers = (e.target as HTMLInputElement).value.trim() || undefined; } });
  sh.body.append(h('p', { class: 'hint' }, t('autoHint')), h('label', { class: 'num-field' }, h('span', null, t('fromEpisode')), from), ...choiceFields(c),
    h('details', { class: 'auto-more' }, h('summary', null, t('autoMoreRules')), numF(t('autoMinSeeders'), 'minSeeders'), numF(t('autoMaxSize'), 'maxSizeMb', 'MB'), numF(t('autoDelay'), 'delayHours', t('hoursUnit')), h('label', { class: 'field' }, h('span', { class: 'label' }, t('autoProviders'), h('small', { class: 'src' }, ` ${t('autoProvidersHint')}`)), provIn)));
  sh.actions.append(...(ruleOf(a.id) ? [h('button', { type: 'button', class: 'btn tonal', onclick: () => { dropRule(a.id); toast(t('autoOff')); sh.close(); changed(); } }, icon('trash'), t('autoStop'))] : []),
    h('button', { type: 'button', class: 'btn primary', onclick: async () => { saveRule({ ...c, enabled: true }); startAuto(); sh.close(); changed(); toast(t('autoOn')); await checkRules(false); } }, icon('bell'), t('autoSave')));
}

/** One episode, held: what can be done with it — watch, download, choose a release, mark it (or every one up to
 *  it) seen or not, its download's details, and its download deleted (files and all). */
function episodeMenu(a: Anime, n: number, title: string, got: Task | undefined, seen: boolean, setProgress: ((to: number) => void) | null, changed: () => void, at?: Event, noted = false, note?: () => void): void {
  const sh = openSheet(`${titleOf(a)} · ${t('episodeN', { n })}`, t('close'), { at }); sh.el.classList.add('ep-menu');
  const row = (ic: string, label: string, fn: () => void, cls = '') => sh.body.append(h('button', { type: 'button', class: 'dest-row' + cls, onclick: () => { sh.close(); fn(); } }, icon(ic), h('span', { class: 'grow', dir: 'auto' }, label)));
  sh.body.append(h('p', { class: 'src', dir: 'auto' }, title));
  row('play', got?.state === 'done' ? t('play') : t('epWatchNow'), () => void import('../anime/watch').then((m) => m.watchEpisode(a, n, `${titleOf(a)} · ${t('episodeN', { n })}`)));
  if (!got) row('download', t('epDownloadBest'), () => void (async () => { const { findBest } = await import('../anime/watch'); toast(t('watchFinding')); const best = await findBest(a, n); if (!best) { toast(t('watchNone'), 'error'); return; } const { addFor } = await import('../anime/auto'); const tk = await addFor({ ...a, title: titleOf(a) } as Anime, best, n); void import('../ui/dlFloat').then((m) => m.downloadStarted(tk, best.title)); changed(); })());
  row('magnet', t('epChoose'), () => void torrentSheet(a, n));
  if (note) row('note', noted ? t('noteEditEp') : t('noteWriteEp'), note);
  if (setProgress) { row(seen ? 'circle' : 'check', seen ? t('epMarkUnseen') : t('animeMarkSeen'), () => setProgress(seen ? n - 1 : n)); if (!seen && n > 1) row('check', t('epMarkUpTo', { n: localDigits(n) }), () => setProgress(n)); }
  if (got) {
    row('info', t('details'), () => navigate(`/task/${encodeURIComponent(got.id)}`));
    row('trash', t('epDeleteDownload'), () => void import('./epDelete').then((m) => m.deleteEpisodeSheet(got, n, changed)), ' danger');
  }
}

/** One episode, tapped: watch it now (the best release, played while it comes), online through a streaming
 *  extension, download it (the best release, or one chosen from the list), play what is downloaded, mark it seen. */
function episodeSheet(a: Anime, n: number, title: string, thumb: string | undefined, changed: () => void, noted = false, note?: () => void): void {
  const sh = openSheet(`${titleOf(a)} · ${t('episodeN', { n })}`, t('close')); sh.el.classList.add('ep-sheet');
  sh.body.append(h('div', { class: 'ep-sheet-head' }, thumb ? h('img', { src: thumb, alt: '' }) : h('span', { class: 'ep-num big' }, localDigits(n, 'prose')), h('b', { dir: 'auto' }, title)));
  const row = (ic: string, label: string, hint: string, fn: () => void, primary = false) => sh.body.append(h('button', { type: 'button', class: 'dest-row' + (primary ? ' primary' : ''), onclick: () => { sh.close(); fn(); } }, icon(ic), h('span', { class: 'grow' }, h('span', null, label), hint ? h('small', { class: 'src' }, hint) : null)));
  const show = titleOf(a);
  // (The sheet put back when the player is left.)
  const back = () => episodeSheet(a, n, title, thumb, changed, noted, note);
  void (async () => {
    const got = await import('../anime/watch').then((m) => m.taskFor(a.id, n));
    if (got) {
      const pct = got.total > 0 ? Math.round((got.done / got.total) * 100) : 0;
      sh.body.append(h('div', { class: 'ep-sheet-prog' }, h('div', { class: 'task-bar' }, h('i', { style: { width: `${got.state === 'done' ? 100 : pct}%` } })), h('small', { class: 'src' }, got.state === 'done' ? t('downloaded') : t('downloading', { p: localDigits(pct) }))));
      row('play', got.state === 'done' ? t('play') : t('stream'), got.state === 'done' ? (got.meta as { episode?: number } | undefined)?.episode === n ? '' : t('epWatchContinue', { name: got.name }) : t('epStreamHint'), () => void import('../anime/watch').then((m) => m.watchEpisode(a, n, `${show} · ${t('episodeN', { n })}`, undefined, back)), true);
      row('magnet', t('epChooseToWatch'), t('epChooseToWatchHint'), () => void torrentSheet(a, n, 'stream'));
      row('info', t('details'), '', () => navigate(`/task/${encodeURIComponent(got.id)}`));
    } else {
      // (Watch now says what it will play: the batch picked before, gone on in — or the best release found.)
      const watchRow = h('button', { type: 'button', class: 'dest-row primary', onclick: () => { sh.close(); void import('../anime/watch').then((m) => m.watchEpisode(a, n, `${show} · ${t('episodeN', { n })}`, undefined, back)); } }, icon('play'), h('span', { class: 'grow' }, h('span', null, t('epWatchNow')), h('small', { class: 'src watch-hint', dir: 'auto' }, t(getSettings().animeWatchAuto ? 'epWatchNowHint' : 'epWatchPickHint'))));
      sh.body.append(watchRow);
      void import('../anime/watch').then((m) => m.watchPlan(a, n)).then((plan) => { const hint = watchRow.querySelector('.watch-hint'); if (hint && plan.picked) hint.textContent = t('epWatchContinue', { name: plan.picked.title }); });
      row('magnet', t('epChooseToWatch'), t('epChooseToWatchHint'), () => void torrentSheet(a, n, 'stream'));
      void import('../anime/stream').then((st) => st.streamProviders()).then((ps) => { if (ps.length && sh.el.isConnected) row('globe', t('streamWatch'), t('epOnlineHint'), () => void import('./animeStream').then((m) => m.streamSheet(a, n))); });
      row('download', t('epDownloadBest'), t('epDownloadBestHint'), () => void (async () => {
        const { findBest } = await import('../anime/watch');
        toast(t('watchFinding'));
        const best = await findBest(a, n);
        if (!best) { toast(t('watchNone'), 'error', 5000); torrentSheet(a, n); return; }
        const { addFor } = await import('../anime/auto'); const tk = await addFor({ ...a, title: show } as Anime, best, n);
        void import('../ui/dlFloat').then((m) => m.downloadStarted(tk, best.title)); changed();
      })().catch((e) => toast(String((e as Error).message ?? e), 'error')));
    }
    row('magnet', t('epChoose'), t('epChooseHint'), () => void torrentSheet(a, n));
    if (note) row('note', noted ? t('noteEditEp') : t('noteWriteEp'), t('noteEpHint'), note);
    void packSubRow(sh, `al:${a.id}`, undefined, n);
  })();
}
/** Another player is the default: the subtitle the show's pack gives this episode, shown before it plays, with
 *  «Change»; after a hand-over of this episode, «Wrong subtitle?» too. */
export async function packSubRow(sh: { body: HTMLElement; el: HTMLElement }, key: string, season: number | undefined, n: number): Promise<void> {
  const { canPlayExternally } = await import('./player'); if (!canPlayExternally()) return;
  const s = getSettings(); const outs = Object.values(s.extPlayers ?? {}).flatMap((x) => Object.values(x ?? {}));
  if (s.playerWith === 'app' && !outs.some((v) => v && v !== 'app' && v !== 'ask')) return;
  const PK = await import('../player/subPacks'); const p = PK.packOf(key); if (!p?.on) return;
  let scan: import('../player/subPacks').PackScan; try { scan = await PK.scanPack(p); } catch { return; }
  const draw = () => { const pp = PK.packOf(key) ?? p; const r = PK.fileFor(pp, scan, PK.wantFor(pp, season, n), getSettings().subLangs); return r; };
  const { reasonText } = await import('./subPackSheet'); const { chooseForEpisode, lastHanded } = await import('../player/external/packSubs');
  const name = h('span', { class: 'name', dir: 'auto' }); const why = h('small', { class: 'src pack-why' });
  const fill = () => { const r = draw(); name.textContent = r.file ? r.file.path.split('/').pop() ?? r.file.path : t('extSubNone'); why.textContent = r.file ? reasonText(r.ranked.find((x) => x.file === r.file), r.manual) : ''; };
  const last = lastHanded(); const wrong = last && last.key === key && last.episode === n && (last.season ?? undefined) === season;
  const el = h('div', { class: 'dest-row ep-sub-row' }, icon('subtitles'), h('span', { class: 'grow' }, h('b', null, t('extSubRow')), name, why),
    h('button', { type: 'button', class: 'btn tonal small ep-sub-change', onclick: () => void chooseForEpisode(key, season, n, () => fill()) }, wrong ? t('extWrongSub') : t('extSubChange')));
  fill(); if (sh.el.isConnected) sh.body.append(el);
}

/** The review: every episode's pick shown before anything is added — changeable from the releases that fit —
 *  and, when every pick is clear, added by itself after a short countdown (which can be stopped). */
async function reviewRange(sh: ReturnType<typeof openSheet>, log: HTMLElement, a: Anime, o: Parameters<typeof downloadRange>[1], stopped: () => boolean): Promise<void> {
  const { planRange, addFor } = await import('../anime/auto');
  const rowOf = new Map<number, HTMLElement>();
  const label = (r: TorrentResult) => { const p = parseFilename(r.title); return [r.resolution ?? p.resolution ?? '', r.size ? formatBytes(r.size) : '', `↑${localDigits(r.seeders)}`, p.group ?? r.group ?? '', r.provider].filter(Boolean).join(' · '); };
  const draw = (it: import('../anime/auto').PlanItem) => {
    const el = h('div', { class: 'range-row review s-' + (it.state === 'pick' ? (it.clear ? 'added' : 'unsure') : it.state) },
      h('b', null, localDigits(it.ep)),
      h('span', { class: 'grow' }, h('span', { dir: 'auto' }, it.pick ? it.pick.title : t(it.state === 'have' ? 'downloaded' : it.state === 'filler' ? 'filler' : 'autoNone')), it.pick ? h('small', { class: 'src' }, `${label(it.pick)}${it.clear ? '' : ` · ${t('reviewUnsure')}`}`) : null),
      it.options.length > 1 ? h('button', { type: 'button', class: 'btn text small', onclick: () => { const s2 = openSheet(`${t('episodeN', { n: it.ep })}`, t('close'), { stack: true }); s2.body.append(...it.options.map((r) => h('button', { type: 'button', class: 'result-row' + (r === it.pick ? ' best' : ''), onclick: () => { it.pick = r; it.clear = true; s2.close(); const nel = draw(it); rowOf.get(it.ep)?.replaceWith(nel); rowOf.set(it.ep, nel); } }, icon('magnet'), h('span', { class: 'grow', dir: 'auto' }, h('span', { class: 'result-title' }, r.title), h('small', { class: 'src' }, label(r)))))); } }, t('reviewChange')) : null);
    return el;
  };
  log.replaceChildren(h('p', { class: 'hint' }, t('reviewFinding')));
  const plan = await planRange(a, o, (it) => { const el = draw(it); rowOf.set(it.ep, el); log.append(el); }, stopped);
  log.querySelector('.hint')?.remove();
  const picks = () => plan.filter((x) => x.state === 'pick' && x.pick);
  let timer = 0;
  const addAll = async () => {
    window.clearInterval(timer); let n = 0; sh.actions.replaceChildren(h('div', { class: 'spinner small' }));
    for (const it of picks()) { try { await addFor(a, it.pick!, it.ep); n++; } catch { /* next */ } }
    toast(t('autoRangeDone', { n: countEpisodes(n) })); sh.actions.replaceChildren(h('button', { type: 'button', class: 'btn primary', onclick: () => { sh.close(); } }, t('done')));
  };
  const add = h('button', { type: 'button', class: 'btn primary' }, icon('download'), t('reviewAdd', { n: countEpisodes(picks().length) })) as HTMLButtonElement;
  add.addEventListener('click', () => void addAll());
  sh.actions.replaceChildren(h('button', { type: 'button', class: 'btn tonal', onclick: () => { window.clearInterval(timer); sh.close(); } }, t('cancel')), add);
  if (!picks().length) { add.disabled = true; return; }
  // Every pick clear: added after ten seconds unless stopped or changed (a countdown).
  if (plan.every((x) => x.state !== 'pick' || x.clear)) {
    let left = 10; const note = h('p', { class: 'hint review-count' }); log.prepend(note);
    const tick = () => { note.textContent = t('reviewCountdown', { n: localDigits(left) }); if (left-- <= 0) void addAll(); };
    tick(); timer = window.setInterval(tick, 1000);
    log.addEventListener('click', () => { window.clearInterval(timer); note.remove(); }, { once: true });
  }
}
