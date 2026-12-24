// node tests/fontnetpcwin.cjs — online fonts on a computer: a source's check in the shell's own check window, which carries
// on as a browser does (fontNet/index.ts openCheckWindow, fontNet/appNet.ts's check-window adapter over a stubbed bridge;
// the shell's rules, fontwin.rs, with rustc --test). A local stub server stands in for a made-up source; the bridge's
// window is a stub that records every property asked of it and «downloads» what it is sent to. Never a real site.
// Cases: the file's address known → the user says «yes» → one navigation, to an address on the source's hosts → the
// file caught → verified → saved (source = that source, its host); an address off the hosts → no question, no
// navigation (and the shell's own check refuses one); the user downloads another family the subtitle also misses →
// saved under that family; a wrong font → 'wrongFont', discarded; closed with nothing → «needs you», never opened again
// by itself; the bridge asked only to open, navigate, list, read and clear — nothing evaluated; 10 rounds leave no
// listener, open window or kept file behind.
const http = require('node:http'); const path = require('node:path'); const os = require('node:os'); const esb = require('esbuild');
const { execFileSync } = require('node:child_process');
const SRC = process.env.KT_SRC || path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 120000).unref();

/** A made-up tiny font: an sfnt with only a name table. */
function makeFont(family) {
  const names = [[1, family], [4, family], [6, family.replace(/\s+/g, '')]]; const strs = names.map(([, s]) => Buffer.from(s, 'utf16le').swap16());
  const nameLen = 6 + names.length * 12 + strs.reduce((a, b) => a + b.length, 0); const buf = Buffer.alloc(12 + 16 + nameLen + 64);
  buf.writeUInt32BE(0x00010000, 0); buf.writeUInt16BE(1, 4); buf.write('name', 12, 'latin1'); buf.writeUInt32BE(28, 20); buf.writeUInt32BE(nameLen, 24);
  const t = 28; buf.writeUInt16BE(0, t); buf.writeUInt16BE(names.length, t + 2); buf.writeUInt16BE(6 + names.length * 12, t + 4); let off = 0;
  names.forEach(([id], i) => { const r = t + 6 + i * 12; buf.writeUInt16BE(3, r); buf.writeUInt16BE(1, r + 2); buf.writeUInt16BE(0x409, r + 4); buf.writeUInt16BE(id, r + 6); buf.writeUInt16BE(strs[i].length, r + 8); buf.writeUInt16BE(off, r + 10); off += strs[i].length; });
  let p = t + 6 + names.length * 12; for (const s of strs) { s.copy(buf, p); p += s.length; } return buf;
}
const CHECK = '<html><head><title>Just a moment...</title></head><body><div id="challenge-platform">Made-up check</div></body></html>';
const slug = (s) => s.toLowerCase().replace(/\s+/g, '-');

/** A made-up source. `check`: 'none' | 'all' (every page) | 'file' (only the file's address). */
function site(fonts) {
  const s = { hits: [], fonts, check: 'none' };
  s.srv = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url); s.hits.push(u);
    if (s.check === 'all' || (s.check === 'file' && u.startsWith('/get/'))) { res.writeHead(503, { 'content-type': 'text/html' }); res.end(CHECK); return; }
    let m;
    if ((m = /^\/find\?q=(.+)$/.exec(u))) { const list = Object.keys(s.fonts).filter((k) => k.toLowerCase() === m[1].toLowerCase()); res.writeHead(200, { 'content-type': 'text/html' }); res.end(`<html><body>${list.map((k) => `<a href="/face/${slug(k)}.htm">${k}</a>`).join('')}</body></html>`); return; }
    if ((m = /^\/face\/(.+)\.htm$/.exec(u))) { const k = Object.keys(s.fonts).find((x) => slug(x) === m[1]); if (!k) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': 'text/html' }); res.end(`<html><body><h1>${k}</h1><p>100% Free</p><a href="/get/${slug(k)}.ttf">Download</a></body></html>`); return; }
    if ((m = /^\/get\/(.+)\.ttf$/.exec(u))) { const k = Object.keys(s.fonts).find((x) => slug(x) === m[1]); if (!k) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': 'application/octet-stream' }); res.end(s.fonts[k]); return; }
    res.writeHead(404); res.end();
  }).listen(0);
  s.origin = () => `http://127.0.0.1:${s.srv.address().port}`; s.host = () => `127.0.0.1:${s.srv.address().port}`;
  return s;
}

const load = async () => {
  const out = await esb.build({ stdin: { contents: "export * from './index'; export * as Src from '../../../../../shared/font-ts/source'; export * as St from './store'; export * as AN from './appNet'; export { familyNames } from '../fonts';", resolveDir: path.join(SRC, 'player', 'fontNet'), loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.ttf': 'empty', '.woff2': 'empty' } });
  const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports;
};

/** The shell's rules alone (fontwin.rs): its own tests under rustc. */
function rustRules() {
  try {
    execFileSync('rustc', ['--version'], { stdio: 'ignore' }); const exe = path.join(os.tmpdir(), `kt-fontwin-${process.pid}`);
    execFileSync('rustc', ['--edition', '2021', '--test', path.join(__dirname, '..', 'desktop-tauri/src-tauri/src/fontwin.rs'), '-o', exe], { stdio: 'pipe' });
    const out = execFileSync(exe, { encoding: 'utf8' }); require('node:fs').rmSync(exe, { force: true });
    ok(`the shell's rules (fontwin.rs): allow-list, caps, file kinds, names — ${(/(\d+) passed/.exec(out) || [])[1]} passed`, /test result: ok/.test(out), out.slice(-400));
  } catch (e) { if (e.code === 'ENOENT') console.log('skip fontwin.rs (no rustc)'); else ok('the shell\'s rules: compile and pass', false, String(e.stderr || e.stdout || e.message).slice(-800)); }
}

(async () => {
  rustRules();
  global.window = global; const ls = new Map(); global.localStorage = { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };
  global.CustomEvent = class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } }; global.dispatchEvent = () => true;
  const M = await load();
  const FAM = 'Kestrel Made Up', OTHER = 'Plover Made Up', WRONG = 'Wren Made Up';
  const bytes = { [FAM]: makeFont(FAM), [OTHER]: makeFont(OTHER), [WRONG]: makeFont(WRONG) };
  const A = site({ [FAM]: bytes[FAM] }); await new Promise((r) => setTimeout(r, 50));
  const def = { id: 'a', label: 'a', origin: A.origin(), hosts: [A.host()], search: (n) => `/find?q=${encodeURIComponent(n)}`, pickResult: (h, f, b) => M.Src.resultByName(h, f, b, /^\/face\/.+\.htm$/), pickFile: (h, b) => M.Src.fileByPath(h, b, /^\/get\/.+\.ttf$/), licence: M.Src.licenceFromText };
  const net = { text: async (u) => { const r = await fetch(u, { redirect: 'manual' }); return { status: r.status, body: await r.text(), url: u }; }, bytes: async (u) => { const r = await fetch(u, { redirect: 'manual' }); return { status: r.status, bytes: new Uint8Array(await r.arrayBuffer()), url: u }; } };
  let T = 1_000_000; const clock = { now: () => T, sleep: async (ms) => { T += ms; } };
  const mem = { files: new Map(), meta: [] }; let nid = 0;
  const backend = { add: async (f) => { const id = `f${++nid}`; mem.files.set(id, { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }); return id; }, remove: async (id) => { mem.files.delete(id); }, ids: async () => new Set(mem.files.keys()), names: async () => [...mem.files.values()].flatMap((x) => M.familyNames(x.bytes)), read: async () => JSON.parse(JSON.stringify(mem.meta)), write: async (v) => { mem.meta = JSON.parse(JSON.stringify(v)); } };

  // (The stubbed bridge: every property asked of it recorded. Its window: sent only to its own hosts (as the shell
  // checks); a navigation to a file «downloads» it into the app's folder; «the user» acts while it is open, then closes.)
  const B = { keys: [], wins: new Map(), disk: new Map(), opened: 0, user: async () => undefined };
  const bridge = {
    fontWindow: (o) => new Promise((resolve) => { B.opened++; const w = { o, open: true, files: [], gos: [], close: () => { if (!w.open) return; w.open = false; resolve({ files: w.files.slice() }); } }; B.wins.set(o.id, w); const user = B.user; setTimeout(() => { void user(w); }, 5); }),
    fontWindowFiles: async (o) => { const w = B.wins.get(o.id); return { open: !!(w && w.open), files: w ? w.files.slice() : [] }; },
    fontWindowGo: async (o) => { const w = B.wins.get(o.id); let h = ''; try { h = new URL(o.url).host; } catch { return false; } if (!w || !w.open || !w.o.hosts.includes(h)) return false; w.gos.push(o.url);
      const k = Object.keys(bytes).find((x) => o.url.endsWith(`/get/${slug(x)}.ttf`)); if (k) w.download(`${slug(k)}.ttf`, bytes[k]); return true; },
    fontWindowClear: async (o) => { for (const p of [...B.disk.keys()]) if (p.startsWith(`/cache/fontwin/${o.id}/`)) B.disk.delete(p); B.wins.delete(o.id); return true; },
    readFile: async (p) => { const b = B.disk.get(p); if (!b) throw new Error('no such file'); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); },
  };
  const stub = new Proxy(bridge, { get: (t, k) => { B.keys.push(String(k)); return t[k]; } });
  const addDownload = (w) => { w.download = (name, b) => { const p = `/cache/fontwin/${w.o.id}/${w.files.length + 1}-${name}`; B.disk.set(p, new Uint8Array(b)); w.files.push({ path: p, name, bytes: b.length }); }; };
  const origFW = bridge.fontWindow; bridge.fontWindow = (o) => { const p = origFW(o); addDownload(B.wins.get(o.id)); return p; };
  global.kurokawaTools = stub;
  const pv = await M.AN.appPageView();

  const prefs = { enabled: true, sources: [], wifiOnly: false };
  const setup = () => { ls.clear(); mem.files.clear(); mem.meta = []; A.hits.length = 0; B.keys.length = 0; B.opened = 0; B.user = async () => undefined; M._configure({ net: async () => net, clock, keep: { get: (k) => ls.get(k) ?? null, set: (k, v) => ls.set(k, v) }, store: M.St.makeStore(backend, () => T), sources: [def], prefs: () => prefs, onReady: () => undefined, online: () => true, metered: () => false, isPhone: () => false, familyNames: M.familyNames, capBytes: async () => 500 << 20, origins: {}, pageView: async () => pv, tick: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 20))) }); };
  const fileUrl = `${A.origin()}/get/${slug(FAM)}.ttf`; const facePage = `${A.origin()}/face/${slug(FAM)}.htm`;
  const lastWin = () => [...B.wins.values()].pop();
  const until = async (f, ms = 3000) => { const end = Date.now() + ms; while (!f() && Date.now() < end) await new Promise((r) => setTimeout(r, 10)); return f(); };

  // 1. a check met at the file: the file's address known → «yes» → one navigation → caught → verified → saved
  setup(); A.check = 'file';
  let r = await M.ensureFonts([FAM]); let st = M.stateOf(FAM);
  ok('a check at the file: «needs you», nothing opened by itself', r[FAM] === 'needsUser' && st.host === A.host() && B.opened === 0, [r, st]);
  let asked = 0, opened = []; const told = [];
  B.user = async (w) => { await until(() => !w.open || w.gos.length > 0 || w.files.length > 0); await until(() => w.files.length > 0, 1500); await new Promise((x) => setTimeout(x, 80)); w.close(); };
  let res = await M.openCheckWindow({ host: st.host, family: FAM, title: 'Made-up title', ask: async () => { asked++; return true; }, onOpen: (k) => opened.push(k), onFile: (x) => told.push(x) });
  st = M.stateOf(FAM); let w = B.wins.get([...B.wins.keys()].pop()) || null;
  const first = B.keys.indexOf('fontWindow') >= 0;
  ok('the window opened at the font page, on the source\'s hosts, with the title given', first && opened.join() === 'true' && res && B.opened === 1, [opened, res]);
  ok(`«yes»: one question, the file caught and saved (${JSON.stringify(told)})`, asked === 1 && res.saved.join() === FAM && told.length === 1 && told[0].result === 'saved' && st.state === 'saved' && st.source === 'a' && st.host === A.host() && mem.files.size === 1, [asked, res, st]);
  ok('the app\'s own requests did not ask the source again', A.hits.filter((h) => h.startsWith('/get/')).length === 1, A.hits);
  ok('its folder cleared after reading', B.disk.size === 0 && B.wins.size === 0, [...B.disk.keys()]);

  // (The navigation itself, seen again with a window kept for it.)
  setup(); A.check = 'file'; await M.ensureFonts([FAM]); let gos = null;
  B.user = async (w2) => { await until(() => w2.files.length > 0); gos = w2.gos.slice(); w2.close(); };
  await M.openCheckWindow({ host: A.host(), family: FAM, title: 't', ask: async () => true });
  ok(`one navigation, to the file's address on the source's hosts (${gos && gos.join(' ')})`, gos && gos.length === 1 && gos[0] === fileUrl, gos);

  // 2. a file address off the source's hosts: no question, no navigation; the shell's own check refuses one too
  setup(); A.check = 'all'; await M.ensureFonts([FAM]); M._queue().pause(A.host(), facePage, 'https://elsewhere.invalid/get/x.ttf');
  asked = 0; gos = null; opened = [];
  B.user = async (w2) => { await new Promise((x) => setTimeout(x, 120)); gos = w2.gos.slice(); w2.close(); };
  res = await M.openCheckWindow({ host: A.host(), family: FAM, title: 't', ask: async () => { asked++; return true; }, onOpen: (k) => opened.push(k) });
  ok('an address off the hosts: not asked, not sent, said so (unknown file)', asked === 0 && gos && gos.length === 0 && opened.join() === 'false' && M.stateOf(FAM).state === 'needsUser', [asked, gos, opened]);
  B.user = async () => undefined; const w3 = { id: 'fw-x' }; const p3 = stub.fontWindow({ id: w3.id, url: facePage, title: 't', hosts: [A.host()] });
  const refused = await stub.fontWindowGo({ id: w3.id, url: 'https://elsewhere.invalid/get/x.ttf' }); B.wins.get(w3.id).close(); await p3; await stub.fontWindowClear({ id: w3.id });
  ok('the shell refuses a navigation off its list', refused === false);

  // 3. the user downloads another family the subtitle also misses
  setup(); A.check = 'all'; await M.ensureFonts([FAM]); const told3 = [];
  B.user = async (w2) => { await new Promise((x) => setTimeout(x, 30)); w2.download('plover.ttf', bytes[OTHER]); await until(() => told3.length > 0); w2.close(); };
  res = await M.openCheckWindow({ host: A.host(), family: FAM, title: 't', others: () => [OTHER], ask: async () => true, onFile: (x) => told3.push(x) });
  ok(`another family the subtitle misses: saved under it (${JSON.stringify(told3)})`, res.saved.join() === OTHER && M.stateOf(OTHER)?.state === 'saved' && M.stateOf(OTHER).source === 'a' && M.stateOf(FAM).state === 'needsUser' && mem.meta.length === 1 && mem.meta[0].family === OTHER, [res, M.stateOf(OTHER), M.stateOf(FAM)]);

  // 4. a wrong font: discarded
  setup(); A.check = 'all'; await M.ensureFonts([FAM]); const told4 = [];
  B.user = async (w2) => { w2.download('wren.ttf', bytes[WRONG]); w2.download('page.html', Buffer.from('<html>not a font</html>')); await until(() => told4.length >= 2); w2.close(); };
  res = await M.openCheckWindow({ host: A.host(), family: FAM, title: 't', others: () => [OTHER], onFile: (x) => told4.push(x) });
  ok(`a wrong font: 'wrongFont', discarded (${told4.map((x) => x.result).join(',')})`, told4.length === 2 && told4.every((x) => x.result === 'wrongFont') && res.saved.length === 0 && mem.files.size === 0 && M.stateOf(FAM).state === 'needsUser' && B.disk.size === 0, [told4, res, mem.files.size, M.stateOf(FAM).state, [...B.disk.keys()]]);

  // 5. closed with nothing: «needs you», never opened again by itself
  setup(); A.check = 'all'; await M.ensureFonts([FAM]); A.hits.length = 0;
  B.user = async (w2) => { await new Promise((x) => setTimeout(x, 40)); w2.close(); };
  res = await M.openCheckWindow({ host: A.host(), family: FAM, title: 't', ask: async () => true });
  await clock.sleep(5000); await new Promise((x) => setTimeout(x, 300));
  ok('closed with nothing: «needs you», no request, opened once — not again by itself', res.saved.length === 0 && M.stateOf(FAM).state === 'needsUser' && B.opened === 1 && A.hits.length === 0 && M._opening() === 0, [res, B.opened, A.hits]);
  B.user = () => new Promise(() => undefined); let hang = null;
  const one = M.openCheckWindow({ host: A.host(), family: FAM, title: 't' }); await new Promise((x) => setTimeout(x, 30));
  const two = await M.openCheckWindow({ host: A.host(), family: FAM, title: 't' }); hang = lastWin(); hang.close(); await one;
  ok('a second tap while the window is open: not opened twice', two === null && B.opened === 2 && M._opening() === 0, [two, B.opened]);

  // 6. the bridge: asked only to open, navigate, list, read and clear — nothing evaluated, no cookie, no header
  const keys = [...new Set(B.keys)];
  ok(`the bridge asked only for the window's own calls (${keys.join(',')})`, keys.every((k) => ['fontWindow', 'fontWindowFiles', 'fontWindowGo', 'fontWindowClear', 'readFile', 'then'].includes(k)) && !keys.some((k) => /eval|script|inject|cookie|header|agent|capture/i.test(k)), keys);
  ok('window commands: open and navigate only (the rest reads or clears the app\'s own folder)', keys.filter((k) => /^fontWindow(Go)?$/.test(k)).length === 2, keys);

  // 7. 10 rounds: nothing left behind
  setup(); A.check = 'file'; await M.ensureFonts([FAM]);
  const c0 = { subs: M._subCount(), open: M._opening(), hold: M._retryHolders(), wins: B.wins.size, disk: B.disk.size };
  for (let i = 0; i < 10; i++) {
    B.user = async (w2) => { if (i % 2) w2.download('wren.ttf', bytes[WRONG]); await new Promise((x) => setTimeout(x, 30)); w2.close(); };
    await M.openCheckWindow({ host: A.host(), family: FAM, title: 't', ask: async () => false });
  }
  const c1 = { subs: M._subCount(), open: M._opening(), hold: M._retryHolders(), wins: B.wins.size, disk: B.disk.size };
  ok(`10 rounds: listeners, open windows and kept files unchanged (${JSON.stringify(c0)} → ${JSON.stringify(c1)}), 10 windows`, JSON.stringify(c0) === JSON.stringify(c1) && B.opened === 10 && M.stateOf(FAM).state === 'needsUser', [c0, c1, B.opened]);

  // 8. no check window in the shell (the web, an older shell): null, nothing opened
  delete global.kurokawaTools; const pv2 = await M.AN.appPageView();
  ok('no check window: the adapter gives none', pv2.checkWindow({ url: facePage, title: 't', hosts: [A.host()] }) === null);

  A.srv.close();
  console.log(`\nfontnetpcwin: ${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e && e.stack || e); process.exit(1); });
