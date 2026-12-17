// M3U / M3U8 channel and video lists (an IPTV list, a list of links someone shared): read into items with their title,
// length, logo (tvg-logo) and group (group-title), a relative address resolved against the list's own. An HLS stream's
// own playlist (#EXT-X-…) is not a list of videos: it is refused here and played as one stream instead.
export interface M3uItem { url: string; title: string; duration: number; logo?: string; group?: string }
export type M3uResult = { ok: true; name: string; items: M3uItem[] } | { ok: false; error: 'empty' | 'hls' | 'none' };

const attr = (s: string, name: string): string | undefined => new RegExp(`${name}="([^"]+)"`).exec(s)?.[1];
const titleFromUrl = (u: string): string => { try { const p = new URL(u).pathname; const last = decodeURIComponent(p.split('/').filter(Boolean).pop() ?? ''); return last.replace(/\.[^.]+$/, '') || new URL(u).host; } catch { return u; } };
const nameFrom = (src: string): string => {
  if (/^https?:\/\//i.test(src)) { const t = titleFromUrl(src); return t.replace(/[_-]+/g, ' ').trim() || 'M3U'; }
  return src.replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '').replace(/[_-]+/g, ' ').trim() || 'M3U';
};
const resolve = (base: string | undefined, u: string): string => {
  if (/^[a-z][a-z0-9+.-]*:/i.test(u) || !base || !/^https?:\/\//i.test(base)) return u;
  try { return new URL(u, base).toString(); } catch { return u; }
};

/** `text` read as a list; `src` is where it came from (an address, or a file's name) — its name, and the base for a
 *  relative address. */
export function parseM3u(text: string, src?: string): M3uResult {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return { ok: false, error: 'empty' };
  if (lines.some((l) => l.startsWith('#EXT-X-'))) return { ok: false, error: 'hls' };
  const items: M3uItem[] = []; let title: string | undefined; let duration = -1; let logo: string | undefined; let group: string | undefined;
  for (const l of lines) {
    if (l.startsWith('#EXTINF:')) {
      const info = l.slice(8); const comma = info.indexOf(',');
      const head = comma >= 0 ? info.slice(0, comma) : info;
      duration = Number.parseInt(head.trim().split(/\s+/)[0] ?? '', 10); if (!Number.isFinite(duration)) duration = -1;
      title = comma >= 0 ? info.slice(comma + 1).trim() || undefined : undefined;
      logo = attr(head, 'tvg-logo'); group = attr(head, 'group-title');
      continue;
    }
    if (l.startsWith('#')) continue;
    const url = resolve(src, l);
    items.push({ url, title: title ?? titleFromUrl(url), duration, ...(logo ? { logo } : {}), ...(group ? { group } : {}) });
    title = undefined; duration = -1; logo = undefined; group = undefined;
  }
  if (!items.length) return { ok: false, error: 'none' };
  return { ok: true, name: src ? nameFrom(src) : 'M3U', items };
}
