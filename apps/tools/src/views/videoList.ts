// The videos of a list or a channel to tick from: picture, number, name, length; its parts (Videos, Shorts, Live), a search,
// the order, a range, «Only new ones» by the archive of what was downloaded. Thousands of rows stay fluid: only those near
// the screen are in the page (ui/vgrid.ts), and a long channel is read a piece at a time, as the list is scrolled. What is
// ticked is a rule, not a row by row note (video/listPick.ts), so pieces not read yet follow it.
import { h, icon, iconButton, openSheet, toast } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { offerUndo } from '../ui/undo';
import { vgrid, whenNearEnd, type VGridEl } from '../ui/vgrid';
import { archiveMap, forget, remark, type Got } from '../video/archive';
import { videoKey, youtubeId } from '../video/archiveKey';
import { chosen, free, freshState, needsRest, nextPiece, setAll, setRange, setTicked, shown, ticked, type PickState, type Row } from '../video/listPick';
import { FIRST_ITEMS, pageInfo, type ListEntry, type PlaylistInfo } from '../video/ytdlp';
import { clock } from '../downloads/videoCut';
import { dayWords, tick, videosPlus } from './videoBits';

interface Tab { key: string; title: string; url: string; whole: boolean; rows: Row[]; ids: Set<string>; more: boolean; total?: number; state: PickState; reading: Promise<boolean> | null; failed: boolean }
export interface VideoList {
  el: HTMLElement;
  /** Its heading (picture, name, how many) and its parts. */
  head(): HTMLElement;
  /** The videos ticked, and about how long they are together. */
  picked(): Row[]; seconds(): number; first(): Row | undefined;
  /** The list's own name (a channel's part has its own), and the channel's. */
  name(): string; channel(): string | undefined; youtube(): boolean;
  /** The pieces a rule needs and that are not read yet, read now; false when one could not be. */
  complete(): Promise<boolean>; unread(): boolean;
  /** Redraws the rows on screen (what is downloaded changed). */
  refresh(): void; stop(): void;
}
const tabName = (key: string, title: string): string => (key === 'videos' ? t('vTabVideos') : key === 'shorts' ? t('vTabShorts') : key === 'live' ? t('vTabLive') : title.split(' - ').pop() || title);

export function videoList(info: PlaylistInfo, src: { url: string; jar: string }, onChange: () => void): VideoList {
  let got = new Map<string, Got>(); let keys: ReadonlySet<string> = new Set(); const ac = new AbortController();
  const rowsFrom = (tab: Pick<Tab, 'key' | 'rows' | 'ids'>, xs: ListEntry[]): void => { for (const e of xs) { if (!e.url && !e.gone) continue; const no = e.n ?? tab.rows.length + 1; const row = `${tab.key}:${no}`; if (tab.ids.has(row)) continue; tab.ids.add(row); tab.rows.push({ ...e, no, row, key: videoKey(e.url || row, e.id, e.site, e.item) }); } };
  const tabs: Tab[] = (info.tabs?.length ? info.tabs : [{ key: '', title: info.title, count: info.count, url: undefined }]).map((x) => {
    const xs = info.entries.filter((e) => (e.tab ?? '') === x.key || !info.tabs?.length); const tb: Tab = { key: x.key, title: x.title, url: x.url ?? src.url, whole: !x.url, rows: [], ids: new Set(), more: false, total: info.tabs?.length ? undefined : info.total, state: freshState(false), reading: null, failed: false };
    rowsFrom(tb, xs); tb.more = !!info.more && xs.length >= FIRST_ITEMS && !(tb.total && tb.total <= xs.length); return tb;
  }).filter((x) => x.rows.length);
  if (!tabs.length) tabs.push({ key: '', title: info.title, url: src.url, whole: true, rows: [], ids: new Set(), more: false, state: freshState(false), reading: null, failed: false });
  let tab = tabs[0]; let last: number | null = null; let view: Row[] = [];

  const read = (tb: Tab): Promise<boolean> => {
    if (tb.reading) return tb.reading; if (!tb.more) return Promise.resolve(true); tb.failed = false; const have = tb.rows[tb.rows.length - 1]?.no ?? 0; const [a, b] = nextPiece(have);
    tb.reading = pageInfo(tb.url, true, { ...(src.jar ? { cookieJar: src.jar } : {}), range: [a, b], signal: ac.signal }).then((i) => {
      const xs = i.kind === 'playlist' ? i.entries.filter((e) => !info.tabs?.length || !e.tab || e.tab === tb.key) : []; const before = tb.rows.length; rowsFrom(tb, xs.map((e, k) => ({ ...e, n: e.n ?? a + k }))); tb.more = xs.length >= b - a + 1 && tb.rows.length > before; return true;
    }, () => { tb.failed = true; return false; }).finally(() => { tb.reading = null; if (tb === tab) paint(); onChange(); });
    if (tb === tab) foot(); return tb.reading;
  };

  /* ---- the rows ---- */
  const card = (r: Row): HTMLElement => {
    const on = ticked(r, tab.state, keys); const had = got.get(r.key); const day = dayWords(r.date);
    return h('div', { class: `vp-item${on ? ' on' : ''}${had && !on ? ' had' : ''}${r.gone ? ' gone' : ''}`, 'data-key': `${r.row}` },
      h('button', { type: 'button', class: 'vp-item-main', role: 'checkbox', 'aria-checked': String(on), disabled: !!r.gone || !!r.soon, 'data-k': `row:${r.row}`, onclick: (e: MouseEvent) => {
        const at = view.indexOf(r); const want = !ticked(r, tab.state, keys);
        // (Shift on a computer: everything from the last one tapped to this one, the same way.)
        setTicked(e.shiftKey && last !== null ? view.slice(Math.min(last, at), Math.max(last, at) + 1).filter((x) => x === r || free(x, tab.state, keys)) : [r], want, tab.state, keys); last = at; paint(); onChange();
      } }, tick(), h('span', { class: 'vp-item-no' }, localDigits(r.no)),
      h('span', { class: 'vp-item-pic' }, r.thumb ? h('img', { src: r.thumb, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer', onerror: (e: Event) => { (e.target as HTMLElement).remove(); } }) : null, icon('film'), r.live ? h('small', { class: 'live' }, t('videoLive')) : r.soon ? h('small', null, t('vsSoon')) : r.duration ? h('small', { dir: 'ltr' }, localDigits(clock(Math.round(r.duration)))) : null),
      h('span', { class: 'vp-item-text' }, h('b', { dir: 'auto' }, r.title || r.url), r.gone ? h('small', null, t('vpGone')) : day && !had ? h('small', null, day) : null)),
      had ? h('button', { type: 'button', class: 'vp-had', title: had.at ? t('vpGotOn', { d: dayWords(had.at) }) : t('vpUnmark'), 'aria-label': `${t('vpHad')}. ${t('vpUnmark')}`, onclick: () => void unmark(r, had) }, icon('check'), h('span', null, t('vpHad'))) : null);
  };
  const recount = (m: Map<string, Got>) => { got = m; keys = new Set(m.keys()); };
  const unmark = async (r: Row, g: Got) => {
    const m = new Map(got); m.delete(r.key); recount(m); paint(); onChange(); await forget([r.key]);
    offerUndo(t('vpUnmarked'), () => { void remark([g]); recount(new Map(got).set(g.key, g)); paint(); onChange(); }, () => { void forget([r.key]); const n = new Map(got); n.delete(r.key); recount(n); paint(); onChange(); });
  };
  const grid: VGridEl<Row> = vgrid<Row>([], { cls: 'vp-items', card, estimate: 72, overscan: 6 });
  const none = h('p', { class: 'vp-note vp-empty', hidden: true }); const footEl = h('div', { class: 'vp-foot', role: 'status' }); const near = whenNearEnd(footEl, () => { if (tab.more && !tab.failed) void read(tab); });

  /* ---- the bar above them ---- */
  const field = h('input', { type: 'search', class: 'field', dir: 'auto', placeholder: t('vpSearchIn'), 'aria-label': t('vpSearchIn'), 'data-k': 'listsearch', oninput: () => { tab.state.q = field.value; last = null; paint(); } }) as HTMLInputElement;
  const order = iconButton('sort', t('vpLastFirst'), () => { tab.state.newest = !tab.state.newest; last = null; paint(); }) as HTMLButtonElement;
  const allBtn = h('button', { type: 'button', class: 'vp-all', role: 'checkbox', 'data-k': 'all', onclick: () => { const sel = shown(tab.rows, tab.state).filter((r) => free(r, tab.state, keys)); setAll(!sel.length || !sel.every((r) => ticked(r, tab.state, keys)), tab.rows, tab.state, keys); paint(); onChange(); } }, tick(), h('span', { class: 'vp-count' })) as HTMLButtonElement;
  const rangeBtn = h('button', { type: 'button', class: 'vp-chip', 'data-k': 'range', onclick: () => rangeSheet() }, h('span', null, t('vpFromTo'))) as HTMLButtonElement;
  const newBtn = h('button', { type: 'button', class: 'vp-chip', 'data-k': 'onlynew', onclick: () => { tab.state.onlyNew = !tab.state.onlyNew; paint(); onChange(); } }, icon('star'), h('span', null, t('vpOnlyNew'))) as HTMLButtonElement;
  const menuBtn = iconButton('more', t('more'), () => { const m = openSheet(t('vpDownloads'), t('close'), { stack: true }); m.body.append(h('p', { class: 'vp-note' }, t('vpForgetAllHint'))); m.actions.append(h('button', { type: 'button', class: 'btn tonal danger', onclick: () => { m.close(); const all = [...got.values()]; void forget(); recount(new Map()); paint(); onChange(); offerUndo(t('vpForgotAll'), () => { void remark(all); recount(new Map(all.map((g) => [g.key, g]))); paint(); onChange(); }); } }, icon('trash'), t('vpForgetAll'))); });
  const bar = h('div', { class: 'vp-listbar' }, h('div', { class: 'vp-find' }, h('div', { class: 'vp-findbox' }, icon('search'), field), order, menuBtn), h('div', { class: 'vp-tools' }, allBtn, rangeBtn, newBtn));
  function rangeSheet(): void {
    const sh = openSheet(t('vpFromTo'), t('close'), { stack: true }); const s = tab.state.rule; const num = (v: number, l: string) => h('input', { type: 'text', class: 'field', inputmode: 'numeric', dir: 'ltr', value: v ? String(v) : '', 'aria-label': l }) as HTMLInputElement;
    const a = num(s.base === 'range' ? s.from : 1, t('videoPartFrom')); const b = num(s.base === 'range' ? s.to : tab.rows.length, t('videoPartTo')); const val = (x: HTMLInputElement) => Number(x.value.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[^\d]/g, ''));
    const ok = () => { if (!val(a) || !val(b)) { (val(a) ? b : a).focus(); return; } setRange(val(a), val(b), tab.state); if (tab.state.q) { tab.state.q = ''; field.value = ''; } sh.close(); paint(); onChange(); };
    sh.body.append(h('form', { class: 'vp-range', onsubmit: (e: Event) => { e.preventDefault(); ok(); } }, h('label', null, h('span', { class: 'label' }, t('videoPartFrom')), a), h('label', null, h('span', { class: 'label' }, t('videoPartTo')), b), h('button', { type: 'submit', hidden: true })), h('p', { class: 'vp-note' }, t('vpRangeHint')));
    sh.actions.append(h('button', { type: 'button', class: 'btn primary', onclick: ok }, t('vpTickThese'))); requestAnimationFrame(() => a.select());
  }
  function foot(): void {
    const q = !!tab.state.q.trim();
    footEl.replaceChildren(...(tab.reading ? [h('span', { class: 'spinner small' }), h('span', null, t('vpReading', { n: localDigits(tab.rows.length) }))] : tab.failed ? [icon('alert'), h('span', null, t('vpReadFail', { n: localDigits(tab.rows.length) })), h('button', { type: 'button', class: 'btn text small', onclick: () => void read(tab) }, t('vTryAgain'))]
      : tab.more && q ? [h('span', null, t('vpSearchRead', { n: localDigits(tab.rows.length) })), h('button', { type: 'button', class: 'btn text small', onclick: () => void readAll() }, t('vpReadAll'))] : []));
    footEl.hidden = !footEl.childElementCount && !tab.more;
  }
  const readAll = async (): Promise<boolean> => { const tb = tab; while (tb.more) if (!(await read(tb)) || ac.signal.aborted) return false; return true; };
  function paint(): void {
    const s = tab.state; view = shown(tab.rows, s); grid.vg!.set(view, card);
    none.hidden = view.length > 0; none.textContent = s.q.trim() ? t('vpNoHit') : t('vpEmpty');
    const n = chosen(tab.rows, s, keys).length; const open = needsRest(s, tab.rows.length) && tab.more; const total = tab.total ?? tab.rows.length;
    const avail = view.filter((r) => free(r, s, keys)); const on = avail.filter((r) => ticked(r, s, keys)).length; allBtn.setAttribute('aria-checked', on === 0 ? 'false' : on === avail.length ? 'true' : 'mixed'); allBtn.classList.toggle('on', on > 0); allBtn.classList.toggle('some', on > 0 && on < avail.length);
    allBtn.querySelector('.vp-count')!.textContent = t('vpTicked', { n: `${localDigits(n)}${open ? '+' : ''}`, all: `${localDigits(total)}${tab.more && !tab.total ? '+' : ''}` }); allBtn.title = t(on === avail.length && on ? 'vpNone' : 'vpAll');
    const r = s.rule.base === 'range'; rangeBtn.classList.toggle('on', r); rangeBtn.setAttribute('aria-pressed', String(r)); rangeBtn.lastChild!.textContent = r ? `${localDigits(s.rule.from)} – ${localDigits(s.rule.to)}` : t('vpFromTo');
    const any = tab.rows.some((x) => keys.has(x.key)); newBtn.hidden = !any; newBtn.classList.toggle('on', s.onlyNew); newBtn.setAttribute('aria-pressed', String(s.onlyNew)); menuBtn.hidden = !got.size;
    order.classList.toggle('on', s.newest); order.setAttribute('aria-pressed', String(s.newest)); foot(); near.again();
  }
  const el = h('div', { class: 'vp-list' }, bar, none, grid, footEl);
  void archiveMap().then((m) => { recount(m); for (const tb of tabs) if (tb.rows.some((r) => keys.has(r.key))) tb.state.onlyNew = true; paint(); onChange(); }, () => undefined);
  paint();
  const secs = (): number => { const xs = chosen(tab.rows, tab.state, keys); const known = xs.filter((r) => r.duration); const mean = known.length ? known.reduce((n, r) => n + r.duration!, 0) / known.length : 0; return mean * xs.length; };
  return {
    el, picked: () => chosen(tab.rows, tab.state, keys), seconds: secs, first: () => tab.rows.find((r) => ticked(r, tab.state, keys)) ?? tab.rows[0], name: () => tab.title || info.title, channel: () => info.channel,
    youtube: () => tab.rows.some((r) => !!youtubeId(r.url)), unread: () => tab.more && needsRest(tab.state, tab.rows.length), stop: () => ac.abort(), refresh: () => void archiveMap().then((m) => { recount(m); paint(); onChange(); }, () => undefined),
    complete: async () => { const tb = tab; while (tb.more && needsRest(tb.state, tb.rows.length)) { if (!(await read(tb))) { toast(t('vpReadFail', { n: localDigits(tb.rows.length) }), 'error'); return false; } if (ac.signal.aborted) return false; } return true; },
    head: () => { const total = tab.total ?? tab.rows.length; const fresh = tab.rows.filter((r) => keys.has(r.key)).length; const pic = info.thumbnail ?? tab.rows.find((r) => r.thumb)?.thumb;
      return h('div', { class: 'vp-listhead' }, h('div', { class: 'video-card' }, h('span', { class: 'vp-pic stack' }, icon('list'), pic ? h('img', { src: pic, alt: '', referrerpolicy: 'no-referrer', onerror: (e: Event) => { (e.target as HTMLElement).remove(); } }) : null),
        h('div', { class: 'video-text' }, h('b', { dir: 'auto' }, info.title || src.url), h('small', { class: 'src', dir: 'auto' }, [info.channel && info.channel !== info.title ? info.channel : '', videosPlus(total, tab.more && !tab.total), fresh ? t('vpHadN', { n: localDigits(fresh) }) : ''].filter(Boolean).join(' · ')))),
        tabs.length > 1 ? h('div', { class: 'segmented video-tabs', role: 'group', 'aria-label': t('vcPlaylist') }, ...tabs.map((x) => h('button', { type: 'button', 'aria-pressed': String(x === tab), 'data-k': `tab:${x.key}`, onclick: () => { tab = x; last = null; field.value = x.state.q; paint(); onChange(); } }, tabName(x.key, x.title), h('small', null, `${localDigits(x.rows.length)}${x.more ? '+' : ''}`)))) : null); },
  };
}
