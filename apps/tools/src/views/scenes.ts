// Scene search (#/scenes, from Videos' top bar): words spoken in the episodes on this device, found through their
// subtitles. The subtitles are read once each while the page is open, the last watched first, and results come as they
// are read; a tap plays from there, a long press (a right-click, ⋮) makes a clip, a GIF or a quote card of it.
import { h, icon, iconButton, toast, openSheet, onLongPress, debounce } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { back, replaceAddress, navigate } from '../router';
import { historyChips, remember } from '../ui/searchHistory';
import { onDevice, playDev, type DevEp } from '../local/onDevice';
import { fmtTime } from '../player/source';
import { epLabel } from './epLabel';
import { menuCards } from './menuCards';
import { emptyPlace, type WayOn } from '../ui/emptyPlace';
import { searchEp, rankHits, askable, parseQuery, litParts, clipRange, linesIn, type SceneHit, type SceneTrack } from '../scenes/text';
import { allEps, putEp, dropEps, type KeptEp } from '../scenes/store';
import { getSettings } from '../settings';
import { readEpisode, sidesOf, picOf, stopPics, styleNow } from '../scenes/read';
import css from '../styles/scenes.css' with { type: 'text' };

const PAGE = 24;
const iso = (s: string): string => `\u2068${s}\u2069`;

export function scenesView(q0 = ''): HTMLElement & { dispose?: () => void } {
  if (!document.getElementById('scn-css')) document.head.append(h('style', { id: 'scn-css' }, css as string));
  const input = h('input', { type: 'search', class: 'search-input', value: q0, dir: 'auto', enterkeyhint: 'search', placeholder: t('scnPh'), 'aria-label': t('scnTitle') }) as HTMLInputElement;
  const state = h('div', { class: 'scn-state', role: 'status', 'aria-live': 'off' }); const shows = h('div', { class: 'scn-shows', role: 'group', 'aria-label': t('scnShows') }); const list = h('ul', { class: 'scn-list', role: 'list' }); const under = h('div');
  const body = h('div', { class: 'body scn-body' }, h('form', { class: 'scn-form', onsubmit: (e: Event) => { e.preventDefault(); input.blur(); note(); } }, input), state, shows, list, under);
  const root = h('div', { class: 'view scenes-view' }, h('header', { class: 'topbar' }, iconButton('back', t('back'), () => back('/videos')), h('div', { class: 'title' }, h('span', null, t('scnTitle')))), body) as HTMLElement & { dispose?: () => void };

  let gone = false; let eps: DevEp[] | null = null; let failed = ''; const read = new Map<string, SceneTrack[]>(); let done = 0; let total = 0; let hits: SceneHit[] = []; let shown = 0; let only = '';
  const epOf = (id: string) => eps?.find((e) => e.path === id);
  const note = () => { const q = input.value.trim(); if (q) remember('scenes', q); };
  const live = () => !gone && root.isConnected;

  /* ---- the state line: what is being read, else how many lines are known ---- */
  const drawState = () => {
    if (total && done < total) state.replaceChildren(h('span', null, t('scnReading', { i: localDigits(done), n: localDigits(total) })), h('span', { class: 'scn-bar', 'aria-hidden': 'true' }, h('i', { style: { transform: `scaleX(${(done / total).toFixed(3)})` } })));
    else { const n = [...read.values()].filter((x) => x.length).length; state.replaceChildren(...(n && askable(parseQuery(input.value)) && hits.length ? [h('span', null, t('scnFound', { n: localDigits(hits.length) }))] : n ? [h('span', null, t('scnKnown', { n: localDigits(n) }))] : [])); }
    state.hidden = !state.childElementCount;
  };
  const skeleton = () => Array.from({ length: 5 }, () => h('li', { class: 'scn-hit sk', 'aria-hidden': 'true' }, h('span', { class: 'scn-go' }, h('span', { class: 'scn-pic' }), h('span', { class: 'scn-words' }, h('i'), h('i'), h('i')))));
  const message = (ic: string, title: string, text: string, ...ways: WayOn[]) => { const el = emptyPlace(ic, title, text, ...ways); el.classList.add('scn-empty'); return el; };

  const card = (x: SceneHit): HTMLElement => {
    const e = epOf(x.id)!; const pic = h('span', { class: 'scn-pic' }, e.cover ? h('img', { class: 'cover', src: e.cover, alt: '', loading: 'lazy' }) : null, h('span', { class: 'scn-t', dir: 'ltr' }, fmtTime(x.start)));
    const lit = litParts(x.text, input.value);
    const go = h('button', { type: 'button', class: 'scn-go', onclick: () => { note(); void playDev(e, Math.max(0, x.start - 0.4)); } }, pic,
      h('span', { class: 'scn-words' }, h('span', { class: 'scn-line', dir: 'auto' }, ...lit.map(([s, on]) => (on ? h('mark', null, s) : s))), x.other ? h('span', { class: 'scn-other', dir: 'auto' }, x.other) : null, h('span', { class: 'scn-src' }, [iso(e.title), epLabel(e)].filter(Boolean).join(' · '))));
    const el = h('li', { class: 'scn-hit' }, go, iconButton('more', t('more'), (ev) => hitMenu(x, e, ev)));
    onLongPress(go, (ev) => hitMenu(x, e, ev));
    seen.observe(el); pics.set(el, () => { void picOf(x.id, (x.start + Math.min(x.end, x.start + 4)) / 2, () => el.isConnected).then((u) => { if (u && el.isConnected) pic.insertBefore(h('img', { class: 'shot', src: u, alt: '' }), pic.lastChild); }); });
    return el;
  };
  const pics = new WeakMap<Element, () => void>();
  const seen = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { seen.unobserve(e.target); pics.get(e.target)?.(); if (e.target === under.firstElementChild) more(); } }, { rootMargin: '200px' });
  const foot = h('span', { class: 'scn-more', 'aria-hidden': 'true', style: { display: 'block', height: '1px' } });
  const more = () => { const l = only ? hits.filter((x) => epOf(x.id)?.show === only) : hits; list.append(...l.slice(shown, shown + PAGE).map(card)); shown = Math.min(l.length, shown + PAGE); if (shown < l.length) { under.replaceChildren(foot); seen.observe(foot); } else under.replaceChildren(); };

  /* ---- the search: an episode at a time, the page left free every few milliseconds (a common word in hundreds of
     episodes takes a second or more); what was found of an episode is kept while the words stay the same ---- */
  let asked = ''; const found = new Map<string, SceneHit[]>(); let turn = 0;
  const draw = async (force = false): Promise<void> => {
    const my = ++turn; const q = input.value; if (q !== asked) { asked = q; found.clear(); }
    const pq = parseQuery(q); const have = !failed && eps && askable(pq) ? eps.filter((e) => read.get(e.path)?.length).map((e) => ({ id: e.path, tracks: read.get(e.path)! })) : []; let t0 = performance.now();
    for (const e of have) { if (found.has(e.id)) continue; found.set(e.id, searchEp(e, pq)); if (performance.now() - t0 > 12) { await new Promise((r) => setTimeout(r)); if (my !== turn) { if (force && q === input.value) void draw(true); return; } if (!live()) return; t0 = performance.now(); } }
    hits = rankHits(have, (id) => found.get(id)); paint(force);
  };
  let sig = '';
  /** The results drawn again; while the reading goes on, only when the answer changed (a list under the finger stays). */
  const paint = (force: boolean) => {
    if (!live()) return;
    const q = input.value; const ask = askable(parseQuery(q));
    if (failed) { shows.hidden = true; list.replaceChildren(); under.replaceChildren(message('alert', t('scnFailed'), failed, ['refresh', t('tryAgain'), () => void start()])); state.hidden = true; return; }
    if (!eps) { shows.hidden = true; under.replaceChildren(); list.replaceChildren(...skeleton()); state.hidden = true; return; }
    drawState();
    const now = `${q}|${only}|${hits.map((x) => `${x.id}${x.start}`).join('|')}|${done >= total}|${eps.length}`; if (!force && now === sig) return; sig = now;
    const by = new Map<string, { title: string; n: number }>(); for (const x of hits) { const e = epOf(x.id)!; const g = by.get(e.show) ?? { title: e.title, n: 0 }; g.n++; by.set(e.show, g); }
    if (only && !by.has(only)) only = '';
    shows.hidden = by.size < 2;
    shows.replaceChildren(...(by.size < 2 ? [] : [['', { title: t('filterAll'), n: hits.length }] as const, ...[...by].sort((a, b) => b[1].n - a[1].n).slice(0, 12)].map(([k, g]) => h('button', { type: 'button', class: 'chip' + (only === k ? ' on' : ''), 'aria-pressed': String(only === k), onclick: () => { only = k; paint(true); body.scrollTop = 0; } }, h('span', { dir: 'auto' }, g.title), h('small', null, localDigits(g.n))))));
    if (hits.length) { const keep = shown; list.replaceChildren(); under.replaceChildren(); shown = 0; more(); while (shown < Math.min(keep, 120) && shown < hits.length && !only) more(); return; }
    shown = 0;
    if (ask && done < total) { list.replaceChildren(...skeleton()); under.replaceChildren(); return; }
    list.replaceChildren();
    if (!eps.length || (done >= total && ![...read.values()].some((x) => x.length))) { under.replaceChildren(message('subtitles', eps.length ? t('scnNoSubs') : t('scnNoEps'), eps.length ? t('scnNoSubsHint') : t('scnNoEpsHint'))); return; }
    if (ask) { under.replaceChildren(message('search', t('noResults'), t('scnNoneHint'))); return; }
    under.replaceChildren(...[historyChips('scenes', (s) => { input.value = s; onType(); })].filter((x): x is HTMLElement => !!x), message('subtitles', t('scnStart'), t('scnStartHint')));
  };
  const onType = () => { replaceAddress(`/scenes${input.value.trim() ? `?q=${encodeURIComponent(input.value.trim())}` : ''}`); only = ''; shown = 0; void draw(true); };
  input.addEventListener('input', debounce(onType, 180));

  const start = async () => {
    failed = ''; eps = null; void draw(true);
    try {
      const all = (await onDevice()).slice().sort((a, b) => Math.max(b.playedAt, b.at) - Math.max(a.playedAt, a.at)); if (gone) return;
      const kept = await allEps(); if (gone) return; const sizes = new Map(all.map((e) => [e.path, e.size]));
      for (const k of kept) if (sizes.get(k.id) === k.size) read.set(k.id, k.tracks);
      // (The folders were read whole: what is gone from the device is forgotten here too — not when nothing was found: a card taken out.)
      if (all.length) void dropEps(kept.filter((k) => !sizes.has(k.id)).map((k) => k.id));
      eps = all; void draw(true);
      const todo = [...all.filter((e) => !read.has(e.path)), ...(await newBeside(all, kept))]; if (gone) return; total = todo.length; done = 0; void draw(true);
      let bad = 0; let noPack = false; const again = debounce(() => void draw(), 400);
      for (const [i, e] of todo.entries()) {
        if (gone) return;
        // (Another page in front, or a video playing: the reading waits, the device is theirs.)
        while (!gone && (!root.isConnected || document.querySelector('.kt-player'))) await new Promise((r) => setTimeout(r, 1500));
        try { const tracks = await readEpisode(e.path, `${Date.now().toString(36)}${i}`); read.set(e.path, tracks); found.delete(e.path); await putEp({ id: e.path, size: e.size, at: Date.now(), tracks, side: await sidesOf(e.path) }); }
        catch (er) { bad++; if (!read.has(e.path)) read.set(e.path, []); if (/pack:ffmpeg/.test(String((er as Error).message))) { noPack = true; needPack(); done = total; break; } }
        done++; drawState(); again();
      }
      if (bad && (noPack || bad === todo.length) && !hits.length && ![...read.values()].some((x) => x.length)) failed = t('scnReadFail');
      void draw(true);
    } catch (e) { failed = String((e as Error).message ?? e); void draw(true); }
  };
  /** The episodes read before without a word of the reader's own language, that have more subtitles beside them now
   *  (fetched since: the video itself is the same file). */
  const newBeside = async (all: DevEp[], kept: KeptEp[]): Promise<DevEp[]> => {
    const own = getSettings().subLangs?.[0]; const by = new Map(kept.map((k) => [k.id, k])); const look = all.filter((e) => { const k = read.has(e.path) && by.get(e.path); return k && !k.tracks.some((x) => x.lang && x.lang === own); }); const out: DevEp[] = [];
    for (let i = 0; i < look.length && !gone; i += 8) await Promise.all(look.slice(i, i + 8).map(async (e) => { if ((await sidesOf(e.path)) !== (by.get(e.path)!.side ?? 0)) out.push(e); }));
    return out;
  };
  const needPack = () => void import('../packs').then(async (P) => { if (await P.ensurePacks(['ffmpeg'], t('scnWhyPack'), { start: true }).catch(() => false)) { read.clear(); void start(); } }).catch(() => undefined);
  requestAnimationFrame(() => { void start(); if (!q0 && document.documentElement.classList.contains('pc')) input.focus({ preventScroll: true }); });

  function hitMenu(x: SceneHit, e: DevEp, at: Event): void {
    const sh = openSheet(x.text.length > 70 ? `${x.text.slice(0, 68)}…` : x.text, t('close'), { at });
    const M = menuCards(sh); const { row } = M.card(), more = M.card();
    const page = e.anilistId ? `/anime/${e.anilistId}` : e.imdbId ? `/tv/${e.kind === 'film' ? 'movie' : 'series'}/${encodeURIComponent(e.imdbId)}` : '';
    const go = (fn: () => void) => () => { note(); fn(); };
    row('play', t('scnPlayHere'), go(() => void playDev(e, Math.max(0, x.start - 0.4))), { act: 'play' });
    row('scissors', t('scnClip'), go(() => void cut(x, e)), { act: 'clip' }); row('film', t('scnGif'), go(() => void cut(x, e, 'gif')), { act: 'gif' });
    row('images', t('qcTitle'), go(() => void import('./quoteCard').then((m) => m.quoteCard({ path: e.path, t: (x.start + Math.min(x.end, x.start + 4)) / 2, text: x.text, other: x.other, title: e.title, ep: epLabel(e), at: x.start }))), { act: 'quote' });
    more.row('copy', t('scnCopy'), go(() => void navigator.clipboard.writeText(x.text).then(() => toast(t('copied'))).catch(() => undefined)), { act: 'copy' });
    if (page) more.row('tv', t('dlGoToShow'), go(() => navigate(page)), { act: 'show' });
  }
  /** The app's own clip sheet on the scene, its subtitle and the viewer's style with it. */
  async function cut(x: SceneHit, e: DevEp, kind?: 'gif'): Promise<void> {
    const [{ cutClipSheet, canCut }, { captureIO }, { localFileUrl }] = await Promise.all([import('../player/cut'), import('../capture/io'), import('../player/files')]);
    if (!canCut()) { toast(t('cutUnavailable'), 'error'); return; }
    const pr = await captureIO().probe(e.path).catch(() => null); const D = pr?.duration ?? e.duration; const [a, b] = clipRange(x.start, x.end, D, kind === 'gif' ? 3 : 5);
    const url = (await localFileUrl(e.path)) ?? ''; const tr = read.get(e.path)?.find((y) => y.lang === x.lang) ?? read.get(e.path)?.[0]; let now = a;
    // (The sheet asks the player's video for its size and place; here nothing plays, so «Preview» opens the player there.)
    const video = { duration: D, currentSrc: url, videoWidth: pr?.width ?? 0, videoHeight: pr?.height ?? 0, pause: () => undefined, play: async () => { void playDev(e, now); }, get currentTime() { return now; }, set currentTime(v: number) { now = v; } } as unknown as HTMLVideoElement;
    await cutClipSheet({ src: { url, name: e.name, localPath: e.path, meta: { title: e.title, anilistId: e.anilistId, imdbId: e.imdbId, season: e.season, episode: e.episode } as never }, a, b, kind, duration: D, fps: pr?.fps, video, subtitle: tr ? { name: tr.name, lang: tr.lang, cues: linesIn(tr, a - 60, b + 60), delay: 0, style: await styleNow() } : undefined });
  }
  root.dispose = () => { gone = true; seen.disconnect(); stopPics(); };
  return root;
}
