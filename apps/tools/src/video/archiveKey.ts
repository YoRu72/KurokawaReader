// The one name a video has in the download archive, whichever way it was met: pasted, in a list, found by a follow. The two
// forms kept before («youtube:ID» for a page, the bare address for a list's row) named one video twice. Pure.
const YT = /^https?:\/\/(?:www\.|m\.|music\.)?(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/|live\/|embed\/|v\/)|youtu\.be\/)([\w-]{11})(?:[?&#/]|$)/i;
export const youtubeId = (url: string): string | null => YT.exec(url)?.[1] ?? null;
export function videoKey(url: string, id?: string, site?: string, item?: number): string {
  const yt = youtubeId(url) ?? (/^youtube(tab)?$/i.test(site ?? '') && /^[\w-]{11}$/.test(id ?? '') ? id! : null); if (yt) return `youtube:${yt}`;
  const base = site && id ? `${site.toLowerCase().replace(/\s+/g, '')}:${id}` : url.replace(/#.*$/, ''); return (item ? `${base}#${item}` : base).replace(/[\t\r\n]/g, ' ').slice(0, 400);
}
/** A key kept by an earlier version, as it is named now. */
export const joinedKey = (k: string): string => (/^https?:/i.test(k) ? videoKey(k) : k.replace(/[\t\r\n]/g, ' ').slice(0, 400));
