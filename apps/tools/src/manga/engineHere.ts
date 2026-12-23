// Puts the engine where the Manga section looks for it (engine.ts mangaEngine), when this shell has one. Nothing of it is
// loaded before the first question. It is told whether the reader sees what is for adults, then and whenever that changes.
import type { MangaEngine } from './engine';
import { phoneEngine } from './phoneAge';

interface Desk { mangaStart?: unknown; os?: string; packStatus?(): Promise<{ manga?: { version?: string | null } } | null | undefined> }

export function putEngine(): void {
  const g = globalThis as { __ktMangaEngine?: MangaEngine; kurokawaTools?: Desk }; const desk = g.kurokawaTools;
  const here = !desk && phoneEngine(); if (g.__ktMangaEngine || (!here && typeof desk?.mangaStart !== 'function')) return;
  let real: Promise<MangaEngine> | null = null;
  const load = (): Promise<MangaEngine> => { if (!real) { real = Promise.all([import('./httpEngine'), import('./policy'), import('./conductor')]).then(([m, p, c]) => { const say = (): void => { m.tellAdult(p.adultOn()); c.forgetKept(); }; say(); p.onPolicyChange(say); return here ? import('./shellAndroid').then((a) => m.httpEngine(a.androidShell())) : m.httpEngine(m.deskShell(desk as never)); }); real.catch(() => { real = null; }); } return real; };
  const put = (): void => { g.__ktMangaEngine ??= new Proxy({} as MangaEngine, { get: (_, name) => (name === 'then' ? undefined : async (...a: unknown[]) => ((await load()) as unknown as Record<string | symbol, (...a: unknown[]) => unknown>)[name](...a)) }); };
  // (Its pack is published for Windows. Another computer has the engine only where somebody put the pack in place.)
  if (here || desk?.os === 'windows' || desk?.os === 'win32') put(); else void desk?.packStatus?.().then((s) => { if (s?.manga?.version) put(); }, () => undefined);
}
