// What the Videos page's network parts and the look do once the app has started (loaded by liveUpdates.ts with the
// other idle work, never by the start itself): the Jellyfin cast target listening again when it was left on, the
// network connections chosen to connect at start checked, and — Android 12+ — the accent read again from the
// wallpaper when Material You is on (a new wallpaper since).
import { nativePlatform } from '../native';

export function videoAtStart(): void {
  void import('./jellyfinRemote').then((m) => { if (m.jfRemoteOn()) void m.startJfRemote(); }).catch(() => undefined);
  if (nativePlatform() !== 'android') return;
  void import('../views/videoNetwork').then((m) => m.autoConnect()).catch(() => undefined);
  void import('../theme/materialYou').then((m) => m.refreshMaterialYou()).catch(() => undefined);
}
