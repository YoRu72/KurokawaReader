// Casting to a television: the shared engine (core/kt-core/src/cast, std-only Rust) against two televisions that are not
// there (tests/support/faketv.cjs) — a DLNA one found by SSDP and driven by SOAP, a Chromecast found by mDNS and driven
// by CASTV2 over TLS. Each really fetches the video and its subtitle from the engine's address, which hands on this
// app's own relay (a fake one here). Checked: finding, starting where it was left, pause, play, seek, volume, the
// subtitle on and off, an HLS playlist, the video's end and the next one on the same casting, a format refused, a
// television switched off, a stop — and that the address serves nothing else and is closed at the end.
// Needs rustc (skipped without it on a computer, a failure on GitHub) and openssl. Plain node. No real television is or could be tested here.
'use strict';
const assert = require('node:assert/strict');
const net = require('node:net');
const tls = require('node:tls');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const { execFileSync, spawn } = require('node:child_process');
const fake = require('./support/faketv.cjs');

const CORE = path.join(__dirname, '..', 'core/kt-core/stdroots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0; const ok = (what) => { n++; console.log(`ok ${n} - ${what}`); };

/** The engine as a program: a JSON line in, one out. */
function engine(bin) {
  const p = spawn(bin, [], { stdio: ['pipe', 'pipe', 'inherit'] }); const wait = [];
  readline.createInterface({ input: p.stdout }).on('line', (l) => wait.shift()?.(JSON.parse(l)));
  const call = (m, a = {}) => new Promise((yes, no) => { wait.push((j) => ('e' in j ? no(new Error(j.e)) : yes(j.r))); p.stdin.write(`${JSON.stringify({ m, a })}\n`); });
  const until = async (what, f, ms = 20000) => { const end = Date.now() + ms; for (;;) { const s = await call('cast.status'); if (f(s)) return s; if (Date.now() > end) throw new Error(`never ${what}: ${JSON.stringify(s)}`); await sleep(60); } };
  return { call, until, end: () => p.stdin.end() };
}
/** The phone's KtCastTls, in node: «key address port», then «+» and the clear bytes. */
async function tunnel(key) {
  const s = net.createServer((c) => { c.on('error', () => {}); c.once('data', (d) => { const [k, h, p] = d.toString().trim().split(' '); if (k !== key) return c.destroy(); const t = tls.connect({ host: h, port: +p, rejectUnauthorized: false }, () => { c.write('+'); c.pipe(t); t.pipe(c); }); t.on('error', () => c.destroy()); t.on('close', () => c.destroy()); c.on('close', () => t.destroy()); }); });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); return { port: s.address().port, off: () => s.close() };
}

(async () => {
  try { execFileSync('rustc', ['--version'], { stdio: 'ignore' }); } catch { if (process.env.CI) throw new Error('no rustc on this machine: the casting engine was not tested'); console.log('skip castengine (no rustc here): cargo test cast:: in core/kt-core'); return; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-cast-'));
  const build = (f, out, more = []) => { const b = process.env[`KT_CAST_${out.toUpperCase()}`]; if (b) return b; const p = path.join(dir, out); execFileSync('rustc', ['--edition', '2021', '-A', 'dead_code', ...more, path.join(CORE, f), '-o', p], { stdio: ['ignore', 'ignore', 'inherit'] }); return p; };
  execFileSync(build('cast.rs', 'units', ['--test']), [], { stdio: ['ignore', 'pipe', 'inherit'] }); ok('the engine\'s own tests');
  const bin = build('cast_cli.rs', 'cli');

  const lan = Object.values(os.networkInterfaces()).flat().find((x) => x && x.family === 'IPv4' && !x.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(x.address))?.address;
  const tv = await fake.dlna({ name: 'Living Room & Kitchen', playLate: 2 });
  const cc = await fake.chromecast({ name: 'غرفة النوم' });
  const file = Buffer.from(Array.from({ length: 5000 }, (_, i) => i % 251)); const rl = await fake.relay(file);
  const key = 'k'.repeat(32); const tn = await tunnel(key);
  const e = engine(bin);
  const find = async (a) => { await e.call('cast.find', { again: true, ms: 2500, ...a }); for (;;) { const r = await e.call('cast.find'); if (!r.searching) return r.devices; await sleep(80); } };
  const vtt = 'WEBVTT\n\n00:01.000 --> 00:02.000\nمرحبا\n', srt = '1\n00:00:01,000 --> 00:00:02,000\nمرحبا\n';
  const ask = (device, more = {}) => ({ device, url: rl.at('ep1.mkv'), name: 'Show & Co 01.mkv', mime: 'video/x-matroska', title: 'Show & Co', line: 'Episode 1', dur: 1440, start: 0, sub: 0, subs: [{ name: 'العربية', lang: 'ar', vtt, srt }], tag: '{"k":"ep1"}', ...more });
  try {
    await e.call('cast.tls', { port: tn.port, key });
    let list = await find({ ssdp: [tv.ssdp], mdns: [cc.mdns] });
    const d = list.find((x) => x.kind === 'dlna' && x.name === 'Living Room & Kitchen'), c = list.find((x) => x.kind === 'chromecast');
    // (Both fakes are on one address; the engine takes such a pair for one television and shows its Chromecast half.)
    assert.ok(c && c.name === 'غرفة النوم' && c.port === cc.port, JSON.stringify(list)); assert.ok(!d); ok('a Chromecast found by mDNS; one machine answering twice is shown once');
    list = await find({ ssdp: [tv.ssdp] }); const dl = list.find((x) => x.kind === 'dlna'); assert.equal(dl?.name, 'Living Room & Kitchen'); assert.ok(dl.av.endsWith('/av') && dl.rc.endsWith('/rc')); assert.ok(!list.some((x) => x.kind === 'chromecast'), 'what does not answer is dropped'); ok('a DLNA television found by SSDP and described');
    if (lan) { let g; try { g = await fake.dlna({ name: 'By multicast', host: lan, udn: 'uuid:multi', multicast: lan }); } catch (x) { console.log(`skip multicast: ${x.message}`); } if (g) { list = await find({ ifs: [lan] }); g.off(); assert.ok(list.some((x) => x.name === 'By multicast'), JSON.stringify(list)); ok('and by a real multicast question on this computer\'s own network'); } } else console.log('skip multicast (no home-network address on this machine)');

    /* ---------- DLNA ---------- */
    await e.call('cast.load', ask(dl, { start: 90 }));
    let s = await e.until('playing', (x) => x.state === 'playing'); assert.ok(s.pos >= 88 && s.pos < 110, `pos ${s.pos}`);
    assert.equal(tv.fetched[0].status, 206); assert.deepEqual(tv.fetched[0].body, file.subarray(0, 100)); assert.equal(tv.fetched[0].headers['content-type'], 'video/x-matroska'); assert.match(tv.fetched[0].headers['contentfeatures.dlna.org'], /DLNA\.ORG_OP=01/); assert.match(tv.fetched[0].headers['captioninfo.sec'], /\/s\/0\.srt$/);
    assert.equal(tv.sub, srt); assert.match(tv.meta, /Show &amp; Co - Episode 1/); assert.ok(!tv.uri.includes('/r/tok')); ok('DLNA: plays from where it was left, with ranges and the subtitle, after two «not now»');
    await e.call('cast.pause'); await e.until('paused', (x) => x.state === 'paused'); assert.equal(tv.state, 'PAUSED_PLAYBACK');
    await e.call('cast.play'); await e.until('playing again', (x) => x.state === 'playing');
    await e.call('cast.seek', { to: 600 }); await e.until('at ten minutes', (x) => x.pos >= 600 && x.pos < 620); await sleep(1500); s = await e.call('cast.status'); assert.ok(s.pos >= 600 && s.pos < 620, `pos ${s.pos}`);
    await e.call('cast.volume', { to: 0.35 }); await e.until('the volume', (x) => x.volume === 0.35); assert.equal(tv.vol, 35); ok('DLNA: pause, play, seek, volume');
    await e.call('cast.sub', { i: -1 }); s = await e.until('no subtitle', (x) => x.sub === -1 && x.state === 'playing'); assert.ok(!tv.meta.includes('.srt')); assert.equal(tv.fetched.at(-1).headers['captioninfo.sec'], undefined, 'a Samsung is told of none'); assert.ok(s.pos >= 598, `pos ${s.pos}`); ok('DLNA: the subtitle off, from the same place');
    const two = [{ name: 'العربية', lang: 'ar', vtt, srt }, { name: 'English', lang: 'en', vtt, srt: srt.replace('مرحبا', 'Hello') }]; await e.call('cast.load', ask(dl, { subs: two, sub: 1, start: 600, tag: 'subs' })); await e.until('with the second subtitle', (x) => x.state === 'playing' && x.tag === 'subs' && x.sub === 1); assert.match(tv.sub, /Hello/); assert.match(tv.fetched.at(-1).headers['captioninfo.sec'], /\/s\/1\.srt$/); ok('DLNA: the subtitle chosen is the one shown, not the first of the list');
    const u1 = tv.uri; await e.call('cast.seek', { to: 1435 }); await e.until('near the end', (x) => x.pos >= 1435); await sleep(1100); tv.finish(); s = await e.until('ended', (x) => x.state === 'ended'); assert.equal(s.open, true); assert.equal((await fake.get(u1)).status, 404);
    await e.call('cast.load', ask(dl, { url: rl.at('ep2.mkv'), line: 'Episode 2', tag: 'two' })); s = await e.until('the next', (x) => x.state === 'playing' && x.tag === 'two'); assert.notEqual(tv.uri, u1); assert.equal(new URL(tv.uri).port, new URL(u1).port); ok('DLNA: the end is told, and the next episode plays on the same casting');
    const u2 = tv.uri; for (const bad of [u2.replace(/\/[0-9a-f]{32}\//, `/${'0'.repeat(32)}/`), u2.replace('/v/', '/u/')]) assert.ok((await fake.get(bad)).status >= 403, bad);
    s = await e.call('cast.stop'); assert.equal(s.open, false); assert.equal(tv.state, 'STOPPED'); await sleep(150); await assert.rejects(fake.get(u2)); ok('DLNA: stopped, and the address is closed');
    tv.refuse = 714; await e.call('cast.load', ask(dl)); s = await e.until('refused', (x) => x.state === 'error'); assert.ok(s.error === 'unreached' || s.error === 'refused', s.error); tv.refuse = 0;
    await e.call('cast.load', ask(dl, { start: 33 })); await e.until('after a refusal', (x) => x.state === 'playing'); await sleep(1100); const at = (await e.call('cast.status')).pos; tv.off(); s = await e.until('lost', (x) => x.state === 'error'); assert.equal(s.error, 'lost'); assert.ok(s.pos >= at - 1); await e.call('cast.stop'); ok('DLNA: a refusal, and a television switched off, are told apart');

    /* ---------- Chromecast ---------- */
    await e.call('cast.load', ask(c, { start: 120, mime: 'video/mp4' })); s = await e.until('playing', (x) => x.state === 'playing');
    assert.ok(s.pos >= 119 && s.pos < 130, `pos ${s.pos}`); assert.equal(cc.sub, vtt); assert.deepEqual(cc.load.activeTrackIds, [1]); assert.equal(cc.load.media.metadata.title, 'Show & Co'); assert.equal(cc.load.media.metadata.subtitle, 'Episode 1'); assert.equal(cc.fetched[0].headers['access-control-allow-origin'], 'https://www.gstatic.com'); assert.equal((await fake.get(cc.load.media.contentId, { origin: 'https://gstatic.com.example.test' })).headers['access-control-allow-origin'], undefined, 'no other page may read it'); assert.ok(!cc.said.some((x) => /without/.test(x)), cc.said.join()); ok('Chromecast: launched, plays from where it was left, with the subtitle');
    await e.call('cast.pause'); await e.until('paused', (x) => x.state === 'paused'); await sleep(400); assert.equal(cc.media.state, 'PAUSED');
    await e.call('cast.play'); await e.until('playing again', (x) => x.state === 'playing'); await e.call('cast.seek', { to: 700 }); await sleep(2200); s = await e.call('cast.status'); assert.ok(s.pos >= 700 && s.pos < 712, `pos ${s.pos}`);
    await e.call('cast.volume', { to: 0.2 }); await sleep(400); assert.equal(cc.vol, 0.2); await e.call('cast.sub', { i: -1 }); await e.until('no subtitle', (x) => x.sub === -1); await sleep(300); assert.deepEqual(cc.media.tracks, []); await e.call('cast.sub', { i: 0 }); await sleep(400); assert.deepEqual(cc.media.tracks, [1]); assert.equal(cc.said.filter((x) => x === 'LOAD').length, 1); ok('Chromecast: pause, play, seek, volume, the subtitle off and on without loading again');
    cc.finish(); await e.until('ended', (x) => x.state === 'ended');
    await e.call('cast.load', ask(c, { url: rl.at('list.m3u8'), mime: 'application/vnd.apple.mpegurl', name: 'x.m3u8', tag: 'hls', subs: [], sub: -1 })); await e.until('the playlist', (x) => x.state === 'playing' && x.tag === 'hls');
    const lst = cc.fetched.at(-1).body.toString(); const part = lst.split('\n').find((l) => l.startsWith('http')); assert.ok(!lst.includes('/r/tok') && part.endsWith('/u/0'), lst); assert.equal((await fake.get(part)).body.toString(), 'segment'); assert.equal(cc.said.filter((x) => x === 'LAUNCH').length, 1); ok('Chromecast: the end, then an HLS episode on the same casting, its parts served by number');
    await sleep(6000); assert.ok(cc.pings > 0 && cc.pongs > 0); assert.equal((await e.call('cast.status')).state, 'playing'); ok('Chromecast: PING answered and asked');
    cc.quit(); await e.until('stopped there', (x) => x.state === 'stopped' && !x.open, 8000); await e.call('cast.stop');
    cc.refuse = true; await e.call('cast.load', ask(c)); s = await e.until('refused', (x) => x.state === 'error'); assert.equal(s.error, 'refused'); cc.refuse = false; ok('Chromecast: closed from the television, and a format refused');
    await e.call('cast.load', ask(c)); await e.until('a second try', (x) => x.state === 'playing'); await e.call('cast.seek', { to: 300 }); await sleep(600); const cn = cc.conns, la = cc.said.filter((x) => x === 'LAUNCH').length; cc.drop(); s = await e.until('joined again by itself', (x) => cc.conns > cn && x.state === 'playing'); assert.ok(s.pos >= 299 && s.pos < 320, `pos ${s.pos}`); assert.equal(cc.said.filter((x) => x === 'LAUNCH').length, la);
    cc.hangUp = 2500; const c2 = cc.conns; await e.call('cast.load', ask(c, { url: rl.at('slow.mkv'), tag: 'slow' })); await e.until('a slow one', (x) => (assert.notEqual(x.state, 'error', x.error), x.state === 'playing' && x.tag === 'slow')); assert.ok(cc.conns > c2); cc.hangUp = 0; ok('Chromecast: hung up while a slow video was waited for, it is called again');
    s = await e.call('cast.stop'); assert.equal(s.open, false); await sleep(300); assert.equal(cc.app, null); ok('Chromecast: a dropped connection is opened again; stopped, the receiver closes');
    await e.call('cast.load', ask(c)); await e.until('one more', (x) => x.state === 'playing'); cc.off(); s = await e.until('lost', (x) => x.state === 'error', 40000); assert.equal(s.error, 'lost'); await e.call('cast.stop'); ok('Chromecast: one switched off is told');
  } finally { e.end(); tv.off(); cc.off(); rl.off(); tn.off(); fs.rmSync(dir, { recursive: true, force: true }); }
  console.log(`castengine: ${n} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });
