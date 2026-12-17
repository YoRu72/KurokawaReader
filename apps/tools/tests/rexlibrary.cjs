// The Videos page's lists and links, the settings search's ranking, the Jellyfin cast target's rules and Material You's
// colour, in node with made-up names and addresses only (no site is contacted):
//   · util/fuzzy.ts: exact > start > word > piece; an abbreviation («hwdec») and a typo («subtile») still found;
//   · video/m3u.ts: #EXTINF titles, lengths, tvg-logo and group-title; a relative address resolved; an HLS stream refused;
//   · video/playlists.ts: made, renamed, items added once, dragged into order, removed, deleted and given back; Resume
//     from the item played last; an M3U list refreshed; Recently added and Most played; the recent links (twenty,
//     newest first, once each) and which addresses mpv can be given;
//   · player/prefs.ts remember: a play counted when a video is taken up again, not at each save of its place;
//   · video/netView.ts: network folders sorted by name / date / size either way, folders first, dot-files hidden;
//   · video/jellyfinRemote.ts: Play / Playstate / GeneralCommand messages → the player's commands; the socket's address;
//   · theme/materialYou.ts: a wallpaper colour in the yellow-orange band moved out of it, others kept.
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 400)); if (c) passes++; else fails++; };
class Mem { constructor() { this.m = new Map(); } get length() { return this.m.size; } key(i) { return [...this.m.keys()][i] ?? null; } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } clear() { this.m.clear(); } }
globalThis.localStorage = new Mem(); globalThis.sessionStorage = new Mem();
const STUBS = {
  settings: 'let s = { accent: "graphite", accentCustom: "#7fb8ff" }; export const getSettings = () => s; export const updateSettings = (o) => { s = { ...s, ...o }; };',
  native: 'export const ktPlugin = () => globalThis.__plug ?? null; export const nativePlatform = () => "android";',
  profiles: 'export const keyFor = (b) => b; export const activeProfile = () => ({ id: "p1" }); export const pk = (b) => b;',
};
const load = async (f) => {
  const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent',
    plugins: [{ name: 'stub', setup(b) {
      // (What only the live part loads — the player, the remote, the network — left out: never called here.)
      b.onResolve({ filter: /(remote\/host|remote\/commands|views\/player|\.\.\/http|ui\/dom|\.\.\/i18n|\.\/mediaServer)$/ }, (a) => ({ path: a.path, external: true }));
      b.onResolve({ filter: /^\.\.?\/(\.\.\/)?(settings|native|library\/profiles)$/ }, (a) => ({ path: a.path.endsWith('profiles') ? 'profiles' : a.path.endsWith('native') ? 'native' : 'settings', namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path], loader: 'js' }));
    } }] });
  const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports;
};

(async () => {
  /* ---------- the settings search ---------- */
  const F = await load('util/fuzzy.ts');
  ok('fuzzy: the same words score highest', F.fuzzyScore('subtitles', 'subtitles') === 1000);
  ok('fuzzy: the start beats a word inside', F.fuzzyScore('sub', 'subtitle size') > F.fuzzyScore('sub', 'second subtitle'));
  ok('fuzzy: a whole word beats a piece of one', F.fuzzyScore('speed', 'playback speed') > F.fuzzyScore('speed', 'airspeed meter'));
  ok('fuzzy: «hwdec» finds «hardware decoding» (letters through the words)', F.fuzzyScore('hwdec', 'hardware decoding') > 0, F.fuzzyScore('hwdec', 'hardware decoding'));
  ok('fuzzy: «subtile» finds «subtitles» (a typo)', F.fuzzyScore('subtile', 'subtitles') > 0);
  ok('fuzzy: «volme boost» finds «volume boost» (several words, one typo)', F.fuzzyScore('volme boost', 'volume boost') > 0);
  ok('fuzzy: an unrelated word finds nothing', F.fuzzyScore('zebra', 'hardware decoding') < 0);
  ok('fuzzy: a typo ranks below a real match', F.fuzzyScore('subtile', 'subtitles') < F.fuzzyScore('subtit', 'subtitles'));
  ok('fuzzy: Arabic words match too', F.fuzzyScore('ترجمة', 'حجم الترجمة') > 0);

  /* ---------- M3U ---------- */
  const M = await load('video/m3u.ts');
  const list = '#EXTM3U\n#EXTINF:-1 tvg-logo="https://img.example/a.png" group-title="News",Channel A\nhttps://tv.example/a.m3u8\n#EXTINF:120,Clip B\nclips/b.mp4\n\n#EXTVLCOPT:foo\nhttps://tv.example/c.ts\n';
  const r = M.parseM3u(list, 'https://lists.example/my_tv-list.m3u');
  ok('m3u: three items, the list named from its address', r.ok && r.items.length === 3 && r.name === 'my tv list', r);
  ok('m3u: title, logo and group from #EXTINF', r.items[0].title === 'Channel A' && r.items[0].logo === 'https://img.example/a.png' && r.items[0].group === 'News' && r.items[0].duration === -1);
  ok('m3u: a relative address resolved against the list', r.items[1].url === 'https://lists.example/clips/b.mp4' && r.items[1].duration === 120);
  ok('m3u: no #EXTINF: the title from the address', r.items[2].title === 'c');
  ok('m3u: an HLS stream is not a list', M.parseM3u('#EXTM3U\n#EXT-X-VERSION:3\n#EXTINF:6,\nseg1.ts\n').error === 'hls');
  ok('m3u: empty and no links refused', M.parseM3u('').error === 'empty' && M.parseM3u('#EXTM3U\n#EXTINF:1,x\n').error === 'none');
  ok('m3u: a file\'s name as the name', M.parseM3u('a.mp4', 'Saturday_films.m3u').name === 'Saturday films');

  /* ---------- playlists ---------- */
  const P = await load('video/playlists.ts');
  let changes = 0; P.onPlaylistsChange(() => changes++);
  const p = P.createPlaylist('Watch order', [{ path: '/v/a.mkv', name: 'a', added: 1 }, { path: '/v/a.mkv', name: 'a again', added: 1 }]);
  ok('playlist: made, a video in it once', P.playlists().length === 1 && P.playlistOf(p.id).items.length === 1 && changes > 0);
  ok('playlist: added at the end, one already there not twice', P.addToPlaylist(p.id, [{ path: '/v/b.mkv', name: 'b', added: 2 }, { path: '/v/a.mkv', name: 'a', added: 1 }, { url: 'https://cdn.example/c.mp4', name: 'c', added: 3 }]) === 2 && P.playlistOf(p.id).items.map((x) => x.name).join() === 'a,b,c');
  P.moveItem(p.id, 2, 0); ok('playlist: dragged into order', P.playlistOf(p.id).items.map((x) => x.name).join() === 'c,a,b');
  P.renamePlaylist(p.id, '  Mix  '); ok('playlist: renamed (trimmed); a blank name ignored', P.playlistOf(p.id).name === 'Mix' && (P.renamePlaylist(p.id, '  '), P.playlistOf(p.id).name === 'Mix'));
  P.setCover(p.id, 'data:image/jpeg;base64,AAAA'); ok('playlist: its own picture, and taken off', P.playlistOf(p.id).cover && (P.setCover(p.id, undefined), !P.playlistOf(p.id).cover));
  ok('resume: nothing played → -1', P.resumeIndex(P.playlistOf(p.id), {}) === -1);
  P.markPlayed(p.id, '/v/a.mkv'); ok('resume: the item started from the list', P.resumeIndex(P.playlistOf(p.id), {}) === 1);
  ok('resume: the player went on to the next by itself → that one', P.resumeIndex(P.playlistOf(p.id), { '/v/a.mkv': { at: Date.now() - 1000 }, '/v/b.mkv': { at: Date.now() } }) === 2);
  P.removeFromPlaylist(p.id, '/v/b.mkv'); ok('playlist: an item removed', P.playlistOf(p.id).items.length === 2);
  const kept = P.playlistOf(p.id); P.deletePlaylist(p.id); ok('playlist: deleted', P.playlists().length === 0);
  P.restorePlaylist(kept, 0); ok('playlist: given back (Undo)', P.playlistOf(p.id)?.items.length === 2);
  const m3u = P.createPlaylist('TV', P.fromM3u(r.items), 'm3u', 'https://lists.example/my_tv-list.m3u');
  ok('m3u list: kept with its logos and groups', m3u.kind === 'm3u' && m3u.items[0].logo && m3u.items[0].group === 'News' && m3u.items[1].duration === 120);
  P.refreshM3u(m3u.id, [{ url: 'https://tv.example/z.m3u8', title: 'Z', duration: -1 }]); ok('m3u list: refreshed from its address, its name kept', P.playlistOf(m3u.id).items.map((x) => x.name).join() === 'Z' && P.playlistOf(m3u.id).name === 'TV');
  const vids = [{ path: '/a', mtime: 5 }, { path: '/b', mtime: 9 }, { path: '/c', mtime: 1 }];
  ok('Recently added: newest first', P.recentlyAdded(vids).map((v) => v.path).join() === '/b,/a,/c');
  ok('Most played: most first, never played left out', P.mostPlayed({ '/a': { plays: 2, at: 1 }, '/b': { plays: 7, at: 1 }, '/c': { at: 9 } }).join() === '/b,/a');
  ok('Most played: a download\'s stream and an online episode (no file, no address) left out', P.mostPlayed({ '/a': { plays: 1, at: 1 }, 'stream:/t1/0': { plays: 9, at: 1 }, 'online:123:1:2': { plays: 9, at: 1 }, 'https://x/y.mp4': { plays: 3, at: 1 } }).join() === 'https://x/y.mp4,/a');
  ok('auto lists: both on unless turned off', P.autoOn().recent && P.autoOn().most && (P.setAutoOn({ most: false }), !P.autoOn().most && P.autoOn().recent));
  for (let i = 0; i < 25; i++) P.pushLink(`https://cdn.example/v${i}.mp4`);
  P.pushLink('https://cdn.example/v3.mp4');
  ok('links: twenty kept, the newest first, each once', P.recentLinks().length === 20 && P.recentLinks()[0] === 'https://cdn.example/v3.mp4' && P.recentLinks().filter((x) => x.endsWith('v3.mp4')).length === 1);
  P.removeLink('https://cdn.example/v3.mp4'); ok('links: one removed', !P.recentLinks().includes('https://cdn.example/v3.mp4'));
  P.clearLinks(); ok('links: all cleared', P.recentLinks().length === 0);
  ok('link check: http, https, rtsp, rtmp, srt, udp accepted', ['https://cdn.example/a.m3u8', 'http://192.168.1.5:8080/live', 'rtsp://cam.local:554/stream1', 'rtmp://live.example/app/key', 'srt://10.0.0.2:9000', 'udp://239.0.0.1:1234'].every(P.linkValid));
  ok('link check: words, a page without a scheme, javascript: and spaces refused', !['hello', 'example.com/video', 'javascript:alert(1)', 'https://a b.example', '', 'file:///sdcard/x.mp4'].some(P.linkValid));
  ok('link name: the file, else the host', P.linkName('https://cdn.example/path/Film%20One.mkv?x=1') === 'Film One.mkv' && P.linkName('rtsp://cam.local:554/') === 'cam.local');

  /* ---------- plays counted ---------- */
  const R = await load('player/prefs.ts');
  const memKey = Object.keys(R).includes('remember') ? 'ok' : '';
  R.remember('/v/x.mkv', { pos: 10, duration: 100 }); R.remember('/v/x.mkv', { pos: 20, duration: 100 });
  ok('plays: one play for several saves of its place', memKey && R.memoryOf('/v/x.mkv').plays === 1, R.memoryOf('/v/x.mkv'));
  const all = JSON.parse(localStorage.getItem([...localStorage.m.keys()].find((k) => k.includes('player.memory')) ?? '{}'));
  const k0 = Object.keys(all)[0]; all[k0].at = Date.now() - 2 * 3600_000; localStorage.setItem([...localStorage.m.keys()].find((k) => k.includes('player.memory')), JSON.stringify(all));
  R.remember('/v/x.mkv', { pos: 30 }); ok('plays: taken up again later → two', R.memoryOf('/v/x.mkv').plays === 2);

  /* ---------- network folders ---------- */
  const N = await load('video/netView.ts');
  const xs = [{ name: 'b.mkv', folder: false, size: 5, mtime: 1 }, { name: '.hidden', folder: true }, { name: 'Season 2', folder: true }, { name: 'a10.mp4', folder: false, size: 9, mtime: 3 }, { name: 'a2.mp4', folder: false, size: 1, mtime: 2 }];
  ok('network: by name, folders first, numbers in order, dot-files hidden', N.arrange(xs, { sort: 'name', desc: false, hidden: false }).map((x) => x.name).join() === 'Season 2,a2.mp4,a10.mp4,b.mkv');
  ok('network: by date, newest first', N.arrange(xs, { sort: 'date', desc: true, hidden: false }).map((x) => x.name).join() === 'Season 2,a10.mp4,a2.mp4,b.mkv');
  ok('network: by size, hidden shown', N.arrange(xs, { sort: 'size', desc: false, hidden: true }).map((x) => x.name).join() === '.hidden,Season 2,a2.mp4,b.mkv,a10.mp4');
  N.setNetView({ thumbs: true }); ok('network: the choices kept (pictures off unless chosen)', N.netView().thumbs === true && N.netView().sort === 'name');

  /* ---------- Jellyfin cast target ---------- */
  const J = await load('video/jellyfinRemote.ts');
  const msg = (type, data) => JSON.stringify({ MessageType: type, Data: data });
  const play = J.jfAction(msg('Play', { ItemIds: ['abc123', 'def456'], StartPositionTicks: 6000000000, PlayCommand: 'PlayNow', StartIndex: 1 }));
  ok('jellyfin: Play → the items, from the one asked, at its place', play.kind === 'play' && play.ids.join() === 'abc123,def456' && play.at === 1 && play.startSec === 600 && play.mode === 'PlayNow', play);
  ok('jellyfin: Play with a strange id refused', J.jfAction(msg('Play', { ItemIds: ['../../etc'] })) === null);
  const cmd = (type, data) => J.jfAction(msg(type, data))?.command;
  ok('jellyfin: Pause / Unpause / PlayPause / Stop', cmd('Playstate', { Command: 'Pause' }).action === 'pause' && cmd('Playstate', { Command: 'Unpause' }).action === 'play' && cmd('Playstate', { Command: 'PlayPause' }).action === 'togglePlayback' && cmd('Playstate', { Command: 'Stop' }).action === 'stop');
  ok('jellyfin: Seek → seconds', cmd('Playstate', { Command: 'Seek', SeekPositionTicks: 1234500000 }).positionSec === 123.45);
  ok('jellyfin: Next / Previous', cmd('Playstate', { Command: 'NextTrack' }).action === 'nextEpisode' && cmd('Playstate', { Command: 'PreviousTrack' }).action === 'prevEpisode');
  ok('jellyfin: SetVolume 0–100 → 0–1', cmd('GeneralCommand', { Name: 'SetVolume', Arguments: { Volume: '40' } }).volume === 0.4 && cmd('GeneralCommand', { Name: 'SetVolume', Arguments: { Volume: 250 } }).volume === 1);
  ok('jellyfin: Mute, Unmute, ToggleMute (from the player\'s state)', cmd('GeneralCommand', { Name: 'Mute' }).muted === true && cmd('GeneralCommand', { Name: 'Unmute' }).muted === false && J.jfAction(msg('GeneralCommand', { Name: 'ToggleMute' }), true).command.muted === false);
  ok('jellyfin: a message shown', J.jfAction(msg('GeneralCommand', { Name: 'DisplayMessage', Arguments: { Header: 'Hi', Text: 'There' } })).text === 'Hi — There');
  ok('jellyfin: ForceKeepAlive answered, rubbish and unknown ignored', J.jfAction(msg('ForceKeepAlive')).kind === 'keepAlive' && J.jfAction('{oops') === null && J.jfAction(msg('LibraryChanged', {})) === null);
  ok('jellyfin: the socket\'s address (ws / wss, token and device in the query)', J.socketUrl('https://jf.example/', 'tok en', 'dev1') === 'wss://jf.example/socket?api_key=tok%20en&deviceId=dev1' && J.socketUrl('http://192.168.1.4:8096', 't', 'd').startsWith('ws://192.168.1.4:8096/socket?'));
  ok('jellyfin: track switching offered', J.CAPABILITIES.SupportedCommands.includes('SetAudioStreamIndex') && J.CAPABILITIES.SupportedCommands.includes('SetSubtitleStreamIndex') && J.CAPABILITIES.SupportedCommands.includes('PlayState'));
  const au = J.jfAction(msg('GeneralCommand', { Name: 'SetAudioStreamIndex', Arguments: { Index: '2' } })); const sb = J.jfAction(msg('GeneralCommand', { Name: 'SetSubtitleStreamIndex', Arguments: { Index: -1 } }));
  ok('jellyfin: SetAudioStreamIndex / SetSubtitleStreamIndex (−1 off); a bad index ignored', au.kind === 'audio' && au.index === 2 && sb.kind === 'sub' && sb.index === -1 && J.jfAction(msg('GeneralCommand', { Name: 'SetAudioStreamIndex', Arguments: { Index: 'x' } })) === null, [au, sb]);
  const streams = [{ Type: 'Video', Index: 0 }, { Type: 'Audio', Index: 1, Language: 'jpn' }, { Type: 'Audio', Index: 2, Language: 'eng' }, { Type: 'Subtitle', Index: 3, Language: 'ara', DisplayTitle: 'Arabic - ASS', Title: 'Signs' }];
  ok('jellyfin: an audio stream → its place among the audio tracks', J.trackFor(streams, 'audio', 2) === 1 && J.trackFor(streams, 'audio', 1) === 0 && J.trackFor(streams, 'audio', 3) === undefined);
  const st = J.trackFor(streams, 'sub', 3);
  ok('jellyfin: a subtitle stream → its language and titles; −1 off; unknown none', st.lang === 'ara' && st.titles.join() === 'Arabic - ASS,Signs' && J.trackFor(streams, 'sub', -1) === null && J.trackFor(streams, 'sub', 9) === undefined, st);
  ok('jellyfin: the wait after a drop grows to a minute', J.retryMs(1) === 5000 && J.retryMs(2) === 10000 && J.retryMs(10) === 60000);

  /* ---------- Material You ---------- */
  const Y = await load('theme/materialYou.ts');
  ok('Material You: a blue kept', Y.safeAccent('#3366CC') === '#3366cc');
  const hueOf = (hx) => { const n = parseInt(hx.slice(1), 16); const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (!d) return 0; let hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hh *= 60; return hh < 0 ? hh + 360 : hh; };
  ok('Material You: orange, amber and yellow moved out of the band', ['#ff8800', '#ffbf00', '#ffee22', '#cc7a00'].every((c) => { const hh = hueOf(Y.safeAccent(c)); return hh < 15 || hh > 75; }), ['#ff8800', '#ffbf00', '#ffee22'].map(Y.safeAccent));
  ok('Material You: not a colour → none', Y.safeAccent('blue') === null);
  globalThis.__plug = { systemAccent: async () => ({ color: '#ff9900' }) };
  ok('Material You: on → taken from the phone', (await Y.setMaterialYou(true)) === true);
  globalThis.__plug = { systemAccent: async () => ({ color: null }) };
  ok('Material You: a phone with no colour (before Android 12) → not turned on', (await Y.setMaterialYou(true)) === false && (await Y.materialYouAvailable()) === false);

  console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
