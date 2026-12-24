// What the manga drive on a phone talks to (mangaandroid.mjs), all of it our own and on the runner's 127.0.0.1; the
// phone reaches it by `adb reverse`:
//   https 48443  the made-up repository: index.pb, its APKs and icons (mangaext.py)
//   http  48080  the made-up site the test extensions read (core/kt-manga/testext): lists, facts, chapters, covers and
//                pages, all drawn here; the same under /guarded behind a page that wants a tap first
//   http  48070  the engine's pack, as a release has it
// `site.bend` sends the pack with one bit changed, `site.down` answers nothing,
// `site.log` holds every request (the drive counts with it), `site.slow`: one page's picture every so many ms, however many are asked for at once,
// and `site.gate` keeps pictures back until it is let go. `site.falls` lists the extension that ends the engine: a work that is
// opened asks every extension there is, so it is not in the repository before its own turn. For the same reason `site.crowd`
// lists the thirty that are there for the load part alone; `site.listed`: so many more, in a language nobody here reads and
// with no file behind them, as the lists of the world's repositories are long.
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import zlib from 'node:zlib';

export const PORTS = { repo: 48443, site: 48080, packs: 48070 };

/* ---------- pictures: big shapes and figures on a plain ground, as PNGs with a palette ---------- */
const CRC = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
const crc32 = (b) => { let c = -1; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const FIGURES = { 0: ['111', '101', '101', '101', '111'], 1: ['010', '110', '010', '010', '111'], 2: ['111', '001', '111', '100', '111'], 3: ['111', '001', '111', '001', '111'], 4: ['101', '101', '111', '001', '001'], 5: ['111', '100', '111', '001', '111'], 6: ['111', '100', '111', '101', '111'], 7: ['111', '001', '010', '010', '010'], 8: ['111', '101', '111', '101', '111'], 9: ['111', '101', '111', '001', '111'], '-': ['000', '000', '111', '000', '000'], ' ': ['000', '000', '000', '000', '000'] };
export function draw(w, h, text, [ground, ink, line], noise = 0) {
  const px = Buffer.alloc(w * h, 0); const box = (x0, y0, x1, y1, c) => { for (let y = Math.max(0, y0); y < Math.min(h, y1); y++) px.fill(c, y * w + Math.max(0, x0), y * w + Math.min(w, x1)); };
  const e = Math.round(w / 40); box(e, e, w - e, e * 1.4 | 0, 2); box(e, h - (e * 1.4 | 0), w - e, h - e, 2); box(e, e, e * 1.4 | 0, h - e, 2); box(w - (e * 1.4 | 0), e, w - e, h - e, 2);
  // (A page has panels: lines a reader's own crop and zoom have something to do with.)
  box(e, Math.round(h * 0.62), w - e, Math.round(h * 0.62) + 6, 2); box(Math.round(w * 0.55), Math.round(h * 0.62), Math.round(w * 0.55) + 6, h - e, 2);
  const s = Math.floor(Math.min((w * 0.7) / (text.length * 4), h / 12)); let x = Math.round((w - text.length * 4 * s + s) / 2); const y = Math.round(h * 0.3 - 2.5 * s);
  for (const c of text) { (FIGURES[c] ?? FIGURES[' ']).forEach((r, i) => { for (let k = 0; k < 3; k++) if (r[k] === '1') box(x + k * s, y + i * s, x + (k + 1) * s, y + (i + 1) * s, 1); }); x += 4 * s; }
  if (noise) for (let i = 0, v = 1; i < px.length; i += noise) { v = (v * 48271) % 2147483647; if (px[i] === 0 && v & 1) px[i] = 2; }
  const raw = Buffer.alloc((w + 1) * h); for (let y2 = 0; y2 < h; y2++) px.copy(raw, y2 * (w + 1) + 1, y2 * w, (y2 + 1) * w);
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, 'latin1'), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, c]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 3; const hex = (c) => [c >> 16 & 255, c >> 8 & 255, c & 255];
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('PLTE', Buffer.from([ground, ink, line].flatMap(hex))), chunk('IDAT', zlib.deflateSync(raw, { level: 1 })), chunk('IEND', Buffer.alloc(0))]);
}

/* ---------- the site ---------- */
// (Names no real work has, so that nothing from anywhere else stands beside them.)
const WORKS = [
  { slug: 'lantern', title: 'Qoppa Lantern', chapters: 3, pages: 6, ink: 0x1d4e6b },
  { slug: 'harbour', title: 'Qoppa Harbour', chapters: 4, pages: 24, ink: 0x4b2e6e },
  { slug: 'orchard', title: 'Qoppa Orchard', chapters: 2, pages: 5, ink: 0x1f5b3c },
];
export const works = WORKS;
/** The plain works of a full library («Plain Story 017»): as many as are asked for, each found by its name and nothing else. */
export const plain = (n) => { const no = String(n).padStart(3, '0'); return { slug: `story${no}`, title: `Plain Story ${no}`, chapters: 5, pages: 6, ink: 0x3a4a5a }; };
const work = (slug) => { const n = /^story(\d{3})$/.exec(slug); return n ? plain(+n[1]) : WORKS.find((x) => x.slug === slug); };
const DAY = 86400000;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function serve({ repo, tls, packs, host = '127.0.0.1' }) {
  const site = { log: [], slow: 0, gate: null, down: false, bend: false, falls: false, crowd: false, listed: 0, hits: (re, since = 0) => site.log.filter((x) => x.at >= since && re.test(x.path)) };
  let turn = 0;
  const note = (q, where) => { const at = { at: Date.now(), path: where + q.url, method: q.method, cookie: q.headers.cookie ?? '', agent: q.headers['user-agent'] ?? '' }; site.log.push(at); return at; };
  const send = (r, code, type, body, more = {}) => { const b = Buffer.isBuffer(body) ? body : Buffer.from(body); r.writeHead(code, { 'content-type': type, 'content-length': b.length, ...more }); r.end(b); };
  const json = (r, v) => send(r, 200, 'application/json; charset=utf-8', JSON.stringify(v));

  /** The guarded site's page: nothing on it is done by a script; it waits for whoever holds the phone. */
  const doorPage = (to) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Guarded Shelf</title>
<style>body{font:18px sans-serif;margin:0;padding:10vh 24px;text-align:center;background:#f3f6f8;color:#17212b}button{font-size:22px;padding:22px 34px;border:0;border-radius:14px;background:#1d4e6b;color:#fff}</style>
<h1>Guarded Shelf</h1><p>This made-up site asks who is reading. Tap the button to go on.</p>
<form method="post" action="/guarded/door"><input type="hidden" name="to" value="${to.replace(/[^\w/?=&.%-]/g, '')}"><button id="on">I am a reader</button></form>`;

  async function answer(q, r) {
    const u = new URL(q.url, 'http://x'); let p = u.pathname; const said = note(q, 'site:');
    if (site.down) { q.socket.destroy(); return; }
    if (p === '/guarded/door' && q.method === 'POST') { let b = ''; for await (const d of q) b += d; const to = new URLSearchParams(b).get('to') || '/guarded/'; r.writeHead(303, { location: to, 'set-cookie': 'shelf_reader=yes; Path=/guarded; Max-Age=86400' }); r.end(); return; }
    const guarded = p.startsWith('/guarded'); if (guarded) p = p.slice('/guarded'.length) || '/';
    if (guarded && !/\bshelf_reader=yes\b/.test(said.cookie)) { said.refused = true; send(r, 403, 'text/html; charset=utf-8', doorPage(q.url), { server: 'cloudflare', 'cf-mitigated': 'challenge' }); return; }
    const own = (w) => ({ slug: w.slug, title: guarded ? w.title.replace('Qoppa', 'Guarded Qoppa') : w.title, cover: `/cover/${w.slug}.png` });
    if (p === '/api/popular' || p === '/api/latest') return json(r, { list: WORKS.map(own), more: false });
    if (p === '/api/search') { const want = (u.searchParams.get('q') ?? '').toLowerCase(), no = /\bplain story (\d{3})\b/.exec(want); if (no) return json(r, { list: [own(plain(+no[1]))], more: false }); return json(r, { list: WORKS.filter((w) => own(w).title.toLowerCase().includes(want) || want.split(' ').some((x) => x.length > 3 && w.title.toLowerCase().includes(x))).map(own), more: false }); }
    let m = /^\/api\/w\/(\w+)$/.exec(p); let w = m && work(m[1]); if (w) return json(r, own(w));
    m = /^\/api\/w\/(\w+)\/chapters$/.exec(p); w = m && work(m[1]);
    if (w) return json(r, Array.from({ length: w.chapters }, (_, i) => w.chapters - i).map((n) => ({ slug: `${w.slug}-${n}`, name: `Chapter ${n}`, at: Date.UTC(2026, 0, 1) + n * 7 * DAY })));
    m = /^\/api\/c\/(\w+)-(\d+)\/pages$/.exec(p); w = m && work(m[1]);
    // (The last page's address is asked for on its own, as some sources do.)
    if (w) return json(r, Array.from({ length: w.pages }, (_, i) => (i === w.pages - 1 ? `later:/ask/${m[1]}-${m[2]}-${i + 1}` : `/page/${m[1]}-${m[2]}-${i + 1}.png`)));
    m = /^\/ask\/(\w+-\d+-\d+)$/.exec(p); if (m) return send(r, 200, 'text/plain', `/page/${m[1]}.png`);
    m = /^\/cover\/(\w+)\.png$/.exec(p); w = m && work(m[1]); if (w) return send(r, 200, 'image/png', draw(460, 654, String(WORKS.indexOf(w) + 1 || +w.slug.slice(5)), [w.ink, 0xf4efe4, 0xc9d6df]), { 'cache-control': 'max-age=60' });
    m = /^\/page\/(\w+)-(\d+)-(\d+)\.png$/.exec(p); w = m && work(m[1]);
    if (w) { if (site.gate) await site.gate; if (site.slow) { turn = Math.max(turn, Date.now()) + site.slow; await wait(turn - Date.now()); } return send(r, 200, 'image/png', draw(1080, 1536, `${m[2]}-${m[3]}`, [0xffffff, 0x101418, 0x8a949e], 3)); }
    if (p.startsWith('/read/')) return send(r, 200, 'text/html; charset=utf-8', '<!doctype html><title>Paper Shelf</title><h1>Paper Shelf</h1>');
    if (p === '/favicon.ico') return send(r, 204, 'image/x-icon', '');
    send(r, 404, 'text/plain', 'nothing here');
  }
  const files = (root, q, r, where) => {
    note(q, where); const p = decodeURIComponent(new URL(q.url, 'http://x').pathname); const icon = /^\/icon\/(\w+)\.png$/.exec(p);
    if (icon && where === 'repo:') return send(r, 200, 'image/png', draw(192, 192, String(icon[1].length), [0x274b63, 0xffffff, 0x9fb8c6]));
    const f = path.join(root, path.normalize(p)); if (!f.startsWith(root + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return send(r, 404, 'text/plain', 'nothing here');
    if (where === 'repo:' && p === '/index.pb') {
      const d = JSON.parse(fs.readFileSync(f, 'utf8')), l = d.extensionList.extensions, one = l[0]; d.extensionList.extensions = l.filter((x) => (site.falls || !x.packageName.endsWith('.falling')) && (site.crowd || !/\.crowd\d+$/.test(x.packageName)));
      for (let i = 1; i <= site.listed; i++) d.extensionList.extensions.push({ ...one, name: `Listed no ${i}`, packageName: `one.example.shelf.listed${i}`, sources: [{ id: 4808000100000 + i, name: `Listed no ${i}`, language: 'fi', homeUrl: `https://listed${i}.example` }] }); return send(r, 200, 'application/octet-stream', JSON.stringify(d));
    }
    if (site.bend && where === 'packs:' && f.endsWith('.zip')) { const b = fs.readFileSync(f); b[b.length >> 1] ^= 1; return send(r, 200, 'application/zip', b); }
    r.writeHead(200, { 'content-type': f.endsWith('.json') ? 'application/json' : 'application/octet-stream', 'content-length': fs.statSync(f).size, 'access-control-allow-origin': '*' }); fs.createReadStream(f).pipe(r);
  };
  const servers = [
    [http.createServer((q, r) => void answer(q, r).catch((e) => { try { r.destroy(e); } catch { /* gone */ } })), PORTS.site],
    ...(repo ? [[https.createServer(tls, (q, r) => files(path.resolve(repo), q, r, 'repo:')), PORTS.repo]] : []),
    ...(packs ? [[http.createServer((q, r) => files(path.resolve(packs), q, r, 'packs:')), PORTS.packs]] : []),
  ];
  for (const [s, port] of servers) await new Promise((ok, no) => { s.once('error', no); s.listen(port, host, ok); });
  site.close = () => { for (const [s] of servers) { s.closeAllConnections?.(); s.close(); } };
  /** Pictures wait from now on until the answer is called. */
  site.hold = () => { let go; site.gate = new Promise((f) => { go = f; }); return () => { site.gate = null; go(); }; };
  return site;
}
