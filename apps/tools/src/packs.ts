// Packs: the heavy native parts the app no longer carries — Python (yt-dlp) and ffmpeg (yt-dlp's merging, Convert,
// Make smaller, clips, chapters). They are fetched from this version's release the first time something needs them
// (an add-on installed, a file converted), checked against their SHA-256, and can be removed again in Settings.
// On Android both come from youtubedl-android's own bundles; on the desktop ffmpeg is the static build that used to
// sit inside the installer.
import { h, icon, toast } from './ui/dom';
import { t, formatBytes } from './i18n';
import { ktPlugin, listen, openExternal } from './native';
import { REPO, APP_VERSION } from './repo';
import { request } from './http';
import { phoneEngine } from './manga/phoneAge';

export type PackName = 'python' | 'ffmpeg' | 'mpv' | 'deno' | 'gif' | 'shaders' | 'manga';
type Status = Record<PackName, { version: string | null; size: number }> & { abi?: string; platform?: string; arch?: string };
/** The High-quality GIF add-on («gif»): a separate open-source program the app runs (never part of the app), built
 *  from its own source by .github/workflows/pack-gif.yml. Credited by name, with its source and licence, in this
 *  list's entry and on the licences screen (the release's packs file carries the same in `credits.gif`). */
export const GIF_ADDON_CREDIT = { name: 'gifski', source: 'https://github.com/ImageOptim/gifski', licence: 'AGPL-3.0-or-later' };
type Prog = { name: string; done: number; total: number };
type Plug = { packStatus(): Promise<Status>; packInstall(o: { name: string; url: string; sha256: string; version: string }): Promise<void>; packCancel(o: { name: string }): Promise<void>; packRemove(o: { name: string }): Promise<void>; addListener(ev: string, fn: (p: Prog) => void): unknown };
type Desk = { packStatus(): Promise<Status>; packInstall(o: { name: string; url: string; sha256: string; version: string }): Promise<void>; packCancel(name: string): Promise<void>; packRemove(name: string): Promise<void>; onPackProgress(fn: (p: Prog) => void): () => void };
const plug = (): Plug | null => { const p = ktPlugin() as unknown as Plug | null; return p?.packStatus ? p : null; };
const desk = (): Desk | null => { const d = window.kurokawaTools as unknown as Desk | undefined; return d?.packStatus ? d : null; };
/** Whether this build fetches packs at all (Android and the desktop do; the web has no native parts). */
export const packsHere = (): boolean => !!(plug() || desk());
/** The packs this platform has (the desktop has only ffmpeg: yt-dlp there is a single program). */
// (The Tauri shell also has «deno», yt-dlp's JavaScript runtime — Electron gives yt-dlp its own Node.)
// (Tools 0.24: «gif», the High-quality GIF add-on, where the shell or the phone can run it — kt:gifAddon / gifPack.)
export const packNames = (): PackName[] => (desk() ? ['ffmpeg', ...(mpvPackHere() ? ['mpv', 'shaders'] as PackName[] : []), ...((window.kurokawaTools as unknown as { videoJsRuntime?: unknown })?.videoJsRuntime ? ['deno' as PackName] : []), ...(gifPackHere() ? ['gif' as PackName] : []), ...(mangaPackHere() ? ['manga' as PackName] : [])] : plug() ? ['python', 'ffmpeg', 'mpv', ...(gifPackHere() ? ['gif' as PackName] : []), 'shaders', ...(mangaPackHere() ? ['manga' as PackName] : [])] : []);
/** Whether this computer gets the in-app player's mpv as a pack (Windows, a shell with mpv inside the window). */
export function mpvPackHere(): boolean { const d = window.kurokawaTools as unknown as { mpvAvailable?: unknown; packStatus?: unknown; os?: string } | undefined; return !!d?.packStatus && typeof d.mpvAvailable === 'function' && (d.os === 'windows' || d.os === 'win32'); }
/** Whether this computer (Windows, a shell that can start it) or this phone (Android 8 or later) runs the manga sources by a pack. */
export function mangaPackHere(): boolean { const d = window.kurokawaTools as unknown as { mangaStart?: unknown; os?: string } | undefined; if (d) return typeof d.mangaStart === 'function' && (d.os === 'windows' || d.os === 'win32'); return phoneEngine(); }
/** Whether this build can run the High-quality GIF add-on (a computer's shell with kt:gifAddon, a phone with gifPack). */
export function gifPackHere(): boolean { const d = window.kurokawaTools as unknown as { gifAddon?: unknown; packStatus?: unknown } | undefined; if (d?.packStatus) return typeof d.gifAddon === 'function'; const p = ktPlugin() as unknown as { gifPack?: unknown; packStatus?: unknown } | null; return !!p?.packStatus && typeof p.gifPack === 'function'; }

export async function status(): Promise<Status | null> { const d = desk(); if (d) return d.packStatus(); const p = plug(); return p ? p.packStatus() : null; }
// (What is here, kept 3 s for the questions asked together on a link change — «is ffmpeg here?» twice —; forgotten when a pack comes or goes. Short: a pack can come by another way than this page.)
let kept: { at: number; p: Promise<Status | null> } | null = null;
export function statusKept(): Promise<Status | null> { if (kept && Date.now() - kept.at < 3000) return kept.p; const p = status(); kept = { at: Date.now(), p }; p.catch(() => { kept = null; }); return p; }
export function forgetStatus(): void { kept = null; }

type Entry = { file: string; size: number; sha256: string; /** A pack of its own build (the computer's mpv): its version. */ version?: string };
type Manifest = { ydl?: string; version?: string; versions?: Record<string, string>; packs: Record<string, Record<string, Entry>>; credits?: Record<string, { name: string; source: string; licence: string; tag?: string; commit?: string }> };
/** A pack's version in this release's file (the mpv pack has its own; the others are youtubedl-android's). */
const versionOf = (m: Manifest, n: PackName): string | undefined => m.versions?.[n] ?? m.ydl ?? m.version;
let manifest: Promise<Manifest> | null = null;
// (Test hook, tests/drive/mpvwin.mjs: a loopback server stands in for the release, which does not exist before it is
// made. Only an http://127.0.0.1: address is taken, and only code already running in the page can set it.)
const testBase = (): string | null => { const b = (window as unknown as { __KT_TEST_PACKS_BASE__?: unknown }).__KT_TEST_PACKS_BASE__; return typeof b === 'string' && /^http:\/\/127\.0\.0\.1:\d+\/$/.test(b) ? b : null; };
const base = () => testBase() ?? `https://github.com/${REPO}/releases/download/tools-v${APP_VERSION}/`;
/** What this release offers: its packs file (Android), or the desktop's ffmpeg with its checksum beside it. */
async function readManifest(): Promise<Manifest> {
  manifest ??= (async () => {
    const r = await request(base() + 'KurokawaTools-packs.json'); if (r.status !== 200) throw new Error(`packs: HTTP ${r.status}`);
    return JSON.parse(r.body) as Manifest;
  })();
  manifest.catch(() => { manifest = null; });
  return manifest;
}
async function entryFor(name: PackName, st: Status): Promise<{ url: string; size: number; sha256: string; version: string }> {
  const m = await readManifest();
  const key = st.abi ?? `${st.platform}-${st.arch}`;
  const e = m.packs[name]?.[key] ?? m.packs[name]?.any; if (!e) throw new Error(t('packNoneForDevice', { what: key }));
  return { url: base() + e.file, size: e.size, sha256: e.sha256, version: e.version ?? versionOf(m, name) ?? APP_VERSION };
}
/** Packs that are missing (or older than this release's). */
async function missing(names: PackName[], st: Status): Promise<PackName[]> {
  const out: PackName[] = [];
  for (const n of names) { const v = st[n]?.version; if (!v) { out.push(n); continue; } try { const m = await readManifest(); const want = (m.packs[n]?.[st.abi ?? `${st.platform}-${st.arch}`] ?? m.packs[n]?.any)?.version ?? versionOf(m, n); if (want && v !== want) out.push(n); } catch { /* offline: the one here will do */ } }
  return out;
}
export const packLabel = (n: PackName): string => (n === 'python' ? t('packPython') : n === 'mpv' ? t('packMpv') : n === 'shaders' ? t('packShaders') : n === 'deno' ? t('packDeno') : n === 'gif' ? t('packGif') : n === 'manga' ? t('packManga') : t('packFfmpeg'));
/** The size this release's pack has for this device (null: none, or offline). */
export async function packOfferSize(n: PackName): Promise<number | null> { try { const st = await statusKept(); if (!st) return null; return (await entryFor(n, st)).size; } catch { return null; } }
/** The add-on's credit: the release's packs file's when it has one, else the one this build knows. */
export async function gifCredit(): Promise<{ name: string; source: string; licence: string; tag?: string; commit?: string }> { try { return (await readManifest()).credits?.gif ?? GIF_ADDON_CREDIT; } catch { return GIF_ADDON_CREDIT; } }

/** Whether yt-dlp has a JavaScript runtime on this computer already (the Tauri shell looks for one). */
export async function jsRuntimeHere(): Promise<boolean> { try { return (await (window.kurokawaTools as unknown as { videoJsRuntime?(): Promise<{ missing: boolean } | null> } | undefined)?.videoJsRuntime?.())?.missing === false; } catch { return false; } }
/** The packs among `names` that have to be fetched, with where from and how big (null: nothing to fetch). */
export async function packsToFetch(names: PackName[], force = false): Promise<{ n: PackName; e: Awaited<ReturnType<typeof entryFor>> }[]> {
  const st = await statusKept(); if (!st) return [];
  // (yt-dlp's JavaScript runtime comes with the Video add-on, unless the computer has one already.)
  const noDeno = names.length > 1 && names.includes('deno') && !st.deno?.version && (await jsRuntimeHere());
  const want = names.filter((n) => packNames().includes(n) && !(n === 'deno' && noDeno)); const need = force ? want : await missing(want, st); if (!need.length) return [];
  // (The mpv pack only repairs mpv shipped with the app (the APK, the Windows program): a release without it is no error.
  // The High-quality GIF add-on likewise: without it GIFs are made by the app's own encoder.)
  const got = await Promise.all(need.map(async (n) => { try { return { n, e: await entryFor(n, st) }; } catch (err) { if (n === 'mpv' || n === 'gif' || n === 'shaders' || (n === 'deno' && names.length > 1)) return null; throw err; } }));
  return got.filter((x): x is { n: PackName; e: Awaited<ReturnType<typeof entryFor>> } => !!x);
}
let runningPack: PackName | null = null;
// (The pack coming now and how far — for a row elsewhere that shows it, Settings' engine row; null when none is.)
let nowProg: Prog | null = null; const nowFns = new Set<() => void>();
const setNow = (p: Prog | null) => { nowProg = p; nowFns.forEach((f) => f()); };
export const packNow = (): Prog | null => nowProg;
export function onPackNow(fn: () => void): () => void { nowFns.add(fn); return () => { nowFns.delete(fn); }; }
export function cancelPack(): void { if (!runningPack) return; const d = desk(); if (d) void d.packCancel(runningPack); else void plug()?.packCancel({ name: runningPack }); }
/** Downloads the packs one after another; `progress(i, done, total)` for the i-th. */
export async function fetchPacks(list: { n: PackName; e: Awaited<ReturnType<typeof entryFor>> }[], progress: (i: number, done: number, total: number) => void): Promise<void> {
  forgetStatus();
  const d = desk(); let i = 0;
  const onP = (p: Prog) => { const k = list.findIndex((x) => x.n === p.name); if (k >= 0) { progress(k, p.done, p.total || list[k].e.size); setNow({ name: p.name, done: p.done, total: p.total || list[k].e.size }); } };
  const off: { remove(): void } | (() => void) = d ? d.onPackProgress(onP) : await listen<Prog>(plug()! as never, 'packProgress', onP);
  try {
    for (const r of list) {
      runningPack = r.n; progress(i, 0, r.e.size); setNow({ name: r.n, done: 0, total: r.e.size });
      if (d) await d.packInstall({ name: r.n, url: r.e.url, sha256: r.e.sha256, version: r.e.version }); else await plug()!.packInstall({ name: r.n, url: r.e.url, sha256: r.e.sha256, version: r.e.version });
      progress(i, r.e.size, r.e.size); i++;
    }
  } finally { runningPack = null; setNow(null); forgetStatus(); if (typeof off === 'function') off(); else off.remove(); }
}
/** Makes sure the packs are here: the download card offers them (with their size) and shows them coming. */
export async function ensurePacks(names: PackName[], why: string, opts: { start?: boolean; /** Fetched again even when the one here looks current (a damaged mpv). */ force?: boolean } = {}): Promise<boolean> {
  let list: Awaited<ReturnType<typeof packsToFetch>>;
  try { list = await packsToFetch(names, opts.force); } catch (e) { toast(t('packUnavailable', { why: String((e as Error).message ?? e) }), 'error', 7000); return false; }
  if (!list.length) return true;
  const { getCard } = await import('./ui/getCard');
  return getCard({ icon: 'download', title: list.map((x) => packLabel(x.n)).join(' + '), why: `${why} ${t('packWhyShort')}`, steps: list.map((x) => ({ label: packLabel(x.n), size: x.e.size })), run: (p) => fetchPacks(list, p), cancel: cancelPack, start: opts.start });
}
export async function removePack(n: PackName): Promise<void> { forgetStatus(); const d = desk(); if (d) await d.packRemove(n); else await plug()?.packRemove({ name: n }); }

/** A native call that may answer «pack:ffmpeg» (or python): the pack fetched, then the call made again. */
export async function withPacks<T>(names: PackName[], why: string, fn: () => Promise<T>): Promise<T> {
  if (!(await ensurePacks(names, why))) throw new Error(t('cancelled'));
  try { return await fn(); }
  catch (e) { const m = /pack:(python|ffmpeg)/.exec(String((e as Error).message ?? e)); if (m && (await ensurePacks([m[1] as PackName], why))) return fn(); throw e; }
}

/** One pack's row: its name (the GIF add-on with its credit — name, source, licence), its size, Install or Remove. */
export function packRow(n: PackName, st: Status, redraw: () => void): HTMLElement {
  const v = st[n]?.version; const size = h('span', { class: 'pack-size' }, v ? `${formatBytes(st[n].size)} · ${t('packHere')}` : t('packNotHere'));
  if (!v && n === 'gif') void packOfferSize(n).then((b) => { if (b) size.textContent = `${t('packNotHere')} · ${formatBytes(b)}`; });
  const credit = n === 'gif' ? h('small', { class: 'src pack-credit', dir: 'auto' }) : null;
  if (credit) { const fill = (c: typeof GIF_ADDON_CREDIT) => credit.replaceChildren(h('span', null, t('packGifCredit', { name: `\u2068${c.name}\u2069`, licence: c.licence })), ' ', h('a', { href: c.source, target: '_blank', rel: 'noopener', dir: 'ltr', class: 'pack-source', onclick: (e: Event) => { e.preventDefault(); void openExternal(c.source); } }, t('packGifSource'))); fill(GIF_ADDON_CREDIT); void gifCredit().then(fill); }
  return h('div', { class: 'addon-row pack-row', dataset: { pack: n } }, icon(n === 'python' ? 'puzzle' : n === 'gif' ? 'images' : n === 'manga' ? 'books' : 'film'), h('div', { class: 'grow' }, h('b', null, packLabel(n)), n === 'gif' ? h('small', { class: 'src', dir: 'auto' }, t('packGifDesc')) : null, credit, h('small', { class: 'src' }, size)),
    h('div', { class: 'row-btns' }, v ? h('button', { type: 'button', class: 'btn text small', onclick: async () => { await removePack(n); toast(t('packRemoved', { what: packLabel(n), size: formatBytes(st[n].size) })); redraw(); } }, icon('trash'), t('remove'))
      : h('button', { type: 'button', class: 'btn tonal small', onclick: async () => { if (await ensurePacks([n], t('packManual'))) redraw(); } }, icon('download'), t('download'))));
}
/** Settings → Storage: each pack, its size here, and Remove. */
export function packsCard(): HTMLElement | null {
  if (!packsHere()) return null;
  const list = h('div', { class: 'addons-list' });
  const draw = async () => {
    const st = await status().catch(() => null); if (!st) return;
    // (The manga engine comes by itself with its section, and is listed once it is here.)
    // (A phone: mpv ships in the APK — its repair pack listed only when one is here, to be removed.)
    list.replaceChildren(...packNames().filter((n) => (n !== 'mpv' || desk() || !!st.mpv?.version) && (n !== 'manga' || !!st.manga?.version)).map((n) => packRow(n, st, () => void draw())));
  };
  void draw();
  return h('div', { class: 'packs' }, h('p', { class: 'hint' }, t('packsHint')), list);
}
/** Settings → Add-ons: the add-on packs that are add-ons of their own (the High-quality GIF add-on), under the list. */
export function addonPackRows(): HTMLElement | null {
  if (!packsHere() || !packNames().includes('gif')) return null;
  const box = h('div', { class: 'addons-list addon-packs' });
  const draw = async () => { const st = await status().catch(() => null); if (st) box.replaceChildren(packRow('gif', st, () => void draw())); };
  void draw();
  return box;
}
