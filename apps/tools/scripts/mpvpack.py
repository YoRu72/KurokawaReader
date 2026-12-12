#!/usr/bin/env python3
"""mpv on Android: libmpv and its libraries as mpv-android builds them (github.com/mpv-android/mpv-android — MIT; its
libmpv and FFmpeg under the GPL, their sources there), taken from the APKs of one pinned release, each checked against
its SHA-256 before anything is read from it.

  mpvpack.py --bundle <jniLibs>   lib/<abi>/*.so into <jniLibs>/<abi>/ — the APK ships them (mpv is the only player).
  mpvpack.py <out>                the repair pack per ABI (usr/lib/*.so, with the notice), added to
                                  <out>/KurokawaTools-packs.json (packs.mpv.<abi>, versions.mpv) — the app fetches it
                                  only when the APK's own libraries are missing or do not load.
  --cache <dir>                   the downloaded APKs kept there (both steps of one run download once)."""
import hashlib, json, os, shutil, sys, tempfile, time, urllib.request, zipfile

REPO = 'mpv-android/mpv-android'
TAG = '2026-09-17'
# (The release's own per-ABI APKs and the SHA-256 GitHub lists for each. A new release: its tag and these three.)
APKS = {
    'arm64-v8a': ('app-default-arm64-v8a-release.apk', '0b0e0a534dd6b8d2b117f06952e0600064ad97702e48bff02543e3e32107803d'),
    'armeabi-v7a': ('app-default-armeabi-v7a-release.apk', '30c63f5528530f56cdece5d6466c749976f01bdcd8c8e67ae76e70a54b7243aa'),
    'x86_64': ('app-default-x86_64-release.apk', '347cef5d0c2fe76ec95e19685597ad5d208e5309cc0642d51ae656b125ce1d07'),
}
NOTICE = f"""libmpv and the libraries with it, as built by mpv-android ({TAG}): https://github.com/{REPO}
mpv-android is under the MIT licence; mpv and FFmpeg (built with --enable-gpl --enable-version3) are under the GPL,
the other libraries under their own licences (see the app's NOTICE.md).
Their sources: https://github.com/{REPO}/tree/{TAG}/buildscripts (and the projects it fetches).
"""

def sha(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for b in iter(lambda: f.read(1 << 20), b''): h.update(b)
    return h.hexdigest()

def fetch(abi, cache):
    name, want = APKS[abi]; dst = os.path.join(cache, name)
    if os.path.isfile(dst) and sha(dst) == want: return dst
    url = f'https://github.com/{REPO}/releases/download/{TAG}/{name}'
    for i in range(3):
        try:
            with urllib.request.urlopen(url, timeout=120) as r, open(dst + '.part', 'wb') as f: shutil.copyfileobj(r, f, 1 << 20)
            break
        except Exception as e:
            if i == 2: raise
            print(f'  {name}: {e}; again in 20 s'); time.sleep(20)
    got = sha(dst + '.part')
    if got != want: os.remove(dst + '.part'); sys.exit(f'{name}: SHA-256 {got}, expected {want}')
    os.replace(dst + '.part', dst); return dst

def libs(apk, abi):
    with zipfile.ZipFile(apk) as z:
        out = {os.path.basename(n): z.read(n) for n in z.namelist() if n.startswith(f'lib/{abi}/') and n.endswith('.so')}
    if 'libmpv.so' not in out or 'libplayer.so' not in out: sys.exit(f'{abi}: libmpv.so or libplayer.so not in {os.path.basename(apk)}')
    return out

def main(argv):
    cache = None
    if '--cache' in argv: i = argv.index('--cache'); cache = argv[i + 1]; del argv[i:i + 2]; os.makedirs(cache, exist_ok=True)
    tmp = None if cache else tempfile.mkdtemp(); cache = cache or tmp
    try:
        print('mpv-android', TAG)
        if argv and argv[0] == '--bundle':
            jni = argv[1]
            for abi in APKS:
                d = os.path.join(jni, abi); os.makedirs(d, exist_ok=True); ls = libs(fetch(abi, cache), abi)
                for n, b in ls.items(): open(os.path.join(d, n), 'wb').write(b)
                print(f'  {abi}: {len(ls)} libraries, {sum(len(b) for b in ls.values()) / 1048576:.1f} MB')
            return
        out = argv[0] if argv else 'out'
        manifest_path = os.path.join(out, 'KurokawaTools-packs.json'); m = json.load(open(manifest_path))
        m.setdefault('packs', {})['mpv'] = {}; m.setdefault('versions', {})['mpv'] = TAG
        for abi in APKS:
            ls = libs(fetch(abi, cache), abi); f = f'{out}/KurokawaTools-pack-mpv-{TAG}-{abi}.zip'
            with zipfile.ZipFile(f, 'w', zipfile.ZIP_DEFLATED) as zo:
                for n, b in ls.items(): zo.writestr('usr/lib/' + n, b)
                zo.writestr('NOTICE.txt', NOTICE)
            m['packs']['mpv'][abi] = {'file': os.path.basename(f), 'size': os.path.getsize(f), 'sha256': sha(f)}
            print(f'  {abi}: {len(ls)} libraries, {os.path.getsize(f) / 1048576:.1f} MB')
        json.dump(m, open(manifest_path, 'w'), indent=1)
    finally:
        if tmp: shutil.rmtree(tmp, ignore_errors=True)

if __name__ == '__main__': main(sys.argv[1:])
