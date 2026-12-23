// Puts the engine where the Manga section looks for it (engine.ts mangaEngine), when this shell has one. Nothing of it is
// loaded before the first question. It is told whether the reader sees what is for adults, then and whenever that changes.
import type { MangaEngine } from './engine';

interface Desk { mangaStart?: unknown; os?: string; packStatus?(): Promise<{ manga?: { version?: string | null } } | null | undefined> }

export function putEngine(): void {
  const g = globalThis as { __ktMangaEngine?: MangaEngine; kurokawaTools?: Desk }; const desk = g.kurokawaTools;
  if (g.__ktMangaEngine || typeof desk?.mangaStart !== 'function') return;
  let real: Promise<MangaEngine> | null = null;
  const load = (): Promise<MangaEngine> => { if (!real) { real = Promise.all([import('./httpEngine'), import('./policy')]).then(([m, p]) => { const say = (): void => m.tellAdult(p.adultOn()); say(); p.onPolicyChange(say); return m.httpEngine(m.deskShell(desk as never)); }); real.catch(() => { real = null; }); } return real; };
  const put = (): void => { g.__ktMangaEngine ??= new Proxy({} as MangaEngine, { get: (_, name) => (name === 'then' ? undefined : async (...a: unknown[]) => ((await load()) as unknown as Record<string | symbol, (...a: unknown[]) => unknown>)[name](...a)) }); };
  // (Its pack is published for Windows. Another computer has the engine only where somebody put the pack in place.)
  if (desk.os === 'windows' || desk.os === 'win32') put(); else void desk.packStatus?.().then((s) => { if (s?.manga?.version) put(); }, () => undefined);
}
