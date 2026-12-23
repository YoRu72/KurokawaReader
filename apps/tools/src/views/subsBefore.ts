// The step before a stream starts, when «Choose subtitles before playing» is on (Settings → Subtitles; off unless turned
// on): the installed subtitle sources are asked for this film or episode, the results shown by language as they come with
// the best match already chosen, and one button starts the video with it — or without any. The next episode of the same
// show takes the same language and starts by itself after a few seconds, unless touched. Closed, the video starts with
// the player's own way of finding subtitles. (The part without a screen: subs/before.ts.)
import { h, icon, openSheet } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { getSettings } from '../settings';
import { netReason } from '../ui/netReason';
import { LANG_NAMES } from '../subs/common';
import { byLanguage, bestOf, langOf, type LangGroup, type PickedSubs } from '../subs/before';
import type { RankedSub, SubQuery, SubResult } from '../subs/search';
import type { Task } from '../engine/types';

type Meta = NonNullable<Task['meta']>;
const OFF = 'off', AGAIN_S = 5;
let last: { show: string; pick: string } | null = null;
const langName = (l: string): string => LANG_NAMES[l] ?? (l === '?' ? t('subsBeforeUnknown') : l.toUpperCase());

/** The file of a result: a season's archive gives this episode's. */
async function fileOf(x: RankedSub, q: SubQuery, videoName: string): Promise<PickedSubs['file']> {
  const { fetchResult } = await import('../subs/findSheet'); const files = await fetchResult(x.r, q); if (!files.length) throw new Error(t('noResults'));
  let f = files[0];
  const ep = q.animeEpisode ?? q.episode; if (files.length > 1 && ep !== undefined) { const M = await import('../player/subMatch'); const top = M.rankFiles(files.map((y) => ({ path: y.name })), { episode: ep, season: q.season, langs: getSettings().subLangs, videoName })[0]; f = files.find((y) => y.name === top?.file.path) ?? f; }
  return { name: f.name, bytes: f.bytes, lang: x.r.language };
}

/** `wait`: seconds after which it closes by itself, when nobody touches it (the next episode on a television). */
export function chooseBefore(o: { meta: Meta; name: string; wait?: number }): Promise<PickedSubs | undefined> {
  return new Promise((resolve) => {
    const { meta } = o; const show = meta.anilistId ? `al:${meta.anilistId}` : `tt:${meta.imdbId}`; const same = last?.show === show && meta.episode !== undefined ? last.pick : undefined; const mine = getSettings().subLangs ?? [];
    let settled = false; const end = (v: PickedSubs | undefined) => { if (settled) return; settled = true; clearInterval(tick); resolve(v); };
    const sh = openSheet(t('subsBeforeTitle'), t('close'), { stack: true, onClose: () => end(undefined) }); sh.el.classList.add('sub-before');
    let query: SubQuery | null = null; let groups: LangGroup[] = []; let lang = ''; let chosen: RankedSub | typeof OFF | null = same === OFF ? OFF : null; let touched = false; let loading = true; let failed = ''; let shown = 30; let left = 0; let tick = 0; let sources = 0; let run = 0;
    const where = [meta.title, meta.episode !== undefined ? (meta.season !== undefined ? `S${localDigits(meta.season)} E${localDigits(meta.episode)}` : t('episodeN', { n: meta.episode })) : ''].filter(Boolean).join(' · ');
    const chips = h('div', { class: 'chip-row sb-langs', role: 'tablist' }); const list = h('div', { class: 'sb-list', role: 'radiogroup', 'aria-label': t('subsBeforeTitle') }); const msg = h('p', { class: 'cover-msg bad', role: 'status', hidden: true });
    const go = h('button', { type: 'button', class: 'btn primary sb-go', onclick: () => void start() }) as HTMLButtonElement; const off = h('button', { type: 'button', class: 'btn tonal sb-off', onclick: () => { hands(); chosen = OFF; void start(); } }, icon('eyeOff'), t('subsBeforeNone'));
    const hands = () => { touched = true; clearInterval(tick); tick = 0; left = 0; paintGo(); };
    const paintGo = () => { go.replaceChildren(icon('play'), left ? t('subsBeforeIn', { n: localDigits(left) }) : t(chosen && chosen !== OFF ? 'subsBeforeWith' : 'subsBeforePlay')); };
    const start = async () => {
      if (chosen === OFF) { last = { show, pick: OFF }; end({ off: true }); sh.close(); return; }
      if (!chosen || !query) { end(undefined); sh.close(); return; }
      const x = chosen; go.disabled = off.disabled = true; go.replaceChildren(h('span', { class: 'spinner' }), t('subsBeforeGetting')); msg.hidden = true;
      try { const file = await fileOf(x, query, o.name); if (settled) return; last = { show, pick: langOf(x) }; end({ file }); sh.close(); }
      catch (e) { if (settled) return; go.disabled = off.disabled = false; msg.hidden = false; msg.textContent = netReason(e); hands(); }
    };
    const row = (x: RankedSub, best: boolean) => { const on = chosen === x; const bits = [x.r.site, x.pack ? t('subsBeforePack') : '', x.r.hi ? t('subsHI') : '', x.r.downloads ? t('subsBeforeDl', { n: localDigits(x.r.downloads) }) : ''].filter(Boolean).join(' · ');
      return h('button', { type: 'button', class: 'sb-row' + (on ? ' on' : ''), role: 'radio', 'aria-checked': String(on), onclick: () => { hands(); chosen = x; draw(); } }, h('span', { class: 'sb-dot', 'aria-hidden': 'true' }), h('span', { class: 'grow' }, h('b', { dir: 'auto' }, x.r.title), h('small', { class: 'src', dir: 'auto' }, bits)), best ? h('span', { class: 'sb-best' }, t('subsBeforeBest')) : null); };
    const draw = () => {
      if (settled) return; const best = bestOf(groups, meta.episode, mine, same && same !== OFF ? same : undefined); if (!touched && chosen !== OFF) { chosen = best?.x ?? null; if (best) lang = langOf(best.x); }
      if (!groups.some((g) => g.lang === lang)) lang = groups[0]?.lang ?? ''; const g = groups.find((y) => y.lang === lang);
      chips.hidden = !groups.length; chips.replaceChildren(...groups.map((y) => h('button', { type: 'button', role: 'tab', class: 'chip' + (y.lang === lang ? ' on' : ''), 'aria-selected': String(y.lang === lang), onclick: () => { hands(); lang = y.lang; shown = 30; draw(); } }, langName(y.lang), h('small', null, localDigits(y.items.length)))));
      const rows: HTMLElement[] = g ? g.items.slice(0, shown).map((x) => row(x, best?.sure === true && best.x === x)) : [];
      if (g && g.items.length > shown) rows.push(h('button', { type: 'button', class: 'btn text small', onclick: () => { hands(); shown += 30; draw(); } }, t('loadMore')));
      if (loading) rows.push(h('div', { class: 'sb-wait', role: 'status' }, h('span', { class: 'spinner' }), t('subAutoLooking')));
      else if (!groups.length) rows.push(!sources ? h('div', { class: 'empty small' }, h('p', null, t('subAutoNoSources')), h('button', { type: 'button', class: 'btn tonal', onclick: () => void import('../addons/need').then((N) => N.needAddon('subtitles', t('subAutoHint'))).then((ok) => { if (ok) void search(); }) }, icon('plus'), t('subAutoGetSources')))
        : h('div', { class: 'empty small' }, h('p', { dir: 'auto' }, failed || t('subsBeforeNothing')), failed ? h('button', { type: 'button', class: 'btn tonal', onclick: () => void search() }, icon('refresh'), t('tryAgain')) : null));
      list.replaceChildren(...rows); paintGo();
    };
    const search = async () => {
      const my = ++run; loading = true; failed = ''; groups = []; draw(); let found: SubResult[] = []; const errs: string[] = [];
      try {
        const S = await import('../subs/search'); const { lookup, enrich, bestCard, fileTitle } = await import('../subs/lookup'); const { plainWhy } = await import('../subs/why');
        sources = (await S.subtitleSources()).length; if (settled || my !== run) return; if (!sources) { loading = false; draw(); return; }
        const card = bestCard(await lookup(meta.anilistId ? `anilist:${meta.anilistId}` : meta.imdbId!), fileTitle(meta.title ?? ''), { season: meta.season, episode: meta.episode }); if (settled || my !== run) return;
        if (card) {
          query = S.queryFor(await enrich(card), meta.season, meta.episode, mine); query.fileName = o.name; const rank = async () => { const xs = await S.rankForEpisode(found, { langs: mine, episode: meta.episode, season: meta.season, videoName: o.name }); if (settled || my !== run) return; groups = byLanguage(xs, mine); draw(); };
          await S.searchSubtitles(query, (a, res) => { if (settled || my !== run) return; if (res instanceof Error) errs.push(plainWhy(res, a.name).split('\n')[0]); else { found = found.concat(res); void rank(); } }); await rank();
        }
      } catch (e) { errs.push(netReason(e)); }
      if (settled || my !== run) return; loading = false; if (!found.length && errs.length) failed = errs.slice(0, 2).join(' · '); draw(); again();
    };
    // (The same show again: it starts by itself with the language chosen for the last episode.)
    const again = () => { if (!same || touched || settled || tick || (same !== OFF && (!chosen || chosen === OFF))) return; left = AGAIN_S; paintGo(); tick = window.setInterval(() => { left--; if (left > 0) { paintGo(); return; } clearInterval(tick); tick = 0; void start(); }, 1000); };
    sh.body.append(h('p', { class: 'src sb-where', dir: 'auto' }, where), chips, list, msg); sh.actions.append(off, go); sh.el.addEventListener('pointerdown', () => { if (tick) hands(); }); draw(); if (same === OFF) again(); void search();
    if (o.wait) window.setTimeout(() => { if (!settled && !touched && !go.disabled) { end(undefined); sh.close(); } }, o.wait * 1000);
  });
}
