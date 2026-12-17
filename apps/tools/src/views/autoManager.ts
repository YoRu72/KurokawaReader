// «New episodes»: every series fetched by itself in one list — the TV & Movies follows and the anime rules —, each with
// its cover, its title (opening the show), its status (fetched so far, the last one, no sources found, checking now,
// when the next episode airs, when the next check is) and its choices (the highest quality; cached
// links only or torrents too; until stopped, until the season ends or for N more), and Stop with undo. On top «Check
// now» and a search to add a series or an anime. Ported from Harbor's views/downloads/auto-download-{modal,row,
// controls,add}.tsx (MIT); its dotted inline links are our pick buttons.
import { h, icon, toast, openSheet, pickButton } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { offerUndo } from '../ui/undo';
import { updateSettings, getSettings } from '../settings';
import { navigate } from '../router';
import * as AS from '../downloads/autoState';
import { follows, saveFollow, dropFollow, type Follow } from '../tv/library';
import { rules, saveRule, dropRule, type AutoRule } from '../anime/auto';
import css from '../styles/automgr.css' with { type: 'text' };

type Entry = { kind: 'tv'; f: Follow } | { kind: 'anime'; r: AutoRule };
const QUALS: [string, string][] = [['', ''], ['2160', '2160p'], ['1080', '1080p'], ['720', '720p'], ['480', '480p']];
const COUNTS = [1, 2, 3, 5, 10];
/** A span of time, short: minutes, hours, days. */
export function dur(ms: number): string {
  const m = Math.max(1, Math.round(ms / 60000));
  return m < 60 ? t('minShort', { n: localDigits(m) }) : m < 48 * 60 ? t('durHours', { n: localDigits(Math.round(m / 60)) }) : t('durDays', { n: localDigits(Math.round(m / 1440)) });
}
/** «Cached only» chosen with no debrid key: nothing could ever be fetched, so it is said where to add one. */
export async function cachedKeyHint(): Promise<void> { const D = await import('../debrid'); if (!(await D.debridServices().catch(() => [])).length) toast(t('autoCachedNoKey'), 'info', 6000); }
const keyOf = (e: Entry) => (e.kind === 'tv' ? `tv:${e.f.id}` : `anime:${e.r.anilistId}`);
const stOf = (e: Entry): AS.AutoStatus => (e.kind === 'tv' ? e.f : e.r);
/** The status line, as Harbor's row: what was fetched (or why not), the last one, the next air date, the next check. */
export function statusLine(st: AS.AutoStatus, o: { checking: boolean; nextRun: number | null; cursorSeason?: number; now?: number }): string {
  const now = o.now ?? Date.now(); const parts: string[] = [];
  parts.push(st.grabbed ? t('autoGrabbed', { n: localDigits(st.grabbed) }) : st.lastError === 'none' ? t('autoNoSources') : st.lastError === 'meta' ? t('autoMetaFailed') : st.lastCheckedAt ? t('autoUpToDate') : t('autoPending'));
  if (st.lastGrabbed) parts.push(t('autoLast', { ep: localDigits(st.lastGrabbed) }));
  const limit = AS.limitReached(st, o.cursorSeason);
  if (!limit && st.nextAir && st.nextAir > now) parts.push(t('autoAirsIn', { t: dur(st.nextAir - now) }));
  parts.push(limit ? t('autoLimit') : o.checking ? t('autoChecking') : o.nextRun && o.nextRun > now ? t('autoNextIn', { t: dur(o.nextRun - now) }) : '');
  return parts.filter(Boolean).join(' · ');
}
const stopValue = (s: AS.AutoStop): string => (s.kind === 'count' ? `count:${s.value}` : s.kind);
const stopOf = (v: string, st: AS.AutoStatus): AS.AutoStop => (v.startsWith('count:') ? { kind: 'count', value: Number(v.slice(6)), from: st.grabbed ?? 0 } : v === 'seasonEnd' ? { kind: 'seasonEnd' } : { kind: 'off' });

export function openAutoManager(): void {
  if (!document.getElementById('automgr-css')) document.head.append(h('style', { id: 'automgr-css' }, css as string));
  const sh = openSheet(t('autoMgrTitle'), t('close')); sh.el.classList.add('auto-mgr');
  const list = h('div', { class: 'auto-list', role: 'list' });
  const checkBtn = h('button', { type: 'button', class: 'btn tonal auto-check', onclick: () => void checkNow() });
  const q = h('input', { type: 'search', class: 'auto-search', placeholder: t('autoAddSearchHint'), 'aria-label': t('autoAddSearch'), enterkeyhint: 'search', onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') void search(); } }) as HTMLInputElement;
  const found = h('div', { class: 'auto-found', role: 'list' });
  sh.body.append(h('p', { class: 'hint' }, t('autoMgrHint')), h('div', { class: 'auto-head' }, checkBtn), h('div', { class: 'auto-add' }, q, h('button', { type: 'button', class: 'btn tonal', onclick: () => void search() }, icon('search'), t('autoAddSearch'))), found, list);

  const entries = (): Entry[] => [...follows().map((f): Entry => ({ kind: 'tv', f })), ...rules().map((r): Entry => ({ kind: 'anime', r }))];
  // (Changed in place: a row keeps its place in the list.)
  const save = (e: Entry, p: Partial<Follow & AutoRule>) => {
    if (e.kind === 'tv') updateSettings({ tvFollows: follows().map((x) => (x.id === e.f.id ? { ...x, ...p } : x)) });
    else updateSettings({ animeAuto: rules().map((x) => (x.anilistId === e.r.anilistId ? { ...x, ...p } : x)) });
    draw();
  };
  const stop = (e: Entry) => {
    const title = e.kind === 'tv' ? e.f.name : e.r.title; const wasF = follows(); const wasR = rules();
    const off = () => { if (e.kind === 'tv') dropFollow(e.f.id); else dropRule(e.r.anilistId); draw(); };
    off(); offerUndo(t('autoStopped', { title }), () => { updateSettings({ tvFollows: wasF, animeAuto: wasR }); draw(); }, off);
  };
  const row = (e: Entry): HTMLElement => {
    const st = stOf(e); const title = e.kind === 'tv' ? e.f.name : e.r.title; const cover = e.kind === 'tv' ? e.f.poster : e.r.cover;
    const quality = e.kind === 'tv' ? e.f.quality : e.r.resolution;
    const go = () => { sh.close(); navigate(e.kind === 'tv' ? `/tv/series/${encodeURIComponent(e.f.id)}` : `/anime/${e.r.anilistId}`); };
    const picks = h('div', { class: 'auto-picks' },
      pickButton(t('animeQuality'), QUALS.map(([v, l]) => [v, v ? l : t('allQualities')] as [string, string]), quality ?? '', (v) => save(e, e.kind === 'tv' ? { quality: v } : { resolution: v }), t('close')),
      pickButton(t('autoSourceLabel'), [['p2p', t('autoAllowP2p')], ['cached', t('autoCachedOnly')]], (e.kind === 'tv' ? e.f.allowP2p : e.r.allowP2p) === false ? 'cached' : 'p2p', (v) => { save(e, { allowP2p: v === 'p2p' }); if (v === 'cached') void cachedKeyHint(); }, t('close')),
      pickButton(t('autoStopLabel'), [['off', t('autoStopOff')], ['seasonEnd', t('autoStopSeason')], ...COUNTS.map((n) => [`count:${n}`, t('autoStopN', { n: localDigits(n) })] as [string, string])], stopValue(AS.normalStop(st.stop)), (v) => save(e, { stop: stopOf(v, st) }), t('close')));
    const status = h('small', { class: 'src auto-status', 'aria-live': 'polite' }, statusLine(st, { checking: AS.isChecking(keyOf(e)), nextRun: AS.nextRunAt(), cursorSeason: e.kind === 'tv' ? e.f.season : undefined }));
    return h('div', { class: 'auto-row', role: 'listitem', dataset: { key: keyOf(e) } },
      h('button', { type: 'button', class: 'auto-cover', tabindex: '-1', 'aria-hidden': 'true', onclick: go }, cover ? h('img', { src: cover, alt: '', loading: 'lazy' }) : icon(e.kind === 'tv' ? 'film' : 'tv')),
      h('div', { class: 'auto-body' },
        h('button', { type: 'button', class: 'auto-title', onclick: go }, h('b', { dir: 'auto' }, title), h('small', { class: 'src' }, e.kind === 'tv' ? t('autoKindTv') : t('autoKindAnime'))),
        status, picks),
      h('button', { type: 'button', class: 'btn text auto-stop', 'aria-label': t('autoStopSeries', { title }), onclick: () => stop(e) }, t('autoStop')));
  };
  const draw = () => {
    const es = entries(); const running = AS.isRunning();
    checkBtn.replaceChildren(running ? h('span', { class: 'spinner tiny', 'aria-hidden': 'true' }) : icon('refresh'), h('span', null, running ? t('autoCheckingAll') : t('autoCheckNow')));
    checkBtn.toggleAttribute('disabled', running || !es.length);
    list.replaceChildren(...(es.length ? es.map(row) : [h('p', { class: 'empty small' }, t('autoMgrEmpty'))]));
  };
  async function checkNow(): Promise<void> {
    const [tv, an] = await Promise.all([import('../tv/auto'), import('../anime/auto')]);
    await Promise.all([tv.checkFollows(true), an.checkRules(true)]).then(([a, b]) => { if (!a && !b) toast(t('autoNothingNew')); }).catch((e) => toast(String((e as Error).message ?? e), 'error'));
    draw();
  }
  // (Adding: the catalogue's series and AniList's anime by name; each found one added with the defaults.)
  async function search(): Promise<void> {
    const text = q.value.trim(); if (!text) return;
    found.replaceChildren(h('div', { class: 'center' }, h('div', { class: 'spinner' })));
    const [cm, al] = await Promise.all([import('../tv/cinemeta'), import('../anilist')]);
    const [tvs, ans] = await Promise.all([cm.search(text).then((xs) => xs.filter((x) => x.type === 'series').slice(0, 5)).catch(() => []), al.search(text).then((xs) => xs.slice(0, 5)).catch(() => [])]);
    const has = new Set(entries().map(keyOf));
    const hit = (key: string, title: string, sub: string, cover: string | undefined, add: () => Promise<void>) => h('div', { class: 'auto-hit', role: 'listitem' },
      h('span', { class: 'auto-cover small' }, cover ? h('img', { src: cover, alt: '', loading: 'lazy' }) : null), h('span', { class: 'grow' }, h('b', { dir: 'auto' }, title), h('small', { class: 'src' }, sub)),
      has.has(key) ? h('small', { class: 'src' }, t('autoOn')) : h('button', { type: 'button', class: 'btn tonal small', 'aria-label': `${t('autoAddSearch')} · ${title}`, onclick: () => void add().then(() => { found.replaceChildren(); q.value = ''; draw(); toast(t('autoAdded1', { title })); }).catch((e) => toast(String((e as Error).message ?? e), 'error')) }, icon('plus')));
    found.replaceChildren(...tvs.map((m) => hit(`tv:${m.id}`, m.name, [t('autoKindTv'), m.year ?? m.releaseInfo].filter(Boolean).join(' · '), m.poster, async () => {
      const full = await cm.meta('series', m.id); const latest = (full.videos ?? []).filter((v) => v.season > 0 && cm.aired(v)).pop();
      saveFollow({ id: full.id, name: full.name, poster: full.poster, season: latest?.season ?? 1, episode: (latest?.episode ?? 0) + 1, quality: (getSettings().tv as { quality?: string } | undefined)?.quality ?? '1080', enabled: true });
      (await import('../tv/auto')).startTvAuto();
    })), ...ans.map((a) => hit(`anime:${a.id}`, a.title, [t('autoKindAnime'), a.seasonYear].filter(Boolean).join(' · '), a.cover, async () => {
      const full = await al.media(a.id); const aired = full.nextAiring ? full.nextAiring.episode - 1 : full.status === 'FINISHED' ? full.episodes ?? 0 : 0;
      saveRule({ anilistId: full.id, title: full.title, cover: full.cover, resolution: getSettings().animeQuality ?? '', group: '', dub: 'any', require: '', avoid: '', next: aired + 1, enabled: true });
      (await import('../anime/auto')).startAuto();
    })));
    if (!found.childElementCount) found.append(h('p', { class: 'empty small' }, t('noResults')));
  }
  draw();
  // (Kept up: the runners' state — checking, the next check — and the minutes going by.)
  const off = AS.onAutoState(() => draw()); const tick = window.setInterval(() => { if (!sh.el.isConnected) { off(); clearInterval(tick); return; } for (const el of list.querySelectorAll<HTMLElement>('.auto-row')) { const e = entries().find((x) => keyOf(x) === el.dataset.key); const s = el.querySelector('.auto-status'); if (e && s) s.textContent = statusLine(stOf(e), { checking: AS.isChecking(keyOf(e)), nextRun: AS.nextRunAt(), cursorSeason: e.kind === 'tv' ? e.f.season : undefined }); } }, 30000);
  const obs = new MutationObserver(() => { if (!sh.el.isConnected) { off(); clearInterval(tick); obs.disconnect(); } }); obs.observe(document.body, { childList: true });
}
