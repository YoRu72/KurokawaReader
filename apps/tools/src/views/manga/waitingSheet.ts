// «Waiting for you»: the sites that want to see that their reader is a person, each once with how many sources its pass
// opens, and the way through all of them in one go («2 of 3 · Skip · Stop»). Every page opens from the reader's tap and
// is theirs to pass; the order and what goes on afterwards: manga/passes.ts.
import { h, icon, openSheet, patchKids } from '../../ui/dom';
import { t } from '../../i18n';
import { mangaEngine, MANGA_WAITING, type EngineSource, type EngineWaiting, type PageWords } from '../../manga/engine';
import { langTag, UNKNOWN } from '../../manga/lang';
import { waitingSites, walkAll, type StepState, type WaitingSite, type Walk, type WalkView } from '../../manga/passes';
import { itemsShown, sourcesAllowed } from '../../manga/policy';
import { mangaPrefs } from '../../manga/prefs';
import { faultBlock, iso, num, some, styles, waitBlock } from './extUi';

type Site = WaitingSite<EngineSource>;
/** The sites that wait for sources the reader has, may see and has not switched off. */
export function sitesWaiting(list: readonly EngineWaiting[], sources: readonly EngineSource[]): Site[] {
  if (!list.length) return []; const off = new Set(mangaPrefs().off); return waitingSites(list, sourcesAllowed(sources).filter((s) => s.supported && !off.has(s.id)));
}

/** «Opens 14 sources · 9 languages»; one alone is called by its name. */
function opensText(s: Site): string {
  if (s.opens.length === 1) return iso(s.opens[0].name);
  const langs = new Set(s.opens.map((x) => langTag(x.lang)).filter((l) => l !== UNKNOWN).map((l) => l.split('-')[0])).size;
  return [t('mangaPassOpens', { n: num(s.opens.length) }), ...(langs > 1 ? [t('mangaLangsN', { n: num(langs) })] : [])].map(iso).join(' · ');
}
function stateText(s: Site, state: StepState | undefined): string {
  if (state === 'passed') return s.opens.length === 1 ? t('mangaPassOpen1') : t('mangaPassOpenN', { n: num(s.opens.length) });
  if (state === 'refused') return t('mangaSiteNo');
  if (state === 'rests' || s.rest) return t('mangaSiteRestNote');
  if (state === 'skipped') return t('mangaPassSkipped');
  return state === 'silent' ? t('mangaLookNoAnswer', { host: iso(s.host) }) : opensText(s);
}
const MARK: Partial<Record<StepState, string>> = { passed: 'check', refused: 'lock', rests: 'lock', silent: 'alert' };

export function waitingSheet(sources: () => readonly EngineSource[]): void {
  styles(); const engine = mangaEngine(); if (!engine) return;
  // (Chapters that wait for one of these sites go on after its pass: the queue has to be there to hear of it.)
  void import('../../manga/jobs').catch(() => undefined);
  // (Rows keep their places while the sheet is open: what has been passed stays there with a check.)
  let rows: Site[] = [], ready = false, fault = false, gone = false, walk: Walk<EngineSource> | null = null, view: WalkView<EngineSource> | null = null; const states = new Map<string, StepState>();
  const sh = openSheet(t('mangaWait'), t('close'), { onClose: () => { gone = true; window.removeEventListener(MANGA_WAITING, read); walk?.stop(); } }); sh.el.classList.add('mx-sheet', 'mx-waits');
  const top = h('div', { class: 'mx-passtop' }), list = h('div', { class: 'mx-rows' }); sh.body.append(top, list);

  const words = (s: Site, n: number, of: number): PageWords => {
    const last = view?.steps[n - 2]; const been = last && (last.state === 'passed' || last.state === 'asking') ? last.site : null;
    return { line: t('mangaSiteLine', { site: iso(s.host) }), note: been ? t('mangaPassThrough', { site: iso(been.host) }) : t('mangaSiteOnce'), close: t(of > 1 ? 'mangaPassStop' : 'close'), ...(of > 1 ? { step: t('vlSelected', { n: num(n), of: num(of) }), skip: t('skip') } : {}) };
  };
  const go = (sites: Site[]): void => {
    if (walk || !sites.length) return; for (const s of sites) states.delete(s.key);
    const mine = walk = walkAll<EngineSource>({ engine, sites, words, probe: (s) => engine.popular(s.asked[0].id, 1).then((l) => itemsShown(l.items, s.asked[0]).length), on: (v) => {
      view = v; for (const x of v.steps) if (x.state === 'next') states.delete(x.site.key); else states.set(x.site.key, x.state);
      // (One alone that was closed: the list is before the reader again, there is nothing to choose.)
      if (v.at === 'choose' && v.of === 1) { queueMicrotask(() => mine.stop()); return; } if (walk) draw();
    } });
    // (It has said so once already, before there was a walk to draw.)
    draw();
    void mine.over.then(() => { walk = null; view = null; void load(); });
  };

  const button = (key: string, cls: string, label: string, run: () => void, ic?: string): HTMLElement => h('button', { type: 'button', class: `btn ${cls}`, 'data-key': key, onclick: run }, ic ? icon(ic) : null, label);
  function head(): HTMLElement {
    const v = view, w = walk;
    if (w && v && v.of > 1) {
      const now = v.steps[Math.min(v.n, v.of) - 1], choose = v.at === 'choose', over = v.at === 'over';
      return h('section', { class: 'mx-card mx-walk', 'data-key': 'walk' }, h('div', { class: 'mx-walkhead', role: 'status' }, h('b', null, t('vlSelected', { n: num(v.n), of: num(v.of) })), h('span', { dir: 'ltr' }, now.site.host)),
        h('div', { class: 'mx-steps', 'aria-hidden': 'true' }, ...v.steps.map((s) => h('i', { class: choose && s === now ? 'open' : s.state }))), ...some(choose ? h('p', { dir: 'auto' }, t('mangaPassClosed')) : null),
        ...some(over ? null : h('div', { class: 'mx-acts' }, ...some(choose ? button('open', 'primary', t('mangaSiteOpen'), () => w.open(), 'external') : null, button('skip', 'tonal', t('skip'), () => w.skip()), button('stop', 'tonal', t('mangaPassStop'), () => w.stop())))));
    }
    const left = rows.filter((s) => !s.rest && states.get(s.key) !== 'passed' && states.get(s.key) !== 'rests');
    if (!left.length && !walk) return h('div', { class: 'mx-say', 'data-key': 'none' }, h('span', { class: 'mx-glyph' }, icon('check')), h('p', null, t('mangaWaitNone')));
    const all = left.length > 1; const b = button('all', 'primary', all ? t('mangaWaitAll', { n: num(left.length) }) : t('mangaSiteOpen'), () => go(left), all ? 'hand' : 'external') as HTMLButtonElement; b.disabled = !!walk;
    return h('section', { class: 'mx-card mx-intro', 'data-key': 'idle' }, h('p', { dir: 'auto' }, t('mangaPassNote')), b);
  }
  const row = (s: Site): HTMLElement => {
    const state = states.get(s.key), busy = state === 'open' || state === 'asking', shut = state === 'passed' || state === 'rests' || !!s.rest;
    const inner = [h('span', { class: 'mx-mark' }, busy ? h('span', { class: 'spinner tiny' }) : icon((state && MARK[state]) || (s.rest ? 'lock' : 'globe'))), h('span', { class: 'mx-main' }, h('b', { dir: 'ltr' }, s.host), h('small', { dir: 'auto' }, stateText(s, state)))];
    const cls = `mx-site-row${state ? ` is-${state}` : ''}`;
    return shut || busy ? h('div', { class: `mx-open ${cls}`, 'data-key': s.key, 'data-host': s.host }, ...inner)
      : h('button', { type: 'button', class: `mx-open ${cls}`, 'data-key': s.key, 'data-host': s.host, disabled: !!walk, onclick: () => go(rows.filter((x) => x.key === s.key)) }, ...inner, icon('chevronRight'));
  };
  function draw(): void {
    if (gone) return; if (fault) { list.replaceChildren(); top.replaceChildren(faultBlock(t('mangaExtFailed'), () => { fault = false; ready = false; draw(); void load(); })); return; }
    if (!ready) { top.replaceChildren(waitBlock(t('loading'))); return; }
    // (The button that was pressed is gone when the step changes: the focus stays in the card.)
    const key = (document.activeElement as HTMLElement | null)?.closest?.<HTMLElement>('.mx-passtop [data-key]')?.dataset.key; top.replaceChildren(head());
    if (key) (top.querySelector<HTMLElement>(`button[data-key="${CSS.escape(key)}"]:not(:disabled)`) ?? top.querySelector<HTMLElement>('button:not(:disabled)'))?.focus({ preventScroll: true });
    patchKids(list, rows.map(row));
  }
  async function load(): Promise<void> {
    let now: EngineWaiting[]; try { now = await engine!.waiting(); } catch { if (!gone && !walk) { fault = true; draw(); } return; } if (gone || walk) return;
    const fresh = sitesWaiting(now, sources()); const by = new Map(fresh.map((s) => [s.key, s]));
    // (One that waits again after its pass is a site that waits.)
    for (const s of fresh) if (states.get(s.key) === 'passed') states.delete(s.key);
    rows = [...rows.flatMap((s) => by.get(s.key) ?? (states.get(s.key) === 'passed' ? s : [])), ...fresh.filter((s) => !rows.some((r) => r.key === s.key))]; ready = true; fault = false; draw();
  }
  const read = (): void => { if (!walk) void load(); }; window.addEventListener(MANGA_WAITING, read); draw(); void load();
}
