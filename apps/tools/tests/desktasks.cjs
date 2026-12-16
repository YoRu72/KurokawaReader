// node tests/desktasks.cjs: a computer's shell hands the merged list (aria2's and the video jobs') to desktop::on_tasks —
// keep-awake, the taskbar bar, «when all done», the tray, notices — on every push of it, the video jobs' own included
// (vtjobs.rs push_now), not only when aria2's list changes (engine.rs push_tasks): a video download alone moving still
// keeps the computer awake and ends in «when all done». Read from the Rust sources (they do not build here).
const fs = require('node:fs'); const path = require('node:path');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
const SRC = path.join(__dirname, '..', 'desktop-tauri', 'src-tauri', 'src');
const read = (f) => fs.readFileSync(path.join(SRC, f), 'utf8').replace(/^\s*\/\/.*$/gm, '');
const fnBody = (src, name) => { const i = src.search(new RegExp(`fn ${name}\\s*\\(`)); if (i < 0) return ''; let d = 0; for (let j = src.indexOf('{', i); j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) return src.slice(i, j + 1); } return ''; };
const vt = read('vtjobs.rs'); const eng = read('engine.rs');
const pushNow = fnBody(vt, 'push_now'); const emitTasks = fnBody(vt, 'emit_tasks');
ok('a video job\'s push (push_now) hands the list to desktop::on_tasks, under EMIT', /EMIT\.lock\(\)/.test(pushNow) && /crate::desktop::on_tasks\(/.test(pushNow), pushNow);
ok('aria2\'s push (emit_tasks) does too, under EMIT', /EMIT\.lock\(\)/.test(emitTasks) && /crate::desktop::on_tasks\(/.test(emitTasks), emitTasks);
ok('engine.rs leaves it to emit_tasks (one call, in order with the video jobs\')', /vtjobs::emit_tasks\(/.test(fnBody(eng, 'push_tasks')) && !/desktop::on_tasks\(/.test(eng));
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
