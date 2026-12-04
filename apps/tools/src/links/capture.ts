// What the 🔗 sheet adds, where it goes: a picture straight into the Capture gallery (its own bytes, as the site gave
// them: original quality and format), filed under its post; a video as an episode of Capture (downloaded first; its
// run waits until the file is whole); or anything sent to Downloads instead. The post's link, its author and its text
// go with each item, nothing else. File names follow one safe pattern: «author id-n.ext».
import { request } from '../http';
import type { Picked } from './list';

/** A safe file name from a post: no path signs, no control characters, short. */
export function safeName(p: Picked, i: number): string {
  const m = p.m; const ext = (/\.([a-z0-9]{2,5})(?:[?#]|$)/i.exec(m.name ?? '')?.[1] ?? /\.([a-z0-9]{2,5})(?:[?#]|$)/i.exec(new URL(m.href, 'https://x.invalid/').pathname)?.[1] ?? (m.kind === 'image' ? 'jpg' : 'mp4')).toLowerCase();
  const stem0 = (m.name ? m.name.replace(/\.[a-z0-9]{2,5}$/i, '') : `${(p.post.author ?? '').replace(/^[@/]+|^u\//, '') || 'link'} ${i + 1}`);
  // eslint-disable-next-line no-control-regex
  const stem = stem0.replace(/[\u0000-\u001f\\/:*?"<>|]+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '').replace(/\s+/g, ' ').slice(0, 90) || 'link';
  return `${stem}.${ext === 'jpeg' ? 'jpg' : ext}`;
}
const unique = (name: string, taken: Set<string>): string => { if (!taken.has(name.toLowerCase())) { taken.add(name.toLowerCase()); return name; } const m = /^(.*?)(\.[^.]+)?$/.exec(name)!; for (let k = 2; ; k++) { const n = `${m[1]} (${k})${m[2] ?? ''}`; if (!taken.has(n.toLowerCase())) { taken.add(n.toLowerCase()); return n; } } };
const b64bytes = (b64: string) => { const s = atob(b64); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };

/** What a picture's own bytes say it is (its name follows them: a PNG stays a PNG). */
export function sniff(b: Uint8Array): string | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpg';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'gif';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'webp';
  if (b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) { const brand = String.fromCharCode(b[8], b[9], b[10], b[11]); return /avi[fs]/.test(brand) ? 'avif' : /hei[cx]|mif1/.test(brand) ? 'heic' : null; }
  return null;
}
const extOfType = (ct: string): string | null => (/png/i.test(ct) ? 'png' : /jpe?g/i.test(ct) ? 'jpg' : /gif/i.test(ct) ? 'gif' : /webp/i.test(ct) ? 'webp' : /avif/i.test(ct) ? 'avif' : null);
const withExt = (name: string, ext: string | null): string => (ext ? name.replace(/\.[a-z0-9]{2,5}$/i, '') + '.' + ext : name);

export interface AddReport { pics: number; known: number; eps: number; sent: number; noVideo: number; failed: number }

/** Pictures into the gallery, videos into Capture as episodes (or every pick to Downloads with `toDownloads`). */
/** Tools 0.25.1: how far the pictures are (which of how many, the bytes come so far — a picture's own size is known
 *  only once it is in, so the batch's share is counted in pictures), and whether to stop. */
export interface AddProgress { onProgress?(s: { done: number; item: { i: number; n: number; share: number } }): void; isCancelled?(): boolean }
export async function addPicked(ps: Picked[], o: { toDownloads?: boolean } & AddProgress = {}): Promise<AddReport> {
  const rep: AddReport = { pics: 0, known: 0, eps: 0, sent: 0, noVideo: 0, failed: 0 };
  const pics = o.toDownloads ? [] : ps.filter((p) => p.m.kind === 'image' || (p.m.kind === 'gif' && !p.m.viaVideo && /\.(gif|webp|png)(\?|$)/i.test(p.m.href)));
  const rest = ps.filter((p) => !pics.includes(p));
  if (pics.length) await savePictures(pics, rep, o);
  if (rest.length && !o.isCancelled?.()) await sendVideos(rest, rep, !!o.toDownloads);
  return rep;
}

async function savePictures(ps: Picked[], rep: AddReport, pr: AddProgress = {}): Promise<void> {
  const { captureIO } = await import('../capture/io'); const L = await import('../capture/live'); const { addLinkPictures } = await import('../capture/library');
  const io = captureIO(); const web = io.kind === 'web';
  const dir = web ? 'web:links' : io.join(await io.defaultDir(), 'Links');
  if (!web) await io.mkdir(dir).catch(() => undefined);
  const taken = new Set((web ? [] : await io.names(dir)).map((x) => x.toLowerCase()));
  // (Each post's pictures together, under that post.)
  const byPost = new Map<string, Picked[]>(); for (const p of ps) (byPost.get(p.post.link) ?? byPost.set(p.post.link, []).get(p.post.link)!).push(p);
  const had = new Set(L.getLib().episodes.flatMap((e) => e.batches.flatMap((b) => b.items.map((x) => x.from?.href))));
  const all: string[] = []; const n = ps.length; let k = 0; let bytesIn = 0;
  const tell = () => pr.onProgress?.({ done: bytesIn, item: { i: Math.min(n, k + 1), n, share: k / n } }); tell();
  for (const [, group] of byPost) {
    if (pr.isCancelled?.()) break;
    const saved: { path: string; name: string; href: string }[] = [];
    for (const [i, p] of group.entries()) {
      if (pr.isCancelled?.()) break;
      if (had.has(p.m.href)) { rep.known++; k++; tell(); continue; }
      try {
        const r = await request(p.m.href, { binary: true, timeoutMs: 60_000 }); if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
        const bytes = b64bytes(r.body); const kind = sniff(bytes) ?? extOfType(r.headers?.['content-type'] ?? r.headers?.['Content-Type'] ?? '');
        const name = unique(withExt(safeName(p, (p.m.n ?? i + 1) - 1), kind), taken); const path = io.join(dir, name);
        if (web) (await import('../capture/webkeep')).putWeb(path, bytes); else await io.write(path, bytes);
        saved.push({ path, name, href: p.m.href }); all.push(path); bytesIn += bytes.length;
      } catch { rep.failed++; }
      k++; tell();
    }
    if (!saved.length) continue; const post = group[0].post;
    const r = addLinkPictures(L.getLib(), { link: post.link, author: post.author, text: post.text?.slice(0, 280) }, dir, saved); L.setLib(r.lib); rep.pics += r.added.length; rep.known += r.known;
  }
  if (!web && all.length) void (await import('../capture/io')).scanMedia(all);
}

async function sendVideos(ps: Picked[], rep: AddReport, toDownloads: boolean): Promise<void> {
  const { getEngine, parseSources } = await import('../engine'); const Y = await import('../video/ytdlp'); const { preferredFormat, nativeHls } = await import('../views/addVideo');
  const { localPathOf } = await import('../engine/localPath'); const { getSettings } = await import('../settings');
  const eps: { src: string; name: string; task: { id: string; file: number }; cached?: boolean }[] = [];
  // (Tools 0.25.1: a video for Capture kept in the app's cache — the default —, or saved to the device as before, or asked.)
  let place: 'cache' | 'phone' = 'phone'; let cacheDir: string | undefined;
  if (!toDownloads && ps.some((p) => p.m.kind !== 'image')) {
    const K = await import('../capture/keep'); const L = await import('../capture/live'); let c: 'cache' | 'phone' | 'ask' | null = K.linkVideoChoice(L.prefs());
    if (c === 'ask') c = await (await import('../capture/keepui')).askVideoPlace(); if (!c) return; place = c;
    if (place === 'cache') { const IO = await import('../capture/io'); const w = await IO.workDir().catch(() => ''); if (w) { cacheDir = IO.captureIO().join(w, 'videos'); await IO.captureIO().mkdir(cacheDir).catch(() => undefined); } else place = 'phone'; }
  }
  for (const [i, p] of ps.entries()) {
    const name = safeName(p, i); const href = p.m.href; const dir = place === 'cache' && p.m.kind !== 'image' ? cacheDir : undefined;
    try {
      let task;
      if (!p.m.viaVideo && nativeHls(href)) task = await getEngine().add({ source: { url: href }, name, connections: 8, meta: { hls: true }, ...(dir ? { dir } : {}) });
      else if (p.m.viaVideo || /\.(m3u8|mpd)(\?|#|$)/i.test(href)) { if (!Y.videoEnabled()) { rep.noVideo++; continue; } const f = preferredFormat(); task = await getEngine().add({ source: { url: href }, ...(dir ? { dir } : {}), video: { ...f, ...(p.variant?.id && p.variant !== p.m.variants?.[0] ? { format: p.variant.id, label: p.variant.label ?? f.label } : {}), title: p.post.text || undefined, embedThumb: getSettings().videoEmbedThumb } }); }
      else { const [src] = parseSources(p.variant?.href ?? href); if (!src) { rep.failed++; continue; } task = await getEngine().add({ source: src, name, connections: 8, ...(dir ? { dir } : {}) }); }
      rep.sent++;
      if (!toDownloads && task && p.m.kind !== 'image') { const path = localPathOf(task, 0) ?? (task.dir ? `${task.dir.replace(/[\\/]+$/, '')}/${task.name || name}` : ''); if (path) eps.push({ src: path, name: task.name || name, task: { id: task.id, file: 0 }, ...(dir ? { cached: true } : {}) }); }
    } catch { rep.failed++; }
  }
  if (eps.length) { const L = await import('../capture/live'); const r = await L.addFiles(eps); rep.eps += r.added.length; rep.sent -= r.added.length; }
}
