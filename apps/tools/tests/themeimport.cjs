// node tests/themeimport.cjs: other programs' colour schemes taken in as themes of the reader's own (H20,
// src/theme/importers.ts) — a Base16 scheme (YAML and JSON), a Base24 one, a Kodi colours file (ARGB, see-through
// colours laid over the ground), a Spicetify color.ini with two schemes (one theme each); the format told from the text,
// the name from the scheme or the file; never a yellow, amber or orange colour in the theme; the text readable on the
// ground; an unknown file refused. Made-up schemes only.
const esbuild = require('esbuild'); const path = require('node:path');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
const load = (f) => { const o = esbuild.buildSync({ entryPoints: [path.join(__dirname, '..', f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }); const m = {}; new Function('module', 'exports', 'require', o.outputFiles[0].text)(m, m.exports = {}, require); return m.exports; };
const store = new Map(); global.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const I = load('src/theme/importers.ts'); const H = load('src/theme/hues.ts'); const T = load('src/theme/themes.ts');
const ratio = (a, b) => { const x = T.luminance(T.parseColor(a)), y = T.luminance(T.parseColor(b)); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const allHex = (o) => JSON.stringify(o).match(/#[0-9a-f]{6}/gi) || [];
const noBanned = (my) => allHex(my).every((h) => !H.allowedHex(h).moved);

const B16 = `system: "base16"
name: "Night Lantern"
author: "Nobody"
variant: "dark"
palette:
  base00: "1b1d2a"
  base01: "23263a"
  base02: "2e3250"
  base03: "4a4f6e"
  base04: "9aa0c0"
  base05: "d6d9ee"
  base06: "e8eaf7"
  base07: "f4f5fb"
  base08: "e0506a"
  base09: "f0a030"
  base0A: "f2d050"
  base0B: "6cc08a"
  base0C: "5ec4c8"
  base0D: "6c8cf0"
  base0E: "b07ce8"
  base0F: "c86a4a"
`;
let r = I.readForeign(B16, 'night-lantern.yaml');
ok('Base16 YAML: told from the text, its scheme name kept', r.format === 'base16' && r.palettes.length === 1 && r.palettes[0].name === 'Night Lantern', r.palettes[0]?.name);
let my = I.paletteTheme(r.palettes[0], 'default');
ok('Base16: a dark theme only, opaque, a solid ground', my.force === 'dark' && my.dark && !my.light && my.dark.bg.kind === 'solid' && my.dark.strength >= 0.9 && my.dark.blur === 0);
ok('Base16: ground base00, text base05, accent base0D', my.dark.surfaces.ground === '#1b1d2a' && my.dark.text.on === '#d6d9ee' && my.dark.accent === '#6c8cf0', { g: my.dark.surfaces.ground, on: my.dark.text.on, a: my.dark.accent });
ok('Base16: the second accent (the most coloured) moved out of yellow and orange', !H.allowedHex(my.dark.accent2).moved, my.dark.accent2);
ok('Base16: no yellow, amber or orange anywhere in the theme', noBanned(my), allHex(my).filter((h) => H.allowedHex(h).moved));
ok('Base16: the text reads on the ground (4.5:1) and the roles are made', ratio(my.dark.text.on, my.dark.surfaces.ground) >= 4.5 && !!my.dark.roles?.primary && ratio(my.dark.roles.onPrimary, my.dark.roles.primary) >= 4.5);
ok('Base16: surfaces step up from the ground', T.luminance(T.parseColor(my.dark.surfaces.highest)) > T.luminance(T.parseColor(my.dark.surfaces.ground)) && T.luminance(T.parseColor(my.dark.surfaces.lowest)) <= T.luminance(T.parseColor(my.dark.surfaces.ground)));
ok('Base16: an id and a name the theme store accepts', /^my-[a-z0-9]{1,24}$/.test(my.id) && my.name === 'Night Lantern');

const B16J = JSON.stringify({ scheme: 'Paper Morning', base00: 'f6f4ee', base01: 'ebe8de', base02: 'dcd8ca', base03: 'a8a494', base04: '6c6a60', base05: '33322c', base06: '22211c', base07: '111110', base08: 'c8304a', base09: 'd07020', base0A: 'c09010', base0B: '4a9050', base0C: '3a9090', base0D: 'e08a20', base0E: '8a50b0', base0F: '905030' }, null, 1);
r = I.readForeign(B16J, 'paper.json'); my = I.paletteTheme(r.palettes[0], 'default');
ok('Base16 JSON, light by its colours: a light theme', r.format === 'base16' && my.force === 'light' && !!my.light && !my.dark, my.force);
ok('…its orange accent (base0D) moved out of the banned hues', my.light.accent !== '#e08a20' && !H.allowedHex(my.light.accent).moved && noBanned(my), my.light.accent);
ok('…the text reads on the light ground', ratio(my.light.text.on, my.light.surfaces.ground) >= 4.5);

const B24 = B16.replace('system: "base16"', 'system: "base24"').replace('name: "Night Lantern"', 'name: "Deep Lantern"') + '  base10: "101220"\n  base11: "080910"\n';
r = I.readForeign(B24); my = I.paletteTheme(r.palettes[0], 'default');
ok('Base24: its deepest ground (base11) under the rest', my.dark.surfaces.ground === '#080910' && my.name === 'Deep Lantern', my.dark.surfaces.ground);

const KODI = `<?xml version="1.0" encoding="UTF-8"?>
<colors>
  <color name="background">FF101418</color>
  <color name="panel_color">FF1A2028</color>
  <color name="dialog_tint">E0242C36</color>
  <color name="white">FFF0F4F8</color>
  <color name="grey">FFA0A8B0</color>
  <color name="button_focus">FF2A9FD8</color>
  <color name="invalid">FFD03040</color>
  <color name="border_alpha">40FFFFFF</color>
  <color name="dynamic">$VAR[SomeColour]</color>
</colors>`;
r = I.readForeign(KODI, 'Glacier_colors.xml'); my = I.paletteTheme(r.palettes[0], 'default');
ok('Kodi: told from the text, named from the file', r.format === 'kodi' && my.name === 'Glacier', my.name);
ok('Kodi: ARGB read, the ground and the focus colour kept', my.force === 'dark' && my.dark.surfaces.ground === '#101418' && my.dark.accent === '#2a9fd8' && my.dark.text.on === '#f0f4f8', { g: my.dark.surfaces.ground, a: my.dark.accent });
ok('Kodi: a see-through colour laid over the ground, a skin variable skipped', allHex(r.palettes[0]).every((h) => h.length === 7) && !JSON.stringify(r.palettes[0]).includes('VAR'));

const SPICE = `; made-up
[Ember]
text               = e8e4f0
subtext            = a8a0b8
main               = 16131c
sidebar            = 100e14
player             = 1c1824
card               = 241f2e
button             = ff8c1a
notification-error = e04050

[Latte]
text     = 2a2630
subtext  = 6a6470
main     = f4f1f8
sidebar  = e8e4ee
player   = ece8f2
button   = 7a4ad0
`;
r = I.readForeign(SPICE, 'color.ini');
ok('Spicetify: one theme per scheme, light told from the name', r.format === 'spicetify' && r.palettes.length === 2 && r.palettes[0].light === false && r.palettes[1].light === true, r.palettes.map((p) => [p.name, p.light]));
const two = r.palettes.map((p) => I.paletteTheme(p, 'default'));
ok('Spicetify: names «Spicetify Ember» and «Spicetify Latte» (color.ini says nothing)', two[0].name === 'Spicetify Ember' && two[1].name === 'Spicetify Latte', two.map((x) => x.name));
ok('Spicetify: the orange button accent moved, no banned hue left', two[0].dark.accent !== '#ff8c1a' && two.every(noBanned), two[0].dark.accent);
ok('Spicetify: the light one is light, its ground the main colour', two[1].force === 'light' && two[1].light.surfaces.ground === '#f4f1f8', two[1].light?.surfaces.ground);

let threw = null; try { I.readForeign('just some words\nnothing here', 'notes.txt'); } catch (e) { threw = e.code; }
ok('an unknown file refused (unknown)', threw === 'unknown');
threw = null; try { I.readForeign('<colors><color name="x">$VAR[A]</color></colors>', 'x.xml'); } catch (e) { threw = e.code; }
ok('a Kodi file with no readable colour refused (empty)', threw === 'empty');
ok('a Kurokawa theme file is not taken for one of these', I.formatOf('{"v":1,"id":"my-abc","name":"Mine","base":"frost"}') === null);
console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
