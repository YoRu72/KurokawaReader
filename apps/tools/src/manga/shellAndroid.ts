// The engine as an Android phone runs it: a process of the app of its own (native/android KtManga, KtMangaService), its
// code a pack like the computer's. The page asks it over 127.0.0.1 as it does there (httpEngine.ts); what differs is how
// it is started, and that a site's own page is a screen of the app over this one, with the app's words around it.
import { ktPlugin } from '../native';
import { APP_VERSION } from '../repo';
import { EngineError, type PageResult } from './engine';
import { codeOf, packFetcher, type Door, type Shell, type SitePage } from './httpEngine';

interface Plug {
  mangaStart(o: { ua: string; version: string; code: number; adult?: boolean; again?: boolean; told?: boolean }): Promise<Door>; mangaStop(o: { wipe?: boolean }): Promise<void>;
  mangaPage(o: SitePage & { words: unknown; dress: unknown }): Promise<PageResult>; mangaPageClose(): Promise<void>;
}

export function androidShell(plug = ktPlugin() as unknown as Plug): Shell {
  const pack = packFetcher(); let often = false;
  return {
    async open({ fetch, progress, adult }) {
      if (fetch) await pack.get(progress);
      // (It has ended by itself over and over and is left alone: started again only when the reader asks for it.)
      const again = often && fetch;
      try { const d = await plug.mangaStart({ ua: navigator.userAgent, version: APP_VERSION, code: codeOf(APP_VERSION), adult, ...(again ? { again } : {}) }); often = false; return d; }
      catch (e) {
        const why = String((e as Error).message ?? e); if (why === 'noPack') pack.lost(); often = why === 'tooOften';
        throw new EngineError(why === 'noPack' || why === 'tooOld' || often ? 'no-engine' : 'crashed', why);
      }
    },
    async told(adult) { await plug.mangaStart({ ua: navigator.userAgent, version: APP_VERSION, code: codeOf(APP_VERSION), adult, told: true }); },
    close: () => plug.mangaStop({}),
    wipe: () => plug.mangaStop({ wipe: true }),
    async page(p, words) { const { browserDress } = await import('../browserData'); return plug.mangaPage({ ...p, words: words ?? {}, dress: await browserDress() }); },
    closePage: () => plug.mangaPageClose(),
  };
}
