// @ts-nocheck
// The runtime a plugin runs in: one dedicated Web Worker per call, made from this function's text (it refers to
// nothing outside itself). Before the plugin's script is compiled, every global the worker has is taken away
// except the plain language built-ins and a short list (text codecs, WebCrypto, AbortController, base64); network
// and storage objects, importScripts, nested workers, eval and the Function constructor are gone. What the plugin
// then gets is what the plugin format provides: fetch (a request message to the page, which performs it under
// its own rules), timers, URL and URLSearchParams, console, require('cheerio' | 'crypto-js'), module/exports and
// the SCRAPER_* globals. The page ends the worker when the call is over or its time is up.
export function pluginRuntime(): void {
  'use strict';
  const G = globalThis;
  const post = G.postMessage.bind(G);
  const listen = G.addEventListener.bind(G);
  const nSet = G.setTimeout.bind(G), nClear = G.clearTimeout.bind(G);
  const NURL = G.URL; const ET = G.EventTarget && G.EventTarget.prototype; const TE = G.TextEncoder, TD = G.TextDecoder; const RealFunction = Function;
  const te = new TE();
  const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  /* ---------- base64 and bytes ---------- */
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const toB64 = (u) => { let s = ''; let i = 0; for (; i + 2 < u.length; i += 3) { const n = (u[i] << 16) | (u[i + 1] << 8) | u[i + 2]; s += B64[n >> 18] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63]; } if (i < u.length) { const n = (u[i] << 16) | ((u[i + 1] ?? 0) << 8); s += B64[n >> 18] + B64[(n >> 12) & 63] + (i + 1 < u.length ? B64[(n >> 6) & 63] : '=') + '='; } return s; };
  const fromB64 = (s) => { s = String(s).replace(/[\s=]+/g, '').replace(/-/g, '+').replace(/_/g, '/'); const out = new Uint8Array(Math.floor((s.length * 3) / 4)); let o = 0, bits = 0, val = 0; for (const ch of s) { const v = B64.indexOf(ch); if (v < 0) continue; val = (val << 6) | v; bits += 6; if (bits >= 8) { bits -= 8; out[o++] = (val >> bits) & 255; } } return out.subarray(0, o); };

  /* ---------- crypto-js (the reduced set the plugin format names) ---------- */
  const CryptoJS = (() => {
    function WordArray(words, sigBytes) { this.words = words || []; this.sigBytes = sigBytes !== undefined ? sigBytes : this.words.length * 4; }
    WordArray.prototype.toString = function (encoder) { return (encoder || Hex).stringify(this); };
    WordArray.prototype.concat = function (w) { this.clamp(); const a = this.words; for (let i = 0; i < w.sigBytes; i++) { const b = (w.words[i >>> 2] >>> (24 - (i % 4) * 8)) & 255; a[(this.sigBytes + i) >>> 2] |= b << (24 - ((this.sigBytes + i) % 4) * 8); } this.sigBytes += w.sigBytes; return this; };
    WordArray.prototype.clamp = function () { const s = this.sigBytes; this.words[s >>> 2] &= 0xffffffff << (32 - (s % 4) * 8); this.words.length = Math.ceil(s / 4); return this; };
    WordArray.prototype.clone = function () { return new WordArray(this.words.slice(0), this.sigBytes); };
    const W = { create: (words, sigBytes) => new WordArray(words, sigBytes), init: (words, sigBytes) => new WordArray(words, sigBytes), random: (n) => { const u = new Uint8Array(n); G.crypto.getRandomValues(u); return fromBytes(u); } };
    const toBytes = (w) => { const u = new Uint8Array(w.sigBytes); for (let i = 0; i < w.sigBytes; i++) u[i] = (w.words[i >>> 2] >>> (24 - (i % 4) * 8)) & 255; return u; };
    const fromBytes = (u) => { const words = []; for (let i = 0; i < u.length; i++) words[i >>> 2] |= u[i] << (24 - (i % 4) * 8); for (let i = 0; i < words.length; i++) words[i] |= 0; return new WordArray(words, u.length); };
    const Hex = { stringify: (w) => Array.from(toBytes(w), (b) => b.toString(16).padStart(2, '0')).join(''), parse: (s) => fromBytes(Uint8Array.from(String(s).match(/../g) || [], (x) => parseInt(x, 16))) };
    const Latin1 = { stringify: (w) => { let s = ''; for (const b of toBytes(w)) s += String.fromCharCode(b); return s; }, parse: (s) => fromBytes(Uint8Array.from(String(s), (c) => c.charCodeAt(0) & 255)) };
    const Utf8 = { stringify: (w) => new TD('utf-8', { fatal: true }).decode(toBytes(w)), parse: (s) => fromBytes(te.encode(String(s))) };
    const Base64 = { stringify: (w) => toB64(toBytes(w)), parse: (s) => fromBytes(fromB64(s)) };
    const Base64url = { stringify: (w) => toB64(toBytes(w)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), parse: (s) => fromBytes(fromB64(s)) };
    const bytesOf = (x) => (x instanceof WordArray ? toBytes(x) : te.encode(String(x)));

    const rotl = (x, n) => (x << n) | (x >>> (32 - n));
    function pad64(m, big) { const l = m.length, n = (((l + 8) >> 6) + 1) * 64, b = new Uint8Array(n); b.set(m); b[l] = 0x80; const bits = l * 8; for (let i = 0; i < 8; i++) b[big ? n - 1 - i : n - 8 + i] = Math.floor(bits / 2 ** (8 * i)) & 255; return b; }
    function md5(m) {
      const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0), S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
      const b = pad64(m, false); const dv = new DataView(b.buffer); let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
      for (let o = 0; o < b.length; o += 64) {
        let A = a0, B = b0, C = c0, D = d0;
        for (let i = 0; i < 64; i++) { let F, g; if (i < 16) { F = (B & C) | (~B & D); g = i; } else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; } else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; } else { F = C ^ (B | ~D); g = (7 * i) % 16; }
          F = (F + A + K[i] + dv.getUint32(o + g * 4, true)) >>> 0; A = D; D = C; C = B; B = (B + rotl(F, S[(i >> 4) * 4 + (i % 4)])) >>> 0; }
        a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
      }
      const out = new Uint8Array(16); const ov = new DataView(out.buffer); [a0, b0, c0, d0].forEach((v, i) => ov.setUint32(i * 4, v, true)); return out;
    }
    function sha1(m) {
      const b = pad64(m, true); const dv = new DataView(b.buffer); const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0]; const w = new Array(80);
      for (let o = 0; o < b.length; o += 64) {
        for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4); for (let i = 16; i < 80; i++) w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
        let [a, bb, c, d, e] = h;
        for (let i = 0; i < 80; i++) { const f = i < 20 ? (bb & c) | (~bb & d) : i < 40 ? bb ^ c ^ d : i < 60 ? (bb & c) | (bb & d) | (c & d) : bb ^ c ^ d; const k = i < 20 ? 0x5a827999 : i < 40 ? 0x6ed9eba1 : i < 60 ? 0x8f1bbcdc : 0xca62c1d6; const t = (rotl(a, 5) + f + e + k + w[i]) >>> 0; e = d; d = c; c = rotl(bb, 30) >>> 0; bb = a; a = t; }
        h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + bb) >>> 0; h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0; h[4] = (h[4] + e) >>> 0;
      }
      const out = new Uint8Array(20); const ov = new DataView(out.buffer); h.forEach((v, i) => ov.setUint32(i * 4, v)); return out;
    }
    const K256 = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
    function sha256(m) {
      const b = pad64(m, true); const dv = new DataView(b.buffer); const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]; const w = new Array(64);
      const rotr = (x, n) => (x >>> n) | (x << (32 - n));
      for (let o = 0; o < b.length; o += 64) {
        for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
        for (let i = 16; i < 64; i++) { const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3); const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10); w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0; }
        let [a, bb, c, d, e, f, g, hh] = h;
        for (let i = 0; i < 64; i++) { const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25); const ch = (e & f) ^ (~e & g); const t1 = (hh + S1 + ch + K256[i] + w[i]) >>> 0; const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22); const mj = (a & bb) ^ (a & c) ^ (bb & c); const t2 = (S0 + mj) >>> 0; hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = bb; bb = a; a = (t1 + t2) >>> 0; }
        [a, bb, c, d, e, f, g, hh].forEach((v, i) => { h[i] = (h[i] + v) >>> 0; });
      }
      const out = new Uint8Array(32); const ov = new DataView(out.buffer); h.forEach((v, i) => ov.setUint32(i * 4, v)); return out;
    }
    const K512 = ['428a2f98d728ae22', '7137449123ef65cd', 'b5c0fbcfec4d3b2f', 'e9b5dba58189dbbc', '3956c25bf348b538', '59f111f1b605d019', '923f82a4af194f9b', 'ab1c5ed5da6d8118', 'd807aa98a3030242', '12835b0145706fbe', '243185be4ee4b28c', '550c7dc3d5ffb4e2', '72be5d74f27b896f', '80deb1fe3b1696b1', '9bdc06a725c71235', 'c19bf174cf692694', 'e49b69c19ef14ad2', 'efbe4786384f25e3', '0fc19dc68b8cd5b5', '240ca1cc77ac9c65', '2de92c6f592b0275', '4a7484aa6ea6e483', '5cb0a9dcbd41fbd4', '76f988da831153b5', '983e5152ee66dfab', 'a831c66d2db43210', 'b00327c898fb213f', 'bf597fc7beef0ee4', 'c6e00bf33da88fc2', 'd5a79147930aa725', '06ca6351e003826f', '142929670a0e6e70', '27b70a8546d22ffc', '2e1b21385c26c926', '4d2c6dfc5ac42aed', '53380d139d95b3df', '650a73548baf63de', '766a0abb3c77b2a8', '81c2c92e47edaee6', '92722c851482353b', 'a2bfe8a14cf10364', 'a81a664bbc423001', 'c24b8b70d0f89791', 'c76c51a30654be30', 'd192e819d6ef5218', 'd69906245565a910', 'f40e35855771202a', '106aa07032bbd1b8', '19a4c116b8d2d0c8', '1e376c085141ab53', '2748774cdf8eeb99', '34b0bcb5e19b48a8', '391c0cb3c5c95a63', '4ed8aa4ae3418acb', '5b9cca4f7763e373', '682e6ff3d6b2b8a3', '748f82ee5defb2fc', '78a5636f43172f60', '84c87814a1f0ab72', '8cc702081a6439ec', '90befffa23631e28', 'a4506cebde82bde9', 'bef9a3f7b2c67915', 'c67178f2e372532b', 'ca273eceea26619c', 'd186b8c721c0c207', 'eada7dd6cde0eb1e', 'f57d4f7fee6ed178', '06f067aa72176fba', '0a637dc5a2c898a6', '113f9804bef90dae', '1b710b35131c471b', '28db77f523047d84', '32caab7b40c72493', '3c9ebe0a15c9bebc', '431d67c49c100d4c', '4cc5d4becb3e42b6', '597f299cfc657e2a', '5fcb6fab3ad6faec', '6c44198c4a475817'].map((x) => BigInt('0x' + x));
    function sha512(m, is384) {
      const M = (1n << 64n) - 1n; const rotr = (x, n) => ((x >> n) | (x << (64n - n))) & M;
      const l = m.length, n = (((l + 16) >> 7) + 1) * 128, b = new Uint8Array(n); b.set(m); b[l] = 0x80; const bits = l * 8; for (let i = 0; i < 8; i++) b[n - 1 - i] = Math.floor(bits / 2 ** (8 * i)) & 255;
      const dv = new DataView(b.buffer);
      const h = (is384 ? ['cbbb9d5dc1059ed8', '629a292a367cd507', '9159015a3070dd17', '152fecd8f70e5939', '67332667ffc00b31', '8eb44a8768581511', 'db0c2e0d64f98fa7', '47b5481dbefa4fa4'] : ['6a09e667f3bcc908', 'bb67ae8584caa73b', '3c6ef372fe94f82b', 'a54ff53a5f1d36f1', '510e527fade682d1', '9b05688c2b3e6c1f', '1f83d9abfb41bd6b', '5be0cd19137e2179']).map((x) => BigInt('0x' + x));
      const w = new Array(80);
      for (let o = 0; o < n; o += 128) {
        for (let i = 0; i < 16; i++) w[i] = dv.getBigUint64(o + i * 8);
        for (let i = 16; i < 80; i++) { const s0 = rotr(w[i - 15], 1n) ^ rotr(w[i - 15], 8n) ^ (w[i - 15] >> 7n); const s1 = rotr(w[i - 2], 19n) ^ rotr(w[i - 2], 61n) ^ (w[i - 2] >> 6n); w[i] = (w[i - 16] + s0 + w[i - 7] + s1) & M; }
        let [a, bb, c, d, e, f, g, hh] = h;
        for (let i = 0; i < 80; i++) { const S1 = rotr(e, 14n) ^ rotr(e, 18n) ^ rotr(e, 41n); const ch = (e & f) ^ (~e & M & g); const t1 = (hh + S1 + ch + K512[i] + w[i]) & M; const S0 = rotr(a, 28n) ^ rotr(a, 34n) ^ rotr(a, 39n); const mj = (a & bb) ^ (a & c) ^ (bb & c); const t2 = (S0 + mj) & M; hh = g; g = f; f = e; e = (d + t1) & M; d = c; c = bb; bb = a; a = (t1 + t2) & M; }
        [a, bb, c, d, e, f, g, hh].forEach((v, i) => { h[i] = (h[i] + v) & M; });
      }
      const out = new Uint8Array(64); const ov = new DataView(out.buffer); h.forEach((v, i) => ov.setBigUint64(i * 8, v)); return is384 ? out.subarray(0, 48) : out;
    }
    const HASH = { MD5: [md5, 64], SHA1: [sha1, 64], SHA256: [sha256, 64], SHA384: [(m) => sha512(m, true), 128], SHA512: [(m) => sha512(m, false), 128] };
    const hmacBytes = (name, key, msg) => { const [fn, bs] = HASH[name]; let k = key.length > bs ? fn(key) : key; const kp = new Uint8Array(bs); kp.set(k); const ip = kp.map((x) => x ^ 0x36), op = kp.map((x) => x ^ 0x5c); const inner = new Uint8Array(bs + msg.length); inner.set(ip); inner.set(msg, bs); const ih = fn(inner); const outer = new Uint8Array(bs + ih.length); outer.set(op); outer.set(ih, bs); return fn(outer); };

    /* AES (FIPS-197), as in the app's own CryptoJS */
    const SBOX = new Uint8Array(256), INV = new Uint8Array(256);
    (() => { let p = 1, q = 1; do { p = p ^ ((p << 1) & 0xff) ^ (p & 0x80 ? 0x1b : 0); q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 0xff; if (q & 0x80) q ^= 0x09; const x = q ^ ((q << 1) | (q >> 7)) ^ ((q << 2) | (q >> 6)) ^ ((q << 3) | (q >> 5)) ^ ((q << 4) | (q >> 4)); SBOX[p] = (x ^ 0x63) & 0xff; } while (p !== 1); SBOX[0] = 0x63; for (let i = 0; i < 256; i++) INV[SBOX[i]] = i; })();
    const xt = (a) => ((a << 1) ^ (a & 0x80 ? 0x1b : 0)) & 0xff;
    const mul = (a, b) => { let r = 0; while (b) { if (b & 1) r ^= a; a = xt(a); b >>= 1; } return r; };
    function expand(key) {
      if (![16, 24, 32].includes(key.length)) throw new Error('Invalid AES key size');
      const nk = key.length / 4, nr = nk + 6, w = new Uint8Array(16 * (nr + 1)); w.set(key); let rcon = 1;
      for (let i = nk; i < 4 * (nr + 1); i++) { let t = w.slice((i - 1) * 4, i * 4); if (i % nk === 0) { t = new Uint8Array([SBOX[t[1]] ^ rcon, SBOX[t[2]], SBOX[t[3]], SBOX[t[0]]]); rcon = xt(rcon); } else if (nk > 6 && i % nk === 4) t = t.map((b) => SBOX[b]); for (let j = 0; j < 4; j++) w[i * 4 + j] = w[(i - nk) * 4 + j] ^ t[j]; }
      return Array.from({ length: nr + 1 }, (_, r) => w.subarray(r * 16, r * 16 + 16));
    }
    function encBlock(b, ks) {
      let s = b.map((x, i) => x ^ ks[0][i]); const nr = ks.length - 1;
      for (let r = 1; r <= nr; r++) {
        s = s.map((x) => SBOX[x]); s = new Uint8Array([s[0], s[5], s[10], s[15], s[4], s[9], s[14], s[3], s[8], s[13], s[2], s[7], s[12], s[1], s[6], s[11]]);
        if (r < nr) { const m = new Uint8Array(16); for (let c = 0; c < 4; c++) { const [a0, a1, a2, a3] = s.subarray(c * 4, c * 4 + 4); m[c * 4] = xt(a0) ^ xt(a1) ^ a1 ^ a2 ^ a3; m[c * 4 + 1] = a0 ^ xt(a1) ^ xt(a2) ^ a2 ^ a3; m[c * 4 + 2] = a0 ^ a1 ^ xt(a2) ^ xt(a3) ^ a3; m[c * 4 + 3] = xt(a0) ^ a0 ^ a1 ^ a2 ^ xt(a3); } s = m; }
        s = s.map((x, i) => x ^ ks[r][i]);
      }
      return s;
    }
    function decBlock(b, ks) {
      const nr = ks.length - 1; let s = b.map((x, i) => x ^ ks[nr][i]);
      for (let r = nr - 1; r >= 0; r--) {
        s = new Uint8Array([s[0], s[13], s[10], s[7], s[4], s[1], s[14], s[11], s[8], s[5], s[2], s[15], s[12], s[9], s[6], s[3]]); s = s.map((x) => INV[x]); s = s.map((x, i) => x ^ ks[r][i]);
        if (r > 0) { const m = new Uint8Array(16); for (let c = 0; c < 4; c++) { const [a0, a1, a2, a3] = s.subarray(c * 4, c * 4 + 4); m[c * 4] = mul(a0, 14) ^ mul(a1, 11) ^ mul(a2, 13) ^ mul(a3, 9); m[c * 4 + 1] = mul(a0, 9) ^ mul(a1, 14) ^ mul(a2, 11) ^ mul(a3, 13); m[c * 4 + 2] = mul(a0, 13) ^ mul(a1, 9) ^ mul(a2, 14) ^ mul(a3, 11); m[c * 4 + 3] = mul(a0, 11) ^ mul(a1, 13) ^ mul(a2, 9) ^ mul(a3, 14); } s = m; }
      }
      return s;
    }
    // GCM: GHASH over GF(2^128), counter mode from the IV; a 128-bit tag after the ciphertext.
    function gmul(x, y) { const z = new Uint8Array(16); const v = y.slice(); for (let i = 0; i < 128; i++) { if ((x[i >> 3] >> (7 - (i & 7))) & 1) for (let j = 0; j < 16; j++) z[j] ^= v[j]; const lsb = v[15] & 1; for (let j = 15; j > 0; j--) v[j] = (v[j] >>> 1) | ((v[j - 1] & 1) << 7); v[0] >>>= 1; if (lsb) v[0] ^= 0xe1; } return z; }
    function gcm(data, key, iv, encrypt) {
      const ks = expand(key); const H = encBlock(new Uint8Array(16), ks);
      let j0; if (iv.length === 12) { j0 = new Uint8Array(16); j0.set(iv); j0[15] = 1; } else { j0 = ghash(H, iv); }
      const inc = (c) => { const n = c.slice(); for (let i = 15; i >= 12; i--) { n[i] = (n[i] + 1) & 255; if (n[i]) break; } return n; };
      const body = encrypt ? data : data.subarray(0, data.length - 16); const out = new Uint8Array(body.length); let ctr = inc(j0);
      for (let i = 0; i < body.length; i += 16) { const k = encBlock(ctr, ks); for (let j = 0; j < 16 && i + j < body.length; j++) out[i + j] = body[i + j] ^ k[j]; ctr = inc(ctr); }
      const ct = encrypt ? out : body; const s = ghash(H, ct); const tag = encBlock(j0, ks).map((x, i) => x ^ s[i]);
      if (encrypt) { const r = new Uint8Array(out.length + 16); r.set(out); r.set(tag, out.length); return r; }
      const given = data.subarray(data.length - 16); let diff = 0; for (let i = 0; i < 16; i++) diff |= given[i] ^ tag[i]; if (diff) throw new Error('GCM tag mismatch');
      return out;
    }
    function ghash(H, c) {
      let y = new Uint8Array(16); const blocks = Math.ceil(c.length / 16);
      for (let i = 0; i < blocks; i++) { const b = new Uint8Array(16); b.set(c.subarray(i * 16, i * 16 + 16)); y = gmul(y.map((v, j) => v ^ b[j]), H); }
      const len = new Uint8Array(16); const bits = c.length * 8; for (let i = 0; i < 8; i++) len[15 - i] = Math.floor(bits / 2 ** (8 * i)) & 255;
      return gmul(y.map((v, j) => v ^ len[j]), H);
    }
    const mode = { CBC: { id: 'CBC' }, ECB: { id: 'ECB' }, GCM: { id: 'GCM' } };
    const pad = { Pkcs7: { id: 'Pkcs7' }, NoPadding: { id: 'NoPadding' } };
    function blocks(data, key, iv, cfg, encrypt) {
      const m = (cfg.mode || mode.CBC).id; const p = (cfg.padding || pad.Pkcs7).id;
      if (m === 'GCM') return gcm(data, key, iv || new Uint8Array(12), encrypt);
      const ks = expand(key);
      if (encrypt) {
        let src = data; if (p === 'Pkcs7') { const n = 16 - (data.length % 16); src = new Uint8Array(data.length + n); src.set(data); src.fill(n, data.length); }
        const out = new Uint8Array(src.length); let prev = iv || new Uint8Array(16);
        for (let i = 0; i + 16 <= src.length; i += 16) { let blk = src.subarray(i, i + 16); if (m === 'CBC') blk = blk.map((v, j) => v ^ prev[j]); prev = encBlock(blk, ks); out.set(prev, i); }
        return out;
      }
      const out = new Uint8Array(data.length - (data.length % 16)); let prev = iv || new Uint8Array(16);
      for (let i = 0; i + 16 <= data.length; i += 16) { const blk = data.subarray(i, i + 16); const d = decBlock(blk, ks); out.set(m === 'CBC' ? d.map((v, j) => v ^ prev[j]) : d, i); prev = blk; }
      if (p === 'Pkcs7' && out.length) { const n = out[out.length - 1]; if (n > 0 && n <= 16) return out.subarray(0, out.length - n); }
      return out;
    }
    function evp(pass, salt, keyLen = 32, ivLen = 16) { let d = new Uint8Array(0), prev = new Uint8Array(0); while (d.length < keyLen + ivLen) { const x = new Uint8Array(prev.length + pass.length + salt.length); x.set(prev); x.set(pass, prev.length); x.set(salt, prev.length + pass.length); prev = md5(x); const n = new Uint8Array(d.length + 16); n.set(d); n.set(prev, d.length); d = n; } return { key: d.subarray(0, keyLen), iv: d.subarray(keyLen, keyLen + ivLen) }; }
    function CipherParams(o) { Object.assign(this, o); }
    CipherParams.prototype.toString = function (fmt) { return (fmt || OpenSSL).stringify(this); };
    const OpenSSL = {
      stringify: (cp) => { const ct = toBytes(cp.ciphertext); if (!cp.salt) return toB64(ct); const s = toBytes(cp.salt); const o = new Uint8Array(16 + ct.length); o.set(te.encode('Salted__')); o.set(s, 8); o.set(ct, 16); return toB64(o); },
      parse: (str) => { const u = fromB64(str); if (u.length >= 16 && String.fromCharCode(...u.subarray(0, 8)) === 'Salted__') return new CipherParams({ ciphertext: fromBytes(u.subarray(16)), salt: fromBytes(u.subarray(8, 16)) }); return new CipherParams({ ciphertext: fromBytes(u) }); },
    };
    const AES = {
      encrypt(message, key, cfg = {}) {
        const data = bytesOf(message);
        if (!(key instanceof WordArray)) { const salt = cfg.salt ? bytesOf(cfg.salt) : (() => { const u = new Uint8Array(8); G.crypto.getRandomValues(u); return u; })(); const d = evp(te.encode(String(key)), salt); const ct = blocks(data, d.key, d.iv, cfg, true); return new CipherParams({ ciphertext: fromBytes(ct), key: fromBytes(d.key), iv: fromBytes(d.iv), salt: fromBytes(salt), mode: cfg.mode || mode.CBC, padding: cfg.padding || pad.Pkcs7 }); }
        const iv = cfg.iv ? toBytes(cfg.iv) : undefined; const ct = blocks(data, toBytes(key), iv, cfg, true);
        return new CipherParams({ ciphertext: fromBytes(ct), key, iv: cfg.iv, mode: cfg.mode || mode.CBC, padding: cfg.padding || pad.Pkcs7 });
      },
      decrypt(cipher, key, cfg = {}) {
        const cp = typeof cipher === 'string' ? OpenSSL.parse(cipher) : cipher instanceof WordArray ? new CipherParams({ ciphertext: cipher }) : cipher;
        const data = toBytes(cp.ciphertext);
        if (!(key instanceof WordArray)) { const d = evp(te.encode(String(key)), cp.salt ? toBytes(cp.salt) : new Uint8Array(0)); return fromBytes(blocks(data, d.key, d.iv, cfg, false)); }
        return fromBytes(blocks(data, toBytes(key), cfg.iv ? toBytes(cfg.iv) : undefined, cfg, false));
      },
    };
    const C = { lib: { WordArray: W, CipherParams: { create: (o) => new CipherParams(o) } }, enc: { Hex, Utf8, Latin1, Base64, Base64url }, mode, pad, format: { OpenSSL }, AES, algo: {} };
    for (const name of Object.keys(HASH)) {
      C[name] = (msg) => fromBytes(HASH[name][0](bytesOf(msg)));
      C['Hmac' + name] = (msg, key) => fromBytes(hmacBytes(name, bytesOf(key), bytesOf(msg)));
      C.algo[name] = { id: name };
    }
    C.PBKDF2 = (pass, salt, cfg = {}) => {
      const it = cfg.iterations || 1000; const words = cfg.keySize || 8; const hname = (cfg.hasher && cfg.hasher.id) || 'SHA1';
      const P = bytesOf(pass), S = bytesOf(salt); const len = words * 4; const out = new Uint8Array(len); let pos = 0;
      for (let i = 1; pos < len; i++) { const si = new Uint8Array(S.length + 4); si.set(S); new DataView(si.buffer).setUint32(S.length, i); let u = hmacBytes(hname, P, si); const tt = u.slice(); for (let k = 1; k < it; k++) { u = hmacBytes(hname, P, u); for (let j = 0; j < tt.length; j++) tt[j] ^= u[j]; } out.set(tt.subarray(0, Math.min(tt.length, len - pos)), pos); pos += tt.length; }
      return fromBytes(out);
    };
    return C;
  })();

  /* ---------- an HTML parser and the DOM-query object (the cheerio subset of the plugin format) ---------- */
  const cheerio = (() => {
    const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr', 'keygen']);
    const RAW = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'noscript']);
    const BLOCK = new Set(['address', 'article', 'aside', 'blockquote', 'div', 'dl', 'fieldset', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'ul', 'li', 'tr', 'td', 'th', 'dt', 'dd', 'br']);
    const P_SHUT = new Set(['address', 'article', 'aside', 'blockquote', 'div', 'dl', 'fieldset', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'ul']);
    const CLOSES = { li: ['li'], dt: ['dt', 'dd'], dd: ['dt', 'dd'], option: ['option'], tr: ['tr', 'td', 'th'], td: ['td', 'th'], th: ['td', 'th'], thead: ['tbody', 'tfoot'], tbody: ['thead', 'tbody', 'tfoot'], tfoot: ['thead', 'tbody'] };
    const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©', reg: '®', hellip: '…', mdash: '—', ndash: '–', laquo: '«', raquo: '»', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', middot: '·', bull: '•', times: '×', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', uuml: 'ü', ouml: 'ö', auml: 'ä', szlig: 'ß' };
    const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);?/gi, (m, e) => { if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return String.fromCodePoint(n); } catch { return m; } } const v = ENT[e.toLowerCase()]; return v !== undefined ? v : m; });
    const el = (name, attrs, parent) => ({ type: 'tag', name, attrs, children: [], parent });
    function parse(html) {
      html = String(html ?? ''); const doc = { type: 'root', name: '#document', attrs: {}, children: [], parent: null }; const stack = [doc]; const top = () => stack[stack.length - 1];
      const text = (t) => { if (!t) return; const p = top(); const last = p.children[p.children.length - 1]; if (last && last.type === 'text') last.data += t; else p.children.push({ type: 'text', data: t, parent: p }); };
      const close = (name) => { for (let i = stack.length - 1; i > 0; i--) if (stack[i].name === name) { stack.length = i; return true; } return false; };
      let i = 0; const n = html.length;
      while (i < n) {
        const lt = html.indexOf('<', i); if (lt < 0) { text(decode(html.slice(i))); break; }
        if (lt > i) text(decode(html.slice(i, lt))); i = lt;
        if (html.startsWith('<!--', i)) { const e = html.indexOf('-->', i + 4); const end = e < 0 ? n : e; top().children.push({ type: 'comment', data: html.slice(i + 4, end), parent: top() }); i = end + 3; continue; }
        if (html[i + 1] === '!' || html[i + 1] === '?') { const e = html.indexOf('>', i); i = e < 0 ? n : e + 1; continue; }
        if (html[i + 1] === '/') { const m = /^<\/([a-zA-Z][\w:-]*)[^>]*>?/.exec(html.slice(i, i + 200)); if (!m) { text('<'); i++; continue; } close(m[1].toLowerCase()); i += m[0].length; continue; }
        const m = /^<([a-zA-Z][\w:-]*)/.exec(html.slice(i, i + 100)); if (!m) { text('<'); i++; continue; }
        const name = m[1].toLowerCase(); i += m[0].length; const attrs = {}; let selfClose = false;
        while (i < n) {
          while (i < n && /\s/.test(html[i])) i++;
          if (html[i] === '>') { i++; break; } if (html[i] === '/' && html[i + 1] === '>') { selfClose = true; i += 2; break; } if (html[i] === '/') { i++; continue; }
          const am = /^[^\s=>\/]+/.exec(html.slice(i, i + 200)); if (!am) { i++; continue; } const an = am[0].toLowerCase(); i += am[0].length;
          while (i < n && /\s/.test(html[i])) i++;
          let val = '';
          if (html[i] === '=') { i++; while (i < n && /\s/.test(html[i])) i++; const q = html[i]; if (q === '"' || q === "'") { const e = html.indexOf(q, i + 1); const end = e < 0 ? n : e; val = html.slice(i + 1, end); i = end + 1; } else { const vm = /^[^\s>]*/.exec(html.slice(i)); val = vm[0]; i += val.length; } }
          if (!hasOwn(attrs, an)) attrs[an] = decode(val);
        }
        const shut = CLOSES[name]; if (shut) { for (let k = stack.length - 1; k > 0; k--) { const nm = stack[k].name; if (shut.includes(nm)) { stack.length = k; break; } if (nm === 'ul' || nm === 'ol' || nm === 'table' || nm === 'dl' || nm === 'select') break; } }
        if (P_SHUT.has(name)) { const p = top(); if (p.name === 'p') stack.pop(); }
        const node = el(name, attrs, top()); top().children.push(node);
        if (VOID.has(name) || selfClose) continue;
        if (RAW.has(name)) { const re = new RegExp('</' + name + '\\s*>', 'i'); const rest = html.slice(i); const mm = re.exec(rest); const end = mm ? mm.index : rest.length; const raw = rest.slice(0, end); if (raw) node.children.push({ type: 'text', data: name === 'title' || name === 'textarea' ? decode(raw) : raw, parent: node }); i += end + (mm ? mm[0].length : 0); continue; }
        stack.push(node);
      }
      if (!doc.children.some((c) => c.type === 'tag' && c.name === 'html')) { const htmlEl = el('html', {}, doc); const head = el('head', {}, htmlEl); const body = el('body', {}, htmlEl); body.children = doc.children; for (const c of body.children) c.parent = body; htmlEl.children = [head, body]; doc.children = [htmlEl]; }
      return doc;
    }
    const kids = (e) => e.children.filter((c) => c.type === 'tag');
    const rawText = (e) => (e.type === 'text' ? e.data : e.type === 'tag' || e.type === 'root' ? e.children.map((c) => (c.type === 'tag' && BLOCK.has(c.name) ? ' ' + rawText(c) + ' ' : rawText(c))).join('') : '');
    const textOf = (e) => rawText(e).replace(/\s+/g, ' ').trim();
    const esc = (s, attr) => String(s).replace(/&/g, '&amp;').replace(attr ? /"/g : /</g, attr ? '&quot;' : '&lt;').replace(attr ? /\u0000/g : />/g, attr ? '' : '&gt;');
    const outer = (e) => { if (e.type === 'text') return e.parent && RAW.has(e.parent.name) ? e.data : esc(e.data, false); if (e.type === 'comment') return `<!--${e.data}-->`; if (e.type === 'root') return e.children.map(outer).join(''); const a = Object.entries(e.attrs).map(([k, v]) => (v === '' ? ` ${k}` : ` ${k}="${esc(v, true)}"`)).join(''); return VOID.has(e.name) ? `<${e.name}${a}>` : `<${e.name}${a}>${e.children.map(outer).join('')}</${e.name}>`; };
    const inner = (e) => e.children.map(outer).join('');
    const descendants = (e, out = []) => { for (const c of e.children) if (c.type === 'tag') { out.push(c); descendants(c, out); } return out; };

    // Selectors: groups, compounds (tag, *, #id, .class, [attr op value], pseudo-classes) and the four combinators.
    function parseSel(sel) {
      sel = String(sel).replace(/:contains\((["'])(.*?)\1\)/g, ':contains($2)');
      const groups = []; let cur = []; let comp = null; let comb = ' '; let i = 0; const s = sel.trim();
      const flush = () => { if (comp) { cur.push({ comb, comp }); comp = null; comb = ' '; } };
      const need = () => (comp ??= { tag: '*', parts: [] });
      while (i < s.length) {
        const c = s[i];
        if (c === ',') { flush(); groups.push(cur); cur = []; comb = ' '; i++; continue; }
        if (/\s/.test(c)) { if (comp) { flush(); } i++; continue; }
        if (c === '>' || c === '+' || c === '~') { flush(); comb = c; i++; continue; }
        if (c === '#') { const m = /^#([\w-]+)/.exec(s.slice(i)); need().parts.push({ k: 'id', v: m[1] }); i += m[0].length; continue; }
        if (c === '.') { const m = /^\.([\w-]+)/.exec(s.slice(i)); need().parts.push({ k: 'class', v: m[1] }); i += m[0].length; continue; }
        if (c === '[') { const m = /^\[\s*([^\s~|^$*!=\]]+)\s*(?:([~|^$*!]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]*)))?\s*(i)?\s*\]/.exec(s.slice(i)); if (!m) throw new Error('Bad selector: ' + sel); need().parts.push({ k: 'attr', n: m[1].toLowerCase(), op: m[2], v: m[3] ?? m[4] ?? m[5] ?? '', ci: !!m[6] }); i += m[0].length; continue; }
        if (c === ':') {
          const m = /^:([\w-]+)/.exec(s.slice(i)); if (!m) throw new Error('Bad selector: ' + sel); i += m[0].length; let arg;
          if (s[i] === '(') { let depth = 0, j = i; for (; j < s.length; j++) { if (s[j] === '(') depth++; else if (s[j] === ')' && --depth === 0) break; } arg = s.slice(i + 1, j); i = j + 1; }
          need().parts.push({ k: 'pseudo', n: m[1].toLowerCase(), arg }); continue;
        }
        if (c === '*') { need().tag = '*'; i++; continue; }
        const m = /^[\w-]+/.exec(s.slice(i)); if (!m) throw new Error('Bad selector: ' + sel); need().tag = m[0].toLowerCase(); i += m[0].length;
      }
      flush(); groups.push(cur); return groups.filter((g) => g.length);
    }
    const sibs = (e) => (e.parent ? kids(e.parent) : [e]);
    const nth = (arg, idx) => { const a = String(arg).trim().toLowerCase(); if (a === 'odd') return idx % 2 === 1; if (a === 'even') return idx % 2 === 0; const m = /^([+-]?\d*)n\s*([+-]\s*\d+)?$/.exec(a); if (!m) return idx === Number(a); const A = m[1] === '' || m[1] === '+' ? 1 : m[1] === '-' ? -1 : Number(m[1]); const B = m[2] ? Number(m[2].replace(/\s/g, '')) : 0; if (A === 0) return idx === B; const k = (idx - B) / A; return Number.isInteger(k) && k >= 0; };
    function matchComp(e, c) {
      if (e.type !== 'tag') return false;
      if (c.tag !== '*' && e.name !== c.tag) return false;
      for (const p of c.parts) {
        if (p.k === 'id') { if (e.attrs.id !== p.v) return false; }
        else if (p.k === 'class') { if (!(e.attrs.class ?? '').split(/\s+/).includes(p.v)) return false; }
        else if (p.k === 'attr') {
          if (!hasOwn(e.attrs, p.n)) return false; if (!p.op) continue;
          let v = e.attrs[p.n], w = p.v; if (p.ci) { v = v.toLowerCase(); w = w.toLowerCase(); }
          const ok = p.op === '=' ? v === w : p.op === '~=' ? v.split(/\s+/).includes(w) : p.op === '|=' ? v === w || v.startsWith(w + '-') : p.op === '^=' ? !!w && v.startsWith(w) : p.op === '$=' ? !!w && v.endsWith(w) : p.op === '*=' ? !!w && v.includes(w) : p.op === '!=' ? v !== w : false;
          if (!ok) return false;
        } else {
          const ss = sibs(e); const idx = ss.indexOf(e);
          const typed = () => ss.filter((x) => x.name === e.name);
          switch (p.n) {
            case 'first-child': if (idx !== 0) return false; break;
            case 'last-child': if (idx !== ss.length - 1) return false; break;
            case 'only-child': if (ss.length !== 1) return false; break;
            case 'nth-child': if (!nth(p.arg, idx + 1)) return false; break;
            case 'nth-last-child': if (!nth(p.arg, ss.length - idx)) return false; break;
            case 'first-of-type': if (typed()[0] !== e) return false; break;
            case 'last-of-type': { const t = typed(); if (t[t.length - 1] !== e) return false; break; }
            case 'nth-of-type': if (!nth(p.arg, typed().indexOf(e) + 1)) return false; break;
            case 'empty': if (e.children.some((x) => x.type === 'tag' || (x.type === 'text' && x.data))) return false; break;
            case 'eq': if (idx !== Number(p.arg)) return false; break;
            case 'lt': if (!(idx < Number(p.arg))) return false; break;
            case 'gt': if (!(idx > Number(p.arg))) return false; break;
            case 'contains': if (!textOf(e).toLowerCase().includes(String(p.arg).trim().toLowerCase())) return false; break;
            case 'containsown': if (!e.children.filter((x) => x.type === 'text').map((x) => x.data).join('').toLowerCase().includes(String(p.arg).trim().toLowerCase())) return false; break;
            case 'matches': if (!new RegExp(p.arg).test(textOf(e))) return false; break;
            case 'not': if (matches(e, parseSel(p.arg))) return false; break;
            case 'has': if (!parseSel(p.arg).some((g) => descendants(e).some((d) => matchChain(d, g, e)))) return false; break;
            case 'root': if (!e.parent || e.parent.type !== 'root') return false; break;
            default: throw new Error('Unsupported selector :' + p.n);
          }
        }
      }
      return true;
    }
    // Right to left: the last compound matches the element, then each combinator walks up or back.
    function matchChain(e, chain, scope) {
      const at = (node, k) => {
        if (!matchComp(node, chain[k].comp)) return false; if (k === 0) return !scope || isInside(node, scope);
        const comb = chain[k].comb;
        if (comb === '>') { const p = node.parent; return !!p && p.type === 'tag' && at(p, k - 1); }
        if (comb === '+') { const ss = sibs(node); const prev = ss[ss.indexOf(node) - 1]; return !!prev && at(prev, k - 1); }
        if (comb === '~') { const ss = sibs(node); for (let j = ss.indexOf(node) - 1; j >= 0; j--) if (at(ss[j], k - 1)) return true; return false; }
        for (let p = node.parent; p && p.type === 'tag'; p = p.parent) { if (scope && p === scope) return false; if (at(p, k - 1)) return true; }
        return false;
      };
      return at(e, chain.length - 1);
    }
    const isInside = (node, scope) => { for (let p = node.parent; p; p = p.parent) if (p === scope) return true; return false; };
    const matches = (e, groups) => groups.some((g) => matchChain(e, g, null));
    function select(roots, sel) { const groups = parseSel(sel); const out = []; const seen = new Set(); for (const r of roots) for (const d of descendants(r)) if (!seen.has(d) && groups.some((g) => matchChain(d, g, r))) { seen.add(d); out.push(d); } return out; }

    function load(html) {
      const doc = parse(html);
      const wrap = (els) => {
        const w = Object.create(proto); w._els = els; w.length = els.length; w._elementIds = els.map((_, i) => i);
        for (let i = 0; i < els.length; i++) w[i] = handle(els[i]);
        return w;
      };
      const handles = new Map();
      const handle = (e) => { let hd = handles.get(e); if (!hd) { hd = Object.create(proto); hd._els = [e]; hd.length = 1; hd._elementIds = [0]; hd.type = 'tag'; hd.name = e.name; hd.tagName = e.name; hd.attribs = e.attrs; handles.set(e, hd); hd[0] = hd; } return hd; };
      const proto = {
        each(fn) { this._els.forEach((e, i) => fn.call(handle(e), i, handle(e))); return this; },
        find(sel) { return wrap(select(this._els, sel)); },
        text() { return this._els.map(textOf).join(' '); },
        html() { return this._els[0] ? inner(this._els[0]) : ''; },
        attr(name) { const e = this._els[0]; if (!e) return undefined; const v = e.attrs[String(name).toLowerCase()]; return v === undefined || v === '' ? undefined : v; },
        first() { return wrap(this._els.slice(0, 1)); }, last() { return wrap(this._els.slice(-1)); },
        next() { return wrap(this._els.map((e) => { const s = sibs(e); return s[s.indexOf(e) + 1]; }).filter(Boolean)); },
        prev() { return wrap(this._els.map((e) => { const s = sibs(e); return s[s.indexOf(e) - 1]; }).filter(Boolean)); },
        eq(i) { const k = Number(i) < 0 ? this._els.length + Number(i) : Number(i); return wrap(this._els[k] ? [this._els[k]] : []); },
        get(i) { if (i === undefined) return this._els.map(handle); const k = Number(i) < 0 ? this._els.length + Number(i) : Number(i); return this._els[k] ? handle(this._els[k]) : undefined; },
        map(fn) { const vals = []; this._els.forEach((e, i) => { const v = fn.call(handle(e), i, handle(e)); if (v !== null && v !== undefined) vals.push(v); }); const r = { length: vals.length, get: (i) => (i === undefined ? vals.slice() : vals[i]), toArray: () => vals.slice() }; vals.forEach((v, i) => { r[i] = v; }); return r; },
        filter(fn) { if (typeof fn !== 'function') return this; return wrap(this._els.filter((e, i) => fn.call(handle(e), i, handle(e)))); },
        children(sel) { return this.find(sel || '*'); },
        parent() { return wrap([]); },
        toArray() { return this._els.map(handle); },
      };
      const $ = (sel, ctx) => {
        if (sel && typeof sel === 'object' && Array.isArray(sel._els)) return sel;
        if (typeof sel !== 'string') return wrap([]);
        if (ctx && typeof ctx === 'object' && Array.isArray(ctx._els)) return wrap(select(ctx._els, sel));
        return wrap(select([doc], sel));
      };
      $.html = (x) => { if (x && Array.isArray(x._els)) return x._els[0] ? outer(x._els[0]) : ''; return outer(doc); };
      $.text = (x) => (x && Array.isArray(x._els) ? x.text() : textOf(doc));
      $.root = () => wrap(kids(doc));
      return $;
    }
    return { load };
  })();

  /* ---------- URL and URLSearchParams (the plugin format's own: «append» replaces, the lists are arrays) ---------- */
  function URLSearchParams(init) {
    if (!(this instanceof URLSearchParams)) throw new TypeError("Constructor URLSearchParams requires 'new'");
    const m = new Map(); Object.defineProperty(this, '_m', { value: m });
    const dec = (x) => { try { return decodeURIComponent(x.replace(/\+/g, ' ')); } catch { return x; } };
    if (typeof init === 'string') { for (const part of init.replace(/^\?/, '').split('&')) { if (!part) continue; const k = part.indexOf('='); m.set(dec(k < 0 ? part : part.slice(0, k)), k < 0 ? '' : dec(part.slice(k + 1))); } }
    else if (init && typeof init._m === 'object') { for (const [k, v] of init._m) m.set(k, v); }
    else if (init && typeof init === 'object') { for (const k of Object.keys(init)) m.set(k, String(init[k])); }
  }
  Object.assign(URLSearchParams.prototype, {
    get(k) { k = String(k); return this._m.has(k) ? this._m.get(k) : null; }, set(k, v) { this._m.set(String(k), String(v)); }, append(k, v) { this._m.set(String(k), String(v)); },
    has(k) { return this._m.has(String(k)); }, delete(k) { this._m.delete(String(k)); }, getAll(k) { k = String(k); return this._m.has(k) ? [this._m.get(k)] : []; },
    keys() { return [...this._m.keys()]; }, values() { return [...this._m.values()]; }, entries() { return [...this._m.entries()]; },
    forEach(fn, self) { for (const [k, v] of this._m) fn.call(self, v, k, this); },
    sort() { const e = [...this._m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)); this._m.clear(); for (const [k, v] of e) this._m.set(k, v); },
    toString() { return [...this._m.entries()].map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&'); },
  });
  function URL(input, base) {
    if (!(this instanceof URL)) throw new TypeError("Constructor URL requires 'new'");
    let href = String(input);
    if (base !== undefined && base !== null && !/^https?:\/\//i.test(href)) {
      const b = new URL(String(base));
      if (href.startsWith('//')) href = b.protocol + href;
      else if (href.startsWith('/')) href = b.origin + href;
      else href = b.href.replace(/[?#].*$/, '').replace(/\/[^/]*$/, '') + '/' + href;
    }
    const n = new NURL(href);
    this.href = href; this.protocol = n.protocol; this.hostname = n.hostname; this.port = n.port; this.host = n.host;
    this.pathname = n.pathname || '/'; this.search = n.search; this.hash = n.hash; this.origin = `${n.protocol}//${n.host}`;
    this.searchParams = new URLSearchParams(n.search); this.username = n.username; this.password = n.password;
  }
  URL.prototype.toString = function () { return this.href; }; URL.prototype.toJSON = function () { return this.href; };

  /* ---------- timers ---------- */
  const timers = new Map(); let timerSeq = 0;
  const delayOf = (d) => { d = Number(d); return !Number.isFinite(d) || d < 0 ? 0 : Math.min(60000, Math.floor(d)); };
  const plugSetTimeout = (cb, delay, ...args) => { if (typeof cb !== 'function') throw new TypeError('Callback must be a function'); const id = ++timerSeq; timers.set(id, nSet(() => { timers.delete(id); try { cb(...args); } catch (e) { log('error', [e]); } }, delayOf(delay))); return id; };
  const plugSetInterval = (cb, delay, ...args) => { if (typeof cb !== 'function') throw new TypeError('Callback must be a function'); const id = ++timerSeq; const ms = Math.max(1, delayOf(delay)); const tick = () => { timers.set(id, nSet(tick, ms)); try { cb(...args); } catch (e) { log('error', [e]); } }; timers.set(id, nSet(tick, ms)); return id; };
  const plugClear = (id) => { const t = timers.get(id); if (t !== undefined) { nClear(t); timers.delete(id); } };

  /* ---------- console ---------- */
  const show = (x) => { if (x === null) return 'null'; if (x === undefined) return 'undefined'; if (typeof x === 'string') return x; if (x instanceof Error) return `${x.name}: ${x.message}`; if (typeof x === 'object') { try { return JSON.stringify(x); } catch { return String(x); } } return String(x); };
  const log = (level, args) => { try { post({ t: 'log', level, text: Array.from(args, show).join(' ').slice(0, 2000) }); } catch { /* gone */ } };
  const plugConsole = { log: (...a) => log('log', a), info: (...a) => log('info', a), debug: (...a) => log('debug', a), warn: (...a) => log('warn', a), error: (...a) => log('error', a) };

  /* ---------- fetch: a request message to the page, which performs it ---------- */
  const waiting = new Map(); let fetchSeq = 0;
  function plugFetch(input, options) {
    options = options || {};
    return new Promise((resolve, reject) => {
      const sig = options.signal; const abortErr = () => { const e = new Error('The operation was aborted.'); e.name = 'AbortError'; return e; };
      if (sig && sig.aborted) { reject(abortErr()); return; }
      const url = typeof input === 'string' ? input : input && typeof input.href === 'string' ? input.href : input && typeof input.url === 'string' ? input.url : String(input);
      const method = String(options.method || 'GET').toUpperCase();
      const headers = {}; const h = options.headers;
      if (h) { if (Array.isArray(h)) { for (const pair of h) if (pair && pair.length >= 2) headers[String(pair[0])] = String(pair[1]); } else if (typeof h.forEach === 'function') { h.forEach((v, k) => { headers[String(k)] = String(v); }); } else if (typeof h === 'object') { for (const k of Object.keys(h)) headers[k] = String(h[k]); } }
      if (!hasOwn(headers, 'User-Agent')) headers['User-Agent'] = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';
      for (const k of Object.keys(headers)) if (k.toLowerCase() === 'accept-encoding') delete headers[k];
      let body; let b64 = false; const b = options.body;
      if (b !== undefined && b !== null) { if (typeof b === 'string') body = b; else if (b instanceof ArrayBuffer) { body = toB64(new Uint8Array(b)); b64 = true; } else if (ArrayBuffer.isView(b)) { body = toB64(new Uint8Array(b.buffer, b.byteOffset, b.byteLength)); b64 = true; } else if (b instanceof URLSearchParams) body = b.toString(); else body = String(b); }
      const sends = method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE';
      if (body !== undefined && sends && !Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) headers['Content-Type'] = method === 'POST' ? 'application/x-www-form-urlencoded' : 'application/json';
      const id = ++fetchSeq;
      waiting.set(id, (r) => { if (sig && sig.aborted) { reject(abortErr()); return; } resolve(response(r, url)); });
      post({ t: 'fetch', id, req: { url, method, headers, body: sends ? body : undefined, bodyB64: sends && b64, redirect: options.redirect === 'manual' ? 'manual' : 'follow' } });
    });
  }
  function response(r, asked) {
    const bytes = r.body ? fromB64(r.body) : new Uint8Array(0);
    const ct = r.headers && (r.headers['content-type'] || '');
    const cs = /charset=([\w-]+)/i.exec(ct || '');
    let text; try { text = new TD(cs ? cs[1] : 'utf-8').decode(bytes); } catch { text = new TD('utf-8').decode(bytes); }
    if (r.truncated) text += '\n...[truncated]';
    const hs = {}; for (const k of Object.keys(r.headers || {})) hs[k.toLowerCase()] = String(r.headers[k]);
    const headers = { get: (n) => { const v = hs[String(n).toLowerCase()]; return v === undefined ? null : v; }, has: (n) => hasOwn(hs, String(n).toLowerCase()), forEach: (fn) => { for (const k of Object.keys(hs)) fn(hs[k], k); }, entries: () => Object.entries(hs), keys: () => Object.keys(hs), values: () => Object.values(hs) };
    return { ok: r.status >= 200 && r.status < 300, status: r.status, statusText: r.statusText || '', url: r.url || asked, redirected: !!r.url && r.url !== asked, headers,
      text: async () => text, json: async () => { if (!text.trim()) return null; try { return JSON.parse(text); } catch { return null; } }, arrayBuffer: async () => bytes.slice().buffer };
  }

  /* ---------- the call ---------- */
  let started = false;
  listen('message', (ev) => {
    // (Only the page's own messages: an event the plugin made itself is not trusted.)
    if (!ev.isTrusted) return; const m = ev.data; if (!m || typeof m !== 'object') return;
    if (m.t === 'fetchRes') { const w = waiting.get(m.id); if (w) { waiting.delete(m.id); w(m.res); } return; }
    if (m.t === 'run' && !started) { started = true; void run(m); }
  });
  function lockdown(provided) {
    const KEEP = new Set(['Object', 'Function', 'Array', 'Number', 'parseFloat', 'parseInt', 'Infinity', 'NaN', 'undefined', 'Boolean', 'String', 'Symbol', 'Date', 'Promise', 'RegExp', 'Error', 'AggregateError', 'EvalError', 'RangeError', 'ReferenceError', 'SyntaxError', 'TypeError', 'URIError', 'globalThis', 'JSON', 'Math', 'Intl', 'ArrayBuffer', 'Uint8Array', 'Int8Array', 'Uint16Array', 'Int16Array', 'Uint32Array', 'Int32Array', 'Float32Array', 'Float64Array', 'Uint8ClampedArray', 'BigUint64Array', 'BigInt64Array', 'DataView', 'Map', 'BigInt', 'Set', 'WeakMap', 'WeakSet', 'Proxy', 'Reflect', 'FinalizationRegistry', 'WeakRef', 'Iterator', 'decodeURI', 'decodeURIComponent', 'encodeURI', 'encodeURIComponent', 'escape', 'unescape', 'isFinite', 'isNaN',
      'eval', 'TextEncoder', 'TextDecoder', 'crypto', 'Crypto', 'SubtleCrypto', 'CryptoKey', 'AbortController', 'AbortSignal', 'atob', 'btoa', 'queueMicrotask', 'structuredClone', 'DOMException', 'Event', 'EventTarget']);
    const names = new Set(); for (let o = G; o && Object.getPrototypeOf(o) !== null; o = Object.getPrototypeOf(o)) for (const k of Object.getOwnPropertyNames(o)) names.add(k);
    for (const k of names) {
      if (KEEP.has(k) || k === 'constructor') continue;
      for (let o = Object.getPrototypeOf(G); o && Object.getPrototypeOf(o) !== null && o !== ET; o = Object.getPrototypeOf(o)) if (hasOwn(o, k)) { try { Object.defineProperty(o, k, { value: undefined, writable: false, configurable: false }); } catch { try { delete o[k]; } catch { /* kept */ } } }
      if (provided.has(k)) continue;
      try { Object.defineProperty(G, k, { value: undefined, writable: false, configurable: false, enumerable: false }); } catch { try { delete G[k]; } catch { /* kept */ } }
    }
    // (No new code from text: eval, the Function constructors and string timers are gone, so nothing can be
    // compiled after the plugin's own script — the page also refuses a script that names import().)
    const stub = function Function() { throw new EvalError('Code generation from strings is not available'); };
    stub.prototype = RealFunction.prototype;
    for (const f of [function () {}, async function () {}, function* () {}, async function* () {}]) { try { Object.defineProperty(Object.getPrototypeOf(f), 'constructor', { value: stub, writable: false, configurable: false }); } catch { /* kept */ } }
    Object.defineProperty(G, 'Function', { value: stub, writable: false, configurable: false });
    Object.defineProperty(G, 'eval', { value: function () { throw new EvalError('eval is not available'); }, writable: false, configurable: false });
  }
  async function run(m) {
    const finish = (json) => { try { post({ t: 'done', json }); } catch { /* gone */ } };
    const fail = (e) => { try { post({ t: 'error', message: show(e && e.message !== undefined ? e.message : e).slice(0, 200) }); } catch { /* gone */ } };
    let fn;
    try {
      const module = { exports: {} };
      const require = (name) => { const n = String(name); if (n === 'cheerio' || n === 'cheerio-without-node-native' || n === 'react-native-cheerio') return cheerio; if (n === 'crypto-js') return CryptoJS; throw new Error(`Module '${n}' is not available`); };
      const give = {
        fetch: plugFetch, setTimeout: plugSetTimeout, clearTimeout: plugClear, setInterval: plugSetInterval, clearInterval: plugClear, console: plugConsole,
        URL, URLSearchParams, require, CryptoJS, module, exports: module.exports, SCRAPER_ID: String(m.scraperId), SCRAPER_SETTINGS: m.settings && typeof m.settings === 'object' ? m.settings : {},
        WebAssembly: { instantiate: async () => { log('warn', ['WebAssembly is not available to plugins']); return { instance: { exports: {} }, module: {} }; } },
      };
      if (typeof m.tmdbKey === 'string' && m.tmdbKey) give.TMDB_API_KEY = m.tmdbKey;
      const provided = new Set([...Object.keys(give), 'global', 'window', 'self']);
      lockdown(provided);
      for (const k of Object.keys(give)) if (k !== 'module' && k !== 'exports') Object.defineProperty(G, k, { value: give[k], writable: true, configurable: true, enumerable: false });
      for (const k of ['global', 'window', 'self']) Object.defineProperty(G, k, { value: G, writable: true, configurable: true, enumerable: false });
      // The script inside a function inside a module shell: its top-level vars stay its own, globalThis is shared.
      const body = new RealFunction('module', 'exports', 'require', `(function () {\n${m.code}\n}).call(this);`);
      body.call(G, module, module.exports, require);
      const ex = module.exports;
      fn = (ex && typeof ex[m.fn] === 'function' ? ex[m.fn] : typeof G[m.fn] === 'function' ? G[m.fn] : null);
      if (!fn) { if (m.fn === 'onSettings') finish('[]'); else fail(new Error(`${m.fn} is not defined`)); return; }
      const args = Array.isArray(m.args) ? m.args : [];
      const out = await fn(...args);
      let json; try { json = JSON.stringify(out === undefined ? null : out); } catch (e) { fail(e); return; }
      finish(json ?? 'null');
    } catch (e) { fail(e); }
  }
  post({ t: 'ready' });
}
/** The worker's whole script. */
export const runtimeSource = (): string => `(${pluginRuntime.toString()})();`;
