// A pasted link made plain before it is read: tracking parameters dropped, a phone or mirror hostname turned into the
// site's own, an embedded player's address turned into its post or video page, a short or share link marked to be
// followed once. Pure apart from `followShare` (one request through the caller's own request layer).

/** Parameters that only track who shared a link; never part of what it shows. */
const TRACKING = /^(utm_[a-z_]+|fbclid|gclid|dclid|gbraid|wbraid|msclkid|mc_cid|mc_eid|igshid|igsh|ig_rid|si|feature|ref_src|ref_url|ref|s|t_s|share_id|share_app_id|share_source|share_link_id|sender_device|sender_web_id|is_from_webapp|is_copy_url|_r|_t|rdt|utm|xmt|mibextid|spm|cxt|trk|_hsenc|_hsmi|vero_id|yclid)$/i;
/** Parameters a site needs (kept even when a name above would drop it): a video's id and start, a list, a page. */
const KEEP: Record<string, RegExp> = { video: /^(v|list|index|t|start)$/i };

/** Hostnames that are the same site under another name (a phone's, a mirror's): read as the site's own. */
const SAME: [RegExp, string][] = [
  [/^(m|mobile|mbasic|touch|web)\.(facebook\.com)$/i, 'www.facebook.com'],
  [/^(m|mobile)\.(twitter\.com|x\.com)$/i, 'x.com'],
  [/^(www\.)?twitter\.com$/i, 'x.com'],
  [/^(m|music)\.youtube\.com$/i, 'www.youtube.com'],
  [/^(www\.)?youtube-nocookie\.com$/i, 'www.youtube.com'],
  [/^(old|new|np|i|m|amp)\.reddit\.com$/i, 'www.reddit.com'],
  [/^(m|vm|vt)\.tiktok\.com$/i, 'www.tiktok.com'],
  [/^(www\.)?instagr\.am$/i, 'www.instagram.com'],
  [/^(m|mobile)\.vk\.com$/i, 'vk.com'],
];

/** A link to a site's own short or share address, followed once to learn what it points to. */
export const SHARE_HOSTS = /^(t\.co|vm\.tiktok\.com|vt\.tiktok\.com|redd\.it|pin\.it|fb\.watch|on\.soundcloud\.com|bit\.ly|tinyurl\.com|dai\.ly|g\.co|goo\.gl|youtu\.be)$/i;
/** A share path on a forum: «/r/<name>/s/<code>» is a redirect to the post. */
const SHARE_PATH = /^\/r\/[^/]+\/s\/[A-Za-z0-9]+\/?$/;

/** The host as the families know it (no «www.», lower case). */
export const bareHost = (u: URL): string => u.hostname.toLowerCase().replace(/^www\./, '');

/** Pure: tracking dropped, hosts and embedded players mapped. A string that is not a web address comes back null. */
export function normalizeLink(raw: string): string | null {
  let s = raw.trim(); if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s) && /^[\w-]+(\.[\w-]+)+(\/|$)/.test(s)) s = `https://${s}`;
  let u: URL; try { u = new URL(s); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  u.protocol = 'https:'; u.hash = u.hash && /^#(t=|\d)/.test(u.hash) ? u.hash : '';
  for (const [re, to] of SAME) if (re.test(u.hostname)) { u.hostname = to; break; }
  const host = bareHost(u);
  // (Embedded players: the page of what they play.)
  let m: RegExpExecArray | null;
  if (host === 'youtube.com' && (m = /^\/(?:embed|shorts|live|v)\/([\w-]{6,})/.exec(u.pathname))) { const t0 = u.searchParams.get('start') ?? u.searchParams.get('t'); u.pathname = '/watch'; u.search = ''; u.searchParams.set('v', m[1]); if (t0) u.searchParams.set('t', t0); }
  else if (host === 'youtu.be' && (m = /^\/([\w-]{6,})/.exec(u.pathname))) { const t0 = u.searchParams.get('t'); u.hostname = 'www.youtube.com'; u.pathname = '/watch'; u.search = ''; u.searchParams.set('v', m[1]); if (t0) u.searchParams.set('t', t0); }
  else if (host === 'player.vimeo.com' && (m = /^\/video\/(\d+)/.exec(u.pathname))) { u.hostname = 'vimeo.com'; u.pathname = `/${m[1]}`; u.search = ''; }
  else if (host === 'platform.twitter.com' || host === 'platform.x.com') { const id = u.searchParams.get('id'); if (id) { u.hostname = 'x.com'; u.pathname = `/i/status/${id}`; u.search = ''; } }
  else if (host === 'embed.reddit.com' || host === 'redditmedia.com') { u.hostname = 'www.reddit.com'; u.search = ''; }
  else if (host === 'tiktok.com' && (m = /^\/embed(?:\/v2)?\/(\d+)/.exec(u.pathname))) { u.pathname = `/@_/video/${m[1]}`; u.search = ''; }
  else if (host === 'instagram.com') u.pathname = u.pathname.replace(/\/embed(\/captioned)?\/?$/, '/');
  else if (host === 'facebook.com' && u.pathname === '/plugins/video.php') { const h2 = u.searchParams.get('href'); if (h2) return normalizeLink(h2); }
  else if (host === 'bsky.app' || host === 'embed.bsky.app') { u.hostname = 'bsky.app'; }
  // (What is left of the query: only what the site needs.)
  const keep = host === 'youtube.com' ? KEEP.video : null;
  for (const k of [...u.searchParams.keys()]) if (keep ? !keep.test(k) : TRACKING.test(k)) u.searchParams.delete(k);
  return u.href.replace(/\?$/, '');
}

/** Must this link be followed once before it can be read (a short or share address)? */
export function isShareLink(link: string): boolean {
  try { const u = new URL(link); return (SHARE_HOSTS.test(u.hostname) && u.hostname !== 'youtu.be' && u.pathname.length > 1) || (/reddit\.com$/.test(u.hostname) && SHARE_PATH.test(u.pathname)); } catch { return false; }
}

/** Several links pasted at once: one a line (or separated by spaces), each normalised, duplicates once. */
export function splitLinks(text: string): string[] {
  const out: string[] = [];
  for (const part of text.split(/[\s]+/)) { const n = normalizeLink(part); if (n && !out.includes(n)) out.push(n); }
  return out;
}
