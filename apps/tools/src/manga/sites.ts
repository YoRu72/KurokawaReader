const SHARED = new Set(('blogspot.com pages.dev workers.dev vercel.app netlify.app github.io fly.dev alwaysdata.net my.id web.id biz.id in.ua us.com io.vn id.vn '
  + 'wordpress.com gitlab.io web.app firebaseapp.com herokuapp.com onrender.com surge.sh glitch.me deno.dev r2.dev hf.space weebly.com wixsite.com tumblr.com neocities.org '
  + 'b-cdn.net cloudfront.net azureedge.net').split(' '));
const SECOND = new Set('ac co com edu go gob gov ne net nom or org'.split(' '));

export function bareHost(address: string): string {
  let h = address.trim().toLowerCase(); try { h = new URL(h.includes('://') ? h : `http://${h}`).hostname; } catch { return ''; } return h.replace(/^www\.(?=[^.]+\.)/, '').replace(/\.$/, '');
}
const number = (h: string): boolean => /^[\d.]+$/.test(h) || h.startsWith('[');
export function siteOf(address: string): string {
  const h = bareHost(address); const p = h.split('.'); if (p.length < 3 || number(h)) return h; const end = p.slice(-2).join('.');
  return p.slice(SHARED.has(end) || (p[p.length - 1].length === 2 && SECOND.has(p[p.length - 2])) ? -3 : -2).join('.');
}
export function reaches(domain: string, host: string): boolean {
  const h = bareHost(host), d = bareHost(domain.replace(/^\./, '')); if (!h || !d) return false; if (h === d) return true;
  return domain.startsWith('.') && !number(d) && !SHARED.has(d) && siteOf(d) === siteOf(h) && h.endsWith(`.${d}`);
}
