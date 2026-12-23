// The Files add-on's bigger sheets (the second batch from Solid Explorer and ZArchiver): the search with its filters
// (kind, size, when changed, this folder only), the archive maker with its options (format, how hard, a password,
// the sources removed after), the recycle bin (what was deleted, put back or emptied, the old emptied by itself),
// renaming many at once by a pattern, properties told whole (checksums, a photo's EXIF, a recording's tags, an
// app's name and version), the text editor and the picture viewer.
import { h, icon, iconButton, toast, openSheet, pickButton } from '../ui/dom';
import { Track, commits, grab, settle } from '../ui/drag';
import { t, formatBytes, formatDate, localDigits, countItems } from '../i18n';
import { ktPlugin } from '../native';
import { hear } from '../nativeHear';
import type { Entry } from './files';
import { canExtractName, arcThumb } from './filesArc';
import { videoStill } from '../ui/videoStill';
import { isVideo } from '../engine';

type Plug = {
  filesJob(o: { id?: string; op: 'copy' | 'move' | 'delete'; paths: string[]; dest?: string; conflict?: string }): Promise<{ id: string }>;
  /** With an `id`, a new search stops the one of that id before it (so does filesSearchStop: an old shell has none). */
  filesSearch(o: { path: string; q: string; hidden?: boolean; id?: string }): Promise<{ entries: Entry[] }>; filesSearchStop?(o: { id: string }): Promise<void>;
  filesTrash(o: { paths: string[] }): Promise<{ moved: string[]; failed: string[] }>; filesTrashList(): Promise<{ items: TrashItem[] }>; filesTrashRestore(o: { slot: string }): Promise<{ path: string }>; filesTrashEmpty(o: { slots?: string[]; olderThanDays?: number }): Promise<{ n: number }>;
  filesRename(o: { path: string; name: string }): Promise<{ ok: boolean; path: string }>;
  filesMeta(o: { path: string }): Promise<{ exif?: Record<string, string | number>; media?: Record<string, string>; apk?: Record<string, string | number> }>;
  hashFile(o: { path: string }): Promise<{ md5: string; sha1: string; sha256: string; size: number }>;
  filesHead(o: { path: string; max?: number }): Promise<{ text: string; size: number }>; filesWrite(o: { path: string; text: string }): Promise<{ size: number }>;
  filesWallpaper(o: { path: string }): Promise<void>; shareFile(o: { path: string; title: string }): Promise<void>; openWith(o: { path: string; mime: string; title: string }): Promise<void>;
};
export interface TrashItem { slot: string; name: string; from: string; at: number; dir: boolean; size: number; path: string; exists: boolean }
const plug = (): Plug => ktPlugin() as unknown as Plug;
const baseOf = (p: string): string => p.replace(/\/+$/, '').split('/').pop() ?? p;
const TRASH_DAYS = 30;

/* ---------- the search: a name, and Solid Explorer's filters ---------- */
const SIZES: [string, string, number, number][] = [['any', 'filesSizeAny', 0, Infinity], ['empty', 'filesSizeEmpty', 0, 0], ['tiny', 'filesSizeTiny', 1, 10 << 10], ['small', 'filesSizeSmall', 10 << 10, 1 << 20], ['medium', 'filesSizeMedium', 1 << 20, 10 << 20], ['big', 'filesSizeBig', 10 << 20, 100 << 20], ['large', 'filesSizeLarge', 100 << 20, 1 << 30], ['huge', 'filesSizeHuge', 1 << 30, Infinity]];
const DATES: [string, string][] = [['any', 'filesDateAny'], ['today', 'today'], ['yesterday', 'yesterday'], ['week', 'filesDateWeek'], ['lastWeek', 'filesDateLastWeek'], ['month', 'filesDateMonth'], ['lastMonth', 'filesDateLastMonth'], ['year', 'filesDateYear'], ['lastYear', 'filesDateLastYear']];
const KIND_RE: Record<string, RegExp | null> = { any: null, image: /^(jpe?g|png|gif|webp|bmp|heic|avif|svg)$/, audio: /^(mp3|m4a|flac|ogg|opus|wav|aac|wma)$/, video: /^(mp4|mkv|webm|m4v|mov|avi|ts|m2ts|mts|flv|wmv|3gp)$/, doc: /^(pdf|epub|mobi|azw3?|docx?|xlsx?|pptx?|txt|md|rtf|odt|cbz|cbr)$/, archive: /^(zip|7z|rar|tar|gz|tgz|xz|bz2|zst|lz4|iso|001)$/, apk: /^(apk|apks|xapk|apkm)$/ };
function dateWindow(key: string): [number, number] {
  const now = new Date(); const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); const today = day(now); const D = 86400000;
  const weekStart = today - ((now.getDay() + 6) % 7) * D; const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime(); const yearStart = new Date(now.getFullYear(), 0, 1).getTime();
  switch (key) {
    case 'today': return [today, Infinity]; case 'yesterday': return [today - D, today]; case 'week': return [weekStart, Infinity]; case 'lastWeek': return [weekStart - 7 * D, weekStart];
    case 'month': return [monthStart, Infinity]; case 'lastMonth': return [new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime(), monthStart];
    case 'year': return [yearStart, Infinity]; case 'lastYear': return [new Date(now.getFullYear() - 1, 0, 1).getTime(), yearStart]; default: return [0, Infinity];
  }
}
const HISTORY = 'kt.files.searches';
const history = (): string[] => { try { return JSON.parse(localStorage.getItem(HISTORY) ?? '[]') as string[]; } catch { return []; } };
/** The search sheet: results from the folder (or the whole storage), each opened or shown in its folder. */
export function searchSheet(here: string, storageRoot: string, hidden: boolean, open: (e: Entry) => void, goTo: (dir: string) => void): void {
  let seq = 0; let timer = 0;
  const sh = openSheet(t('search'), t('close'), { onClose: () => { seq++; clearTimeout(timer); void plug().filesSearchStop?.({ id: 'page' })?.catch(() => undefined); } }); sh.el.classList.add('files-search-sheet');
  const q = h('input', { type: 'search', placeholder: t('filesSearchName'), dir: 'auto', autofocus: true }) as HTMLInputElement;
  let kind = 'any', size = 'any', date = 'any', hereOnly = true;
  const kindBtn = pickButton(t('filesKind'), Object.keys(KIND_RE).map((k): [string, string] => [k, t(({ any: 'filesKindAll', image: 'filesKindImages', audio: 'filesKindMusic', video: 'filesKindVideo', doc: 'filesKindDocs', archive: 'filesKindArchives', apk: 'filesKindApps' } as Record<string, string>)[k] as 'filesKindAll')]), 'any', (v) => { kind = v; void run(); }, t('close'));
  const sizeBtn = pickButton(t('fileSize'), SIZES.map(([k, l]): [string, string] => [k, t(l as 'filesSizeAny')]), 'any', (v) => { size = v; void run(); }, t('close'));
  const dateBtn = pickButton(t('fileDate'), DATES.map(([k, l]): [string, string] => [k, t(l as 'filesDateAny')]), 'any', (v) => { date = v; void run(); }, t('close'));
  const hereBox = h('input', { type: 'checkbox', checked: true, onchange: () => { hereOnly = hereBox.checked; void run(); } }) as HTMLInputElement;
  const list = h('div', { class: 'files-list list files-results' }); const status = h('p', { class: 'hint' }); const hist = h('div', { class: 'chip-row' });
  const drawHist = () => hist.replaceChildren(...history().slice(0, 8).map((x) => h('button', { type: 'button', class: 'chip small', onclick: () => { q.value = x; void run(); } }, x)));
  drawHist();
  sh.body.append(q, h('div', { class: 'chip-row files-filters' }, kindBtn, sizeBtn, dateBtn), h('label', { class: 'check-row' }, hereBox, h('span', null, t('filesSearchHereOnly'))), hist, status, list);
  const run = async () => {
    const text = q.value.trim(); const my = ++seq; if (!text && kind === 'any' && size === 'any' && date === 'any') { list.replaceChildren(); status.textContent = ''; return; }
    status.textContent = t('loading'); list.replaceChildren();
    try {
      const r = await plug().filesSearch({ path: hereOnly ? here : storageRoot, q: text, hidden, id: 'page' }); if (my !== seq) return;
      const re = KIND_RE[kind]; const [lo, hi] = SIZES.find(([k]) => k === size)!.slice(2) as [number, number]; const [from, to] = dateWindow(date);
      const got = r.entries.filter((e) => (!re || (!e.dir && re.test(e.ext ?? ''))) && (size === 'any' || (!e.dir && e.size >= lo && e.size <= hi)) && (date === 'any' || (e.mtime >= from && e.mtime < to)));
      if (text) { const hs = history().filter((x) => x !== text); hs.unshift(text); try { localStorage.setItem(HISTORY, JSON.stringify(hs.slice(0, 20))); } catch { /* none */ } drawHist(); }
      status.textContent = got.length ? `${countItems(got.length)}${r.entries.length >= 400 ? ' · ' + t('filesSearchCapped') : ''}` : t('filesNothingMatches');
      list.replaceChildren(...got.slice(0, 400).map((e) => h('div', { class: 'files-row', role: 'button', tabindex: '0', onclick: () => { sh.close(); open(e); } },
        h('span', { class: 'files-ic' }, icon(e.dir ? 'folder' : 'file')), h('span', { class: 'grow files-main' }, h('span', { class: 'files-name', dir: 'auto' }, e.name), h('small', { class: 'src', dir: 'ltr' }, `${e.dir ? '' : formatBytes(e.size) + ' · '}${e.path.slice(0, e.path.length - e.name.length - 1)}`)),
        iconButton('folder', t('filesShowInFolder'), (ev) => { ev.stopPropagation(); sh.close(); goTo(e.path.slice(0, e.path.length - e.name.length - 1)); }))));
    } catch (err) { status.textContent = String((err as Error).message ?? err); }
  };
  q.addEventListener('input', () => { clearTimeout(timer); timer = window.setTimeout(() => void run(), 350); });
  setTimeout(() => q.focus(), 60);
}

/* ---------- the archive maker: a name, the format, how hard, a password, the sources removed after ---------- */
export async function makeArchiveSheet(paths: string[], dir: string, started: (id: string, label: string, done: Promise<unknown>, cancel: () => void) => void, refresh: () => void): Promise<void> {
  const { createZip, makeFormats, makesOnComputer, cancelArchive, splitSizes } = await import('../archives');
  const sh = openSheet(t('filesCompress'), t('cancel'));
  // (A computer makes a zip (no password, no volumes, no note) or a 7z of the 7-Zip the app ships: its level — Store, Fast, Normal, Best —
  // and its password, which locks the names as well; the phone's own options stay the phone's.)
  const pc = makesOnComputer();
  const stem = paths.length === 1 ? baseOf(paths[0]).replace(/\.[^.]+$/, '') : baseOf(dir) || 'archive';
  const formats = makeFormats() as string[]; let format = formats[0]; let level = pc ? 5 : 6;
  const name = h('input', { type: 'text', value: stem, dir: 'auto' }) as HTMLInputElement;
  const only7z: HTMLElement[] = []; const onlyZip: HTMLElement[] = [];
  const sync = () => { if (!pc) return; for (const el of only7z) el.hidden = format !== '7z'; for (const el of onlyZip) el.hidden = format === '7z'; };
  const fmtBtn = pickButton(t('filesFormat'), formats.map((f): [string, string] => [f, f.toUpperCase()]), format, (v) => { format = v; sync(); }, t('close'));
  const lvlBtn = pc
    ? pickButton(t('filesLevel'), [['0', t('filesLevelStore')], ['1', t('filesLevelFast')], ['5', t('filesLevelNormal')], ['9', t('filesLevelBest')]], '5', (v) => { level = Number(v); }, t('close'))
    : pickButton(t('filesLevel'), [['0', t('filesLevelStore')], ['1', t('filesLevelFastest')], ['3', t('filesLevelFast')], ['6', t('filesLevelNormal')], ['8', t('filesLevelMax')], ['9', t('filesLevelUltra')]], '6', (v) => { level = Number(v); }, t('close'));
  const pw = h('input', { type: 'password', placeholder: t('filesPasswordOptional'), autocomplete: 'off' }) as HTMLInputElement; const del = h('input', { type: 'checkbox' }) as HTMLInputElement;
  let splitMb = 0; const splitLabel = (mb: number) => (mb === 0 ? t('filesSplitNone') : mb >= 1024 ? `${localDigits(mb / 1024)} GB` : `${localDigits(mb)} MB`);
  const splitBtn = pickButton(t('filesSplit'), splitSizes.map((mb): [string, string] => [String(mb), splitLabel(mb)]), '0', (v) => { splitMb = Number(v); }, t('close'));
  const comment = h('input', { type: 'text', placeholder: t('filesCommentOptional'), dir: 'auto' }) as HTMLInputElement;
  const pwField = h('label', { class: 'field' }, h('span', null, t('password')), pw);
  if (pc) {
    const pwHint = h('p', { class: 'hint files-7z-note' }, icon('lock'), h('span', null, t('files7zPasswordHint'))); const zipHint = h('p', { class: 'hint' }, t('filesZipNoPasswordPc'));
    const lvlField = h('label', { class: 'field' }, h('span', null, t('filesLevel')), lvlBtn);
    only7z.push(lvlField, pwField, pwHint); onlyZip.push(zipHint); sync();
    sh.body.append(h('div', { class: 'files-pcfields' }, h('label', { class: 'field' }, h('span', null, t('fileName')), name), h('label', { class: 'field' }, h('span', null, t('filesFormat')), fmtBtn), lvlField, pwField), pwHint, zipHint, h('p', { class: 'hint' }, t('filesCompressHint', { n: localDigits(paths.length) })));
  } else {
    sh.body.append(h('label', { class: 'field' }, h('span', null, t('fileName')), name), h('div', { class: 'chip-row files-filters' }, fmtBtn, lvlBtn, splitBtn), pwField, h('p', { class: 'hint' }, t('filesPasswordHint')), h('label', { class: 'field' }, h('span', null, t('filesComment')), comment), h('label', { class: 'check-row' }, del, h('span', null, t('filesDeleteSources'), h('small', { class: 'src' }, t('noUndoHint')))), h('p', { class: 'hint' }, t('filesCompressHint', { n: localDigits(paths.length) })), h('p', { class: 'hint' }, t('filesSplitHint')));
  }
  sh.actions.append(h('button', { type: 'button', class: 'btn primary', onclick: () => {
    const n = (name.value.trim() || stem).replace(/\.(zip|7z|tar|tar\.gz|tgz|tar\.xz)$/i, ''); sh.close();
    void (async () => {
      let shown = `${n}.${format}`; let replace = false; let clash: 'both' | 'replace' | undefined;
      // (A computer: a file of that name is not replaced unasked — keep both, replace, or cancel, as the app asks for other names that are taken.)
      if (pc) {
        const { pathExists } = await import('../archives');
        if (await pathExists(`${dir}/${shown}`)) {
          const a = await clashSheet(shown); if (a === 'cancel') return;
          if (a === 'replace') { replace = true; clash = 'replace'; } else { clash = 'both'; for (let k = 2; k < 100; k++) { const c = `${n} (${k}).${format}`; if (!(await pathExists(`${dir}/${c}`))) { shown = c; break; } } }
        }
      }
      const out = `${dir}/${shown}`;
      const done = pc ? createZip(out, paths, undefined, { format: format as never, level, password: format === '7z' ? pw.value || undefined : undefined, replace, clash }) : createZip(out, paths, undefined, { format: format as never, level, password: pw.value || undefined, deleteAfter: del.checked, comment: (format === 'zip' && comment.value.trim()) || undefined, splitMb });
      const id = `mk-${Date.now()}`; started(id, t('filesZipping', { name: shown }), done, () => void cancelArchive(id));
      void done.then((r) => { refresh(); if (r.cancelled) return; toast(t('filesZipped', { name: r.path ? r.path.split(/[\\/]/).pop() || shown : shown })); }, async (err) => { const { sevenErrorText } = await import('../archives'); toast(pc ? sevenErrorText(err) : String((err as Error).message ?? err), 'error', 5000); });
    })();
  } }, icon('archive'), t('filesCompress')));
}
/** The name of an archive is taken (a computer's Compress): keep both, replace, or cancel. */
export function clashSheet(name: string): Promise<'both' | 'replace' | 'cancel'> {
  return new Promise((res) => {
    let answered = false; const sh = openSheet(t('filesNameTakenTitle'), t('cancel'), { onClose: () => { if (!answered) res('cancel'); } });
    const pick = (a: 'both' | 'replace') => () => { answered = true; sh.close(); res(a); };
    sh.body.append(h('p', { dir: 'auto' }, t('filesNameTakenAsk', { name })));
    sh.actions.append(h('button', { type: 'button', class: 'btn tonal files-clash-both', onclick: pick('both') }, t('keepBoth')), h('button', { type: 'button', class: 'btn tonal files-clash-replace', onclick: pick('replace') }, t('replaceFiles')));
  });
}

/* ---------- the recycle bin ---------- */
/** Deleting: into the bin (a storage's hidden folder) unless the setting says for good. */
export const trashOn = (): boolean => localStorage.getItem('kt.files.trash') !== 'off';
export const setTrashOn = (on: boolean): void => { try { localStorage.setItem('kt.files.trash', on ? 'on' : 'off'); } catch { /* none */ } };
export async function toTrash(paths: string[]): Promise<{ moved: string[]; failed: string[] }> { return plug().filesTrash({ paths }); }
/** The old emptied by itself: once a day, what is past thirty days. */
export async function pruneTrash(): Promise<void> {
  const last = Number(localStorage.getItem('kt.files.trashPruned') ?? 0); if (Date.now() - last < 86400000) return;
  try { localStorage.setItem('kt.files.trashPruned', String(Date.now())); } catch { /* none */ }
  try { await plug().filesTrashEmpty({ olderThanDays: TRASH_DAYS }); } catch { /* none */ }
}
export function trashSheet(refresh: () => void): void {
  const sh = openSheet(t('filesTrash'), t('close')); const list = h('div', { class: 'dest-list' }); const status = h('p', { class: 'hint' }, t('loading'));
  sh.body.append(h('p', { class: 'hint' }, t('filesTrashHint', { days: localDigits(TRASH_DAYS) })), status, list);
  const load = async () => {
    try {
      const r = await plug().filesTrashList(); status.textContent = r.items.length ? countItems(r.items.length) : t('filesTrashEmptyMsg');
      list.replaceChildren(...r.items.map((it) => h('div', { class: 'dest-row files-trash-row' }, icon(it.dir ? 'folder' : 'file'), h('span', { class: 'grow files-main' }, h('span', { class: 'name', dir: 'auto' }, it.name), h('small', { class: 'src', dir: 'ltr' }, `${it.size ? formatBytes(it.size) + ' · ' : ''}${formatDate(it.at)} · ${it.from.slice(0, it.from.length - it.name.length - 1)}`)),
        iconButton('undo', t('filesRestore'), async () => { try { await plug().filesTrashRestore({ slot: it.slot }); toast(t('filesRestored', { name: it.name })); refresh(); void load(); } catch (err) { toast(String((err as Error).message ?? err), 'error'); } }),
        iconButton('trash', t('filesDeleteForever'), async () => { try { await plug().filesTrashEmpty({ slots: [it.slot] }); void load(); } catch (err) { toast(String((err as Error).message ?? err), 'error'); } }))));
      // (undo-redo) Emptying is for good — no Undo can bring it back —: asked first, with how many go.
      sh.actions.replaceChildren(h('button', { type: 'button', class: 'btn tonal', disabled: !r.items.length, onclick: async () => { const { confirmSheet } = await import('../ui/undo'); if (!(await confirmSheet(t('filesEmptyTrash'), [t('emptyBinAsk', { n: localDigits(r.items.length) })], t('emptyBinGo')))) return; try { await plug().filesTrashEmpty({}); toast(t('filesTrashEmptied')); void load(); } catch (err) { toast(String((err as Error).message ?? err), 'error'); } } }, icon('trash'), t('filesEmptyTrash')));
    } catch (err) { status.textContent = String((err as Error).message ?? err); }
  };
  void load();
}

const pad = (n: number, w: number) => String(n).padStart(w, '0');
/* (Renaming many at once: views/filesBatchUi.ts — the sheet — and views/filesBatch.ts — the plan, the run, the Undo.) */

/* ---------- properties, told whole ---------- */
export async function richProperties(rows: HTMLElement, e: Entry, line: (k: string, v: string) => HTMLElement): Promise<void> {
  const pl = plug(); if (e.dir) return;
  try {
    const m = await pl.filesMeta({ path: e.path });
    if (m.exif) { const x = m.exif; const parts = [x.make && x.model ? `${x.make} ${x.model}` : x.model ?? x.make, x.width && x.height ? `\u2066${x.width}×${x.height}\u2069` : '', x.aperture ? `ƒ/${x.aperture}` : '', x.exposure ? `${Number(x.exposure) < 1 ? `1/${Math.round(1 / Number(x.exposure))}` : x.exposure} s` : '', x.iso ? `ISO ${x.iso}` : '', x.focal ? `${x.focal} mm` : '', x.taken ? String(x.taken) : ''].filter(Boolean).join(' · '); if (parts) rows.append(line(t('filesPhoto'), parts)); if (x.lat !== undefined) rows.append(h('div', { class: 'files-prop' }, h('small', { class: 'src' }, t('filesPlace')), h('a', { href: `https://www.openstreetmap.org/?mlat=${x.lat}&mlon=${x.lon}#map=15/${x.lat}/${x.lon}`, target: '_blank', rel: 'noopener', dir: 'ltr' }, `${Number(x.lat).toFixed(5)}, ${Number(x.lon).toFixed(5)}`))); }
    if (m.media) { const x = m.media; const dur = x.duration ? `${Math.floor(Number(x.duration) / 60000)}:${pad(Math.floor((Number(x.duration) % 60000) / 1000), 2)}` : ''; const parts = [x.title, x.artist, x.album, x.year, dur, x.width && x.height ? `\u2066${x.width}×${x.height}\u2069` : '', x.bitrate ? `${Math.round(Number(x.bitrate) / 1000)} kb/s` : ''].filter(Boolean).join(' · '); if (parts) rows.append(line(t('filesMedia'), parts)); }
    if (m.apk) { const x = m.apk; rows.append(line(t('filesApp'), [x.label, x.package, x.version ? `v${x.version}` : '', x.installedVersion ? t('filesInstalledVersion', { v: String(x.installedVersion) }) : t('filesNotInstalled'), `SDK ${x.minSdk}–${x.targetSdk}`].filter(Boolean).join(' · '))); }
  } catch { /* none */ }
  const sums = h('div', { class: 'files-prop' }, h('small', { class: 'src' }, t('filesChecksums')), h('button', { type: 'button', class: 'btn small tonal', onclick: async () => { sums.replaceChildren(h('small', { class: 'src' }, t('filesChecksums')), h('span', null, '…')); try { const r = await pl.hashFile({ path: e.path }); sums.replaceChildren(h('small', { class: 'src' }, t('filesChecksums')), ...(['md5', 'sha1', 'sha256'] as const).map((k) => h('div', { class: 'files-sum' }, h('small', { class: 'src' }, k.toUpperCase()), h('code', { dir: 'ltr' }, r[k]), iconButton('copy', t('copied'), () => { void navigator.clipboard?.writeText(r[k]); toast(t('copied')); })))); } catch (err) { sums.append(h('span', null, String((err as Error).message ?? err))); } } }, icon('shield'), t('filesCompute')));
  rows.append(sums);
}

/* ---------- the text editor ---------- */
/** Where the editor's bytes come from and go to: a file here (the plugin's uriRead/uriWrite with a path), or a link
 *  another app handed in («Edit with Kurokawa»: written back only when it let us). */
export type EditorIo = { /** The bytes (all up to 5 MB), or one part of a bigger file: from `offset`, `max` bytes. */ read(o?: { offset?: number; max?: number }): Promise<{ bytes: Uint8Array; size: number; whole: boolean }>; write?(bytes: Uint8Array): Promise<void>; openWith?: () => void; caption?: string };
/** The bytes of a file here, through the plugin (null where it cannot: the old UTF-8 way then). */
export function fileIo(path: string): EditorIo | null {
  const p = ktPlugin() as unknown as { uriRead?(o: { path: string; max: number; offset?: number }): Promise<{ b64: string; size: number; whole: boolean }>; uriWrite?(o: { path: string; b64: string }): Promise<unknown> } | null;
  if (!p?.uriRead || !p.uriWrite) return null;
  return {
    read: async (o) => { const { fromB64 } = await import('./textCodec'); const r = await p.uriRead!({ path, max: o?.max ?? 5_000_000, offset: o?.offset }); if (typeof r?.b64 !== 'string') throw new Error('noBytes'); return { bytes: fromB64(r.b64), size: r.size, whole: r.whole !== false }; },
    write: async (bytes) => { const { toB64 } = await import('./textCodec'); await p.uriWrite!({ path, b64: toB64(bytes) }); },
  };
}
export async function editorSheet(e: Entry, refresh: () => void, io: EditorIo | null = fileIo(e.path), onClose?: () => void): Promise<void> {
  // (The editor itself — find and replace, line numbers, character sets, line endings — is views/filesEditor.ts.)
  const { openEditor } = await import('./filesEditor'); return openEditor(e, refresh, io, onClose, plug());
}

/* ---------- the picture viewer: pinch to zoom; a swipe — the picture following the finger — to the folder's next or
   previous picture or GIF; its videos among them, each a still with a Play button (a swipe there would fight the
   player's seeking, so the video plays in the player — mpv —, with the folder's videos as its queue). The still is the
   phone's or mpv's own frame (ui/videoStill.ts), never the web view's <video>. ---------- */
export async function imageViewer(items: Entry[], index: number, urlOf: (p: string) => Promise<string | null>, onDelete: (e: Entry) => void, o: { readOnly?: boolean; onClose?: () => void } = {}): Promise<void> {
  const pl = plug(); let i = index; const sh = openSheet(items[i].name, t('close'), { onClose: o.onClose }); sh.el.classList.add('files-viewer');
  const img = h('img', { class: 'files-viewer-img', alt: '', draggable: 'false' }) as HTMLImageElement;
  let vidUrl = '';
  const play = h('button', { type: 'button', class: 'files-viewer-play', hidden: true, 'aria-label': t('play'), onclick: () => { const e = items[i]; if (!vidUrl) return; sh.close(); void import('./player').then((m) => m.openPlayer(vidUrl, e.name, /^arc:\/\//.test(e.path) ? {} : { localPath: e.path })); } }, icon('play'));
  const isVid = (e: Entry) => isVideo(e.name);
  const stage = h('div', { class: 'files-viewer-stage' }, img, play); const counter = h('small', { class: 'src' });
  let scale = 1, tx = 0, ty = 0; const apply = () => { img.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`; };
  const title = sh.el.querySelector('.sheet-head h3') as HTMLElement | null;
  // (What the web view cannot draw — HEIC/HEIF, TIFF — is decoded by the phone to a JPEG in the cache first.)
  const needsDecode = (name: string) => /\.(heic|heif|hif|tiff?|wbmp)$/i.test(name);
  const decodeIt = async (e: Entry): Promise<string | null> => { const p = pl as unknown as { filesDecode?(o: { path: string }): Promise<{ path: string }> } | null; if (!p?.filesDecode) return null; try { let local = e.path; if (/^arc:\/\//.test(e.path)) local = await (await import('./filesArc')).arcFetch(e.path); const r = await p.filesDecode({ path: local }); const { localFileUrl } = await import('../player/files'); return localFileUrl(r.path); } catch { return null; } };
  let showing = 0;
  const show = async () => { const my = ++showing; const e = items[i]; if (title) title.textContent = e.name; counter.textContent = `${localDigits(i + 1)} / ${localDigits(items.length)}`; scale = 1; tx = ty = 0; apply(); const v = isVid(e); play.hidden = !v; for (const b of imageOnly) b.hidden = v; vidUrl = '';
    if (v) { img.onerror = null; img.removeAttribute('src'); const [u, still] = await Promise.all([urlOf(e.path), /^arc:\/\//.test(e.path) ? arcThumb(e.path, 1280).catch(() => null) : videoStill(e.path, 1280)]); if (my !== showing) return; vidUrl = u ?? ''; if (still) img.src = still; return; }
    img.classList.add('loading'); const u = needsDecode(e.name) ? await decodeIt(e) : await urlOf(e.path); if (my !== showing) return; img.src = u ?? ''; img.classList.remove('loading'); img.onerror = () => { if (my !== showing) return; void decodeIt(e).then((d) => { if (d && my === showing) img.src = d; }); }; };
  // (Pointers: one drags when zoomed, swipes sideways to the next picture, or down to close; two pinch; a double tap
  // zooms in where it was tapped, and out again.)
  const pts = new Map<number, { x: number; y: number }>(); let startDist = 0, startScale = 1, sx = 0, sy = 0, stx = 0, sty = 0; let axis: '' | 'x' | 'y' = ''; let lastTap = 0, lastX = 0, lastY = 0;
  let tr: Track | null = null; let abandoned = false; const rtlNow = (): boolean => getComputedStyle(document.documentElement).direction === 'rtl';
  const zoomAt = (x: number, y: number) => { if (scale > 1) { scale = 1; tx = ty = 0; } else { const r = stage.getBoundingClientRect(); scale = 2.5; tx = (r.left + r.width / 2 - x) * (scale - 1); ty = (r.top + r.height / 2 - y) * (scale - 1); } settle(img, { transform: `translate(${tx}px, ${ty}px) scale(${scale})` }, 220); };
  // (Put back: a cancel — the browser took the finger, the system's Back gesture began —, or a second finger that turned the drag into a pinch.)
  const home = () => { tx = ty = 0; img.style.transition = 'none'; apply(); sh.el.style.opacity = ''; axis = ''; tr = null; };
  stage.addEventListener('pointerdown', (ev) => { if (play.contains(ev.target as Node)) return; stage.setPointerCapture(ev.pointerId); pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY }); if (pts.size === 2) { const [a, b] = [...pts.values()]; startDist = Math.hypot(a.x - b.x, a.y - b.y); startScale = scale; if (axis && scale === 1) home(); abandoned = true; } else { abandoned = false; sx = ev.clientX; sy = ev.clientY; stx = tx; sty = ty; axis = ''; tr = new Track(sx, sy, ev.timeStamp); const g = grab(img, 'x'); void g; } });
  stage.addEventListener('pointermove', (ev) => {
    if (!pts.has(ev.pointerId)) return; pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (pts.size === 2) { const [a, b] = [...pts.values()]; scale = Math.max(1, Math.min(6, startScale * Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, startDist))); apply(); return; }
    if (abandoned) return;
    if (scale > 1) { tx = stx + (ev.clientX - sx); ty = sty + (ev.clientY - sy); apply(); return; }
    tr?.add(ev.clientX, ev.clientY, ev.timeStamp); const mx = ev.clientX - sx, my = ev.clientY - sy;
    if (!axis) { if (Math.abs(mx) < 10 && Math.abs(my) < 10) return; axis = my > 0 && my > Math.abs(mx) * 1.2 ? 'y' : 'x'; }
    if (axis === 'y') { ty = Math.max(0, my); tx = 0; apply(); sh.el.style.opacity = String(Math.max(0.35, 1 - ty / 500)); }
    else if (items.length > 1) { tx = mx; apply(); }
  });
  const up = (ev: PointerEvent) => {
    if (!pts.has(ev.pointerId)) return; pts.delete(ev.pointerId); if (pts.size !== 0) return;
    // (A pinch, or a drag that a second finger joined, ends with every finger up: nothing is closed or turned.)
    if (abandoned) { abandoned = false; if (scale < 1.12) { scale = 1; tx = ty = 0; axis = ''; tr = null; sh.el.style.opacity = ''; settle(img, { transform: 'translate(0px, 0px) scale(1)' }, 200, () => apply()); } return; }
    if (scale !== 1) return;
    const dx = ev.clientX - sx, dy = ev.clientY - sy; const t = tr; tr = null;
    if (axis === 'y' && commits(dy, 110, t?.velocity('y', ev.timeStamp) ?? 0, 0.5, 40)) { sh.close(); return; }
    const flick = t?.velocity('x', ev.timeStamp) ?? 0; const next = axis === 'x' && items.length > 1 && commits(Math.abs(dx), 60, Math.abs(flick) * (Math.sign(flick) === Math.sign(dx) ? 1 : 0), 0.5, 30);
    tx = ty = 0; settle(img, { transform: `translate(0px, 0px) scale(${scale})` }, 200, () => { apply(); }); sh.el.style.opacity = '';
    // (Toward the line's start goes back, toward its end goes on — mirrored in Arabic, as the page swipe is.)
    if (next) { i = (i + (dx * (rtlNow() ? -1 : 1) < 0 ? 1 : -1) + items.length) % items.length; void show(); return; }
    if (!axis && ev.pointerType !== 'mouse') { const now = Date.now(); if (now - lastTap < 300 && Math.hypot(ev.clientX - lastX, ev.clientY - lastY) < 30) { lastTap = 0; zoomAt(ev.clientX, ev.clientY); } else { lastTap = now; lastX = ev.clientX; lastY = ev.clientY; } }
  };
  stage.addEventListener('pointerup', (ev) => { const zoomed = scale > 1; up(ev); if (zoomed && pts.size === 0 && !axis && ev.pointerType !== 'mouse') { const now = Date.now(); if (now - lastTap < 300) { lastTap = 0; zoomAt(ev.clientX, ev.clientY); } else { lastTap = now; lastX = ev.clientX; lastY = ev.clientY; } } });
  stage.addEventListener('pointercancel', (ev) => { pts.delete(ev.pointerId); if (!pts.size) { abandoned = false; if (scale < 1.12) { scale = 1; home(); } } });
  stage.addEventListener('dblclick', (ev) => { if ((ev as MouseEvent).detail && matchMedia('(pointer: fine)').matches) zoomAt(ev.clientX, ev.clientY); });
  sh.body.append(stage, h('div', { class: 'row files-viewer-bar' }, iconButton('chevronLeft', t('previous'), () => { i = (i - 1 + items.length) % items.length; void show(); }), counter, iconButton('chevronRight', t('next'), () => { i = (i + 1) % items.length; void show(); })));
  const imageOnly: HTMLElement[] = []; const mark = (b: HTMLElement) => { imageOnly.push(b); return b; };
  const ocr = pl as unknown as { ocrFile?(o: { path: string; lang: string }): Promise<{ text: string }> } | null;
  if (ocr?.ocrFile) sh.actions.append(mark(h('button', { type: 'button', class: 'btn tonal small', onclick: async (ev: Event) => { const b = ev.currentTarget as HTMLButtonElement; b.disabled = true; try { let local = items[i].path; if (/^arc:\/\//.test(local)) local = await (await import('./filesArc')).arcFetch(local); const { loadScreen } = await import('../screen/config'); const r = await ocr.ocrFile!({ path: local, lang: loadScreen().source || 'en' }); if (!r.text.trim()) { toast(t('ocrNothing'), 'error'); } else { const ts = openSheet(t('ocrText'), t('close'), { stack: true }); ts.body.append(h('textarea', { rows: 10, dir: 'auto', readonly: 'true' }, r.text)); ts.actions.append(h('button', { type: 'button', class: 'btn primary', onclick: () => void navigator.clipboard?.writeText(r.text).then(() => toast(t('copied'))) }, icon('copy'), t('copy'))); } } catch (err) { toast(String((err as Error).message ?? err), 'error'); } b.disabled = false; } }, icon('type'), t('ocrCopy'))));
  if (!o.readOnly) sh.actions.append(
    h('button', { type: 'button', class: 'btn tonal small', onclick: () => void pl.shareFile({ path: items[i].path, title: items[i].name }) }, icon('share'), t('share')),
    mark(h('button', { type: 'button', class: 'btn tonal small', onclick: () => void pl.filesWallpaper({ path: items[i].path }).then(() => toast(t('filesWallpaperSet'))).catch((err) => toast(String((err as Error).message ?? err), 'error')) }, icon('images'), t('filesSetWallpaper'))),
    h('button', { type: 'button', class: 'btn tonal small', onclick: () => void pl.openWith({ path: items[i].path, mime: isVid(items[i]) ? 'video/*' : 'image/*', title: items[i].name }) }, icon('external'), t('openWith')),
    h('button', { type: 'button', class: 'btn tonal small', onclick: () => { const e = items[i]; sh.close(); onDelete(e); } }, icon('trash'), t('delete')));
  await show();
}

/* ---------- the storage analyzer ---------- */
type Dup = { size: number; files: Entry[] };
type Report = { total: number; files: number; largest: Entry[]; old: Entry[]; screenshots: Entry[]; screenshotsSize: number; screenshotsCount: number; temp: Entry[]; tempSize: number; tempCount: number; apks: Entry[]; duplicates?: Dup[]; duplicatesSize?: number; kinds: { kind: string; size: number; count: number }[]; folders: { path: string; size: number; count: number }[] };
type APlug = Plug & { filesAnalyze(o: { path: string }): Promise<Report>; /** The doubles, looked for only when their tab is opened: they read the files (up to 4 GB). */ filesDuplicates(o: { path: string }): Promise<{ duplicates: Dup[]; duplicatesSize: number }>; filesAnalyzeStop(): Promise<void>; addListener(ev: string, fn: (d: { id: string; status: string; files?: number; name?: string }) => void): Promise<{ remove(): void }> };
const KIND_LABEL: Record<string, string> = { image: 'filesKindImages', audio: 'filesKindMusic', video: 'filesKindVideo', doc: 'filesKindDocs', archive: 'filesKindArchives', apk: 'filesKindApps', other: 'filesKindOther' };
export async function analyzerSheet(root: { name: string; path: string; total?: number; free?: number }, open: (e: Entry) => void, goTo: (dir: string) => void, del: (paths: string[]) => void): Promise<void> {
  const pl = plug() as APlug; let running = true; let sub: { remove(): void } | null = null; let closed = false;
  // (Closed while it looks: the walk is stopped, not left to run on behind the page.)
  const sh = openSheet(t('filesAnalyzer'), t('close'), { onClose: () => { closed = true; sub?.remove(); if (running) void pl.filesAnalyzeStop(); } }); sh.el.classList.add('files-analyzer');
  const status = h('p', { class: 'hint', dir: 'auto' }, t('filesAnalyzing', { name: root.name })); const body = h('div'); sh.body.append(status, body);
  let told: (d: { files?: number; ofFiles?: number; name?: string }) => void = (d) => { status.textContent = `${t('filesAnalyzing', { name: root.name })} · ${countItems(d.files ?? 0)} · ${d.name ?? ''}`; };
  sub = await pl.addListener('files', (d) => { if (d.id === 'analyze' && d.status === 'progress') told(d); }); if (closed) { sub.remove(); return; }
  sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => void pl.filesAnalyzeStop() }, t('cancel')));
  let rep: Report;
  try { rep = await pl.filesAnalyze({ path: root.path }); } catch (err) { running = false; status.textContent = String((err as Error).message ?? err); sh.actions.replaceChildren(); return; }
  running = false; if (closed) return; sh.actions.replaceChildren();
  const used = root.total && root.free !== undefined ? root.total - root.free : rep.total;
  status.replaceChildren(h('b', null, `${formatBytes(rep.total)} · ${countItems(rep.files)}`), h('br'), h('small', { class: 'src' }, root.total ? t('filesFreeOf', { free: formatBytes(root.free ?? 0), total: formatBytes(root.total) }) + ` · ${t('filesUsed')} ${formatBytes(used)}` : ''));
  // the tabs
  const tabs: [string, string, () => HTMLElement][] = [
    ['kinds', t('filesByKind'), () => h('div', { class: 'files-kinds-bars' }, ...rep.kinds.sort((a, b) => b.size - a.size).map((k) => h('div', { class: 'files-kind-row' }, h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('span', null, t((KIND_LABEL[k.kind] ?? 'filesKindOther') as 'filesKindOther')), h('small', { class: 'src' }, `${formatBytes(k.size)} · ${countItems(k.count)}`)), h('div', { class: 'files-usage-bar' }, h('i', { style: { width: `${rep.total ? Math.round((k.size / rep.total) * 100) : 0}%` } })))))],
    ['folders', t('filesBiggestFolders'), () => h('div', { class: 'dest-list' }, ...rep.folders.map((f) => h('button', { type: 'button', class: 'dest-row', onclick: () => { sh.close(); goTo(f.path); } }, icon('folder'), h('span', { class: 'grow files-main' }, h('span', { class: 'name', dir: 'auto' }, baseOf(f.path) || f.path), h('small', { class: 'src', dir: 'ltr' }, f.path)), h('small', { class: 'src' }, `${formatBytes(f.size)} · ${countItems(f.count)}`))))],
    ['largest', t('filesLargestFiles'), () => fileList(rep.largest)],
    ['dups', t('filesDuplicates'), () => dupPane()],
    ['old', t('filesOldFiles'), () => fileList(rep.old)],
    ['shots', `${t('filesScreenshots')} · ${formatBytes(rep.screenshotsSize)}`, () => fileList(rep.screenshots)],
    ['temp', `${t('filesLeftovers')} · ${formatBytes(rep.tempSize)}`, () => fileList(rep.temp)],
    ['apks', t('filesKindApps'), () => fileList(rep.apks)],
  ];
  /** The doubles: looked for when the tab is opened the first time, then kept; what cannot be done is said, with another try. */
  let dupHost: HTMLElement | null = null;
  function dupPane(): HTMLElement {
    if (dupHost) return dupHost; const host = dupHost = h('div');
    const found = (list: Dup[]) => host.replaceChildren(...(list.length ? [h('p', { class: 'hint' }, t('filesDuplicatesHint')), ...list.map((g) => h('div', { class: 'files-dup-group' }, h('small', { class: 'src' }, `${formatBytes(g.size)} × ${localDigits(g.files.length)}`), fileList(g.files, g.files.slice(1).map((x) => x.path))))] : [h('p', { class: 'hint' }, t('filesNothingHere'))]));
    const look = async () => {
      const line = h('p', { class: 'hint', dir: 'auto' }, t('loading')); host.replaceChildren(h('div', { class: 'row files-dup-wait' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), line)); running = true;
      told = (d) => { line.textContent = `${localDigits(d.files ?? 0)} / ${localDigits(d.ofFiles ?? 0)} · ${d.name ?? ''}`; };
      try { const r = await pl.filesDuplicates({ path: root.path }); running = false; if (r.duplicatesSize) { dupLabel = `${t('filesDuplicates')} · ${formatBytes(r.duplicatesSize)}`; drawTabs(); } found(r.duplicates); }
      catch (err) { running = false; host.replaceChildren(h('p', { class: 'hint' }, String((err as Error).message ?? err)), h('button', { type: 'button', class: 'btn tonal', onclick: () => void look() }, icon('refresh'), t('tryAgain'))); }
    };
    if (rep.duplicates) found(rep.duplicates); else void look(); return host;
  }
  let dupLabel = rep.duplicatesSize ? `${t('filesDuplicates')} · ${formatBytes(rep.duplicatesSize)}` : t('filesDuplicates');
  function fileList(items: Entry[], preselect: string[] = []): HTMLElement {
    const picked = new Set(preselect); const bar = h('div', { class: 'row', style: { gap: '8px', alignItems: 'center', margin: '6px 0' } });
    const drawBar = () => bar.replaceChildren(h('button', { type: 'button', class: 'chip small', onclick: () => { for (const e of items) picked.add(e.path); redraw(); } }, t('filesSelectAll')), h('button', { type: 'button', class: 'chip small', onclick: () => { picked.clear(); redraw(); } }, t('filesNone')), h('span', { class: 'grow' }), h('button', { type: 'button', class: 'btn small primary danger', disabled: !picked.size, onclick: () => { sh.close(); del([...picked]); } }, icon('trash'), `${t('delete')} (${localDigits(picked.size)})`));
    const list = h('div', { class: 'dest-list' });
    const redraw = () => { drawBar(); list.replaceChildren(...items.map((e) => h('label', { class: 'dest-row' + (picked.has(e.path) ? ' on' : '') }, h('input', { type: 'checkbox', checked: picked.has(e.path), onchange: (ev: Event) => { if ((ev.target as HTMLInputElement).checked) picked.add(e.path); else picked.delete(e.path); redraw(); } }), h('span', { class: 'grow files-main', onclick: (ev: Event) => { ev.preventDefault(); sh.close(); open(e); } }, h('span', { class: 'name', dir: 'auto' }, e.name), h('small', { class: 'src', dir: 'ltr' }, `${formatBytes(e.size)} · ${formatDate(e.mtime)} · ${e.path.slice(0, e.path.length - e.name.length - 1)}`))))); if (!items.length) list.append(h('p', { class: 'hint' }, t('filesNothingHere'))); };
    redraw(); return h('div', null, bar, list);
  }
  const chips = h('div', { class: 'chip-row files-an-tabs' }); const pane = h('div');
  let cur = 'kinds';
  const drawTabs = () => { chips.replaceChildren(...tabs.map(([k, label]) => h('button', { type: 'button', class: 'chip small' + (cur === k ? ' on' : ''), onclick: () => { cur = k; drawTabs(); pane.replaceChildren(tabs.find(([x]) => x === k)![2]()); } }, k === 'dups' ? dupLabel : label))); };
  drawTabs(); pane.replaceChildren(tabs[0][2]()); body.append(chips, pane);
}

/** An archive's facts for the properties sheet: the format, how many files, the size inside, how far squeezed. */
export async function archiveProperties(rows: HTMLElement, e: Entry, line: (k: string, v: string) => HTMLElement): Promise<void> {
  if (e.dir || !(canExtractName(e.name) || /\.cbz$/i.test(e.name))) return;
  try { const { listArchive } = await import('../archives'); const info = await listArchive(e.path); const files = info.entries.filter((x) => !x.dir).length; const ratio = info.total > 0 && e.size > 0 ? Math.round((e.size / info.total) * 100) : 0; rows.append(line(t('filesArchive'), [info.format.toUpperCase(), countItems(files), info.total > 0 ? `${formatBytes(info.total)} ${t('filesInside')}` : '', ratio ? t('packedTo', { pct: localDigits(ratio) }) : '', info.encrypted ? t('encrypted') : ''].filter(Boolean).join(' · '))); } catch { /* not readable */ }
}

/* ---------- the vault: files locked with a password (AES-256-GCM, the name hidden inside) ---------- */
type VPlug = Plug & { vaultJob(o: { id: string; lock: boolean; password: string; paths: string[]; deleteAfter: boolean }): Promise<{ id: string }>; vaultCancel(o: { id: string }): Promise<void>; vaultPeek(o: { path: string; password: string }): Promise<{ name: string }>; vaultOpen(o: { path: string; password: string }): Promise<{ path: string; name: string }> };
const vplug = (): VPlug | null => { const p = plug() as unknown as VPlug | null; return p?.vaultJob ? p : null; };
export const canVault = (): boolean => !!vplug();
export const isLockedName = (n: string): boolean => /\.kurokawa$/i.test(n);
/** The password kept for this session only (never written), so one unlock serves the next files. */
let sessionPw = '';
export const forgetVaultPassword = (): void => { sessionPw = ''; };
function passwordSheet(title: string, hint: string, confirm: boolean, cb: (pw: string, deleteAfter: boolean) => void, deleteLabel?: string): void {
  const sh = openSheet(title, t('cancel')); const pw = h('input', { type: 'password', dir: 'ltr', autocomplete: 'new-password', value: sessionPw }) as HTMLInputElement; const pw2 = h('input', { type: 'password', dir: 'ltr', autocomplete: 'new-password' }) as HTMLInputElement; const del = h('input', { type: 'checkbox', checked: false }) as HTMLInputElement; /* (undo-redo) unticked by default: deleting the originals cannot be undone, and a forgotten password would lose them */
  sh.body.append(h('p', { class: 'hint' }, hint), h('label', { class: 'field' }, h('span', null, t('password')), pw), ...(confirm ? [h('label', { class: 'field' }, h('span', null, t('vaultAgain')), pw2)] : []), ...(deleteLabel ? [h('label', { class: 'check-row' }, del, h('span', null, deleteLabel, h('small', { class: 'src vault-risk' }, confirm ? t('vaultDeleteRisk') : t('vaultUnlockRisk'))))] : []));
  sh.actions.append(h('button', { type: 'button', class: 'btn primary', onclick: () => { const v = pw.value; if (!v) { pw.focus(); return; } if (confirm && v !== pw2.value) { toast(t('vaultMismatch'), 'error'); pw2.focus(); return; } if (confirm && v.length < 4) { toast(t('vaultShort'), 'error'); return; } sessionPw = v; sh.close(); cb(v, del.checked); } }, icon('lock'), title));
  setTimeout(() => (sessionPw ? (confirm ? pw2 : pw) : pw).focus(), 60);
}
/** Locks (or unlocks) a selection as a job; `started` draws the job row, `refresh` relists when it ends. */
export function vaultSheet(lock: boolean, paths: string[], started: (id: string, label: string, cancel: () => void) => HTMLElement, refresh: () => void): void {
  const p = vplug(); if (!p) return;
  passwordSheet(lock ? t('vaultLock') : t('vaultUnlock'), lock ? t('vaultLockHint') : t('vaultUnlockHint'), lock, (pw, deleteAfter) => {
    const id = `vj-${Date.now()}`; const el = started(id, lock ? t('vaultLocking', { n: localDigits(paths.length) }) : t('vaultUnlocking', { n: localDigits(paths.length) }), () => void p.vaultCancel({ id }));
    void p.vaultJob({ id, lock, password: pw, paths, deleteAfter }).catch((e) => { el.remove(); toast(String((e as Error).message ?? e), 'error'); });
    const sub = (ev: { id: string; status: string; message?: string }) => { if (ev.id !== id) return; if (ev.status === 'failed' && ev.message === 'wrongPassword') { sessionPw = ''; toast(t('wrongPassword'), 'error'); } if (ev.status !== 'progress') { el.remove(); refresh(); void off.then((s) => s.remove()); } };
    const off = hear(p as never, 'files', sub);
  }, lock ? t('vaultDeleteSources') : t('vaultDeleteLocked'));
}
/** A locked file opened: the password asked (the session's tried first), the plain copy made in the cache and handed to `open`. */
export async function openLocked(e: Entry, open: (local: Entry) => Promise<void>): Promise<void> {
  const p = vplug(); if (!p) return;
  const tryWith = async (pw: string) => { const r = await p.vaultOpen({ path: e.path, password: pw }); await open({ ...e, path: r.path, name: r.name }); };
  if (sessionPw) { try { await tryWith(sessionPw); return; } catch { sessionPw = ''; } }
  passwordSheet(t('vaultUnlock'), t('vaultOpenHint'), false, (pw) => { void tryWith(pw).catch((err) => { sessionPw = ''; toast(String((err as Error).message ?? err) === 'wrongPassword' ? t('wrongPassword') : String((err as Error).message ?? err), 'error'); }); });
}

/* ---------- hidden folders (kept out of the listing until shown again) and .nomedia ---------- */
const HIDDEN = 'kt.files.hiddenPaths';
export const hiddenPaths = (): string[] => { try { return JSON.parse(localStorage.getItem(HIDDEN) ?? '[]') as string[]; } catch { return []; } };
export const hidePath = (p: string): void => { const a = hiddenPaths(); if (!a.includes(p)) a.push(p); try { localStorage.setItem(HIDDEN, JSON.stringify(a)); } catch { /* none */ } };
export const unhidePath = (p: string): void => { try { localStorage.setItem(HIDDEN, JSON.stringify(hiddenPaths().filter((x) => x !== p))); } catch { /* none */ } };
export function hiddenSheet(go: (p: string) => void, refresh: () => void): void {
  const sh = openSheet(t('filesHiddenFolders'), t('close')); const draw = () => { const a = hiddenPaths(); sh.body.replaceChildren(h('p', { class: 'hint' }, a.length ? t('filesHiddenHint') : t('filesHiddenNone')), h('div', { class: 'dest-list' }, ...a.map((p) => h('div', { class: 'dest-row' }, icon('eyeOff'), h('span', { class: 'grow files-main' }, h('span', { class: 'name', dir: 'auto' }, p.split('/').pop()), h('small', { class: 'src', dir: 'ltr' }, p)), iconButton('external', t('open'), () => { sh.close(); go(p); }), iconButton('eye', t('filesUnhide'), () => { unhidePath(p); draw(); refresh(); }))))); };
  draw();
}
export async function toggleNomedia(dir: string): Promise<boolean> {
  const pl = plug(); const path = `${dir}/.nomedia`;
  // (A .nomedia already there is removed; else made — an empty file the media scanner honours.)
  try { await pl.filesHead({ path, max: 1 }); await pl.filesJob({ op: 'delete', paths: [path], conflict: 'replace' }); return false; } catch { /* not there */ }
  await pl.filesWrite({ path, text: '' }); return true;
}

/* ---------- the Files settings: how the page looks and behaves, with a backup of it all ---------- */
export async function filesSettingsSheet(at: string, apply: () => void): Promise<void> {
  const { prefs, savePrefs } = await import('./files'); const { getSettings, updateSettings } = await import('../settings'); const { navigate } = await import('../router');
  const sh = openSheet(t('filesSettings'), t('close'));
  const row = (label: string, el: HTMLElement, hint?: string) => h('label', { class: 'row switch-row' }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), el);
  const tog = (label: string, on: boolean, set: (v: boolean) => void, hint?: string) => row(label, h('input', { type: 'checkbox', checked: on, onchange: (e: Event) => { set((e.target as HTMLInputElement).checked); savePrefs(); apply(); } }), hint);
  const sec = (title: string) => h('p', { class: 'files-sec' }, title);
  const viewBtn = pickButton(t('filesDefaultView'), [['grid', t('filesGrid')], ['gallery', t('filesGallery')], ['list', t('filesListView')]], prefs.view, (v) => { prefs.view = v as 'grid' | 'list' | 'gallery'; savePrefs(); apply(); }, t('close'));
  const sortBtn = pickButton(t('sortBy'), [['name', t('sortName')], ['date', t('sortDate')], ['size', t('sortSize')], ['type', t('sortType')]], prefs.sort, (v) => { prefs.sort = v as typeof prefs.sort; savePrefs(); apply(); }, t('close'));
  const densBtn = pickButton(t('filesRowsDensity'), [['compact', t('filesCompact')], ['comfortable', t('filesComfortable')]], prefs.density ?? (document.documentElement.classList.contains('pc') ? 'comfortable' : 'compact'), (v) => { prefs.density = v as 'comfortable' | 'compact'; savePrefs(); apply(); }, t('close'));
  const sizeBtn = pickButton(t('filesTextSize'), [['small', t('filesTextSmall')], ['normal', t('filesTextNormal')], ['large', t('filesTextLarge')], ['larger', t('filesTextLarger')]], prefs.textSize ?? 'normal', (v) => { prefs.textSize = v === 'normal' ? undefined : (v as 'small' | 'large' | 'larger'); savePrefs(); apply(); }, t('close'));
  const s = getSettings();
  const toneBtn = pickButton(t('filesTheme'), [['auto', t('filesThemeAuto')], ['light', t('filesThemeLight')], ['dark', t('filesThemeDark')], ['black', t('filesThemeBlack')]], s.uiMode === 'light' ? 'light' : s.uiMode === 'dark' ? (s.darkTone === 'black' ? 'black' : 'dark') : 'auto', (v) => { updateSettings({ uiMode: v === 'auto' ? 'auto' : v === 'light' ? 'light' : 'dark', darkTone: v === 'black' ? 'black' : s.darkTone === 'black' ? 'default' : s.darkTone } as never); }, t('close'));
  const home = h('div', { class: 'row' }, h('span', { class: 'grow files-main' }, h('span', null, t('filesHomeFolder')), h('small', { class: 'src', dir: 'auto' }, prefs.home || t('filesHomeNone'))), h('button', { type: 'button', class: 'btn text small', onclick: () => { prefs.home = at; savePrefs(); (home.querySelector('small') as HTMLElement).textContent = at; toast(t('filesHomeSet')); } }, t('filesUseThis')), h('button', { type: 'button', class: 'btn text small', onclick: () => { prefs.home = undefined; savePrefs(); (home.querySelector('small') as HTMLElement).textContent = t('filesHomeNone'); } }, t('reset')));
  const { canVerifyFull } = await import('./files'); const canFull = canVerifyFull();
  const verifyBtn = pickButton(t('filesVerify'), [['size', t('filesVerifySize')], ['full', t('filesVerifyFull')]], prefs.verify === 'full' ? 'full' : 'size', (v) => { prefs.verify = v === 'full' ? 'full' : 'size'; savePrefs(); }, t('close'));
  const verifyRow = h('div', { class: 'row files-verify-row' }, h('span', { class: 'grow files-main' }, h('span', null, t('filesVerify')), h('small', { class: 'src' }, t('filesVerifyHint'))), verifyBtn);
  const { canRunJobs } = await import('./files');
  const runBtn = pickButton(t('filesRunJobs'), [['one', t('filesRunOne')], ['together', t('filesRunTogether')]], prefs.jobsMode === 'together' ? 'together' : 'one', (v) => { prefs.jobsMode = v === 'together' ? 'together' : 'one'; savePrefs(); void import('./filesQueue').then((q) => q.modeChanged()); }, t('close'));
  const runRow = h('div', { class: 'row files-verify-row files-runjobs-row' }, h('span', { class: 'grow files-main' }, h('span', null, t('filesRunJobs')), h('small', { class: 'src' }, t('filesRunJobsHint'))), runBtn);
  // (The phone's file index: a computer's is chosen folder by folder in its own search page. Its row comes with its
  // answer — none where the app has no index —, the sheet does not wait for it.)
  const indexRow = h('div', { class: 'files-index-row' });
  if (ktPlugin()) void import('./filesIndex').then(async (ix) => {
    const s0 = await ix.openIndex(); if (!s0 || s0.off === 'absent') return;
    indexRow.append(tog(t('filesIndexOn'), s0.off !== 'switch', (v) => { void ix.switchIndex(v).then(async () => { if (!v) (await import('./filesSize')).dropIndexed(); apply(); }); }, t('filesIndexHint')));
  });
  sh.body.append(
    sec(t('filesLook')), h('div', { class: 'chip-row files-filters' }, viewBtn, sortBtn, densBtn, sizeBtn, toneBtn),
    tog(t('filesShowThumbs'), prefs.thumbs !== false, (v) => { prefs.thumbs = v; }), tog(t('filesShowCounts'), prefs.counts !== false, (v) => { prefs.counts = v; }, t('filesShowCountsHint')), tog(t('filesDirSizes'), prefs.dirSizes !== false, (v) => { prefs.dirSizes = v; }, t('filesDirSizesHint')), indexRow, tog(t('filesShowHiddenSetting'), prefs.hidden, (v) => { prefs.hidden = v; }), tog(t('filesEink'), !!prefs.eink, (v) => { prefs.eink = v; }, t('filesEinkHint')),
    sec(t('filesBehaviour')), ...(canFull ? [verifyRow] : []), ...(canRunJobs() ? [runRow] : []), home, tog(t('filesRememberLast'), prefs.rememberLast !== false, (v) => { prefs.rememberLast = v; }), tog(t('filesConfirmDelete'), prefs.confirmDelete !== false, (v) => { prefs.confirmDelete = v; }, t('filesConfirmDeleteHint')), tog(t('filesKeepOn'), !!prefs.keepOn, (v) => { prefs.keepOn = v; }, t('filesKeepOnHint')), tog(t('filesTrashSetting'), trashOn(), (v) => setTrashOn(v)),
    // (Kurokawa in other apps' «Open with» / «Share» lists: phones only — a computer has no such lists; the default
    // apps chosen in Files' own chooser: both.)
    sec(t('owSection')), ...(await import('./openWith').then((ow) => [
      ...(ow.canSwitchEntries() ? [h('button', { type: 'button', class: 'row dest-row ow-open-settings', onclick: () => void ow.otherAppsSheet() }, h('span', { class: 'grow files-main' }, h('span', null, t('owSettingsRow')), h('small', { class: 'src' }, t('owSettingsHint'))), icon('chevronRight'))] : []),
      h('button', { type: 'button', class: 'row dest-row ow-open-defaults', onclick: () => ow.defaultAppsSheet() }, h('span', { class: 'grow files-main' }, h('span', null, t('owDefaultApps')), h('small', { class: 'src' }, t('owDefaultAppsHint'))), icon('chevronRight'))])),
    sec(t('filesBackup')), h('p', { class: 'hint' }, t('filesBackupHint')));
  sh.actions.append(
    h('button', { type: 'button', class: 'btn tonal small', onclick: async () => {
      const data = { kind: 'kurokawa-files-settings', v: 1, prefs, bookmarks: JSON.parse(localStorage.getItem('kt.files.bookmarks') ?? '[]') as unknown, renamePresets: JSON.parse(localStorage.getItem('kt.files.renamePresets') ?? '[]') as unknown, hidden: hiddenPaths(), trash: trashOn(), charset: localStorage.getItem('kt.archive.charset') ?? 'auto' };
      const text = JSON.stringify(data, null, 2); const pl = plug() as unknown as { filesWrite?(o: { path: string; text: string }): Promise<unknown>; shareFile?(o: { path: string; title: string }): Promise<void> };
      if (pl.filesWrite) { const path = `${at}/kurokawa-files-settings.json`; try { await pl.filesWrite({ path, text }); toast(t('filesBackupSaved', { name: 'kurokawa-files-settings.json' })); apply(); } catch (e) { toast(String((e as Error).message ?? e), 'error'); } }
      else { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = 'kurokawa-files-settings.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30000); }
    } }, icon('download'), t('filesBackupSave')),
    h('button', { type: 'button', class: 'btn tonal small', onclick: async () => {
      const { pickFiles } = await import('../archives'); const ps = await pickFiles(false).catch(() => [] as string[]); if (!ps.length) return;
      try { const r = await plug().filesHead({ path: ps[0], max: 2_000_000 }); const d = JSON.parse(r.text) as { kind?: string; prefs?: Record<string, unknown>; bookmarks?: unknown; renamePresets?: unknown; hidden?: string[]; trash?: boolean; charset?: string };
        if (d.kind !== 'kurokawa-files-settings') throw new Error(t('filesBackupNotOurs'));
        Object.assign(prefs, d.prefs ?? {}); savePrefs(); if (Array.isArray(d.bookmarks)) localStorage.setItem('kt.files.bookmarks', JSON.stringify(d.bookmarks)); if (Array.isArray(d.renamePresets)) localStorage.setItem('kt.files.renamePresets', JSON.stringify(d.renamePresets)); if (Array.isArray(d.hidden)) localStorage.setItem('kt.files.hiddenPaths', JSON.stringify(d.hidden)); if (typeof d.trash === 'boolean') setTrashOn(d.trash); if (d.charset) localStorage.setItem('kt.archive.charset', d.charset);
        toast(t('filesBackupRestored')); sh.close(); navigate(`/files?p=${encodeURIComponent(at)}&t=${Date.now()}`, true);
      } catch (e) { toast(String((e as Error).message ?? e), 'error'); }
    } }, icon('upload'), t('filesBackupRestore')));
}
