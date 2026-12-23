/** `%XX` sequences decoded, a bare «%» (or a broken sequence) left as it is: decodeURIComponent throws on «100%.mkv», and
 *  what was being read — a batch of links, a folder's listing — stopped there. */
export const safeDecode = (s: string): string => { try { return decodeURIComponent(s); } catch { return s.replace(/(%[0-9a-f]{2})+/gi, (m) => { try { return decodeURIComponent(m); } catch { return m; } }); } };
