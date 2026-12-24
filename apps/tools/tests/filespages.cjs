// The new Files pages' rules, without a page (pure modules): the search's question and marks, the storage's shares, the
// treemap's rectangles, the clipboard that gathers, name clashes, what takes a move back, two folders walked, the tabs.
const path = require('node:path'); const esbuild = require('esbuild'); const assert = require('node:assert/strict');
const load = (f) => { const r = esbuild.buildSync({ entryPoints: [path.join(__dirname, '..', 'src', 'views', f)], bundle: true, format: 'cjs', write: false, platform: 'node' }); const m = { exports: {} }; new Function('module', 'exports', 'require', r.outputFiles[0].text)(m, m.exports, require); return m.exports; };
let n = 0; const ok = (name, c, info = '') => { n++; assert.ok(c, `${name} ${info}`); console.log('ok', name); };
const f = (name, size = 10, mtime = 1e12, dir = '/a', isDir = false) => ({ name, path: `${dir}/${name}`, dir: isDir, size, mtime, ext: name.split('.').pop() });
(async () => {
  // ---- the search
  const F = load('filesFindQuery.ts'); const now = new Date(2026, 5, 15, 12).getTime(); const fresh = F.freshFind('/a');
  ok('find: nothing asked is no question', F.noQuestion(fresh) && !F.noQuestion({ ...fresh, kind: 'video' }));
  let q = F.indexAsk({ ...fresh, text: ' holiday ', kind: 'video', size: 'large', date: 'week' }, false, 300, now);
  ok('find: words, folder, kind, size and date go into the question', q.text === 'holiday' && q.under === '/a' && q.kinds.join() === 'video' && q.sizeMin === 100 * 2 ** 20 && q.sizeMax === 2 ** 30 && q.after === new Date(2026, 5, 9).getTime() && q.before === undefined && q.hidden === false && q.sort === undefined, JSON.stringify(q));
  q = F.indexAsk({ ...fresh, under: '', size: 'huge' }, true, 300, now); ok('find: a size alone leaves folders out and shows the newest first', !q.kinds.includes('folder') && q.sizeMax === undefined && q.under === undefined && q.sort === 'date' && q.desc === true);
  ok('find: the same filters on a walked answer', F.passes({ ...fresh, kind: 'image' }, f('a.jpg'), now) && !F.passes({ ...fresh, kind: 'image' }, f('a.mp4'), now) && F.passes({ ...fresh, kind: 'folder' }, f('x', 0, 0, '/a', true), now) && !F.passes({ ...fresh, size: 'small' }, f('x', 0, 0, '/a', true), now) && F.passes({ ...fresh, date: 'older' }, f('a.jpg', 1, 1e12), now) && !F.passes({ ...fresh, date: 'today' }, f('a.jpg', 1, 1e12), now));
  ok('find: best first', F.sortFound({ ...fresh, text: 'note' }, [f('my note.txt'), f('footnote.txt'), f('note.txt'), f('notes 2.txt')]).map((x) => x.name).join('|') === 'note.txt|notes 2.txt|my note.txt|footnote.txt');
  const mk = (name, text) => F.marked(name, F.markWords(text)).map(([s, on]) => (on ? `[${s}]` : s)).join('');
  ok('find: matched letters marked, case and accents aside', mk('Café Holiday.jpg', 'cafe holi') === '[Café] [Holi]day.jpg', mk('Café Holiday.jpg', 'cafe holi'));
  ok('find: Arabic matched through its marks and forms', mk('الدَّرس الأول.pdf', 'الاول') === 'الدَّرس [الأول].pdf' && mk('دَرْس.pdf', 'درس') === '[دَرْس].pdf', mk('دَرْس.pdf', 'درس'));
  ok('find: operators are not marked, wildcards by their parts', mk('IMG_2024.jpg', 'img*24 ext:jpg -x') === '[IMG]_20[24].jpg' && mk('a.txt', 'ext:txt') === 'a.txt');
  ok('find: a word typed on replaces its beginning in the recent ones', F.keepSearch(['holi', 'bank'], 'holiday').join() === 'holiday,bank' && F.keepSearch(['a'], 'x').join() === 'a');
  // ---- the storage
  const S = load('filesShares.ts'); let s = S.shares(1000, 400, [{ kind: 'image', size: 200, count: 3 }, { kind: 'other', size: 100, count: 1 }]);
  ok('shares: kinds in their fixed order, the rest is the system’s', s.parts.map((p) => `${p.kind}:${p.size}`).join() === 'image:200,other:100,system:300' && s.used === 600 && Math.abs(s.parts.reduce((a, p) => a + p.share, 0) - 0.6) < 1e-9, JSON.stringify(s));
  s = S.shares(1000, 900, [{ kind: 'video', size: 300, count: 1 }]); ok('shares: never a bar longer than what is used', Math.abs(s.parts.reduce((a, p) => a + p.share, 0) - 0.1) < 1e-9);
  s = S.shares(1000, 900, null); ok('shares: before the index is ready, used and free', s.parts.length === 1 && s.parts[0].kind === 'used' && s.parts[0].share === 0.1);
  const T = load('treemap.ts'); const w = [600, 300, 200, 100, 50, 20]; const b = T.squarify(w, 300, 200); const area = b.reduce((a, x) => a + x.w * x.h, 0);
  ok('treemap: the areas fill the box in proportion', Math.abs(area - 60000) < 1 && b.every((x, i) => Math.abs((x.w * x.h) / 60000 - w[i] / 1270) < 1e-6));
  ok('treemap: nothing overlaps or leaves the box', b.every((x, i) => x.x > -1e-6 && x.y > -1e-6 && x.x + x.w < 300 + 1e-6 && x.y + x.h < 200 + 1e-6 && b.every((y, j) => i === j || x.x + x.w <= y.x + 1e-6 || y.x + y.w <= x.x + 1e-6 || x.y + x.h <= y.y + 1e-6 || y.y + y.h <= x.y + 1e-6)));
  const m = T.squarify(w, 300, 200, true); ok('treemap: mirrored for Arabic', Math.abs(m[0].x + m[0].w - 300) < 1e-6 && b[0].x === 0);
  ok('treemap: nothing weighs nothing', T.squarify([5, 0], 10, 10)[1].w === 0 && T.squarify([0], 10, 10)[0].h === 0 && T.squarify([], 10, 10).length === 0);
  const tl = T.tiles([...Array(30)].map((_, i) => ({ size: 1000 - i * 30 })), 400, 300, { most: 8, extra: 50 }); ok('treemap: the small ones gathered in one', tl.length === 9 && tl[8].rest && tl[8].items.length === 22 && Math.abs(tl.reduce((a, x) => a + x.size, 0) - (30000 - 30 * 435 + 50)) < 1, String(tl.length));
  // ---- the clipboard, clashes, a move taken back
  const G = load('filesGather.ts'); let c = G.gather(null, 'copy', ['/a/1']); c = G.gather(c, 'copy', ['/b/2', '/a/1']); ok('clip: gathers from several folders, each once', c.paths.join() === '/a/1,/b/2');
  ok('clip: a cut after a copy starts anew; so does a copy after a paste', G.gather(c, 'move', ['/c/3']).paths.join() === '/c/3' && G.gather({ ...c, used: true }, 'copy', ['/c/3']).paths.join() === '/c/3');
  ok('clip: a folder covers what lies in it', G.gather(c, 'copy', ['/b']).paths.join() === '/a/1,/b'); ok('clip: an archive’s entries are not mixed in', G.gather(c, 'copy', ['arc://x/1']).paths.join() === 'arc://x/1');
  const cl = G.clashes([f('A.txt', 5, 9e11, '/x'), f('b', 0, 0, '/x', true), f('c', 1, 1, '/d')], '/d', [f('a.TXT', 7, 1e12, '/d'), f('b', 0, 0, '/d', true), f('c', 1, 1, '/d')]);
  ok('clash: found whatever the case; folders join; a copy beside itself asks nothing', cl.length === 2 && !cl[0].merge && cl[1].merge && G.newer(cl[0].from, cl[0].to) === 'to' && G.newerOnly(cl).join() === 'skip,replace');
  const mb = G.moveBack(['/a/1', '/b/2', '/b/3', '/b/4'], '/d', ['/b/3'], new Set(['4'])); ok('undo: a move goes back to where each came from, what stayed or was asked about left out', JSON.stringify(mb) === JSON.stringify([{ dir: '/a', paths: ['/d/1'] }, { dir: '/b', paths: ['/d/2'] }]), JSON.stringify(mb));
  ok('plan: one answer for all, «only newer» by the dates, or each its own — a folder’s goes for what lies in it', G.planned({ all: 'skip' }, {}) === 'skip' && G.planned({ newer: true }, { mtime: 9e9, existingMtime: 1 }) === 'replace' && G.planned({ newer: true }, { mtime: 1000, existingMtime: 0 }) === 'skip' && G.planned({ each: { '/d/b': 'keep' } }, { to: '/d/b/in/x' }) === 'keep' && G.planned({ each: { '/d/b': 'keep' } }, { to: '/d/bc' }) === null && G.planned(undefined, { to: '/d' }) === null);
  ok('what ran into a name; the folders it came from', G.sentBy(['/a/1', '/b/dir'], '/b/dir/in.txt') === 'dir' && G.sentBy(['/a/1'], '/a/10') === '' && G.clipFolders(['/a/1', '/a/2', '/b/3']).join() === '/a,/b');
  const two = ['/a/x.txt', '/b/X.txt', '/a/dir', '/c/dir']; const tw = G.namesakes(two); ok('two of one name gathered: the later ones are known', tw.join() === '/b/X.txt,/c/dir' && G.namesakes(['/a/1', '/b/2']).length === 0, tw.join());
  ok('… and never take the first one’s place, whatever was answered for what was there', G.planned({ all: 'replace', twins: tw }, { from: '/b/X.txt', to: '/d/X.txt' }) === 'keep' && G.planned({ all: 'replace', twins: tw }, { from: '/c/dir/in.txt', to: '/d/dir/in.txt' }) === 'keep' && G.planned({ all: 'replace', twins: tw }, { from: '/a/x.txt', to: '/d/x.txt' }) === 'replace' && G.planned({ twins: tw }, { from: '/a/x.txt', to: '/d/x.txt' }) === null);
  ok('… and the name there is asked about once', G.clashes([f('x.txt', 5, 1, '/a'), f('X.txt', 6, 2, '/b')], '/d', [f('x.txt', 7, 3, '/d')]).length === 1);
  // ---- two folders
  const W = load('filesTreeWalk.ts'); const tree = { '/L': [f('same.txt', 5, 1e12, '/L'), f('old.txt', 5, 1e12, '/L'), f('mine', 0, 0, '/L', true), f('sub', 0, 0, '/L', true), f('odd.txt', 4, 1e12, '/L')], '/R': [f('SAME.txt', 5, 1e12 + 1500, '/R'), f('old.txt', 6, 1e12 + 60000, '/R'), f('sub', 0, 0, '/R', true), f('odd.txt', 5, 1e12, '/R')], '/L/sub': [f('deep.txt', 1, 1, '/L/sub')], '/R/sub': [f('new.txt', 2, 1, '/R/sub')] };
  const got = []; const e = await W.walkTrees('/L', '/R', async (p) => tree[p] ?? null, (d) => got.push(...d), () => false);
  ok('compare: only here, only there, newer, another size, sub-folders walked', got.map((d) => `${d.dir}/${d.name}:${d.mark}`).sort().join() === '/mine:left,/odd.txt:diff,/old.txt:rightNew,sub/deep.txt:left,sub/new.txt:right' && e.same === 1 && !e.cut, got.map((d) => `${d.dir}/${d.name}:${d.mark}`).join());
  const p = W.copyPlan(got.filter((d) => d.mark === 'left'), 'right', '/R'); ok('compare: what is missing copied into the same folder there', JSON.stringify(p.map((x) => [x.dest, x.paths])) === JSON.stringify([['/R', ['/L/mine']], ['/R/sub', ['/L/sub/deep.txt']]]), JSON.stringify(p));
  const u = await W.walkTrees('/L', '/none', async (x) => tree[x] ?? null, () => assert.fail('nothing is said missing'), () => false); ok('compare: a folder that cannot be read is not «missing»', u.unread.length === 1 && u.unread[0].side === 'right');
  // ---- the tabs
  const B = load('filesTabsStore.ts'); let st = B.noTabs('/a'); st = B.openTab(st, '/b'); st = B.moveTab(st, '/b/c'); ok('tabs: a new one in front, the place it goes to is its own', st.list.map((x) => x.at).join() === '/a,/b/c' && st.on === 2);
  const shut = B.closeTab(st, 2); ok('tabs: closed, its neighbour comes; brought back where it was', shut.on === 1 && B.backTab(shut, st.list[1], 1).list.map((x) => x.at).join() === '/a,/b/c' && B.closeTab(shut, 1) === shut);
  for (let i = 0; i < 4; i++) st = B.openTab(st, '/x' + i, false); ok('tabs: six at most', st.list.length === 6 && B.openTab(st, '/y') === null && B.stepTab(st, -1).on !== st.on);
  ok('tabs: read back safely', B.readTabs(JSON.stringify(st)).list.length === 6 && B.readTabs('{"list":[{"id":1,"at":"/a"}]}') === null && B.readTabs('junk') === null);
  console.log(`${n} checks`);
})().catch((e) => { console.error(e); process.exit(1); });
