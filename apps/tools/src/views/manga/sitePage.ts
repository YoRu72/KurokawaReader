import { h, icon, openSheet, toast } from '../../ui/dom';
import { confirmSheet } from '../../ui/askFirst';
import { t } from '../../i18n';
import { siteLine } from '../../manga/checkWords';
import { EngineError, mangaEngine, type EngineSource, type MangaEngine, type PageWords } from '../../manga/engine';
import { hostOf } from '../../manga/extList';
import { goOn } from '../../manga/passes';
import { checkAt, forgetKnown, noteCheck, noteWaits, restsUntil, showPage, through, wake, wantsPage } from '../../manga/siteCheck';
import { siteOf } from '../../manga/sites';
import { openExternal } from '../../native';
import { iso, isoSite, num, styles, waitBlock } from './extUi';

type Src = Pick<EngineSource, 'id' | 'name' | 'home'>;
export interface Others { n: number; take: () => void }
const words = (site: string, others?: Others): PageWords => ({ line: siteLine(site), note: t('mangaSiteOnce'), close: t('close'), other: others?.n ? t('mangaSiteOther', { n: num(others.n) }) : undefined });
const otherButton = (o: Others | undefined, before: () => void, cls = 'tonal'): HTMLElement | null => (o?.n ? h('button', { type: 'button', class: `btn ${cls} mx-other`, onclick: () => { before(); o.take(); } }, t('mangaSiteOther', { n: num(o.n) })) : null);

const browserButton = (url: string, cls: string): HTMLElement => h('button', { type: 'button', class: `btn ${cls} mx-browser`, onclick: () => void openExternal(url) }, icon('external'), t('vOpenInBrowser'));

export function readThroughSite<T>(o: { source: Src; error: unknown; call: () => Promise<T>; others?: Others; engine?: MangaEngine }): Promise<T | null> {
  styles(); const engine = o.engine ?? mangaEngine(); if (!engine || !wantsPage(o.error)) return Promise.reject(o.error);
  const said = (o.error as Partial<EngineError>).detail, url = said?.url || o.source.home; const site = hostOf(url) || o.source.name; noteWaits(site); noteCheck(site, said?.check);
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
      if (how === 'busy' && !sheet) return;
      if (!sheet?.el.isConnected) { sheet = openSheet(site, t('close'), { stack: true, onClose: () => { if (!over && !busy) { over = true; done(null); } } }); sheet.el.classList.add('mx-sheet', 'mx-site'); sheet.actions.classList.add('equal'); }
      const line = how === 'closed' ? siteLine(site) : how === 'refused' ? t('mangaSiteNo') : t('mangaSiteTwice', { site: isoSite(site) });
      const again = (label: string, ic: string): HTMLElement => h('button', { type: 'button', class: 'btn primary', onclick: () => void go() }, icon(ic), label);
      sheet.body.replaceChildren(how === 'busy' ? waitBlock(t('loading')) : h('div', { class: 'mx-say' }, h('span', { class: 'mx-glyph' }, icon(how !== 'closed' ? 'lock' : checkAt(site)?.who === 'self' ? 'globe' : 'hand')), h('p', { dir: 'auto' }, line), how === 'closed' || how === 'rests' ? h('small', null, t(how === 'closed' ? 'mangaSiteOnce' : 'mangaSiteRestNote')) : null));
      const act = how === 'busy' ? [] : how === 'rests' ? [otherButton(o.others, () => end(null), 'primary'), browserButton(url, o.others?.n ? 'tonal' : 'primary')] : [otherButton(o.others, () => end(null)), again(t(how === 'closed' ? 'mangaSiteOpen' : 'tryAgain'), how === 'closed' ? 'external' : 'refresh')];
      sheet.actions.replaceChildren(...act.filter((x): x is HTMLElement => !!x));
    }
    if (restsUntil(site)) draw('rests'); else void go();
  });
}

export async function passSite(source: Src, url = source.home, engine = mangaEngine()): Promise<boolean> {
  if (!engine) return false; const full = /^https?:/i.test(url), at = full ? url : source.home, site = hostOf(at) || source.name;
  if (restsUntil(at)) { await readThroughSite({ source, error: new EngineError('needs-page', '', { url: at }), call: async () => null, engine }); return false; }
  try { const r = await showPage(engine, source.id, url, words(site)); if (r?.passed) await goOn(at, { on: r.on }); return !!r; } catch { toast(t('mangaLookNoAnswer', { host: iso(site) }), 'error', 5000); return false; }
}
export async function openSite(source: Src, url = source.home): Promise<void> {
  const engine = mangaEngine(); if (!engine || !url) return; const site = hostOf(url); wake(site); void import('../../manga/jobs').catch(() => undefined);
  try { const r = await showPage(engine, source.id, url, { line: t('mangaSiteSign'), note: '', close: t('close') }); if (r?.passed) await goOn(url, { on: r.on }); } catch { toast(t('mangaLookNoAnswer', { host: iso(site) }), 'error', 5000); }
}
export async function forgetSite(host: string): Promise<boolean> {
  const site = siteOf(host) || host;
  if (!(await confirmSheet(t('mangaSiteForget'), [h('p', { class: 'mx-host', dir: 'ltr' }, site), t('mangaSiteForgetAsk')], t('mangaSiteForget')))) return false;
  try { await mangaEngine()?.forgetSite(site); forgetKnown(site); toast(t('mangaSiteForgot', { site: iso(site) })); return true; } catch { toast(t('mangaExtNotKept'), 'error', 5000); return false; }
}

export function siteBlock(site: string, open: () => void, others?: Others): HTMLElement {
  styles(); return h('div', { class: 'mx-say mx-block' }, h('span', { class: 'mx-glyph' }, icon(checkAt(site)?.who === 'self' ? 'globe' : 'hand')), h('p', { dir: 'auto' }, siteLine(site)),
    h('div', { class: 'mx-acts' }, h('button', { type: 'button', class: 'btn primary', onclick: open }, icon('external'), t('mangaSiteOpen')), otherButton(others, () => undefined)));
}
