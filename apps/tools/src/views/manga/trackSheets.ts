// The two sheets of tracking by hand beside the entry itself (workSheets.ts trackSheet): which entry of AniList a manga is —
// the one found for it, or another he looks for —, and his whole list brought into the library, looked at first. AniList
// is asked for the works without the account; his list is read when the second one is opened, and at no other time.
import { t } from '../../i18n';
import { AL_STATUSES, type AlStatus } from '../../anilist';
import { h, icon, iconButton, toast } from '../../ui/dom';
import { offerUndo } from '../../ui/undo';
import { aboutOf, mangaByIds, searchManga, type AlMangaItem } from '../../manga/alManga';
import { visible } from '../../manga/policy';
import { bringList, lookAtList, track, trackedId, type ListLook } from '../../manga/sync';
import { normTitle } from '../../manga/titles';
import type { Work } from '../../manga/types';
import { WorkPool } from '../../manga/works';
import { facts, kindOf, titleOf } from './ui';
import { sheet, statusName, trackSheet, type LibraryAsk } from './workSheets';
import { nChapters, num, stateBlock, styles, switchRow, workArt } from './workUi';

interface Found { id: number; w: Work; x: AlMangaItem }
const found = (l: readonly AlMangaItem[]): Found[] => l.flatMap((x) => { const w = new WorkPool().add(x.facts).get(x.facts.at); return w ? [{ id: x.id, w, x }] : []; });
const wait = (): HTMLElement => h('div', { class: 'mw-picks-wait', role: 'status', 'aria-label': t('loading') }, h('span', { class: 'spinner' }));

/* ---------- which entry it is ---------- */
export function pickSheet(o: LibraryAsk): void {
  styles(); const stop = new AbortController(), names = new Set(o.work.titles.map((x) => normTitle(x.text))); const latin = o.work.titles.find((x) => /^[\x20-\x7e\u2018\u2019]+$/.test(x.text))?.text ?? o.title; let chosen = trackedId(o.work) ?? o.work.ids.al, list: Found[] | null = null, failed = false, turn = 0;
  const sh = sheet(t('mwPick'), o.title, { onClose: () => stop.abort() }), rows = h('div', { class: 'mw-picks', role: 'radiogroup', 'aria-label': t('mwPick') });
  const input = h('input', { type: 'search', class: 'input', dir: 'auto', /* (AniList hardly knows the Arabic names the page may show.) */ value: latin, 'aria-label': t('mwPickFind'), placeholder: t('mwPickFind'), enterkeyhint: 'search', autocomplete: 'off' }) as HTMLInputElement;
  const go = h('button', { type: 'button', class: 'btn primary mw-wide', 'data-act': 'pick', onclick: () => { const x = list?.find((y) => y.id === chosen); if (!x) return; track(o.work, x.id, aboutOf(x.x.facts, titleOf(x.w))); o.changed(); trackSheet(o); } }, icon('check'), t('mwTrack')) as HTMLButtonElement;
  const draw = (): void => {
    go.disabled = !list?.some((x) => x.id === chosen);
    rows.replaceChildren(...(!list ? [wait()] : !list.length ? [stateBlock(failed ? 'alert' : 'search', t(failed ? 'mgsAlNoAnswer' : 'mgsNone'), null, failed ? h('button', { type: 'button', class: 'btn tonal', onclick: () => void look() }, icon('refresh'), t('retry')) : null)]
      : list.map(({ id, w }) => h('button', { type: 'button', class: 'mw-pick', role: 'radio', 'aria-checked': String(id === chosen), 'data-id': String(id), onclick: () => { chosen = id; draw(); rows.querySelector<HTMLElement>(`[data-id="${id}"]`)?.focus({ preventScroll: true }); } },
        workArt(w, 'mw-pick-art'), h('span', { class: 'grow mw-two' }, h('b', { dir: 'auto' }, titleOf(w)), h('small', { dir: 'auto' }, facts(kindOf(w), w.year && num(w.year), w.chapters && nChapters(w.chapters))), w.authors[0] ? h('small', { dir: 'auto' }, w.authors[0]) : null), h('span', { class: 'mw-pick-on', 'aria-hidden': 'true' }, icon('check'))))));
  };
  const look = async (): Promise<void> => {
    const n = ++turn, q = input.value.trim(), net = { signal: stop.signal }; list = null; failed = false; draw();
    try {
      const [own, more] = await Promise.all([chosen ? mangaByIds([chosen], net) : [], q ? searchManga({ q, adult: true, perPage: 20 }, net).then((x) => x.items) : []]); if (n !== turn || stop.signal.aborted) return;
      // (What the page of this very manga is may be named here too; of the others, what may be shown.)
      const l = [...visible(own, 'library', (x) => x.facts), ...visible(more, 'browse', (x) => x.facts)]; list = found(l.filter((x, i) => l.findIndex((y) => y.id === x.id) === i));
      chosen ??= list.find((x) => x.w.titles.some((y) => names.has(normTitle(y.text))))?.id;
    } catch { if (n !== turn || stop.signal.aborted) return; list = []; failed = true; } draw();
  };
  sh.body.append(h('form', { class: 'mw-newcat mw-pick-find', role: 'search', onsubmit: (e: Event) => { e.preventDefault(); input.blur(); void look(); } }, input, iconButton('search', t('search'), () => { input.blur(); void look(); })), rows); sh.actions.append(go); void look();
}

/* ---------- his whole list ---------- */
const SHOWN = 24;
export function listSheet(): void {
  styles(); const stop = new AbortController(); let got: ListLook | null = null, all: Found[] = [], read = false, failed = false, busy = false; const out = new Set<AlStatus>();
  const sh = sheet(t('mgsAlBring'), '', { onClose: () => stop.abort() }), box = h('div', { class: 'mw-lib mw-bring' }); sh.body.append(box);
  const taken = (): Found[] => all.filter((x) => x.x.entry && !out.has(x.x.entry.status)), isNew = (x: Found): boolean => !got!.held.has(x.id);
  const bring = (): void => {
    if (busy) return; busy = true; draw();
    // (One write, but of the whole library: the button has said so before it begins.)
    window.setTimeout(() => {
      const r = bringList(taken().map((x) => x.x), { read, held: got!.held }); busy = false; if (!r) { draw(); toast(t('mbkRoom'), 'error', 5000); return; }
      sh.close(); window.dispatchEvent(new Event('kt-manga-brought')); offerUndo(r.n ? t('mgsAlDone', { n: num(r.n) }) : t('mwDidRead', { n: num(r.read) }), r.undo);
    }, 30);
  };
  const draw = (): void => {
    if (!sh.el.isConnected) return; if (!got) { box.replaceChildren(failed ? stateBlock('alert', t('mgsAlNoAnswer'), null, h('button', { type: 'button', class: 'btn tonal', onclick: () => void look() }, icon('refresh'), t('retry'))) : wait()); sh.actions.replaceChildren(); return; }
    if (!all.length) { box.replaceChildren(stateBlock('list', t('mgsAlEmpty'), got.out ? t('mgsAlOut', { n: num(got.out) }) : null)); sh.actions.replaceChildren(); return; }
    const l = taken(), fresh = l.filter(isNew), had = l.length - fresh.length, y = sh.body.scrollTop;
    box.replaceChildren(...[
      h('div', { class: 'mw-chips' }, ...AL_STATUSES.map((s) => [s, all.filter((x) => x.x.entry?.status === s).length] as const).filter(([, n]) => n).map(([s, n]) => h('button', { type: 'button', class: 'chip', 'data-status': s, 'aria-pressed': String(!out.has(s)), onclick: () => { if (out.has(s)) out.delete(s); else out.add(s); draw(); } }, `${statusName(s)} · ${num(n)}`))),
      switchRow(t('mgsAlMark'), null, read, (on) => { read = on; draw(); }, 'mw-bring-read'),
      had || got.out ? h('p', { class: 'mw-dim' }, [had ? t('mgsAlHeld', { n: num(had) }) : '', got.out ? t('mgsAlOut', { n: num(got.out) }) : ''].filter(Boolean).join(' · ')) : null,
      fresh.length ? h('div', { class: 'mw-picks' }, ...fresh.slice(0, SHOWN).map(({ w, x }) => h('div', { class: 'mw-pick' }, workArt(w, 'mw-pick-art'), h('span', { class: 'grow mw-two' }, h('b', { dir: 'auto' }, titleOf(w)), h('small', { dir: 'auto' }, facts(statusName(x.entry!.status), !!x.entry!.progress && nChapters(x.entry!.progress))))))) : null,
      fresh.length > SHOWN ? h('p', { class: 'mw-dim' }, t('ntMore', { n: num(fresh.length - SHOWN) })) : null].filter((x): x is HTMLElement => !!x));
    sh.actions.replaceChildren(h('button', { type: 'button', class: 'btn primary mw-wide', 'data-act': 'bring', disabled: busy || !(fresh.length || (read && l.length)), onclick: bring }, busy ? h('span', { class: 'spinner' }) : icon('import'), fresh.length ? `${t('mbkGo')} (${num(fresh.length)})` : t('mgsAlMark'))); sh.body.scrollTop = y;
  };
  const look = async (): Promise<void> => { failed = false; draw(); try { const x = await lookAtList({ signal: stop.signal }); if (stop.signal.aborted) return; all = found(x.items); got = x; } catch { failed = true; } draw(); };
  void look();
}
