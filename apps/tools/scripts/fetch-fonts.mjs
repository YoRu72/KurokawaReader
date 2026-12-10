// node scripts/fetch-fonts.mjs --dest <dir> — the subtitle faces bundled with the app, fetched at build time (never
// committed): Fredoka (the «Rounded» subtitle font), Vazirmatn («Arabic sans») and Noto Sans JP (the CJK fallback),
// each pinned by SHA-256. The desktop shell carries them as resources/fonts/ and the APK as assets/fonts/; both put them
// in mpv's fonts folder at start (desktop-tauri fontseed.rs, KtMpv.java). A file already there with the right hash is
// kept. KT_FONTS_BASE / KT_OFL_BASE point at a mirror.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const CJK = process.env.KT_FONTS_BASE ?? 'https://raw.githubusercontent.com/notofonts/noto-cjk/main/Sans/SubsetOTF/JP';
const OFL = process.env.KT_OFL_BASE ?? 'https://raw.githubusercontent.com/google/fonts/2796410152d4f9524b68ed46e69c1b60f8e0f7c3/ofl';

export const FONTS = [
  { file: 'NotoSansJP-Regular.otf', url: `${CJK}/NotoSansJP-Regular.otf`, sha256: 'dff723ba59d57d136764a04b9b2d03205544f7cd785a711442d6d2d085ac5073' },
  { file: 'NotoSansJP-Bold.otf', url: `${CJK}/NotoSansJP-Bold.otf`, sha256: '1b0edfb500b73a4fa8a4fcaae1bbbd403994e08e73e3e0da37e70d3853f42c5f' },
  { file: 'Fredoka-Variable.ttf', url: `${OFL}/fredoka/Fredoka%5Bwdth,wght%5D.ttf`, sha256: '2ba02e68b152868aef9ba28e24b3648c7d457fe6f25c761f2c2c53fb61a73fc8' },
  { file: 'Vazirmatn-Variable.ttf', url: `${OFL}/vazirmatn/Vazirmatn%5Bwght%5D.ttf`, sha256: '696249a2c74b39ffdef55de4df2809c5b639d3ff80d618d8160a095d2fd49dca' },
];
const digest = (buf) => createHash('sha256').update(buf).digest('hex');

/** Each font into `dest` (made when missing): kept when already there with its hash, else fetched and checked. Throws
 *  on a failed download or a wrong hash (nothing written then). `fetchImpl` and `list` for tests. */
export async function fetchFonts({ dest, list = FONTS, fetchImpl = fetch, log = console.log } = {}) {
  mkdirSync(dest, { recursive: true }); const done = [];
  for (const f of list) {
    const out = join(dest, f.file);
    if (existsSync(out) && digest(readFileSync(out)) === f.sha256) { log(`[fonts] ${f.file} already there`); done.push({ file: f.file, fetched: false }); continue; }
    log(`[fonts] fetching ${f.url}`);
    const res = await fetchImpl(f.url, { redirect: 'follow' });
    if (!res.ok) throw new Error(`[fonts] download failed (${res.status}) for ${f.file}; set KT_FONTS_BASE / KT_OFL_BASE to a mirror, or put the file in ${dest} by hand`);
    const buf = Buffer.from(await res.arrayBuffer()); const got = digest(buf);
    if (got !== f.sha256) throw new Error(`[fonts] checksum mismatch for ${f.file} (expected ${f.sha256}, got ${got})`);
    writeFileSync(out, buf); log(`[fonts] wrote ${out} (${(buf.length / 1048576).toFixed(1)} MB)`); done.push({ file: f.file, fetched: true });
  }
  return done;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const i = process.argv.indexOf('--dest'); const dest = i >= 0 ? process.argv[i + 1] : '';
  if (!dest) { console.error('usage: node scripts/fetch-fonts.mjs --dest <dir>'); process.exit(2); }
  fetchFonts({ dest: resolve(dest) }).catch((e) => { console.error(e.message); process.exit(1); });
}
