// node tests/srtparse.cjs — the page's own SRT/VTT reading and the cues on screen (src/player/subs.ts parseCues,
// cuesAt): a «blank» line holding spaces, a missing blank line and \r\r\n line ends read as mpv reads them (two cues,
// not one merged or none); normal SRT and VTT as before; a long line stays on under 50 later short ones.
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else { fails++; console.log('FAIL ' + n + (x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 300))); } };
const o = esb.buildSync({ entryPoints: [path.join(SRC, 'player/subs.ts')], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' });
const m = { exports: {} }; new Function('module', 'exports', 'require', o.outputFiles[0].text)(m, m.exports, require); const S = m.exports;
const two = (cs) => cs.length === 2 && cs[0].text === 'Hello' && cs[0].start === 1 && cs[0].end === 2 && cs[1].text === 'World' && cs[1].start === 3 && cs[1].end === 4;
ok('a separator line of spaces and a tab: two cues', two(S.parseCues('1\n00:00:01,000 --> 00:00:02,000\nHello\n \t\n2\n00:00:03,000 --> 00:00:04,000\nWorld\n', 'srt')), S.parseCues('1\n00:00:01,000 --> 00:00:02,000\nHello\n \t\n2\n00:00:03,000 --> 00:00:04,000\nWorld\n', 'srt'));
ok('no blank line between cues: two cues, the index dropped', two(S.parseCues('1\n00:00:01,000 --> 00:00:02,000\nHello\n2\n00:00:03,000 --> 00:00:04,000\nWorld\n', 'srt')));
ok('\\r\\r\\n line ends: two cues, not none', two(S.parseCues('1\r\r\n00:00:01,000 --> 00:00:02,000\r\r\nHello\r\r\n\r\r\n2\r\r\n00:00:03,000 --> 00:00:04,000\r\r\nWorld\r\r\n', 'srt')));
const normal = S.parseCues('1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>Hello</i>\r\nthere\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\n42\r\n\r\n3\r\n00:00:05,000 --> 00:00:04,000\r\nBackwards\r\n', 'srt');
ok('a normal SRT: two lines kept in one cue, a cue of digits kept, a backwards cue dropped', normal.length === 2 && normal[0].text === '<i>Hello</i>\nthere' && normal[0].end === 2.5 && normal[1].text === '42', normal);
const vtt = S.parseCues('WEBVTT\n\nNOTE a comment\nover two lines\n\nSTYLE\n::cue { color: red }\n\nintro\n00:01.000 --> 00:02.000 line:0\nTop\n\n00:00:03.000 --> 00:00:04.000\nBottom\n', 'vtt');
ok('a VTT: header, NOTE and STYLE skipped, an identifier dropped, «line:0» at the top', vtt.length === 2 && vtt[0].text === 'Top' && vtt[0].top === true && vtt[0].start === 1 && vtt[1].text === 'Bottom' && !vtt[1].top, vtt);
// ---- cuesAt
const cues = [{ start: 0, end: 100, text: 'Title' }, ...Array.from({ length: 50 }, (_, i) => ({ start: 1 + i * 0.1, end: 1.05 + i * 0.1, text: `k${i}` }))];
ok('a long line stays on under 50 later short ones', S.cuesAt(cues, 7).map((c) => c.text).join() === 'Title' && S.cuesAt(cues, 1.01).map((c) => c.text).join() === 'Title,k0');
const dense = Array.from({ length: 300 }, (_, i) => ({ start: i, end: i + 1.5, text: `c${i}` }));
ok('a dense normal list: the overlapping pair in order, none past the end', S.cuesAt(dense, 10.2).map((c) => c.text).join() === 'c9,c10' && S.cuesAt(dense, 400).length === 0 && S.cuesAt([], 1).length === 0);
console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
