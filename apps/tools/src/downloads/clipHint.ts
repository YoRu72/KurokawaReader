// What the phone says ABOUT the clipboard without its text being read (KtPlugin.clipHint: the description only — its
// kind, its label, when it was copied, how sure the system is that it holds a web address): is it worth offering? Pure
// (tests/newideas.cjs).
export interface ClipHint { text: boolean; label?: string; /** When it was copied (ms; 0 unknown). */ at?: number; /** 0–1: the system's guess that it holds an address; −1 when it does not say. */ url?: number; /** The same for anything else it knows (an email, a phone number, a date). */ other?: number }
/** 'link': copied elsewhere since the app was left, and an address. 'maybe': text the system says nothing about — a
 *  magnet looks like that —, offered on the Downloads page only. */
export function clipOffer(c: ClipHint | null, o: { leftAt: number; now: number; lastAt: number; onDownloads: boolean }): 'link' | 'maybe' | null {
  if (!c?.text || !c.at || c.at <= o.lastAt || c.at <= o.leftAt || o.now - c.at > 10 * 60_000) return null;
  if (/\b(url|uri|link|magnet)\b/i.test(c.label ?? '') || (c.url ?? -1) >= 0.5) return 'link';
  if ((c.other ?? -1) >= 0.5) return null;
  return o.onDownloads ? 'maybe' : null;
}
