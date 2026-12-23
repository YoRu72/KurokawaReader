// TV & Movies → Schedule, as Anime's: the week's new episodes, day by day, from a schedule service's open schedule (the
// streaming services' and the US channels'), each with its time, its show's picture, its season and episode and how
// long until it airs; the shows you watch or keep on your list first, and a «Yours» filter. A tap opens the show's
// page (by its tt id, the way the catalogue knows it).
import { h, icon } from '../ui/dom';
import { titleMenu, itemOfHref } from '../ui/titleMenu';
import { t, localDigits, dateLocale } from '../i18n';
import { navigate } from '../router';
import { emptyPlace } from '../ui/emptyPlace';
import { skeletonRows } from '../ui/cards';
import { watchlist, watchingIds } from '../tv/library';
import { hasTrackers } from '../tv/extras';
import { mazeDays, type Days } from '../tv/mazeDay';
import type { MazeShow } from '../tv/calendarCore';
import { panelLoad } from '../ui/panelLoad';
import { askAgainIn } from '../ui/pagedGrid';
import { onBackOnline } from '../ui/offline';
import { netReason } from '../ui/netReason';
import { fmtUntil } from './anime';
interface Row { at: number; show: MazeShow; imdb: string; season: number; episode: number | null; title: string; mine: boolean }

const day = (d: Date) => d.toISOString().slice(0, 10);

/** The schedule tab: this week's list, or the month calendar (views/releaseCal.ts) — the one last chosen. */
export function tvSchedule(body: HTMLElement, live: () => boolean): () => void {
  let stop = () => {}; let gen = 0;
  const show = (v: 'week' | 'month') => {
    stop(); const my = ++gen; const on = () => my === gen && live(); body.replaceChildren(); try { localStorage.setItem('kt.cal.view', v); } catch { /* full */ }
    if (v === 'week') { stop = weekList(body, on, () => show('month')); return; }
    let inner: (() => void) | null = null; stop = () => inner?.();
    void import('./releaseCal').then((m) => { if (on()) inner = m.releaseCal(body, { from: 'tv', live: on, week: () => show('week') }); });
  };
  show((() => { try { return localStorage.getItem('kt.cal.view') === 'month' ? 'month' : 'week'; } catch { return 'week'; } })());
  return () => { gen++; stop(); };
}

function weekList(body: HTMLElement, live: () => boolean, toMonth: () => void): () => void {
  const views = h('div', { class: 'chip-row wrap rc-views' }, h('button', { type: 'button', class: 'chip small on', 'aria-pressed': 'true' }, t('calWeek')), h('button', { type: 'button', class: 'chip small', 'aria-pressed': 'false', onclick: toMonth }, t('calMonth')));
  const head = h('div', { class: 'chip-row wrap tv-sched-head' }); const list = h('div', { class: 'tv-sched' }); const gap = h('div', { class: 'net-note bad', role: 'status', hidden: true });
  // (The premieres have a list of their own beside the week's: neither draws over the other's wait or failure.)
  const premList = h('div', { class: 'tv-sched', hidden: true }); let premAsked = false; let come = false;
  body.append(h('div', { class: 'sched-bar' }, views, head), gap, list, premList);
  // (The bell of the release alerts — their list, and how many told something since it was last opened.)
  const bell = h('span', { class: 'tv-sched-bell' }); void import('./alertsManager').then((m) => bell.replaceChildren(m.alertsBell()));
  let rows: Row[] = []; let onlyMine = (() => { try { return localStorage.getItem('kt.tv.schedMine') === '1'; } catch { return false; } })();
  let timer = 0; const tracks = hasTrackers(); let prem = tracks && (() => { try { return localStorage.getItem('kt.tv.schedPrem') === '1'; } catch { return false; } })();
  const paint = () => {
    const now = Date.now() / 1000; const mineN = rows.filter((r) => r.mine).length;
    const chip = (on: boolean, label: string, fn: () => void) => h('button', { type: 'button', class: 'chip small' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: () => { fn(); try { localStorage.setItem('kt.tv.schedMine', onlyMine ? '1' : '0'); localStorage.setItem('kt.tv.schedPrem', prem ? '1' : '0'); } catch { /* full */ } paint(); } }, label);
    head.replaceChildren(chip(!onlyMine && !prem, t('tvAll'), () => { onlyMine = false; prem = false; }), chip(onlyMine && !prem, mineN ? `${t('tvSchedMine')} · ${localDigits(mineN)}` : t('tvSchedMine'), () => { onlyMine = true; prem = false; }),
      // (The coming premieres from Trakt and Simkl — views/trackSched.ts —, when a service's application values are here.)
      ...(tracks ? [chip(prem, t('schedPrem'), () => { prem = true; })] : []), bell);
    list.hidden = prem; premList.hidden = !prem; gap.hidden = prem || !gap.childNodes.length;
    if (prem) { if (premAsked) return; premAsked = true; void import('./trackSched').then((m) => m.premieresView(premList, live), () => { premAsked = false; }); return; }
    if (!come) return;   // (its placeholders, or what it has to say, until something is there)
    const shown = onlyMine ? rows.filter((r) => r.mine) : rows;
    if (!shown.length) { list.replaceChildren(onlyMine ? emptyPlace('clock', t('tvSchedMine'), t('tvSchedMineNone'), ['star', t('tvDiscover'), () => navigate('/tv?tab=discover')]) : emptyPlace('clock', t('animeSchedule'), t('calWeekNone'))); return; }
    const df = new Intl.DateTimeFormat(dateLocale('prose'), { weekday: 'long', day: 'numeric', month: 'long' }); const tf = new Intl.DateTimeFormat(dateLocale('data'), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const days = new Map<string, Row[]>(); for (const r of shown) { const k = df.format(new Date(r.at * 1000)); (days.get(k) ?? days.set(k, []).get(k)!).push(r); }
    const out: HTMLElement[] = [];
    for (const [d, rs] of days) {
      // (Within a day, yours first, then by the time they air.)
      rs.sort((a, b) => Number(b.mine) - Number(a.mine) || a.at - b.at);
      const rowsEl = rs.map((r) => titleMenu(h('button', { type: 'button', class: 'sched-row' + (r.at <= now ? ' aired' : '') + (r.mine ? ' mine' : ''), onclick: () => navigate(`/tv/series/${r.imdb}${r.season ? `?s=${r.season}` : ''}`) },
        h('span', { class: 'sched-time', dir: 'ltr' }, tf.format(new Date(r.at * 1000))),
        r.show.image?.medium ? h('img', { src: r.show.image.medium.replace(/^http:/, 'https:'), alt: '', loading: 'lazy' }) : h('span', { class: 'sched-noimg' }),
        h('span', { class: 'grow' }, h('span', { class: 'anime-title', dir: 'auto' }, r.show.name, r.mine ? h('span', { class: 'tv-sched-mine', title: t('tvSchedMine') }, icon('bookmark')) : null),
          h('small', { class: 'src', dir: 'auto' }, [`S${String(r.season).padStart(2, '0')}${r.episode != null ? `E${String(r.episode).padStart(2, '0')}` : ''}`, r.title, r.show.webChannel?.name ?? r.show.network?.name].filter(Boolean).join(' · '))),
        h('span', { class: 'sched-until' }, r.at <= now ? t('animeAiredNow') : fmtUntil(r.at - now))), itemOfHref(`/tv/series/${r.imdb}`, r.show.name, r.show.image?.medium?.replace(/^http:/, 'https:'))));
      out.push(h('section', { class: 'sched-day' }, h('h3', null, d), ...rowsEl));
    }
    if (live()) list.replaceChildren(...out);
  };
  head.append(bell);
  let extra: Awaited<ReturnType<typeof import('./trackSched').tracked>> = []; let last: Days | null = null;
  const build = (d: Days) => {
    last = d; const mine = new Set([...watchlist().map((w) => w.id), ...watchingIds()]); const seen = new Set<number>(); const start = Date.now() / 1000 - 6 * 3600;
    // (The profile's own coming episodes on Trakt and Simkl: their shows marked yours, the episodes the schedule lacks added.)
    for (const x of extra) if (x.imdb) mine.add(x.imdb);
    rows = d.eps.flat().filter((e) => !!e.show?.externals?.imdb && !seen.has(e.id) && !!seen.add(e.id))
      .map((e) => ({ at: Date.parse(e.airstamp) / 1000, show: e.show!, imdb: e.show!.externals!.imdb!, season: e.season, episode: e.number, title: e.name, mine: mine.has(e.show!.externals!.imdb!) }))
      .filter((r) => r.at >= start && isFinite(r.at));
    const have = new Set(rows.map((r) => `${r.imdb}:${r.season}:${r.episode}`));
    for (const x of extra) if (x.imdb && x.season !== undefined && !have.has(`${x.imdb}:${x.season}:${x.episode}`)) { have.add(`${x.imdb}:${x.season}:${x.episode}`); rows.push({ at: Date.parse(x.at!) / 1000, show: { id: 0, name: x.name, image: x.poster ? { medium: x.poster } : null }, imdb: x.imdb, season: x.season, episode: x.episode ?? null, title: x.epTitle ?? '', mine: true }); }
    rows.sort((a, b) => a.at - b.at);
  };
  // (What of the week did not come, by its days, above the rest; the lists that did come are not asked for again.)
  const sayGap = (d: Days | null) => {
    const df = new Intl.DateTimeFormat(dateLocale('prose'), { weekday: 'long' });
    gap.replaceChildren(...(d?.missing.length ? [icon('alert'), h('span', { class: 'net-text', dir: 'auto' }, `${d.old ? t('animeNetKept') : t('netGap', { what: d.missing.map((x) => df.format(new Date(`${x}T12:00:00`))).join(t('listSep')) })} ${netReason(d.why)}`), h('button', { type: 'button', class: 'btn tonal net-btn', onclick: () => again(0) }, icon('refresh'), t('animeNetRetry'))] : []));
    gap.hidden = prem || !d?.missing.length;
  };
  const days = () => Array.from({ length: 7 }, (_, i) => day(new Date(Date.now() + i * 86400_000)));
  let runs = 0; let drawAt = 0; let drawTm = 0;
  /** Drawn as the days come, twice a second at most. */
  const soon = (d: Days, mine: number) => { if (mine !== runs || !live()) return; build(d); if (!rows.length) return; come = true; if (drawTm) return; drawTm = window.setTimeout(() => { drawTm = 0; drawAt = Date.now(); if (live()) paint(); }, Math.max(0, 500 - (Date.now() - drawAt))); };
  const whole = (d: Days, tries = 0, t0 = Date.now()) => {
    window.clearTimeout(drawTm); drawTm = 0; build(d); come = true; paint(); window.clearInterval(timer); timer = window.setInterval(() => { if (live()) paint(); }, 60_000);
    // (A part missing: asked again by itself, at 5 and 15 s; the first time without a word.)
    const wait = d.missing.length ? askAgainIn(d.why, tries, t0) : null; if (wait === null || tries) sayGap(d); else sayGap(null);
    if (wait !== null) { const mine = runs; window.setTimeout(() => { if (mine === runs && live()) again(tries + 1, t0); }, wait); }
  };
  const again = (tries: number, t0 = Date.now()) => { const mine = ++runs; void mazeDays(days(), { keep: true, at: 4, live: () => mine === runs && live() }).then((d) => { if (mine === runs && live()) whole(d, tries, t0); }, () => undefined); };
  panelLoad<Days>({ box: list, wait: () => skeletonRows(6), live, ask: (part) => { const mine = ++runs; return mazeDays(days(), { keep: true, at: 4, live: () => mine === runs && live(), part: (d) => { if (mine !== runs) return; soon(d, mine); if (come) part(d); } }); }, show: (d, all) => { if (all) whole(d); } });
  onBackOnline(list, () => { if (live() && last?.missing.length) again(0); });
  if (tracks) void import('./trackSched').then((m) => m.tracked(Date.now() - 6 * 3600_000, Date.now() + 7 * 86400_000)).then((x) => { if (!live() || !x.length) return; extra = x; if (last) { build(last); come ||= rows.length > 0; paint(); } }).catch(() => undefined);
  paint();
  return () => { runs++; window.clearInterval(timer); window.clearTimeout(drawTm); };
}
