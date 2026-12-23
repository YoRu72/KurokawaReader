// What the catalogues write about a person, read apart: the words somebody wrote, and the addresses that are the person's
// own. The texts are Markdown of three kinds, with lists of links, facts («Blood type: A»), spoilers and credits between
// the sentences; a link inside a sentence is somebody else's (a teacher, a spouse) and is never taken for the person's.
// Nothing here is fetched, and nothing a catalogue wrote is trusted: an address is https at a real host or it is dropped.

import { guessLang } from './lang';

export interface PersonLink { kind: string; /** The place's own name, or the address of a site of theirs. */ label: string; url: string }
export interface ReadLink extends PersonLink { /** Two links are one when this is equal. */ same: string; /** Their name there: told when there are two of one kind. */ who?: string; /** A Wikipedia article's language. */ lang?: string; /** A place for adults only. */ adult?: boolean }

/* ---------- addresses ---------- */
/** Closed for good. */
const DEAD = /(?:^|\.)(?:plus\.google\.com|geocities\.(?:com|jp|co\.jp)|blogs\.yahoo\.co\.jp|vine\.co|periscope\.tv|ask\.fm|homepage[1-3]\.nifty\.com|infoseek\.co\.jp)$/;
/** Tells nothing of where it leads. */
const SHORT = /(?:^|\.)(?:t\.co|bit\.ly|goo\.gl|tinyurl\.com|ow\.ly|buff\.ly|is\.gd|amzn\.to|adf\.ly)$/;
/** The catalogues themselves: a person's page there is not a place of theirs. */
const CATALOGUE = /(?:^|\.)(?:anilist\.co|mangadex\.org|mangaupdates\.com|myanimelist\.net|mangabaka\.(?:org|dev)|animenewsnetwork\.com|anime-planet\.com|kitsu\.(?:app|io)|anidb\.net|vndb\.org|wikidata\.org|fandom\.com|wikia\.com|bangumi\.tv|bgm\.tv)$/;
const ADULT = /(?:^|\.)(?:dlsite\.com|dmm\.co\.jp|fanza\.\w+|onlyfans\.com|fansly\.com|fakku\.net|e-hentai\.org|exhentai\.org|nhentai\.\w+|hitomi\.la|baraag\.net|iwara\.tv|hentai-foundry\.com|subscribestar\.adult|pornhub\.com)$/;
const isCatalogue = (raw: string): boolean => { try { return CATALOGUE.test(new URL(raw).hostname); } catch { return false; } };
/** Kept by readers, not by the person. */
const FANS = /(?:^|[.-])fan(?:s|site|club|page)?(?=[.-])/;
const LOCAL = /^(?:localhost|\d+(?:\.\d+){3}|\[.*\])$|\.(?:local|internal|lan|home|onion)$/;
const TRACK = /^(?:utm_\w+|fbclid|gclid|yclid|igsh(?:id)?|si|s|t|ref|ref_src|ref_url|source|src|feature|lang|hl|locale|mibextid|_ga|amp|spm|share_\w+)$/i;

interface Place { kind: string; label: string; host: RegExp; /** The tidy address and who it is; null: not a person's page there (a post, a video, a search). */ at(u: URL, path: string[]): { url: string; who?: string } | null }
const NAME = /^[\w.-]{1,60}$/;
/** «place/name». */
const named = (base: string, no?: RegExp) => (_: URL, p: string[]): { url: string; who?: string } | null => { const n = (p[0] ?? '').replace(/^@/, ''); return NAME.test(n) && !no?.test(n) && p.length < 2 ? { url: base + n, who: `@${n}` } : null; };
/** «name.place». */
const sub = (host: string) => (u: URL): { url: string; who?: string } | null => { const n = u.hostname.split('.')[0]; return n && n !== 'www' && u.hostname.endsWith(`.${host}`) ? { url: `https://${n}.${host}`, who: `@${n}` } : null; };
const PLACES: Place[] = [
  { kind: 'x', label: 'X', host: /(?:^|\.)(?:twitter|x)\.com$/, at: (u, p) => {
    if (p[0] === 'i') return p[1] === 'user' && /^\d+$/.test(p[2] ?? '') ? { url: `https://x.com/i/user/${p[2]}` } : null;
    if (!p.length && /^#!\/\w+/.test(u.hash)) return { url: `https://x.com/${u.hash.slice(3)}`, who: `@${u.hash.slice(3)}` };
    const n = (p[0] ?? '').replace(/^@/, ''); return /^\w{1,20}$/.test(n) && !/^(?:home|search|hashtag|intent|share|explore|login)$/i.test(n) && (p.length < 2 || /^(?:media|with_replies)$/.test(p[1])) ? { url: `https://x.com/${n}`, who: `@${n}` } : null; } },
  { kind: 'bluesky', label: 'Bluesky', host: /^(?:www\.)?bsky\.app$/, at: (_, p) => (p[0] === 'profile' && p[1] && p.length === 2 ? { url: `https://bsky.app/profile/${p[1]}`, who: `@${decodeURIComponent(p[1]).replace(/\.bsky\.social$/, '')}` } : null) },
  { kind: 'fanbox', label: 'FANBOX', host: /(?:^|\.)fanbox\.cc$/, at: (u, p) => (p[0]?.startsWith('@') ? { url: `https://${p[0].slice(1)}.fanbox.cc`, who: p[0] } : sub('fanbox.cc')(u)) },
  { kind: 'sketch', label: 'pixiv Sketch', host: /^sketch\.pixiv\.net$/, at: named('https://sketch.pixiv.net/@') },
  { kind: 'pixiv', label: 'pixiv', host: /(?:^|\.)pixiv\.(?:net|me)$/, at: (u, p) => {
    if (u.hostname === 'pixiv.me') return named('https://pixiv.me/')(u, p);
    if (p[0] === 'fanbox' && /^\d+$/.test(p[2] ?? '')) return { url: `https://www.pixiv.net/fanbox/creator/${p[2]}` };
    const i = p.findIndex((x) => x === 'users' || x === 'u'); const id = i >= 0 ? p[i + 1] : /^member(?:_illust)?\.php$/.test(p[0] ?? '') ? u.searchParams.get('id') : null; return id && /^\d+$/.test(id) ? { url: `https://www.pixiv.net/users/${id}` } : null; } },
  { kind: 'instagram', label: 'Instagram', host: /(?:^|\.)instagram\.com$/, at: named('https://www.instagram.com/', /^(?:p|reel|explore|stories)$/) },
  { kind: 'threads', label: 'Threads', host: /(?:^|\.)threads\.(?:net|com)$/, at: named('https://www.threads.net/@') },
  { kind: 'youtube', label: 'YouTube', host: /(?:^|\.)youtube\.com$/, at: (_, p) => {
    if (p[0]?.startsWith('@')) return { url: `https://www.youtube.com/${p[0]}`, who: decodeURIComponent(p[0]) };
    if (/^(?:channel|user|c)$/.test(p[0] ?? '') && p[1]) return { url: `https://www.youtube.com/${p[0]}/${p[1]}`, who: p[0] === 'channel' ? undefined : decodeURIComponent(p[1]) };
    return p.length === 1 && !/^(?:watch|playlist|results|embed|shorts|live)$/.test(p[0]) ? { url: `https://www.youtube.com/${p[0]}`, who: decodeURIComponent(p[0]) } : null; } },
  { kind: 'nicovideo', label: 'niconico', host: /(?:^|\.)nicovideo\.jp$/, at: (u, p) => { const i = p.indexOf('user'); const id = i >= 0 ? p.slice(i + 1).find((x) => /^\d+$/.test(x)) : undefined; return id ? { url: u.hostname.startsWith('seiga') ? `https://seiga.nicovideo.jp/user/illust/${id}` : `https://www.nicovideo.jp/user/${id}` } : null; } },
  { kind: 'booth', label: 'BOOTH', host: /(?:^|\.)booth\.pm$/, at: sub('booth.pm') },
  { kind: 'skeb', label: 'Skeb', host: /(?:^|\.)skeb\.jp$/, at: named('https://skeb.jp/@') },
  { kind: 'fantia', label: 'Fantia', host: /(?:^|\.)fantia\.jp$/, at: (_, p) => (p[0] === 'fanclubs' && /^\d+$/.test(p[1] ?? '') ? { url: `https://fantia.jp/fanclubs/${p[1]}` } : p.length === 1 && NAME.test(p[0]) ? { url: `https://fantia.jp/${p[0]}`, who: `@${p[0]}` } : null) },
  { kind: 'melonbooks', label: 'Melonbooks', host: /(?:^|\.)melonbooks\.co\.jp$/, at: (u) => { const id = u.searchParams.get('circle_id'); return id && /^\d+$/.test(id) ? { url: `https://www.melonbooks.co.jp/circle/index.php?circle_id=${id}` } : null; } },
  { kind: 'namicomi', label: 'NamiComi', host: /(?:^|\.)namicomi\.com$/, at: (u, p) => (p.length ? { url: `https://namicomi.com${u.pathname}` } : null) },
  { kind: 'patreon', label: 'Patreon', host: /(?:^|\.)patreon\.com$/, at: (_, p) => { const n = p[0] === 'c' ? p[1] : p[0]; return n && NAME.test(n) && !/^(?:posts|user)$/.test(n) ? { url: `https://www.patreon.com/${n}`, who: `@${n}` } : null; } },
  { kind: 'kofi', label: 'Ko-fi', host: /(?:^|\.)ko-fi\.com$/, at: named('https://ko-fi.com/', /^(?:s|i|shop)$/) },
  { kind: 'facebook', label: 'Facebook', host: /(?:^|\.)facebook\.com$/, at: (u, p) => {
    const id = u.searchParams.get('id'); if (p[0] === 'profile.php') return id && /^\d+$/.test(id) ? { url: `https://www.facebook.com/profile.php?id=${id}` } : null;
    if ((p[0] === 'pages' || p[0] === 'people') && p[1]) return { url: `https://www.facebook.com/${p.slice(0, 3).join('/')}` };
    return named('https://www.facebook.com/', /^(?:sharer(?:\.php)?|groups|events|watch|photo(?:\.php)?|story\.php)$/)(u, p); } },
  { kind: 'tiktok', label: 'TikTok', host: /(?:^|\.)tiktok\.com$/, at: (u, p) => (p[0]?.startsWith('@') ? named('https://www.tiktok.com/@')(u, p) : null) },
  { kind: 'twitch', label: 'Twitch', host: /(?:^|\.)twitch\.tv$/, at: named('https://www.twitch.tv/', /^(?:videos|directory)$/) },
  { kind: 'tumblr', label: 'Tumblr', host: /(?:^|\.)tumblr\.com$/, at: (u, p) => { const n = u.hostname.replace(/^www\./, '') === 'tumblr.com' ? (p[0] === 'blog' ? p.slice(1).find((x) => x !== 'view') : p[0]) : u.hostname.split('.')[0]; return n && /^[\w-]+$/.test(n) ? { url: `https://${n}.tumblr.com`, who: `@${n}` } : null; } },
  { kind: 'deviantart', label: 'DeviantArt', host: /(?:^|\.)deviantart\.com$/, at: (u, p) => (u.hostname.replace(/^www\./, '') === 'deviantart.com' ? named('https://www.deviantart.com/')(u, p.slice(0, 1)) : named('https://www.deviantart.com/')(u, [u.hostname.split('.')[0]])) },
  { kind: 'artstation', label: 'ArtStation', host: /(?:^|\.)artstation\.com$/, at: (u, p) => (/^(?:www\.)?artstation\.com$/.test(u.hostname) ? named('https://www.artstation.com/', /^(?:artwork|marketplace)$/)(u, p) : named('https://www.artstation.com/')(u, [u.hostname.split('.')[0]])) },
  { kind: 'weibo', label: 'Weibo', host: /(?:^|\.)weibo\.(?:com|cn)$/, at: (_, p) => { const u = p[0] === 'u' || p[0] === 'p' ? p.slice(0, 2) : p.slice(0, 1); return u.length && u.every((x) => NAME.test(x)) ? { url: `https://weibo.com/${u.join('/')}` } : null; } },
  { kind: 'bilibili', label: 'bilibili', host: /(?:^|\.)bilibili\.com$/, at: (u, p) => { const id = u.hostname === 'space.bilibili.com' ? p[0] : p[0] === 'space' ? p[1] : ''; return /^\d+$/.test(id ?? '') ? { url: `https://space.bilibili.com/${id}` } : null; } },
  { kind: 'naver', label: 'NAVER', host: /(?:^|\.)naver\.com$/, at: (u, p) => { const n = u.searchParams.get('blogId') ?? p[0]; return u.hostname.endsWith('blog.naver.com') && n && NAME.test(n) ? { url: `https://blog.naver.com/${n}`, who: `@${n}` } : u.hostname.endsWith('cafe.naver.com') && p[0] ? { url: `https://cafe.naver.com/${p[0]}` } : null; } },
  { kind: 'note', label: 'note', host: /^note\.(?:com|mu)$/, at: named('https://note.com/', /^(?:n|m|hashtag)$/) },
  { kind: 'ameba', label: 'Ameba', host: /^(?:www\.)?ameblo\.jp$/, at: (_, p) => (p[0] && NAME.test(p[0]) ? { url: `https://ameblo.jp/${p[0]}`, who: `@${p[0]}` } : null) },
  { kind: 'spotify', label: 'Spotify', host: /^open\.spotify\.com$/, at: (_, p) => { const q = p[0]?.startsWith('intl-') ? p.slice(1) : p; return q[0] === 'artist' && q[1] ? { url: `https://open.spotify.com/artist/${q[1]}` } : null; } },
  { kind: 'soundcloud', label: 'SoundCloud', host: /(?:^|\.)soundcloud\.com$/, at: named('https://soundcloud.com/') },
  { kind: 'mastodon', label: 'Mastodon', host: /^(?:mastodon\.\w+|mstdn\.\w+|pawoo\.net|baraag\.net)$/, at: (u, p) => (/^@[\w.]+$/.test(p[0] ?? '') && p.length === 1 ? { url: `https://${u.hostname}/${p[0]}`, who: `${p[0]}@${u.hostname}` } : null) },
  { kind: 'misskey', label: 'Misskey', host: /^misskey\.\w+$/, at: (u, p) => (/^@[\w.]+$/.test(p[0] ?? '') && p.length === 1 ? { url: `https://${u.hostname}/${p[0]}`, who: `${p[0]}@${u.hostname}` } : null) },
];
/** The links' order on the page: their own site first, then where they speak and draw, then shops, then an article. */
const RANK = ['website', 'x', 'bluesky', 'pixiv', 'instagram', 'threads', 'youtube', 'note', 'mastodon', 'misskey', 'facebook', 'tumblr', 'weibo', 'bilibili', 'naver', 'ameba', 'nicovideo', 'sketch', 'deviantart', 'artstation', 'tiktok', 'twitch', 'fanbox', 'patreon', 'kofi', 'skeb', 'fantia', 'booth', 'melonbooks', 'namicomi', 'spotify', 'soundcloud', 'wikipedia'];
export const linkRank = (kind: string): number => { const i = RANK.indexOf(kind); return i < 0 ? RANK.length : i; };

/** One address as a link of the person's: https, without what follows readers about, named by where it really leads
 *  (never by what the text beside it claims). Null: nothing to offer. */
export function readLink(raw: string): ReadLink | null {
  let s = raw.trim().replace(/^<|>$/g, ''); if (!s || s.length > 600 || /[\s\u0000-\u001f\\]/.test(s)) return null;
  if (/^\/\//.test(s)) s = `https:${s}`; else if (!/^[a-z][a-z0-9+.-]*:/i.test(s) && /^[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+(?:[/?#]|$)/u.test(s)) s = `https://${s}`;
  let u: URL; try { u = new URL(s); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return null;
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (!host.includes('.') || LOCAL.test(host) || DEAD.test(host) || SHORT.test(host) || CATALOGUE.test(host)) return null;
  const path = u.pathname.split('/').filter(Boolean); const adult = ADULT.test(host) || undefined;
  const wiki = /^([a-z-]{2,12})\.(?:m\.)?wikipedia\.org$/.exec(host);
  if (wiki) { const t = path[0] === 'wiki' ? path.slice(1).join('/') : ''; return t ? { kind: 'wikipedia', label: 'Wikipedia', url: `https://${wiki[1]}.wikipedia.org/wiki/${t}`, same: `wikipedia|${wiki[1]}`, lang: wiki[1] } : null; }
  const p = PLACES.find((x) => x.host.test(host));
  if (p) { const hit = p.at(u, path); return hit ? { kind: p.kind, label: p.label, url: hit.url, same: `${p.kind}|${hit.url.toLowerCase()}`, ...(hit.who ? { who: hit.who } : {}), ...(adult ? { adult } : {}) } : null; }
  // (A site of their own: every http one is asked for over https, which also leads to those that only have http.)
  if (FANS.test(host)) return null;
  const keep = [...u.searchParams].filter(([k]) => !TRACK.test(k)); const bare = host.replace(/^www\./, ''); const tail = u.pathname.replace(/\/(?:index\.\w+)?$/, '');
  const url = `https://${host}${u.port && !/^(?:80|443)$/.test(u.port) ? `:${u.port}` : ''}${u.pathname === '/' ? '/' : u.pathname}${keep.length ? `?${new URLSearchParams(keep).toString()}` : ''}`;
  return { kind: 'website', label: bare, url, same: `website|${bare}${tail}${keep.length ? `?${keep.join('&')}` : ''}`.toLowerCase(), ...(adult ? { adult } : {}) };
}

const NUM = /^\d{1,20}$/;
/** A field of a catalogue, which holds an address or only the name there («@inouetake»). */
export function readField(field: string, value: unknown): ReadLink[] {
  if (typeof value !== 'string' || !value.trim()) return []; const out: ReadLink[] = [];
  for (const v of value.trim().split(/[\s,、;|]+(?=https?:|@|[\w-]+\.\w)|\s+/)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(v) || /^[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+\//u.test(v) || (field === 'website' && v.includes('.')) || /\.(?:com|net|jp|cc|pm|app|org|tv)$/i.test(v)) { const l = readLink(v); if (l) out.push(l); continue; }
    const n = v.replace(/^@/, ''); if (!NAME.test(n)) continue;
    const at: Record<string, string | null> = {
      twitter: `https://x.com/${n}`, pixiv: NUM.test(n) ? `https://www.pixiv.net/users/${n}` : null, fanBox: `https://${n}.fanbox.cc`, booth: `https://${n}.booth.pm`, skeb: `https://skeb.jp/@${n}`, tumblr: `https://${n}.tumblr.com`,
      fantia: NUM.test(n) ? `https://fantia.jp/fanclubs/${n}` : null, nicoVideo: NUM.test(n) ? `https://www.nicovideo.jp/user/${n}` : null, melonBook: NUM.test(n) ? `https://www.melonbooks.co.jp/circle/index.php?circle_id=${n}` : null,
      youtube: /^UC[\w-]{22}$/.test(n) ? `https://www.youtube.com/channel/${n}` : `https://www.youtube.com/@${n}`, weibo: NUM.test(n) ? `https://weibo.com/u/${n}` : `https://weibo.com/${n}`, naver: `https://blog.naver.com/${n}`, facebook: `https://www.facebook.com/${n}`, instagram: `https://www.instagram.com/${n}`,
    };
    const l = at[field] ? readLink(at[field]!) : null; if (l) out.push(l);
  }
  return out;
}

/** Links from several places as one list: each once, in a steady order, two of one kind told apart by their name there;
 *  of Wikipedia's articles the one in the first of `langs` that has one. */
export function joinLinks(list: readonly ReadLink[], o: { langs?: readonly string[]; adult?: boolean } = {}): PersonLink[] {
  const seen = new Map<string, ReadLink>(); for (const l of list) if (!seen.has(l.same) && (o.adult || !l.adult)) seen.set(l.same, l);
  let all = [...seen.values()]; const wikis = all.filter((l) => l.kind === 'wikipedia');
  if (wikis.length > 1) { const best = [...(o.langs ?? []).map((l) => l.split('-')[0]), 'en'].map((l) => wikis.find((w) => w.lang === l)).find(Boolean) ?? wikis[0]; all = all.filter((l) => l.kind !== 'wikipedia' || l === best); }
  all = all.map((l, i) => [l, i] as const).sort(([a, i], [b, j]) => linkRank(a.kind) - linkRank(b.kind) || i - j).map(([l]) => l).slice(0, 24);
  const n = new Map<string, number>(); for (const l of all) n.set(l.label, (n.get(l.label) ?? 0) + 1); const at = new Map<string, number>();
  return all.map((l) => { const many = (n.get(l.label) ?? 0) > 1; const k = (at.get(l.label) ?? 0) + 1; at.set(l.label, k); return { kind: l.kind, label: many ? (l.kind === 'website' ? l.url.replace(/^https:\/\/(?:www\.)?|\/$/g, '') : l.who ? `${l.label} ${l.who}` : k > 1 ? `${l.label} ${k}` : l.label) : l.label, url: l.url }; });
}

/* ---------- texts ---------- */
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”' };
const decode = (s: string): string => s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));/gi, (all, d?: string, x?: string, n?: string) => { const c = d ? Number(d) : x ? parseInt(x, 16) : 0; return c > 31 && c < 0x110000 && !(c >= 0xd800 && c < 0xe000) ? String.fromCodePoint(c) : n ? ENT[n.toLowerCase()] ?? all : ' '; });
/** [words](address), the address with brackets of its own («One_(manga_artist)»). */
const MD_LINK = /\[([^[\]\n]{0,300})\]\(\s*<?((?:[^()\s<>]|\([^()\s]{0,200}\)){1,600})>?(?:\s+"[^"\n]{0,200}")?\s*\)/g;
const URL_BARE = /(?:https?:\/\/|www\.)[^\s<>()[\]|、。]+/gi;
/** What may stand beside the links of a line that is only links. */
const BESIDE = /^(?:official|personal|main|secondary|second|old|new|private|public|former|current|art|manga|and|or|links?|site|web ?site|home ?page|page|blog|twitter|x|pixiv|instagram|facebook|fanbox|you ?tube|tumblr|bluesky|booth|skeb|fantia|weibo|naver|note|wiki(?:pedia)?|social(?: media)?|media|sns|accounts?|profile|store|shop|channel|en|jp|ja|ko|kr|cn|zh|e|\d)$/i;
/** Facts about a private person, or what the page shows elsewhere: never part of the text. */
const FACT = /^(?:(?:current |former )?residence|residency|lives? in|birth ?(?:name|day|date|place)|date of birth|born|died|death|blood ?(?:type|group)|home ?town|gender|sex|height|weight|measurements|zodiac|star sign|age|nationality|(?:family|given|real|full|native|legal|other|alternat\w+|associated|pen|also known|former) ?names?|name|alias(?:es)?|a\.?k\.?a\.?|e-?mails?|phone|tel|address|spouse|marital status|favou?rite [\w' -]{1,30}|hobb(?:y|ies)|awards?|works?|years active|profession|occupation|(?:doujin )?circle|studio)$/i;
/** A heading whose lines below are names or links, not sentences. */
const LISTED = /names?\b|languages?|alias|known as|links?$|social|sns|accounts?|contact|address/i;
const BORN = /\s*[([（][^()[\]（）]{0,160}?\b(?:born|né|née|nacid[oa]|geboren)\b[^()[\]（）]{0,120}[)\]）]/gi;
/** «Oda, born January 1, 1975, in Kumamoto, Japan, is …» → «Oda is …». */
const BORN_CLAUSE = /,\s+(?:who was )?born\b[^.;\n]{0,140}?,\s+(?=(?:is|was)\b)/gi;
const BORN_CJK = /[，、]?(?:生日[于於]|出生[于於]|生[于於]|生年月日は?)[^，、。\n]{0,40}(?=[，、。])|[，、][^，、。\n]{1,24}(?:出身|出生)(?=[，、。])/g;
/** «Born in Tokyo in 1960, Oda drew …», «an artist who lives in Tokyo, Japan», «구마모토현 출신의 만화가»: only the clause goes. */
const BORN_FIRST = /(^|[.!?]["”’)]?\s+)((?:• )?)Born\b(?: and raised)? (?:in|on|at)\b[^.;\n]{0,90}?,\s+(?=(?:he|she|they|\p{Lu}[\p{L}'’-]+(?: \p{Lu}[\p{L}'’-]+){0,2}) \p{Ll})(\p{L})/gu;
const LIVES = /,? (?:who|and) (?:currently |now )?(?:lives?|resides?) in (?:the )?\p{Lu}[\p{L}'’-]*(?:,? \p{Lu}[\p{L}'’-]*){0,4}(?=[.,;\n]| (?:and|with|where)\b|$)/gu;
const FROM_KO = /(?:[가-힣]+[현시도군구부] )?[가-힣]+ 출신의 /g;
/** In Arabic, with or without the vowel signs: a clause between commas, or one that tells a year. */
const AR = "و\u064f?\u0650?ل\u0650?\u0650?د\u064e?ت?\u0652?"; const BORN_AR = new RegExp(`(?:^|(?<=[.؟!]\\s)|[،,]\\s*)و?(?:${AR}|(?:ال)?مولودة?|(?:من )?مواليد)\\s+(?:في|عام|سنة|يوم|بمدينة|[\\d٠-٩])[^،,.؛\\n]{0,80}(?=[،,.؛\\n]|$)|\\s+و?(?:${AR}|(?:ال)?مولودة?|(?:من )?مواليد)\\s+[^،,.؛\\n\\d٠-٩]{0,50}[\\d٠-٩]{4}(?: ?م)?(?=[،,.؛\\s]|$)`, 'gmu');
const BORN_AR_IN = new RegExp(`\\s*\\([^()\\n]{0,160}?(?:${AR}|مواليد|و\\.)\\s[^()\\n]{0,120}\\)`, 'gu');
/** A sentence of somebody's private life: where and when they were born, where they live, whom they married. */
const PRIVATE = /\b(?:was|were) born (?:in|on|at)\b|\b(?:his|her|their) (?:real|birth|legal) name (?:is|was)\b|\bcurrent(?:ly)? (?:residence|resid(?:es|ing)|liv(?:es|ing))\b|^(?:• )?(?:He|She|They|[A-Z][\p{L}'-]+) (?:(?:now |currently )?(?:lives?|resides?) in|grew up in|was (?:raised|brought up) in|(?:(?:later|then) )?married)\b|^(?:• )?(?:born (?:in|on|at)|rumou?red to be)\b|\b(?:birthday|blood type) (?:is|was)\b|(?:^(?:• )?|\b(?:is|was|are|were|got|once|been|previously|formerly|he|she|they) )(?:married|divorced)\b|\b(?:sons?|daughters?|children) born\b|\bha(?:s|ve) (?:an?|one|two|three|four|\d) (?:sons?|daughters?|child(?:ren)?|kids?)\b|\b(?:nació|nasceu|naquit|(?:est|è) n[ée]e?|è nat[oa])\b|^[^。]{0,40}(?:出身(?:。|$)|血液型|身長は|誕生日|既婚|已婚)|(?:출신이다|태어났다|결혼했다)\.?\s*$|^[^.]{0,20}혈액형/iu;
/** A text without when and where somebody was born, and whom they live with. */
export const unborn = (s: string): string => s.replace(BORN, '').replace(BORN_CLAUSE, ' ').replace(BORN_CJK, '').replace(BORN_FIRST, (_, a: string, li: string, c: string) => a + li + c.toUpperCase()).replace(LIVES, '').replace(FROM_KO, '').replace(BORN_AR_IN, '').replace(BORN_AR, '').split('\n').map((l) => l.split(/(?<=[.!?]["”’)]?\s)|(?<=[。！？])/).filter((x) => /[\p{L}\p{N}]/u.test(x) && !PRIVATE.test(x)).join('').replace(/^\s*[،,.؛]\s*/, '').trimEnd()).join('\n');
const EMAIL = /(?<![\w.+-])(?:mailto:)?[\w.+-]{1,64}(?:@|\s?\[at\]\s?)[\w-]{1,63}(?:\.[\w-]{1,63}){1,5}/gi;

/** What stands between two marks, and one that is never closed, cut out. */
function without(s: string, open: string, close: string): string {
  let out = '', at = 0; for (;;) { const i = s.indexOf(open, at); if (i < 0) return out + s.slice(at); out += `${s.slice(at, i)} `; const j = s.indexOf(close, i + open.length); if (j < 0) return out; at = j + close.length; }
}

/** A catalogue's text about a person: its sentences as plain paragraphs, and the person's own links found in its lists. */
export function readAbout(raw: unknown): { text: string; links: ReadLink[] } {
  const links: ReadLink[] = []; if (typeof raw !== 'string' || !raw.trim()) return { text: '', links };
  let s = decode(raw.slice(0, 24_000).replace(/\r\n?/g, '\n').replace(/\u2028|\u2029/g, '\n'));
  s = without(s, '~!', '!~').replace(/\|\|[^|\n]{1,2000}\|\|/g, ' ').replace(/>![^\n<]{0,2000}!</g, ' ');
  s = s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(?:p|div|li|h\d)>/gi, '\n').replace(/<a\s[^>\n]{0,300}?href\s*=\s*["']([^"'\n]{1,500})["'][^>\n]{0,200}>([^<\n]{0,300})<\/a>/gi, '[$2]($1)').replace(/<(?!https?:)\/?[a-z][^>\n]{0,300}>/gi, '');
  s = s.replace(/!\[[^\]\n]{0,300}\]\([^)\n]{0,600}\)/g, '').replace(/\b(?:img\d*%?|youtube|webm)\([^)\n]{0,600}\)/gi, '');
  const out: string[] = []; let skip = false;
  for (const line of s.split('\n')) {
    const l = line.replace(/[ \t\u00a0\u3000]+/g, ' ').trim();
    if (!l) { skip = false; out.push(''); continue; }
    if (/^(?:-{3,}|\*{3,}|_{3,}|~{3,}|={3,})$/.test(l)) continue;
    // Only links, with what they are called: the person's own. (To a catalogue's page of somebody: a name in a list.)
    const found: string[] = []; const rest = l.replace(MD_LINK, (_, __, u: string) => { found.push(u); return ' '; }).replace(URL_BARE, (u) => { found.push(u.replace(/[.,;:!?*_]+$/, '')); return ' '; });
    if (found.length && rest.split(/[\s*_~`>#•·|/&,;:()[\]+\-–—•・、：（）"'«»]+/).every((w) => !w || BESIDE.test(w))) { for (const u of found) { const k = readLink(u); if (k) links.push(k); } if (!found.every(isCatalogue)) continue; }
    // A table's row, or a line of a list that is not told.
    if (skip || (/^\|.*\||\|\s*:?-{2,}/.test(l) && !/\]\(/.test(l))) continue;
    // «Label: value» — a fact, not a sentence; a place's name with their name there is a link.
    const f = /^[\s>•*-]{0,6}(?:\*\*|__)([^*_\n]{1,60}?)\s*[:：]?\s*(?:\*\*|__)\s*([:：]?)\s*(.*)$/.exec(l); const strong = f && (f[2] || /^[\s>•*-]{0,6}(?:\*\*|__)[^*_\n]{1,60}?[:：]\s*(?:\*\*|__)/.test(l)) ? f : null;
    const plain = strong ? null : /^[\s>•*-]{0,6}([\p{L}][\p{L} .'/-]{0,34}?)\s*[:：]\s*(.*)$/u.exec(l); const label = (strong?.[1] ?? plain?.[1] ?? '').trim(), value = (strong?.[3] ?? plain?.[2] ?? '').trim();
    if (label) {
      const place = /^(?:twitter|x|pixiv|instagram|facebook|tumblr|skeb|booth|naver|weibo)$/i.exec(label)?.[0].toLowerCase();
      if (place && /^@?[\w.]{2,40}$/.test(value)) { links.push(...readField(place === 'x' ? 'twitter' : place, value)); continue; }
      if (FACT.test(label)) { if (!value) skip = true; continue; }
      if (strong && value) continue;
      if (!value && LISTED.test(label)) { skip = true; continue; }
    }
    if (/^[\s*_#]*(?:biography|profile|intro(?:duction)?|about|overview)[\s*_:]*$/i.test(l)) continue;
    if (/^[\s*_([（]*(?:sources?|via|from|credits?|written by|adapted from|edited from)\b[^.!?]{0,80}[)\]）*_:.]*$/i.test(l)) continue;
    // (A link that lost its address: its words.)
    const t = l.replace(MD_LINK, '$1').replace(/\[([^[\]\n]{1,300})\]\((?=\s|$)/g, '$1').replace(/(?:https?:\/\/|www\.)([^\s/<>()[\]]+)[^\s<>()[\]]*/gi, (_, h: string) => h.replace(/^www\./, '')).replace(EMAIL, ' ')
      .replace(/^#{1,6}\s+/, '').replace(/^>\s*/, '').replace(/^(?:[-*+•▪◦‣]|\d{1,2}\.)\s+/, '• ').replace(/(\*\*|__|~~|~!|!~|`)/g, '').replace(/(^|[\s("'“‘«[])[*_](?=\S)([^*_\n]{1,300}?)[*_](?=[\s.,;:!?)"'”’»\]]|$)/g, '$1$2').replace(/\\([\\`*_{}[\]()#+.!~>-])/g, '$1')
      .replace(/\s*[([（](?:source|via)\s*[:：][^)\]）\n]{0,120}[)\]）]\s*$/i, '').replace(/ {2,}/g, ' ').replace(/ ([,.;:!?])(?=\s|$)/g, '$1').trim();
    const u = unborn(t).trim(); if (/[\p{L}\p{N}]/u.test(u)) out.push(u);
  }
  // A heading with nothing left below it goes with its list.
  const kept: string[] = []; for (const x of out.reverse()) { const next = kept[0] || kept[1]; if (/[:：]$/.test(x) && x.length < 60 && (!next || (/[:：]$/.test(next) && !kept[0]))) continue; kept.unshift(x); }
  const text = kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { text: text.replace(/[^\p{L}\p{N}]/gu, '').length < 8 ? '' : text.length > 9000 ? `${text.slice(0, 9000).replace(/\s+\S*$/, '')}…` : text, links };
}
/** The catalogues write in English unless the letters say otherwise. (Its small words are looked for first: «as», «a»,
 *  «do» and a Japanese title or two make a short English text look Portuguese.) */
export function langOf(text: string): string {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? []; const en = words.filter((w) => /^(?:the|and|of|to|is|was|were|his|her|he|she|with|that|who|when|but|from|in|an|for|by|also|at|they|as)$/.test(w)).length;
  return en >= 2 && en / words.length >= .12 ? 'en' : guessLang(text, 'en');
}
/** How well a text introduces somebody: sentences count, lists do not, and beyond a paragraph more is not better. */
export function proseOf(text: string): number { return Math.min(400, text.split('\n').filter((l) => l && !l.startsWith('•') && !/[:：]$/.test(l)).join(' ').length) / 400; }
