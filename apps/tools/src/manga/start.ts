// What the Manga section does when the app opens, its own page or not: changes of the AniList list that could not be sent
// last time are sent.
/** Written once the part that runs the extensions has started here. */
export const ENGINE_HERE = 'kt.tmp.mangaEngine';
export function startManga(): void {
  let waits = false; try { waits = !!localStorage.getItem('kt.tmp.mangaAlPending'); } catch { /* no storage */ }
  // (What is still missing of the library's works: gone on with where it stopped.)
  let fill = false; try { fill = !!localStorage.getItem('kt.tmp.mangaFill'); } catch { /* no storage */ } if (fill) setTimeout(() => void import('./fill').then((m) => m.wakeFill()).catch(() => undefined), 20_000);
  // (A backup has come in: its works get what they lack, covers first, without anybody waiting for it.)
  window.addEventListener('kt-manga-brought', () => { setTimeout(() => void import('./fill').then((m) => m.wakeFill()).catch(() => undefined), 500); });
  // (The library and its extensions are here: new chapters are looked for by themselves. Where the section was never opened
  // nothing of it is fetched.)
  let here = false; try { here = !!localStorage.getItem(ENGINE_HERE); } catch { /* no storage */ } if (here) setTimeout(() => void import('./updateRun').then((m) => m.checkByItself()).catch(() => undefined), 10_000);
  // (What a profile deleted for good had kept is taken away.)
  setTimeout(() => void import('./keep').then((m) => m.sweep()).catch(() => undefined), 60_000);
  if (waits) setTimeout(() => void import('./alManga').then((m) => m.flushManga()).catch(() => undefined), 4000);
}
