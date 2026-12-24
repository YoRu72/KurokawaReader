#!/usr/bin/env python3
"""The manga engine's packs (.github/workflows/pack-manga.yml), each unpacked by the app into its packs folder. Standard
library only. For a computer: core/kt-manga as a program of its own with the parts of Java it needs, one gzipped tar. For
a phone: the same engine as Android's own kind of code, one ZIP for every processor.

  mangapack.py phone <pack> <api-versions.xml> <out>   pack: what engine-android's task «pack» made; the list: an SDK platform's
  mangapack.py build <libs> <jdk> <key> <out>   libs: engine-desktop's «installDist» lib folder; key: win32-x64, linux-x64
  mangapack.py try <pack.gz> [new folder]       unpacks it and starts it the way the app does; nothing is asked of any site
  mangapack.py merge <packs.json> <artifacts>   its entry put into the release's packs file

What is in a computer's: runtime/ (made by jlink from the JDK given, its licences in runtime/legal), app/ (the engine's JAR files),
engine.args (how Java is started; read by desktop-tauri/src-tauri/src/manga.rs) and licences/. In a phone's: engine.jar
(loaded by native/android/KtMangaService.java), lib/<processor>/ and licences/."""
import gzip, hashlib, io, json, os, shutil, subprocess, sys, tarfile, tempfile, time, urllib.request, urllib.error, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
KT = os.path.join(HERE, '..', 'core', 'kt-manga')
MODULES = 'java.base,java.desktop,java.logging,java.naming,java.xml,jdk.charsets,jdk.crypto.ec,jdk.localedata,jdk.unsupported'
# (The languages sites write their dates in.)
LANGS = 'en,ar,ja,ko,zh,bg,ca,cs,da,de,el,es,fa,fi,fr,he,hi,hr,hu,id,it,lt,ms,nl,no,pl,pt,ro,ru,sk,sr,sv,th,tr,uk,vi'
# The natives of each system inside the JAR files: only this one's are kept.
NATIVE = {'win32-x64': ('jni/windows_x64/', 'jni/amd64/zstd-kmp.dll'), 'linux-x64': ('jni/linux_x64/', 'jni/amd64/libzstd-kmp.so')}
# (Pictures of a long strip put together are large; what is free goes back to the system. In engine.args a path is seen
# from the pack's own folder, which is where the app starts it.)
ARGS = ['-Xms24m', '-Xmx768m', '-XX:+UseSerialGC', '-XX:MinHeapFreeRatio=10', '-XX:MaxHeapFreeRatio=25', '-XX:-UsePerfData',
        '-Djava.awt.headless=true', '-Djava.net.useSystemProxies=true', '-cp', 'app/*', 'app.kurokawa.manga.desk.MainKt']


def clean_env():
    return {k: v for k, v in os.environ.items() if k not in ('JAVA_TOOL_OPTIONS', '_JAVA_OPTIONS', 'JDK_JAVA_OPTIONS', 'CLASSPATH')}


def jar(src, dst, keep):
    """The same JAR without the other systems' natives, and without the times it was made at."""
    with zipfile.ZipFile(src) as a, zipfile.ZipFile(dst, 'w') as b:
        for n in sorted(a.namelist()):
            if n.endswith('/') or (n.endswith(('.dll', '.so', '.dylib')) and not n.startswith(keep)):
                continue
            # (Stored: the pack is compressed as a whole, which is smaller, and Java starts sooner.)
            b.writestr(zipfile.ZipInfo(n, (1980, 2, 1, 0, 0, 0)), a.read(n))


def build(libs, jdk, key, out):
    if key not in NATIVE:
        raise SystemExit('no pack for ' + key)
    os.makedirs(out, exist_ok=True)
    exe = '.exe' if key.startswith('win32') else ''
    tmp = tempfile.mkdtemp()
    try:
        top = os.path.join(tmp, 'pack')
        os.makedirs(os.path.join(top, 'app'))
        run = os.path.join(top, 'runtime')
        subprocess.run([os.path.join(jdk, 'bin', 'jlink' + exe), '--module-path', os.path.join(jdk, 'jmods'), '--add-modules', MODULES, '--include-locales=' + LANGS,
                        '--strip-debug', '--no-header-files', '--no-man-pages', '--output', run], check=True, env=clean_env())
        for f in os.listdir(os.path.join(run, 'bin')):
            # (Java's own small tools. On Windows its libraries are in the same folder.)
            if f.split('.')[0] in ('keytool', 'rmiregistry', 'jrunscript') or (exe and f == 'javaw.exe'):
                os.remove(os.path.join(run, 'bin', f))
        for f in sorted(os.listdir(libs)):
            if f.endswith('.jar'):
                jar(os.path.join(libs, f), os.path.join(top, 'app', f), NATIVE[key])
        with open(os.path.join(top, 'engine.args'), 'w', newline='\n') as f:
            f.write('\n'.join('"%s"' % a if '*' in a else a for a in ARGS) + '\n')
        shutil.copytree(os.path.join(KT, 'LICENSES'), os.path.join(top, 'licences'))
        shutil.copy(os.path.join(KT, 'NOTICE.md'), os.path.join(top, 'licences', 'NOTICE.md'))
        with open(os.path.join(run, 'release')) as f:
            java = dict(l.strip().split('=', 1) for l in f if '=' in l)['JAVA_VERSION'].strip('"')
        files = []
        for d, _, names in os.walk(top):
            files += [os.path.relpath(os.path.join(d, n), top).replace(os.sep, '/') for n in names]
        raw = io.BytesIO()
        with tarfile.open(fileobj=raw, mode='w', format=tarfile.USTAR_FORMAT) as t:
            for n in sorted(files):
                p = os.path.join(top, *n.split('/'))
                i = tarfile.TarInfo(n)
                # (A link among Java's licences is written as the file it leads to.)
                i.size = os.path.getsize(p)
                i.mode = 0o755 if n.startswith('runtime/bin/') or n.endswith(('jspawnhelper', '.so')) else 0o644
                with open(p, 'rb') as f:
                    t.addfile(i, f)
        body = raw.getvalue()
        # (Its version is what is in it: an app that comes with the same engine again does not fetch it again.)
        version = java + '-' + hashlib.sha256(body).hexdigest()[:12]
        name = 'KurokawaTools-pack-manga-%s.gz' % key
        path = os.path.join(out, name)
        with open(path, 'wb') as f, gzip.GzipFile(filename='', mode='wb', fileobj=f, compresslevel=9, mtime=0) as z:
            z.write(body)
        with open(path, 'rb') as f:
            sha = hashlib.sha256(f.read()).hexdigest()
        with open(os.path.join(out, 'manga-%s.packpart.json' % key), 'w') as f:
            json.dump({key: {'file': name, 'size': os.path.getsize(path), 'sha256': sha, 'version': version}}, f)
        print('%s: %.1f MB, %.1f MB unpacked (%d files), version %s' % (name, os.path.getsize(path) / 1e6, len(body) / 1e6, len(files), version))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


# The processors of the app's own APK (native/android/overlay.mjs), and the oldest Android the engine is made for.
PHONES = ['arm64-v8a', 'armeabi-v7a', 'x86_64']
OLDEST = 26


def phone(src, versions, out):
    sys.path.insert(0, HERE)
    import dexrefs
    gone = dexrefs.missing(os.path.join(src, 'engine.jar'), versions, OLDEST)
    if gone:
        raise SystemExit('Android %d has no\n  %s' % (OLDEST, '\n  '.join(gone)))
    os.makedirs(out, exist_ok=True)
    files = {'engine.jar': os.path.join(src, 'engine.jar'), 'licences/NOTICE.md': os.path.join(KT, 'NOTICE.md')}
    for f in os.listdir(os.path.join(KT, 'LICENSES')):
        files['licences/' + f] = os.path.join(KT, 'LICENSES', f)
    for abi in PHONES:
        libs = os.listdir(os.path.join(src, 'lib', abi))
        if sorted(libs) != ['libquickjs.so', 'libzstd-kmp.so']:
            raise SystemExit('lib/%s has %s' % (abi, libs))
        files.update({'lib/%s/%s' % (abi, f): os.path.join(src, 'lib', abi, f) for f in libs})
    name = 'KurokawaTools-pack-manga-android.zip'
    path = os.path.join(out, name)
    sums = hashlib.sha256()
    with zipfile.ZipFile(path, 'w') as z:
        for n in sorted(files):
            with open(files[n], 'rb') as f:
                body = f.read()
            sums.update(n.encode() + b'\0' + hashlib.sha256(body).digest())
            z.writestr(zipfile.ZipInfo(n, (1980, 2, 1, 0, 0, 0)), body, zipfile.ZIP_DEFLATED, 9)
    with open(path, 'rb') as f:
        sha = hashlib.sha256(f.read()).hexdigest()
    entry = {'file': name, 'size': os.path.getsize(path), 'sha256': sha, 'version': 'a%d-%s' % (OLDEST, sums.hexdigest()[:12])}
    # (By processor, as a phone asks for it: a computer without a pack of its own must not be given this one.)
    with open(os.path.join(out, 'manga-android.packpart.json'), 'w') as f:
        json.dump({abi: entry for abi in PHONES}, f)
    print('%s: %.1f MB, %.1f MB unpacked (%d files), version %s' % (name, entry['size'] / 1e6, sum(os.path.getsize(p) for p in files.values()) / 1e6, len(files), entry['version']))


def try_it(pack, to=None):
    own = to is None
    top = to or tempfile.mkdtemp()
    data = tempfile.mkdtemp()
    try:
        with gzip.open(pack) as z, tarfile.open(fileobj=z, mode='r|') as t:
            for i in t:
                if not i.isfile() or i.name.startswith('/') or '..' in i.name.split('/'):
                    raise SystemExit('not a plain file in the pack: ' + i.name)
                p = os.path.join(top, *i.name.split('/'))
                os.makedirs(os.path.dirname(p), exist_ok=True)
                with open(p, 'wb') as f:
                    shutil.copyfileobj(t.extractfile(i), f)
                os.chmod(p, i.mode)
        java = os.path.join(top, 'runtime', 'bin', 'java' + ('.exe' if os.name == 'nt' else ''))
        subprocess.run([java, '@engine.args', '--check'], cwd=top, env=clean_env(), check=True, timeout=120)
        begun = time.time()
        p = subprocess.Popen([java, '@engine.args'], cwd=top, env=clean_env(), stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        try:
            p.stdin.write((json.dumps({'data': os.path.join(data, 'data'), 'cache': os.path.join(data, 'cache'), 'ua': 'Pack/1.0', 'repos': []}) + '\n').encode())
            p.stdin.flush()
            said = json.loads(p.stdout.readline())
            took = time.time() - begun
            url = 'http://127.0.0.1:%d/sources' % said['port']
            ask = urllib.request.build_opener(urllib.request.ProxyHandler({}))
            with ask.open(urllib.request.Request(url, headers={'X-Key': said['key']}), timeout=30) as r:
                assert r.status == 200
            try:
                ask.open(urllib.request.Request(url), timeout=30)
                raise SystemExit('it answers without its key')
            except urllib.error.HTTPError as e:
                assert e.code == 403, e.code
            p.stdin.close()
            assert p.wait(timeout=10) == 0
        finally:
            if p.poll() is None:
                p.kill()
        print('the pack runs: ready after %.1f s, ends with the app' % took)
    finally:
        shutil.rmtree(data, ignore_errors=True)
        if own:
            shutil.rmtree(top, ignore_errors=True)


def merge(packs, art):
    with open(packs) as f:
        m = json.load(f)
    took = {}
    for d, _, names in os.walk(art):
        for n in names:
            if n.startswith('manga-') and n.endswith('.packpart.json'):
                p = os.path.join(d, n)
                with open(p) as f:
                    part = json.load(f)
                for e in part.values():
                    with open(os.path.join(d, e['file']), 'rb') as f:
                        if hashlib.sha256(f.read()).hexdigest() != e['sha256']:
                            raise SystemExit(e['file'] + ' is not the file its entry describes')
                took.update(part)
                os.remove(p)
    if not took:
        raise SystemExit('no manga pack')
    m['packs'].setdefault('manga', {}).update(took)
    with open(packs, 'w') as f:
        json.dump(m, f, indent=1)
    print('manga:', sorted(took))


if __name__ == '__main__':
    do = {'phone': (phone, 3, 3), 'build': (build, 4, 4), 'try': (try_it, 1, 2), 'merge': (merge, 2, 2)}.get(sys.argv[1] if len(sys.argv) > 1 else '')
    if not do or not do[1] <= len(sys.argv) - 2 <= do[2]:
        raise SystemExit(__doc__)
    do[0](*sys.argv[2:])
