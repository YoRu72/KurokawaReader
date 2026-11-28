#!/usr/bin/env python3
"""The High-quality GIF add-on's pack (.github/workflows/pack-gif.yml): small steps of the build job, standard
library only, so every runner (Windows, macOS, Linux) runs the same code.

  gifpack.py frames <dir> <n> <w> <h>        n made-up PNG frames (a moving bar on a gradient, each one different)
  gifpack.py count <file.gif>                 prints the GIF's frame count and loop block («frames=N loop=L»)
  gifpack.py help <help.txt> <flag>...        every flag must appear in the program's help text (exit 1 if one does not)
  gifpack.py desktop <bin> <key> <out>        <out>/KurokawaTools-pack-gif-<key>.gz (the program alone, gzipped) and
                                              <out>/gif-<key>.packpart.json — what the PC shell installs (vtffmpeg.rs)
  gifpack.py android <bin> <abi> <src> <out>  <out>/KurokawaTools-pack-gif-<abi>.zip (bin/gif-encoder, LICENSE,
                                              SOURCE.txt) and <out>/gif-<abi>.packpart.json — what KtPacks installs
  gifpack.py source <src> <repo> <tag> <commit> <out>   SOURCE.txt (where the exact source is) into <out>
  gifpack.py credits <repo> <tag> <commit> <licence> <out>   <out>/gif.credits.json (merged into the packs file)
  gifpack.py merge <packs.json> <dir>         every gif-*.packpart.json and gif.credits.json under <dir> merged into
                                              packs.gif / versions.gif / credits.gif of the packs file
Run by the workflow; tests/gifaddon.cjs runs frames / count / desktop / merge locally on made-up data."""
import glob, gzip, hashlib, json, os, struct, sys, zipfile, zlib


def png(path, w, h, rgb):
    raw = b''.join(b'\x00' + bytes(rgb[y * w * 3:(y + 1) * w * 3]) for y in range(h))
    def chunk(t, d):
        c = struct.pack('>I', len(d)) + t + d
        return c + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    data = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 6)) + chunk(b'IEND', b'')
    open(path, 'wb').write(data)


def frames(d, n, w, h):
    os.makedirs(d, exist_ok=True)
    for i in range(n):
        px = bytearray(w * h * 3)
        bar = (i * max(1, w // n)) % w
        for y in range(h):
            for x in range(w):
                o = (y * w + x) * 3
                if abs(x - bar) < max(2, w // 16):
                    px[o:o + 3] = b'\xf0\xf0\xf0'
                else:
                    px[o], px[o + 1], px[o + 2] = (x * 255 // w), (y * 255 // h), ((i * 37) % 200) + 30
        png(os.path.join(d, 'frame%06d.png' % (i + 1)), w, h, px)
    print('frames', n, w, h)


def gif_count(path):
    b = open(path, 'rb').read()
    if b[:6] not in (b'GIF87a', b'GIF89a'):
        raise SystemExit('not a GIF')
    p = 13
    if b[10] & 0x80:
        p += 3 * (1 << ((b[10] & 7) + 1))
    n, loop = 0, None

    def skip(q):
        while b[q]:
            q += b[q] + 1
        return q + 1
    while p < len(b) and b[p] != 0x3b:
        if b[p] == 0x21 and b[p + 1] == 0xff:
            if b[p + 3:p + 14] == b'NETSCAPE2.0':
                loop = b[p + 16] | (b[p + 17] << 8)
            p = skip(p + 14)
        elif b[p] == 0x21:
            p = skip(p + 2)
        elif b[p] == 0x2c:
            n += 1
            q = p + 10
            if b[p + 9] & 0x80:
                q += 3 * (1 << ((b[p + 9] & 7) + 1))
            p = skip(q + 1)
        else:
            raise SystemExit('broken GIF at %d' % p)
    return n, loop


def sha(b):
    return hashlib.sha256(b).hexdigest()


def part(out, key, name, packed, raw):
    entry = {key: {'file': name, 'size': len(packed), 'sha256': sha(packed), 'unpacked': len(raw), 'unpackedSha256': sha(raw)}}
    json.dump(entry, open(os.path.join(out, 'gif-%s.packpart.json' % key), 'w'))
    print(key, name, len(packed), sha(packed))


def main():
    a = sys.argv[1:]
    if not a:
        raise SystemExit(__doc__)
    cmd = a[0]
    if cmd == 'frames':
        frames(a[1], int(a[2]), int(a[3]), int(a[4]))
    elif cmd == 'count':
        n, loop = gif_count(a[1])
        print('frames=%d loop=%s' % (n, 'none' if loop is None else loop))
    elif cmd == 'help':
        text = open(a[1], encoding='utf-8', errors='replace').read()
        missing = [f for f in a[2:] if f not in text]
        if missing:
            print('::error::not in the program\'s help: ' + ' '.join(missing))
            raise SystemExit(1)
        print('every flag is in the help:', ' '.join(a[2:]))
    elif cmd == 'desktop':
        raw = open(a[1], 'rb').read()
        os.makedirs(a[3], exist_ok=True)
        name = 'KurokawaTools-pack-gif-%s.gz' % a[2]
        packed = gzip.compress(raw, 9, mtime=0)
        open(os.path.join(a[3], name), 'wb').write(packed)
        part(a[3], a[2], name, packed, raw)
    elif cmd == 'android':
        raw = open(a[1], 'rb').read()
        os.makedirs(a[4], exist_ok=True)
        name = 'KurokawaTools-pack-gif-%s.zip' % a[2]
        path = os.path.join(a[4], name)
        with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
            zi = zipfile.ZipInfo('bin/gif-encoder', (1980, 1, 1, 0, 0, 0))
            zi.external_attr = 0o100755 << 16
            zi.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(zi, raw)
            for f in ('LICENSE', 'SOURCE.txt'):
                zf = zipfile.ZipInfo(f, (1980, 1, 1, 0, 0, 0))
                zf.compress_type = zipfile.ZIP_DEFLATED
                z.writestr(zf, open(os.path.join(a[3], f), 'rb').read())
        part(a[4], a[2], name, open(path, 'rb').read(), raw)
    elif cmd == 'source':
        src, repo, tag, commit, out = a[1:6]
        os.makedirs(out, exist_ok=True)
        open(os.path.join(out, 'SOURCE.txt'), 'w').write(
            'The High-quality GIF add-on of Kurokawa Tools is this program, built without changes from its own source:\n'
            'repository: %s\ntag: %s\ncommit: %s\nlicence: see LICENSE (GNU Affero General Public License, version 3 or later)\n'
            'built by: .github/workflows/pack-gif.yml of https://github.com/kawafurina/Kurokawapersonalstuff\n' % (repo, tag, commit))
        print(open(os.path.join(out, 'SOURCE.txt')).read())
    elif cmd == 'credits':
        repo, tag, commit, lic, out = a[1:6]
        os.makedirs(out, exist_ok=True)
        json.dump({'name': repo.rstrip('/').split('/')[-1], 'source': repo, 'licence': lic, 'tag': tag, 'commit': commit}, open(os.path.join(out, 'gif.credits.json'), 'w'))
    elif cmd == 'merge':
        m = json.load(open(a[1])) if os.path.exists(a[1]) else {'packs': {}}
        took = 0
        for p in sorted(glob.glob(os.path.join(a[2], '**', 'gif-*.packpart.json'), recursive=True)):
            m.setdefault('packs', {}).setdefault('gif', {}).update(json.load(open(p)))
            os.remove(p)
            took += 1
        for p in glob.glob(os.path.join(a[2], '**', 'gif.credits.json'), recursive=True):
            c = json.load(open(p))
            m.setdefault('credits', {})['gif'] = c
            m.setdefault('versions', {})['gif'] = c.get('tag') or '1'
            os.remove(p)
        json.dump(m, open(a[1], 'w'), indent=1)
        print('gif pack entries:', sorted(m.get('packs', {}).get('gif', {})), 'merged', took)
    else:
        raise SystemExit(__doc__)


if __name__ == '__main__':
    main()
