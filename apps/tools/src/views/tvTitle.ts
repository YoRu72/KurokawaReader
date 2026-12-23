// A film's or a series' page: its picture, facts and summary, the cast, the trailer; the watchlist and «follow»
// (new episodes fetched as they air); a series' seasons and episodes — each marked seen or not, tapped to watch
// now (picked by itself as the settings say, else the best release, played while it comes), download it, or choose
// a stream from every source; a film the same.
import { customCover, ownLater } from '../anime/covers';
import { h, icon, iconButton, toast, openSheet, pickButton, onLongPress } from '../ui/dom';
import { menuCards } from './menuCards';
import { t, localDigits, dateLocale, countEpisodes } from '../i18n';
import { offerUndo } from '../ui/undo';
import { addToCollectionSheet } from './libraryUi';
import { updateSettings } from '../settings';
import { back, navigate } from '../router';
import { getEngine, isVideo } from '../engine';
import type { Task } from '../engine/types';
import { openExternal, ktPlugin } from '../native';
import * as cm from '../tv/cinemeta';
import { titleWait } from '../ui/titleWait';
import { netLoad, plainFault } from './animeNet';
import { scaled } from '../tv/tvCache';
import type { TvMeta, TvKind, TvEpisode } from '../tv/cinemeta';
import { bestOf, tvPrefs, type TvRelease } from '../tv/torrentio';
import { targetId, type TitleTarget, type Group } from '../streams/gather';
import type { WatchTarget } from '../streams/autoplay';
import * as lib from '../tv/library';
import { isQueued, type QueueNew } from '../library/queue';
import { episodePic, rail, poster } from '../ui/discover';
import { gather } from '../ui/gather';
import { tagChip, tvWords } from './tagTap';
import { advisoryLine, whereLine, alertSwitch, keysOfMeta, ratingGridSheet } from './tvExtras';
import { ratingValue, ratingGrid, randomEpisode, hasTrackers } from '../tv/extras';
import { whereOf, noteGenres } from '../tv/alerts';
import { getSettings } from '../settings';
import { magnetOf } from '../anime/providers';
import { parseFilename } from '../anime/anitomy';
import { epDl, taskFor } from '../downloads/epDlState';
import { epDlButton, type EpDlButton } from './epDlButton';
import { openEpMenu } from './epDownloadsMenu';
import * as TH from './titleHead';
import { epLabel } from './epLabel';
import { pendingTv, perEpisode, fromPack, isSeasonPack, packViaDebrid } from '../tv/seasonDownload';
import { tvFileEps } from '../tv/fileEps';
import { goOnInBatch, isBatch, noteFiles, noteSource, sameBatch, watchLabel } from '../streams/batch';
import { fileComplete } from '../player/source';
import * as EL from './epList';
import { recapSlot } from './recap';
import { matchEp, scrollTarget, stoppedAt, masked, type EpProgress, type SpoilerMask } from '../tv/epLogic';
import { ratingOf } from '../ratings/store';
import { arrangeSections } from '../library/detailLayout';
import * as PIC from './showPictures';
import { img as tmImg } from '../tv/tmdb';
import { runtimeName, tvGenreName } from './tvDiscover';
import { yearsOf } from '../ui/cards';

const epKey = (m: TvMeta, v: { season: number; episode: number }) => `${m.id}:${v.season}:${v.episode}`;

/** The downloads of this title (by its tt id, and season/episode). */
async function tasksOf(id: string): Promise<Task[]> { try { return (await getEngine().list()).filter((x) => (x.meta as { imdbId?: string } | undefined)?.imdbId === id); } catch { return []; } }

export function tvTitleView(type: TvKind, id: string, season?: number, from: { addon?: string; addonType?: string } = {}): HTMLElement & { dispose?: () => void } {
  // (The loader's own place at the top of the page: its placeholders, then its thin line or what it has to say — views/animeNet.ts.)
  const net = h('div', { class: 'entry-net' }, titleWait()); const body = h('div', { class: 'body anime-entry tv-entry' }, net); const ctl = new AbortController();
  const title = h('div', { class: 'title echo' }, h('span', null, ''));
  const root = h('div', { class: 'view anime-entry-view' }, h('header', { class: 'topbar' }, iconButton('back', t('back'), () => back('/tv')), title), body) as HTMLElement & { dispose?: () => void };
  let m: TvMeta | null = null; let rcp: HTMLElement | undefined; let similar: TvMeta[] = []; let gone = false; let tasks: Task[] = []; let sel = season ?? -1;
  // (The episodes' search — every season at once —, hidden ones shown or not, each one's watched share, the list opened at the next one.)
  let query = ''; let showHidden = false; let prog = new Map<string, EpProgress>(); let trk: HTMLElement | null | undefined;
  // (With the reader's own keys — views/tvTmdb.ts —: the text in the app's language, the cast's photos, pictures, where
  // it streams, the collection, the critics' scores; an episode group (arcs) shown in place of the seasons.)
  let X: typeof import('./tvTmdb') | null = null; let ex: import('./tvTmdb').Extras | null = null; let exEls: [string, HTMLElement | null][] = [];
  // Its pictures, for the large view: the poster, the wide picture of its head, then all the film database has.
  PIC.picturesCss(); const picRow = PIC.picturesRow(() => m?.name ?? '');
  const shots = (mm: TvMeta): PIC.Shot[] => PIC.joinShots([PIC.posterShot(customCover(mm.id)), PIC.posterShot(ex?.poster), PIC.posterShot(mm.poster), PIC.posterShot(mm.background, 'wide')], ex?.tm ? PIC.tmdbShots(ex.tm, tmImg) : []);
  let arc: import('./tvTmdb').Arc | null = null; let arcAt = 0;
  // (Which episodes the list shows — all, those here, those missing —; how much of a film was watched.)
  let show: TH.EpShow = 'all'; let filmShare = 0; TH.titleCss();
  const epName = (v: TvEpisode) => ex?.ep.get(`${v.season}:${v.episode}`)?.name ?? v.name; const epText = (v: TvEpisode) => ex?.ep.get(`${v.season}:${v.episode}`)?.overview ?? v.overview;
  // («On my server»: the copies on the user's own Plex or media server — src/media/titleCard.ts; only with one added.)
  let srvEl: HTMLElement | null = null;
  const loadSrv = (fresh = false) => { const mm = m; if (!mm || !(getSettings().mediaServers ?? []).some((x) => x.type !== 'webdav')) return; void import('../media/titleCard').then((C) => C.serverCard(mm, () => loadSrv(true), fresh)).then((el) => { if (gone) return; srvEl = el; soon(); }).catch(() => undefined); };
  // («On this device»: its files in the chosen folders — views/tvDisk.ts —, a download still in the list left to its own marks.)
  let disk: import('../tv/disk').DiskFile[] = []; let diskMod: typeof import('./tvDisk') | null = null; let diskEps = new Set<string>();
  const loadDisk = async () => { const mm = m; if (!mm || !(window.kurokawaTools || ktPlugin())) return; const [D, V] = await Promise.all([import('../tv/disk'), import('./tvDisk')]); const fs = await D.filesOf(mm.id, tasks); if (gone || (!fs.length && !disk.length)) return; disk = fs; diskMod = V; diskEps = new Set(D.byEpisode(fs).keys()); soon(); };
  const heardDisk = () => void loadDisk().catch(() => undefined);
  const search = EL.searchBox((q) => { query = q.trim(); draw(); }); const auto = EL.autoScroller(root);
  const { soon, began } = gather(() => draw(), () => !gone && !!m);
  /** The cover: the reader's own picture when there is one. A tap opens it large with the others; its pen changes it (views/animeNotes.ts coverSheet). */
  const changeCover = (mm: TvMeta) => void import('./animeNotes').then((N) => N.coverSheet({ id: mm.id, name: mm.name, cover: ex?.poster ?? mm.poster }, draw));
  const coverBox = (mm: TvMeta): HTMLElement => {
    const own = customCover(mm.id), src = own ?? ex?.poster ?? mm.poster; const change = () => changeCover(mm);
    const el = h('button', { type: 'button', class: `anime-cover big cover-btn${src ? ' sp-open' : ''}`, 'aria-label': src ? t('tmGallery') : t('coverTitle'), onclick: src ? () => void PIC.openShots(shots(mm), 0, mm.name) : change }, src ? h('img', { src, alt: '' }) : icon('film'));
    if (!own) ownLater(mm.id, el); return h('div', { class: 'cover-box' }, el, h('button', { type: 'button', class: 'cover-edit', title: t('coverTitle'), 'aria-label': t('coverTitle'), onclick: change }, icon('pen')));
  };
  /** The episode stopped in the middle, if that is where the series was left. */
  const goingOn = (mm: TvMeta): TvEpisode | null => { const k = stoppedAt(prog, (x) => lib.isSeen(`${mm.id}:${x}`)); return (k && mm.videos?.find((v) => `${v.season}:${v.episode}` === k)) || null; };
  const draw = () => {
    if (!m || gone) return; const mm = m; began();
    (title.firstChild as HTMLElement).textContent = mm.name;
    const inWl = lib.inWatchlist(mm.id); const imdb = /^tt\d+$/.test(mm.id); const rating = ratingValue(mm.imdbRating); const next: TvEpisode | null = mm.type === 'series' ? goingOn(mm) ?? lib.nextUp(mm) : null;
    if (inWl || Object.keys(lib.seen()).some((k) => k.startsWith(`${mm.id}:`) || k === mm.id)) noteGenres(mm.id, mm.genres);
    const scores = X ? X.scoreBadges(ex?.scores ?? null) : []; for (const x of scores) x.classList.remove('chip', 'small');
    const back0 = mm.background ? PIC.tapOpens(h('img', { class: 'anime-banner', src: mm.background, alt: '' }), PIC.openAt(() => shots(mm), PIC.posterShot(mm.background, 'wide')!.url, () => mm.name)) : mm.poster ? h('img', { class: 'anime-banner soft', src: mm.poster, alt: '' }) : null;
    const head = h('section', { class: 'anime-head tv-head-sec' }, back0,
      h('div', { class: 'anime-head-row' }, coverBox(mm),
        h('div', { class: 'anime-head-text' }, h('h2', { dir: 'auto' }, mm.name), TH.factsLine([mm.type === 'movie' ? t('tvFilm') : t('tvSeries'), yearsOf(mm), runtimeName(mm.runtime, true), mm.country ?? '']),
          TH.genresLine(rating ? TH.starLine(rating) : null, tvWords(mm.genres, mm.type, getSettings().animeAdult).slice(0, 5).map((w) => tagChip(w, 'th-genre'))),
          scores.length ? h('div', { class: 'th-scores' }, ...scores) : null, mm.advisory ? advisoryLine(mm.advisory) : null)),
      actions(mm, next, inWl, imdb));
    const desc = X ? X.overviewOf(ex, mm.description) : mm.description; const castCards = !!ex?.tm?.cast.length;
    const syn = TH.synopsis(mm.id, desc, [...(mm.director?.length ? [[t('tvDirector'), mm.director.join(t('listSep'))] as [string, string]] : []), ...(mm.cast?.length && !castCards ? [[t('tvCast'), mm.cast.join(t('listSep'))] as [string, string]] : [])]);
    const where = whereOf(mm.id); const whereEl = where.length ? whereLine(where) : null;
    // (A film's own way to watch is the head's button; a series' episodes:)
    let main: HTMLElement | null = null;
    if (mm.type === 'series') {
      const seasons = cm.seasonsOf(mm);
      if (sel < 0) sel = next?.season ?? seasons[0] ?? 1;
      const byKey = arc ? new Map((mm.videos ?? []).map((v) => [`${v.season}:${v.episode}`, v])) : null;
      const eps = arc && byKey ? (arc.parts[arcAt]?.eps ?? []).map((k) => byKey.get(k)).filter((v): v is TvEpisode => !!v) : (mm.videos ?? []).filter((v) => v.season === sel);
      if (ex && !arc) void ex.season(sel).then((more) => { if (more) soon(); });
      const hid = EL.hiddenOf(mm.id); const seenAt = lib.seen();
      const pool = query ? (mm.videos ?? []).filter((v) => v.season > 0 || sel === 0) : eps;
      const have = (v: TvEpisode) => taskFor(tasks, id, v.season, v.episode)?.state === 'done' || diskEps.has(`${v.season}:${v.episode}`);
      const shown = pool.filter((v) => matchEp(query, v.episode, v.name ?? '') && (showHidden || !hid.has(`${v.season}:${v.episode}`)) && (show === 'all' || (show === 'have' ? have(v) : cm.aired(v) && !have(v))));
      if (EL.epSort() === 'newest') shown.reverse();
      search.setCount(query ? shown.length : null);
      const hidCount = pool.filter((v) => hid.has(`${v.season}:${v.episode}`)).length;
      const df = new Intl.DateTimeFormat(dateLocale('data'), { day: 'numeric', month: 'short', year: 'numeric' });
      const isNext = (v: TvEpisode) => !!next && next.season === v.season && next.episode === v.episode;
      const strip = query ? null : TH.seasonStrip(eps.map((v) => ({ key: `${v.season}:${v.episode}`, label: epLabel({ kind: 'tv', season: v.season, episode: v.episode }), seen: lib.isSeen(epKey(mm, v)), share: prog.get(`${v.season}:${v.episode}`)?.ratio, have: have(v), aired: cm.aired(v), next: isNext(v) })), (k) => jump(k));
      main = h('section', { class: 'card anime-episodes' },
        TH.epToolsLine({
          heading: [arc ? TH.headingPick('ep-arc-pick', t('tmOrder'), arc.parts.map((p, i) => [String(i), p.name]), String(arcAt), (v) => { arcAt = Number(v); draw(); })
            : seasons.length > 1 ? TH.headingPick('ep-season-pick', t('franchiseSeasons'), seasons.map((s) => [String(s), s === 0 ? t('tvSpecials') : t('tvSeasonN', { n: localDigits(s) })]), String(sel), (v) => { sel = Number(v); draw(); })
              : h('h3', null, t('episodes'))],
          search, filter: { on: show !== 'all' || showHidden || EL.epSort() === 'newest', open: (ev) => choices(mm, ev, hidCount, eps) } }),
        search.el, strip,
        ...(!shown.length && pool.length ? [h('p', { class: 'hint' }, t('epFilterEmpty'))] : []),
        h('div', { class: 'ep-list' }, ...shown.map((v) => {
          const aired = cm.aired(v); const seen = lib.isSeen(epKey(mm, v)); const got = taskFor(tasks, id, v.season, v.episode);
          const mask = EL.maskOf(seen, isNext(v)); const p = prog.get(`${v.season}:${v.episode}`); const pw = EL.progressWords(p, seenAt[epKey(mm, v)], seen);
          const pic = episodePic(v.thumbnail, localDigits(v.episode)); EL.watchBar(pic, p, seen);
          // (A phone's line holds what was watched of it in place of its date; the stars too when there is room.)
          const rate = ratingValue(v.rating) ? h('span', { class: 'ep-rate', title: t('ratingChip', { n: localDigits(ratingValue(v.rating)!) }) }, `★ ${localDigits(ratingValue(v.rating)!)}`) : null; const pwEl = pw ? h('span', { class: 'ep-seen-when' }, pw) : null;
          const day = v.released ? (aired ? df.format(new Date(v.released)) : `${t('animeNotYet')} · ${df.format(new Date(v.released))}`) : '';
          const when = (pwEl && !document.documentElement.classList.contains('pc') ? [pwEl, seen ? rate : null] : [day, rate, pwEl]).filter((x): x is string | HTMLElement => !!x);
          const rowEl = h('div', { class: 'ep-row' + (seen ? ' seen' : '') + (aired ? '' : ' future') + (got || diskEps.has(`${v.season}:${v.episode}`) ? ' have' : '') + (hid.has(`${v.season}:${v.episode}`) ? ' hidden-ep' : ''), dataset: { se: `${v.season}:${v.episode}` }, role: aired ? 'button' : undefined, tabindex: aired ? '0' : undefined, onclick: (ev: Event) => { if (!aired || (ev.target as Element).closest('button')) return; episodeSheet(mm, v, got, rowEl.classList.contains('revealed') ? undefined : mask); } },
            pic,
            h('span', { class: 'grow ep-text' }, h('span', { class: 'ep-title' }, h('span', { class: 'ep-name', dir: 'auto' }, epTitleOf(v, query && v.season !== sel))),
              h('span', { class: 'ep-line2' }, got ? badge(got) : diskEps.has(`${v.season}:${v.episode}`) ? h('span', { class: 'ep-badge dl have' }, t('dskOnThis')) : null,
                h('small', { class: 'src ep-when' }, ...when.flatMap((x, i) => (i ? [h('span', { class: 'ep-sep' }, ' · '), x] : [x])))),
              got && got.state !== 'done' && got.state !== 'failed' ? h('div', { class: 'task-bar thin ep-prog' + (got.state === 'paused' ? ' paused' : '') }, h('i', { style: { width: `${got.total > 0 ? Math.round((got.done / got.total) * 100) : 2}%` } })) : null),
            // (One main button — played when it is here, else fetched — and the menu; a computer's wider row has «Watch» and «seen» beside.)
            aired ? h('span', { class: 'ep-actions' }, have(v) ? iconButton('play', t('play'), () => void watch(mm, v)) : dlButton(mm, v),
              have(v) ? null : wideBtn(iconButton('play', watchLabel(mm.id, v.season, v.episode), () => void watch(mm, v))), wideBtn(iconButton(seen ? 'check' : 'circle', seen ? t('animeSeen') : t('animeMarkSeen'), () => { lib.setSeen(epKey(mm, v), !seen); draw(); })),
              iconButton('more', t('epRowMenu'), (ev) => episodeMenu(mm, v, taskFor(tasks, id, v.season, v.episode), seen, arc ? eps : null, () => draw(), ev))) : null);
          EL.maskRow(rowEl, mask);
          // (Held: the episode's options, its download deleted among them.)
          if (aired) onLongPress(rowEl, (ev) => episodeMenu(mm, v, got, seen, arc ? eps : null, () => draw(), ev));
          return rowEl;
        })));
    }
    // («More like this»: titles of the add-on catalogue this one came from that share a genre with it — only what that
    // row already fetched; a title opened from anywhere else has none.)
    let like: HTMLElement | null = null;
    const more = mm.similar?.length ? mm.similar : similar;
    if (more.length) { const r = rail(t('tvMoreLikeThis'), 'grid'); r.fill(more.map((x) => poster({ image: customCover(x.id) ?? x.poster, title: x.name, sub: x.releaseInfo, onClick: () => navigate(cm.titleHref(x)) }))); like = r.el; like.classList.add('tv-like'); }
    // (The sections in the profile's order, those it hid left out — library/detailLayout.ts; the head always first.)
    // (Trakt's and Simkl's card — views/trackTitle.ts —, fetched only when a service's application values are here.)
    if (trk === undefined) { trk = null; if (hasTrackers()) void import('./trackTitle').then((x) => { if (gone || m !== mm) return; trk = x.trackCard({ type: mm.type, name: mm.name, ...(imdb ? { imdb: mm.id } : {}) }); if (trk) soon(); }); }
    // (Every section by a name of what it is, the late ones too — the server's card, the services' card, the extra
    // details —; the sheet lists those this title has.)
    // (The server's card stands over the episodes: their rows do not say what the server has, and under a long list it is not found.)
    const secs: [string, HTMLElement | null][] = [['syn', syn], ['srv', srvEl], ['main', main], ['disk', disk.length && diskMod ? diskMod.diskCard(mm, disk, heardDisk) : null], ['trk', trk ?? null], ...exEls, ['where', whereEl], ['like', like]];
    const named: Record<string, string> = { disk: t('dskOnThis'), srv: t('srvOnMine'), main: mm.type === 'movie' ? t('tvWatch') : t('episodes'), syn: t('animeSynopsis'), trk: t('trkTitle'), cast: t('tvCast'), gallery: t('tmGallery'), offers: t('dlayOffers'), coll: t('dlayCollection'), made: t('byMade'), where: t('dlayWhere'), like: t('tvMoreLikeThis') };
    const listed = secs.filter(([, el]) => !!el).map(([k]): [string, string] => [k, named[k] ?? k]);
    arrange = () => void import('./detailLayoutSheet').then((x) => x.detailLayoutSheet('tv', listed, draw, secs.map(([k]) => k)));
    rcp ??= mm.type === 'movie' ? h('div', { class: 'rcp-slot', hidden: true }) : recapSlot({ imdbId: mm.id }, { more: () => !!m && !!lib.nextUp(m), none: () => { if (!gone) draw(); } });
    const slot = rcp; EL.keepHeights(body, () => {
      const shownSecs = arrangeSections('tv', secs); const beside = new Set(TH.wide.matches ? [syn, trk, whereEl, ...exEls.filter(([k]) => k === 'offers').map(([, el]) => el)] : []); const side = shownSecs.filter((x) => beside.has(x)); const rest = shownSecs.filter((x) => !beside.has(x));
      // (A film with nothing but its summary has one column: no empty half beside it.)
      body.replaceChildren(net, head, slot, ...(side.length && rest.length ? [TH.columns(rest, side)] : shownSecs));
    });
    // (Opened at the next episode — once, and only when it is not the first of the season shown.)
    if (!query && !arc && next && next.season === sel) { const first = (mm.videos ?? []).find((v) => v.season === sel)?.episode ?? 1; const n = scrollTarget(next.episode, first); auto.go(n ? `.ep-row[data-se="${sel}:${n}"]` : null); }
    auto.again();
  };
  let arrange: () => void = () => undefined;
  const wideBtn = (b: HTMLElement): HTMLElement => { b.classList.add('ep-wide'); return b; };
  /** «4. Low Tide»; another season's said before it. */
  const epTitleOf = (v: TvEpisode, other: string | boolean): string => { const n = epName(v); return `${other ? `S${localDigits(v.season)} · ` : ''}${n ? t('epTitleN', { n: localDigits(v.episode), title: n }) : t('episodeN', { n: localDigits(v.episode) })}`; };
  /** The list brought to an episode: what hides it — a search, a choice — let go first. */
  const jump = (k: string) => {
    const at = () => body.querySelector<HTMLElement>(`.ep-row[data-se="${k}"]`);
    if (!at()) { show = 'all'; query = ''; search.input.value = ''; search.el.classList.remove('has'); if (EL.hiddenOf(id).has(k)) showHidden = true; draw(); }
    TH.showRow(at());
  };
  // (The title's actions: «Watch» first — the next episode, a film —, then four: the list, the download, the rating, more.)
  const actions = (mm: TvMeta, next: TvEpisode | null, inWl: boolean, imdb: boolean): HTMLElement => {
    const film = mm.type === 'movie'; const mine = ratingOf(mm.id); const seenAny = !film && (mm.videos ?? []).some((v) => lib.isSeen(epKey(mm, v)));
    const out = (mm.videos ?? []).filter((v) => v.season > 0 && cm.aired(v)); const share = film ? filmShare : next ? prog.get(`${next.season}:${next.episode}`)?.ratio ?? 0 : 0;
    // (All seen: the last one out while more are to come, else the first.)
    const v = film ? undefined : next ?? ((mm.videos ?? []).some((x) => x.season > 0 && !cm.aired(x)) ? out[out.length - 1] : out[0]);
    const going = share > 0.01 || (!film && seenAny); const word = film ? (going ? t('resumeContinue') : lib.isSeen(mm.id) ? t('watchAgain') : t('tvWatch')) : !next ? t('watchAgain') : going ? t('resumeContinue') : t('tvWatch');
    const go: TH.WatchAct | null = film || v ? { label: v ? `${word} · ${epLabel({ kind: 'tv', season: v.season, episode: v.episode })}` : word, hint: v ? watchLabel(mm.id, v.season, v.episode) : undefined, share, run: () => void watch(mm, v) } : null;
    const aired = (mm.videos ?? []).filter((x) => x.season === (sel < 0 ? next?.season ?? 1 : sel) && cm.aired(x)); const folOn = lib.followOf(mm.id)?.enabled === true;
    let dl: HTMLElement;
    if (film) { dl = dlButton(mm, undefined, () => navigate(`/task/${encodeURIComponent(taskFor(tasks, id)?.id ?? '')}`)); dl.classList.add('th-act'); }
    else { dl = TH.actButton(`ep-dl-menu${folOn ? ' on' : ''}`, 'download', t('epDlStart'), (ev) => openEpMenu(dlMenu(mm, aired), ev, dl), { menu: true, say: t('epMenuTitle') }); dl.setAttribute('aria-expanded', 'false'); }
    return TH.actionsBox(go, [
      TH.actButton('wl-btn', 'bookmark', t('animeMyList'), () => { const on = lib.toggleWatchlist(mm); toast(on ? t('tvAddedWl') : t('tvRemovedWl')); draw(); }, { on: inWl, say: inWl ? t('tvInWatchlist') : t('tvAddWatchlist') }),
      dl,
      TH.actButton('rate-btn', 'star', mine ? t('rateOutOf', { n: localDigits(mine.score) }) : t('rateIt'), () => rate(mm), { on: !!mine, say: mine ? t('rateYoursN', { n: localDigits(mine.score) }) : t('rateIt') }),
      TH.actButton('tv-more-btn', 'more', t('more'), (ev) => moreMenu(mm, imdb, ev), { menu: true }),
    ], film ? 'tv-movie' : '');
  };
  /** Everything else that is done with the title, in one menu. */
  const moreMenu = (mm: TvMeta, imdb: boolean, ev: Event): void => {
    const sh = openSheet(mm.name, t('close'), { at: ev }); sh.el.classList.add('tv-more-menu'); const M = menuCards(sh); const top = M.card(), tell = M.card(), last = M.card(); const film = mm.type === 'movie';
    { const q = queueItemFor(mm); const on = isQueued(q); top.tile('list', on ? t('queueInQueue') : t('queueAdd'), () => void import('../library/queuePlay').then((P) => { P.toggleQueued(q); draw(); }), { on, cls: 'queue-btn' }); }
    // (A series' subtitles: its pack, each episode's file loaded when it plays, and the search; a film's: one file, chosen
    // by its title and year, the other languages beside it.)
    if (imdb) top.tile('subtitles', t('navSubs'), () => void import('./subPackSheet').then((x) => !film
      ? x.packSheet({ key: `imdb:${mm.id}`, title: mm.name, imdbId: mm.id, series: true, season: sel > 0 ? sel : 1, lengths: Object.fromEntries(cm.seasonsOf(mm).map((s) => [String(s), (mm.videos ?? []).filter((v) => v.season === s).length])) })
      : x.packSheet({ key: `imdb:${mm.id}`, title: mm.name, imdbId: mm.id, movie: true, year: Number(String((mm as { year?: string | number; releaseInfo?: string }).year ?? (mm as { releaseInfo?: string }).releaseInfo ?? '').slice(0, 4)) || undefined })), { cls: 'subs-btn' });
    if (mm.trailer) top.tile('play', t('tvTrailer'), () => void import('./trailer').then((x) => x.playTrailer(mm.trailer!, mm.name)), { cls: 'trailer-btn' });
    if (film) {
      top.row('magnet', t('epChoose'), () => void releasesSheet(mm), { sub: t('epChooseHint'), cls: 'th-choose' });
      const seenIt = lib.isSeen(mm.id); top.row(seenIt ? 'circle' : 'check', seenIt ? t('epMarkUnseen') : t('animeMarkSeen'), () => { lib.setSeen(mm.id, !seenIt); draw(); }, { act: 'seen' });
    }
    top.row('bookmarkAdd', t('colAddTo'), () => addToCollectionSheet({ kind: 'tv', id: mm.id, type: mm.type, name: mm.name, poster: mm.poster, year: mm.releaseInfo ?? mm.year, rating: mm.imdbRating }), { cls: 'col-add-btn' });
    if (!film) tell.put(alertSwitch({ id: mm.id, name: mm.name, kind: 'tv', keys: () => keysOfMeta(mm), poster: mm.poster }));
    last.row('images', t('coverTitle'), () => changeCover(mm), { act: 'cover' });
    // (Its page on the web, and its link copied — to send it to someone. No site's name on the button.)
    const web = `https://www.imdb.com/title/${mm.id}/`;
    if (imdb) { last.row('external', t('tvWebPage'), () => void openExternal(web)); last.row('copy', t('copyLink'), () => void navigator.clipboard?.writeText(web).then(() => toast(t('copied'))).catch(() => undefined)); }
    last.row('layout', t('dlayOpen'), () => arrange(), { cls: 'dl-open' });
  };
  /** The list's choices, and what else there is to do with the season: a random episode — unwatched first; with «Hide
   *  spoilers» on, only its number is told and its row shown, not its title —, one half remembered found by the reader's
   *  own AI model (views/tvAi.ts), the grid of ratings, the season marked seen. */
  const choices = (mm: TvMeta, ev: Event, hidden: number, eps: TvEpisode[]): void => {
    const grid = ratingGrid(mm.videos); const all = eps.filter((v) => cm.aired(v)); const allSeen = !!all.length && all.every((v) => lib.isSeen(epKey(mm, v)));
    TH.epFilterSheet(ev, { changed: draw, show: { get: () => show, set: (v) => { show = v; draw(); } }, hidden: { n: hidden, get: () => showHidden, set: (v) => { showHidden = v; draw(); } },
      rows: (c) => {
        // (The episodes in another order: the film database's groups — arcs, the order they were aired in.)
        const groups = ex?.tm && X ? X.orderList(ex.tm) : [];
        if (groups.length) c.put(h('div', { class: 'menu-choice tm-order-pick' }, icon('list'), h('span', { class: 'grow' }, t('tmSeasons')), pickButton(t('tmOrder'), [['', t('tmSeasons')], ...groups.map((g): [string, string] => [g.id, g.name])], arc?.id ?? '', (gid) => { sheetGone(); if (!gid) { arc = null; draw(); return; } void X!.arcOf(gid).then((a) => { if (!a) { toast(t('tmNoArc'), 'error'); return; } arc = a; arcAt = 0; draw(); }); }, t('close'))));
        if (all.length) c.row(allSeen ? 'circle' : 'checkAll', allSeen ? t('epMarkUnseen') : t('tvSeasonSeen'), () => {
          // (undo-redo) Undo: each episode's seen mark — and when — exactly as it was.
          const was = { ...lib.seen() }; const mark = () => { for (const v of all) lib.setSeen(epKey(mm, v), !allSeen); draw(); }; mark();
          offerUndo(allSeen ? t('tvSeasonUnmarked') : t('tvSeasonMarked'), () => { const now = lib.seen(); for (const v of all) { const k = epKey(mm, v); if (was[k]) now[k] = was[k]; else delete now[k]; } lib.putSeen(now); draw(); }, mark);
        }, { act: 'season-seen' });
        c.row('shuffle', t('randomEpisode'), () => { const hid = EL.hiddenOf(mm.id); const v = randomEpisode((mm.videos ?? []).filter((x) => !hid.has(`${x.season}:${x.episode}`)), (x) => lib.isSeen(epKey(mm, x)), (x) => cm.aired(x)); if (v) reveal(mm, v); }, { cls: 'p14-random' });
        c.row('flash', t('aiFindEpisode'), () => void import('./tvAi').then((A) => A.findEpisodeSheet(mm, (v) => reveal(mm, v))), { cls: 'p14-ai' });
        if (grid) c.row('star', t('ratingGrid'), () => ratingGridSheet(mm.name, grid), { cls: 'p14-grid-btn' });
      } });
  };
  /** The open menu closed (a picker in it was used). */
  const sheetGone = () => (document.querySelector('.ep-filter-sheet') as (HTMLElement & { __close?: () => void }) | null)?.__close?.();
  const rate = (mm: TvMeta) => void import('./ratingsUi').then((R) => R.rateSheet({ id: mm.id, type: mm.type, title: mm.name, poster: mm.poster, year: mm.releaseInfo ?? mm.year }, draw));
  /** An episode picked for the reader (random, or found by AI): its season shown, its row in view, its sheet open
   *  unless «Hide spoilers» would give its title away. */
  const reveal = (mm: TvMeta, v: TvEpisode) => {
    if (v.season !== sel || query || show !== 'all') { sel = v.season; show = 'all'; query = ''; search.input.value = ''; search.el.classList.remove('has'); draw(); }
    const row = body.querySelector<HTMLElement>(`.ep-row[data-se="${v.season}:${v.episode}"]`); row?.scrollIntoView({ block: 'center' }); row?.focus();
    toast(t('randomPicked', { ep: epLabel({ kind: 'tv', season: v.season, episode: v.episode }) }));
    const mask = EL.maskOf(lib.isSeen(epKey(mm, v)), false);
    if (!getSettings().animeHideSpoilers || !masked(mask)) episodeSheet(mm, v, tasks.find((x) => x.meta?.season === v.season && x.meta?.episode === v.episode));
  };
  // (The download ring of a film or of an episode: start the best release; a tap while it comes, the delete sheet; paused
  // or failed, resumed — else the releases to pick another; downloaded, its options.)
  const dlButton = (mm: TvMeta, v?: TvEpisode, onDone?: () => void): EpDlButton => {
    const cur = () => taskFor(tasks, id, v?.season, v?.episode);
    const b = epDlButton(epDl(cur()), { label: !v, ...(onDone ? { onDone } : {}),
      onStart: () => void downloadBest(mm, v),
      onCancel: () => { const g = cur(); if (!g) return; if (v) void import('./epDelete').then((E) => E.deleteEpisodeSheet(g, v.episode, () => draw(), v.season)); else void removeSheet(g, () => draw()); },
      onRetry: () => { const g = cur(); if (!g) { void downloadBest(mm, v); return; } getEngine().resume(g.id, true).catch(() => void releasesSheet(mm, v)); } });
    b.dataset.se = v ? `${v.season}:${v.episode}` : '';
    return b;
  };
  // (The season's episode downloads, one menu: what is still to fetch (or only the unwatched of it), each episode's best
  // release two at a time; new episodes as they air — the follow — and its options.)
  const dlMenu = (mm: TvMeta, aired: TvEpisode[]) => {
    const want = pendingTv(id, aired, tasks); const unseen = pendingTv(id, aired, tasks, (v) => lib.isSeen(epKey(mm, v))); const fol = lib.followOf(mm.id);
    return { pending: want.length, onSeason: () => void runSeason(mm, want), unwatched: unseen.length, onUnwatched: () => void runSeason(mm, unseen),
      onChoose: () => { const all = (mm.videos ?? []).filter((v) => v.season > 0 && cm.aired(v)); const next = unseen[0] ?? want[0]; void import('./stagesAddEpisodes').then((m) => m.addTv({ title: mm.name, minutes: Number.parseInt(mm.runtime ?? '', 10) || undefined, imdb: id }, all, { at: next, pending: new Set(pendingTv(id, all, tasks)), seen: (v) => lib.isSeen(epKey(mm, v)), tasks }, (l) => runSeason(mm, l))); },
      auto: { on: fol?.enabled === true, options: () => followSheet(mm, draw),
        set: (on: boolean) => { if (on) { lib.saveFollow(followOf(mm)); toast(t('autoOn')); draw(); void import('../tv/auto').then((a) => { a.startTvAuto(); return a.checkFollows(false); }); return; }
          /* (undo-redo) */ const was = lib.follows(); lib.dropFollow(mm.id); draw(); offerUndo(t('autoOff'), () => { updateSettings({ tvFollows: was }); draw(); }, () => { lib.dropFollow(mm.id); draw(); }); } } };
  };
  const runSeason = async (mm: TvMeta, list: TvEpisode[]) => {
    toast(t('watchFinding'));
    // (A season pack first — one torrent, the episodes' files taken in one go —; what it does not hold, and everything
    // when there is none, each episode's best release.)
    const pk = list.length > 1 && (canPick() || tvPrefs().debrid) ? await packSeason(mm, list, tasks).catch(() => null) : null;
    const rest = pk ? pk.missing : list;
    const r = rest.length ? await perEpisode(rest, async (v) => { const best = bestOf(await found(mm, v)); return best ? addRelease(mm, best, v) : false; }) : { total: 0, queued: 0, failed: 0 };
    const queued = r.queued + (pk?.queued ?? 0); const total = list.length;
    toast(!r.failed ? t('autoRangeDone', { n: countEpisodes(queued) }) : queued ? t('sdlPartial', { n: localDigits(queued), m: localDigits(total) }) : t('sdlNoneQueued'), queued ? 'info' : 'error', 6000);
  };
  const episodeSheet = (mm: TvMeta, v: TvEpisode, got?: Task, mask?: SpoilerMask) => {
    const sh = openSheet(`${mm.name} · ${epLabel({ kind: 'tv', season: v.season, episode: v.episode })}`, t('close')); sh.el.classList.add('ep-sheet');
    // (Spoilers hidden: the picture, the title and the summary kept back as the settings say — the summary shown on a tap.)
    sh.body.append(h('div', { class: 'ep-sheet-head' }, v.thumbnail && !mask?.thumb ? h('img', { src: v.thumbnail, alt: '' }) : h('span', { class: 'ep-num big' }, localDigits(v.episode)), h('div', null, h('b', { dir: 'auto' }, mask?.title ? t('episodeN', { n: v.episode }) : epName(v)), epText(v) ? EL.maskText(h('p', { class: 'src clamp ep-overview', dir: 'auto' }, epText(v)!), !!mask?.desc) : null)));
    if (got) sh.body.append(progressLine(got));
    const row = (ic: string, l: string, hint: string, fn: () => void, primary = false) => sh.body.append(h('button', { type: 'button', class: 'dest-row' + (primary ? ' primary' : ''), onclick: () => { sh.close(); fn(); } }, icon(ic), h('span', { class: 'grow' }, h('span', null, l), hint ? h('small', { class: 'src' }, hint) : null)));
    const same = got?.state === 'done' ? undefined : sameBatch(mm.id, v.season, v.episode);
    row('play', got?.state === 'done' ? t('play') : t(same ? 'watchSameBatch' : 'epWatchNow'), same ? same.title : got ? '' : t('epWatchNowHint'), () => void watch(mm, v), true);
    // (No «Download best» here: the row's own ring, always on screen, does it.)
    row('magnet', t('epChoose'), t('epChooseHint'), () => void releasesSheet(mm, v));
    if (got) row('info', t('details'), '', () => navigate(`/task/${encodeURIComponent(got.id)}`));
    if (/^tt\d+$/.test(mm.id)) row('tv', t('tmEpisodePage'), '', () => navigate(`/tv?tab=episode&q=${encodeURIComponent(`${mm.id}:${v.season}:${v.episode}`)}`));
  };
  // (A title of the built-in lookup (an tt id) from it; an add-on's from the first enabled add-on that gives title data
  // for its type and id, in the add-ons' order; and one the built-in lookup does not know, or keeps us waiting for, from
  // the add-ons too. `part`: what is there already — the page as it was last time, an add-on's while the lookup hangs.)
  const fromAddon = async () => { const A = await import('../tv/addonCatalog'); let why: unknown; const got = await A.addonMeta(from.addonType ?? type, id, undefined, (e) => { why = e; }); if (got) similar = got.similar?.length ? [] : A.similarTo(got); else if (why) throw why; return got; };
  const lookup = async (part: (x: TvMeta, kept: boolean) => void): Promise<TvMeta> => {
    if (!/^tt\d+$/.test(id)) { const got = await fromAddon(); if (!got) throw new Error('not found'); return got; }
    let done = false; let told = false; let other: TvMeta | null = null;
    const tm = window.setTimeout(() => { if (!told) void fromAddon().then((x) => { if (x && !done && !told) { other = x; part(x, false); } }).catch(() => undefined); }, scaled(3000));
    try { const r = await cm.meta(type, id, { part: (x) => { told = true; part(x, true); } }); if (from.addon) similar = (await import('../tv/addonCatalog')).similarTo(r); return r; }
    catch (e) { const got = told ? null : other ?? await fromAddon().catch(() => null); if (got) return got; throw e; }
    finally { done = true; window.clearTimeout(tm); }
  };
  // (An episode the AI search found, opened once its series' page has its episodes: views/tvAi.ts OPEN_EP.)
  const openAsked = (mm: TvMeta) => { let want = ''; try { want = sessionStorage.getItem('kt.tv.openEp') ?? ''; } catch { return; } if (!want.startsWith(`${mm.id}:`)) return; try { sessionStorage.removeItem('kt.tv.openEp'); } catch { /* none */ }
    const [s, e] = want.slice(mm.id.length + 1).split(':').map(Number); const v = (mm.videos ?? []).find((x) => x.season === s && x.episode === e); if (v) reveal(mm, v); };
  // (What the film database adds. It could not be reached: asked again three times, and when the page is next shown.)
  let exBusy = false; let exTries = 0;
  const loadExtras = (mm: TvMeta): void => {
    if (exBusy || gone || (ex && !ex.missed)) return; exBusy = true;
    void import('./tvTmdb').then(async (M) => { const e = await M.extrasFor(mm); if (!e || gone) return; X = M; ex = e; const tm = e.tm; const By = await import('./tvBrowseBy'); if (gone) return;
      // (Each by a name of what it is, for «Arrange this page».)
      exEls = tm ? [['cast', M.peopleRow(t('tvCast'), tm.cast.map((c) => ({ id: c.id, name: c.name, photo: c.photo, role: c.role })), 'tm-cast')], ['gallery', picRow(shots(mm))], ['offers', M.whereToWatch(tm)], ['coll', M.collectionRow(tm)], ['made', By.madeBy(tm)]] : []; soon(); }).catch(() => undefined)
      .finally(() => { exBusy = false; if (ex?.missed && exTries < 3) window.setTimeout(() => { if (m) loadExtras(m); }, scaled(10000 * ++exTries)); });
  };
  let begun = false;
  const shown = (mm: TvMeta) => {
    m = mm; draw(); if (/^tt\d+$/.test(mm.id)) void cm.fillStills(mm).then((more) => { if (more && m === mm) soon(); });
    openAsked(mm); loadExtras(mm); if (begun) return; begun = true; loadSrv(); heardDisk(); void import('../tv/disk').then((D) => D.refreshStale()).catch(() => undefined);
  };
  // (The page's downloads and what was watched of it, read before its first drawing — a moment, not a wait of its own.)
  const marks = Promise.all([tasksOf(id).then((x) => { tasks = x; }), EL.progressOf({ imdbId: id }).then((x) => { prog = x; }, () => undefined), ...(type === 'movie' ? [EL.shareOf(id).then((x) => { filmShare = x; }, () => undefined)] : [])]); let marked = false; void marks.then(() => { marked = true; });
  const ready = Promise.race([marks, new Promise((r) => window.setTimeout(r, 800))]); void ready.then(() => { if (!marked) void marks.then(() => { if (m) draw(); }); });
  // (Asked for as an anime's page is: opened before, as it was, at once; a slow or failed answer said in plain words with
  // «Try again», in place of the page or above it; asked again by itself, and once back online.)
  netLoad<TvMeta>({ host: net, signal: ctl.signal, live: () => !gone, key: `tvtitle:${type}:${id}`, empty: () => true, look: { wait: titleWait, kept: t('animeNetKeptPage') },
    ask: async (n, part) => { let over = false; try { const r = await lookup((x, kept) => void ready.then(() => { if (over) return; part(x); if (kept) (n as import('../anilist').HybridNet).onKept?.(); })); await ready; return r; }
      catch (e) { await ready; throw /^(HTTP 404|not found)$/.test((e as Error)?.message) ? Object.assign(new Error('gone'), { own: 404 }) : plainFault(e); } finally { over = true; } },
    show: (x, box) => { if (gone) return; box.replaceChildren(); shown(x); } });
  const off = getEngine().onChange((ts) => { if (!m || gone) return; const mine = ts.filter((x) => (x.meta as { imdbId?: string } | undefined)?.imdbId === id); const changed = mine.length !== tasks.length || mine.some((x, i) => x.state !== tasks[i]?.state); tasks = mine; if (changed) { soon(); return; }
    // (Only the numbers moved: each episode's bar, badge and ring set in place.)
    for (const x of mine) { const row = x.meta?.season !== undefined ? body.querySelector<HTMLElement>(`.ep-row[data-se="${x.meta.season}:${x.meta.episode}"]`) : null; const bar = row?.querySelector<HTMLElement>('.ep-prog i'); if (bar) bar.style.width = `${x.total ? Math.round((x.done / x.total) * 100) : 2}%`; }
    for (const b of body.querySelectorAll<EpDlButton>('.ep-dl')) { const [s, e] = (b.dataset.se ?? '').split(':').map(Number); const g = b.dataset.se ? taskFor(tasks, id, s, e) : taskFor(tasks, id); b.update(epDl(g)); const old = b.closest('.ep-row')?.querySelector('.ep-badge.dl'); if (old && g) old.replaceWith(badge(g)); } });
  const onWide = () => draw(); TH.wide.addEventListener('change', onWide); window.addEventListener('kt-tv-disk', heardDisk);
  root.dispose = () => { gone = true; ctl.abort(); off(); TH.wide.removeEventListener('change', onWide); window.removeEventListener('kt-tv-disk', heardDisk); auto.dispose(); };
  return root;
}
/** A download's state in words: done, failed, paused, waiting, or its percentage. */
function dlText(x: Task): string {
  const s = epDl(x);
  return s.kind === 'done' ? t('downloaded') : s.kind === 'failed' ? t('stateFailed') : s.kind === 'paused' ? t('statePaused') : s.kind === 'queued' ? t('stateQueued') : t('downloading', { p: localDigits(s.pct) });
}
/** A row's download badge. */
const badge = (x: Task): HTMLElement => { const k = epDl(x).kind; return h('span', { class: `ep-badge dl ${k === 'failed' ? 'fail' : k === 'paused' ? 'paused' : 'have'}` }, dlText(x)); };
/** A film's download deleted (files and all), asked first. */
async function removeSheet(x: Task, changed: () => void): Promise<void> {
  const { keepPart, titleOfTask } = await import('./libActions'); const lib = await keepPart(titleOfTask(x.meta, x.name));
  const c = openSheet(t('epDeleteDownload'), t('close'), { stack: true });
  c.body.append(h('p', { class: 'src', dir: 'auto' }, x.name), lib?.el ?? '');
  c.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => c.close() }, t('cancel')), h('button', { type: 'button', class: 'btn primary danger', onclick: () => { c.close(); void getEngine().remove(x.id, true).then(() => { lib?.done(); changed(); }, (er) => toast(String((er as Error).message ?? er), 'error')); } }, icon('trash'), t('epDeleteYes')));
}
function progressLine(x: Task): HTMLElement {
  const pct = x.state === 'done' ? 100 : x.total > 0 ? Math.round((x.done / x.total) * 100) : 0;
  return h('div', { class: 'ep-sheet-prog' }, h('div', { class: 'task-bar' }, h('i', { style: { width: `${pct}%` } })), h('small', { class: 'src' }, dlText(x)));
}
const idOf = (m: TvMeta, v?: TvEpisode) => (v ? `${m.id}:${v.season}:${v.episode}` : m.id);
/** A film, a series (its next episode to watch) or one episode as a play-queue item (library/queue.ts). */
const queueItemFor = (m: TvMeta, v?: TvEpisode): QueueNew => ({ kind: 'tv', mid: m.id, type: m.type === 'movie' ? 'movie' : 'series', name: m.name, ...(m.poster ? { poster: m.poster } : {}), ...(v ? { season: v.season, episode: v.episode } : {}) });
const titleOf = (m: TvMeta, v?: TvEpisode) => (v ? `${m.name} · S${String(v.season).padStart(2, '0')}E${String(v.episode).padStart(2, '0')}` : m.name);
/** The same as a sheet's heading says it: «S1 E8», as the page writes its episodes. */
const sheetTitle = (m: TvMeta, v?: TvEpisode) => (v ? `${m.name} · ${epLabel({ kind: 'tv', season: v.season, episode: v.episode })}` : m.name);
const metaOf = (m: TvMeta, r: TvRelease, v?: TvEpisode): Task['meta'] => ({ imdbId: m.id, title: m.name, season: v?.season, episode: v?.episode, cover: m.poster, provider: r.provider, hash: r.hash, fileIdx: r.fileIdx });
/** The episode's file in a release: by S/E, else the only or the largest video; −1 when its files name other episodes and
 *  not this one (a pack that lacks it: never another episode in its place). */
function pickFile(x: Task, v?: TvEpisode): number {
  const vids = x.files.filter((f) => /\.(mkv|mp4|m4v|webm|avi|mov|ts)$/i.test(f.path)); if (!vids.length) return x.files[0]?.index ?? 0;
  if (v && vids.length > 1) {
    if (x.meta?.season === v.season && x.meta?.episode === v.episode && vids.some((f) => f.index === x.meta?.fileIdx)) return x.meta.fileIdx!;
    const eps = tvFileEps(x, v.season); const m = eps.filter((e) => e.season === v.season && e.episode === v.episode).map((e) => vids.find((f) => f.index === e.index)!).sort((a, b) => b.done - a.done || b.size - a.size)[0];
    if (m) return m.index; if (new Set(eps.map((e) => `${e.season}:${e.episode}`)).size > 1) return -1;
  }
  return [...vids].sort((a, b) => b.size - a.size)[0].index;
}
/** The gathering target of a film or an episode (its own id from the title data). */
const targetOf = (m: TvMeta, v?: TvEpisode): TitleTarget => ({ kind: 'title', type: m.type, metaId: m.id, season: v?.season, episode: v?.episode, videoId: v?.id, tmdbId: m.tmdb, name: m.name, year: Number(String(m.year ?? m.releaseInfo ?? '').slice(0, 4)) || undefined, ...((v?.released ?? m.released) ? { released: v?.released ?? m.released } : {}), ...(m.runtime ? { runtime: m.runtime } : {}) });
const watchTarget = (m: TvMeta, v?: TvEpisode): WatchTarget => {
  const target = targetOf(m, v);
  return { title: titleOf(m, v), target, parentId: m.id, type: m.type, videoId: targetId(target), season: v?.season, episode: v?.episode,
    meta: { imdbId: m.id, title: m.name, season: v?.season, episode: v?.episode, cover: m.poster },
    ...(v ? { fileOf: (x: Task) => pickFile(x, v), here: async () => (await holding(m, v, true)) !== undefined } : {}),
    torrent: (r, startup, lacks) => torrentWatch(m, r as TvRelease, v, startup, lacks), list: () => void releasesSheet(m, v), plain: () => plainWatch(m, v) };
};
/** A film's or an episode's target by its ids (the player's stream switcher, src/player/pc/streams.ts). */
export async function tvWatchTarget(imdbId: string, season?: number, episode?: number): Promise<WatchTarget> {
  const series = episode !== undefined; const m = await cm.meta(series ? 'series' : 'movie', imdbId);
  return watchTarget(m, series ? (m.videos ?? []).find((x) => x.season === (season ?? 1) && x.episode === episode) : undefined);
}
/** A download that holds the episode: whole first (its own download, else a season pack's file), else — not `whole` only —
 *  one still coming. */
async function holding(m: TvMeta, v: TvEpisode, whole = false): Promise<Task | undefined> {
  const mine = (await tasksOf(m.id)).filter((x) => x.state !== 'failed'); const own = (x: Task) => x.meta?.season === v.season && x.meta?.episode === v.episode;
  const has = (x: Task): number => (x.files.length ? pickFile(x, v) : -1); const packed = (x: Task) => !own(x) && (x.meta?.batch || x.files.filter((f) => isVideo(f.path)).length > 1);
  const done = mine.find((x) => own(x) && has(x) >= 0 && fileComplete(x, has(x))) ?? mine.find((x) => packed(x) && has(x) >= 0 && fileComplete(x, has(x)));
  return done ?? (whole ? undefined : mine.find(own) ?? mine.find((x) => packed(x) && (x.files.find((f) => f.index === has(x))?.priority ?? 0) > 0));
}
/** The way to play this from the disk, when it is there and no finished download of the list holds it. */
async function onDisk(m: TvMeta, v?: TvEpisode): Promise<(() => Promise<boolean>) | null> {
  if (!(window.kurokawaTools || ktPlugin())) return null; if (v ? await holding(m, v, true) : taskFor(await tasksOf(m.id), m.id)?.state === 'done') return null;
  const D = await import('../tv/disk'); const fs = await D.filesOf(m.id); if (!(v ? D.byEpisode(fs).has(`${v.season}:${v.episode}`) : fs.length)) return null;
  return async () => (await import('./tvDisk')).playIfHere(m, v?.season, v?.episode);
}
async function watch(m: TvMeta, v?: TvEpisode): Promise<void> {
  // (A copy in the chosen folders is played before anything is asked of the net: views/tvDisk.ts.)
  if (await onDisk(m, v).then((go) => go?.() ?? false).catch(() => false)) return;
  const A = await import('../streams/autoplay'); await A.watchAuto(watchTarget(m, v));
}
/** The episode after this one for the player's next-episode card (src/streams/nextUp.ts): null when there is none or
 *  it has not aired; a download already holding it is ready — played as it is. */
export async function nextUpTv(imdbId: string, season: number, episode: number): Promise<import('../streams/nextUp').NextUp | null> {
  const m = await cm.meta('series', imdbId);
  const vs = (m.videos ?? []).filter((x) => x.season > 0); const i = vs.findIndex((x) => x.season === season && x.episode === episode); const v = i >= 0 ? vs[i + 1] : undefined;
  if (!v || !cm.aired(v)) return null;
  return { label: titleOf(m, v), w: watchTarget(m, v), ...(v.thumbnail ? { thumb: v.thumbnail } : {}), ...(await readyTv(m, v)) };
}
/** A queued film or episode as the player's queue plays it (src/library/queuePlay.ts): a series queued without an
 *  episode gives its next one to watch; null when there is none (or it has not aired). */
export async function queuedUpTv(id: string, type: 'movie' | 'series', season?: number, episode?: number): Promise<import('../streams/nextUp').NextUp | null> {
  const series = type === 'series'; const m = await cm.meta(series ? 'series' : 'movie', id);
  const v = !series ? undefined : episode !== undefined ? (m.videos ?? []).find((x) => x.season === (season ?? 1) && x.episode === episode) : lib.nextUp(m) ?? undefined;
  if (series && (!v || !cm.aired(v))) return null;
  const got = v ? await readyTv(m, v) : (await tasksOf(m.id)).some((x) => x.meta?.episode === undefined) ? { ready: () => plainWatch(m, v) } : await fromDisk(m);
  const thumb = v?.thumbnail ?? m.poster;
  return { label: titleOf(m, v), w: watchTarget(m, v), ...(thumb ? { thumb } : {}), ...got };
}
const fromDisk = async (m: TvMeta, v?: TvEpisode): Promise<{ ready?: () => Promise<void> }> => { const go = await onDisk(m, v).catch(() => null); return go ? { ready: async () => { if (!(await go())) await plainWatch(m, v); } } : {}; };
/** An episode played as it is, nothing to choose: a download holds it whole, else a copy in the chosen folders, else the batch in use (streams/batch.ts). */
async function readyTv(m: TvMeta, v: TvEpisode): Promise<{ ready?: () => Promise<void> }> {
  const whole = await holding(m, v, true); if (!whole) { const disk = await fromDisk(m, v); if (disk.ready) return disk; }
  const same = !whole && sameBatch(m.id, v.season, v.episode);
  if (same) return { ready: async () => { if (!(await goOnInBatch({ ...watchTarget(m, v), next: true }))) await plainWatch(m, v); } };
  return (await holding(m, v)) ? { ready: () => plainWatch(m, v) } : {};
}
/** A series' release and its files kept as the one in use, so its next episodes come from the same batch. */
const noted = (m: TvMeta, v?: TvEpisode) => (v ? {
  place: { season: v.season, episode: v.episode },
  picked: (r: { title: string; hash: string; link: string; provider: string; type?: string; url?: string; size: number }) => noteSource(m.id, v, { title: r.title, hash: r.url ? '' : r.hash, link: r.url ? '' : magnetOf(r as TvRelease), provider: r.provider, batch: isBatch(r) }),
  known: (x: Task, hash: string) => noteFiles(m.id, hash, x.files.filter((f) => isVideo(f.path)).length, tvFileEps(x, v.season), v),
} : {});
/** «Watch now» as the app does it when picking by itself is off: the best release by the quality settings. */
async function plainWatch(m: TvMeta, v?: TvEpisode): Promise<void> {
  const { watchWith } = await import('../anime/watch');
  await watchWith({ title: titleOf(m, v), have: async () => (v ? holding(m, v) : (await tasksOf(m.id))[0]), ...noted(m, v), find: async () => bestOf(await found(m, v)), meta: (r) => metaOf(m, r as TvRelease, v), pick: (x) => pickFile(x, v), choose: () => void releasesSheet(m, v) });
}
/** One torrent release watched now (picked by itself or from the list). */
async function torrentWatch(m: TvMeta, r: TvRelease, v?: TvEpisode, startup?: { ms: number; fail: (why: string) => boolean }, lacks?: () => void): Promise<void> {
  const { watchWith } = await import('../anime/watch');
  await watchWith({ title: titleOf(m, v), find: async () => r, ...noted(m, v), ...(lacks ? { lacks } : {}), meta: (x) => ({ ...metaOf(m, x as TvRelease, v), videoHash: (x as TvRelease).hints?.videoHash }), pick: (x) => pickFile(x, v), choose: () => void releasesSheet(m, v), ...(startup ? { startup } : {}) });
}
async function downloadBest(m: TvMeta, v?: TvEpisode): Promise<void> {
  toast(t('watchFinding'));
  try { const best = bestOf(await found(m, v)); if (!best) { toast(t('watchNone'), 'error', 5000); void releasesSheet(m, v); return; } await addRelease(m, best, v); }
  catch (e) { toast(String((e as Error).message ?? e), 'error', 6000); }
}
/** A film's or an episode's releases from every source the «Ask for streams from» setting allows — the built-in
 *  torrents, the installed add-ons that serve this title, the plugins — once all have answered (one failing does
 *  not hide the others; all failing gives the first reason). */
async function found(m: TvMeta, v?: TvEpisode): Promise<TvRelease[]> {
  const { gather } = await import('../streams/gather');
  const s = await gather(targetOf(m, v)); await s.done;
  const items = s.items(); const bad = s.groups.find((g) => g.state === 'failed');
  if (!items.length && bad && s.groups.every((g) => g.state === 'failed')) throw new Error(bad.error ?? t('streamAllFailed'));
  return items.filter((x) => x.url || x.infoHash).map((x) => x.release as TvRelease);
}
const canPick = () => !!getEngine().torrentInfo && getEngine().can.pickFiles;
/** The season from a pack among the first episode's releases (the best by the quality settings), or null when none is
 *  one; its episodes' files taken in one download (tv/seasonDownload.ts fromPack) — or, when the engine cannot take it
 *  (or this device cannot choose a torrent's files), each episode's file from a debrid service that holds the pack
 *  (packViaDebrid, Harbor's season-download.ts). */
async function packSeason(m: TvMeta, list: TvEpisode[], tasks: Task[]): Promise<{ queued: number; missing: TvEpisode[] } | null> {
  const season = list[0].season; const pack = bestOf((await found(m, list[0])).filter((r) => isSeasonPack(r, season)));
  if (!pack?.hash) return null;
  const meta: Task['meta'] = { ...metaOf(m, pack), season, batch: true, fileIdx: undefined };
  const L = await import('../downloads/layoutRuntime'); const dir = await L.dirForMeta(meta, { year: m.year });
  const eng = getEngine();
  const viaEngine = canPick() ? await fromPack(list, { magnet: magnetOf(pack) }, pack.hash, { tasks,
    info: (s) => eng.torrentInfo!(s),
    add: async (s, files) => { const tk = await eng.add({ source: s, files, meta, ...(dir ? { dir } : {}) }); void import('../ui/dlFloat').then((f) => f.downloadStarted(tk, pack.title)); },
    setFiles: async (id, p) => { await eng.setFiles?.(id, p); } }).catch(() => null) : null;
  if (viaEngine || !tvPrefs().debrid) return viaEngine;
  const D = await import('../downloads/viaDebrid'); const services = await D.downloadServices(); if (!services.length) return null;
  // (One stream for every episode: the services are asked once whether they hold the pack.)
  const src = { infoHash: pack.hash }; let via = '';
  const r = await packViaDebrid(list, (v) => D.debridLinkFor(src, { hint: { season: v.season, episode: v.episode }, services }),
    async (v, l) => { via = l.via.name; const em = { ...metaOf(m, pack, v), fileIdx: undefined }; const ed = await L.dirForMeta(em, { year: m.year }); const tk = await D.addDebridLink(l, { meta: em, ...(ed ? { dir: ed } : {}) }); void import('../ui/dlFloat').then((f) => f.downloadStarted(tk, l.link.name || pack.title)); });
  if (r.queued) toast(t('sdlViaDebrid', { n: localDigits(r.queued), service: via }), 'info', 4000);
  return r.queued ? r : null;
}
/** A release added: only the episode's file of a season pack (the stream service names it); `choose` shows the pack's
 *  files to tick first. False when the choice was cancelled. */
async function addRelease(m: TvMeta, r: TvRelease, v?: TvEpisode, choose = false): Promise<boolean> {
  const source = r.url ? { url: r.url, ...(r.headers ? { headers: r.headers } : {}) } : { magnet: magnetOf(r) };
  let files = !r.url && r.fileIdx !== undefined ? [r.fileIdx] : undefined;
  if (choose && !r.url) {
    const { pickFiles } = await import('./pickFiles');
    const got = await pickFiles(source, r.title, v ? [v.episode] : [], v?.season); if (got === null) return false;
    files = got === 'all' ? undefined : got;
  }
  const dir = await import('../downloads/layoutRuntime').then((L) => L.dirForMeta(metaOf(m, r, v), { year: m.year, movie: m.type === 'movie' }));
  // (A torrent cached on a debrid service: its episode's file downloaded from the service — src/downloads/viaDebrid.ts.)
  const via = !r.url && !choose && r.hash && tvPrefs().debrid ? await import('../downloads/viaDebrid').then((D) => D.addViaDebrid({ infoHash: r.hash, fileIdx: r.fileIdx }, { hint: v ? { season: v.season, episode: v.episode } : undefined, meta: metaOf(m, r, v), dir })) : null;
  if (via) toast(t('dlViaDebrid', { service: (await import('../debrid')).DEBRID_NAMES[via.meta?.debrid as 'torbox'] ?? via.meta?.debrid ?? '' }), 'info', 4000);
  const tk = via ?? await getEngine().add({ source, name: r.url ? (r.file ?? r.title) : undefined, sequential: !!r.url, files, meta: metaOf(m, r, v), ...(dir ? { dir } : {}) });
  void import('../ui/dlFloat').then((m) => m.downloadStarted(tk, r.title)); return true;
}
/** One episode, held: watch, download, choose a release, mark it (or every one up to it) seen or not, its
 *  download's details, and its download deleted (files and all). */
function episodeMenu(m: TvMeta, v: TvEpisode, got: Task | undefined, seen: boolean, arcPart: TvEpisode[] | null, changed: () => void, at?: Event): void {
  const sh = openSheet(sheetTitle(m, v), t('close'), { at }); sh.el.classList.add('ep-menu');
  if (v.name) sh.body.append(h('p', { class: 'src menu-sub', dir: 'auto' }, v.name));
  const M = menuCards(sh); const top = M.card(), file = M.card(), marks = M.card(), last = M.card(); const row = marks.row;
  const same = got?.state === 'done' ? undefined : sameBatch(m.id, v.season, v.episode);
  top.tile('play', got?.state === 'done' ? t('play') : t(same ? 'watchSameBatch' : 'epWatchNow'), () => void watch(m, v));
  top.tile('magnet', t('epChoose'), () => void releasesSheet(m, v));
  { const q = queueItemFor(m, v); top.tile('list', isQueued(q) ? t('queueRemove') : t('queueAdd'), () => void import('../library/queuePlay').then((P) => P.toggleQueued(q))); }
  row(seen ? 'circle' : 'check', seen ? t('epMarkUnseen') : t('animeMarkSeen'), () => { lib.setSeen(epKey(m, v), !seen); changed(); });
  if (!seen && v.episode > 1) row('checkAll', t('epMarkUpTo', { n: localDigits(v.episode) }), () => {
    // (Up to it within its own season — or, in arc order, within its arc part up to its place there; never the list on screen,
    // which during a search spans every season.)
    const at = arcPart ? arcPart.findIndex((x) => x.season === v.season && x.episode === v.episode) : -1;
    const upTo = at >= 0 ? arcPart!.slice(0, at + 1) : (m.videos ?? []).filter((x) => x.season === v.season && x.episode <= v.episode);
    for (const x of upTo) if (cm.aired(x)) lib.setSeen(epKey(m, x), true); changed(); });
  { const hid = EL.hiddenOf(m.id).has(`${v.season}:${v.episode}`); row(hid ? 'eye' : 'eyeOff', hid ? t('epUnhide') : t('epHide'), () => { EL.setHidden(m.id, v.season, v.episode, !hid); changed(); }); }
  if (got) {
    file.row('info', t('details'), () => navigate(`/task/${encodeURIComponent(got.id)}`));
    last.row('trash', t('epDeleteDownload'), () => void import('./epDelete').then((m) => m.deleteEpisodeSheet(got, v.episode, changed, v.season)), { danger: true });
  }
}
/** Every stream of a film or an episode, source by source (src/views/streamList.ts): one tap adds it, the play
 *  button watches it; a search by name adds what the search add-ons find. */
async function releasesSheet(m: TvMeta, v?: TvEpisode): Promise<void> {
  const A = await import('../streams/autoplay'); const P = await import('../streams/pick'); const L = await import('./streamList');
  const w = watchTarget(m, v); const kept = P.lastLinkAny(A.lastKeyFor(w));
  const mem = kept ? (await import('../player/prefs')).memoryOf(`online:${m.id}:${v?.season ?? ''}:${v?.episode ?? ''}`) : undefined;
  const pct = mem?.duration ? Math.min(100, Math.round((mem.pos / mem.duration) * 100)) : undefined;
  // (The search add-ons asked by a name typed — the title with its season and episode at first.)
  const nameIn = h('input', { type: 'search', class: 'search-input', dir: 'auto', enterkeyhint: 'search', 'aria-label': t('searchByName'), value: v ? `${m.name} S${String(v.season).padStart(2, '0')}E${String(v.episode).padStart(2, '0')}` : `${m.name}${m.year ? ` ${String(m.year).slice(0, 4)}` : ''}` }) as HTMLInputElement;
  const form = h('form', { class: 'search-form torrent-name', onsubmit: (e: Event) => { e.preventDefault(); void searchName(); } }, nameIn, h('button', { type: 'submit', class: 'btn tonal small', title: t('searchByName'), 'aria-label': t('searchByName') }, icon('search'), h('span', { class: 'btn-label' }, t('searchByName'))));
  const sheet = L.streamListSheet({ title: sheetTitle(m, v), target: targetOf(m, v), head: [form], canPick, ...(kept ? { last: { item: kept.item, pct }, resume: mem?.pos } : {}),
    onAdd: (s, choose) => addRelease(m, s.release as TvRelease, v, choose),
    onPlay: (s) => void A.play(w, s, P.pickPrefs(), { auto: false, session: sheet.session() }) });
  const searchName = async () => {
    const q = nameIn.value.trim(); if (!q) return;
    const S = await import('../addons/search'); if (!(await S.searchSources()).length) { sheet.setNote(t('torrentSearchNoSources')); return; }
    const { fromRelease } = await import('../streams/parse');
    const g: Group = { id: 'byname', name: t('searchByName'), kind: 'addon', order: 1e9, state: 'loading', items: [] }; sheet.addGroup(g); sheet.setNote(t('searching'));
    await S.runSearch(q, { kind: m.type === 'movie' ? 'movie' : 'series', title: m.name, titles: [m.name], imdb: m.id.startsWith('tt') ? m.id : undefined, season: v?.season, episode: v?.episode }, (_a, res) => {
      if (res instanceof Error) return;
      for (const r of res) {
        const hash = (/btih:([a-z0-9]{32,40})/i.exec(r.magnet ?? '')?.[1] ?? '').toLowerCase(); if (!hash && !r.url) continue;
        if (g.items.some((x) => (hash && x.infoHash === hash) || (r.url && x.url === r.url))) continue;
        g.items.push(fromRelease({ title: r.title, link: r.magnet ?? r.url ?? '', hash, size: r.size ?? 0, seeders: r.seeds ?? 0, leechers: r.peers ?? 0, downloads: 0, accuracy: 'medium', provider: r.source, resolution: /\b(2160p|1080p|720p|480p)\b/i.exec(r.title)?.[1]?.toLowerCase() ?? (/\b4k\b/i.test(r.title) ? '2160p' : undefined), url: hash ? undefined : r.url }, { id: 'byname', name: r.source, kind: 'addon' }));
      }
      sheet.addGroup(g);
    });
    g.state = 'done'; sheet.addGroup(g); sheet.setNote(t('foundByName', { n: localDigits(g.items.length) }));
  };
}
/** A new follow's defaults: from the episode after the last seen, else after the latest out, in the quality set. */
function followOf(m: TvMeta): lib.Follow {
  const last = lib.lastSeen(m); const latest = (m.videos ?? []).filter((v) => v.season > 0 && cm.aired(v)).pop();
  const f: lib.Follow = { id: m.id, name: m.name, poster: m.poster, season: latest?.season ?? 1, episode: (latest?.episode ?? 0) + 1, quality: tvPrefs().quality, enabled: true };
  if (last) { f.season = last.season; f.episode = last.episode + 1; }
  return f;
}
/** Following a series: new episodes fetched as they come out, from the one set, in the quality set. */
function followSheet(m: TvMeta, changed: () => void): void {
  const sh = openSheet(`${m.name} · ${t('tvFollow')}`, t('close'));
  const cur = lib.followOf(m.id); const f = cur ?? followOf(m);
  const num = (labelTxt: string, val: number, set: (n: number) => void) => h('label', { class: 'num-field' }, h('span', null, labelTxt), h('input', { type: 'number', min: '0', value: String(val), inputmode: 'numeric', onchange: (e: Event) => set(Math.max(0, Number((e.target as HTMLInputElement).value) || 0)) }));
  const q = h('div', { class: 'chip-row wrap' }); const drawQ = () => q.replaceChildren(...['', '2160', '1080', '720', '480'].map((x) => h('button', { type: 'button', class: 'chip small' + (f.quality === x ? ' on' : ''), onclick: () => { f.quality = x; drawQ(); } }, x ? `${x}p` : t('allQualities')))); drawQ();
  sh.body.append(h('p', { class: 'hint' }, t('tvFollowHint')), h('div', { class: 'num-row' }, num(t('tvSeason'), f.season, (n) => { f.season = n; }), num(t('fromEpisode'), f.episode, (n) => { f.episode = n; })), h('span', { class: 'label' }, t('animeQuality')), q);
  sh.actions.append(...(cur ? [h('button', { type: 'button', class: 'btn tonal', onclick: () => { /* (undo-redo) */ const was = lib.follows(); lib.dropFollow(m.id); sh.close(); changed(); offerUndo(t('autoOff'), () => { updateSettings({ tvFollows: was }); changed(); }, () => { lib.dropFollow(m.id); changed(); }); } }, icon('trash'), t('autoStop'))] : []),
    h('button', { type: 'button', class: 'btn primary', onclick: async () => { lib.saveFollow({ ...f, enabled: true }); sh.close(); changed(); toast(t('autoOn')); const a = await import('../tv/auto'); a.startTvAuto(); await a.checkFollows(false); } }, icon('bell'), t('autoSave')));
}
