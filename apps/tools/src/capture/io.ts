// Capture — the platform side: who decodes the video and where the files go.
// - PC (the shell): ffmpeg (the pack's, or the computer's) for the scan, the exact frames and the subtitles drawn in
//   (libass through `subtitles=`, the video's own fonts dumped beside it); files written to the chosen path.
// - Android: the same ffmpeg program from the ffmpeg pack (KtPlugin.ffmpeg); files written to the chosen folder.
// - Web build: only what its <video> decodes, frame by frame through a canvas; the batch handed over as one zip.
// Nothing here decides what to take — that is analyze.ts and pick.ts.
import { ktPlugin } from '../native';
import type { Chapter } from './types';

export interface ProbeInfo { duration: number; width: number; height: number; fps: number; codec: string; chapters: Chapter[]; subs: { index: number; codec: string; title?: string; lang?: string }[]; fonts: { index: number; filename: string }[]; /** Pixels that are not square: their width over their height. */ sar?: number; /** Filmed on its side: shown a quarter turn round, its sides swapped. */ turned?: boolean }
export interface Gray { gray: Uint8Array; rgb: Uint8Array; count: number; w: number; h: number; cw: number; ch: number }
/** What libass needs for one batch: the subtitle file and the fonts folder. */
export interface SubPlan { assPath: string; fontsDir: string }
export interface FrameAsk { width: number; format: 'png' | 'jpg' | 'webp'; quality: number; subs?: SubPlan | null; /** Also give back a small JPEG of this width (for the preview and the grid). */ tile?: number; /** Write the still here (a path; PC and Android). */ out?: string }
export interface CaptureIO {
  kind: 'pc' | 'android' | 'web';
  /** Whether frames can be taken here at all (PC/Android: ffmpeg; web: a decodable <video>). */
  ready(): Promise<{ ok: boolean; why?: string }>;
  probe(src: string): Promise<ProbeInfo>;
  /** `len` seconds from `from`, `fps` samples a second: grey 160×90 and colour 16×9 frames, back to back. */
  scan(src: string, from: number, len: number, fps: number, id: string): Promise<Gray>;
  /** One exact frame: written to `out` and/or a small tile returned (PC/Android); the encoded bytes (web). */
  frame(src: string, t: number, o: FrameAsk, id: string): Promise<{ tile?: Uint8Array; bytes?: Uint8Array }>;
  /** Several exact frames in one ffmpeg run (PC and Android), in order; one that fails makes them again one by one. */
  frames?(src: string, items: { t: number; o: FrameAsk }[], id: string, cancelled?: () => boolean): Promise<{ tile?: Uint8Array }[]>;
  cancel(id: string): Promise<void>;
  /* ---- files (PC/Android) ---- */
  join(dir: string, name: string): string;
  names(dir: string): Promise<string[]>;
  mkdir(dir: string): Promise<void>;
  write(path: string, bytes: Uint8Array): Promise<void>;
  rename(path: string, name: string): Promise<string>;
  remove(path: string): Promise<void>;
  open(path: string): Promise<void>;
  defaultDir(): Promise<string>;
  pickDir(): Promise<string | null>;
  temp(name: string, text: string): Promise<string>;
  tempBytes(name: string, bytes: Uint8Array, sub: string): Promise<string>;
  read(path: string): Promise<Uint8Array | null>;
  /** A work folder made by `tempBytes(…, sub)` removed with all it holds, once done with (never through the bin). */
  dropTemp(dir: string): Promise<void>;
  /** The video's attachments written into `dir`. */
  dumpFonts(src: string, fonts: ProbeInfo['fonts'], dir: string, id: string): Promise<string[]>;
  /** ffmpeg run as asked (its exit code and log); PC and Android only. */
  ff(args: string[], id: string): Promise<{ code: number; log: string }>;
}

type FfRun = (o: { id: string; args: string[] }) => Promise<{ code: number; log: string }>;
type Desk = { ffmpeg: FfRun; ffmpegCancel(id: string): Promise<void>; ffprobe(p: string): Promise<unknown>; ffmpegAvailable?(): Promise<{ ok: boolean; why?: string }>; writeTemp(n: string, t: string): Promise<string>; writeTempBytes(o: { name: string; b64: string; sub?: string }): Promise<string>; readFile(p: string): Promise<ArrayBuffer>; removeFile(p: string): Promise<unknown>; deletePath?(p: string): Promise<unknown>; filesMkdir(o: { path: string }): Promise<{ ok: boolean; path: string }>; filesRename(o: { path: string; name: string }): Promise<{ ok: boolean; path: string }>; listDir(p: string): Promise<unknown>; filesStat?(o: { path: string }): Promise<Stat>; writeBytes?(o: { path: string; b64: string }): Promise<unknown>; openPath(p: string): Promise<unknown>; defaultDir(): Promise<unknown>; pickDir(): Promise<unknown> };
type Plug = { ffmpeg(o: { id: string; args: string[] }): Promise<{ code: number; log: string }>; ffmpegCancel(o: { id: string }): Promise<void>; ffprobe(o: { path: string }): Promise<{ json: string }>; writeTemp(o: { name: string; text: string }): Promise<{ path: string }>; writeTempBytes(o: { name: string; b64: string; sub?: string }): Promise<{ path: string }>; uriRead(o: { path: string; offset?: number; max?: number }): Promise<{ b64: string; size: number; whole: boolean }>; uriWrite(o: { path: string; b64: string }): Promise<unknown>; deletePath(o: { path: string }): Promise<unknown>; filesMkdir(o: { path: string }): Promise<unknown>; filesRename(o: { path: string; name: string }): Promise<{ path?: string }>; filesList(o: { path: string }): Promise<unknown>; filesStat?(o: { path: string }): Promise<Stat>; openWith?(o: { path: string; mime: string; title: string }): Promise<void>; mediaScan?(o: { path: string }): Promise<void>; pickDir(): Promise<{ dir: string }>; clipsDir(): Promise<{ dir: string }> };
const desk = (): Desk | null => { const d = window.kurokawaTools as unknown as Partial<Desk> | undefined; return d?.ffmpeg && d.readFile ? (d as Desk) : null; };
const plug = (): Plug | null => { const p = ktPlugin() as unknown as Plug | null; return p?.ffmpeg ? p : null; };

export const b64of = (b: Uint8Array): string => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
export const bytesOf = (b64: string): Uint8Array => { const s = atob(b64); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
/** A path as libass's filter option wants it (the escapes of the filter graph). */
export const filterPath = (p: string): string => p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'").replace(/\[/g, '\\[').replace(/\]/g, '\\]').replace(/,/g, '\\,').replace(/;/g, '\\;');
const sec = (x: number) => (Math.max(0, x)).toFixed(3);
export const GW = 160, GH = 90, CW = 16, CH = 9;

/** ffprobe's JSON read into what Capture needs. */
export function readProbe(j: unknown): ProbeInfo {
  const o = (j ?? {}) as { streams?: { index: number; codec_type?: string; codec_name?: string; width?: number; height?: number; avg_frame_rate?: string; r_frame_rate?: string; sample_aspect_ratio?: string; side_data_list?: { rotation?: number }[]; tags?: Record<string, string> }[]; format?: { duration?: string }; chapters?: { start_time?: string; end_time?: string; tags?: { title?: string } }[] };
  const st = o.streams ?? []; const v = st.find((s) => s.codec_type === 'video' && !/png|mjpeg|bmp/i.test(s.codec_name ?? '')) ?? st.find((s) => s.codec_type === 'video');
  const rate = (r?: string) => { const [a, b] = (r ?? '').split('/').map(Number); return a && b ? a / b : 0; };
  const [sw, sh] = (v?.sample_aspect_ratio ?? '').split(':').map(Number); const sar = sw && sh ? sw / sh : 1; const turn = Math.abs(Number(v?.side_data_list?.find((x) => x.rotation !== undefined)?.rotation ?? v?.tags?.rotate) || 0) % 180;
  return {
    duration: Number(o.format?.duration) || 0, width: v?.width ?? 0, height: v?.height ?? 0, fps: rate(v?.avg_frame_rate) || rate(v?.r_frame_rate) || 24, codec: v?.codec_name ?? '',
    chapters: (o.chapters ?? []).map((c) => ({ start: Number(c.start_time) || 0, end: Number(c.end_time) || 0, title: c.tags?.title ?? '' })),
    subs: st.filter((s) => s.codec_type === 'subtitle').map((s) => ({ index: s.index, codec: s.codec_name ?? '', title: s.tags?.title, lang: s.tags?.language })),
    fonts: st.filter((s) => s.codec_type === 'attachment' && (/font|truetype|opentype/i.test(s.tags?.mimetype ?? '') || /\.(ttf|otf|ttc|woff2?)$/i.test(s.tags?.filename ?? ''))).map((s) => ({ index: s.index, filename: (s.tags?.filename ?? `font${s.index}.ttf`).replace(/[\\/]/g, '_') })),
    ...(Math.abs(sar - 1) > 0.01 ? { sar } : {}), ...(turn === 90 ? { turned: true } : {}),
  };
}
/** The scan's ffmpeg arguments (decoding only the frames others refer to: about twice as fast, close enough to sample). */
export function scanArgs(src: string, from: number, len: number, fps: number, gray: string, rgb: string): string[] {
  return ['-hide_banner', '-nostdin', '-v', 'error', '-y', '-skip_frame', 'noref', '-skip_loop_filter', 'all', '-ss', sec(from), '-t', sec(len), '-i', src, '-an', '-sn', '-dn',
    '-filter_complex', `[0:v:0]fps=${fps},split=2[a][b];[a]scale=${GW}:${GH}:flags=area,format=gray[g];[b]scale=${CW}:${CH}:flags=area,format=rgb24[c]`,
    '-map', '[g]', '-f', 'rawvideo', gray, '-map', '[c]', '-f', 'rawvideo', rgb];
}
/** libass drawing an ASS file with its fonts folder. Complex shaping (HarfBuzz) asked outright: with the simple one,
 *  Arabic letters a font gives no presentation form for (an isolated alef, a final ba in Uthman Taha Naskh) vanish. */
export const assFilter = (p: SubPlan): string => `ass='${filterPath(p.assPath)}':fontsdir='${filterPath(p.fontsDir)}':shaping=complex`;
/** One frame's leg of the graph: input `k`'s picture (the subtitles drawn in) → the still and/or the small JPEG tile;
 *  its labels end in `x` so several legs share one graph. */
function frameLeg(k: number, x: string, o: FrameAsk, srcWidth: number, tileOut?: string): { g: string; maps: string[][] } {
  const w = o.width > 0 && srcWidth > 0 && o.width < srcWidth ? o.width : 0;
  const pix = o.format === 'png' ? 'rgb24' : o.format === 'jpg' ? 'yuvj420p' : 'yuv420p';
  const subs = o.subs ? `${assFilter(o.subs)},` : '';
  const maps: string[][] = [];
  const legs = (o.out ? 1 : 0) + (tileOut && o.tile ? 1 : 0);
  let g = `[${k}:v:0]${subs}${legs > 1 ? `split=2[s${x}][t${x}];[s${x}]` : ''}`;
  if (o.out) { g += `${w ? `scale=${w}:-2:flags=lanczos,` : ''}format=${pix}[o${x}]`;
    const enc = o.format === 'png' ? ['-c:v', 'png'] : o.format === 'jpg' ? ['-c:v', 'mjpeg', '-q:v', String(Math.max(2, Math.min(31, Math.round(31 - (o.quality / 100) * 29))))] : ['-c:v', 'libwebp', '-quality', String(o.quality)];
    maps.push(['-map', `[o${x}]`, '-frames:v', '1', ...enc, '-f', 'image2', '-update', '1', o.out]); }
  if (tileOut && o.tile) { g += `${o.out ? `;[t${x}]` : ''}scale=${o.tile}:-2:flags=bilinear,format=yuvj420p[q${x}]`; maps.push(['-map', `[q${x}]`, '-frames:v', '1', '-c:v', 'mjpeg', '-q:v', '4', '-f', 'image2', '-update', '1', tileOut]); }
  return { g, maps };
}
/** One exact frame's ffmpeg arguments: the still (to `o.out`, at its width, in its format) and/or a small JPEG tile. */
export function frameArgs(src: string, t: number, o: FrameAsk, srcWidth: number, tileOut?: string): string[] {
  const { g, maps } = frameLeg(0, '', o, srcWidth, tileOut);
  // (-copyts: the frame keeps the file's own time, so the subtitles of that moment are the ones drawn.)
  return ['-hide_banner', '-nostdin', '-v', 'error', '-y', '-ss', sec(t), ...(o.subs ? ['-copyts'] : []), '-i', src, '-an', '-sn', '-dn', '-filter_complex', g, ...maps.flat()];
}
/** Several exact frames in one ffmpeg run: each its own input seeked as frameArgs seeks it and its own leg of the graph
 *  — the same frames and the same files as one run each, without starting ffmpeg (and libass) again for every one. */
export function framesArgs(src: string, items: { t: number; o: FrameAsk; tileOut?: string }[], srcWidth: number): string[] {
  const legs = items.map((it, k) => frameLeg(k, String(k), it.o, srcWidth, it.tileOut));
  const ins = items.flatMap((it) => ['-ss', sec(it.t), '-i', src]);
  return ['-hide_banner', '-nostdin', '-v', 'error', '-y', ...(items.some((it) => it.o.subs) ? ['-copyts'] : []), ...ins, '-an', '-sn', '-dn', '-filter_complex', legs.map((l) => l.g).join(';'), ...legs.flatMap((l) => l.maps.flat())];
}

const ffFail = (r: { code: number; log: string }) => { if (r.code !== 0) throw new Error(/pack:ffmpeg/.test(r.log) ? 'pack:ffmpeg' : (r.log || `ffmpeg ${r.code}`).trim().split('\n').slice(-3).join(' ').slice(0, 300)); };

type Stat = { exists?: boolean; size?: number; mtime?: number };
/** The probe kept per file — its path, size and time — so the run's steps, a swap, a nudge or «Pick again» do not start
 *  ffprobe again (a changed file has another key; a failed or empty answer is not kept). */
export function probeMemo(ask: (src: string) => Promise<ProbeInfo>, stat?: (src: string) => Promise<Stat | null>): (src: string) => Promise<ProbeInfo> {
  const kept = new Map<string, Promise<ProbeInfo>>();
  return async (src) => {
    const st = stat ? await stat(src).catch(() => null) : null;
    const key = st && st.exists !== false && (st.size || st.mtime) ? `${src}|${st.size ?? 0}|${Math.round(st.mtime ?? 0)}` : '';
    const hit = key ? kept.get(key) : undefined; if (hit) return hit;
    const p = ask(src); if (!key) return p;
    kept.set(key, p); while (kept.size > 16) kept.delete(kept.keys().next().value as string);
    p.then((r) => { if (!r.duration && !r.width) kept.delete(key); }, () => kept.delete(key));
    return p;
  };
}

function shell(run: FfRun, x: { cancel(id: string): Promise<void>; probe(p: string): Promise<unknown>; stat?(p: string): Promise<Stat | null>; temp(n: string, t: string): Promise<string>; tempBytes(n: string, b: Uint8Array, sub: string): Promise<string>; read(p: string): Promise<Uint8Array | null>; remove(p: string): Promise<void> }) {
  const tmpPair = async (id: string) => [await x.temp(`cap-${id}-g.raw`, ''), await x.temp(`cap-${id}-c.raw`, '')];
  const probe = probeMemo(async (src) => readProbe(await x.probe(src)), x.stat);
  return {
    probe,
    async scan(src: string, from: number, len: number, fps: number, id: string): Promise<Gray> {
      const [g, c] = await tmpPair(id);
      try {
        ffFail(await run({ id, args: scanArgs(src, from, len, fps, g, c) }));
        const gray = (await x.read(g)) ?? new Uint8Array(0); const rgb = (await x.read(c)) ?? new Uint8Array(0);
        const count = Math.min(Math.floor(gray.length / (GW * GH)), Math.floor(rgb.length / (CW * CH * 3)));
        return { gray, rgb, count, w: GW, h: GH, cw: CW, ch: CH };
      } finally { await x.remove(g).catch(() => undefined); await x.remove(c).catch(() => undefined); }
    },
    async frame(src: string, t: number, o: FrameAsk, id: string, srcWidth = 0) {
      const tile = o.tile ? await x.temp(`cap-${id}-tile.jpg`, '') : undefined;
      try { ffFail(await run({ id, args: frameArgs(src, t, o, srcWidth, tile) })); return { tile: tile ? (await x.read(tile)) ?? undefined : undefined }; }
      finally { if (tile) await x.remove(tile).catch(() => undefined); }
    },
    async frames(src: string, items: { t: number; o: FrameAsk }[], id: string, srcWidth = 0, cancelled?: () => boolean) {
      if (items.length === 1) return [await this.frame(src, items[0].t, items[0].o, id, srcWidth)];
      const tiles: (string | undefined)[] = [];
      for (let k = 0; k < items.length; k++) tiles.push(items[k].o.tile ? await x.temp(`cap-${id}-tile${k}.jpg`, '') : undefined);
      try {
        const r = await run({ id, args: framesArgs(src, items.map((it, k) => ({ ...it, tileOut: tiles[k] })), srcWidth) });
        if (r.code === 0) { const out: { tile?: Uint8Array }[] = []; for (const f of tiles) out.push({ tile: f ? (await x.read(f)) ?? undefined : undefined }); return out; }
        if (cancelled?.() || /pack:ffmpeg/.test(r.log)) ffFail(r);
      } finally { for (const f of tiles) if (f) await x.remove(f).catch(() => undefined); }
      // (The run failed — one bad moment, an ffmpeg that will not take so many inputs —: one run each, as before.)
      const out: { tile?: Uint8Array }[] = []; for (const it of items) out.push(await this.frame(src, it.t, it.o, id, srcWidth)); return out;
    },
    async dumpFonts(src: string, fonts: ProbeInfo['fonts'], dir: string, id: string): Promise<string[]> {
      if (!fonts.length) return []; const args = ['-y', '-hide_banner', '-nostdin', '-v', 'error']; const paths: string[] = [];
      for (const f of fonts.slice(0, 80)) { const p = `${dir}/${f.filename}`; paths.push(p); args.push(`-dump_attachment:${f.index}`, p); }
      args.push('-i', src); await run({ id: `${id}-fonts`, args }).catch(() => undefined); return paths;
    },
  };
}

function pcIO(d: Desk): CaptureIO {
  const sep = (p: string) => (p.includes('\\') && !p.includes('/') ? '\\' : '/');
  const read = async (p: string) => { try { return new Uint8Array(await d.readFile(p)); } catch { return null; } };
  const remove = async (p: string) => { await (d.deletePath ? d.deletePath(p) : d.removeFile(p)); };
  const temp = (n: string, t: string) => d.writeTemp(n, t); const tempBytes = (n: string, b: Uint8Array, sub: string) => d.writeTempBytes({ name: n, b64: b64of(b), sub });
  const sh = shell(d.ffmpeg.bind(d), { cancel: (id) => d.ffmpegCancel(id), probe: (p) => d.ffprobe(p), stat: d.filesStat ? (p) => d.filesStat!({ path: p }) : undefined, temp, tempBytes, read, remove: (p) => d.removeFile(p).then(() => undefined) });
  let srcW = 0;
  return {
    kind: 'pc',
    async ready() { const a = await d.ffmpegAvailable?.().catch(() => null); return a && !a.ok ? { ok: false, why: a.why ?? 'pack:ffmpeg' } : { ok: true }; },
    async probe(src) { const p = await sh.probe(src); srcW = p.width; return p; },
    // (A cancel reaches the app's own GIF encoder's run of that id too — vtgif.rs.)
    scan: sh.scan, frame: (src, t, o, id) => sh.frame(src, t, o, id, srcW), frames: (src, items, id, cancelled) => sh.frames(src, items, id, srcW, cancelled), cancel: async (id) => { const x = d as unknown as { gifCancel?(id: string): Promise<void>; gifAddonCancel?(id: string): Promise<void> }; await Promise.all([d.ffmpegCancel(id), x.gifCancel ? x.gifCancel.call(d, id).catch(() => undefined) : undefined, x.gifAddonCancel ? x.gifAddonCancel.call(d, id).catch(() => undefined) : undefined]); }, dumpFonts: sh.dumpFonts, ff: (args, id) => d.ffmpeg({ id, args }),
    join: (dir, name) => `${dir.replace(/[\\/]+$/, '')}${sep(dir)}${name}`,
    async names(dir) { try { const r = await d.listDir(dir) as { entries?: { name: string }[] } | { name: string }[] | null; const xs = Array.isArray(r) ? r : r?.entries ?? []; return xs.map((e) => e.name); } catch { return []; } },
    async mkdir(dir) { const r = await d.filesMkdir({ path: dir }); if (r && r.ok === false) throw new Error('mkdir'); },
    // (The shell writes the bytes where asked; an older shell without that: the picture goes to a temporary file and
    // ffmpeg copies it into place — the same program that writes the stills.)
    async write(path, bytes) { if (d.writeBytes) { await d.writeBytes({ path, b64: b64of(bytes) }); return; } const ext = (/\.([a-z0-9]+)$/i.exec(path) ?? ['', 'png'])[1]; const tmp = await tempBytes(`cap-${Date.now()}.${ext}`, bytes, 'capture'); try { ffFail(await d.ffmpeg({ id: `cap-w-${Date.now()}`, args: ['-hide_banner', '-nostdin', '-v', 'error', '-y', '-i', tmp, '-c', 'copy', '-f', 'image2', '-update', '1', path] })); } finally { await d.removeFile(tmp).catch(() => undefined); } },
    async rename(path, name) { const r = await d.filesRename({ path, name }); if (r && r.ok === false) throw new Error('rename'); return r?.path ?? path; },
    remove, async dropTemp(dir) { const x = d as unknown as { tempDrop?(p: string): Promise<unknown> }; if (x.tempDrop) await x.tempDrop.call(d, dir).catch(() => undefined); },
    async open(p) { await d.openPath(p); },
    async defaultDir() { const r = await d.defaultDir() as string | { dir?: string }; return typeof r === 'string' ? r : r?.dir ?? ''; },
    async pickDir() { const r = await d.pickDir().catch(() => null) as string | { dir?: string; path?: string } | null; return typeof r === 'string' ? r : r?.dir ?? r?.path ?? null; },
    temp, tempBytes, read,
  };
}

/** A file of the app's read straight as bytes through Capacitor's own file route (the web view's local server): no
 *  base64 across the bridge — a scan chunk's 5 MB of frames was 7 MB of text, then decoded a byte at a time. Null
 *  when the route is not there (the plugin's reads then, as before). */
async function routeRead(path: string): Promise<Uint8Array | null> {
  const conv = window.Capacitor?.convertFileSrc; if (!conv || !path.startsWith('/')) return null;
  try { const r = await fetch(conv.call(window.Capacitor, path)); if (!r.ok || /text\/html/i.test(r.headers.get('content-type') ?? '')) return null; return new Uint8Array(await r.arrayBuffer()); } catch { return null; }
}
function androidIO(p: Plug): CaptureIO {
  const read = async (path: string) => { const b = await routeRead(path); if (b) return b; try { const parts: Uint8Array[] = []; let off = 0; for (;;) { const r = await p.uriRead({ path, offset: off, max: 4_000_000 }); const b = bytesOf(r.b64); parts.push(b); off += b.length; if (r.whole || !b.length || off >= r.size) break; } const all = new Uint8Array(off); let k = 0; for (const b of parts) { all.set(b, k); k += b.length; } return all; } catch { return null; } };
  const temp = async (n: string, t: string) => (await p.writeTemp({ name: n, text: t })).path; const tempBytes = async (n: string, b: Uint8Array, sub: string) => (await p.writeTempBytes({ name: n, b64: b64of(b), sub })).path;
  const remove = async (x: string) => { await p.deletePath({ path: x }); };
  const sh = shell((o) => p.ffmpeg(o), { cancel: (id) => p.ffmpegCancel({ id }), probe: async (x) => JSON.parse((await p.ffprobe({ path: x })).json), stat: p.filesStat ? (x) => p.filesStat!({ path: x }) : undefined, temp, tempBytes, read, remove });
  let srcW = 0;
  return {
    kind: 'android',
    async ready() { return { ok: true }; },
    async probe(src) { const r = await sh.probe(src); srcW = r.width; return r; },
    scan: sh.scan, frame: (src, t, o, id) => sh.frame(src, t, o, id, srcW), frames: (src, items, id, cancelled) => sh.frames(src, items, id, srcW, cancelled), cancel: async (id) => { const x = p as unknown as { gifPackCancel?(o: { id: string }): Promise<void> }; await Promise.all([p.ffmpegCancel({ id }), x.gifPackCancel ? x.gifPackCancel.call(p, { id }).catch(() => undefined) : undefined]); }, dumpFonts: sh.dumpFonts, ff: (args, id) => p.ffmpeg({ id, args }),
    join: (dir, name) => `${dir.replace(/\/+$/, '')}/${name}`,
    async names(dir) { try { const r = await p.filesList({ path: dir }) as { items?: { name: string }[]; entries?: { name: string }[] }; return (r.items ?? r.entries ?? []).map((e) => e.name); } catch { return []; } },
    async mkdir(dir) { await p.filesMkdir({ path: dir }); },
    async write(path, bytes) { await p.uriWrite({ path, b64: b64of(bytes) }); },
    async rename(path, name) { const r = await p.filesRename({ path, name }); return r?.path ?? path.replace(/[^/]+$/, () => name); },
    remove, async dropTemp(dir) { await remove(dir).catch(() => undefined); }, async open(path) { await p.openWith?.({ path, mime: /\.(png|jpe?g|webp|gif)$/i.test(path) ? 'image/*' : 'resource/folder', title: path.split('/').pop() ?? '' }); },
    async defaultDir() { return (await p.clipsDir()).dir.replace(/\/Movies\/KUROKAWACLIPS$/, '/Pictures'); },
    async pickDir() { try { const r = await p.pickDir(); return r.dir.startsWith('content:') ? null : r.dir; } catch { return null; } },
    temp, tempBytes, read,
  };
}

/** The web build: a hidden <video> of the same address, seeked frame by frame. */
function webIO(): CaptureIO {
  const vids = new Map<string, HTMLVideoElement>(); const stop = new Set<string>();
  const vid = async (src: string) => {
    let v = vids.get(src); if (v) return v;
    v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.crossOrigin = 'anonymous'; v.src = src; vids.set(src, v);
    await new Promise<void>((res, rej) => { const ok = () => { clean(); res(); }; const bad = () => { clean(); rej(new Error('undecodable')); }; const clean = () => { v!.removeEventListener('loadeddata', ok); v!.removeEventListener('error', bad); }; v!.addEventListener('loadeddata', ok); v!.addEventListener('error', bad); });
    return v;
  };
  const seek = (v: HTMLVideoElement, t: number) => new Promise<void>((res) => { const done = () => { v.removeEventListener('seeked', done); res(); }; v.addEventListener('seeked', done); v.currentTime = Math.min(Math.max(0, t), Math.max(0, (v.duration || t) - 0.04)); });
  const no = async (): Promise<never> => { throw new Error('web'); };
  return {
    kind: 'web',
    async ready() { return { ok: true }; },
    async probe(src) { const v = await vid(src); return { duration: v.duration || 0, width: v.videoWidth, height: v.videoHeight, fps: 25, codec: '', chapters: [], subs: [], fonts: [] }; },
    async scan(src, from, len, fps, id) {
      const v = await vid(src); const n = Math.max(0, Math.floor(len * fps)); const gray = new Uint8Array(n * GW * GH), rgb = new Uint8Array(n * CW * CH * 3);
      const c = document.createElement('canvas'); c.width = GW; c.height = GH; const g = c.getContext('2d', { willReadFrequently: true })!;
      const c2 = document.createElement('canvas'); c2.width = CW; c2.height = CH; const g2 = c2.getContext('2d', { willReadFrequently: true })!; let k = 0;
      for (; k < n; k++) {
        if (stop.has(id)) { stop.delete(id); throw new Error('cancelled'); }
        const t = from + k / fps; if (t >= (v.duration || 0)) break; await seek(v, t);
        g.drawImage(v, 0, 0, GW, GH); const d = g.getImageData(0, 0, GW, GH).data; for (let i = 0; i < GW * GH; i++) gray[k * GW * GH + i] = Math.round(0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]);
        g2.drawImage(v, 0, 0, CW, CH); const e = g2.getImageData(0, 0, CW, CH).data; for (let i = 0; i < CW * CH; i++) { rgb[(k * CW * CH + i) * 3] = e[i * 4]; rgb[(k * CW * CH + i) * 3 + 1] = e[i * 4 + 1]; rgb[(k * CW * CH + i) * 3 + 2] = e[i * 4 + 2]; }
      }
      return { gray, rgb, count: k, w: GW, h: GH, cw: CW, ch: CH };
    },
    async frame(src, t, o) {
      const v = await vid(src); await seek(v, t); const sw = v.videoWidth, shh = v.videoHeight; const w = o.width > 0 && o.width < sw ? o.width : sw; const hh = Math.round((shh * w) / sw);
      const c = document.createElement('canvas'); c.width = w; c.height = hh; const g = c.getContext('2d')!; g.drawImage(v, 0, 0, w, hh);
      const { drawCues } = await import('./webSubs'); drawCues(g, w, hh, t);
      const type = o.format === 'png' ? 'image/png' : o.format === 'jpg' ? 'image/jpeg' : 'image/webp';
      const blob = await new Promise<Blob | null>((res) => c.toBlob(res, type, o.quality / 100)); if (!blob) throw new Error('encode');
      let tile: Uint8Array | undefined; if (o.tile) { const tc = document.createElement('canvas'); tc.width = o.tile; tc.height = Math.round((hh * o.tile) / w); tc.getContext('2d')!.drawImage(c, 0, 0, tc.width, tc.height); const tb = await new Promise<Blob | null>((res) => tc.toBlob(res, 'image/jpeg', 0.85)); if (tb) tile = new Uint8Array(await tb.arrayBuffer()); }
      return { bytes: new Uint8Array(await blob.arrayBuffer()), tile };
    },
    async cancel(id) { stop.add(id); },
    join: (dir, name) => (dir ? `${dir}/${name}` : name), names: async () => [], mkdir: async () => undefined, write: no, rename: no, remove: async () => undefined, dropTemp: async () => undefined, open: async () => undefined,
    defaultDir: async () => '', pickDir: async () => null, temp: no, tempBytes: no, read: async () => null, dumpFonts: async () => [], ff: no,
  };
}

let io: CaptureIO | null = null; let ioFor = '';
/** This platform's Capture side. */
export function captureIO(): CaptureIO {
  const d = desk(), p = plug(); const k = d ? 'pc' : p ? 'android' : 'web';
  if (!io || ioFor !== k) { io = d ? pcIO(d) : p ? androidIO(p) : webIO(); ioFor = k; }
  return io;
}

/** New pictures told to the phone's media index (Tools 0.24.4: a run's stills and GIFs, written by path into Pictures/,
 *  shown in the gallery at once; a file renamed out of a hidden staging folder is not always noticed by itself). */
export async function scanMedia(paths: string[]): Promise<void> {
  if (captureIO().kind !== 'android' || !paths.length) return;
  const pl = (await import('../native')).ktPlugin() as unknown as { mediaScan?(o: { path: string }): Promise<void> } | null;
  for (const p of paths) await pl?.mediaScan?.({ path: p }).catch(() => undefined);
}

/** Tools 0.25.1 — the app's own working storage for Capture's results not saved yet (auto-save off): never the gallery
 *  nor the chosen folder. A phone: the app's private files (capture-work, with a .nomedia beside them; an older build
 *  without that call: the app's cache); a computer: the system's temporary folder, kurokawa-capture-work; the web
 *  build: memory (''). Asked once. */
let work: Promise<string> | null = null;
export const WORK_SUB = 'kurokawa-capture-work';
export function workDir(): Promise<string> {
  if (work) return work;
  work = (async () => {
    const io = captureIO(); if (io.kind === 'web') return '';
    if (io.kind === 'android') {
      const pl = (await import('../native')).ktPlugin() as unknown as { captureWorkDir?(): Promise<{ dir: string }> } | null;
      const d = await pl?.captureWorkDir?.().catch(() => null); if (d?.dir) return d.dir;
    }
    const f = await io.tempBytes('.nomedia', new Uint8Array(0), WORK_SUB); return f.replace(/[\\/][^\\/]*$/, '');
  })();
  work.catch(() => { work = null; });
  return work;
}
/** For the tests: the answer asked again. */
export const forgetWorkDir = (): void => { work = null; };
