// Release step: the in-app player's mpv on Windows. One dated shinchiro libmpv build, x86_64 (not -v3: that one needs
// AVX2), pinned by its address and SHA-256; its libmpv-2.dll gzipped: out/KurokawaTools-pack-mpv-win32-x64.gz, and a
// .packpart.json the release merges into the packs file (packs.mpv) — the pack that mends a copy whose DLL is missing.
// With --bundle <dir>: the DLL itself, its SOURCE.txt and its version marker into <dir> (desktop-tauri/mpv/), which the
// installer and the portable zip carry as mpv/.
//   node mpv-pack.cjs [--bundle <dir>]   (needs 7z on the PATH)
'use strict';
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const zlib = require('node:zlib'); const crypto = require('node:crypto'); const { execFileSync } = require('node:child_process');

const MPV_BUILD = '20261020';
const MPV_ARCHIVE_URL = `https://github.com/shinchiro/mpv-winbuild-cmake/releases/download/${MPV_BUILD}/mpv-dev-x86_64-${MPV_BUILD}-git-6a262d11f6.7z`;
const MPV_ARCHIVE_SHA256 = 'd16ea67bcc46d4ee9170f05b322d7184768f216f458bef089c3397a6beaff83e';
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

(async () => {
  const out = path.join(__dirname, 'out'); fs.mkdirSync(out, { recursive: true });
  let buf = null;
  for (let i = 1; i <= 3 && !buf; i++) {
    try { const r = await fetch(MPV_ARCHIVE_URL, { redirect: 'follow' }); if (!r.ok) throw new Error(`HTTP ${r.status}`); buf = Buffer.from(await r.arrayBuffer()); }
    catch (e) { console.warn(`mpv archive: ${e.message}${i < 3 ? '; again in 20 s' : ''}`); if (i < 3) await new Promise((r) => setTimeout(r, 20000)); }
  }
  if (!buf) throw new Error('mpv archive not fetched');
  if (sha(buf) !== MPV_ARCHIVE_SHA256) throw new Error(`mpv archive SHA-256 ${sha(buf)} is not the pinned ${MPV_ARCHIVE_SHA256}`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-mpv-'));
  try {
    fs.writeFileSync(path.join(tmp, 'mpv-dev.7z'), buf);
    execFileSync('7z', ['x', '-y', path.join(tmp, 'mpv-dev.7z'), `-o${path.join(tmp, 'x')}`], { stdio: 'ignore' });
    const dll = path.join(tmp, 'x', 'libmpv-2.dll'); if (!fs.existsSync(dll)) throw new Error('no libmpv-2.dll in the archive');
    const raw = fs.readFileSync(dll); const pe = raw.readUInt32LE(0x3c);
    if (raw.readUInt16LE(0) !== 0x5a4d || raw.readUInt16LE(pe + 4) !== 0x8664) throw new Error('libmpv-2.dll is not an x64 DLL');
    const key = 'win32-x64'; const name = `KurokawaTools-pack-mpv-${key}.gz`;
    const gz = zlib.gzipSync(raw, { level: 9 }); fs.writeFileSync(path.join(out, name), gz);
    // (version: this build's date — what the app keeps beside the DLL and compares with the release's.)
    const part = { [key]: { file: name, size: gz.length, sha256: sha(gz), version: MPV_BUILD, unpacked: raw.length, unpackedSha256: sha(raw), source: MPV_ARCHIVE_URL } };
    fs.writeFileSync(path.join(out, `mpv-${key}.packpart.json`), JSON.stringify(part));
    const bi = process.argv.indexOf('--bundle');
    if (bi > 0) {
      const b = path.resolve(process.argv[bi + 1]); fs.mkdirSync(b, { recursive: true });
      fs.writeFileSync(path.join(b, 'libmpv-2.dll'), raw); fs.writeFileSync(path.join(b, '.kurokawa-pack'), MPV_BUILD);
      fs.writeFileSync(path.join(b, 'SOURCE.txt'), `libmpv-2.dll sha256 ${sha(raw)}, build ${MPV_BUILD}, from ${MPV_ARCHIVE_URL}\n`
        + 'libmpv-2.dll is mpv (https://mpv.io), free software under the GPL-2.0-or-later (this build includes GPL parts).\n'
        + 'Its source: https://github.com/mpv-player/mpv; the build scripts of this binary: https://github.com/shinchiro/mpv-winbuild-cmake\n'
        + 'The written offer for the complete corresponding source is in NOTICE.md (libmpv on Windows).\n');
      console.log(`mpv bundled into ${b}`);
    }
    console.log(`mpv pack ${key}: ${(gz.length / 1048576).toFixed(1)} MB (${(raw.length / 1048576).toFixed(1)} MB unpacked), build ${MPV_BUILD}`);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
})().catch((e) => { console.error(`::error::${e.message}`); process.exit(1); });
