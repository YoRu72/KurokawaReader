// The «Find subtitles» sheet (the Subtitles add-on's sources): the show looked up by its id or the words typed, an
// episode (blank: the whole season, for sources that give packs), the results ranked like a pack's files (this
// episode's first, the user's languages in order, the video's own group, .ass before .srt; ../player/subMatch); each
// source's wait seen, a slow one said, a failed one said plainly with «Try again»; the words, season and episode kept
// for the next time it opens on the same show. A result can be previewed (its first lines, the files an archive holds)
// before it is applied, applied in one tap, and — a season's pack — used for the show (it becomes one of its sources);
// what is done with the one applied is the caller's — loaded into the player, or saved into the show's subtitles
// folder from its page. Language chips narrow the results already found (a language added searches again); a pasted
// AniList / MyAnimeList / tt-id link is looked up at once; «Save too» also downloads it into the Subtitles folder;
// each source's answer, and a short reason when it failed, under «Sources».
import { h, icon, iconButton, toast, openSheet } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { getSettings } from '../settings';
import type { SubQuery, SubResult, RankedSub } from './search';
import { LANG_NAMES, langSheet, problemChip, saveSubtitle } from './common';

export interface FindOptions { title: string; anilistId?: number; imdbId?: string; season?: number; episode?: number;
  /** A season field too (a series' page). */ askSeason?: boolean; /** Only results the app can open itself (a .zip/.gz or a plain file). */ openableOnly?: boolean;
  /** The video's own name (its release group ranks results), and the show's key (what was applied before is kept by it). */ videoName?: string; showKey?: string | null;
  onPick(r: SubResult, q: SubQuery, close: () => void, files?: { name: string; bytes: Uint8Array }[]): Promise<void>;
  /** A pack result made one of the show's sources. */ onUseForShow?(files: { name: string; bytes: Uint8Array }[], r: SubResult, close: () => void): Promise<void>;
  /** The Subtitles add-on is not there: what «Get it» does besides closing. */ onGetAddon?(): void }

const LAST = 'kt.tmp.subsFind';
const SLOW_MS = 6000;
/** A result's files, fetched and unpacked (an archive's subtitle files, this episode's first). */
export async function fetchResult(r: SubResult, query: SubQuery): Promise<{ name: string; bytes: Uint8Array }[]> {
  const { resolveLink } = await import('./search'); const { request, header } = await import('../http'); const { unpackSubtitle, checkDownload } = await import('../player/subPack');
  const { url, name } = await resolveLink(r, query); const res = await request(url, { binary: true });
  const bytes = Uint8Array.from(atob(res.body), (c) => c.charCodeAt(0));
  // (A site's browser check in place of the file — YIFY's downloads sit behind one —: said as that, with the site to
  // open once, not as «HTTP 403» or an unreadable file.)
  if (res.status >= 400 || bytes[0] === 0x3c || /html/i.test(header(res, 'content-type') ?? '')) {
    const f = await (await import('../siteFault')).siteFault({ ...res, body: new TextDecoder().decode(bytes.subarray(0, 65536)) }, url, `HTTP ${res.status}`, 'picture');
    if (f.code || res.status >= 400) throw Object.assign(f, { message: `${r.site}: ${f.message}` });
  }
  checkDownload(bytes);
  return unpackSubtitle(name ?? `${r.title}.${r.archive ?? 'srt'}`, bytes, query.animeEpisode ?? query.episode);
}
/** The first spoken lines of a subtitle file (styling taken out). */
async function firstLines(f: { name: string; bytes: Uint8Array }, n = 5): Promise<string[]> {
  const S = await import('../player/subs'); const text = S.decodeSubtitle(f.bytes); const fmt = S.sniffFormat(f.name, text); if (fmt === 'unknown') return [];
  return S.parseCues(text, fmt).map((c) => c.text.replace(/\{[^}]*\}/g, '').replace(/<[^>]+>/g, '').replace(/\\N/g, ' ').trim()).filter(Boolean).slice(0, n);
}

export function findSubsSheet(o: FindOptions): void {
  const sh = openSheet(t('subsFind'), t('close')); sh.el.classList.add('subs-find');
  if (!getSettings().addons.includes('subtitles')) {
    sh.body.append(h('p', { class: 'hint' }, t('subsNoSources')), h('button', { type: 'button', class: 'btn filled', onclick: () => { sh.close(); o.onGetAddon?.(); location.hash = '#/settings/addons'; } }, icon('plus'), t('subsGetAddon')));
    return;
  }
  // (The last search on this show, kept for the session.)
  let last: { words?: string; season?: string; ep?: string } = {};
  try { const all = JSON.parse(sessionStorage.getItem(LAST) ?? '{}') as Record<string, typeof last>; last = all[o.showKey ?? o.title] ?? {}; } catch { /* none */ }
  const q = h('input', { type: 'search', class: 'sub-find-q', dir: 'auto', value: last.words ?? o.title, placeholder: t('subsSearchHint'), enterkeyhint: 'search', 'aria-label': t('subsSearchHint') }) as HTMLInputElement;
  const num = (v: string | undefined, ph: string) => h('input', { type: 'text', inputmode: 'numeric', pattern: '[0-9]*', class: 'sub-find-num', value: v ?? '', placeholder: ph, style: { width: '5.5em' }, 'aria-label': ph }) as HTMLInputElement;
  const seIn = o.askSeason ? num(last.season ?? (o.season != null ? String(o.season) : undefined), t('tvSeason')) : null; const epIn = num(last.ep ?? (o.episode != null ? String(o.episode) : undefined), t('subsEpisode'));
  const out = h('div', { class: 'sub-results' }); const status = h('div', { class: 'chips provider-chips sub-find-status', 'aria-live': 'polite' });
  const form = h('form', { class: 'row sub-search', onsubmit: (e: Event) => { e.preventDefault(); void run(); } }, q, ...(seIn ? [seIn] : []), epIn, h('button', { type: 'submit', class: 'btn tonal small' }, icon('search'), t('search')));
  // (Each source: its count, or why it did not answer — folded away under «Sources», opened when none answered.)
  const reasons = h('div', { class: 'sub-find-reasons' }); const sum = h('span', { class: 'src sub-sources-sum' });
  const sources = h('details', { class: 'sub-sources' }, h('summary', null, t('subsSources'), ' ', sum), status, reasons);
  // (The languages: the user's own, a chip to add one, «All languages» last; a chip narrows what was found.)
  let langPick = 'all'; let redraw: (() => void) | null = null; const langRow = h('div', { class: 'chips sub-lang-chips', role: 'group', 'aria-label': t('subsLanguages') });
  const drawLangs = () => {
    const mine = getSettings().subLangs; if (langPick !== 'all' && !mine.includes(langPick)) langPick = 'all';
    const chip = (id: string, label: string) => h('button', { type: 'button', class: 'chip small' + (langPick === id ? ' on' : ''), 'aria-pressed': String(langPick === id), dataset: { lang: id }, onclick: () => { langPick = id; drawLangs(); redraw?.(); } }, label);
    langRow.replaceChildren(...mine.map((l) => chip(l, LANG_NAMES[l] ?? l)), h('button', { type: 'button', class: 'chip small sub-lang-add', onclick: () => langSheet(() => { drawLangs(); void run(); }) }, icon('plus'), t('subsAddLang')), chip('all', t('subsAllLangs')));
  };
  drawLangs();
  sh.body.append(form, langRow, ...(o.openableOnly ? [h('p', { class: 'hint' }, t('subsWholeSeasonHint'))] : []), sources, out);
  // (A pasted link is looked up at once, as on the Subtitles page.)
  let pasted = 0; q.addEventListener('input', () => { window.clearTimeout(pasted); pasted = window.setTimeout(() => void import('./lookup').then((L) => { if (L.parseRef(q.value)) void run(); }), 400); });
  let token = 0; const timers: number[] = [];
  const stopTimers = () => { while (timers.length) window.clearTimeout(timers.pop()); };
  const obs = new MutationObserver(() => { if (!sh.el.isConnected) { token++; stopTimers(); obs.disconnect(); } }); obs.observe(document.body, { childList: true, subtree: true });
  const keep = () => { try { const all = JSON.parse(sessionStorage.getItem(LAST) ?? '{}') as Record<string, typeof last>; all[o.showKey ?? o.title] = { words: q.value.trim(), season: seIn?.value.trim(), ep: epIn.value.trim() }; sessionStorage.setItem(LAST, JSON.stringify(all)); } catch { /* */ } };
  const numOf = (el: HTMLInputElement | null) => { const v = el?.value.trim() ?? ''; if (!v) return undefined; const n = Number(v.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))); return Number.isFinite(n) && n >= 0 ? n : undefined; };
  const retryBtn = () => h('button', { type: 'button', class: 'btn tonal small sub-find-retry', onclick: () => void run() }, icon('refresh'), t('subsTryAgain'));
  const run = async () => {
    const S = await import('./search'); const { lookup, enrich } = await import('./lookup'); const W = await import('./why');
    const my = ++token; stopTimers(); keep(); const words = q.value.trim(); const ep = numOf(epIn); const season = seIn ? numOf(seIn) : o.season;
    status.replaceChildren(); reasons.replaceChildren(); sum.textContent = ''; redraw = null;
    if (!words) { out.replaceChildren(h('p', { class: 'empty small' }, t('subsSearchHint'))); return; }
    out.replaceChildren(h('div', { class: 'center' }, h('div', { class: 'spinner' })));
    let query: SubQuery; let title = words;
    try {
      // (The show's own id while the words are still its title — the right show, not the first by that name.)
      const same = words === o.title; const ref = same && o.anilistId ? `anilist:${o.anilistId}` : same && o.imdbId ? o.imdbId : words;
      const cards = await lookup(ref); if (my !== token) return;
      const best = (await import('./lookup')).bestCard(cards, words, { season, episode: ep });
      if (!best) { out.replaceChildren(h('p', { class: 'empty small' }, t('noResults'))); return; }
      const c = await enrich(best); if (my !== token) return; title = c.title; query = S.queryFor(c, season, ep, getSettings().subLangs); if (same && o.videoName) query.fileName = o.videoName;
    } catch (e) { if (my === token) out.replaceChildren(h('div', { class: 'empty small sub-find-error' }, h('p', null, String((e as Error).message ?? e)), retryBtn())); return; }
    const srcs = await S.subtitleSources(); if (my !== token) return;
    if (!srcs.length) { out.replaceChildren(h('p', { class: 'empty small' }, t('subsNoSources'))); return; }
    const list = h('div', { class: 'sub-list' }); const more = h('div');
    out.replaceChildren(h('p', { class: 'src', dir: 'auto' }, `${title}${ep != null ? ` · ${t('episodeN', { n: ep })}` : o.openableOnly ? ` · ${t('subsWholeSeason')}` : ''}`), list, more);
    // (Each source's wait seen; one still silent after a few seconds said by name.)
    const chips = new Map(srcs.map((a) => [a.id, h('span', { class: 'chip small busy', dataset: { id: a.id } }, h('span', { class: 'spinner tiny' }), a.name)]));
    status.replaceChildren(...chips.values());
    const slow = h('p', { class: 'hint sub-find-slow', hidden: true }); sources.after(slow);
    const tally = () => { const busy = [...chips.values()].filter((c) => c.classList.contains('busy')).length; sum.textContent = `· ${localDigits(srcs.length - busy - failed.length)}/${localDigits(srcs.length)}${failed.length ? ` · ${t('subsSourcesFailed', { n: failed.length })}` : ''}`; };
    timers.push(window.setTimeout(() => { if (my !== token) return; const waiting = srcs.filter((a) => chips.get(a.id)?.classList.contains('busy')); if (waiting.length) { slow.hidden = false; slow.textContent = t('subsWaiting', { name: waiting.map((a) => a.name).join(', ') }); } }, SLOW_MS));
    const applied = o.showKey ? S.appliedFor(o.showKey, season, ep) : undefined;
    let found: SubResult[] = []; let shown = 60; const failed: string[] = []; tally();
    const draw = async () => {
      const pick = langPick; const all = await S.rankForEpisode(found, { langs: pick === 'all' ? getSettings().subLangs : [pick], episode: ep, season, videoName: o.videoName, applied }); if (my !== token) return;
      const rs = pick === 'all' ? all : all.filter((x) => !x.otherLang);
      const rows: HTMLElement[] = []; let otherHead = false;
      for (const x of rs.slice(0, shown)) { if (x.otherLang && !otherHead) { otherHead = true; rows.push(h('h4', { class: 'sub-other-head' }, t('subsOtherLangs'))); } rows.push(row(x, query, ep, season, title)); }
      list.replaceChildren(...rows);
      more.replaceChildren(...(rs.length > shown ? [h('button', { type: 'button', class: 'btn text small sub-more', onclick: () => { shown += 60; void draw(); } }, t('subsMoreResults'))] : []));
      const busy = [...chips.values()].some((c) => c.classList.contains('busy'));
      if (!rs.length && !busy) list.append(h('div', { class: 'empty small' }, h('p', null, failed.length === srcs.length ? t('subsNoneAnswered') : t('noResults')), ...(failed.length ? [retryBtn()] : [])));
    };
    redraw = () => { shown = 60; void draw(); };
    await S.searchSubtitles(query, (a, res) => {
      if (my !== token) return; const chip = chips.get(a.id);
      if (chip) { chip.classList.remove('busy'); chip.querySelector('.spinner')?.remove(); }
      if (res instanceof Error) {
        const why = W.plainWhy(res, a.name);
        failed.push(why); const code = (res as Error & { code?: string }).code;
        if (chip && (code === 'key' || code === 'check')) problemChip(chip, a, res, () => void run());
        else if (chip) { chip.classList.add('failed'); chip.prepend(icon('alert')); chip.title = why; chip.append(h('small', null, ` ${t('subsTryAgain')}`)); chip.onclick = () => void run(); }
        const short = why.split('\n')[0]; reasons.append(h('p', { class: 'sub-find-fail', dir: 'auto' }, short.length > 140 ? `${short.slice(0, 139)}…` : short));
        if (failed.length === srcs.length) sources.open = true;
      } else { found = found.concat(res.filter((r) => !o.openableOnly || !r.archive || /^(zip|gz)$/i.test(r.archive))); chip?.append(h('small', null, ` ${localDigits(res.length)}`)); }
      if (![...chips.values()].some((c) => c.classList.contains('busy'))) slow.hidden = true;
      tally(); void draw();
    });
    if (my === token) { void draw(); void import('./autoOffer').then((m) => m.offerAuto()); }
  };
  const row = (x: RankedSub, query: SubQuery, ep: number | undefined, season: number | undefined, title: string) => {
    const r = x.r; const pv = h('div', { class: 'sub-preview', hidden: true }); let files: { name: string; bytes: Uint8Array }[] | null = null;
    const get = async () => (files ??= await fetchResult(r, query));
    // («Save too»: downloaded into the Subtitles folder as well, and applied all the same.)
    const save = async () => { try { await saveSubtitle(r, query, title); } catch (e) { toast(t('taskFailed', { error: String((e as Error).message ?? e) }), 'error', 5000); } };
    const apply = async (andSave = false) => { if (andSave) void save(); try { const fs = await get(); if (o.showKey) (await import('./search')).rememberApplied(o.showKey, season, ep, r); await o.onPick(r, query, () => sh.close(), fs); } catch (e) { (await import('./why')).loadFailed(e as Error, r.site); } };
    const badges = [h('span', { class: 'lang-badge' }, (r.language ?? '?').toUpperCase()), ...(x.format ? [h('span', { class: 'chip small sub-badge' }, x.format)] : []), ...(r.exact ? [h('span', { class: 'chip small sub-badge exact' }, t('subsExactFile'))] : []), ...(x.pack ? [h('span', { class: 'chip small sub-badge pack' }, t('subsBadgeSeason'))] : []), ...(x.applied ? [h('span', { class: 'chip small sub-badge on' }, t('subsAppliedBefore'))] : [])];
    const preview = async () => {
      if (!pv.hidden) { pv.hidden = true; return; }
      pv.hidden = false; pv.replaceChildren(h('div', { class: 'spinner small' }));
      try {
        const fs = await get(); const first = fs[0]; const lines = first ? await firstLines(first) : [];
        pv.replaceChildren(...(fs.length > 1 ? [h('small', { class: 'src' }, t('subsBadgeFiles', { n: localDigits(fs.length) }))] : []), ...(first ? [h('small', { class: 'src', dir: 'auto' }, t('subsPreviewOf', { name: first.name }))] : []),
          ...(lines.length ? lines.map((l) => h('p', { class: 'sub-line', dir: 'auto' }, l)) : [h('p', { class: 'hint' }, t('subsPreviewEmpty'))]),
          h('div', { class: 'row-actions sub-pv-actions' }, h('button', { type: 'button', class: 'btn filled small sub-apply', onclick: () => void apply() }, icon('check'), t('subsApply')),
            h('button', { type: 'button', class: 'btn tonal small sub-save-too', onclick: () => void apply(true) }, icon('download'), t('subsSaveToo')),
            ...(o.onUseForShow && (x.pack || fs.length > 1) ? [h('button', { type: 'button', class: 'btn tonal small sub-use-show', onclick: async () => { try { await o.onUseForShow!(fs, r, () => sh.close()); } catch (e) { toast(String((e as Error).message ?? e), 'error'); } } }, icon('folder'), t('subsUseForShow'))] : [])));
      } catch (e) { pv.replaceChildren(h('p', { class: 'hint' }, String((e as Error).message ?? e)), retryBtn()); files = null; }
    };
    return h('div', { class: 'sub-result' + (x.applied ? ' applied' : '') + (x.otherLang ? ' other-lang' : '') },
      h('div', { class: 'result-row sub-row' },
        h('button', { type: 'button', class: 'grow sub-row-main', dir: 'auto', onclick: () => void apply() }, h('span', { class: 'sub-badges' }, ...badges), h('span', { class: 'result-title' }, r.title), h('small', { class: 'src' }, [r.site, r.season && r.episode ? `S${localDigits(r.season)}E${localDigits(r.episode)}` : r.episode ? t('episodeN', { n: r.episode }) : '', r.hi ? t('subsHI') : '', r.archive ?? ''].filter(Boolean).join(' · '))),
        iconButton('download', t('subsSaveToo'), () => void apply(true)), iconButton('eye', t('subsPreview'), () => void preview())),
      pv);
  };
  void run();
}
