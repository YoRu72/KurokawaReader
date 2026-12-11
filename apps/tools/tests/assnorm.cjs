// node tests/assnorm.cjs — S10, styled (ASS) subtitles as Harbor's: three ways (Keep original, Resize only, Use my
// style) as mpv's sub-ass-override; «Normalize embedded subtitle size» — the dialogue style told apart from signs,
// its size against the file's PlayResY, the sub-scale that draws it at the plain lines' size (assHeader.ts); the older
// prefs (styled drawn as plain, mpv's «force», the font in styled subtitles too, the two-way choice and saved looks)
// folded in; their code and strings gone. Pure.
const path = require('node:path'); const fs = require('node:fs'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 300))); if (!c) fails++; };
const ls = {}; global.localStorage = { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } };
const load = (f) => { const o = esb.buildSync({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }); const m = { exports: {} }; new Function('module', 'exports', 'require', o.outputFiles[0].text)(m, m.exports, require); return m.exports; };
const H = load('player/assHeader.ts');
const ass = (ry, dlg, sign = 80, extra = '') => `[Script Info]\nPlayResX: ${Math.round(ry * 16 / 9)}\nPlayResY: ${ry}\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, Bold\nStyle: Default,Arial,${dlg},&H00FFFFFF,0\nStyle: Sign,Arial,${sign},&H00FFFFFF,0\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n` +
  'Dialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,Hello there\nDialogue: 0,0:00:03.00,0:00:04.00,Default,,0,0,0,,How are you\nDialogue: 0,0:00:05.00,0:00:06.00,Sign,,0,0,0,,{\\pos(100,100)}A SIGN\nDialogue: 0,0:00:07.00,0:00:08.00,Sign,,0,0,0,,{\\pos(100,100)}SIGN 2\nDialogue: 0,0:00:07.00,0:00:08.00,Sign,,0,0,0,,{\\pos(100,100)}SIGN 3\n' + extra;
const a = ass(1080, 72), b = ass(360, 24), c = ass(720, 30);
ok('the dialogue style: the most used one whose lines are not placed by hand (signs skipped)', H.dominantDialogueStyle(a, H.parseAssStyles(a)) === 'Default');
ok('PlayResY read; from X alone 3/4 (1280 → 1024); none 288', H.inferPlayResY(a) === 1080 && H.inferPlayResY('[Script Info]\nPlayResX: 1280\n') === 1024 && H.inferPlayResY('[Script Info]\n') === 288);
const sa = H.normalizedAssScale(a, 100), sb = H.normalizedAssScale(b, 100), sc = H.normalizedAssScale(c, 100);
ok('two files whose dialogue is the same share of the picture → the same scale', Math.abs(sa - sb) < 1e-9, [sa, sb]);
ok('a file with smaller dialogue → a larger scale (the dialogue drawn the same size)', sc > sa && Math.abs(sc * 30 / 720 - sa * 72 / 1080) < 1e-9, [sa, sc]);
ok('the size setting follows: 150 % → 1.5 × the scale', Math.abs(H.normalizedAssScale(a, 150) - sa * 1.5) < 1e-9);
ok('at 100 % the dialogue is drawn as mpv draws plain lines (55 of 720)', Math.abs(sa * 72 / 1080 - 55 / 720) < 1e-9, sa);
ok('a dialogue size beyond belief (under 2 % or over 22 % of the picture) → none (the size setting then)', H.normalizedAssScale(ass(1080, 10), 100) === null && H.normalizedAssScale(ass(1080, 300), 100) === null);
ok('no styles → none', H.normalizedAssScale('[Script Info]\nPlayResY: 720\n', 100) === null);
// The three ways and mpv.
const A = load('player/assStyle.ts'); const rs = { size: 100, pos: 100, color: '#ffffff', outline: '#000000', outlineWidth: 2, background: 'shadow', bgOpacity: 0.6, bold: false, italic: false, font: '' };
ok('mpv: no / scale / force as sub-ass-override; normalised → «scale» with its sub-scale', ['no', 'scale', 'force'].every((m) => Object.fromEntries(A.mpvSubProps(rs, m, { sdh: false }))['sub-ass-override'] === m) && Object.fromEntries(A.mpvSubProps(rs, 'no', { sdh: false, assScale: sa }))['sub-scale'] === Math.round(sa * 1000) / 1000);
// The older prefs folded in.
const SP = load('player/subPrefs.ts');
ok('defaults: Keep original, no normalising (Harbor\'s)', SP.SUB_PREFS_DEFAULT.assMode === 'no' && SP.SUB_PREFS_DEFAULT.assNormalize === false);
for (const [legacy, want] of [[{ subAssOverride: true }, 'force'], [{ mpvAssPlain: true }, 'force'], [{ subFontAss: true }, 'force'], [{ subAssOverride: false, mpvAssPlain: false, subFontAss: false }, undefined]]) {
  for (const k of Object.keys(ls)) delete ls[k];
  const p = { subSize: 100, ...legacy }; const did = SP.foldLegacy(p); const st = JSON.parse(ls['kt.player.subs.v1'] || '{}');
  ok(`migration ${JSON.stringify(legacy)} → ${want ?? 'left as it was'}, the old keys dropped`, did && st.assMode === want && !('subAssOverride' in p) && !('mpvAssPlain' in p) && !('subFontAss' in p) && p.subSize === 100, { st, p });
}
const SP2 = load('player/subPrefs.ts');
for (const k of Object.keys(ls)) delete ls[k];
ls['kt.player.subs.v1'] = JSON.stringify({ assStyle: 'override', looks: [{ id: 'x', name: 'Mine', values: { size: 100, assStyle: 'own' } }] });
{ const s = SP2.subPrefs(); const st = JSON.parse(ls['kt.player.subs.v1']); ok('migration: the two-way choice («override» → force, «own» → scale), saved looks too; written back', s.assMode === 'force' && s.looks[0].values.assMode === 'scale' && !('assStyle' in s.looks[0].values) && !('assStyle' in st) && st.assMode === 'force', { s, st }); }
// Leftovers.
const code = fs.readdirSync(path.join(SRC, 'player')).filter((f) => f.endsWith('.ts') && f !== 'subPrefs.ts').map((f) => fs.readFileSync(path.join(SRC, 'player', f), 'utf8')).join('\n') + fs.readdirSync(path.join(SRC, 'player', 'pc')).map((f) => fs.readFileSync(path.join(SRC, 'player', 'pc', f), 'utf8')).join('\n');
ok('no old code: subAssOverride, mpvAssPlain, subFontAss, assStyle used outside the migration', !/getPrefs\(\)\.(subAssOverride|mpvAssPlain|subFontAss)|\.assStyle\b|assStyle:/.test(code.replace(/\/\/[^\n]*/g, '')));
for (const l of ['en', 'ar', 'ja', 'ko', 'zh']) { const s = fs.readFileSync(path.join(SRC, 'i18n', `${l}.ts`), 'utf8'); ok(`${l}: the three ways and normalising named; the old strings gone`, /\bassKeep:/.test(s) && /\bassScale:/.test(s) && /\bassForce:/.test(s) && /\bassNormalize:/.test(s) && !/\b(subAssMine|subAssOverride|subFontAss|subFontAssWhy|decAss|decAssPlain):/.test(s)); }
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
