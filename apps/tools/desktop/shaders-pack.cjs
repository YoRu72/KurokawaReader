// Release step: mpv's GLSL shaders for the in-app player on a computer and on the phone (KtPacks «shaders») (Anime4K, FSRCNNX, FSR, CAS, NIS, SGSR,
// KrigBilateral, SSimSuperRes, Adaptive Sharpen, RAVU Lite, NNEDI3, hdr-toys) as one pack, never in the repository or
// the installer: each file fetched from its project at a pinned revision and checked against its pinned SHA-256, all
// put in one JSON ({ files: { name: text } }) gzipped: out/KurokawaTools-pack-shaders.gz, and a .packpart.json the
// release merges into the packs file (packs.shaders). Their licences: NOTICE.md.
//   node shaders-pack.cjs [--print]   (--print: fetch and print each file's SHA-256, nothing checked or written)
'use strict';
const fs = require('node:fs'); const path = require('node:path'); const zlib = require('node:zlib'); const crypto = require('node:crypto');

const GH = (repo, rev, p) => `https://raw.githubusercontent.com/${repo}/${rev}/${p}`;
const GIST = (user, id, rev, f) => `https://gist.githubusercontent.com/${user}/${id}/raw/${rev}/${f}`;
const A4K = 'bloc97/Anime4K'; const A4K_REV = '7684e9586f8dcc738af08a1cdceb024cc184f426';
const PRE = 'bjin/mpv-prescalers'; const PRE_REV = 'b3f0a59d68f33b7162051ea5970a5169558f0ea2';
const HDR = 'natural-harmonia-gropius/hdr-toys'; const HDR_REV = 'c8868fb693a0e5af1b02f84263c61bd4647ce9ab';
/** [file name in the pack, address, SHA-256] */
const FILES = [
  ...['Restore/Anime4K_Clamp_Highlights.glsl', 'Restore/Anime4K_Restore_CNN_VL.glsl', 'Restore/Anime4K_Restore_CNN_M.glsl', 'Restore/Anime4K_Restore_CNN_Soft_VL.glsl', 'Restore/Anime4K_Restore_CNN_Soft_M.glsl', 'Upscale/Anime4K_Upscale_CNN_x2_VL.glsl', 'Upscale/Anime4K_Upscale_CNN_x2_M.glsl', 'Upscale%2BDenoise/Anime4K_Upscale_Denoise_CNN_x2_VL.glsl', 'Upscale%2BDenoise/Anime4K_Upscale_Denoise_CNN_x2_M.glsl', 'Restore/Anime4K_Restore_CNN_S.glsl', 'Restore/Anime4K_Restore_CNN_L.glsl', 'Restore/Anime4K_Restore_CNN_Soft_S.glsl', 'Restore/Anime4K_Restore_CNN_Soft_L.glsl', 'Upscale/Anime4K_Upscale_CNN_x2_S.glsl', 'Upscale/Anime4K_Upscale_CNN_x2_L.glsl', 'Upscale%2BDenoise/Anime4K_Upscale_Denoise_CNN_x2_S.glsl', 'Upscale%2BDenoise/Anime4K_Upscale_Denoise_CNN_x2_L.glsl', 'Upscale/Anime4K_AutoDownscalePre_x2.glsl', 'Upscale/Anime4K_AutoDownscalePre_x4.glsl'].map((p) => [p.split('/').pop(), GH(A4K, A4K_REV, `glsl/${p}`)]),
  ['FSRCNNX_x2_16-0-4-1.glsl', 'https://github.com/igv/FSRCNN-TensorFlow/releases/download/1.1/FSRCNNX_x2_16-0-4-1.glsl'],
  ['FSRCNNX_x2_8-0-4-1.glsl', 'https://github.com/igv/FSRCNN-TensorFlow/releases/download/1.1/FSRCNNX_x2_8-0-4-1.glsl'],
  ['FSR.glsl', GIST('agyild', '82219c545228d70c5604f865ce0b0ce5', 'f69ed591614c72c75d1823d217aec5d743940183', 'FSR.glsl')],
  ['CAS.glsl', GIST('agyild', 'bbb4e58298b2f86aa24da3032a0d2ee6', '99d7dbeb02b2f03bdc1bbef3449a70a14db00fd6', 'CAS.glsl')],
  ['NVScaler.glsl', GIST('agyild', '7e8951915b2bf24526a9343d951db214', '9d270a444d3c6938f8a73e883220b6d0e083e6b9', 'NVScaler.glsl')],
  ['SGSR.glsl', GIST('agyild', '7715b6b1f38427839d58f80884902cab', '0ac71744883918af581f0824435e46b3b364a0d0', 'SGSR.glsl')],
  ['KrigBilateral.glsl', GIST('igv', 'a015fc885d5c22e6891820ad89555637', '038064821c5f768dfc6c00261535018d5932cdd5', 'KrigBilateral.glsl')],
  ['SSimSuperRes.glsl', GIST('igv', '2364ffa6e81540f29cb7ab4c9bc05b6b', '15d93440d0a24fc4b8770070be6a9fa2af6f200b', 'SSimSuperRes.glsl')],
  ['adaptive-sharpen.glsl', GIST('igv', '8a77e4eb8276753b54bb94c1c50c317e', '572f59099cd0e3eb5e321a6da0a3d90a7382e2dc', 'adaptive-sharpen.glsl')],
  ...['ravu-lite-r2.hook', 'ravu-lite-r3.hook', 'ravu-lite-r4.hook', 'nnedi3-nns32-win8x4.hook', 'nnedi3-nns64-win8x4.hook', 'nnedi3-nns128-win8x4.hook'].map((f) => [f, GH(PRE, PRE_REV, f)]),
  ...['utils/clip_both.glsl', 'transfer-function/pq_inv.glsl', 'transfer-function/bt1886.glsl', 'tone-mapping/astra.glsl', 'gamut-mapping/bottosson.glsl', 'tone-mapping/bt2390.glsl', 'tone-mapping/reinhard.glsl', 'tone-mapping/linear.glsl', 'gamut-mapping/clip.glsl', 'gamut-mapping/jedypod.glsl'].map((p) => [p.split('/').pop(), GH(HDR, HDR_REV, `shaders/hdr-toys/${p}`)]),
];
const SHA256 = require('./shaders-pack.sha256.json');
// (2: Anime4K's S and L sizes — the phone's Fast and High — and hdr-toys' other tone and gamut mappings.)
const VERSION = '2';
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const get = async (u) => { for (let i = 1; ; i++) { try { const r = await fetch(u, { redirect: 'follow' }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return Buffer.from(await r.arrayBuffer()); } catch (e) { if (i >= 3) throw new Error(`${u}: ${e.message}`); await new Promise((r) => setTimeout(r, 15000)); } } };

(async () => {
  const print = process.argv.includes('--print'); const files = {}; const hashes = {};
  for (const [name, url] of FILES) {
    const b = await get(url); hashes[name] = sha(b);
    if (!print && SHA256[name] !== hashes[name]) throw new Error(`${name}: SHA-256 ${hashes[name]} is not the pinned ${SHA256[name]}`);
    files[name] = b.toString('utf8');
  }
  if (print) { console.log(JSON.stringify(hashes, null, 1)); return; }
  const out = path.join(__dirname, 'out'); fs.mkdirSync(out, { recursive: true });
  const raw = Buffer.from(JSON.stringify({ version: VERSION, files })); const gz = zlib.gzipSync(raw, { level: 9 }); const name = 'KurokawaTools-pack-shaders.gz';
  fs.writeFileSync(path.join(out, name), gz);
  fs.writeFileSync(path.join(out, 'shaders-any.packpart.json'), JSON.stringify({ any: { file: name, size: gz.length, sha256: sha(gz), version: VERSION, unpacked: raw.length } }));
  console.log(`shaders pack: ${FILES.length} files, ${(gz.length / 1024).toFixed(0)} KB`);
})().catch((e) => { console.error(`::error::${e.message}`); process.exit(1); });
