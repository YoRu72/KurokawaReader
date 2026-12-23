// Which sites the videos come from, told honestly: those often used, those that want a sign-in first, and the services whose
// videos are copy-protected — no program downloads those, so they are said to be not possible before anything is asked.
// (The protected ones are yt-dlp's own list of what it refuses, KnownDRMIE — The Unlicense —, and one more. Pure: tests/videoplus.cjs.)

/** A service named, the addresses it is known by. Order: the best known first — the page names these. */
const SHUT: readonly [string, RegExp][] = [
  ['Netflix', /^netflix\.com/], ['Disney+', /^(?:[\w-]+\.)*disneyplus\.com/], ['Prime Video', /^primevideo\.com|^amazon\.[\w.]+\/gp\/video/], ['Crunchyroll', /^(?:beta\.)?crunchyroll\.com/],
  ['HBO Max', /^(?:play\.)?(?:hbo)?max\.com/], ['Apple TV+', /^tv\.apple\.com/], ['Hulu', /^hulu\.com/], ['Paramount+', /^paramountplus\.com/], ['Peacock', /^peacocktv\.com/], ['Viki', /^viki\.com/], ['U-NEXT', /^video\.unext\.jp/],
  ['FOD', /^fod\.fujitv\.co\.jp/], ['ZEE5', /^zee5\.com/], ['Rakuten TV', /^tv\.rakuten\.co\.jp/], ['MUBI', /^mubi\.com/], ['Spotify', /^open\.spotify\.com/], ['Deezer', /^deezer\.com/], ['Amazon Music', /^music\.amazon\./],
  ['', /^(?:channel[45]\.com|tvnz\.co\.nz|oneplus\.ch|artstation\.com\/learning\/courses|philo\.com|(?:watch\.)?mech-plus\.com|aha\.video|vootkids\.com|nowtv\.it\/watch|resource\.inkryptvideos\.com|joyn\.de|(?:watch|front)\.njpwworld\.com|qub\.ca\/vrai|b-ch\.com|ctv\.ca|noovo\.ca|tsn\.ca|(?:m\.)?(?:sony)?crackle\.com|cw(?:tv|tvpr|seed)\.com|6play\.fr|rtlplay\.be|play\.rtl\.hr|rtlmost\.hu|plus\.rtl\.de(?!\/podcast\/)|mediasetinfinity\.es|tv5mondeplus\.com|watch\.telusoriginals\.com|web\.nhk)(?=[/?#:]|$)/],
];
/** The service a link belongs to when its videos are copy-protected (its address where it has no name here); else null. */
export function protectedSite(url: string): string | null {
  const m = /^https?:\/\/(?:www\.)?([^\s]+)$/i.exec(url.trim()); if (!m) return null; const rest = m[1].replace(/^[^/]+/, (host) => host.toLowerCase());
  const hit = SHUT.find(([, re]) => { const x = re.exec(rest); return !!x && (x[0].endsWith('/') || x[0].endsWith('.') || /^(?:[/?#:]|$)/.test(rest.slice(x[0].length))); });
  return hit ? hit[0] || rest.split(/[/?#:]/)[0] : null;
}

/** The sites named on the page «Works with». `signIn`: most of what is there is seen only by who is signed in. */
export const WORKS: readonly { key: 'vwVideos' | 'vwSocial' | 'vwSound' | 'vwTv'; sites: readonly string[] }[] = [
  { key: 'vwVideos', sites: ['YouTube', 'Vimeo', 'Dailymotion', 'Twitch', 'Kick', 'Rumble', 'Odysee', 'BitChute', 'Bilibili', 'Niconico', 'Aparat', 'TED', 'Internet Archive', 'Streamable'] },
  { key: 'vwSocial', sites: ['TikTok', 'Instagram', 'Facebook', 'X', 'Reddit', 'Threads', 'Pinterest', 'VK', 'OK', 'Weibo', 'Imgur', '9GAG'] },
  { key: 'vwSound', sites: ['SoundCloud', 'Bandcamp', 'Mixcloud'] }, { key: 'vwTv', sites: ['NHK World', 'TVer', 'ABEMA'] },
];
export const SIGN_IN: readonly string[] = ['Instagram', 'Facebook', 'X', 'Threads'];
export const SHUT_NAMES: readonly string[] = SHUT.map(([n]) => n).filter(Boolean);

/** Words, not a link: what is typed is searched for. (A name with a dot — «node.js tutorial» — is words; two addresses are not.) */
export function wordsOf(text: string): string | null {
  const s = text.replace(/\s+/g, ' ').trim(); if (s.length < 2 || s.length > 200 || /:\/\/|magnet:|^data:|^[a-f0-9]{40}$|^[a-z2-7]{32}$/i.test(s) || !/[\p{L}\p{N}]/u.test(s)) return null;
  return s.split(' ').every((x) => /^[\w.-]+\.[a-z]{2,}(\/\S*)?$/i.test(x)) || /\S\/\S+\.\S/.test(s) ? null : s;
}
