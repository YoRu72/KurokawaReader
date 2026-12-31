// What a file handed to the app from outside becomes — by another app on a phone (src/native.ts handleUrl), by a
// computer's double click, a file dropped on the window over any view, the web app's launch —: the book of the library
// it is (src/relink.ts), a new book, fonts, a backup; or a question («Open as…») where it could be several things, or
// nothing says what it is; or a plain sentence where the app cannot open it. Several at once are added one after
// another, and end in the library with one word.
import { db, type Format } from './db';
import { importFiles, removeBooks, type SourcedFile } from './library';
import { addFontFromFile } from './fonts';
import { detectFormat } from './formats/detect';
import { fileFault } from './filecheck';
import { sniffFormat, zipKind } from './formats';
import { foreignWords, pictureWords, squeezed } from './formats/foreign';
import { closingWord, failedWord, fileThere, giveFile, knownBooks } from './relink';
import { hideOpening, isPhoneApp, openFromOutside, readContentUri, showOpening, base64ToBlob, beforeAway } from './native';
import { navigate, onRoute } from './router';
import { getSettings } from './settings';
import { countBooks, iso, listSep, localDigits, t, whyFailed } from './i18n';
import { h, hideToast, icon, openSheet, toast, type IconName } from './ui/dom';

const FONT_EXT = /\.(ttf|otf|woff2?)$/i;
/** Kinds that lie beside pictures or fonts without being what the archive is for («read me.txt»). */
const BESIDE = /\.(txt|text|log|md|markdown|html?|xhtml|csv|tsv)$/i;
/** …and those that are never it, whatever else there is. */
const ABOUT = /(^|\/)(read[ _-]?me|licen[cs]e|copying|changelog)\.[a-z]+$/i;

/** One file handed over, before it is read. `size`: 0 or less when it was not told; `link`: may be read again later. */
/** … `here`: its bytes are in hand already. */
export interface Hand { name: string; size: number; at?: string; link?: boolean; here?: boolean; type?: string; read(): Promise<Blob> }
/** `asks`: the zips not to be emptied into the library without a question. */
type Tally = { added: number; had: number; failed: string[]; fonts: number; asks: { from: string; z: Inside }[] };
const none = (): Tally => ({ added: 0, had: 0, failed: [], fonts: 0, asks: [] });

/* ---------- fonts, a backup, an archive ---------- */
const BACKUP = 'kurokawa-backup.json';
/** A KurokawaReader backup without its books (JSON). */
const jsonBackup = async (f: File, name = f.name): Promise<boolean> => /\.json$/i.test(name) && (await f.slice(0, 200).text()).includes('KurokawaReader');
async function addFonts(files: File[], into?: Tally): Promise<void> {
  let n = 0; const failed: string[] = [];
  for (const f of files) { try { await addFontFromFile(f); n++; } catch (err) { failed.push(failedWord(f.name, err)); } }
  if (into) { into.fonts += n; into.failed.push(...failed); return; }
  if (n) navigate('/settings');
  const says = [n ? t('fontsAdded', { n }) : '', ...failed.slice(0, 3)].filter(Boolean).join('\n');
  if (says) toast(says, failed.length ? 'error' : 'info', failed.length ? 4000 : 2200);
}

type Zip = Awaited<ReturnType<typeof import('jszip')['loadAsync']>>;
interface Inside { zip: Zip; names: string[]; fonts: string[]; books: string[]; pics: boolean; kind: Format | null }
/** What lies in a zip, by its directory alone; null: no zip, or one whose directory cannot be read. */
async function insideZip(file: Blob): Promise<Inside | null> {
  const b = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (b[0] !== 0x50 || b[1] !== 0x4b) return null;
  const zip = await (await import('jszip')).default.loadAsync(file).catch(() => null);
  if (!zip) return null;
  const names = Object.values(zip.files).filter((e) => !e.dir && !/(^|\/)(__MACOSX\/|\._|\.)/.test(e.name)).map((e) => e.name);
  const of = (n: string) => detectFormat(n);
  const fonts = names.filter((n) => FONT_EXT.test(n)); const pics = names.some((n) => of(n) === 'image');
  let books = names.filter((n) => { const k = of(n); return k !== 'unknown' && k !== 'image' && !(BESIDE.test(n) && (pics || fonts.length)); });
  const real = books.filter((n) => !(BESIDE.test(n) && ABOUT.test(n))); if (real.length) books = real;
  return { zip, names, fonts, books, pics, kind: zipKind(names) };
}
async function takeOut(z: Inside, name: string): Promise<File> {
  return new File([await z.zip.files[name].async('blob').catch(() => { throw new Error(t('fileDamaged')); })], name.split('/').pop()!);
}
/** A file picked, looked into: the books in a zip that holds books and no pictures of its own (a series sent as one
 *  file) — `ask`: with texts or pages among them, perhaps a project or a saved site, not taken without a question —; those
 *  that cannot be taken out told in `failed`; or a backup; null for anything else. */
export async function booksInZip(file: File, failed: string[]): Promise<{ books: File[]; ask: boolean } | 'backup' | null> {
  if (await jsonBackup(file)) return 'backup';
  if (!/\.zip$/i.test(file.name)) return null;
  const z = await insideZip(file); if (!z) return null;
  if (z.zip.file(BACKUP)) return 'backup';
  if (z.pics || !z.books.length || (z.kind && z.kind !== 'cbz')) return null;
  const books: File[] = [];
  for (const n of z.books) { try { books.push(await takeOut(z, n)); } catch (err) { failed.push(failedWord(n.split('/').pop()!, err)); } }
  return { books, ask: loosely(books.map((f) => f.name)) };
}
const loosely = (names: string[]): boolean => names.length > 1 && names.some((n) => BESIDE.test(n));
/** Asked before the texts and pages of zips are added; above a question still to be answered, not in its place. */
export function askInside(zips: string[], n: number, run: () => unknown): void { ask(zips.join(listSep()), [['books', t('openAsInside', { n: countBooks(n) }), run]], !!document.querySelector('.sheet.open-as')); }

const named = (file: SourcedFile, ext: string): SourcedFile => {
  const f = new File([file], file.name.replace(/\.(zip|bin)$/i, '') + ext, { type: '' }) as SourcedFile;
  f.krArrived = file.krArrived ?? { name: file.name, size: file.size }; f.krFormat = file.krFormat; return f;
};

/* ---------- the question ---------- */
function ask(title: string, rows: ([IconName, string, () => unknown] | null)[], stack = false): void {
  const sh = openSheet(t('openAs'), t('close'), { stack });
  sh.el.classList.add('open-as'); sh.body.style.fontFamily = 'var(--font-ui)';
  sh.body.append(h('p', { class: 'src' }, iso(title)), h('ul', { class: 'plain-list' }, ...[...rows, ['close', t('openAsNone'), () => undefined] as [IconName, string, () => unknown]].filter((r): r is [IconName, string, () => unknown] => !!r)
    .map(([ic, label, run]) => h('li', null, h('button', { type: 'button', onclick: () => { sh.close(); void run(); } }, icon(ic), label)))));
}
/** Work begun by an answer: the «Opening…» screen over it until a book of it is shown. */
async function under(name: string, work: () => Promise<boolean>): Promise<void> {
  showOpening(name); let opened = false;
  try { opened = await work(); } catch (err) { toast(failedWord(name, err), 'error', 5000); } finally { if (!opened) hideOpening(); }
}

/* ---------- one file ---------- */
/** Read, and what it is decided; then opened (`into` absent), or only added, uncounted questions left out (`into`). */
async function take(file: SourcedFile, type: string, into?: Tally): Promise<void> {
  const name = file.krArrived?.name ?? file.name;
  const fail = (err: unknown): void => { const w = failedWord(name, err); if (into) into.failed.push(w); else toast(w, 'error', 5000); };
  if (FONT_EXT.test(name)) { await addFonts([file], into); return; }
  // A KurokawaReader backup (JSON, or a ZIP carrying kurokawa-backup.json) restores wherever it was made.
  // (Among several files: said, not added as a text or emptied into the library as loose books.)
  const backup = (): void => { if (into) fail(new Error(t('backupAlone'))); else restoreFromFile(file); };
  if (await jsonBackup(file, name)) { backup(); return; }
  if (!file.size) { fail(new Error(t('fileEmpty'))); return; }
  // An archive that is not a book by its name: looked into once.
  const loose = /\.(zip|bin)$/i.test(file.name);
  const z = loose ? await insideZip(file) : null;
  if (z) {
    if (z.zip.file(BACKUP)) { backup(); return; }
    if (z.kind && z.kind !== 'cbz' && z.kind !== 'unknown') { await add([named(file, z.kind === 'anki' ? '.apkg' : `.${z.kind}`)], into); return; }
    if (z.kind !== 'unknown') {
      const comic = () => add([named(file, '.cbz')], into);
      const all = async (): Promise<boolean> => { const r = into ?? none(); if (!into) navigate('/'); await eachInside(z, r); if (!into) closing(r); return false; };
      if (into) { if (loosely(z.books)) into.asks.push({ from: name, z }); else if (z.books.length) await all(); else if (z.pics) await comic(); else if (z.fonts.length) await addFonts(await Promise.all(z.fonts.map((n) => takeOut(z, n))), into); else fail(new Error(t('zipNothing'))); return; }
      if (z.books.length === 1 && !z.pics && !z.fonts.length) {
        const one = await takeOut(z, z.books[0]) as SourcedFile; one.krArrived = file.krArrived ?? { name, size: file.size };
        await add([one]); return;
      }
      if (z.books.length || z.fonts.length) {
        ask(name, [
          z.books.length ? ['books', t('openAsInside', { n: countBooks(z.books.length) }), () => under(name, all)] : null,
          z.fonts.length ? ['type', `${t('openAsFontsZip')} (${localDigits(z.fonts.length)})`, async () => addFonts(await Promise.all(z.fonts.map((n) => takeOut(z, n))))] : null,
          z.pics ? ['images', t('openAsBook'), () => under(name, comic)] : null]);
        return;
      }
      if (z.pics) { await comic(); return; }
      fail(new Error(t('zipNothing'))); return;
    }
  }
  const kind = await sniffFormat(file, file.name).catch(() => 'unknown' as Format);
  // (A zip whose directory does not open — protected —: the comic's own way.)
  if (loose && !z && kind === 'cbz') { await add([named(file, '.cbz')], into); return; }
  if (kind === 'unknown') {
    const said: Format | null = /^text\//.test(type) ? 'txt' : /^audio\//.test(type) ? 'audio' : /^image\//.test(type) ? 'image' : null;
    // (Called a picture: whether this system can show it says more than its first bytes — a TIFF, a HEIC.)
    const words = await (said === 'image' ? pictureWords : foreignWords)(file, name);
    if (words) { fail(new Error(words)); return; }
    if (said || into) { file.krFormat = said ?? undefined; await add([file], into); return; }
    const as = (f: Format) => () => under(name, () => { file.krFormat = f; return add([file]); });
    const tar = await squeezed(file);
    ask(name, [['type', t('openAsText'), as('txt')], tar ? ['images', t('openAsPics'), () => under(name, () => add([named(file, tar)]))] : null, ['play', t('openAsAudio'), as('audio')]]);
    return;
  }
  // A picture shared to the phone: a photo of a page, or a picture to look at.
  if (kind === 'image' && !into && isPhoneApp()) {
    ask(name, [['camera', t('openAsScan'), () => import('./ui/scanner').then((m) => m.scannerSheet(undefined, [file]))], ['images', t('openAsPicture'), () => under(name, () => add([file]))]]);
    return;
  }
  // (Cut short, it may still open: said, not refused.)
  const cut = !into && await fileFault(file, file.name) === 'cut';
  await add([file], into, cut ? () => toast(t('downloadCut'), 'error', 6000) : undefined);
}

async function eachInside(z: Inside, r: Tally): Promise<void> {
  const find = await knownBooks();
  for (const n of z.books) {
    try { const f = await takeOut(z, n); if (await find({ name: f.name, size: f.size }, f)) r.had++; else await add([f], r); } catch (err) { r.failed.push(failedWord(n.split('/').pop()!, err)); }
  }
}

/** Into the library; then opened, unless only counted (`say`: once it is shown, in place of «added»). */
async function add(files: SourcedFile[], into?: Tally, say?: () => void): Promise<boolean> {
  const added = await importFiles(files, (book, f, err) => {
    if (book) { if (into) into.added++; return; }
    const w = failedWord((f as SourcedFile).krArrived?.name ?? f.name, err); if (into) into.failed.push(w); else toast(w, 'error', 5000);
  }, (said) => { if (said && into) into.failed.push(said); });
  if (into || !added.length) return false;
  openFromOutside(added.map((b) => b.id));
  if (added.length === 1) onceShown(added[0].id, say ?? (() => justLook(added[0].id)));
  return true;
}

/** Read at once, even from another app. */
const SMALL = 1 << 20;
/** The library's book that a handed file is, opened — its dead link mended with the file —; false when it has none. */
async function open(hand: Hand, into?: Tally): Promise<SourcedFile | null> {
  const find = await knownBooks();
  let file: SourcedFile | null = null;
  const read = async (): Promise<SourcedFile> => {
    if (file) return file;
    // (Without an extension: named .bin, so that no part of the name is taken for one; the name it came with kept beside.)
    const plain = hand.name && /\.[a-z0-9]{2,5}$/i.test(hand.name);
    const blob = await hand.read();
    file = new File([blob], plain ? hand.name : `${hand.name || 'document'}.bin`, { type: blob.type }) as SourcedFile;
    file.krArrived = { name: hand.name || file.name, size: file.size };
    // When the app may keep reading the file, and the settings say so, it is linked, like the importer does.
    if (hand.link && hand.at && getSettings().importMode === 'link' && !FONT_EXT.test(hand.name) && !/\.(json|zip)$/i.test(file.name)) file.krSource = { uri: hand.at };
    return file;
  };
  const seen = { name: hand.name, size: hand.size, at: hand.at };
  let book = hand.name ? await find(seen) : undefined;
  // (Known by its name and size: compared as well when that costs nothing — a corrected text may keep both.)
  const f = !book ? await read() : hand.here || (hand.size > 0 && hand.size <= SMALL) ? await read().catch(() => null) : null;
  if (f?.size) book = await find({ ...seen, name: hand.name || f.name, size: f.size }, f);
  if (!book) return read();
  // (A linked file may have been written anew since it was last read.)
  if (book.source) db.forgetLinked(book.source);
  if (!await fileThere(book)) { const f = await read(); await giveFile(book, f, f.krSource); }
  if (into) into.had++; else openFromOutside([book.id]);
  return null;
}

/** One file handed over: the book it is, opened (true); else what `take` makes of it. */
async function one(hand: Hand, into?: Tally): Promise<boolean> {
  const file = await open(hand, into);
  if (file) await take(file, hand.type ?? '', into);
  return !file;
}

/* ---------- several files ---------- */
const closing = (r: Tally): void => {
  closingWord(r.added, r.had, r.failed, undefined, r.fonts ? t('fontsAdded', { n: r.fonts }) : '');
  if (!r.asks.length) return;
  const n = r.asks.reduce((sum, x) => sum + x.z.books.length, 0), word = t('importing', { n: countBooks(n) });
  askInside(r.asks.map((x) => x.from), n, async () => { const more = none(); toast(word, 'info', 120000); try { for (const x of r.asks) await eachInside(x.z, more); } finally { hideToast(word); closing(more); } });
};

/** Several at once: read and added one at a time — those the library has left out — while the library is shown; pictures
 *  alone, on a phone, are pages for the scanner. */
export async function openSeveral(hands: Hand[]): Promise<void> {
  navigate('/');
  const word = t('importing', { n: countBooks(hands.length) }); const busy = () => toast(word, 'info', 120000);
  busy(); const r = none();
  try {
    if (isPhoneApp() && hands.every((x) => (x.name ? detectFormat(x.name) === 'image' : /^image\//.test(x.type ?? '')))) {
      const pics: File[] = [];
      for (const x of hands) { try { const b = await x.read(); pics.push(new File([b], x.name || 'photo.jpg', { type: b.type || 'image/jpeg' })); } catch (err) { r.failed.push(failedWord(x.name || t('fileName'), err)); } }
      if (pics.length) { const { scannerSheet } = await import('./ui/scanner'); scannerSheet(undefined, pics); }
    } else for (const x of hands) { try { await one(x, r); } catch (err) { r.failed.push(failedWord(x.name || t('fileName'), err)); } }
  } finally { hideToast(word); closing(r); }
}

/* ---------- the ways in ---------- */
type Phone = { docInfo?(o: { uri: string }): Promise<{ name: string; size: number; persistable: boolean } | null>; readDocument?: unknown };
/** What another app handed over on a phone: one address, or several shared together. */
export async function openAddresses(urls: string[], type = ''): Promise<void> {
  const plugins = window.Capacitor?.Plugins as { Filesystem?: { readFile(o: { path: string }): Promise<{ data: string | Blob }> }; Kurokawa?: Phone } | undefined;
  const hands: Hand[] = [];
  for (const at of urls) {
    const info = await plugins?.Kurokawa?.docInfo?.({ uri: at }).catch(() => null) ?? null;
    let name = info?.name ?? '';
    if (!name) try { name = decodeURIComponent(at.split('?')[0].split('/').pop() ?? ''); } catch { /* no name */ }
    if (urls.length === 1 && info?.name) showOpening(name);
    // (An address's last part is rarely a name: «4».)
    if (!info?.name && !/\.[a-z0-9]{2,5}$/i.test(name)) name = '';
    hands.push({ name, size: info?.size ?? 0, at, link: info?.persistable, type, read: async () => {
      if (plugins?.Kurokawa?.docInfo || plugins?.Kurokawa?.readDocument) return readContentUri(at, name || 'document');
      const data = (await plugins!.Filesystem!.readFile({ path: at })).data;
      return typeof data === 'string' ? base64ToBlob(data) : data;
    } });
  }
  // (Several: the work goes on over the library; the start of the app does not wait for it.)
  if (hands.length > 1) void openSeveral(hands); else if (hands[0]) await one(hands[0]);
}

const handOf = (f: File): Hand => ({ name: f.name, size: f.size, type: f.type, here: true, read: async () => f });
/** Files in hand: the web app's launch, files dropped on the window over any view. */
export async function openFiles(files: File[]): Promise<void> {
  if (files.length > 1) await openSeveral(files.map(handOf)); else if (files[0]) await openIncoming(files[0]);
}
export async function openIncoming(file: File): Promise<void> {
  try { await one(handOf(file)); } catch (err) { toast(failedWord(file.name, err), 'error', 5000); }
}

/** A file a computer's shell hands over: its bytes, or why they could not be read — neither: a big one of a kind the app
 *  does not open. `more`: others follow it. */
export interface Desk { name: string; data?: ArrayBuffer; error?: string; path?: string; more?: boolean }
/** How long after a file another one still belongs with it (the system may start the program once for each). */
const GATHER = 1200;
let batch: { got: Desk[]; n: number; r: Tally; last: number; more: boolean; wake: () => void } | null = null;
let working: Promise<void> = Promise.resolve();
/** One after another, whatever comes meanwhile: a file alone opens at once; when others came with it, they end in the
 *  library with one word. One that comes later, while the first is still being read, opens after it. */
export function openFromDesk(p: Desk): void {
  const now = Date.now();
  if (batch && (batch.more || now - batch.last < GATHER)) { batch.got.push(p); batch.n++; batch.last = now; batch.more = !!p.more; batch.wake(); return; }
  const b = batch = { got: [p], n: 1, r: none(), last: now, more: !!p.more, wake: () => undefined as void };
  working = working.then(async () => {
    let home = false;
    for (;;) {
      const x = b.got.shift();
      if (!x) {
        const left = GATHER - (Date.now() - b.last); if (left <= 0) break;
        await new Promise<void>((res) => { const id = window.setTimeout(res, left); b.wake = () => { window.clearTimeout(id); res(); }; }); continue;
      }
      if (!home && (x.more || b.n > 1)) { home = true; navigate('/'); toast(t('importing', { n: countBooks(Math.max(2, b.n)) }), 'info', 120000); }
      const hand: Hand = { name: x.name, size: x.data?.byteLength ?? 0, at: x.path, here: true, read: async () => new Blob([x.data ?? new ArrayBuffer(0)]) };
      try {
        if (!x.data) throw new Error(x.error ?? t('kindUnknown'));
        if (home) await one(hand, b.r); else {
          const n = (await db.allBooks()).length;
          if (await one(hand)) b.r.had++; else b.r.added += Math.max(0, (await db.allBooks()).length - n);
        }
      } catch (err) { const w = failedWord(x.name, err); if (home) b.r.failed.push(w); else { b.r.failed.push(w); toast(w, 'error', 6000); } }
    }
    if (batch === b) batch = null;
    if (home) closing(b.r);
  }).catch(() => undefined);
}

/* ---------- a book only looked at ---------- */
/** `run` when the book is on the screen (its «Opening…» gone), unless another view came instead. */
function onceShown(id: string, run: () => void): void {
  const go = () => { document.removeEventListener('kr:book-shown', go); if (location.hash === `#/read/${id}`) run(); };
  document.addEventListener('kr:book-shown', go);
}
/** The books not to be kept, once left for the library; one listener for them all (src/router.ts keeps them). */
const unwanted = new Set<string>(); let watching = false;
/** A new book opened from another app: said to be kept, with «Don't keep» — then its card goes when the book is closed,
 *  never the file it was opened from. */
function justLook(id: string): void {
  toast(t('addedToLibrary'), 'info', { ms: 7000, action: { label: t('dontKeep'), run: () => {
    unwanted.add(id); toast(t('dropLater'), 'info', 3500);
    if (!watching) { watching = true; onRoute((r) => { if (r.name === 'library' && unwanted.size) { const ids = [...unwanted]; unwanted.clear(); beforeAway(letGo(ids)); } }); }
  } } });
}
async function letGo(ids: string[]): Promise<void> {
  const { holdRemoval, commitHeld } = await import('./ui/deletebooks');
  holdRemoval(ids, removeBooks);
  // (The reader writes its place as it closes: that first.)
  await new Promise((r) => window.setTimeout(r, 150)); await commitHeld();
}

/* ---------- a backup ---------- */
export function restoreFromFile(file: File): void {
  const sh = openSheet(t('restore'), t('close'));
  sh.body.style.fontFamily = 'var(--font-ui)';
  const status = h('p', { class: 'src' }, file.name);
  sh.body.append(h('p', null, t('restoreConfirm')), status);
  sh.actions.append(h('button', { class: 'btn small primary', type: 'button', onclick: async (e: Event) => {
    const go = e.currentTarget as HTMLButtonElement; go.disabled = true;
    try { const { restoreBackup } = await import('./backup'); const n = await restoreBackup(file, (m) => { status.textContent = m; }); sh.close(); toast(t('restored', { n })); navigate('/'); }
    catch (err) { status.textContent = `${t('restoreFailed')} — ${whyFailed(err)}`; go.disabled = false; }
  } }, icon('import'), t('restore')));
}
