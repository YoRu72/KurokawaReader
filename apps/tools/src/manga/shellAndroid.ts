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
