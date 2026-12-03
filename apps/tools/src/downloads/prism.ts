// The rest of Prism's download manager: a file's checksums to compare with the site's; the grabber (every link
// of a page, filtered by kind, added together); what a ZIP holds before it is downloaded (its directory read
// from the end of the file with two small range requests); the clipboard monitor (a copied link offered for
// download when the app comes to the front); and the scheduler (downloads marked «later» run in the hours set).
import { h, icon, toast, openSheet } from '../ui/dom';
import { t, formatBytes, countFiles, localDigits, getLang } from '../i18n';
/** A count of files inside a sentence: Arabic's strings say «العدد: n» themselves (the bare number), others «3 files». */
const nFiles = (n: number): string => (getLang() === 'ar' ? localDigits(n) : countFiles(n));
import { ktPlugin } from '../native';
import { request } from '../http';
import { getEngine, parseSources } from '../engine';
import { getSettings } from '../settings';
import { categoryOf } from './categories';
import { safeDecode } from './probe';
import { canBrowse, openBrowser } from '../browser';
import { rankLinks } from './grabRank';
import { roleOf } from '../links/fam/page';
import { tileMeta } from '../views/addPost';

/* ---------- checksums ---------- */
export async function hashFile(path: string): Promise<{ md5: string; sha1: string; sha256: string; size: number }> {
  const d = window.kurokawaTools as unknown as { hashFile?(p: string): Promise<{ md5: string; sha1: string; sha256: string; size: number }> } | undefined; if (d?.hashFile) return d.hashFile(path);
  const p = ktPlugin() as unknown as { hashFile?(o: { path: string }): Promise<{ md5: string; sha1: string; sha256: string; size: number }> } | null; if (p?.hashFile) return p.hashFile({ path });
  throw new Error('unsupported');
}
export async function verifySheet(path: string): Promise<void> {
  const sh = openSheet(t('verifyTitle'), t('close')); const name = path.split(/[\\/]/).pop() ?? path;
  const want = h('input', { type: 'text', dir: 'ltr', placeholder: t('verifyPaste'), spellcheck: 'false', autocapitalize: 'off' }) as HTMLInputElement;
  const out = h('div', { class: 'hash-list' }, h('div', { class: 'center small' }, h('div', { class: 'spinner small' }), ` ${t('verifyReading')}`));
  sh.body.append(h('p', { class: 'src', dir: 'ltr' }, name), want, out);
  try {
    const r = await hashFile(path);
    const rows = (['md5', 'sha1', 'sha256'] as const).map((k) => h('div', { class: 'hash-row', dataset: { v: r[k] } }, h('b', null, k.toUpperCase()), h('code', { dir: 'ltr' }, r[k]), h('button', { type: 'button', class: 'icon-btn small', title: t('copyLink'), onclick: () => void navigator.clipboard?.writeText(r[k]).then(() => toast(t('copied'))) }, icon('copy'))));
    const check = () => { const v = want.value.trim().toLowerCase().replace(/[^0-9a-f]/g, ''); rows.forEach((x) => x.classList.toggle('match', !!v && x.dataset.v === v)); want.classList.toggle('bad', !!v && !rows.some((x) => x.dataset.v === v)); want.classList.toggle('good', !!v && rows.some((x) => x.dataset.v === v)); };
    want.addEventListener('input', check);
    out.replaceChildren(h('p', { class: 'src' }, formatBytes(r.size)), ...rows);
  } catch (e) { out.replaceChildren(h('p', { class: 'empty small' }, String((e as Error).message ?? e))); }
}

/* ---------- the grabber ---------- */
const KINDS: [string, string, RegExp][] = [['mega', 'catMega', /https?:\/\/(?:www\.)?mega(?:\.co)?\.nz\/(?:file|folder|embed|#F?!)/i], ['gdrive', 'catDrive', /https?:\/\/(?:drive\.google\.com\/(?:(?:a\/[^/]+\/)?(?:u\/\d+\/)?(?:file\/d\/|drive\/(?:u\/\d+\/)?(?:mobile\/)?folders\/|open\?|uc\?|folderview\?|embeddedfolderview\?))|docs\.google\.com\/(?:document|spreadsheets|presentation|drawings)\/d\/|drive\.usercontent\.google\.com\/download)/i], ['video', 'catVideo', /\.(mkv|mp4|m4v|webm|avi|mov|ts|wmv|flv|m3u8|mpd)(\?|$)/i], ['music', 'catMusic', /\.(mp3|m4a|flac|ogg|opus|wav|aac)(\?|$)/i], ['compressed', 'catCompressed', /\.(zip|7z|rar|tar|gz|xz|bz2|iso)(\?|$)/i], ['documents', 'catDocuments', /\.(pdf|epub|docx?|xlsx?|pptx?|txt|cbz|cbr|mobi|azw3)(\?|$)/i], ['images', 'catImages', /\.(jpe?g|png|gif|webp|avif|svg)(\?|$)/i], ['programs', 'catPrograms', /\.(apk|apks|xapk|exe|msi|dmg|appimage|deb|rpm)(\?|$)/i], ['torrents', 'grabTorrents', /^magnet:|\.torrent(\?|$)/i]];
/** A grabber project (Prism's): a page, how deep to follow its links, the kind of file wanted — kept to run again. */
export interface GrabProject { url: string; depth: number; below: boolean; kind: string; at: number }
const PKEY = 'kt.grab.projects';
export const grabProjects = (): GrabProject[] => { try { return JSON.parse(localStorage.getItem(PKEY) ?? '[]') as GrabProject[]; } catch { return []; } };
const saveProjects = (l: GrabProject[]) => { try { localStorage.setItem(PKEY, JSON.stringify(l.slice(0, 20))); } catch { /* full */ } };
const FILE_RE = new RegExp(KINDS.map((k) => k[2].source).join('|'), 'i');
/** A page worth following: the same site, under the start's folder if asked, not a file. */
export function followable(href: string, startUrl: string, below: boolean): boolean {
  let a: URL, b: URL; try { a = new URL(href); b = new URL(startUrl); } catch { return false; }
  if (!/^https?:$/.test(a.protocol) || a.host !== b.host || FILE_RE.test(href)) return false;
  if (/\.(css|js|json|xml|rss|ico|woff2?|ttf)(\?|$)/i.test(a.pathname)) return false;
  return !below || a.pathname.startsWith(b.pathname.replace(/[^/]*$/, ''));
}
/** The media a page's HTML names without running it: <video>/<audio> and their sources, og:video and
 *  twitter:player:stream, JSON-LD contentUrl, and media addresses in its scripts (escaped «\/» too); and the picture
 *  its sharing tags name (og:image, twitter:image). The page's own player and its sharing tags are marked (`role`),
 *  with the player's poster — or the sharing picture — as the thumbnail. */
export function mediaInHtml(doc: Document, html: string, page: string): Link[] {
  const out: Link[] = []; const s = new Set<string>(); const title = doc.title.trim();
  const abs = (raw: string | null | undefined): string | undefined => { if (!raw) return undefined; try { const u = new URL(raw.replace(/\\\//g, '/').replace(/\\u0026/gi, '&').replace(/&amp;/g, '&'), page).href; return /^https?:/i.test(u) ? u : undefined; } catch { return undefined; } };
  const ogImage = abs(doc.querySelector('meta[property="og:image"], meta[name="og:image"], meta[property="og:image:url"], meta[name="twitter:image"]')?.getAttribute('content'));
  const add = (raw: string | null | undefined, text: string, kind: 'video' | 'music' | 'images', more: Partial<Link> = {}) => {
    const u = abs(raw); if (!u || s.has(u)) return; s.add(u); out.push({ href: u, text, kind, ...more });
  };
  for (const v of Array.from(doc.querySelectorAll('video, audio'))) { const k = v.tagName === 'AUDIO' ? 'music' : 'video'; const more: Partial<Link> = { role: 'player', thumb: abs(v.getAttribute('poster')) ?? ogImage }; add(v.getAttribute('src'), v.getAttribute('title') ?? title, k, more); for (const x of Array.from(v.querySelectorAll('source[src]'))) add(x.getAttribute('src'), title, k, more); }
  for (const m of Array.from(doc.querySelectorAll('meta[property^="og:video"], meta[name^="og:video"], meta[property="og:audio"], meta[name="twitter:player:stream"], meta[itemprop="contentUrl"], link[rel="video_src"]'))) {
    const u = m.getAttribute('content') ?? m.getAttribute('href') ?? ''; const p = m.getAttribute('property') ?? m.getAttribute('name') ?? '';
    if (/:(type|width|height|duration|tag|release_date)$/.test(p) || !/^(https?:)?\/\//i.test(u)) continue; add(u, title, /audio/.test(p) ? 'music' : 'video', { role: 'og', thumb: ogImage });
  }
  if (ogImage) add(ogImage, title, 'images', { role: 'og', thumb: ogImage });
  for (const sc of Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))) for (const m of sc.textContent?.match(/"contentUrl"\s*:\s*"[^"]+"/g) ?? []) add(m.replace(/^[^:]*:\s*"/, '').replace(/"$/, ''), title, 'video');
  for (const u of (html.match(/https?:(?:\\?\/){2}[^"'\s<>()\\]+(?:\\\/[^"'\s<>()\\]+)*?\.(?:m3u8|mpd|mp4|webm|mkv|m4v|mov|mp3|m4a|flac)(?:\?[^"'\s<>()]*)?/gi) ?? []).slice(0, 300)) add(u, '', /\.(mp3|m4a|flac)(\?|$)/i.test(u) ? 'music' : 'video');
  return out;
}

/** A link found: on a page, or a post's media (with the name to save it under, a thumbnail, and whether it is a
 *  stream for the Video add-on). */
type Link = { href: string; text: string; kind?: string; name?: string; thumb?: string; viaVideo?: boolean; size?: number; est?: boolean; type?: string; status?: number; w?: number; h?: number; dur?: number; role?: 'player' | 'og' | 'article'; from?: 'quote' | 'reply' };
export async function grabberSheet(start = '', project?: GrabProject, pre?: { links: { href: string; text: string; kind?: string }[]; title?: string; ua?: string }): Promise<void> {
  const sh = openSheet(t('grabTitle'), t('close'));
  const url = h('input', { type: 'url', dir: 'ltr', value: project?.url ?? start, placeholder: t('grabPasteHint'), title: t('grabPasteHint'), spellcheck: 'false', autocapitalize: 'off' }) as HTMLInputElement;
  let depth = project?.depth ?? 0; let below = project?.below ?? true;
  const depthPick = h('div', { class: 'chip-row' }, h('span', { class: 'label' }, t('grabDepth')), ...[0, 1, 2, 3].map((d) => h('button', { type: 'button', class: 'chip small' + (d === depth ? ' on' : ''), 'data-d': String(d), onclick: (e: Event) => { depth = d; for (const c of Array.from((e.currentTarget as HTMLElement).parentElement!.querySelectorAll('.chip'))) c.classList.toggle('on', c === e.currentTarget); belowRow.hidden = depth === 0; } }, d === 0 ? t('grabDepth0') : localDigits(d))));
  const belowBox = h('input', { type: 'checkbox', checked: below, onchange: (e: Event) => { below = (e.target as HTMLInputElement).checked; } });
  const belowRow = h('label', { class: 'check-row small', hidden: depth === 0 }, belowBox, h('span', null, t('grabBelow')));
  const projRow = h('div', { class: 'chip-row wrap grab-projects' });
  const chips = h('div', { class: 'chip-row wrap grab-kinds' }); const list = h('div', { class: 'grab-list' }); let links: Link[] = []; let kind = project?.kind ?? ''; const chosen = new Set<string>();
  const go = h('button', { type: 'button', class: 'btn primary', disabled: true }, icon('download'), t('grabAdd')) as HTMLButtonElement;
  const keep = h('button', { type: 'button', class: 'btn text', disabled: true, onclick: () => { const u = url.value.trim(); saveProjects([{ url: u, depth, below, kind, at: Date.now() }, ...grabProjects().filter((x) => x.url !== u)]); drawProjects(); toast(t('grabKept')); } }, icon('star'), t('grabKeep')) as HTMLButtonElement;
  const drawProjects = () => { const ps = grabProjects(); projRow.hidden = !ps.length; projRow.replaceChildren(h('span', { class: 'label' }, t('grabProjects')), ...ps.map((x) => h('span', { class: 'chip small proj' }, h('button', { type: 'button', class: 'proj-go', dir: 'ltr', title: x.url, onclick: () => { url.value = x.url; depth = x.depth; below = x.below; kind = x.kind; belowBox.checked = below; belowRow.hidden = depth === 0; for (const c of Array.from(depthPick.querySelectorAll('.chip'))) c.classList.toggle('on', (c as HTMLElement).dataset.d === String(depth)); void load(); } }, (() => { try { const u = new URL(x.url); return u.host + (u.pathname.length > 1 ? u.pathname.replace(/\/$/, '').slice(-24) : ''); } catch { return x.url; } })()), h('button', { type: 'button', class: 'proj-x', 'aria-label': t('remove'), onclick: () => { saveProjects(grabProjects().filter((p) => p.url !== x.url)); drawProjects(); } }, icon('close'))))); };
  const inBrowser = canBrowse() ? h('button', { type: 'button', class: 'btn tonal small', title: t('grabInBrowser'), onclick: () => { sh.close(); openBrowser(url.value.trim()); } }, icon('globe'), t('browserShort')) : null;
  sh.body.append(projRow, h('form', { class: 'search-form row', onsubmit: (e: Event) => { e.preventDefault(); void load(); } }, url, inBrowser), ...(pre ? [] : [depthPick, belowRow]), chips, list); sh.actions.append(keep, go);
  drawProjects();
  const load = async () => {
    const u = url.value.trim(); if (!/^https?:\/\//i.test(u)) return;
    const status = h('small', { class: 'src' }); list.replaceChildren(h('div', { class: 'center small' }, h('div', { class: 'spinner small' }), status));
    // (A post on X, Bluesky or Reddit: its media read from the site's API, at full quality — no page to crawl.)
    const social = await import('./social'); const feed = social.feedOf(u); const G = await import('./galleries');
    // (A post the social reader knows — an X post among them — goes to it, not to gallery-dl: X refuses gallery-dl
    // without an account, so its GIFs and videos came back broken on a computer.)
    const asPost = await (await import('../links/resolve')).readsAsPost(u); const gal = social.socialOf(u) || asPost || feed ? null : G.galleryOf(u); const isPost = !!social.socialOf(u) || asPost || !!feed || !!gal; depthPick.hidden = isPost; if (isPost) belowRow.hidden = true; else belowRow.hidden = depth === 0;
    // (A picture site: a booru's post or tag search, or — on a computer — any gallery gallery-dl reads.)
    if (gal) {
      status.textContent = ` ${t('grabGallery')}`;
      try { const got = await G.gallery(u); if (!got.items.length) { list.replaceChildren(h('p', { class: 'empty small' }, t('grabSocialNone'))); return; }
        fromPage(got.items.map((x) => ({ href: x.href, text: x.text, kind: x.kind === 'image' ? 'images' : 'video', name: x.name, thumb: x.thumb })));
        list.prepend(h('p', { class: 'hint', dir: 'auto' }, `${got.title} · ${countFiles(got.items.length)}`));
      } catch (e) { list.replaceChildren(h('p', { class: 'empty small' }, t('grabSocialFailed', { error: String((e as Error).message ?? e) }))); }
      return;
    }
    // (A profile, a subreddit or a public Telegram channel: its recent media, newest first — the archiver.)
    if (feed) {
      status.textContent = ` ${t('grabFeed')}`;
      try { const got = await social.socialFeed(u); if (!got.items.length) { list.replaceChildren(h('p', { class: 'empty small' }, t('grabSocialNone'))); return; }
        fromPage(got.items.map((x) => ({ href: x.href, text: x.text, kind: x.kind === 'image' ? 'images' : 'video', name: x.name, thumb: x.thumb, viaVideo: x.viaVideo })));
        list.prepend(h('p', { class: 'hint', dir: 'auto' }, `${got.title} · ${countFiles(got.items.length)}`));
      } catch (e) { list.replaceChildren(h('p', { class: 'empty small' }, t('grabSocialFailed', { error: String((e as Error).message ?? e) }))); }
      return;
    }
    if (isPost) {
      status.textContent = ` ${t('grabSocial')}`;
      try { const R = await import('../links/resolve'); const post = await R.resolveLink(u).catch((e) => { const k = (e as { kind?: string }).kind; if (k === 'empty') return null; if (k === 'unsupported' && /telegramDocument/.test(String((e as { detail?: string }).detail))) throw new Error(t('grabTelegramDoc')); throw k ? new Error(t(R.failKey(k as 'empty') as 'lkFailEmpty')) : e; }); if (!post) { list.replaceChildren(h('p', { class: 'empty small' }, t('grabSocialNone'))); return; }
        fromPage(post.media.map((x) => ({ href: x.href, text: x.text ?? '', kind: x.kind === 'image' ? 'images' : 'video', name: x.name, thumb: x.thumb, viaVideo: x.viaVideo, from: x.role === 'quoted' ? 'quote' as const : x.role === 'reply' ? 'reply' as const : undefined, w: x.width, h: x.height, dur: x.duration })), true);
        list.prepend(h('p', { class: 'hint', dir: 'auto' }, [post.author, post.text].filter(Boolean).join(' · ')));
      } catch (e) { list.replaceChildren(h('div', { class: 'empty small' }, h('p', null, t('grabSocialFailed', { error: String((e as Error).message ?? e) })), ...(canBrowse() ? [h('button', { type: 'button', class: 'btn primary small', onclick: () => { sh.close(); openBrowser(u); } }, icon('globe'), t('grabInBrowser'))] : []))); }
      return;
    }
    const pages: [string, number][] = [[u, 0]]; const visited = new Set<string>([u.split('#')[0]]); const seen = new Set<string>(); links = []; let read = 0; let firstErr: unknown = null;
    const MAX_PAGES = 60;
    while (pages.length && read < MAX_PAGES && sh.el.isConnected) {
      const [page, d] = pages.shift()!; read++; status.textContent = ` ${t('grabReading', { n: localDigits(read), files: localDigits(links.length) })}`;
      let r; try { r = await request(page); if (r.status >= 400) throw new Error(`HTTP ${r.status}`); } catch (e) { if (read === 1) firstErr = e; continue; }
      if (r.headers['content-type'] && !/html|xml|text/i.test(r.headers['content-type'])) continue;
      const doc = new DOMParser().parseFromString(r.body, 'text/html');
      // (The videos a plain read can see: the page's own players, its sharing tags, its structured data, and media
      // addresses written in its scripts — the same reading the app's browser does, without running the page.)
      if (d === 0) for (const m of mediaInHtml(doc, r.body, page)) if (!seen.has(m.href)) { seen.add(m.href); links.push(m); }
      // (MEGA links written as text — a forum post, a paste, a script — not only as links.)
      // (Google Drive's too: a file, a folder, a Doc.)
      { const text = r.body.replace(/&amp;/g, '&').replace(/\\\//g, '/'); const { megaLinks } = await import('./mega'); const { driveLinks } = await import('./gdrive');
        for (const m of megaLinks(text)) if (!seen.has(m)) { seen.add(m); links.push({ href: m, text: 'MEGA', kind: 'mega' }); }
        for (const m of driveLinks(text)) if (!seen.has(m) && !seen.has(m.split('#')[0])) { seen.add(m); links.push({ href: m, text: 'Google Drive', kind: 'gdrive' }); } }
      for (const el of Array.from(doc.querySelectorAll('a[href], source[src], video[src], audio[src], img[src]'))) {
        const raw = el.getAttribute('href') ?? el.getAttribute('src') ?? ''; let href: string;
        try { href = raw.startsWith('magnet:') ? raw : new URL(raw, page).href; } catch { continue; }
        if (/^(javascript|mailto|tel|data):/i.test(href)) continue;
        // (A MEGA link's key is after «#»: kept, or the link opens nothing.)
        const bare = /mega(?:\.co)?\.nz\//i.test(href) ? href : href.split('#')[0];
        if (depth > d && el.tagName === 'A' && followable(bare, u, below) && !visited.has(bare)) { visited.add(bare); pages.push([bare, d + 1]); }
        if (seen.has(bare) || bare === page.split('#')[0]) continue;
        // (Pages followed are not offered as files; with no depth, everything the page links to is, as before.)
        if (depth > 0 && !FILE_RE.test(bare)) continue;
        // (What ranks it: a picture's size as written, whether it is in the page's article, a link's own picture.)
        const img = el.tagName === 'IMG' ? el : el.tagName === 'A' ? el.querySelector('img[src]') : null; const dim = (n: string) => { const v = parseInt(img?.getAttribute(n) ?? '', 10); return v > 0 ? v : undefined; };
        let thumb: string | undefined; try { thumb = img ? new URL(img.getAttribute('src')!, page).href : undefined; } catch { /* none */ }
        seen.add(bare); links.push({ href: bare, text: (el.textContent ?? '').trim() || safeDecode(bare.split('?')[0].split('/').pop() ?? bare), thumb: thumb && /^https?:/.test(thumb) ? thumb : undefined, w: el.tagName === 'IMG' ? dim('width') : undefined, h: el.tagName === 'IMG' ? dim('height') : undefined, role: el.closest('article, main, figure, [role="main"]') ? 'article' : undefined, from: roleOf(el) === 'reply' ? 'reply' : undefined });
      }
    }
    if (firstErr && !links.length) { list.replaceChildren(h('p', { class: 'empty small' }, String((firstErr as Error).message ?? firstErr))); return; }
    const want = kind; fromPage(links); if (want && links.some((x) => kindL(x) === want)) { kind = want; chosen.clear(); for (const x of visible()) if (x.from !== 'reply') chosen.add(x.href); draw(); }
    if (!links.length && canBrowse()) list.replaceChildren(h('div', { class: 'empty small' }, h('p', null, t('grabNothing')), h('button', { type: 'button', class: 'btn primary small', onclick: () => { sh.close(); openBrowser(u); } }, icon('globe'), t('grabInBrowser'))));
    if (read > 1) list.prepend(h('p', { class: 'hint' }, t('grabRead', { n: localDigits(read), files: localDigits(links.length) })));
    // (A video the page plays by script, from a site yt-dlp knows: the Video add-on finds it where a read cannot.)
    const vid = await import('../video/ytdlp');
    if (vid.videoEnabled()) list.prepend(h('button', { type: 'button', class: 'dest-row grab-ytdlp', onclick: () => { sh.close(); void import('../views/add').then((m) => m.addSheet(u)); } }, icon('film'), h('span', { class: 'grow' }, h('span', null, t('grabYtdlp')), h('small', { class: 'src' }, t('grabYtdlpHint')))));
  };
  /** The kinds found, with «All» first and the links that are none of them (pages) under «Other». */
  const kindOf = (href: string) => KINDS.find((k) => k[2].test(href))?.[0] ?? 'other';
  const kindL = (x: Link) => x.kind ?? kindOf(x.href);
  const sizeChips = () => (links.some((x) => x.size) ? [h('span', { class: 'chip-sep' }), ...([0, 1, 10, 100] as const).map((mb) => h('button', { type: 'button', class: 'chip small' + (minBytes === mb * 1048576 ? ' on' : ''), onclick: () => { minBytes = mb * 1048576; drawChips(lastCounts); draw(); } }, mb ? `≥ ${localDigits(String(mb))} MB` : t('grabAnySize')))] : []);
  let lastCounts: readonly (readonly [string, string, number])[] = [];
  const drawChips = (counts: readonly (readonly [string, string, number])[]) => (lastCounts = counts, chips.replaceChildren(
    h('button', { type: 'button', class: 'chip small' + (kind === '' ? ' on' : ''), onclick: () => { kind = ''; drawChips(counts); draw(); } }, `${t('allFiles')} · ${localDigits(links.length)}`),
    ...counts.map(([k, label, n]) => h('button', { type: 'button', class: 'chip small' + (kind === k ? ' on' : ''), onclick: () => { kind = k; showAll = false; chosen.clear(); for (const x of visible()) if (x.from !== 'reply') chosen.add(x.href); drawChips(counts); draw(); } }, `${t(label as 'catVideo')} · ${localDigits(n)}`)), ...sizeChips()));
  let minBytes = 0;
  const shown = () => (kind ? links.filter((x) => kindL(x) === kind) : links).filter((x) => !minBytes || (x.size ?? 0) >= minBytes);
  // (The page's own content first; ads, icons, avatars and tiny pictures put away until «Show everything».)
  let showAll = false;
  // (A post's media keep the post's own order — main, quoted, replies —; a page's are ranked.)
  let ordered = false;
  const visible = () => { if (ordered) { const xs = shown(); return [...xs.filter((x) => !x.from), ...xs.filter((x) => x.from === 'quote'), ...xs.filter((x) => x.from === 'reply')]; } const r = rankLinks(shown()); return showAll ? [...r.main, ...r.rest] : r.main; };
  const isPic = (x: Link) => kindL(x) === 'images' || /\.(jpe?g|png|gif|webp|avif|bmp)(\?|#|$)/i.test(x.href);
  const thumbOf = (x: Link): Element => { const src = x.thumb ?? (isPic(x) ? x.href : undefined); const glyph = () => { const g = icon(kindL(x) === 'video' || kindL(x) === 'music' || x.viaVideo ? 'film' : isPic(x) ? 'image' : 'file'); g.setAttribute('class', 'grab-thumb'); return g; };
    return src ? h('img', { class: 'grab-thumb', src, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', onerror: (e: Event) => { (e.target as HTMLElement).replaceWith(glyph()); } }) : glyph(); };
  const host = (u: string) => { try { return new URL(u).host; } catch { return ''; } };
  const sync = () => {
    go.disabled = !chosen.size; go.lastChild!.textContent = t('grabAddN', { n: nFiles(chosen.size) });
    const bar = list.querySelector<HTMLElement>('.grab-bar'); if (!bar) return; const xs = visible(); const picked = xs.filter((x) => chosen.has(x.href)).length; const [all, none] = bar.querySelectorAll('button');
    all.disabled = picked === xs.length; none.disabled = !picked; bar.querySelector('.grab-count')!.textContent = t('grabSelectedN', { n: localDigits(picked) });
  };
  const row = (x: Link) => { const nm = x.name ?? safeDecode(((/[?&](?:f|filename|name|file)=([^&]+)/.exec(x.href)?.[1]) ?? x.href.split('?')[0].split('/').pop() ?? x.href).replace(/\+/g, ' ')); return h('label', { class: 'check-row file-row grab-row' }, h('input', { type: 'checkbox', checked: chosen.has(x.href), onchange: (e: Event) => { if ((e.target as HTMLInputElement).checked) chosen.add(x.href); else chosen.delete(x.href); sync(); } }),
        thumbOf(x),
        h('span', { class: 'grow' }, h('span', { class: 'result-title', dir: 'auto' }, x.text && x.text.length < 120 && x.text !== x.href ? x.text : nm || x.href), x.from === 'quote' ? h('small', { class: 'grab-from' }, t('postFromQuote')) : x.from === 'reply' && x.name ? h('small', { class: 'grab-from' }, x.name) : null, h('small', { class: 'src', dir: 'ltr' }, ...((): (string | HTMLElement)[] => { /* (D5: the file's name isolated — a right-to-left name read in its own order inside this left-to-right line) */ const rest = [host(x.href), tileMeta({ kind: isPic(x) ? 'image' : 'video', width: x.w, height: x.h, duration: x.dur }), x.size ? (x.est ? '~' : '') + formatBytes(x.size) : '', x.type && !/octet-stream/.test(x.type) ? x.type.replace(/^application\//, '') : '', x.status ? `HTTP ${x.status}` : ''].filter(Boolean).join(' · '); return nm && nm !== x.text ? [h('bdi', null, nm), rest ? ` · ${rest}` : ''] : [rest]; })()))); };
  const draw = () => {
    const xs = visible(); const away = shown().length - xs.length;
    const picked = xs.filter((x) => chosen.has(x.href)).length;
    list.replaceChildren(h('div', { class: 'grab-bar' },
        h('button', { type: 'button', class: 'btn text small', disabled: picked === xs.length, onclick: () => { xs.forEach((x) => chosen.add(x.href)); draw(); } }, t('grabSelectAll', { n: localDigits(xs.length) })),
        h('button', { type: 'button', class: 'btn text small', disabled: !picked, onclick: () => { xs.forEach((x) => chosen.delete(x.href)); draw(); } }, t('grabSelectNone')),
        h('span', { class: 'grab-count' }, t('grabSelectedN', { n: localDigits(picked) }))),
      ...xs.filter((x) => x.from !== 'reply').slice(0, 600).map((x) => row(x)),
      ...(xs.some((x) => x.from === 'reply') ? [h('details', { class: 'grab-replies lk-replies' }, h('summary', { class: 'lk-sum' }, icon('chevronDown'), h('span', null, t('lkReplies', { n: nFiles(xs.filter((x) => x.from === 'reply').length) }))), ...xs.filter((x) => x.from === 'reply').slice(0, 600).map((x) => row(x)))] : []),
      ...(away > 0 ? [h('button', { type: 'button', class: 'btn text small grab-more', onclick: () => { showAll = true; draw(); } }, t('grabShowAll', { n: localDigits(away) }))] : []),
      ...(showAll && rankLinks(shown()).rest.length ? [h('button', { type: 'button', class: 'btn text small grab-more', onclick: () => { showAll = false; draw(); } }, t('grabShowMain'))] : []));
    sync();
  };
  /** `whole`: one post's media, shown together (all kinds) as one set. */
  const fromPage = (ls: Link[], whole = false) => {
    const seen = new Set<string>(); links = [];
    for (const l of ls) { const bare = l.href.startsWith('magnet:') || /mega(?:\.co)?\.nz\//i.test(l.href) ? l.href : l.href.split('#')[0]; if (seen.has(bare) || /^(javascript|mailto|tel|data):/i.test(bare)) continue; seen.add(bare); links.push({ ...l, href: bare, text: (l.text ?? '').trim(), kind: l.kind && KINDS.some((k) => k[0] === l.kind) ? l.kind : undefined }); }
    const counts = [...KINDS.map(([k, label]) => [k, label, links.filter((x) => kindL(x) === k).length] as const), ['other', 'grabOther', links.filter((x) => kindL(x) === 'other').length] as const].filter((x) => x[2] > 0);
    ordered = whole; kind = whole ? '' : counts.find((c) => c[0] !== 'other')?.[0] ?? ''; showAll = false; chosen.clear(); for (const x of visible()) if (x.from !== 'reply') chosen.add(x.href);
    keep.disabled = false; drawChips(counts); draw();
  };
  // Links handed by a page opened in the app's browser (its scripts ran: what a plain read misses is there).
  const hdrs: Record<string, string> = {}; if (pre?.ua) hdrs['User-Agent'] = pre.ua; if (pre && start) hdrs.Referer = start;
  // (A post's media keep the names given them; a stream — a Bluesky or Reddit video — goes to the Video add-on.)
  go.addEventListener('click', async () => {
    go.disabled = true;
    const { n, noVideo } = await addGrabbed([...chosen].map((href) => links.find((x) => x.href === href) ?? { href, text: '' }), pre ? hdrs : undefined);
    toast(t('grabAdded', { n: nFiles(n) })); if (noVideo) toast(t('grabNeedsVideo'), 'error', 6000); sh.close();
  });
  if (pre) { if (pre.title) sh.body.prepend(h('p', { class: 'hint', dir: 'auto' }, pre.title)); fromPage(pre.links); }
  else if (start) void load();
}

/* ---------- what a ZIP holds, before downloading it ---------- */
export async function remoteZipEntries(url: string): Promise<{ total: number; entries: { path: string; size: number }[] } | null> {
  const head = await request(url, { method: 'HEAD' }).catch(() => null); const len = Number(head?.headers?.['content-length'] ?? head?.headers?.['Content-Length'] ?? 0);
  if (!len || len < 22) return null;
  const tailLen = Math.min(len, 65557 + 22);
  const tail = await request(url, { headers: { Range: `bytes=${len - tailLen}-${len - 1}` }, binary: true }).catch(() => null); if (!tail || (tail.status !== 206 && tail.status !== 200)) return null;
  let tb = Uint8Array.from(atob(tail.body), (c) => c.charCodeAt(0)); if (tail.status === 200 && tb.length === len) tb = tb.subarray(len - tailLen);
  const dv = new DataView(tb.buffer, tb.byteOffset, tb.byteLength); let eocd = -1; for (let i = tb.length - 22; i >= 0; i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; } if (eocd < 0) return null;
  let count = dv.getUint16(eocd + 10, true), cdSize = dv.getUint32(eocd + 12, true), cdOff = dv.getUint32(eocd + 16, true);
  if ((cdOff === 0xffffffff || count === 0xffff) && eocd >= 20 && dv.getUint32(eocd - 20, true) === 0x07064b50) {
    const z64 = Number(dv.getBigUint64(eocd - 12, true)); const r = await request(url, { headers: { Range: `bytes=${z64}-${z64 + 55}` }, binary: true }).catch(() => null); if (!r) return null; const zb = Uint8Array.from(atob(r.body), (c) => c.charCodeAt(0)); const zd = new DataView(zb.buffer); count = Number(zd.getBigUint64(32, true)); cdSize = Number(zd.getBigUint64(40, true)); cdOff = Number(zd.getBigUint64(48, true));
  }
  let cd: Uint8Array; const tailStart = len - tailLen;
  if (cdOff >= tailStart) cd = tb.subarray(cdOff - tailStart, cdOff - tailStart + cdSize);
  else { if (cdSize > 8 << 20) return null; const r = await request(url, { headers: { Range: `bytes=${cdOff}-${cdOff + cdSize - 1}` }, binary: true }).catch(() => null); if (!r || r.status !== 206) return null; cd = Uint8Array.from(atob(r.body), (c) => c.charCodeAt(0)); }
  const c = new DataView(cd.buffer, cd.byteOffset, cd.byteLength); const out: { path: string; size: number }[] = []; let p = 0, total = 0;
  for (let i = 0; i < count && p + 46 <= cd.length; i++) {
    if (c.getUint32(p, true) !== 0x02014b50) break; const flags = c.getUint16(p + 8, true); let usize = c.getUint32(p + 24, true); const nl = c.getUint16(p + 28, true), xl = c.getUint16(p + 30, true), cl = c.getUint16(p + 32, true);
    const name = new TextDecoder(flags & 0x800 ? 'utf-8' : 'latin1').decode(cd.subarray(p + 46, p + 46 + nl));
    if (usize === 0xffffffff) { let xp = p + 46 + nl; const xe = xp + xl; while (xp + 4 <= xe) { if (c.getUint16(xp, true) === 1) { usize = Number(c.getBigUint64(xp + 4, true)); break; } xp += 4 + c.getUint16(xp + 2, true); } }
    if (!name.endsWith('/')) { out.push({ path: name, size: usize }); total += usize; } p += 46 + nl + xl + cl;
  }
  return { total, entries: out };
}

export const categoryLabelOf = (name: string) => categoryOf(name).name;

/** Links picked from a page or a post added as downloads: a stream's playlist (HLS, DASH) or a link the Video add-on
 *  reads goes to yt-dlp, a file as it is, each keeping the name given it. `hdrs`: what the app's browser sent. */
export async function addGrabbed(list: { href: string; text?: string; name?: string; viaVideo?: boolean }[], hdrs?: Record<string, string>): Promise<{ n: number; noVideo: number }> {
  let n = 0; let noVideo = 0;
  const vid = await import('../video/ytdlp'); const { preferredFormat, nativeHls } = await import('../views/addVideo');
  for (const l of list) {
    const href = l.href;
    try {
      // (A stream's playlist or manifest — HLS, DASH — is a list of pieces, not the video: yt-dlp joins them.)
      if (!l.viaVideo && nativeHls(href)) { const q = getSettings().videoQuality; await getEngine().add({ source: hdrs ? { url: href, headers: hdrs } : { url: href }, name: l.name, connections: 8, meta: { hls: true, quality: /^\d+$/.test(q) ? `${q}p` : undefined } }); n++; continue; }
      if (l.viaVideo || /\.(m3u8|mpd)(\?|#|$)/i.test(href)) { if (!vid.videoEnabled()) { noVideo++; continue; } await getEngine().add({ source: { url: href }, video: { ...preferredFormat(), title: l.text || undefined, embedThumb: getSettings().videoEmbedThumb, ...(hdrs && !l.viaVideo ? { headers: hdrs } : {}) } }); n++; continue; }
      const [src] = parseSources(href); if (src) { await getEngine().add({ source: src.url && hdrs ? { ...src, headers: hdrs } : src, name: l.name, connections: 8 }); n++; }
    } catch { /* the next */ }
  }
  return { n, noVideo };
}
