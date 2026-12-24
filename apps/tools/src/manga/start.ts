// What the Manga section does when the app opens, its own page or not: changes he made of an AniList entry by hand that could
// not be sent then are sent, as long as tracking is on.
import { mangaPrefs } from './prefs';
/** Written once the part that runs the extensions has started here. */
export const ENGINE_HERE = 'kt.tmp.mangaEngine';
export function startManga(): void {
  // (Up to 0.28.0 AniList was told by itself; what that had left waiting is never sent.)
  let waits = false; try { localStorage.removeItem('kt.tmp.mangaAlPending'); waits = !!localStorage.getItem('kt.tmp.mangaAlWaits') && mangaPrefs().tracking; } catch { /* no storage */ }
  // (A backup has come in: its works get what they lack, covers first, without anybody waiting for it. What is still
  // missing at the next start is gone on with when the section is opened: views/manga.ts.)
  window.addEventListener('kt-manga-brought', () => { setTimeout(() => void import('./fill').then((m) => m.wakeFill()).catch(() => undefined), 500); });
  // (The library and its extensions are here: new chapters are looked for by themselves. Where the section was never opened
  // nothing of it is fetched.)
  let here = false; try { here = !!localStorage.getItem(ENGINE_HERE); } catch { /* no storage */ } if (here) setTimeout(() => void import('./updateRun').then((m) => m.checkByItself()).catch(() => undefined), 10_000);
  // (Once a day what nobody needs any more is swept away, and what only makes things quicker held to its size.)
  let some = here; try { some ||= !!localStorage.getItem('kt.manga.lib'); } catch { /* no storage */ } if (some) setTimeout(() => void import('./tidy').then((m) => m.tidySoon()).catch(() => undefined), 45_000);
  // (What a profile deleted for good had kept is taken away.)
  setTimeout(() => void import('./keep').then((m) => m.sweep()).catch(() => undefined), 60_000);
  if (waits) setTimeout(() => void import('./alManga').then((m) => m.flushManga()).catch(() => undefined), 4000);
}
