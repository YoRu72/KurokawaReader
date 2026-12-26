import { mangaPrefs } from './prefs';
export const ENGINE_HERE = 'kt.tmp.mangaEngine';
export function startManga(): void {
  let waits = false; try { localStorage.removeItem('kt.tmp.mangaAlPending'); waits = !!localStorage.getItem('kt.tmp.mangaAlWaits') && mangaPrefs().tracking; } catch { }
  window.addEventListener('kt-manga-brought', () => { setTimeout(() => void import('./fill').then((m) => m.wakeFill()).catch(() => undefined), 500); });
  let here = false; try { here = !!localStorage.getItem(ENGINE_HERE); } catch { } if (here) setTimeout(() => void import('./updateRun').then((m) => m.checkByItself()).catch(() => undefined), 10_000);
  let some = here; try { some ||= !!localStorage.getItem('kt.manga.lib'); } catch { } if (some) setTimeout(() => void import('./tidy').then((m) => m.tidySoon()).catch(() => undefined), 45_000);
  setTimeout(() => void import('./keep').then((m) => m.sweep()).catch(() => undefined), 60_000);
  if (waits) setTimeout(() => void import('./alManga').then((m) => m.flushManga()).catch(() => undefined), 4000);
}
