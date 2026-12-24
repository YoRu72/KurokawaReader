// Whether what was typed into the anime search looks like a studio's name: only then is AniList asked for studios beside
// the shows — asked for every word, it was half of what a search cost of its thirty requests a minute.
const KNOWN = ['8bit', 'a-1 pictures', 'ajia-do', 'arvo animation', 'asahi production', 'bandai namco pictures', 'bibury', 'bones', 'brains base', 'c2c', 'cloverworks', 'comix wave films', 'david production', 'diomedea', 'doga kobo', 'encourage films', 'eight bit', 'enishiya', 'feel', 'gainax', 'geno studio', 'gonzo', 'hoods entertainment', 'jc staff', 'khara', 'kinema citrus', 'kyoto animation', 'lerche', 'liden films', 'madhouse', 'magic bus', 'manglobe', 'mappa', 'millepensee', 'nippon animation', 'nomad', 'olm', 'orange', 'p.a. works', 'passione', 'pierrot', 'polygon pictures', 'production i.g', 'satelight', 'science saru', 'shaft', 'shin-ei animation', 'signal.md', 'silver link', 'studio bind', 'studio chizu', 'studio colorido', 'studio deen', 'studio ghibli', 'studio pierrot', 'sunrise', 'tatsunoko production', 'telecom animation film', 'tezuka productions', 'tms entertainment', 'toei animation', 'trigger', 'ufotable', 'white fox', 'wit studio', 'xebec', 'yostar pictures', 'zexcs'];
const WORDS = /(^|\s)(studios?|animations?|pictures|productions?|entertainment|スタジオ|アニメーション|스튜디오|工作室|动画|ستوديو|استوديو)(\s|$)/i;
const plain = (s: string): string => s.normalize('NFKD').replace(/[\u0300-\u036f.’'`]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();

/** `names`: the studios AniList has named so far (kept on the device). A name is met by its start, or by the start of one of
 *  its longer words. */
export function looksLikeStudio(typed: string, names: Iterable<string> = []): boolean {
  const q = plain(typed); if (q.length < 2) return false; if (WORDS.test(` ${typed} `)) return true;
  const hit = (name: string): boolean => { const n = plain(name); if (n === q) return true; if (q.length < 3) return false; return n.startsWith(q) || n.split(' ').some((w, i, all) => w.length > 3 && all.slice(i).join(' ').startsWith(q)); };
  for (const n of KNOWN) if (hit(n)) return true; for (const n of names) if (hit(n)) return true;
  return false;
}
