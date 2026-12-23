// The release calendar: a month at a time, TV episodes, anime episodes and English dubs together, from the schedule
// tabs of TV & Movies and Anime («Week» there, «Month» here). Filters (All, TV, Anime, Dub; Everything or Yours), the
// month moved with arrows, a swipe or «Today», today marked; on a wide window each day shows its first releases as
// small cards (poster, name, episode) and «+N more», on a phone a cell holds the day's posters; a tap on a day opens
// its list. Films come from TMDB when the user has entered a key in Settings, and from their own watchlist always.
// «Yours» for TV looks up each of your series' episodes on the catalogue, a few at a time, with a count of
// how many are checked. Options: start the week on Monday, large posters.
import { h, icon, iconButton, openSheet } from '../ui/dom';
import { titleMenu, itemOfHref } from '../ui/titleMenu';
import { t, localDigits, dateLocale, getLang } from '../i18n';
import { navigate } from '../router';
import { getSettings, updateSettings } from '../settings';
import { netReason } from '../ui/netReason';
import { shiftMonth, monthCells, weekdayOrder, dayKey, weekStartPref, mondayFirst, MONDAY_KEY } from '../anime/monthGrid';
import { applyFilter, byDay, epHint, throttled, type CalItem, type CalFilter, type CalKind } from '../tv/calendarCore';

const get = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k: string, v: string): void => { try { localStorage.setItem(k, v); } catch { /* full */ } };
const LARGE = 'kt.cal.large';
/** The title of a release, for its menu; a film from TMDB is known by TMDB's id only until its page is opened. */
const titleOf = (x: CalItem) => (x.tmdb == null ? itemOfHref(x.href, x.name, x.poster) : null);

export function releaseCal(body: HTMLElement, o: { from: 'tv' | 'anime'; live: () => boolean; week: () => void }): () => void {
  const animeOn = (getSettings().addons ?? []).includes('anime'); const tvOn = o.from === 'tv' || (getSettings().addons ?? []).includes('tv');
  const kinds: CalFilter[] = [...(tvOn && animeOn ? ['all' as const] : []), ...(tvOn ? ['tv' as const, 'movie' as const] : []), ...(animeOn ? ['anime' as const, 'dub' as const] : [])];
  let filter = (get('kt.cal.filter') as CalFilter | null) ?? 'all'; if (!kinds.includes(filter)) filter = o.from === 'anime' && animeOn ? 'anime' : kinds[0];
  let mine = get('kt.cal.mine') === '1';
  const now = new Date(); const today = dayKey(now.getFullYear(), now.getMonth(), now.getDate());
  let y = now.getFullYear(); let m = now.getMonth();
  const views = h('div', { class: 'chip-row wrap rc-views' }); const filters = h('div', { class: 'chip-row wrap rc-filters' });
  const head = h('div', { class: 'season-head rc-head' }); const note = h('p', { class: 'src small rc-note', 'aria-live': 'polite' });
  const grid = h('div', { class: 'rc-grid', role: 'group', 'data-no-page-swipe': '' });
  let items: Record<CalKind, CalItem[]> = { tv: [], movie: [], anime: [], dub: [] }; let run = 0; let loading = 0; let progress = ''; let failed: unknown = null;
  const large = () => get(LARGE) === '1';
  const wide = () => (box.clientWidth || innerWidth) >= 640;
  const kindName = (k: CalKind) => (k === 'tv' ? t('calTv') : k === 'movie' ? t('calMovies') : k === 'anime' ? t('navAnime') : t('calDub'));
  const chip = (on: boolean, label: string, fn: () => void) => h('button', { type: 'button', class: 'chip small' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: fn }, label);
  const tf = (() => { try { return new Intl.DateTimeFormat(dateLocale('data'), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); } catch { return new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }); } })();
  const longDate = (key: string) => new Intl.DateTimeFormat(dateLocale('prose'), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${key}T12:00:00`));
  const hint = h('p', { class: 'src small rc-note', hidden: true });
  const box = h('div', { class: 'rc' }, views, filters, head, note, hint, grid); body.append(box);
  const shown = () => applyFilter([...items.tv, ...items.movie, ...items.anime, ...items.dub], filter, mine);

  const drawBars = () => {
    // (Week / Month and Everything / Yours share a line, the kinds have their own: on a phone each line fits, nothing hidden.)
    views.replaceChildren(chip(false, t('calWeek'), () => { set('kt.cal.view', 'week'); o.week(); }), chip(true, t('calMonth'), () => undefined),
      h('span', { class: 'rc-sep', 'aria-hidden': 'true' }),
      chip(!mine, t('calEverything'), () => { mine = false; set('kt.cal.mine', '0'); drawBars(); load(); }), chip(mine, t('tvSchedMine'), () => { mine = true; set('kt.cal.mine', '1'); drawBars(); load(); }));
    filters.replaceChildren(...(kinds.length > 1 ? kinds.map((k) => chip(filter === k, k === 'all' ? t('tvAll') : kindName(k), () => { filter = k; set('kt.cal.filter', k); drawBars(); load(); })) : []));
    filters.hidden = kinds.length < 2;
  };
  const drawHead = () => {
    const atNow = y === now.getFullYear() && m === now.getMonth();
    const todayBtn = h('button', { type: 'button', class: 'btn tonal small rc-today', onclick: () => { y = now.getFullYear(); m = now.getMonth(); load(); } }, t('today')) as HTMLButtonElement; todayBtn.disabled = atNow;
    head.replaceChildren(iconButton('chevronLeft', t('back'), () => go(-1)), h('h2', { 'aria-live': 'polite' }, new Intl.DateTimeFormat(dateLocale('prose'), { month: 'long', year: 'numeric' }).format(new Date(y, m, 15))), iconButton('chevronRight', t('next'), () => go(1)), todayBtn, iconButton('settings', t('calOptions'), () => options()));
  };
  const go = (delta: number) => { const n = shiftMonth(y, m, delta); y = n.y; m = n.m; load(); };

  const poster = (x: CalItem, cls: string) => (x.poster ? h('img', { class: cls, src: x.poster, alt: '', loading: 'lazy' }) : h('span', { class: cls + ' rc-noimg' }));
  const sub = (x: CalItem) => [epHint(x) || (x.episode != null ? t('episodeN', { n: x.episode }) : ''), x.epName, x.net].filter(Boolean).join(' · ');
  const paint = () => {
    if (!o.live()) return;
    const ws = weekStartPref(getLang()); const days = byDay(shown()); const isWide = wide(); const big = large();
    box.classList.toggle('wide', isWide); box.classList.toggle('large', big);
    const wd = new Intl.DateTimeFormat(dateLocale('prose'), { weekday: isWide ? 'long' : 'short' });
    // (1 Jan 2023 was a Sunday: weekday i's name from the 1st + i.)
    const heads = weekdayOrder(ws).map((i) => h('span', { class: 'rc-wd', 'aria-hidden': 'true' }, wd.format(new Date(2023, 0, 1 + i))));
    const cap = 2;
    const cells = monthCells(y, m, ws).map((key) => {
      if (!key) return h('span', { class: 'rc-day empty', 'aria-hidden': 'true' });
      const xs = days.get(key) ?? []; const d = localDigits(Number(key.slice(8)), 'prose');
      const label = longDate(key) + (xs.length ? ` · ${t('calDayCount', { n: localDigits(xs.length) })}` : '');
      const cls = 'rc-day' + (key === today ? ' today' : '') + (xs.length ? ' has' : '') + (key < today ? ' past' : '');
      const cur = key === today ? { 'aria-current': 'date' } : {};
      if (!isWide) {
        return h('button', { type: 'button', class: cls, 'data-day': key, 'aria-label': label, ...cur, onclick: () => daySheet(key, xs) },
          h('span', { class: 'rc-n' }, d), xs.length ? h('span', { class: 'rc-thumbs' }, ...xs.slice(0, cap).map((x) => poster(x, 'rc-thumb'))) : null,
          xs.length > cap ? h('small', { class: 'rc-plus', dir: 'ltr' }, `+${localDigits(xs.length - cap)}`) : null);
      }
      return h('div', { class: cls, 'data-day': key, ...cur },
        h('button', { type: 'button', class: 'rc-n', 'aria-label': label, onclick: () => daySheet(key, xs) }, d, xs.length ? h('small', null, localDigits(xs.length)) : null),
        ...xs.slice(0, cap).map((x) => titleMenu(h('button', { type: 'button', class: `rc-chip k-${x.kind}` + (x.mine ? ' mine' : ''), title: `${x.name} ${epHint(x)}`, onclick: () => open(x) },
          poster(x, 'rc-cp'), h('span', { class: 'rc-ct' }, h('b', { dir: 'auto' }, x.name), h('small', { dir: 'ltr' }, epHint(x) || (x.episode != null ? `E${x.episode}` : '')))), titleOf(x))),
        xs.length > cap ? h('button', { type: 'button', class: 'rc-more', onclick: () => daySheet(key, xs) }, t('calMore', { n: localDigits(xs.length - cap) })) : null);
    });
    grid.replaceChildren(...heads, ...cells);
    const total = [...days.values()].reduce((s, xs) => s + xs.length, 0);
    note.replaceChildren(...(loading ? [h('span', { class: 'spinner small' }), progress] : failed && !total ? [h('span', { dir: 'auto' }, netReason(failed)), h('button', { type: 'button', class: 'btn tonal small', onclick: () => load() }, icon('refresh'), t('animeNetRetry'))] : !total ? [mine && filter !== 'anime' && filter !== 'dub' && !hasMine ? t('calMineEmpty') : mine ? t('calMineNone') : t('calNone')] : []));
    note.hidden = !note.childNodes.length;
  };
  let hasMine = true;
  /** A tap on a release: its page; a TMDB film's page once its IMDb id is known (else a search for its name). */
  function open(x: CalItem): void {
    if (x.tmdb == null) { navigate(x.href); return; }
    void import('../tv/calendarData').then((D) => D.tmdbImdb(x.tmdb!)).then((tt) => { if (o.live()) navigate(tt ? `/tv/movie/${tt}` : x.href); }, () => { if (o.live()) navigate(x.href); });
  }

  function daySheet(key: string, xs: CalItem[]): void {
    const s = openSheet(longDate(key), t('close'));
    s.el.classList.add('rc-sheet'); if (large()) s.el.classList.add('large');
    if (!xs.length) { s.body.append(h('p', { class: 'empty small' }, t('calNoDay'))); return; }
    s.body.append(h('p', { class: 'src small' }, t('calDayCount', { n: localDigits(xs.length) })), ...xs.map((x) => titleMenu(h('button', { type: 'button', class: 'sched-row rc-row' + (x.at <= Date.now() ? ' aired' : '') + (x.mine ? ' mine' : ''), onclick: () => { s.close(); open(x); } },
      x.kind === 'movie' ? h('span', { class: 'sched-time' }, t('calFilm')) : h('span', { class: 'sched-time', dir: 'ltr' }, tf.format(new Date(x.at))), poster(x, 'rc-rp'),
      h('span', { class: 'grow' }, h('span', { class: 'anime-title', dir: 'auto' }, x.name, x.mine ? h('span', { class: 'tv-sched-mine', title: t('tvSchedMine') }, icon('bookmark')) : null),
        h('small', { class: 'src', dir: 'auto' }, filter === 'all' ? h('span', { class: `rc-tag k-${x.kind}` }, kindName(x.kind)) : null, sub(x)))), titleOf(x))));
  }

  /** The TMDB key (the same setting plugins and the player use), entered here; the month asked again once it is set. */
  function keySheet(): void {
    // (Saved as typed; the month asked again when the sheet goes, if the key changed — not from the field's own change,
    // which a close's blur can fire while the sheet is being taken away.)
    const was = getSettings().pluginTmdbKey ?? '';
    const s = openSheet(t('pluginTmdbKey'), t('close'), { onClose: () => { if ((getSettings().pluginTmdbKey ?? '') !== was && o.live()) load(); } });
    const inp = h('input', { type: 'password', dir: 'ltr', autocomplete: 'off', value: was, onchange: (e: Event) => updateSettings({ pluginTmdbKey: (e.target as HTMLInputElement).value.trim() }) });
    s.body.append(h('label', { class: 'field' }, h('span', null, t('pluginTmdbKey')), h('small', { class: 'src' }, t('pluginTmdbKeyHint')), inp));
  }

  function options(): void {
    const s = openSheet(t('calOptions'), t('close'));
    const sw = (label: string, on: boolean, fn: (v: boolean) => void) => h('label', { class: 'row switch-row' }, h('span', null, label), h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e: Event) => { fn((e.target as HTMLInputElement).checked); paint(); } }));
    s.body.append(sw(t('calMonday'), mondayFirst(), (v) => set(MONDAY_KEY, v ? '1' : '0')), sw(t('calLarge'), large(), (v) => set(LARGE, v ? '1' : '0')));
  }

  /** The month's sources for the filter: each fetched alone, the page repainted as answers come in. */
  function load(): void {
    const my = ++run; drawHead(); items = { tv: [], movie: [], anime: [], dub: [] }; failed = null; progress = '';
    const want: CalKind[] = filter === 'all' ? ['tv', 'movie', 'anime'] : [filter];
    const live = () => my === run && o.live();
    const re = throttled(() => { if (live()) paint(); });
    const count = (d: number, n: number) => { progress = n ? t('calChecking', { n: localDigits(d), total: localDigits(n) }) : ''; };
    loading = want.length; paint();
    void import('../tv/calendarData').then((D) => {
      if (!live()) return;
      if (want.includes('tv')) hasMine = D.mySeries().length > 0;
      // (Films without a key: only your own; the line says where the key goes.)
      const noKey = filter === 'movie' && !mine && !D.tmdbKey(); hint.hidden = !noKey;
      hint.replaceChildren(...(noKey ? [h('span', { class: 'grow' }, t('calMovieKey')), h('button', { type: 'button', class: 'btn tonal small', onclick: keySheet }, t('calMovieKeyEnter'))] : []));
      const done = () => { loading--; if (!live()) return; if (!loading) { re.cancel(); paint(); } else re.report(); };
      const one = (k: CalKind, p: Promise<CalItem[]>) => p.then((xs) => { if (live()) items[k] = xs; }, (e) => { if (live()) failed = e; }).finally(done);
      for (const k of want) {
        if (k === 'tv') one('tv', (mine ? D.myTvMonth : D.tvMonth)(y, m, (xs) => { if (live()) { items.tv = xs; re.report(); } }, count));
        else if (k === 'movie') one('movie', (mine ? D.myMovieMonth : D.movieMonth)(y, m));
        else if (k === 'anime') one('anime', D.animeMonth(y, m));
        else one('dub', D.dubMonth(y, m));
      }
    }, (e) => { if (live()) { loading = 0; failed = e; paint(); } });
  }

  // A sideways swipe: toward the reading's end is the next month (leftward in English, rightward in Arabic).
  let sx = 0, sy = 0, on = false;
  grid.addEventListener('touchstart', (e) => { const p = e.touches[0]; sx = p.clientX; sy = p.clientY; on = e.touches.length === 1; }, { passive: true });
  grid.addEventListener('touchend', (e) => {
    if (!on) return; on = false; const p = e.changedTouches[0]; const dx = p.clientX - sx, dy = p.clientY - sy;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    go((dx < 0) !== (getComputedStyle(grid).direction === 'rtl') ? 1 : -1);
  }, { passive: true });
  // (The layout follows the window: cards on a wide one, posters in cells on a narrow one.)
  let wasWide = wide(); const onResize = () => { if (!o.live()) { removeEventListener('resize', onResize); return; } if (wide() !== wasWide) { wasWide = wide(); paint(); } };
  addEventListener('resize', onResize);
  drawBars(); load();
  return () => { run++; removeEventListener('resize', onResize); };
}
