import type { MangaEngine } from './engine';
import { ktPlugin } from '../native';
import { phoneEngine } from './phoneAge';

interface Desk { mangaStart?: unknown; os?: string; packStatus?(): Promise<{ manga?: { version?: string | null } } | null | undefined> }

const QUIET = 5 * 60_000;
const GONE = 55_000;

export function putEngine(): void {
  const g = globalThis as { __ktMangaEngine?: MangaEngine; kurokawaTools?: Desk }; const desk = g.kurokawaTools;
  const here = !desk && phoneEngine(); if (g.__ktMangaEngine || (!here && typeof desk?.mangaStart !== 'function')) return;
  let real: Promise<MangaEngine> | null = null; let asking = 0, at = Date.now(); let again = (): void => undefined;
  const load = (): Promise<MangaEngine> => { if (!real) { real = Promise.all([import('./httpEngine'), import('./policy'), import('./conductor')]).then(([m, p, c]) => { again = m.tellAgain; const say = (): void => { m.tellAdult(p.adultOn()); c.forgetKept(); }; say(); p.onPolicyChange(say); return here ? import('./shellAndroid').then((a) => m.httpEngine(a.androidShell())) : m.httpEngine(m.deskShell(desk as never)); }); real.catch(() => { real = null; }); } return real; };
  const hear = (): void => { if (!real) void load().then(() => again(), () => undefined); };
  const put = (): void => { for (const e of ['kt-manga-prefs', 'kt-parental']) window.addEventListener(e, hear); g.__ktMangaEngine ??= new Proxy({} as MangaEngine, { get: (_, name) => (name === 'then' ? undefined : async (...a: unknown[]) => { asking++; try { return await ((await load()) as unknown as Record<string | symbol, (...a: unknown[]) => unknown>)[name](...a); } finally { asking--; at = Date.now(); } }) }); };
  if (here) {
    let timer = 0; const manga = (url: string): boolean => /#\/manga\b/.test(url);
    const rest = (): void => {
      clearTimeout(timer); if (document.hidden) return; if (asking || manga(location.hash)) at = Date.now();
      else if (Date.now() - at >= QUIET) { at = Date.now(); void (real ? real.then((e) => e.stop()) : (ktPlugin() as unknown as { mangaStop(o: object): Promise<void> }).mangaStop({})).catch(() => undefined); }
      timer = window.setTimeout(rest, Math.max(1000, at + QUIET - Date.now()));
    };
    window.addEventListener('hashchange', (e) => { if (manga(e.oldURL)) at = Date.now(); }); document.addEventListener('visibilitychange', rest); rest();
    let left = 0; document.addEventListener('visibilitychange', () => { if (document.hidden) left = Date.now(); else if (real && manga(location.hash) && left && Date.now() - left >= GONE) void real.then((e) => e.waiting()).catch(() => undefined); });
  }
  if (here || desk?.os === 'windows' || desk?.os === 'win32') put(); else void desk?.packStatus?.().then((s) => { if (s?.manga?.version) put(); }, () => undefined);
}
