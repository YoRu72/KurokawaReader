// A profile's anime list: the status tabs with their counts (and the user's own lists after them), a search, a sort and
// a format filter; on a phone cover rows, on a computer a sortable table or a cover grid. One's own entries open the
// entry editor (a sheet on a phone, a dialog on a computer) with an explicit Save; a change that cannot be sent now is
// kept and sent later (anilist.ts saveOrQueue; a deletion: anime/alProfile.ts change).
import { h, icon, openSheet, toast, pickSheet, pickButton, debounce } from '../ui/dom';
import { titleMenu, animeItem } from '../ui/titleMenu';
import { t } from '../i18n';
import { navigate } from '../router';
import * as al from '../anilist';
import * as P from '../anime/alProfile';
import { keep } from '../anime/listCache';
import { netLoad } from './animeNet';
import { cover, bidi, num, statusLabel, fmtDate, type Ctx } from './aniProfileUi';
import { fmtFormat } from './anime';

type Sort = 'updated' | 'title' | 'score' | 'progress' | 'started' | 'finished' | 'type';
const SORTS: Sort[] = ['updated', 'title', 'score', 'progress', 'started'];
const sortName = (s: Sort): string => t(({ updated: 'apSortUpdated', title: 'apColTitle', score: 'apColScore', progress: 'apColProgress', started: 'apColStarted', finished: 'apColFinished', type: 'apColType' } as const)[s]);
const FORMATS = ['TV', 'TV_SHORT', 'MOVIE', 'SPECIAL', 'OVA', 'ONA', 'MUSIC'];
const dnum = (d?: al.AlDate) => (d?.year ? d.year * 10000 + (d.month ?? 0) * 100 + (d.day ?? 0) : 0);
const pref = <T extends string>(k: string, d: T): T => (localStorage.getItem(k) as T | null) ?? d;
const setPref = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* full */ } };
const outOfEl = () => { const o = P.outOf(); return o ? h('small', { dir: 'ltr' }, `/ ${o}`) : null; };

export function listSection(c: Ctx, host: HTMLElement): void {
  const u = c.user; const own = c.me;
  let data: P.PLists | null = null; let tab = c.sub ?? 'CURRENT'; let q = '';
  let sort = pref<Sort>('kt.al.listSort', 'updated'); let desc = localStorage.getItem('kt.al.listAsc') !== '1'; let fmt = '';
  let mode = pref<'table' | 'grid'>('kt.al.listView', 'table');
  const tabs = h('div', { class: 'chips filter-chips apl-tabs', role: 'tablist', 'aria-label': t('apListOf') });
  const search = h('input', { type: 'search', placeholder: t('apSearchList'), 'aria-label': t('apSearchList'), oninput: debounce(() => { q = (search as HTMLInputElement).value.trim().toLowerCase(); draw(); }, 150) }) as HTMLInputElement;
  const sortBtn = h('button', { type: 'button', class: 'btn apl-tool', 'aria-haspopup': 'dialog', onclick: (e: Event) => pickSheet(t('apSortBy', { by: '' }).replace(/[:：]\s*$/, ''), SORTS.map((s) => [s, sortName(s)] as [Sort, string]), sort, (v) => { sort = v; desc = v !== 'title'; setPref('kt.al.listSort', v); draw(); }, t('close'), e) });
  const filtBtn = h('button', { type: 'button', class: 'btn apl-tool', 'aria-haspopup': 'dialog', onclick: (e: Event) => pickSheet(t('apFilter'), [['', t('apAllFormats')] as [string, string], ...FORMATS.map((f) => [f, fmtFormat(f)] as [string, string])], fmt, (v) => { fmt = v; draw(); }, t('close'), e) });
  const viewSw = c.pc ? h('div', { class: 'apl-view-switch', role: 'group' }, ...(['table', 'grid'] as const).map((m) => h('button', { type: 'button', 'data-v': m, 'aria-pressed': String(mode === m), onclick: () => { mode = m; setPref('kt.al.listView', m); draw(); } }, icon(m === 'table' ? 'list' : 'grid'), t(m === 'table' ? 'apTable' : 'apGrid')))) : null;
  const tools = h('div', { class: 'apl-tools' }, h('label', { class: 'apl-search' }, icon('search'), search), sortBtn, filtBtn, viewSw);
  const box = h('div', { class: 'apl-box' });
  const listHost = h('div');
  host.replaceChildren(h('div', { class: 'apl' }, tabs, tools, listHost));
  const counts = (d: P.PLists) => {
    const out: [string, string, number][] = [];
    for (const s of al.AL_STATUSES) { const l = d.lists.find((x) => !x.custom && x.status === s); if (l?.ids.length) out.push([s, statusLabel(s), l.ids.length]); }
    for (const l of d.lists.filter((x) => x.custom)) out.push([`c:${l.name}`, l.name, l.ids.length]);
    return out;
  };
  const drawTabs = (d: P.PLists) => {
    const all = counts(d); if (!all.some((x) => x[0] === tab) && all.length) tab = all[0][0];
    tabs.replaceChildren(...all.map(([k, label, n]) => h('button', { type: 'button', role: 'tab', class: 'chip' + (k === tab ? ' on' : ''), 'aria-selected': String(k === tab), onclick: () => { tab = k; drawTabs(d); draw(); } }, k.startsWith('c:') ? bidi(label) : label, h('span', { class: 'apl-n' }, num(n)))));
  };
  const rows = (): P.PEntry[] => {
    if (!data) return [];
    const l = tab.startsWith('c:') ? data.lists.find((x) => x.custom && `c:${x.name}` === tab) : data.lists.find((x) => !x.custom && x.status === tab);
    let es = (l?.ids ?? []).map((id) => data!.entries[id]).filter(Boolean);
    if (q) es = es.filter((e) => e.media.title.toLowerCase().includes(q));
    if (fmt) es = es.filter((e) => e.media.format === fmt);
    const key: Record<Sort, (e: P.PEntry) => number | string> = { updated: (e) => e.updatedAt, title: (e) => e.media.title.toLowerCase(), score: (e) => e.score, progress: (e) => e.progress, started: (e) => dnum(e.started), finished: (e) => dnum(e.completed), type: (e) => e.media.format ?? '' };
    const k = key[sort]; es.sort((a, b) => { const x = k(a), y = k(b); const r = typeof x === 'string' ? x.localeCompare(y as string) : (x as number) - (y as number); return (desc ? -r : r) || a.media.title.localeCompare(b.media.title); });
    return es;
  };
  const prog = (e: P.PEntry) => `${num(e.progress)} / ${e.media.episodes ? num(e.media.episodes) : '?'}`;
  const pct = (e: P.PEntry) => (e.media.episodes ? Math.min(100, (e.progress / e.media.episodes) * 100) : e.status === 'COMPLETED' ? 100 : 0);
  const edit = (e: P.PEntry) => entryEditor(e, (ne) => { if (!data) return; if (ne) data.entries[ne.id] = ne; else { delete data.entries[e.id]; for (const l of data.lists) l.ids = l.ids.filter((x) => x !== e.id); } if (ne && ne.status !== e.status) { for (const l of data.lists) if (!l.custom) l.ids = l.ids.filter((x) => x !== e.id); let l = data.lists.find((x) => !x.custom && x.status === ne.status); if (!l) { l = { name: ne.status, custom: false, status: ne.status, ids: [] }; data.lists.push(l); } l.ids.unshift(ne.id); } keep(P.listKey(u.id), data); drawTabs(data); draw(); });
  const open = (e: P.PEntry) => navigate(`/anime/${e.media.id}`);
  const editBtn = (e: P.PEntry) => (own ? h('button', { type: 'button', class: 'apl-edit ap-round flat', 'aria-label': t('apEditOf', { title: e.media.title }), onclick: (ev: Event) => { ev.stopPropagation(); edit(e); } }, icon('pencil')) : null);
  const draw = () => {
    sortBtn.replaceChildren(icon('sort'), t('apSortBy', { by: sortName(sort) }));
    filtBtn.replaceChildren(icon('filter'), fmt ? fmtFormat(fmt) : t('apFilter')); filtBtn.classList.toggle('on', !!fmt);
    viewSw?.querySelectorAll<HTMLElement>('[data-v]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === mode)));
    const es = rows();
    if (!es.length) { box.replaceChildren(h('p', { class: 'ap-empty' }, q || fmt ? t('apNoMatches') : t('apListEmpty'))); return; }
    if (!c.pc) {
      box.replaceChildren(h('div', { class: 'apl-rows', role: 'list' }, ...es.map((e) => h('div', { class: 'apl-row', role: 'listitem' },
        titleMenu(h('button', { type: 'button', class: 'apl-open', onclick: () => open(e) }, cover(e.media), h('span', { class: 'apl-txt' }, h('b', null, bidi(e.media.title)), h('small', null, e.media.format ? fmtFormat(e.media.format) : '', ' · ', h('bdi', { dir: 'ltr' }, prog(e))), h('span', { class: 'ap-prog' }, h('i', { style: { width: `${pct(e)}%` } }))),
          h('span', { class: 'apl-score' }, h('b', null, P.fmtScore(e.score)), outOfEl())), animeItem(e.media)), editBtn(e)))));
      return;
    }
    if (mode === 'grid') {
      box.replaceChildren(h('div', { class: 'apl-grid', role: 'list' }, ...es.map((e) => h('div', { class: 'apl-cell', role: 'listitem' }, titleMenu(h('button', { type: 'button', class: 'apl-open', onclick: () => open(e) }, cover(e.media), h('b', null, bidi(e.media.title)), h('span', { class: 'apl-meta' }, h('small', null, prog(e)), h('b', null, P.fmtScore(e.score)))), animeItem(e.media)), editBtn(e)))));
      return;
    }
    const col = (s: Sort, label: string, cls = '') => h('th', { scope: 'col', class: cls, 'aria-sort': sort === s ? (desc ? 'descending' : 'ascending') : 'none' }, h('button', { type: 'button', onclick: () => { if (sort === s) desc = !desc; else { sort = s; desc = s !== 'title'; } setPref('kt.al.listSort', sort); setPref('kt.al.listAsc', desc ? '0' : '1'); draw(); } }, label, sort === s ? icon(desc ? 'arrowDown' : 'arrowUp') : null));
    box.replaceChildren(h('table', { class: 'apl-table' }, h('thead', null, h('tr', null, col('title', t('apColTitle'), 'ti'), col('score', t('apColScore')), col('progress', t('apColProgress')), col('type', t('apColType')), col('started', t('apColStarted')), col('finished', t('apColFinished')), own ? h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, t('apEdit'))) : null)),
      h('tbody', null, ...es.map((e) => h('tr', null, h('td', { class: 'ti' }, titleMenu(h('button', { type: 'button', class: 'apl-open', onclick: () => open(e) }, cover(e.media), bidi(e.media.title)), animeItem(e.media))), h('td', null, P.fmtScore(e.score)), h('td', null, prog(e)), h('td', null, e.media.format ? fmtFormat(e.media.format) : ''), h('td', { dir: 'ltr' }, fmtDate(e.started) || '—'), h('td', { dir: 'ltr' }, fmtDate(e.completed) || '—'), own ? h('td', null, editBtn(e)) : null)))));
  };
  netLoad<P.PLists>({ host: listHost, signal: c.signal, key: P.listKey(u.id), ask: (net) => P.userList(u.id, net), show: (d, b) => { data = d; b.replaceChildren(box); drawTabs(d); draw(); } });
}

/* ---------------------------------------------------------------- the entry editor */
const stepper = (label: string, input: HTMLInputElement, after?: HTMLElement | null) => {
  const step = (d: number) => { const st = Number(input.step) || 1; const v = Math.round((Number(input.value || 0) + d * st) * 10) / 10; input.value = String(Math.max(Number(input.min || 0), input.max ? Math.min(Number(input.max), v) : v)); input.dispatchEvent(new Event('input')); };
  return h('div', { class: 'ape-step' }, h('button', { type: 'button', class: 'ap-round flat', 'aria-label': `${label}: ${t('apLess')}`, onclick: () => step(-1) }, icon('minus')), h('label', { class: 'ape-val' }, input, after ?? null), h('button', { type: 'button', class: 'ap-round flat', 'aria-label': `${label}: ${t('apMoreOne')}`, onclick: () => step(1) }, icon('plus')));
};
const row = (label: string, id: string, ctl: HTMLElement, cls = '') => h('div', { class: `ape-row ${cls}` }, h('label', { class: 'ape-l', for: id }, label), ctl);
const toDate = (s: string): al.AlDate => { const [y, m, d] = s.split('-').map(Number); return s ? { year: y, month: m, day: d } : { year: null, month: null, day: null }; };
const sw = (id: string, on: boolean) => { const i = h('input', { type: 'checkbox', role: 'switch', id, checked: on }) as HTMLInputElement; return { i, el: h('label', { class: 'switch' }, i, h('i')) }; };
/** One's own entry: status, score, progress, rewatches, dates, notes, private and hidden — Delete / Cancel / Save. */
export function entryEditor(e: P.PEntry, done: (ne: P.PEntry | null) => void): void {
  const f = P.myFormat(); const max = al.scoreMax(f);
  let status = e.status;
  const sh = openSheet(t('apEditEntry'), t('close'));
  sh.el.classList.add('ape');
  sh.el.querySelector('.sheet-head h3')?.append(h('small', { class: 'ape-sub' }, bidi(e.media.title)));
  const num0 = (id: string, v: number, mx: number | null, step = 1) => h('input', { type: 'number', id, inputmode: step < 1 ? 'decimal' : 'numeric', min: '0', ...(mx !== null ? { max: String(mx) } : {}), step: String(step), value: String(v), dir: 'ltr' }) as HTMLInputElement;
  const score = num0('ape-score', e.score, max, al.scoreStep(f)); if (f === 'POINT_10_DECIMAL') score.value = e.score.toFixed(1); const progress = num0('ape-prog', e.progress, e.media.episodes ?? null); const rep = num0('ape-rep', e.repeat, null);
  const start = h('input', { type: 'date', id: 'ape-start', value: fmtDate(e.started).length === 10 ? fmtDate(e.started) : '', dir: 'ltr' }) as HTMLInputElement;
  const end = h('input', { type: 'date', id: 'ape-end', value: fmtDate(e.completed).length === 10 ? fmtDate(e.completed) : '', dir: 'ltr' }) as HTMLInputElement;
  const notes = h('textarea', { id: 'ape-notes', rows: 2, dir: 'auto' }, e.notes) as HTMLTextAreaElement;
  const priv = sw('ape-priv', e.private); const hide = sw('ape-hide', e.hidden);
  const stat = pickButton(t('apStatus'), al.AL_STATUSES.map((s) => [s, statusLabel(s)] as [al.AlStatus, string]), status, (v) => { status = v; if (v === 'COMPLETED' && e.media.episodes) progress.value = String(e.media.episodes); if (v === 'COMPLETED' && !end.value) end.value = new Date().toISOString().slice(0, 10); if (v === 'CURRENT' && !start.value) start.value = new Date().toISOString().slice(0, 10); }, t('close'));
  stat.id = 'ape-status';
  const out = P.outOf(f);
  const left = [row(t('apStatus'), 'ape-status', stat), row(t('apColScore'), 'ape-score', stepper(t('apColScore'), score, out ? h('small', { dir: 'ltr' }, `/ ${out}`) : null)), row(t('apColProgress'), 'ape-prog', stepper(t('apColProgress'), progress, e.media.episodes ? h('small', null, t('apOfN', { n: e.media.episodes })) : null)), row(t('apRewatches'), 'ape-rep', stepper(t('apRewatches'), rep))];
  const right = [row(t('apStartDate'), 'ape-start', start), row(t('apFinishDate'), 'ape-end', end), row(t('apPrivate'), 'ape-priv', priv.el, 'sw'), row(t('apHideStatus'), 'ape-hide', hide.el, 'sw')];
  sh.body.append(h('div', { class: 'ape-form' }, h('div', { class: 'ape-col' }, ...left), h('div', { class: 'ape-col' }, ...right), row(t('apNotes'), 'ape-notes', notes, 'wide')));
  const save = async () => {
    const want: al.AlEntry = { id: e.id, status, score: Math.max(0, Math.min(max, Number(score.value) || 0)), progress: Math.max(0, Math.round(Number(progress.value) || 0)), startedAt: toDate(start.value), completedAt: toDate(end.value), repeat: Math.max(0, Math.round(Number(rep.value) || 0)), notes: notes.value, private: priv.i.checked, hiddenFromStatusLists: hide.i.checked };
    const was: al.AlEntry = { id: e.id, status: e.status, score: e.score, progress: e.progress, startedAt: e.started, completedAt: e.completed, repeat: e.repeat, notes: e.notes, private: e.private, hiddenFromStatusLists: e.hidden };
    try {
      // (The list may be the kept one: AniList's own entry is read first, and only what was changed here put on it.)
      const r = await al.saveOverKept(e.media.id, want, was); sh.close();
      toast(r.sent ? t('apSaved') : t('apKeptForLater'));
      done({ ...e, status: r.entry.status, score: r.entry.score, progress: r.entry.progress, started: r.entry.startedAt, completed: r.entry.completedAt, repeat: want.repeat!, notes: want.notes!, private: want.private!, hidden: want.hiddenFromStatusLists!, updatedAt: Math.floor(Date.now() / 1000) });
    } catch (err) { toast(String((err as Error)?.message ?? err), 'error', 5000); }
  };
  const del = () => {
    const ask = openSheet(t('apDeleteAsk'), t('close'), { stack: true }); ask.body.append(h('p', { class: 'ap-sheet-txt' }, bidi(e.media.title)));
    ask.actions.append(h('div', { class: 'ap-two' }, h('button', { type: 'button', class: 'btn', onclick: () => ask.close() }, t('apCancel')), h('button', { type: 'button', class: 'btn danger', onclick: () => { ask.close(); void P.change({ k: 'delete', entryId: e.id }).then((r) => { sh.close(); void import('../anime/myLibrary').then((L) => { if (r.sent) L.noteRemoved(e.media.id); else L.take(e.media.id, true); }); toast(r.sent ? t('apDeleted') : t('apKeptForLater')); done(null); }, (err) => toast(String((err as Error)?.message ?? err), 'error')); } }, icon('trash'), t('apDelete'))));
  };
  sh.actions.append(h('div', { class: 'ap-three' }, h('button', { type: 'button', class: 'btn danger ape-del', onclick: del }, icon('trash'), t('apDelete')), h('button', { type: 'button', class: 'btn', onclick: () => sh.close() }, t('apCancel')), h('button', { type: 'button', class: 'btn ap-follow ape-save', onclick: () => void save() }, t('apSave'))));
}
