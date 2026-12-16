// node tests/subencoding.cjs — S2, decoding and preparation (src/player/subs.ts decodeSubtitleDetailed, subPack.ts):
// ported from Harbor's subtitle-encoding-arabic — UTF-8 Arabic kept and healthy, Windows-1256 and ISO-8859-6 Arabic
// chosen by how readable they come out, the two too close to tell apart said doubtful, a declared non-Arabic track
// kept in its own code page, a BOM authoritative, damage lowering health — plus the language hint (a Greek or Turkish
// track's code page) and the archive limits (too many entries, a path leaving the folder, a nested archive, sizes).
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else { fails++; console.log('FAIL ' + n + (x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 300))); } };
const load = (f) => { const o = esb.buildSync({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }); const m = { exports: {} }; new Function('module', 'exports', 'require', o.outputFiles[0].text)(m, m.exports, require); return m.exports; };
const S = load('player/subs.ts'); const P = load('player/subPack.ts');
const enc = (text, cp) => { const d = new TextDecoder(cp); const map = new Map(); for (let b = 0x80; b < 0x100; b++) { const ch = d.decode(Uint8Array.of(b)); if (ch !== '\uFFFD' && !map.has(ch)) map.set(ch, b); } const out = []; for (const ch of text) { const c = ch.charCodeAt(0); if (c < 0x80) out.push(c); else if (map.has(ch)) out.push(map.get(ch)); else throw new Error(`${cp} cannot hold ${ch}`); } return Uint8Array.from(out); };
const srt = (lines) => lines.map((l, i) => `${i + 1}\n00:00:0${i * 2},000 --> 00:00:0${i * 2 + 1},500\n${l}\n`).join('\n');
const ARABIC_SRT = '1\n00:00:01,000 --> 00:00:03,000\nسلام\n';
(async () => {
  let r = S.decodeSubtitleDetailed(new TextEncoder().encode(ARABIC_SRT), undefined, 'ar-SA');
  ok('healthy UTF-8 Arabic is preserved and reported', r.encoding === 'utf-8' && r.text === ARABIC_SRT && r.healthy && r.health >= 0.72, r);
  const mixed = `${ARABIC_SRT}2\n00:00:04,000 --> 00:00:06,000\nKurokawa مرحبا 2026\n`;
  r = S.decodeSubtitleDetailed(new TextEncoder().encode(mixed), undefined, 'ar'); ok('mixed Arabic and English stays byte-for-byte UTF-8', r.encoding === 'utf-8' && r.text === mixed && r.healthy);
  const dialogue = srt(['مرحبا بالعالم', 'كيف حالك اليوم يا صديقي', 'إنه أمر صعب لكن هذا هو الطريق', 'أنا لا أعرف ما الذي حدث']);
  r = S.decodeSubtitleDetailed(enc(dialogue, 'windows-1256'), undefined, 'ara'); ok('invalid UTF-8 Arabic → Windows-1256 by scored fallback', r.encoding === 'windows-1256' && r.text === dialogue && r.healthy, r.encoding);
  r = S.decodeSubtitleDetailed(enc(dialogue, 'iso-8859-6'), undefined, 'ar'); ok('ISO-8859-6 Arabic chosen without a hint (multi-cue dialogue)', r.encoding === 'iso-8859-6' && /كيف حالك اليوم/.test(r.text) && r.healthy, { e: r.encoding, h: r.health });
  r = S.decodeSubtitleDetailed(enc(dialogue, 'iso-8859-6'), 'iso-8859-6', 'ar'); ok('an explicit ISO-8859-6 choice wins', r.encoding === 'iso-8859-6' && /مرحبا بالعالم/.test(r.text));
  const tie = new Uint8Array([...new TextEncoder().encode('1\n00:00:01,000 --> 00:00:03,000\n'), 0xe5, 0x0a]);
  r = S.decodeSubtitleDetailed(tie, undefined, 'ar'); ok('near-tied Arabic legacy decodes are not claimed healthy', r.healthy === false, r);
  const fr = new Uint8Array([...new TextEncoder().encode('1\n00:00:01,000 --> 00:00:03,000\ncaf'), 0xe9, 0x0a]);
  r = S.decodeSubtitleDetailed(fr, undefined, 'fr'); ok('a declared French track keeps Windows-1252 (Arabic candidates never displace it)', r.encoding === 'windows-1252' && /café/.test(r.text), r.encoding);
  for (const le of [true, false]) { const body = []; for (const ch of ARABIC_SRT) { const c = ch.charCodeAt(0); body.push(le ? c & 255 : c >> 8, le ? c >> 8 : c & 255); } const b = Uint8Array.from([...(le ? [0xff, 0xfe] : [0xfe, 0xff]), ...body]); r = S.decodeSubtitleDetailed(b, undefined, 'ar'); ok(`UTF-16${le ? 'LE' : 'BE'} BOM is authoritative`, r.encoding === (le ? 'utf-16le' : 'utf-16be') && r.text === ARABIC_SRT, r.encoding); }
  // (A page picked by hand is one setting kept for every later file: a UTF-8 or BOM file is still read as such, as mpv does; «+page» forces it.)
  r = S.decodeSubtitleDetailed(new TextEncoder().encode(dialogue), 'windows-1256', 'ar'); ok('a picked Windows-1256 leaves a UTF-8 file UTF-8', r.encoding === 'utf-8' && r.text === dialogue, r.encoding);
  { const body = []; for (const ch of ARABIC_SRT) { const c = ch.charCodeAt(0); body.push(c & 255, c >> 8); } r = S.decodeSubtitleDetailed(Uint8Array.from([0xff, 0xfe, ...body]), 'windows-1256', 'ar'); ok('a picked Windows-1256 leaves a UTF-16LE BOM file UTF-16LE', r.encoding === 'utf-16le' && r.text === ARABIC_SRT, r.encoding); }
  r = S.decodeSubtitleDetailed(enc(dialogue, 'windows-1256'), 'windows-1256', 'ar'); ok('a picked Windows-1256 still reads Windows-1256 bytes', r.encoding === 'windows-1256' && r.text === dialogue, r.encoding);
  r = S.decodeSubtitleDetailed(new TextEncoder().encode(dialogue), '+windows-1256', 'ar'); ok('«+windows-1256» forces the page on UTF-8 bytes', r.encoding === 'windows-1256' && r.text !== dialogue, r.encoding);
  r = S.decodeSubtitleDetailed(new TextEncoder().encode(`${ARABIC_SRT}\uFFFD\u0001`), undefined, 'ar'); ok('replacement and control damage lowers health', r.encoding === 'utf-8' && r.healthy === false, r.health);
  // (The language hint: Greek and Turkish have code pages the byte guess has no rule for.)
  const greek = srt(['Αυτή η λεπίδα έχει σκοτεινό παρελθόν.', 'Έχυσε πολύ αθώο αίμα.', 'Τι ψάχνεις;']);
  r = S.decodeSubtitleDetailed(enc(greek, 'windows-1253'), undefined, 'el'); ok('a Greek track: its code page from the language (cp1253)', r.encoding === 'windows-1253' && r.text === greek, r.encoding);
  const turkish = srt(['Bu bıçağın karanlık bir geçmişi var.', 'Çok fazla masum kan döktü.', 'Ne arıyorsun? Şimdi değil.']);
  r = S.decodeSubtitleDetailed(enc(turkish, 'windows-1254'), undefined, 'tur'); ok('a Turkish track: cp1254 (ı, ş, ğ read right)', r.encoding === 'windows-1254' && r.text === turkish, r.encoding);
  ok('no hint: the byte guess as before (Hebrew cp1255)', S.decodeSubtitle(enc(srt(['להב זה בעל עבר אפל.', 'מה את מחפשת?', 'אני מחפשת דרקון.']), 'windows-1255')).includes('דרקון'));
  ok('legacy code page by language: ru → 1251, sr → 1250, he → 1255, unknown → none', S.legacyCodepageFor('ru') === 'windows-1251' && S.legacyCodepageFor('srp') === 'windows-1250' && S.legacyCodepageFor('heb') === 'windows-1255' && S.legacyCodepageFor('xx') === undefined);
  // ---- preparation limits (Harbor prepare.ts)
  ok('limits as Harbor: 12 MB download, 32 MB unpacked, 100 entries, 4 MB a subtitle', P.SUB_LIMITS.networkBytes === 12 * 1024 * 1024 && P.SUB_LIMITS.archiveInflatedBytes === 32 * 1024 * 1024 && P.SUB_LIMITS.archiveEntries === 100 && P.SUB_LIMITS.subtitleFileBytes === 4 * 1024 * 1024);
  ok('unsafe archive paths refused', ['/etc/x.srt', 'C:/x.srt', 'a/../../x.srt', 'a\\..\\x.srt', 'x\0.srt', ''].every((n) => !P.safeArchivePath(n)) && ['a/b.srt', 'Subs/Ep 01.ass', 'a..b.srt'].every((n) => P.safeArchivePath(n)));
  const zip = (entries) => { const parts = []; const cent = []; let off = 0; for (const [name, data] of entries) { const nb = Buffer.from(name); const d = Buffer.from(data); const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0, 8); h.writeUInt32LE(0, 14); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(d.length, 22); h.writeUInt16LE(nb.length, 26); parts.push(h, nb, d); const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(d.length, 24); c.writeUInt16LE(nb.length, 28); c.writeUInt32LE(off, 42); cent.push(c, nb); off += 30 + nb.length + d.length; } const cd = Buffer.concat(cent); const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(entries.length, 8); e.writeUInt16LE(entries.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16); return new Uint8Array(Buffer.concat([...parts, cd, e])); };
  const one = srt(['Hello', 'World']);
  let files = await P.unpackSubtitle('x.zip', zip([['Show - 01.srt', one], ['Show - 02.srt', one], ['readme.txt', 'hi']]), 2);
  ok('a normal archive: its subtitles, this episode first', files.length === 2 && files[0].name === 'Show - 02.srt', files.map((f) => f.name));
  const refused = async (z) => { try { await P.unpackSubtitle('x.zip', z); return ''; } catch (e) { return e.reason ?? String(e); } };
  ok('more than 100 entries refused whole', (await refused(zip(Array.from({ length: 101 }, (_, i) => [`e${i}.srt`, one])))) === 'too-many-entries');
  ok('a path leaving the folder refused whole', (await refused(zip([['../evil.srt', one]]))) === 'unsafe-path');
  ok('a nested archive refused whole', (await refused(zip([['a.srt', one], ['more.zip', 'PK']]))) === 'nested-archive');
  files = await P.unpackSubtitle('x.zip', zip([['big.srt', 'x'.repeat(4 * 1024 * 1024 + 1)], ['ok.srt', one]]));
  ok('an SRT over 4 MB left out, the rest kept', files.length === 1 && files[0].name === 'ok.srt', files.map((f) => f.name));
  // (Harbor's mpv.rs: a gzip read only up to the limit, another archive inside refused, what came out checked again; a download over 12 MB refused.)
  const zlib = require('node:zlib');
  const bomb = zlib.gzipSync(Buffer.alloc(33 * 1024 * 1024, 0x41));
  const gzr = async (b) => { try { await P.unpackSubtitle('x.srt.gz', new Uint8Array(b)); return ''; } catch (e) { return e.reason ?? String(e); } };
  ok('a gzip unpacking past 32 MB refused (read stops there)', (await gzr(bomb)) === 'inflated-limit');
  ok('a gzip holding a zip refused (nested)', (await gzr(zlib.gzipSync(zip([['a.srt', one]])))) === 'nested-archive');
  ok('a plain gzip subtitle opened', (await P.unpackSubtitle('a.srt.gz', new Uint8Array(zlib.gzipSync(Buffer.from(one))))).length === 1);
  files = await P.unpackSubtitle('x.zip', zip([['inner.srt', zip([['a.srt', one]])], ['ok.srt', one]]));
  ok('an entry named .srt that is itself an archive left out', files.length === 1 && files[0].name === 'ok.srt', files.map((f) => f.name));
  const dl = (n) => { try { P.checkDownload(new Uint8Array(n)); return ''; } catch (e) { return e.reason; } };
  ok('a download: 12 MB taken, one byte more refused', dl(12 * 1024 * 1024) === '' && dl(12 * 1024 * 1024 + 1) === 'network-limit');
  console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
