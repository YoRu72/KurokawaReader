// The saved Nyaa feeds in tests/data/seasonpack/ read as the torrent sources hand releases over (tests only: the app
// reads Nyaa through its add-on, repo/tools/anime/nyaa.mjs).
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unent = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e] ?? m));
const UNIT = { K: 1024, M: 1024 ** 2, G: 1024 ** 3, T: 1024 ** 4 };
const size = (s) => { const m = /([\d.,]+)\s*([KMGT])i?B/i.exec(s); return m ? Math.round(Number(m[1].replace(',', '.')) * UNIT[m[2].toUpperCase()]) : 0; };
function rss(xml, provider = 'Nyaa') {
  const out = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const it = m[1]; const tag = (n) => { const x = new RegExp(`<${n}>([\\s\\S]*?)</${n}>`).exec(it); return x ? unent(x[1].trim()) : ''; };
    const title = tag('title'); const hash = tag('nyaa:infoHash').toLowerCase(); if (!title || !/^[a-f0-9]{40}$/.test(hash)) continue;
    const date = tag('pubDate');
    out.push({ title, hash, link: `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(title)}`, size: size(tag('nyaa:size')), seeders: Number(tag('nyaa:seeders')) || 0, leechers: 0, downloads: 0, accuracy: 'medium', ...(date ? { date: new Date(date) } : {}), provider });
  }
  return out;
}
module.exports = { rss };
