// The Internet Archive (archive.org) as a source: its search API for the shelves and queries, its metadata
// API for a book's page and files. Free to read, no key; the files come straight from the archive.
import { fetchJson, fetchBytes } from './http';
import { SourceError, type Source, type SourceFilter, type SourcePage, type SourceBook, type SourceDetails, type SourceTag, type SourceFile } from './types';
import { dateLocale, getLang, listSep, t } from '../i18n';
import { langNameOf } from '../booklang';

const API = (typeof localStorage !== 'undefined' && localStorage.getItem('kr.archive.base')) || 'https://archive.org';
const FIELDS = ['identifier', 'title', 'creator', 'year', 'language', 'subject', 'downloads', 'mediatype', 'collection', 'description', 'publicdate', 'format'];

const ar = () => getLang() === 'ar';
const L = (en: string, arabic: string) => (ar() ? arabic : en);
const LANGUAGES: [string, string][] = [
  ['', ''], ['Arabic', 'العربية'], ['English', 'English'], ['French', 'Français'], ['Spanish', 'Español'], ['German', 'Deutsch'], ['Italian', 'Italiano'],
  ['Portuguese', 'Português'], ['Russian', 'Русский'], ['Turkish', 'Türkçe'], ['Persian', 'فارسی'], ['Urdu', 'اردو'], ['Indonesian', 'Bahasa Indonesia'], ['Malay', 'Bahasa Melayu'],
  ['Hindi', 'हिन्दी'], ['Bengali', 'বাংলা'], ['Chinese', '中文'], ['Japanese', '日本語'], ['Korean', '한국어'], ['Latin', 'Latina'], ['Greek', 'Ελληνικά'], ['Dutch', 'Nederlands'], ['Swedish', 'Svenska'], ['Polish', 'Polski'],
];
/** Collections anyone may fetch from (the lending library's books cannot be downloaded). */
const SHELVES: [id: string, en: string, ar: string][] = [
  ['texts', 'All texts', 'كل النصوص'],
  ['opensource', 'Community texts', 'نصوص رفعها المستخدمون'],
  ['gutenberg', 'Project Gutenberg', 'مشروع غوتنبرغ'],
  ['americana', 'American libraries', 'المكتبات الأمريكية'],
  ['europeanlibraries', 'European libraries', 'المكتبات الأوروبية'],
  ['universallibrary', 'Universal Library (Million Books)', 'المكتبة العالمية (مليون كتاب)'],
  ['cdl', 'California Digital Library', 'مكتبة كاليفورنيا الرقمية'],
  ['toronto', 'Canadian libraries', 'المكتبات الكندية'],
  ['biodiversity', 'Biodiversity Heritage Library', 'مكتبة تراث التنوع الحيوي'],
  ['comics', 'Comics', 'قصص مصورة'],
  ['audio_bookspoetry', 'Audiobooks & poetry (audio)', 'كتب مسموعة وشعر (صوت)'],
  ['librivoxaudio', 'LibriVox (audio)', 'LibriVox (صوت)'],
];
/** A collection's name; one not among the shelves, by the archive's own id for it. */
const shelfName = (id: string): string => { const s = SHELVES.find(([x]) => x === id); return s ? L(s[1], s[2]) : id; };
/** A format's name as shown: the few that are words («Text», «audio») in Arabic too. */
const formatName = (label: string): string => (ar() ? label.replace(/^Text$/, 'نص').replace('(audiobook)', '(كتاب مسموع)').replace('(audio)', '(صوت)') : label);
// Formats as archive.org names them, with what they are to the reader.
const FORMATS: [RegExp, string, string, string][] = [
  [/^Text PDF$/, 'PDF', 'pdf', 'application/pdf'], [/^EPUB$/, 'EPUB', 'epub', 'application/epub+zip'], [/^DjVu$/, 'DjVu', 'djvu', 'image/vnd.djvu'],
  [/^Kindle$/, 'Kindle (MOBI)', 'mobi', 'application/x-mobipocket-ebook'], [/^DjVuTXT$/, 'Text', 'txt', 'text/plain'], [/^Comic Book ZIP$/, 'CBZ', 'cbz', 'application/vnd.comicbook+zip'],
  [/^Comic Book RAR$/, 'CBR', 'cbr', 'application/vnd.comicbook-rar'], [/^(Additional Text )?PDF$/, 'PDF', 'pdf', 'application/pdf'], [/^Word Document$/, 'Word', 'docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  [/^Rich Text Format$/, 'RTF', 'rtf', 'application/rtf'], [/^HTML$/, 'HTML', 'html', 'text/html'], [/^FictionBook$/, 'FB2', 'fb2', 'application/x-fictionbook+xml'],
  [/^Text$/, 'Text', 'txt', 'text/plain'], [/^Hypertext$/, 'HTML', 'html', 'text/html'], [/^(Grayscale|Image Container) PDF$/, 'PDF', 'pdf', 'application/pdf'],
  [/^VBR MP3$/, 'MP3 (audio)', 'mp3', 'audio/mpeg'], [/^64Kbps MP3$/, 'MP3 64k (audio)', 'mp3', 'audio/mpeg'], [/^Ogg Vorbis$/, 'OGG (audio)', 'ogg', 'audio/ogg'], [/^M4B$/, 'M4B (audiobook)', 'm4b', 'audio/mp4'],
];
/** The archive's names of the common readable formats, of texts and of audio (what a search asks the items to
 *  have: a short list, the archive's search slowing with every name). */
const TEXT_LABELS = ['EPUB', 'Text PDF', 'PDF', 'DjVu', 'Kindle', 'DjVuTXT', 'Text', 'Comic Book ZIP', 'Comic Book RAR'];
const AUDIO_LABELS = ['VBR MP3', '64Kbps MP3', 'Ogg Vorbis', 'M4B'];
/** A file's kind: by the archive's name for its format, else — a name it has no entry for — by its extension. */
const BY_EXT: Record<string, [RegExp, string, string, string]> = {};
for (const f of FORMATS) if (!BY_EXT[f[2]]) BY_EXT[f[2]] = f;
const SKIP_NAME = /(_djvu\.xml|_meta\.xml|_files\.xml|_reviews\.xml|_hocr\.html|_chocr\.html|_page_numbers\.json|__ia_thumb\.jpg)$/i;
function formatOf(f: { name: string; format?: string }): [RegExp, string, string, string] | undefined {
  const byLabel = FORMATS.find(([re]) => re.test(f.format ?? ''));
  if (byLabel) return byLabel;
  // (Not the archive's own by-products — OCR layers, indexes, logs, thumbnails — whatever their extension.)
  if (SKIP_NAME.test(f.name) || /OCR|XML|JSON|Metadata|Log|Thumb|Tile|Torrent|Scandata|Dublin Core|MARC/i.test(f.format ?? '')) return undefined;
  const ext = /\.([a-z0-9]{2,5})$/i.exec(f.name)?.[1]?.toLowerCase();
  return ext ? BY_EXT[ext === 'htm' ? 'html' : ext] : undefined;
}
/** archive.org's answer, as JSON; an answer that is not said so in a sentence. */
async function archiveJson<T>(url: string): Promise<T> {
  try { return await fetchJson<T>(url); } catch (e) { if (e instanceof SourceError && e.kind === 'parse') throw new SourceError(t('archiveBadAnswer'), 'parse'); throw e; }
}
const first = (v: unknown): string => (Array.isArray(v) ? String(v[0] ?? '') : v == null ? '' : String(v));
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : v == null || v === '' ? [] : String(v).split(';').map((s) => s.trim()).filter(Boolean));
const plain = (html: string): string => { const d = new DOMParser().parseFromString(html, 'text/html'); return (d.body.textContent ?? '').replace(/\s+/g, ' ').trim(); };

interface SearchDoc { identifier: string; title?: unknown; creator?: unknown; year?: unknown; language?: unknown; subject?: unknown; downloads?: number; mediatype?: string; collection?: unknown; format?: unknown; description?: unknown; publicdate?: string }
interface SearchResponse { response?: { numFound: number; start: number; docs: SearchDoc[] } }
interface MetaResponse { metadata?: Record<string, unknown>; files?: { name: string; format?: string; size?: string; source?: string }[]; server?: string; dir?: string }

const quote = (s: string) => `"${s.replace(/["\\]/g, ' ').trim()}"`;
/** The order the reader prefers the formats in: what opens best first. */
const ORDER = ['epub', 'pdf', 'djvu', 'mobi', 'cbz', 'cbr', 'fb2', 'docx', 'rtf', 'txt', 'html', 'm4b', 'mp3', 'ogg'];
/** The readable formats among the archive's format names (an item's `format` field, or its files'), in that order, each once. */
function readableFormats(names: string[]): string[] {
  const exts = new Map<string, string>();
  for (const n of names) { const fmt = FORMATS.find(([re]) => re.test(n)); if (fmt && !exts.has(fmt[2])) exts.set(fmt[2], fmt[1]); }
  return [...exts.entries()].sort((a, b) => ORDER.indexOf(a[0]) - ORDER.indexOf(b[0])).map(([, label]) => formatName(label));
}

export const archiveSource: Source = {
  id: 'archive',
  name: 'Internet Archive',
  lang: 'en',
  site: 'https://archive.org',
  get description() { return L('Millions of free books, texts and audiobooks: public domain works, community uploads and library scans. Fetch a book as PDF, EPUB, DjVu, Kindle or text.', 'ملايين الكتب والنصوص والكتب المسموعة المجانية: أعمال في الملكية العامة، وملفات رفعها المستخدمون، ونسخ ممسوحة من المكتبات. يمكن تنزيل الكتاب بصيغة PDF أو EPUB أو DjVu أو Kindle أو كنص.'); },
  filters: (): SourceFilter[] => [
    { id: 'sort', label: L('Sort', 'الترتيب'), kind: 'sort', value: 'downloads desc', options: [['downloads desc', L('Most downloaded', 'الأكثر تنزيلًا')], ['', L('Relevance', 'الأقرب إلى البحث')], ['publicdate desc', L('Newest added', 'المضاف حديثًا')], ['year desc', L('Newest', 'الأحدث')], ['year asc', L('Oldest', 'الأقدم')], ['titleSorter asc', L('Title A–Z', 'العنوان')], ['week desc', L('Popular this week', 'الرائج هذا الأسبوع')]].map(([value, label]) => ({ value, label })) },
    { id: 'media', label: L('Kind', 'النوع'), kind: 'select', value: 'texts', options: [['texts', L('Books & texts', 'كتب ونصوص')], ['audio', L('Audiobooks & audio', 'كتب مسموعة وصوتيات')], ['', L('Anything', 'كل شيء')]].map(([value, label]) => ({ value, label })) },
    { id: 'language', label: L('Language', 'اللغة'), kind: 'select', value: '', options: LANGUAGES.map(([value, label]) => ({ value, label: value ? label : L('Any', 'أي لغة') })) },
    { id: 'in', label: L('Search in', 'البحث في'), kind: 'select', value: 'any', options: [['any', L('Anywhere', 'كل الحقول')], ['title', L('Title', 'العنوان')], ['creator', L('Author', 'المؤلف')], ['subject', L('Subject', 'الموضوع')], ['text', L('Full text', 'النص الكامل')]].map(([value, label]) => ({ value, label })) },
    { id: 'from', label: L('Year from', 'من سنة'), kind: 'text', value: '', placeholder: '1800' },
    { id: 'to', label: L('Year to', 'إلى سنة'), kind: 'text', value: '', placeholder: '1950' },
    { id: 'free', label: L('Downloadable only (no lending-library books)', 'القابل للتنزيل فقط (دون كتب الإعارة)'), kind: 'toggle', value: true },
  ],
  shelves: async (): Promise<SourceTag[]> => SHELVES.map(([id]) => ({ id, label: shelfName(id) })),
  async browse(q, f, page, shelf): Promise<SourcePage> {
    const parts: string[] = [];
    const text = q.trim();
    if (text) {
      const field = String(f.in ?? 'any');
      if (field === 'any') parts.push(`(${text.split(/\s+/).map((w) => `(title:(${w}) OR creator:(${w}) OR subject:(${w}) OR description:(${w}))`).join(' AND ')})`);
      else if (field === 'text') parts.push(`(${text})`);
      else parts.push(`${field}:(${text})`);
    }
    const media = String(f.media ?? 'texts');
    if (shelf && shelf !== 'texts') parts.push(`collection:(${shelf})`);
    if (media) parts.push(`mediatype:(${media})`);
    if (f.language) parts.push(`language:(${quote(String(f.language))})`);
    const from = String(f.from ?? '').trim(), to = String(f.to ?? '').trim();
    if (/^\d{3,4}$/.test(from) || /^\d{3,4}$/.test(to)) parts.push(`year:[${from || '*'} TO ${to || '*'}]`);
    // (Downloadable: not the lending library's, and with a file the reader opens — half the most downloaded "texts"
    // are bare torrents, ZIPs and programs.)
    if (f.free !== false) parts.push(`NOT collection:(inlibrary) AND NOT access-restricted-item:(true) AND format:(${(media === 'texts' ? TEXT_LABELS : media === 'audio' ? AUDIO_LABELS : [...TEXT_LABELS, ...AUDIO_LABELS]).map(quote).join(' OR ')})`);
    for (const tag of Array.isArray(f.tags) ? f.tags : []) parts.push(`subject:(${quote(tag)})`);
    if (!parts.length) parts.push('mediatype:(texts)');
    const sort = String(f.sort ?? 'downloads desc');
    const url = `${API}/advancedsearch.php?q=${encodeURIComponent(parts.join(' AND '))}${FIELDS.map((x) => `&fl[]=${x}`).join('')}${sort ? `&sort[]=${encodeURIComponent(sort)}` : ''}&rows=40&page=${page}&output=json`;
    const j = await archiveJson<SearchResponse>(url);
    if (!Array.isArray(j?.response?.docs)) throw new SourceError(t('archiveBadAnswer'), 'parse');
    const docs = j.response?.docs ?? [];
    const items: SourceBook[] = docs.map((d) => ({
      id: d.identifier, title: first(d.title) || d.identifier, author: list(d.creator).slice(0, 2).join(listSep()) || undefined,
      cover: `${API}/services/img/${encodeURIComponent(d.identifier)}`, lang: first(d.language) || undefined, year: first(d.year) || undefined,
      badge: d.downloads ? shortCount(d.downloads) : undefined, description: typeof d.description === 'string' ? plain(d.description).slice(0, 300) : undefined,
      // (What it can be fetched in; a lending-library book in nothing.)
      formats: list(d.collection).includes('inlibrary') ? [] : readableFormats(list(d.format)),
    }));
    // The subjects the page's books share, as tags to narrow by.
    const counts = new Map<string, number>();
    for (const d of docs) for (const s of list(d.subject)) { const k = s.trim(); if (k && k.length < 40) counts.set(k, (counts.get(k) ?? 0) + 1); }
    const tags = [...counts].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([label, count]) => ({ id: label, label, count }));
    const total = j.response?.numFound ?? 0;
    return { items, hasMore: page * 40 < total, tags, title: shelf ? shelfName(shelf) : undefined };
  },
  async details(id): Promise<SourceDetails> {
    const j = await archiveJson<MetaResponse>(`${API}/metadata/${encodeURIComponent(id)}`);
    const m = j?.metadata ?? {};
    // (An item with no files at all — or none the archive will list, as {} for one gone — has nothing to read.)
    if (!j || !Array.isArray(j.files) || !j.files.length) throw new SourceError(t('archiveNoFiles'), 'parse');
    // The files the reader can open, with their real sizes; the uploader's own files before the archive's
    // derivatives of them (an OCR'd "_text.pdf", a black-and-white "_bw.pdf", a sample); several of one kind
    // are the work in parts (volumes, sides), offered together.
    // (A file known only by its extension, or by a lesser copy's name — the greyscale and image-only PDFs the
    // archive makes beside its text PDF — is offered only when nothing better of its kind is there.)
    const byExt = new Map<string, { orig: SourceFile[]; deriv: SourceFile[]; weak: SourceFile[] }>();
    for (const f of j.files) {
      if (!f || typeof f.name !== 'string') continue;
      const fmt = formatOf(f);
      if (!fmt) continue;
      const file: SourceFile = { id: f.name, label: formatName(fmt[1]), ext: fmt[2], mime: fmt[3], size: f.size ? Number(f.size) : undefined, url: `${API}/download/${encodeURIComponent(id)}/${encodeURIComponent(f.name).replace(/%2F/g, '/')}` };
      const derivative = f.source === 'derivative' || /_text\.pdf$|_bw\.pdf$|_sample\.|_preview\./i.test(f.name);
      const weak = !fmt[0].test(f.format ?? '') || /^(Grayscale|Image Container) PDF$/.test(f.format ?? '');
      let g = byExt.get(fmt[2]); if (!g) { g = { orig: [], deriv: [], weak: [] }; byExt.set(fmt[2], g); }
      (!derivative ? g.orig : weak ? g.weak : g.deriv).push(file);
    }
    const order = ORDER;
    const natural = (a: SourceFile, b: SourceFile) => a.id.localeCompare(b.id, undefined, { numeric: true, sensitivity: 'base' });
    const kept: SourceFile[] = [];
    for (const [ext, g] of [...byExt.entries()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]))) {
      const audio = ext === 'mp3' || ext === 'ogg' || ext === 'm4b';
      const chosen = (g.orig.length ? g.orig : g.deriv.length ? g.deriv : g.weak.slice(0, 1)).sort(natural);
      if (!chosen.length) continue;
      if (audio) { kept.push(...chosen); continue; }
      if (chosen.length === 1) { kept.push(chosen[0]); continue; }
      const total = chosen.reduce((n, f) => n + (f.size ?? 0), 0);
      kept.push({ id: `${ext}:parts`, label: chosen[0].label, ext, mime: chosen[0].mime, size: total || undefined, url: chosen[0].url, parts: chosen });
    }
    const subjects = list(m.subject).map((s) => s.trim()).filter(Boolean);
    const meta: { label: string; value: string }[] = [];
    for (const [k, label] of [['publisher', L('Publisher', 'الناشر')], ['date', L('Date', 'التاريخ')], ['language', L('Language', 'اللغة')], ['contributor', L('Contributor', 'المساهم')], ['isbn', 'ISBN'], ['source', L('Source', 'المصدر')], ['collection', L('Collections', 'المجموعات')]] as const) { const v = list(m[k]).map((x) => (k === 'language' ? langNameOf(x, getLang()) : k === 'collection' ? shelfName(x) : x)).join(listSep()); if (v) meta.push({ label, value: v }); }
    const restricted = String(first(m['access-restricted-item'])) === 'true' || list(m.collection).includes('inlibrary');
    return {
      id, title: first(m.title) || id, author: list(m.creator).join(listSep()) || undefined, cover: `${API}/services/img/${encodeURIComponent(id)}`,
      lang: first(m.language) || undefined, year: first(m.year) || first(m.date)?.slice(0, 4) || undefined,
      description: typeof m.description === 'string' ? plain(m.description) : list(m.description).map(plain).join('\n'),
      tags: subjects.map((s) => ({ id: s, label: s })), files: restricted ? [] : kept, meta, url: `${API}/details/${encodeURIComponent(id)}`,
      badge: restricted ? 'borrow only' : undefined,
      formats: restricted ? [] : [...new Set(kept.map((f) => f.label))],
    };
  },
  async fetchFile(book, file, onProgress): Promise<File> {
    const bytes = await fetchBytes(file.url, onProgress);
    const name = `${book.title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim().slice(0, 120) || book.id}.${file.ext}`;
    return new File([bytes.buffer as ArrayBuffer], name, { type: file.mime ?? '' });
  },
};

/** 120K, «120 ألف»: a count short enough for a cover's corner, as the interface's language writes it. */
function shortCount(n: number): string { return new Intl.NumberFormat(dateLocale(), { notation: 'compact', maximumFractionDigits: n >= 1e6 ? 1 : 0 }).format(n); }
