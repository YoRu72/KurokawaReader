// The computer's rail: the profile button (main.ts profileButton) shows the AniList picture of the account signed in —
// the one kept when it signed in (kt.anilist.user, no request) — over the profile's own glyph, which stays underneath:
// it shows while the picture loads, when the picture fails, and again once the account signs out. Loaded only when an
// account is signed in or one signs in or out (main.ts), so the start carries none of it.
const KEY = 'kt.anilist.user';
const current = (): string => { try { const u = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { avatar?: string } | null; return u?.avatar ?? ''; } catch { return ''; } };
/** Puts the picture in (or takes it away): safe to call again whenever the account changes. */
export function railAvatar(btn: HTMLElement): void {
  const box = btn.querySelector<HTMLElement>('.prof-av'); if (!box) return;
  const src = current(); const had = box.querySelector<HTMLImageElement>('img.rail-al-av');
  if (!src) { had?.remove(); box.classList.remove('has-al'); return; }
  if (had?.getAttribute('src') === src) return;
  had?.remove();
  const img = document.createElement('img'); img.className = 'rail-al-av'; img.alt = ''; img.decoding = 'async';
  img.onload = () => { if (img.isConnected) box.classList.add('has-al'); };
  img.onerror = () => { img.remove(); box.classList.remove('has-al'); };
  img.src = src; box.append(img);
}
