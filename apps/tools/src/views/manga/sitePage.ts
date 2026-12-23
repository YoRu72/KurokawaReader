// A site that wants to see that its reader is a person: what the page of the app says and offers around it. The site's own
// page is shown by the engine (openPage) and the reader passes it; nothing here touches it. When that happens and in which
// order: manga/siteCheck.ts.
import { h, icon, openSheet, toast } from '../../ui/dom';
import { confirmSheet } from '../../ui/undo';
import { t } from '../../i18n';
import { mangaEngine, MANGA_WAITING, type EngineSource, type EngineWaiting, type MangaEngine, type PageWords } from '../../manga/engine';
import { hostOf } from '../../manga/extList';
import { sourcesAllowed } from '../../manga/policy';
import { forgetKnown, noteWaits, restsUntil, through, wantsPage } from '../../manga/siteCheck';
import { face, iso, num, styles, waitBlock } from './extUi';

type Src = Pick<EngineSource, 'id' | 'name' | 'home'>;
/** Another extension has it: how many, and what to do when the reader would rather read it there. */
export interface Others { n: number; take: () => void }
const words = (site: string, others?: Others): PageWords => ({ line: t('mangaSiteLine', { site: iso(site) }), note: t('mangaSiteOnce'), close: t('close'), other: others?.n ? t('mangaSiteOther', { n: num(others.n) }) : undefined });
const otherButton = (o: Others | undefined, before: () => void, cls = 'tonal'): HTMLElement | null => (o?.n ? h('button', { type: 'button', class: `btn ${cls} mx-other`, onclick: () => { before(); o.take(); } }, t('mangaSiteOther', { n: num(o.n) })) : null);

/** The call that the reader's own tap made was refused with `error` (needs-page), and no other extension answered: the
 *  site's page is shown, once; passed, the call is made again, once. Answers what it gave, or null when the reader left it
 *  or took another extension. Refused again or closed, a sheet says so and waits for the reader's choice. Never call it
 *  for work of the app's own: that only notes the site and goes on elsewhere. */
export function readThroughSite<T>(o: { source: Src; error: unknown; call: () => Promise<T>; others?: Others; engine?: MangaEngine }): Promise<T | null> {
  styles(); const engine = o.engine ?? mangaEngine(); if (!engine || !wantsPage(o.error)) return Promise.reject(o.error);
  const url = (o.error as { detail?: { url?: string } }).detail?.url || o.source.home; const site = hostOf(url) || o.source.name; noteWaits(site);
  return new Promise<T | null>((done, fail) => {
    let sheet: ReturnType<typeof openSheet> | null = null; let over = false; let busy = false;
    const end = (v: T | null): void => { if (over) return; over = true; sheet?.close(); done(v); };
    const go = async (): Promise<void> => {
      if (busy) return; busy = true; draw('busy');
      try {
        const r = await through({ engine, sourceId: o.source.id, url, words: words(site, o.others), call: o.call }); busy = false; if (over) return;
        if ('got' in r) end(r.got); else if (r.stop === 'other') { end(null); o.others?.take(); } else draw(r.stop);
      } catch (e) { busy = false; if (over) return; over = true; sheet?.close(); fail(e); }
    };
    function draw(how: 'busy' | 'closed' | 'refused' | 'rests'): void {
      // (While the site's page is up there is nothing of the app's to say; a sheet that is already here says that it goes on.)
      if (how === 'busy' && !sheet) return;
      if (!sheet?.el.isConnected) { sheet = openSheet(site, t('close'), { stack: true, onClose: () => { if (!over && !busy) { over = true; done(null); } } }); sheet.el.classList.add('mx-sheet', 'mx-site'); }
      const line = how === 'closed' ? t('mangaSiteLine', { site: iso(site) }) : how === 'refused' ? t('mangaSiteNo') : t('mangaSiteRest', { site: iso(site) });
      const again = (label: string, ic: string): HTMLElement => h('button', { type: 'button', class: 'btn primary', onclick: () => void go() }, icon(ic), label);
      sheet.body.replaceChildren(how === 'busy' ? waitBlock(t('loading')) : h('div', { class: 'mx-say' }, h('span', { class: 'mx-glyph' }, icon(how === 'closed' ? 'hand' : 'lock')), h('p', { dir: 'auto' }, line), how === 'closed' || how === 'rests' ? h('small', null, t(how === 'closed' ? 'mangaSiteOnce' : 'mangaSiteRestNote')) : null));
      const act = how === 'busy' ? [] : how === 'rests' ? [otherButton(o.others, () => end(null), 'primary')] : [otherButton(o.others, () => end(null)), again(t(how === 'closed' ? 'mangaSiteOpen' : 'tryAgain'), how === 'closed' ? 'external' : 'refresh')];
      sheet.actions.replaceChildren(...act.filter((x): x is HTMLElement => !!x));
    }
    if (restsUntil(site)) draw('rests'); else void go();
  });
}

/** «Open the site» in an extension's menu: to sign in, to say one's age, or to pass its check beforehand. */
export async function openSite(source: Src, url = source.home): Promise<void> {
  const engine = mangaEngine(); if (!engine || !url) return; const site = hostOf(url); forgetKnown(site);
  try { await engine.openPage(source.id, url, { line: t('mangaSiteSign'), note: '', close: t('close') }); } catch { toast(t('mangaLookNoAnswer', { host: iso(site) }), 'error', 5000); }
}
export async function forgetSite(site: string): Promise<boolean> {
  if (!(await confirmSheet(t('mangaSiteForget'), [h('p', { class: 'mx-host', dir: 'ltr' }, site), t('mangaSiteForgetAsk')], t('mangaSiteForget')))) return false;
  try { await mangaEngine()?.forgetSite(site); forgetKnown(site); toast(t('mangaSiteForgot', { site: iso(site) })); return true; } catch { toast(t('mangaExtNotKept'), 'error', 5000); return false; }
}

/** The line and the buttons in the place of what a site holds back: a page's picture, a list, a download. `open` is run
 *  by the reader's tap only. */
export function siteBlock(site: string, open: () => void, others?: Others): HTMLElement {
  styles(); return h('div', { class: 'mx-say mx-block' }, h('span', { class: 'mx-glyph' }, icon('hand')), h('p', { dir: 'auto' }, t('mangaSiteLine', { site: iso(site) })),
    h('div', { class: 'mx-acts' }, h('button', { type: 'button', class: 'btn primary', onclick: open }, icon('external'), t('mangaSiteOpen')), otherButton(others, () => undefined)));
}

/* ---------- «Waiting for you» ---------- */
export interface Waits extends EngineWaiting { sources: EngineSource[] }
/** The sites that wait, with the extensions that need them; one that only sources not to be seen need is not there. */
export function waitsOf(list: readonly EngineWaiting[], sources: readonly EngineSource[]): Waits[] {
  const by = new Map(sourcesAllowed(sources).map((s) => [s.id, s])); return list.map((w) => ({ ...w, sources: w.sourceIds.flatMap((id) => by.get(id) ?? []) })).filter((w) => w.sources.length);
}
/** All of them at one place, opened by the reader: one, or one after another until they stop. */
export function waitingSheet(sources: () => readonly EngineSource[]): void {
  styles(); const engine = mangaEngine(); if (!engine) return; let list: Waits[] = []; let busy = ''; let gone = false;
  const sh = openSheet(t('mangaWait'), t('close'), { onClose: () => { gone = true; window.removeEventListener(MANGA_WAITING, read); } }); sh.el.classList.add('mx-sheet', 'mx-waits');
  const show = async (w: Waits): Promise<boolean> => { busy = w.host; draw(); try { return (await engine.openPage(w.sources[0].id, w.url, words(w.host))).passed; } catch { toast(t('mangaLookNoAnswer', { host: iso(w.host) }), 'error', 5000); return false; } finally { busy = ''; await load(); } };
  // (One after another is the reader's own wish; a page closed without passing ends it.)
  const all = async (): Promise<void> => { for (const w of [...list]) { if (gone || !(await show(w))) return; } };
  function draw(): void {
    if (gone) return;
    sh.body.replaceChildren(list.length ? h('div', { class: 'mx-rows' }, ...list.map((w) => h('div', { class: 'mx-row', 'data-host': w.host }, face(w.sources[0].name, w.sources[0].icon), h('span', { class: 'mx-main' }, h('b', { dir: 'ltr' }, w.host), h('small', { dir: 'auto' }, [...new Set(w.sources.map((s) => s.name))].slice(0, 3).map(iso).join(' · '))),
      h('button', { type: 'button', class: 'btn tonal small', disabled: !!busy, 'aria-label': `${t('mangaSiteOpen')} ${w.host}`, onclick: () => void show(w) }, busy === w.host ? h('span', { class: 'spinner tiny' }) : icon('external'), t('open')))))
      : h('div', { class: 'mx-say' }, h('span', { class: 'mx-glyph' }, icon('check')), h('p', null, t('mangaWaitNone'))));
    if (list.length) sh.body.prepend(h('p', { class: 'mx-hint' }, t('mangaWaitSub')));
    sh.actions.replaceChildren(...(list.length > 1 ? [h('button', { type: 'button', class: 'btn primary', disabled: !!busy, onclick: () => void all() }, t('mangaWaitAll'))] : []));
  }
  async function load(): Promise<void> { list = waitsOf(await engine!.waiting().catch(() => []), sources()); draw(); }
  const read = (): void => { if (!busy) void load(); }; window.addEventListener(MANGA_WAITING, read); void load();
}
