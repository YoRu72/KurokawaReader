// node tests/rexaudioengine.cjs — the audio menu's and mpv's engine options ported from another player, alone (no
// browser; stubs and made-up files only): the channels (all, auto-safe, mono, stereo, left/right swapped) as mpv's
// audio-channels and the swap's pan filter; the phone's boost to 300 % (volume-max = 100 + the boost); the sync
// assistant's count; «Set as default» wired to the delay setting; the added audio and subtitle files kept by place and
// put back (audio-add with the playing one selected); debanding (none, CPU gradfun, GPU with its four strengths);
// Anime4K's sizes (S, M, L, VL) and hdr-toys' tone and gamut; the phone's vo for Vulkan, Anime4K and hdr-toys; the
// phone's mpv.conf lines past the open list set as properties (never a script or input key); input.conf parsed and run
// (set, add, cycle, cycle-values, other commands sent); Lua scripts named, loaded once by text and their bindings run;
// the start options (profile, Vulkan) sent only when set; and the native side: KtMpv takes them, KtPacks unpacks the
// shaders pack, KtPlugin lists the codecs, the overlay ships KtMpvPure, the computer's shell allows audio-add; the
// shaders pack lists the new files with a pinned SHA-256; every new string in the five languages.
const path = require('node:path'); const fs = require('node:fs'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src'); const ROOT = path.join(__dirname, '..');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 600)); if (!c) fails++; };
const ls = {}; globalThis.localStorage = { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } };
globalThis.window = globalThis.window ?? {}; globalThis.document = globalThis.document ?? { documentElement: { classList: { contains: () => false }, lang: 'en' } };
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.woff2': 'empty', '.ttf': 'empty', '.woff': 'empty', '.png': 'empty', '.wasm': 'empty' } }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
/** A made-up mpv: what was set and sent, properties answered from a table. */
const fakeMpv = (props = {}) => { const log = []; return { log, props, set: (k, v) => { log.push(['set', k, String(v)]); props[k] = String(v); }, command: (...a) => log.push(['cmd', ...a]), exec: async (...a) => { log.push(['cmd', ...a]); }, get: async (k) => (k in props ? props[k] : null) }; };

(async () => {
  // ---- channels
  const C = await load('player/audioChannels.ts');
  ok('channels: all → auto (every channel), auto → auto-safe, mono, stereo, swap → stereo', C.mpvChannels('all') === 'auto' && C.mpvChannels('auto') === 'auto-safe' && C.mpvChannels('mono') === 'mono' && C.mpvChannels('stereo') === 'stereo' && C.mpvChannels('swap') === 'stereo');
  ok('channels: an unknown or older value is the safe default', C.mpvChannels('x') === 'auto-safe' && C.mpvChannels(undefined) === 'auto-safe' && C.channelsOf('surround') === 'auto');
  ok('channels: swap is a pan filter, the others none', C.swapFilter('swap') === 'pan=stereo|c0=c1|c1=c0' && C.swapFilter('stereo') === '');
  const A = await load('player/audioPreset.ts');
  ok('swap in the one lavfi graph, a limiter last', A.mpvAudio({ preset: 'normal', volume: 1, swap: true }).af === 'lavfi=[pan=stereo|c0=c1|c1=c0,alimiter=limit=0.97]');
  ok('mono wins over swap (one channel has no sides)', !A.mpvAudio({ preset: 'normal', volume: 1, swap: true, mono: true }).af.includes('pan='));
  // ---- the phone's boost
  ok('the phone\'s volume-max: 100 + the boost, 100…300', A.phoneVolumeMax(100) === 200 && A.phoneVolumeMax(200) === 300 && A.phoneVolumeMax(900) === 300 && A.phoneVolumeMax(-5) === 100 && A.phoneVolumeMax(NaN) === 200 && A.BOOST_MAX_PHONE_MPV === 3);
  const E = await load('player/engine.ts'); const P0 = (await load('player/prefs.ts')).DEFAULT_PREFS;
  const ex = E.mpvExtra({ ...P0, volumeBoost: 200, audioChannels: 'all' });
  ok('the phone\'s open: volume-max 300 at a boost of 200, every channel asked', ex['volume-max'] === '300' && ex['audio-channels'] === 'auto', ex);
  ok('the phone\'s open by default: as before (200, auto-safe)', E.mpvExtra(P0)['volume-max'] === '200' && E.mpvExtra(P0)['audio-channels'] === 'auto-safe');
  ok('start options sent only when set (profile, Vulkan)', JSON.stringify(E.phoneStart({})) === '{}' && JSON.stringify(E.phoneStart({ mpvProfile: 'fast' })) === '{}' && E.phoneStart({ mpvProfile: 'high-quality', vulkan: true })['kt-profile'] === 'high-quality' && E.phoneStart({ vulkan: true })['kt-vulkan'] === 'true');
  // ---- the sync assistant
  const S = await load('player/syncAssist.ts');
  let r = S.syncPress(null, 1, 1000, 0.2); ok('heard first: a count starts up from the delay', r.run && r.run.dir === 1 && r.run.base === 0.2 && r.apply === null);
  ok('…the count after 350 ms: +0.35 s', S.syncValue(r.run, 1350) === 0.55);
  ok('…the same button again is ignored', S.syncPress(r.run, 1, 1500, 0.2).run === r.run);
  const end = S.syncPress(r.run, -1, 1500, 0.2); ok('…«spotted» ends it: 0.2 + 0.5 = 0.7 applied', end.run === null && end.apply === 0.7, end);
  r = S.syncPress(null, -1, 0, 0); ok('spotted first: the count goes down (the picture is early)', S.syncPress(r.run, 1, 240, 0).apply === -0.24);
  ok('the count kept within mpv\'s ends', S.syncValue({ dir: 1, base: 99.9, at: 0 }, 5000) === 100 && S.SYNC_TICK === 20);
  // ---- «Set as default»
  const player = read('src/player/player.ts');
  ok('the audio menu\'s «Set as default» writes the delay setting (used at every open)', /setDefaultDelay: \(\) => updatePrefs\(\{ audioDelay: delayNow \}\)/.test(player) && /let delayNow = tAudio\?\.delay \?\? P\.audioDelay/.test(player));
  ok('the channels and the boost\'s ceiling set live (applySound)', /mpv\.set\('audio-channels', ch\)/.test(player) && /mpv\.set\('volume-max', vm\)/.test(player) && /'volumeBoost', 'audioChannels'\]/.test(player));
  // ---- added files kept by place
  const X = await load('player/extTracks.ts');
  ok('places: paths and content addresses, nothing else', X.isPlace('/storage/emulated/0/Anime/dub.mka') && X.isPlace('content://com.android.providers.media.documents/document/audio%3A12') && X.isPlace('C:\\Videos\\dub.ac3') && !X.isPlace('https://x/y.mka') && !X.isPlace('memory://x') && !X.isPlace('/a\nb'));
  ok('a place\'s name', X.placeName('/a/b/Show 01 [Dub].mka') === 'Show 01 [Dub].mka' && X.placeName('content://p/document/primary%3AMovies%2Fdub.mka') === 'dub.mka' && X.placeName('C:\\V\\x.ass') === 'x.ass');
  ok('the list: newest last, once, at most 8', JSON.stringify(X.withPlace(['/a', '/b'], '/a')) === '["/b","/a"]' && X.withPlace(Array.from({ length: 9 }, (_, i) => `/f${i}`), '/new').length === 8);
  X.rememberExt('vid1', 'audio', '/m/dub.mka'); X.rememberExt('vid1', 'audio', '/m/commentary.mka'); X.rememberExt('vid1', 'sub', '/m/Show.ass'); X.rememberExt('vid1', 'sub', 'https://x/y.srt');
  const Pr = await load('player/prefs.ts'); const m1 = Pr.memoryOf('vid1');
  ok('remembered in the video\'s memory (the web address not kept)', JSON.stringify(m1.extAudio) === '["/m/dub.mka","/m/commentary.mka"]' && m1.extAudioOn === '/m/commentary.mka' && JSON.stringify(m1.extSubs) === '["/m/Show.ass"]', m1);
  // (The memory read by the module's own copy of prefs: both copies read the same storage.)
  const mv = fakeMpv(); X.reattachAudio(mv, 'vid1'); await new Promise((res) => setTimeout(res, 10));
  ok('reopened: each audio file added again, the one that was playing selected', JSON.stringify(mv.log) === JSON.stringify([['cmd', 'audio-add', '/m/dub.mka', 'auto', 'dub.mka'], ['cmd', 'audio-add', '/m/commentary.mka', 'select', 'commentary.mka']]), mv.log);
  const subs = read('src/player/subtitles.ts');
  ok('subtitles: a file picked by place remembered; remembered ones read and loaded again, the chosen one chosen', /ET\.rememberExt\(key, 'sub', got\.place\)/.test(subs) && /mem\?\.extSubs\?\.length/.test(subs) && /mem\.sub === tr\.id/.test(subs));
  // ---- debanding
  const L = await load('player/engineLive.ts');
  ok('debanding: the newer choice, else the older GPU switch', L.debandOf({ debanding: 'cpu' }) === 'cpu' && L.debandOf({ deband: true }) === 'gpu' && L.debandOf({}) === 'none' && L.debandOf({ debanding: 'none', deband: true }) === 'none');
  ok('strength: the defaults (1, 48, 16, 32) and the ends kept', L.debandValue({}, 'debandIterations') === 1 && L.debandValue({}, 'debandThreshold') === 48 && L.debandValue({}, 'debandRange') === 16 && L.debandValue({}, 'debandGrain') === 32 && L.debandValue({ debandIterations: 99 }, 'debandIterations') === 16 && L.debandValue({ debandRange: 0 }, 'debandRange') === 1);
  let mm = fakeMpv(); L.applyDeband(mm, { debanding: 'gpu', debandThreshold: 80 });
  ok('GPU: deband=yes, its four strengths, the CPU filter taken out', mm.log.some((x) => x[1] === 'deband' && x[2] === 'yes') && mm.log.some((x) => x[1] === 'deband-threshold' && x[2] === '80') && mm.log.some((x) => x[0] === 'cmd' && x[2] === 'remove' && x[3] === '@deband') && !mm.log.some((x) => x[2] === 'add'), mm.log);
  mm = fakeMpv(); L.applyDeband(mm, { debanding: 'cpu' });
  ok('CPU: deband=no and the gradfun filter added (labelled)', mm.log.some((x) => x[1] === 'deband' && x[2] === 'no') && mm.log.some((x) => x[0] === 'cmd' && x[1] === 'vf' && x[2] === 'add' && x[3] === '@deband:gradfun=radius=12'), mm.log);
  const M = await load('player/mpvOptions.ts');
  ok('the CPU filter kept when the mirroring filters are written again', M.mpvVf({ debanding: 'cpu' }, ['hflip']) === 'hflip,@deband:gradfun=radius=12' && M.mpvVf({}, ['hflip']) === 'hflip');
  ok('the phone\'s renderer: Vulkan → gpu-next; Anime4K → gpu; hdr-toys → gpu-next first; direct stays direct', M.mpvDecoding('android', { vulkan: true }).vo === 'gpu-next' && M.mpvDecoding('android', { anime4k: true, gpuNext: true }).vo === 'gpu' && M.mpvDecoding('android', { shaders: { 'hdr-toys': { on: true } } }).vo === 'gpu-next,gpu' && M.mpvDecoding('android', { hwdec: 'direct', vulkan: true }).vo === 'mediacodec_embed' && M.mpvDecoding('android', {}).vo === 'gpu');
  ok('tone mapping offered on the phone too', M.DECODING_ROWS.android.includes('toneMapping'));
  // ---- shaders
  const SC = await load('player/shaderCatalog.ts');
  ok('Anime4K sizes: light S, fast M, high L, hq VL', SC.anime4kFiles('A', 'light').includes('Anime4K_Restore_CNN_S.glsl') && SC.anime4kFiles('A', 'fast').includes('Anime4K_Restore_CNN_M.glsl') && SC.anime4kFiles('A', 'high').includes('Anime4K_Upscale_CNN_x2_L.glsl') && SC.anime4kFiles('C', 'hq').includes('Anime4K_Upscale_Denoise_CNN_x2_VL.glsl'));
  ok('hdr-toys: the tone and gamut chosen, astra and bottosson otherwise', JSON.stringify(SC.hdrToysFiles('bt2390', 'jedypod')) === '["clip_both.glsl","pq_inv.glsl","bt2390.glsl","jedypod.glsl","bt1886.glsl"]' && SC.hdrToysFiles('../x', 'y').includes('astra.glsl') && SC.hdrToysFiles().includes('bottosson.glsl'));
  const plan = SC.shaderPlan('/s', { anime4k: false, anime4kMode: 'A', anime4kTier: 'fast', anime4kAnimeOnly: true, shaders: { 'hdr-toys': { on: true } }, hdrTone: 'reinhard', hdrGamut: 'clip', hdrToSdr: false, rtxHdr: false }, false);
  ok('the plan: hdr-toys with reinhard and clip, its options beside', plan.shaders.join() === '/s/clip_both.glsl,/s/pq_inv.glsl,/s/reinhard.glsl,/s/clip.glsl,/s/bt1886.glsl' && plan.lines.includes('target-trc=pq'), plan);
  ok('Anime4K held off for 4K and larger', L.tooBigForAnime4k(3840, 2160) && L.tooBigForAnime4k(4096, 1716) && !L.tooBigForAnime4k(1920, 1080));
  const pack = read('desktop/shaders-pack.cjs'); const sha = JSON.parse(read('desktop/shaders-pack.sha256.json'));
  const newFiles = ['Anime4K_Restore_CNN_S.glsl', 'Anime4K_Restore_CNN_L.glsl', 'Anime4K_Restore_CNN_Soft_S.glsl', 'Anime4K_Restore_CNN_Soft_L.glsl', 'Anime4K_Upscale_CNN_x2_S.glsl', 'Anime4K_Upscale_CNN_x2_L.glsl', 'Anime4K_Upscale_Denoise_CNN_x2_S.glsl', 'Anime4K_Upscale_Denoise_CNN_x2_L.glsl', 'bt2390.glsl', 'reinhard.glsl', 'linear.glsl', 'clip.glsl', 'jedypod.glsl'];
  ok('the shaders pack: every new file fetched and pinned by SHA-256, its version raised', newFiles.every((f) => pack.includes(f.replace(/\.glsl$/, '')) && /^[0-9a-f]{64}$/.test(sha[f] ?? '')) && /const VERSION = '2'/.test(pack));
  const usedFiles = new Set([...['A', 'B', 'C', 'AA', 'BB', 'CA'].flatMap((m) => ['light', 'fast', 'high', 'hq'].flatMap((tr) => SC.anime4kFiles(m, tr))), ...SC.HDR_TONES.flatMap((tn) => SC.HDR_GAMUTS.flatMap((g) => SC.hdrToysFiles(tn, g)))]);
  ok('every file a choice can ask for is in the pack', [...usedFiles].every((f) => f in sha), [...usedFiles].filter((f) => !(f in sha)));
  // ---- the phone's mpv.conf past the open list
  const left = L.confLeftovers('# mine\ncache-secs=60\nscale=ewa_lanczossharp\n--deband-grain=10\nscripts=/x.lua\ninput-conf=/y\nload-scripts=yes\nscript-opts=a=b\nscreenshot-directory=/z\ninterpolation\nprofile=x\nbad key=1');
  ok('mpv.conf on the phone: past the open list set as properties; scripts, input, screenshots, profile never', JSON.stringify(left) === JSON.stringify([['scale', 'ewa_lanczossharp'], ['deband-grain', '10'], ['interpolation', 'yes']]), left);
  // ---- input.conf
  const I = await load('player/mpvInput.ts');
  ok('key names: mpv\'s', I.keyName({ key: ' ' }) === 'SPACE' && I.keyName({ key: 'ArrowRight', ctrlKey: true }) === 'Ctrl+RIGHT' && I.keyName({ key: 'A', shiftKey: true }) === 'A' && I.keyName({ key: 'F5' }) === 'F5' && I.keyName({ key: 'Enter', shiftKey: true }) === 'Shift+ENTER' && I.keyName({ key: 'Shift' }) === null);
  ok('keys as written: any case of named keys and modifiers, Shift folded into a letter', I.normKey('ctrl+right') === 'Ctrl+RIGHT' && I.normKey('Shift+a') === 'A' && I.normKey('space') === 'SPACE' && I.normKey('Ctrl++') === 'Ctrl++' && I.normKey('a') === 'a');
  const map = I.parseInputConf('# bindings\nCtrl+RIGHT seek 85\nb cycle deband # toggle\nF1 add volume 10\nv cycle-values video-aspect-override "16:9" "4:3"\nx\nn ignore\nn no-osd set pause yes\nq ignore');
  ok('input.conf: bindings read (comments, a key alone and «ignore» skipped; a later line wins)', map.size === 5 && JSON.stringify(map.get('Ctrl+RIGHT')) === '["seek","85"]' && JSON.stringify(map.get('v')) === '["cycle-values","video-aspect-override","16:9","4:3"]' && JSON.stringify(map.get('n')) === '["set","pause","yes"]' && !map.has('q') && I.badLines('x\nb cycle deband') === 1, [...map]);
  mm = fakeMpv({ deband: 'no', volume: '90', 'video-aspect-override': '16:9' });
  await I.runCommand(mm, ['cycle', 'deband']); await I.runCommand(mm, ['add', 'volume', '10']); await I.runCommand(mm, ['cycle-values', 'video-aspect-override', '16:9', '4:3']); await I.runCommand(mm, ['seek', '85']); await I.runCommand(mm, ['multiply', 'volume', '0.5']);
  ok('commands: cycle a flag, add, cycle-values, multiply through properties; others sent', mm.props.deband === 'yes' && mm.props['video-aspect-override'] === '4:3' && mm.props.volume === '50' && mm.log.some((x) => x[0] === 'cmd' && x[1] === 'seek' && x[2] === '85'), mm.log);
  const keys = I.bindKeys('Ctrl+RIGHT seek 85', fakeMpv());
  ok('a bound key runs, an unbound one is the player\'s', keys({ key: 'ArrowRight', ctrlKey: true }) === true && keys({ key: 'ArrowRight' }) === false);
  ok('the player asks the bindings before its own keys', /if \(userKeys && e\.type === 'keydown' && userKeys\(e\)\)/.test(player));
  // ---- Lua scripts
  const LU = await load('player/luaScripts.ts');
  ok('script names cleaned', LU.scriptName(' auto skip.lua ') === 'auto-skip' && LU.scriptName('../../x') === 'x' && LU.scriptName('') === '');
  const list = LU.cleanScripts([{ name: 'a', code: 'print(1)', on: true }, { name: 'b', code: 'print(2)', on: false }, { name: 'a', code: 'print(3)' }, { name: '', code: 'x' }, { name: 'c', code: 5 }]);
  ok('the list read leniently (the last of a name kept)', list.length === 2 && list[0].code === 'print(3)' && list[1].on === false, list);
  let wrote = []; window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: { writeTempBytes: async (o) => { wrote.push(o); return { path: `/cache/clip/${o.sub}/${o.name}` }; } } } };
  const LU2 = await load('player/luaScripts.ts'); mm = fakeMpv();
  let got = await LU2.loadOn(mm, [{ name: 'skip', code: 'mp.msg.info("é")', on: true }, { name: 'off', code: 'x', on: false }]);
  ok('turned on: written to the cache and loaded; turned off: not', JSON.stringify(got) === '["skip"]' && wrote.length === 1 && wrote[0].sub === 'mpv-scripts' && /^skip-[0-9a-z]+\.lua$/.test(wrote[0].name) && Buffer.from(wrote[0].b64, 'base64').toString('utf8') === 'mp.msg.info("é")' && mm.log.some((x) => x[1] === 'load-script' && x[2].endsWith(wrote[0].name)), { got, wrote, log: mm.log });
  got = await LU2.loadOn(mm, [{ name: 'skip', code: 'mp.msg.info("é")', on: true }]); ok('…once for mpv\'s life (the same text not loaded again)', got.length === 0);
  got = await LU2.loadOn(mm, [{ name: 'skip', code: 'mp.msg.info("new")', on: true }]); ok('…new text loaded again', got.length === 1);
  ok('the panel\'s line: a binding, or «!» a message', JSON.stringify(LU.runLine('skip-intro')) === '["script-binding","skip-intro"]' && JSON.stringify(LU.runLine('! chapter next')) === '["script-message","chapter","next"]' && LU.runLine('a b') === null && LU.runLine('') === null);
  delete window.Capacitor;
  ok('scripts loaded once the file is in, only with «Lua scripts» on', /P\.luaOn && P\.luaScripts\?\.some/.test(read('src/player/engineLive.ts')));
  // ---- the native side
  const kt = read('native/android/KtMpv.java'); const packs = read('native/android/KtPacks.java'); const plug = read('native/android/KtPlugin.java'); const ov = read('native/android/overlay.mjs');
  ok('KtMpv: the profile and Vulkan taken when mpv is made (KtMpvPure; Vulkan only with a 1.3 driver)', /KtMpvPure\.profile\(opt\.optString\("kt-profile", "fast"\)\)/.test(kt) && /KtMpvPure\.gpuContext\(opt\.optBoolean\("kt-vulkan", false\), Build\.VERSION\.SDK_INT, [^\n]*FEATURE_VULKAN_HARDWARE_VERSION, 0x403000\)\)/.test(kt) && /ensure\(a, opt\)/.test(kt));
  ok('KtPacks: «shaders» valid, unpacked into files/, no youtubedl-android side', /SHADERS\.equals\(name\)/.test(packs) && /KtMpvPure\.unpackShaders\(in, shaderDir\(ctx\)\)/.test(packs) && /if \(own\(name\)\) return;/.test(packs));
  ok('KtPlugin: the shaders pack\'s state and folder; the codec list', /for \(String n : new String\[\] \{[^}]*\bKtPacks\.SHADERS\b[^}]*\}\)[^\n]*KtPacks\.installed\(getContext\(\), n\)/.test(plug) && /o\.put\("dir", KtPacks\.shaderDir/.test(plug) && /@PluginMethod public void mpvCodecs/.test(plug));
  ok('the overlay ships KtMpvPure.java', /'KtMpvPure\.java'/.test(ov));
  ok('the computer\'s shell allows audio-add (and still no script)', /"audio-add", "audio-remove"\]/.test(read('core/kt-core/src/mpvrules.rs')));
  ok('packs: the phone lists the shaders pack', /plug\(\) \? \['python', 'ffmpeg', 'mpv',[^\n]*: \[\]\), 'shaders'[,\]]/.test(read('src/packs.ts')));
  // ---- strings
  const langs = ['en', 'ar', 'ja', 'ko', 'zh'].map((l) => [l, read(`src/i18n/${l}.ts`)]);
  const need = ['audioChannelsAll', 'audioChannelsMono', 'audioChannelsSwap', 'audioAddFile', 'audioAdded', 'audioAddFailed', 'setAsDefault', 'audioDelayDefaultSet', 'syncAssist', 'syncAssistHint', 'syncHeard', 'syncSpotted', 'debandNone', 'debandCpu', 'debandGpu', 'deband_debandIterations', 'deband_debandGrain', 'a4kOff', 'a4kLight', 'a4kBalanced', 'a4kHigh', 'a4kTooBig', 'hdrTone', 'hdrGamut', 'hdrTone_reinhard', 'hdrGamut_jedypod', 'mpvProfile', 'mpvProfile_low_latency', 'decVulkan', 'codecsTitle', 'codecsHwOnly', 'inputConf', 'inputConfHintPc', 'luaOn', 'luaRun', 'luaOffNext', 'shGroupHintPhone'];
  const missing = langs.flatMap(([l, s]) => need.filter((k) => !new RegExp(`[{ ,]${k}: "`).test(s)).map((k) => `${l}:${k}`));
  ok('every new string in en, ar, ja, ko and zh', missing.length === 0, missing);
  ok('no credit or mention of the other player in the strings', !langs.some(([, s]) => [...s.matchAll(/"((?:[^"\\]|\\.)*)"/g)].some((m) => /\brex\b|mpvex/i.test(m[1]))));
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
