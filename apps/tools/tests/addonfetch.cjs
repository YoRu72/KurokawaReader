// The fetch handed to add-ons (src/http.ts addonFetch), with a fake desktop bridge only — nothing leaves this machine.
// Checked: form fields, FormData, bytes and a Blob sent as their bytes with their type (a type the add-on set kept);
// a 204/304 answer read without a throw; a status out of range; an aborted signal (before and during the request).
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const stubPlugin = { name: 'stubs', setup(b) {
  b.onResolve({ filter: /^\.\/native$/ }, () => ({ path: 'native', namespace: 'stub' }));
  b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const ktPlugin = () => null;', loader: 'js' }));
} };
let sent = null; let answer = { status: 200, url: '', headers: {}, body: 'ok' }; let hold = null;
globalThis.window = { kurokawaTools: { http: async (o) => { sent = o; if (hold) await hold; return { ...answer, url: o.url }; } } };
(async () => {
  const out = await esb.build({ entryPoints: [path.join(SRC, 'http.ts')], bundle: true, format: 'esm', platform: 'neutral', target: ['es2022'], write: false, plugins: [stubPlugin], logLevel: 'error' });
  const { addonFetch } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
  const f = addonFetch(); const bytes = (o) => Buffer.from(o.body ?? '', 'base64');
  const ct = (o) => Object.entries(o.headers).find(([k]) => k.toLowerCase() === 'content-type')?.[1] ?? '';

  await f('https://a.test/s', { method: 'POST', body: new URLSearchParams({ q: 'x y' }) });
  ok('form fields: sent as the form, with its type', sent.method === 'POST' && sent.bodyBase64 && bytes(sent).toString() === 'q=x+y' && /^application\/x-www-form-urlencoded/.test(ct(sent)), sent);
  await f('https://a.test/s', { method: 'POST', body: 'raw', headers: { 'Content-Type': 'text/plain' } });
  ok('text: sent as it is', sent.body === 'raw' && !sent.bodyBase64 && ct(sent) === 'text/plain', sent);
  await f('https://a.test/s', { method: 'POST', body: new Uint8Array([0, 255, 7]) });
  ok('bytes: sent as they are', sent.bodyBase64 && Buffer.compare(bytes(sent), Buffer.from([0, 255, 7])) === 0, sent);
  await f('https://a.test/s', { method: 'POST', body: new Blob(['{"a":1}'], { type: 'application/json' }), headers: [['content-type', 'application/x-mine']] });
  ok('a Blob: its bytes, the type the add-on set kept', bytes(sent).toString() === '{"a":1}' && ct(sent) === 'application/x-mine', sent);
  const fd = new FormData(); fd.append('k', 'v');
  await f('https://a.test/s', { method: 'POST', body: fd });
  ok('FormData: multipart with its boundary', /^multipart\/form-data; ?boundary=/.test(ct(sent)) && /name="k"\r\n\r\nv\r\n/.test(bytes(sent).toString()), ct(sent));

  for (const st of [204, 304]) {
    answer = { status: st, headers: {}, body: '' }; let r = null, err = '';
    try { r = await f('https://a.test/x'); } catch (e) { err = String(e); }
    ok(`a ${st} answer: read, no body, no throw`, r && r.status === st && (await r.text()) === '', err);
  }
  answer = { status: 0, headers: {}, body: 'x' }; ok('no status: read as 200', (await f('https://a.test/x')).status === 200);
  answer = { status: 999, headers: {}, body: 'x' }; ok('a status out of range: no throw', (await f('https://a.test/x')).status === 502);

  answer = { status: 200, headers: {}, body: 'late' };
  const ac = new AbortController(); ac.abort(); let e1 = null; sent = null;
  try { await f('https://a.test/x', { signal: ac.signal }); } catch (e) { e1 = e; }
  ok('an aborted signal: refused before asking', e1 && e1.name === 'AbortError' && sent === null, String(e1));
  let release; hold = new Promise((r) => { release = r; }); const ac2 = new AbortController();
  const p = f('https://a.test/x', { signal: ac2.signal }); setTimeout(() => ac2.abort(), 10); let e2 = null;
  try { await p; } catch (e) { e2 = e; } release(); hold = null;
  ok('a signal aborted while it waits: stops waiting', e2 && e2.name === 'AbortError', String(e2));
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
