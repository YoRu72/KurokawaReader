// The desktop engine: aria2c beside the app (resources/aria2/<platform>/aria2c, or one on the PATH) spawned with
// RPC on a free port and a secret, its session saved; every download a Task of the shape the page knows.
'use strict';
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const { Aria2Rpc } = require('./aria2rpc.cjs');
const Sniff = require('./sniff.cjs');
const { nativePath, relPath } = require('./paths.cjs');

const num = (s) => Number(s ?? 0) || 0;

/** aria2's piece bitfield as segments of done bytes (runs of finished pieces), for the details page's file map. */
function piecesToSegments(st) {
  const bits = st.bitfield; const n = Number(st.numPieces) || 0; const len = Number(st.pieceLength) || 0; const total = Number(st.totalLength) || 0; if (!bits || !n || !len) return undefined;
  const out = []; let run = -1;
  for (let i = 0; i <= n; i++) { const on = i < n && ((parseInt(bits[i >> 2], 16) >> (3 - (i & 3))) & 1); if (on && run < 0) run = i; else if (!on && run >= 0) { out.push({ start: run * len, pos: Math.min(total, i * len), end: Math.min(total, i * len), active: false, worker: 0 }); run = -1; } }
  return out.slice(0, 400);
}
class Aria2Engine {
  constructor(o) {
    this.userData = o.userData; this.resources = o.resources; this.platform = o.platform || process.platform; this.defaultDir = nativePath(o.defaultDir, this.platform);
    this.np = (p) => nativePath(p, this.platform); this.rel = (f, d) => relPath(f, d, this.platform);
    this.keepFile = path.join(this.userData, 'tasks.json');
    try { this.keep = JSON.parse(fs.readFileSync(this.keepFile, 'utf8')); } catch { this.keep = {}; }
    this.config = Object.assign({ seed: false, listenPort: 0, maxConnections: 8 }, this.readConfig());
    this.proc = null; this.rpc = null; this.available = false; this.reason = ''; this.subs = new Set(); this.timer = null; this.last = [];
  }
  readConfig() { try { return JSON.parse(fs.readFileSync(path.join(this.userData, 'aria2-config.json'), 'utf8')); } catch { return {}; } }
  saveConfig() { try { fs.writeFileSync(path.join(this.userData, 'aria2-config.json'), JSON.stringify(this.config)); } catch { /* ignore */ } }
  saveKeep() { try { fs.writeFileSync(this.keepFile, JSON.stringify(this.keep)); } catch { /* ignore */ } }

  /** The binary: the one shipped for this platform, else one on the PATH. */
  binary() {
    const plat = process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'mac' : 'linux';
    const exe = process.platform === 'win32' ? 'aria2c.exe' : 'aria2c';
    for (const p of [path.join(this.resources, 'aria2', `${plat}-${process.arch}`, exe), path.join(this.resources, 'aria2', plat, exe)]) if (fs.existsSync(p)) return p;
    try { const r = spawnSync(exe, ['--version'], { timeout: 4000, windowsHide: true }); if (r.status === 0) return exe; } catch { /* none */ }
    return null;
  }
  static freePort() { return new Promise((res, rej) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); s.on('error', rej); }); }

  async start() {
    const bin = this.binary();
    if (!bin) { this.available = false; this.reason = process.platform === 'darwin' ? 'aria2c is not bundled for macOS: install it with Homebrew (brew install aria2), or set up a remote aria2 in Settings.' : 'aria2c missing'; return false; }
    const port = await Aria2Engine.freePort(); const secret = crypto.randomBytes(12).toString('hex');
    fs.mkdirSync(this.defaultDir, { recursive: true });
    const sessionFile = path.join(this.userData, 'aria2.session'); if (!fs.existsSync(sessionFile)) fs.writeFileSync(sessionFile, '');
    const args = ['--enable-rpc', `--rpc-listen-port=${port}`, `--rpc-secret=${secret}`, '--rpc-listen-all=false', '--rpc-allow-origin-all=false', '--continue=true', `--max-connection-per-server=${Math.min(16, this.config.maxConnections)}`, `--split=${Math.min(16, this.config.maxConnections)}`, '--min-split-size=1M', '--max-concurrent-downloads=5', '--bt-save-metadata=true', '--bt-load-saved-metadata=true', `--seed-time=${this.config.seed ? 0 : 0}`, `--seed-ratio=${this.config.seed ? 0 : 0.0}`, `--dir=${this.defaultDir}`, `--save-session=${sessionFile}`, `--input-file=${sessionFile}`, '--save-session-interval=30', '--enable-dht=true', '--enable-dht6=true', '--bt-enable-lpd=true', '--follow-torrent=true', '--file-allocation=none', '--user-agent=KurokawaTools/0.1 aria2', '--summary-interval=0', '--console-log-level=warn', '--quiet=true', '--bt-detach-seed-only=true', '--auto-file-renaming=true', '--allow-overwrite=false', '--max-tries=5', '--retry-wait=3', '--dht-file-path=' + path.join(this.userData, 'dht.dat'), '--dht-file-path6=' + path.join(this.userData, 'dht6.dat')];
    if (this.config.listenPort > 0) { args.push(`--listen-port=${this.config.listenPort}`, `--dht-listen-port=${this.config.listenPort}`); } else { args.push('--listen-port=6881-6999', '--dht-listen-port=6881-6999'); }
    // Senpwai's torrent options: peer discovery, encryption, and when seeding stops.
    const c = this.config; if (!c.seed) args.push('--seed-time=0'); else args.push(`--seed-ratio=${c.seedRatio > 0 ? c.seedRatio : '0.0'}`, ...(c.seedMinutes > 0 ? [`--seed-time=${c.seedMinutes}`] : []));
    if (c.dht === false) args.push('--enable-dht=false', '--enable-dht6=false'); if (c.lsd === false) args.push('--bt-enable-lpd=false'); else args.push('--bt-enable-lpd=true');
    if (c.enc === 'forced') args.push('--bt-require-crypto=true', '--bt-min-crypto-level=arc4');
    args.push(...Object.entries(netOptions(c.net)).map(([k, v]) => `--${k}=${v}`));
    // (0.21 P9: the saved DoH choice put in force first — main.cjs's beforeStart — so a resumed download never runs
    // without the DoH proxy; the proxy's password and the certificate authorities in a config file only this user can
    // read, never on the command line. Certificates are checked: aria2's default, no longer turned off.)
    if (this.beforeStart) await this.beforeStart().catch(() => undefined);
    const conf = { ...proxyOptions(c.net?.proxy) }; const ca = caBundle(); if (ca) conf['ca-certificate'] = ca;
    const confPath = path.join(this.userData, 'aria2-kt.conf');
    try { fs.writeFileSync(confPath, confText(conf), { mode: 0o600 }); fs.chmodSync(confPath, 0o600); args.unshift(`--conf-path=${this.np(confPath)}`); } catch { /* without it: no DoH proxy until setDohProxy */ }
    let said = ''; const proc = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); this.proc = proc;
    proc.stderr.on('data', (d) => { said = String(d).trim().split(/\r?\n/).pop() || said; console.warn('[aria2c]', said); });
    proc.on('error', (e) => { said = String(e.message || e); });
    proc.on('exit', (code) => {
      console.warn('[aria2c] exited', code); if (this.proc !== proc) return; this.proc = null;
      const was = this.available; this.available = false; this.reason = `aria2c exited (${code})${said ? `: ${said}` : ''}`; this.onState?.();
      // (It stopped on its own while in use — not the app quitting —: started again, a few times at most.)
      if (was && !this.stopping && (this.restarts = (this.restarts || 0) + 1) <= 3) setTimeout(() => void this.ensure(), 2000 * this.restarts);
    });
    this.rpc = new Aria2Rpc(`ws://127.0.0.1:${port}/jsonrpc`, secret);
    this.rpc.onNotify = () => this.tick();
    // (Up to half a minute: on a first start Windows' antivirus may hold the new program that long.)
    const until = Date.now() + 30000;
    while (Date.now() < until && this.proc === proc) { try { await this.rpc.call('getVersion'); this.available = true; this.reason = ''; break; } catch { await new Promise((r) => setTimeout(r, 250)); } }
    if (!this.available) { if (this.proc === proc) { try { proc.kill(); } catch { /* gone */ } this.proc = null; this.reason = 'aria2c did not answer'; } else if (said && !this.reason.includes(said)) this.reason += `: ${said}`; this.onState?.(); return false; }
    this.onState?.();
    this.loop();
    return true;
  }
  /** Started if it is not running (once at a time): whether it runs now. */
  ensure() {
    if (this.available) return Promise.resolve(true);
    if (!this.starting) this.starting = this.start().catch((e) => { this.available = false; this.reason = String(e.message || e); this.onState?.(); return false; }).finally(() => { this.starting = null; });
    return this.starting;
  }
  stop() { this.stopping = true; try { this.rpc?.call('saveSession').catch(() => {}); } catch { /* ignore */ } try { this.rpc?.close(); } catch { /* ignore */ } if (this.proc) { try { this.proc.kill(); } catch { /* ignore */ } this.proc = null; } }

  /* ---------- tasks ---------- */
  nameOf(st) { return st.bittorrent?.info?.name || (st.files?.[0]?.path ? path.basename(st.files[0].path) : (st.files?.[0]?.uris?.[0]?.uri || '').split('/').pop()) || st.gid; }
  stateOf(st) {
    if (st.status === 'active') { if (st.bittorrent && num(st.totalLength) === 0) return 'metadata'; if (st.bittorrent && num(st.totalLength) > 0 && num(st.completedLength) >= num(st.totalLength)) return 'seeding'; return 'downloading'; }
    if (st.status === 'waiting') return 'queued'; if (st.status === 'paused') return 'paused'; if (st.status === 'complete') return 'done'; return 'failed';
  }
  task(st) {
    // (Watched now through WebTorrent — desktop/webstream.cjs —: shown downloading, at WebTorrent's speed and peers.)
    const w = st.infoHash && this.watching ? this.watching(st.infoHash) : null;
    if (w) st = { ...st, status: 'active', downloadSpeed: String(Math.round(w.down)), uploadSpeed: String(Math.round(w.up)), connections: String(w.peers) };
    const extra = this.keep[st.gid] || {}; const total = num(st.totalLength), done = num(st.completedLength), speed = num(st.downloadSpeed);
    const dir = this.np(st.dir || '').replace(/[\\/]+$/, '');
    return {
      id: st.gid, kind: st.bittorrent ? 'torrent' : 'http', name: extra.name || this.nameOf(st), source: extra.source || (st.bittorrent ? (st.infoHash ? { magnet: `magnet:?xt=urn:btih:${st.infoHash}` } : {}) : { url: st.files?.[0]?.uris?.[0]?.uri }),
      dir, state: this.stateOf(st), done, total, downSpeed: speed, upSpeed: num(st.uploadSpeed), eta: speed > 0 && total > done ? Math.round((total - done) / speed) : undefined,
      peers: st.bittorrent ? num(st.connections) : undefined, seeds: st.numSeeders !== undefined ? num(st.numSeeders) : undefined, connections: st.bittorrent ? undefined : num(st.connections), infoHash: st.infoHash,
      files: (st.files || []).map((f, i) => { const fp = i === 0 && extra.renamed ? extra.renamed : f.path; return { index: Number(f.index) - 1, path: this.rel(fp || '', dir), size: num(f.length), done: num(f.completedLength), priority: f.selected === 'true' ? 1 : 0 }; }),
      segments: st.status === 'active' && !st.bittorrent ? piecesToSegments(st) : undefined,
      error: st.status === 'error' ? `${st.errorMessage || ''} (${st.errorCode})` : undefined, addedAt: extra.addedAt || Date.now(), doneAt: st.status === 'complete' ? extra.doneAt || Date.now() : undefined, meta: extra.meta, engine: 'native',
    };
  }
  async list() {
    if (!this.available) return [];
    const [a, w, s] = await Promise.all([this.rpc.call('tellActive'), this.rpc.call('tellWaiting', 0, 1000), this.rpc.call('tellStopped', 0, 1000)]);
    const all = [...a, ...w, ...s].filter((st) => !(st.followedBy?.length && num(st.totalLength) === 0) && !(st.status === 'complete' && st.followedBy?.length));
    for (const st of all) if (st.status === 'complete' && this.keep[st.gid] && !this.keep[st.gid].doneAt) {
      this.keep[st.gid].doneAt = Date.now();
      // (A file whose name said nothing — «.bin», no extension, a «.php» — named for what it is, now that it is here.)
      if (!st.bittorrent && st.files?.length === 1 && st.files[0].path) { const to = Sniff.fixName(st.files[0].path); if (to) { this.keep[st.gid].renamed = this.np(to); this.keep[st.gid].name = path.basename(to); } }
      this.saveKeep();
    }
    // (A magnet's metadata task followed by the real download: the keep goes to the follower.)
    for (const st of [...a, ...w, ...s]) if (st.followedBy?.length && this.keep[st.gid]) for (const g of st.followedBy) if (!this.keep[g]) { this.keep[g] = { ...this.keep[st.gid] }; this.saveKeep(); }
    this.last = all.map((st) => this.task(st)).sort((x, y) => y.addedAt - x.addedAt);
    return this.last;
  }
  async add(o) {
    if (!this.available) throw new Error(this.reason || 'aria2c missing');
    const opts = {};
    if (o.dir) opts.dir = this.np(o.dir); if (o.name && o.source.url) opts.out = o.name; if (o.paused) opts.pause = 'true';
    if (o.connections) { opts.split = String(o.connections); opts['max-connection-per-server'] = String(Math.min(16, o.connections)); }
    if (o.files?.length) opts['select-file'] = o.files.map((i) => i + 1).join(',');
    // (AN3) The app's folder layout: each file's own path under the folder (a batch's wrapper dropped, extras under
    // Extras/) — aria2's index-out, one per file; never a path that leaves the folder.
    { const pp = o.meta && o.meta.placePaths; if (pp && typeof pp === 'object') { const outs = Object.entries(pp).filter(([, r]) => typeof r === 'string' && r && !r.startsWith('/') && !r.includes('..') && !r.includes('\\')).map(([i, r]) => `${Number(i) + 1}=${r}`); if (outs.length) opts['index-out'] = outs; } }
    // (Watched while it comes: its pieces fetched in order, its start and end first — a player reads both.)
    if (o.sequential) { opts['bt-prioritize-piece'] = 'head=16M,tail=4M'; opts['stream-piece-selector'] = 'inorder'; }
    if (o.source.headers) opts.header = Object.entries(o.source.headers).map(([k, v]) => `${k}: ${v}`);
    if (o.meta?.noRetry) opts['max-tries'] = '1';
    // A file of that name there already, with «Skip» chosen: not downloaded again.
    if (this.config.net?.conflict === 'skip' && o.name && o.source.url && fs.existsSync(path.join(this.np(o.dir) || this.defaultDir, o.name))) throw new Error('exists');
    // (A magnet's UDP trackers by the DoH chain's addresses while DoH is on: main.cjs sets dohMagnet.)
    const magnet = o.source.magnet && this.dohMagnet ? await this.dohMagnet(o.source.magnet).catch(() => o.source.magnet) : o.source.magnet;
    const gid = o.source.torrent ? await this.rpc.call('addTorrent', o.source.torrent, [], opts) : await this.rpc.call('addUri', [magnet || o.source.url], opts);
    this.keep[gid] = { name: o.name, source: o.source, addedAt: Date.now(), meta: o.meta }; this.saveKeep();
    const st = await this.rpc.call('tellStatus', gid); this.tick();
    return this.task(st);
  }
  /** A new address for a download whose link ran out: the same file, gone on from where it stopped (its .aria2 file). */
  /** Moved in aria2's waiting queue (only what waits has a place there). */
  async move(id, how) { await this.rpc.call('changePosition', id, how === -2 || how === 2 ? 0 : how, how === -2 ? 'POS_SET' : how === 2 ? 'POS_END' : 'POS_CUR'); this.tick(); }
  async setUrl(id, url) {
    const st = await this.rpc.call('tellStatus', id);
    if (st.bittorrent) throw new Error('not a file download');
    if (['active', 'waiting', 'paused'].includes(st.status)) {
      const old = (st.files?.[0]?.uris || []).map((u) => u.uri).filter((u, i, a) => a.indexOf(u) === i);
      await this.rpc.call('changeUri', id, 1, old, [url]); if (st.status === 'paused') await this.rpc.call('unpause', id).catch(() => {}); this.keep[id] = { ...(this.keep[id] || {}), source: { ...(this.keep[id]?.source || {}), url } }; this.saveKeep(); this.tick(); return id;
    }
    // (Stopped with an error: added again over the same file, which aria2 continues.)
    const f = st.files?.[0]?.path || ''; const k = this.keep[id] || {};
    const opts = { dir: this.np(st.dir), continue: 'true' }; if (f) opts.out = this.outOf(st); if (k.source?.headers) opts.header = Object.entries(k.source.headers).map(([a, b]) => `${a}: ${b}`);
    const gid = await this.rpc.call('addUri', [url], opts);
    await this.rpc.call('removeDownloadResult', id).catch(() => {});
    this.keep[gid] = { ...k, source: { ...(k.source || {}), url } }; delete this.keep[id]; this.saveKeep(); this.tick(); return gid;
  }
  async pause(id) { await this.rpc.call('pause', id); this.tick(); }
  async resume(id) {
    if (this.handedOver?.(id)) return;
    // (One that stopped with an error cannot be unpaused: added again as it was, under its own id, over its file —
    // engine_core.rs again_options is the twin.)
    const st = await this.rpc.call('tellStatus', id).catch(() => null);
    if (st && ['error', 'removed'].includes(st.status)) await this.again(id, st); else await this.rpc.call('unpause', id);
    this.tick();
  }
  /** The download's file under its folder (engine_core.rs out_under). */
  outOf(st) { const f = st.files[0].path; const r = this.rel(f, this.np(st.dir || '').replace(/[\\/]+$/, '')); return !r || /^[\\/]|:/.test(r) || r.split(/[\\/]/).includes('..') ? path.basename(f) : r; }
  async again(id, st) {
    const k = this.keep[id] || {}; const src = k.source || {}; const had = await this.rpc.call('getOption', id); const f = st.files?.[0];
    const opts = { gid: id, continue: 'true' }; if (st.dir) opts.dir = this.np(st.dir);
    if (f?.path && !st.bittorrent && !f.path.startsWith('[METADATA]')) opts.out = this.outOf(st);
    for (const n of ['split', 'max-connection-per-server', 'select-file', 'bt-prioritize-piece', 'stream-piece-selector']) if (had?.[n]) opts[n] = had[n];
    for (const n of ['header', 'index-out']) { const v = String(had?.[n] || '').split('\n').filter((l) => l.trim()); if (v.length) opts[n] = v; }
    if (k.meta?.noRetry) opts['max-tries'] = '1';
    const magnet = src.magnet && this.dohMagnet ? await this.dohMagnet(src.magnet).catch(() => src.magnet) : src.magnet;
    const link = magnet || src.url || f?.uris?.[0]?.uri || (st.infoHash ? `magnet:?xt=urn:btih:${st.infoHash}` : ''); if (!src.torrent && !link) throw new Error('no source');
    await this.rpc.call('removeDownloadResult', id);
    const add = (o) => src.torrent ? this.rpc.call('addTorrent', src.torrent, [], o) : this.rpc.call('addUri', [link], o);
    // (Refused with what it had: added with its place alone — it is off aria2's list by now, and would be gone.)
    await add(opts).catch((e) => add(Object.fromEntries(Object.entries(opts).filter(([n]) => ['gid', 'dir', 'out', 'continue', 'header'].includes(n)))).catch(() => { throw e; }));
  }
  async remove(id, deleteFiles) {
    const st = await this.rpc.call('tellStatus', id).catch(() => null);
    if (st && ['active', 'waiting', 'paused'].includes(st.status)) await this.rpc.call('forceRemove', id).catch(() => {});
    await this.rpc.call('removeDownloadResult', id).catch(() => {});
    if (deleteFiles && st) for (const f of st.files || []) { try { const fp = this.np(f.path); if (fp && fs.existsSync(fp)) fs.rmSync(fp, { force: true }); if (fp && fs.existsSync(fp + '.aria2')) fs.rmSync(fp + '.aria2', { force: true }); } catch { /* busy */ } }
    delete this.keep[id]; this.saveKeep(); this.tick();
  }
  async setFiles(id, priorities) { await this.rpc.call('changeOption', id, { 'select-file': priorities.map((p, i) => (p ? i + 1 : 0)).filter(Boolean).join(',') }); this.tick(); }
  async setLimits(l) { await this.rpc.call('changeGlobalOption', { 'max-overall-download-limit': String(l.down || 0), 'max-overall-upload-limit': String(l.up || 0) }); }
  async configure(o) { Object.assign(this.config, o); this.saveConfig(); if (o.net) await this.rpc?.call('changeGlobalOption', { ...netOptions(o.net), ...proxyOptions(o.net.proxy) }).catch(() => {}); if (o.maxConnections) await this.rpc?.call('changeGlobalOption', { 'max-concurrent-downloads': String(Math.max(1, o.maxConnections)) }).catch(() => {}); if (o.seed !== undefined || o.seedRatio !== undefined || o.seedMinutes !== undefined) { const c = this.config; await this.rpc?.call('changeGlobalOption', c.seed ? { 'seed-ratio': c.seedRatio > 0 ? String(c.seedRatio) : '0.0', 'seed-time': c.seedMinutes > 0 ? String(c.seedMinutes) : '525600' } : { 'seed-time': '0' }).catch(() => {}); } }
  async torrentInfo(source) {
    // (0.21 P9: the metadata step's UDP trackers by the DoH chain too.)
    const magnet = source.magnet && this.dohMagnet ? await this.dohMagnet(source.magnet).catch(() => source.magnet) : source.magnet;
    const gid = source.torrent ? await this.rpc.call('addTorrent', source.torrent, [], { pause: 'true' }) : await this.rpc.call('addUri', [magnet], { 'bt-metadata-only': 'true', 'bt-save-metadata': 'false' });
    const until = Date.now() + 60000;
    try {
      for (;;) {
        const st = await this.rpc.call('tellStatus', gid);
        if (st.bittorrent?.info?.name && num(st.totalLength) > 0) { const dir = this.np(st.dir || '').replace(/[\\/]+$/, ''); return { name: st.bittorrent.info.name, infoHash: st.infoHash || '', total: num(st.totalLength), files: (st.files || []).map((f) => ({ index: Number(f.index) - 1, path: this.rel(f.path || '', dir), size: num(f.length) })) }; }
        if (st.status === 'error') throw new Error(st.errorMessage || 'aria2');
        if (Date.now() > until) throw new Error('timeout');
        await new Promise((r) => setTimeout(r, 700));
      }
    } finally { await this.rpc.call('forceRemove', gid).catch(() => {}); await this.rpc.call('removeDownloadResult', gid).catch(() => {}); }
  }
  async fileOf(id, fileIndex) { const st = await this.rpc.call('tellStatus', id); const i = Math.max(0, fileIndex || 0); const k = this.keep[id]; if (i === 0 && k?.renamed && fs.existsSync(k.renamed)) return this.np(k.renamed); const f = (st.files || [])[i]; return this.np(f ? f.path : st.dir); }
  /** A finished download renamed on disk (its extension included) and in the list. */
  async rename(id, name) {
    const nm = String(name).replace(/[\\/:*?"<>|\0]/g, '_').trim(); if (!nm || nm === '.' || nm === '..') throw new Error('badName');
    const st = await this.rpc.call('tellStatus', id); if (st.status !== 'complete') throw new Error('notDone');
    const k = this.keep[id] || {}; const cur = this.np((k.renamed && fs.existsSync(k.renamed)) ? k.renamed : (st.files || [])[0]?.path);
    if (!cur || !fs.existsSync(cur)) { k.name = nm; this.keep[id] = k; this.saveKeep(); this.tick(); return nm; }
    if (st.bittorrent && (st.files || []).length > 1) { const dir = path.dirname(cur); const top = path.join(this.np(st.dir), this.rel(st.files[0].path, this.np(st.dir).replace(/[\\/]+$/, '')).split(/[\\/]/)[0]); const to = path.join(path.dirname(top), nm); if (fs.existsSync(to)) throw new Error('exists'); fs.renameSync(top, to); void dir; k.name = nm; this.keep[id] = k; this.saveKeep(); this.tick(); return nm; }
    const to = path.join(path.dirname(cur), nm); if (fs.existsSync(to) && to !== cur) throw new Error('exists'); fs.renameSync(cur, to); k.renamed = this.np(to); k.name = nm; this.keep[id] = k; this.saveKeep(); this.tick(); return nm;
  }
  onTasks(fn) { this.subs.add(fn); this.tick(); return () => this.subs.delete(fn); }
  tick() { clearTimeout(this.timer); this.timer = setTimeout(() => this.loop(), 50); }
  async loop() {
    clearTimeout(this.timer);
    if (!this.available) return;
    try { const tasks = await this.list(); for (const fn of this.subs) fn(tasks); const moving = tasks.some((t) => ['downloading', 'metadata', 'seeding', 'queued'].includes(t.state)); this.timer = setTimeout(() => this.loop(), moving ? 700 : 4000); }
    catch { this.timer = setTimeout(() => this.loop(), 4000); }
  }
}
/** Prism's connection settings as aria2 options: the name given to servers, tries, how long to wait, a proxy,
 *  what to do with a file already there. */
// (0.21 P9: while DNS over HTTPS is on, aria2 is pointed at the DoH chain's small proxy — desktop/dohchain.cjs — for
// http and https (kt-core engine_core proxy_options is the twin), unless the user set a proxy of their own, which then
// finds the sites. FTP keeps all-proxy: the DoH proxy does not carry FTP.)
let dohProxy = null;   // { address, user, password } | null
function proxyOptions(userProxy) {
  const u = String(userProxy || '').trim(); const [addr, user, pass] = u ? [u, '', ''] : dohProxy ? [dohProxy.address, dohProxy.user, dohProxy.password] : ['', '', ''];
  const o = {}; for (const k of ['http', 'https']) { o[`${k}-proxy`] = addr; o[`${k}-proxy-user`] = user; o[`${k}-proxy-passwd`] = pass; } return o;
}
function setDohProxy(p, eng) { dohProxy = p ? { address: p.address, user: p.user, password: p.password } : null; if (eng?.rpc) void eng.rpc.call('changeGlobalOption', proxyOptions(eng.config.net?.proxy)).catch(() => {}); }
/** aria2's config file: «key=value» lines (a value with a line break left out). */
function confText(o) { return Object.entries(o).filter(([k, v]) => !/[\r\n]/.test(String(v)) && !k.includes('=')).map(([k, v]) => `${k}=${v}\n`).join(''); }
/** Linux's certificate authorities for the static aria2 (engine_core ca_bundle's twin); none elsewhere. */
function caBundle(exists = fs.existsSync, linux = process.platform === 'linux') { if (!linux) return null; return ['/etc/ssl/certs/ca-certificates.crt', '/etc/pki/tls/certs/ca-bundle.crt', '/etc/ssl/ca-bundle.pem', '/etc/pki/ca-trust/extracted/pem/tls-ca-bundle.pem', '/etc/ssl/cert.pem'].find((p) => exists(p)) || null; }
function netOptions(n) {
  n = n || {}; const o = {};
  o['user-agent'] = String(n.ua || '').trim() || 'KurokawaTools/0.1 aria2';
  o['max-tries'] = String(Math.max(0, Math.min(30, Number(n.retries ?? 5))));
  const t = Math.max(5, Math.min(600, Number(n.timeout ?? 60))); o.timeout = String(t); o['connect-timeout'] = String(Math.min(30, t));
  o['all-proxy'] = String(n.proxy || '').trim();
  const c = n.conflict || 'rename'; o['auto-file-renaming'] = c === 'rename' ? 'true' : 'false'; o['allow-overwrite'] = c === 'overwrite' ? 'true' : 'false';
  return o;
}
module.exports = { Aria2Engine, netOptions, setDohProxy, proxyOptions, confText, caBundle };
