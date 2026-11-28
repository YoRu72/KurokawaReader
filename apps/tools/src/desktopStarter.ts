// The computer's app comes ready: every add-on (with its sources), the player and ffmpeg installed on its first start
// — or the first start after this was added —, in the background, the usual card showing the packs coming. Debrid is
// left to be chosen (it needs a paid account). Done once; what failed (offline) is tried again at the next start.
import { nativePlatform } from './native';
import { getSettings } from './settings';

const DONE = 'kt.pc.starter';
const WANT = ['torrent-search', 'anime', 'tv', 'subtitles', 'video', 'player', 'files', 'archives', 'courses', 'screen'];

// (Tools 0.24: the High-quality GIF add-on joined the defaults — fetched once for a copy whose first start was before.)
const GIF_DONE = 'kt.pc.starter.gif';
export function startDesktopStarter(): void {
  if (nativePlatform() !== 'desktop') return;
  try { if (localStorage.getItem(DONE) === '1') { if (localStorage.getItem(GIF_DONE) !== '1') window.setTimeout(() => void gifOnly(), 6000); return; } } catch { return; }
  window.setTimeout(() => void run(), 4000);
}
async function gifOnly(): Promise<void> {
  const { packNames, ensurePacks, statusKept } = await import('./packs'); if (!packNames().includes('gif')) return;
  const st = await statusKept().catch(() => null); if (!st?.platform || st.gif?.version) { if (st?.gif?.version) try { localStorage.setItem(GIF_DONE, '1'); } catch { /* private */ } return; }
  const { t } = await import('./i18n'); if (await ensurePacks(['gif'], t('pcStarterWhy'), { start: true }).catch(() => false)) try { localStorage.setItem(GIF_DONE, '1'); } catch { /* private */ }
}
async function run(): Promise<void> {
  const { install, loadIndex } = await import('./addons');
  let ix; try { ix = await loadIndex(); } catch { return; }
  let ok = true;
  for (const id of WANT) {
    const e = ix.addons.find((a) => a.id === id); if (!e || (e.platforms && !e.platforms.includes('desktop'))) continue;
    if (getSettings().addons.includes(id) && !(e.children ?? []).some((k) => !getSettings().addons.includes(k))) continue;
    try { await install(id); } catch { ok = false; }
  }
  // (The packs those add-ons need — ffmpeg with the Player — fetched too, not left to the first time one is used.)
  // (Tools 0.24: and the High-quality GIF add-on, one of the computer's default add-ons — a pack the release may not
  // carry: then it is quietly left out, packs.ts packsToFetch.)
  const { packNames } = await import('./packs');
  const packs = [...new Set([...WANT.flatMap((id) => ix.addons.find((a) => a.id === id)?.packs ?? []), ...packNames().filter((n) => n === 'gif')])];
  if (packs.length) { const { ensurePacks } = await import('./packs'); const { t } = await import('./i18n'); if (!(await ensurePacks(packs as never, t('pcStarterWhy'), { start: true }).catch(() => false))) ok = false; }
  if (ok) try { localStorage.setItem(DONE, '1'); localStorage.setItem(GIF_DONE, '1'); } catch { /* private */ }
}
