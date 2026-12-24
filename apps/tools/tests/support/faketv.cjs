// Televisions that are not there, for the casting tests (no real one can be reached from a test):
//  - dlna(): a UPnP MediaRenderer — found by SSDP (its own unicast port, and the real multicast group when a network
//    card is there), described over HTTP, driven by SOAP; it really fetches the video it is given, with a range, and
//    the subtitle named in the description of the video;
//  - chromecast(): a Google Cast receiver — found by mDNS (its own unicast port), CASTV2 over TLS with a certificate of
//    its own making; it launches the media receiver, fetches the video and the subtitle, answers PING, and hangs up on
//    a sender that stops asking after it.
// Both keep `said` (the commands that came), and take finish() (the video's end) and off().
'use strict';
const http = require('node:http');
const tls = require('node:tls');
const dgram = require('node:dgram');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const un = (s) => String(s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const tag = (x, n) => { const m = new RegExp(`<(?:\\w+:)?${n}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${n}>`).exec(x); return m ? un(m[1]) : ''; };
const hms = (s) => `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(Math.floor(s) % 60).padStart(2, '0')}`;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

function get(url, headers) {
  return new Promise((ok, no) => { http.get(url, { headers }, (r) => { const b = []; r.on('data', (d) => b.push(d)); r.on('end', () => ok({ status: r.statusCode, headers: r.headers, body: Buffer.concat(b) })); }).on('error', no); });
}
class Clock {
  constructor() { this.p = 0; this.at = 0; }
  get now() { return this.p + (this.at ? (Date.now() - this.at) / 1000 : 0); }
  go() { if (!this.at) this.at = Date.now(); }
  halt() { this.p = this.now; this.at = 0; }
  to(s) { const on = !!this.at; this.p = s; this.at = on ? Date.now() : 0; }
}

async function dlna(o = {}) {
  const tv = { said: [], fetched: [], state: 'NO_MEDIA_PRESENT', uri: '', meta: '', vol: 20, clock: new Clock(), dur: o.dur || 1440, refuse: o.refuse || 0, playLate: o.playLate || 0, name: o.name || 'Living Room TV' };
  const udn = o.udn || 'uuid:fake-dlna-1';
  const srv = http.createServer((q, r) => {
    if (q.method === 'GET') {
      r.setHeader('Content-Type', 'text/xml');
      // (Chunked, as several televisions send it.)
      r.write(`<?xml version="1.0"?><root xmlns="urn:schemas-upnp-org:device-1-0"><device><deviceType>urn:schemas-upnp-org:device:MediaRenderer:1</deviceType><friendlyName>${esc(tv.name)}</friendlyName><manufacturer>${o.maker || 'Fake'}</manufacturer><modelName>F-1</modelName><UDN>${udn}</UDN><serviceList>`);
      r.end('<service><serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType><controlURL>/rc</controlURL></service><service><serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType><controlURL>av</controlURL></service></serviceList></device></root>');
      return;
    }
    let b = ''; q.on('data', (d) => { b += d; }); q.on('end', async () => {
      const act = String(q.headers.soapaction || '').replace(/"/g, '').split('#')[1];
      if (!act.startsWith('Get')) tv.said.push(act);
      const fault = (n) => { r.statusCode = 500; r.end(`<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><s:Fault><detail><UPnPError><errorCode>${n}</errorCode></UPnPError></detail></s:Fault></s:Body></s:Envelope>`); };
      const say = (x = '') => r.end(`<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:${act}Response>${x}</u:${act}Response></s:Body></s:Envelope>`);
      switch (act) {
        case 'SetAVTransportURI': {
          tv.uri = tag(b, 'CurrentURI'); tv.meta = tag(b, 'CurrentURIMetaData');
          if (tv.refuse) return fault(tv.refuse);
          tv.state = 'STOPPED'; tv.clock = new Clock(); return say();
        }
        case 'Play': {
          if (tv.playLate-- > 0) return fault(701);
          if (tv.state !== 'PAUSED_PLAYBACK') {
            tv.state = 'TRANSITIONING'; say();
            try {
              const a = await get(tv.uri, { Range: 'bytes=0-99', 'transferMode.dlna.org': 'Streaming', 'getCaptionInfo.sec': '1' }); tv.fetched.push(a);
              const sub = tag(tv.meta, 'CaptionInfoEx'); if (sub) tv.sub = (await get(sub)).body.toString('utf8');
              if (a.status >= 400) { tv.state = 'STOPPED'; return; }
            } catch { tv.state = 'STOPPED'; return; }
            tv.state = 'PLAYING'; tv.clock.go(); return;
          }
          tv.state = 'PLAYING'; tv.clock.go(); return say();
        }
        case 'Pause': tv.clock.halt(); tv.state = 'PAUSED_PLAYBACK'; return say();
        case 'Stop': tv.clock.halt(); tv.state = 'STOPPED'; return say();
        case 'Seek': { if (tv.state !== 'PLAYING' && tv.state !== 'PAUSED_PLAYBACK') return fault(701); const p = tag(b, 'Target').split(':').map(Number); tv.clock.to(p[0] * 3600 + p[1] * 60 + p[2]); return say(); }
        case 'SetVolume': tv.vol = Number(tag(b, 'DesiredVolume')); return say();
        case 'GetVolume': return say(`<CurrentVolume>${tv.vol}</CurrentVolume>`);
        case 'GetTransportInfo': return say(`<CurrentTransportState>${tv.state}</CurrentTransportState>`);
        case 'GetPositionInfo': return say(`<Track>1</Track><TrackDuration>${hms(tv.dur)}</TrackDuration><TrackURI>${esc(tv.uri)}</TrackURI><RelTime>${hms(tv.clock.now)}</RelTime>`);
        default: return say();
      }
    });
  });
  const host = o.host || '127.0.0.1';
  await new Promise((ok) => srv.listen(0, host, ok));
  const port = srv.address().port;
  const socks = [];
  const answer = (s) => s.on('message', (m, from) => {
    const st = /^ST:\s*(.+)$/im.exec(m.toString()); if (!st || !m.toString().startsWith('M-SEARCH')) return;
    if (!/MediaRenderer:1|ssdp:all/.test(st[1])) return;
    s.send(`HTTP/1.1 200 OK\r\nCACHE-CONTROL: max-age=1800\r\nEXT:\r\nLOCATION: http://${host}:${port}/desc.xml\r\nST: ${st[1].trim()}\r\nUSN: ${udn}::urn:schemas-upnp-org:device:MediaRenderer:1\r\n\r\n`, from.port, from.address);
  });
  const one = dgram.createSocket('udp4'); answer(one); await new Promise((ok) => one.bind(0, '127.0.0.1', ok)); socks.push(one);
  if (o.multicast) { const g = dgram.createSocket({ type: 'udp4', reuseAddr: true }); answer(g); await new Promise((ok, no) => { g.on('error', no); g.bind(1900, () => { g.addMembership('239.255.255.250', o.multicast); ok(); }); }); socks.push(g); }
  return Object.assign(tv, { port, ssdp: `127.0.0.1:${one.address().port}`, finish() { this.clock.to(this.dur); this.clock.halt(); this.state = 'STOPPED'; }, off() { for (const s of socks.splice(0)) s.close(); srv.closeAllConnections(); srv.close(); } });
}

/* ---------- the Cast receiver ---------- */
const vint = (n) => { const o = []; while (n > 127) { o.push((n & 127) | 128); n = Math.floor(n / 128); } o.push(n); return Buffer.from(o); };
const field = (f, s) => { const b = Buffer.from(s); return Buffer.concat([Buffer.from([(f << 3) | 2]), vint(b.length), b]); };
const pack = (from, to, ns, j) => { const b = Buffer.concat([Buffer.from([8, 0]), field(2, from), field(3, to), field(4, ns), Buffer.from([0x28, 0]), field(6, JSON.stringify(j))]); const l = Buffer.alloc(4); l.writeUInt32BE(b.length); return Buffer.concat([l, b]); };
function unpack(b) {
  let i = 0; const m = {}; const int = () => { let n = 0, k = 1; for (;;) { const c = b[i++]; n += (c & 127) * k; if (c < 128) return n; k *= 128; } };
  while (i < b.length) { const k = int(); if ((k & 7) === 0) int(); else { const n = int(); m[{ 2: 'from', 3: 'to', 4: 'ns', 6: 'text' }[k >> 3]] = b.subarray(i, i + n).toString('utf8'); i += n; } }
  return m;
}
const NS = 'urn:x-cast:com.google.cast.';
/** A certificate of its own, as a dongle has. */
function cert() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-faketv-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', path.join(d, 'k'), '-out', path.join(d, 'c'), '-days', '2', '-subj', '/CN=fake-cast'], { stdio: 'pipe' });
  const r = { key: fs.readFileSync(path.join(d, 'k')), cert: fs.readFileSync(path.join(d, 'c')) }; fs.rmSync(d, { recursive: true }); return r;
}

async function chromecast(o = {}) {
  const tv = { said: [], fetched: [], app: null, media: null, vol: 0.5, muted: false, clock: new Clock(), dur: o.dur || 1440, refuse: false, name: o.name || 'Bedroom', pings: 0, pongs: 0, conns: 0, /** Hangs up on a sender silent for this long (ms), as a real one does. */ hangUp: 0 };
  let ids = 0; const socks = new Set();
  const all = (ns, from, j) => { for (const s of socks) if (!s.destroyed) s.write(pack(from, '*', ns, j)); };
  const receiver = (id) => ({ type: 'RECEIVER_STATUS', requestId: id, status: { applications: tv.app ? [tv.app] : [], volume: { level: tv.vol, muted: tv.muted } } });
  const status = (id, more = {}) => ({ type: 'MEDIA_STATUS', requestId: id, status: tv.media ? [{ mediaSessionId: tv.media.id, playerState: tv.media.state, currentTime: tv.clock.now, activeTrackIds: tv.media.tracks, media: { contentId: tv.media.url, duration: tv.dur }, ...more }] : [] });
  const srv = tls.createServer({ ...cert(), minVersion: 'TLSv1.2', maxVersion: 'TLSv1.2' }, (s) => {
    socks.add(s); tv.conns++; let buf = Buffer.alloc(0); const open = new Set();
    let heard = Date.now(); const beat = setInterval(() => (tv.hangUp && Date.now() - heard > tv.hangUp ? s.destroy() : s.write(pack('receiver-0', 'sender-kt', `${NS}tp.heartbeat`, { type: 'PING' }))), 1000);
    s.on('close', () => { socks.delete(s); clearInterval(beat); }); s.on('error', () => {});
    s.on('data', (d) => {
      heard = Date.now(); buf = Buffer.concat([buf, d]);
      while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32BE(0)) { const n = buf.readUInt32BE(0); const m = unpack(buf.subarray(4, 4 + n)); buf = buf.subarray(4 + n); void take(m); }
    });
    const back = (m, j) => s.write(pack(m.to, m.from, m.ns, j));
    async function take(m) {
      const j = JSON.parse(m.text); const ns = m.ns.slice(NS.length);
      if (ns === 'tp.heartbeat') { if (j.type === 'PING') { tv.pings++; back(m, { type: 'PONG' }); } else tv.pongs++; return; }
      if (ns === 'tp.connection') { if (j.type === 'CONNECT') open.add(m.to); else open.delete(m.to); return; }
      if (!open.has(m.to)) { tv.said.push(`${j.type} without CONNECT`); return; }
      if (j.type !== 'GET_STATUS') tv.said.push(j.type);
      if (ns === 'receiver') {
        if (j.type === 'LAUNCH') { tv.app = { appId: j.appId, sessionId: `s${++ids}`, transportId: `web-${ids}`, displayName: 'Default Media Receiver' }; setTimeout(() => all(m.ns, 'receiver-0', receiver(j.requestId)), 150); return; }
        if (j.type === 'STOP') { tv.app = null; tv.media = null; tv.clock.halt(); }
        if (j.type === 'SET_VOLUME') { if (j.volume.level != null) tv.vol = j.volume.level; if (j.volume.muted != null) tv.muted = j.volume.muted; }
        return back(m, receiver(j.requestId));
      }
      if (!tv.app || m.to !== tv.app.transportId) return;
      if (j.type === 'LOAD') {
        if (tv.media) all(m.ns, m.to, status(0, { playerState: 'IDLE', idleReason: 'INTERRUPTED' }));
        let a; try { a = await get(j.media.contentId, { Range: 'bytes=0-99', Origin: 'https://www.gstatic.com' }); } catch { a = { status: 0 }; }
        tv.fetched.push(a); tv.load = j;
        if (tv.refuse || a.status >= 400 || !a.status) return back(m, { type: 'LOAD_FAILED', requestId: j.requestId });
        const on = (j.media.tracks || []).find((t) => j.activeTrackIds.includes(t.trackId)); if (on) tv.sub = (await get(on.trackContentId)).body.toString('utf8');
        tv.media = { id: ++ids, state: 'BUFFERING', url: j.media.contentId, tracks: j.activeTrackIds }; tv.clock = new Clock(); tv.clock.to(j.currentTime || 0);
        back(m, status(j.requestId)); const mine = tv.media;
        setTimeout(() => { if (tv.media !== mine) return; tv.media.state = 'PLAYING'; tv.clock.go(); all(m.ns, m.to, status(0)); }, 200); return;
      }
      if (!tv.media || (j.mediaSessionId !== undefined && j.mediaSessionId !== tv.media.id)) return back(m, j.type === 'GET_STATUS' ? status(j.requestId) : { type: 'INVALID_REQUEST', requestId: j.requestId });
      if (j.type === 'PLAY') { tv.media.state = 'PLAYING'; tv.clock.go(); }
      if (j.type === 'PAUSE') { tv.media.state = 'PAUSED'; tv.clock.halt(); }
      if (j.type === 'SEEK') tv.clock.to(j.currentTime);
      if (j.type === 'EDIT_TRACKS_INFO') tv.media.tracks = j.activeTrackIds;
      if (j.type === 'STOP') { const x = status(j.requestId, { playerState: 'IDLE', idleReason: 'CANCELLED' }); tv.media = null; tv.clock.halt(); return back(m, x); }
      back(m, status(j.requestId));
    }
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); const port = srv.address().port;
  // mDNS: PTR with the instance's TXT, SRV and A beside it.
  const label = (n) => Buffer.concat([...n.split('.').map((l) => Buffer.concat([Buffer.from([Buffer.byteLength(l)]), Buffer.from(l)])), Buffer.from([0])]);
  const rr = (name, type, data) => { const h = Buffer.alloc(10); h.writeUInt16BE(type, 0); h.writeUInt16BE(1, 2); h.writeUInt32BE(120, 4); h.writeUInt16BE(data.length, 8); return Buffer.concat([label(name), h, data]); };
  const inst = 'Fake-cast._googlecast._tcp.local';
  const dns = dgram.createSocket('udp4');
  dns.on('message', (m, from) => {
    if (!m.includes('_googlecast')) return;
    const srvd = Buffer.alloc(6); srvd.writeUInt16BE(port, 4); const txt = Buffer.concat([`id=${o.id || 'cc1'}`, `fn=${tv.name}`, 'md=Chromecast', 'ca=4101'].map((t) => Buffer.concat([Buffer.from([Buffer.byteLength(t)]), Buffer.from(t)])));
    const h = Buffer.alloc(12); h.writeUInt16BE(0x8400, 2); h.writeUInt16BE(1, 6); h.writeUInt16BE(3, 10);
    dns.send(Buffer.concat([h, rr('_googlecast._tcp.local', 12, label(inst)), rr(inst, 16, txt), rr(inst, 33, Buffer.concat([srvd, label('fake.local')])), rr('fake.local', 1, Buffer.from([127, 0, 0, 1]))]), from.port, from.address);
  });
  await new Promise((ok) => dns.bind(0, '127.0.0.1', ok));
  return Object.assign(tv, {
    port, mdns: `127.0.0.1:${dns.address().port}`,
    finish() { this.clock.halt(); const x = status(0, { playerState: 'IDLE', idleReason: 'FINISHED' }); this.media = null; all(`${NS}media`, this.app.transportId, x); },
    /** Closed with the television's remote. */
    quit() { this.app = null; this.media = null; this.clock.halt(); all(`${NS}receiver`, 'receiver-0', receiver(0)); },
    drop() { for (const s of socks) s.destroy(); },
    off() { try { dns.close(); } catch { return; /* off already */ } for (const s of socks) s.destroy(); srv.close(); },
  });
}

/** The app's own loopback relay, as small as the engine needs: one file with ranges, and one HLS playlist of its parts. */
async function relay(file = Buffer.alloc(4096, 'x')) {
  const seen = [];
  const s = http.createServer(async (q, r) => {
    if (q.url.endsWith('/slow.mkv')) await new Promise((ok) => setTimeout(ok, 5000));   // (a torrent's first bytes)
    seen.push(`${q.method} ${q.url} ${q.headers.range || ''}`.trim()); const at = `http://127.0.0.1:${s.address().port}/r/tok`;
    if (q.url === '/r/tok/v/list.m3u8') { r.setHeader('Content-Type', 'application/vnd.apple.mpegurl'); return r.end(`#EXTM3U\n#EXTINF:6,\n${at}/u/0\n#EXT-X-ENDLIST\n`); }
    if (q.url === '/r/tok/u/0') { r.setHeader('Content-Type', 'video/mp2t'); return r.end('segment'); }
    if (!q.url.startsWith('/r/tok/v/')) { r.statusCode = 404; return r.end(); }
    const m = /^bytes=(\d+)-(\d*)$/.exec(q.headers.range || ''); const from = m ? +m[1] : 0, to = m && m[2] ? Math.min(+m[2], file.length - 1) : file.length - 1;
    r.writeHead(m ? 206 : 200, { 'Content-Type': 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Content-Length': to - from + 1, ...(m ? { 'Content-Range': `bytes ${from}-${to}/${file.length}` } : {}) }); r.end(q.method === 'HEAD' ? undefined : file.subarray(from, to + 1));
  });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  return { seen, at: (n) => `http://127.0.0.1:${s.address().port}/r/tok/v/${n}`, off: () => { s.closeAllConnections(); s.close(); } };
}

module.exports = { dlna, chromecast, relay, get, cert };
