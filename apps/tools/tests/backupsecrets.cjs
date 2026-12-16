// node tests/backupsecrets.cjs: the settings backups (src/backup.ts) in node with a storage made here —
//   · no secret inside kt.settings goes into either file (aria2's secret, the local API's token, the Hugging Face token,
//     the TMDB key, a media server's password and token, an add-on's key), the rest of the settings does;
//   · a restore keeps this device's secrets where the file has none, and an older file's own secrets still come back;
//   · the full backup is saved through the app's saveText (a phone's web view drops a page's own download);
//   · what the running app writes between the restore and the reload is put back as the page goes.
const path = require('node:path'); const esb = require('esbuild');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); if (!c) fails++; };
class Mem { constructor() { this.m = new Map(); } get length() { return this.m.size; } key(i) { return [...this.m.keys()][i] ?? null; } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }
const saved = [];
(async () => {
const out = await esb.build({ entryPoints: [path.join(__dirname, '..', 'src/backup.ts')], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent',
  plugins: [{ name: 'stub', setup(b) { b.onResolve({ filter: /^\.\/native$/ }, (a) => ({ path: a.path, namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const saveText = async (name, text) => { globalThis.__saved.push({ name, text }); return "/sdcard/Download/Kurokawa/" + name; };' })); } }] });
globalThis.__saved = saved; globalThis.localStorage = new Mem(); globalThis.window = new EventTarget();
const m = {}; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports = {}, require); const B = m.exports;
const SECRETS = ['S3CRETaria', 'T0KENlocal', 'HFt0ken', 'TMDBk3y', 'PASSw0rd', 'JFt0ken', 'DEBRIDk3y'];
const S = { theme: 'dark', aria2: { url: 'http://127.0.0.1:6800/jsonrpc', secret: 'S3CRETaria', use: true }, localApi: { on: true, token: 'T0KENlocal', port: 9000 }, hf: { endpoint: 'https://huggingface.co', token: 'HFt0ken', folder: '' }, pluginTmdbKey: 'TMDBk3y',
  mediaServers: [{ id: 'm1', type: 'jellyfin', name: 'Home', url: 'http://nas', user: 'me', pass: 'PASSw0rd', token: 'JFt0ken' }], addonSettings: { debrid: { apiKey: 'DEBRIDk3y', quality: '1080p' } } };
localStorage.setItem('kt.settings', JSON.stringify(S)); localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.player', '{"subSize":120}');
{
  const small = B.backupText(); const full = B.fullBackupText('0.0.0');
  ok('the settings backup carries none of the secrets', SECRETS.every((x) => !small.includes(x)), SECRETS.filter((x) => small.includes(x)));
  ok('the full backup carries none of the secrets', SECRETS.every((x) => !full.includes(x)), SECRETS.filter((x) => full.includes(x)));
  const fs = JSON.parse(JSON.parse(full).data['kt.settings']);
  ok('the rest of the settings is there (theme, aria2 url, the server without its password, the add-on\'s choice)', fs.theme === 'dark' && fs.aria2.url.includes('6800') && fs.mediaServers[0].user === 'me' && fs.addonSettings.debrid.quality === '1080p' && JSON.parse(full).data['kr.lang'] === 'en');
  // the full backup saved through the app
  saved.length = 0; const p = await B.saveFullBackup('0.0.0');
  ok('the full backup goes through saveText, and says where', saved.length === 1 && /^kurokawa-tools-.*\.json$/.test(saved[0].name) && JSON.parse(saved[0].text).kurokawa === 'tools-backup' && !!p, saved.map((x) => x.name));
  // restored on this device: its secrets kept
  const data = JSON.parse(full).data; const changed = JSON.parse(data['kt.settings']); changed.theme = 'light'; data['kt.settings'] = JSON.stringify(changed);
  B.applyRestore(data, true);
  const after = JSON.parse(localStorage.getItem('kt.settings'));
  ok('restored: the file\'s settings taken (theme)', after.theme === 'light');
  ok('restored: this device\'s secrets kept', after.aria2.secret === 'S3CRETaria' && after.localApi.token === 'T0KENlocal' && after.hf.token === 'HFt0ken' && after.pluginTmdbKey === 'TMDBk3y' && after.mediaServers[0].pass === 'PASSw0rd' && after.mediaServers[0].token === 'JFt0ken' && after.addonSettings.debrid.apiKey === 'DEBRIDk3y', after);
  // a write by the app's old memory before the reload: put back as the page goes
  localStorage.setItem('kt.settings', JSON.stringify(S)); window.dispatchEvent(new Event('pagehide'));
  ok('a write between the restore and the reload is undone as the page goes', JSON.parse(localStorage.getItem('kt.settings')).theme === 'light');
  // an older file that still carries a secret: it comes back
  const old = { 'kt.settings': JSON.stringify({ theme: 'dark', aria2: { url: 'x', secret: 'OLDsecret', use: true } }) };
  localStorage.setItem('kt.settings', JSON.stringify({ theme: 'dark', aria2: { url: 'x', secret: '', use: true } }));
  B.applyRestore(old);
  ok('an older file\'s own secret, where this device has none, is restored', JSON.parse(localStorage.getItem('kt.settings')).aria2.secret === 'OLDsecret');
  console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
}
})();
