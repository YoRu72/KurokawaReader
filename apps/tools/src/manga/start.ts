// What the Manga section does when the app opens, its own page or not: changes of the AniList list that could not be sent
// last time are sent.
export function startManga(): void {
  let waits = false; try { waits = !!localStorage.getItem('kt.tmp.mangaAlPending'); } catch { /* no storage */ }
  if (waits) setTimeout(() => void import('./alManga').then((m) => m.flushManga()).catch(() => undefined), 4000);
}
