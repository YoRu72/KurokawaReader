// Which addresses are one site. A browser keeps what a site gave it under the domain the site itself named, and sends it
// there and nowhere else: `mangadot.example` stands behind a hundred sources, each blog on a shared host for itself.
// When in doubt an address is a site of its own: one page more to pass is better than a promise that does not hold.

/** Hosts that many strangers share, by the rules of publicsuffix.org: those under which sources of the known repositories
 *  live, and the usual ones of the same kind that a repository of the reader's own may bring. */
const SHARED = new Set(('blogspot.com pages.dev workers.dev vercel.app netlify.app github.io fly.dev alwaysdata.net my.id web.id biz.id in.ua us.com io.vn id.vn '
  + 'wordpress.com gitlab.io web.app firebaseapp.com herokuapp.com onrender.com surge.sh glitch.me deno.dev r2.dev hf.space weebly.com wixsite.com tumblr.com neocities.org '
  // (Where pictures are kept.)
  + 'b-cdn.net cloudfront.net azureedge.net').split(' '));
/** «co.uk», «com.br», «ne.jp»: such a word before a country's two letters is part of the ending. */
const SECOND = new Set('ac co com edu go gob gov ne net nom or org'.split(' '));

/** The host of an address (or a host as it is), without «www.»; empty when there is none. */
export function bareHost(address: string): string {
  let h = address.trim().toLowerCase(); try { h = new URL(h.includes('://') ? h : `http://${h}`).hostname; } catch { return ''; } return h.replace(/^www\.(?=[^.]+\.)/, '').replace(/\.$/, '');
}
const number = (h: string): boolean => /^[\d.]+$/.test(h) || h.startsWith('[');
/** The site an address belongs to: the widest that one pass can ever reach. */
export function siteOf(address: string): string {
  const h = bareHost(address); const p = h.split('.'); if (p.length < 3 || number(h)) return h; const end = p.slice(-2).join('.');
  return p.slice(SHARED.has(end) || (p[p.length - 1].length === 2 && SECOND.has(p[p.length - 2])) ? -3 : -2).join('.');
}
/** Does what was kept under `domain` go along to `host`? `.site.example`: the site and everything under it, as the site
 *  itself said; without the dot: that host alone. Never wider than one site, whatever is written there. */
export function reaches(domain: string, host: string): boolean {
  const h = bareHost(host), d = bareHost(domain.replace(/^\./, '')); if (!h || !d) return false; if (h === d) return true;
  return domain.startsWith('.') && !number(d) && !SHARED.has(d) && siteOf(d) === siteOf(h) && h.endsWith(`.${d}`);
}
