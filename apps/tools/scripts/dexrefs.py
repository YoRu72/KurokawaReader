#!/usr/bin/env python3
"""Whether everything a dex file asks Android for is there on the oldest Android it is meant for. Standard library only.

  dexrefs.py <engine.jar or classes.dex> <api-versions.xml of an Android platform> <oldest API>

A class or a method that is missing there is seen neither when the file is built nor on a new phone: on an old one it
ends whatever needed it. What is asked for only after a look at the phone stands in KNOWN, with who does that."""
import fnmatch, struct, sys, xml.etree.ElementTree as ET, zipfile

KNOWN = [
    # Of the file's own making: what a compiler writes beside the code, and what only a compiler reads.
    'class dalvik/annotation/*', 'class org/jspecify/annotations/*',
    # StringBuilder has them from a parent that is not named in the list.
    'method java/lang/StringBuilder.*',
    # OkHttp looks which Android it is on first (Android10Platform, Android17SocketAdapter, AndroidDns), or for the library.
    'class android/net/DnsResolver*', 'class android/net/ssl/*Ech*', 'class android/net/ssl/SSLSockets', 'method android/security/NetworkSecurityPolicy.getDomainEncryptionMode*',
    'class android/util/CloseGuard', 'class androidx/startup/Initializer',
    'class org/bouncycastle/jsse/*', 'class org/conscrypt/*', 'method javax/net/ssl/SSLParameters.setApplicationProtocols*', 'method javax/net/ssl/SSLSocket.getApplicationProtocol*',
    # Kotlin's own libraries try it and do without; the last two are for a debugger that is not there.
    'class java/lang/ClassValue', 'method kotlin*/internal/ClassValue*', 'class java/lang/instrument/*', 'class sun/misc/Signal*',
    # RxJava: there since the first Android, and not in the list. jsoup: a library it can use.
    'class sun/misc/Unsafe', 'class com/google/re2j/*',
    # What a computer loads an extension's JAR with (JarLoader.kt); a phone has ApkLoader.kt.
    'method app/kurokawa/manga/run/JarLoader.getClassLoadingLock*',
    # apksig, for a file that is only signed in the oldest way (Verifier.kt answers for it on Android 8).
    'method java/lang/reflect/Type.getTypeName*',
]


def dexes(path):
    if path.endswith('.dex'):
        with open(path, 'rb') as f:
            return [f.read()]
    with zipfile.ZipFile(path) as z:
        return [z.read(n) for n in z.namelist() if n.endswith('.dex')]


class Dex:
    """The classes it defines ({name: (parents, methods and fields)}), and every class, method and field it names."""
    def __init__(self, b):
        self.b = b
        sn, so, tn, to, pn, po, fn, fo, mn, mo, cn, co = struct.unpack_from('<12I', b, 56)
        u32 = lambda at: struct.unpack_from('<I', b, at)[0]
        u16 = lambda at: struct.unpack_from('<H', b, at)[0]
        listed = lambda at: [types[u16(at + 4 + 2 * k)] for k in range(u32(at))] if at else []
        strings = [self.string(u32(so + 4 * i)) for i in range(sn)]
        types = [strings[u32(to + 4 * i)] for i in range(tn)]
        protos = ['(%s)%s' % (''.join(listed(u32(po + 12 * i + 8))), types[u32(po + 12 * i + 4)]) for i in range(pn)]
        self.fields = [(types[u16(fo + 8 * i)], strings[u32(fo + 8 * i + 4)]) for i in range(fn)]
        self.methods = [(types[u16(mo + 8 * i)], strings[u32(mo + 8 * i + 4)] + protos[u16(mo + 8 * i + 2)]) for i in range(mn)]
        self.types = {t.lstrip('[') for t in types}
        self.own = {}
        for i in range(cn):
            at = co + 32 * i
            up = u32(at + 8)
            self.own[types[u32(at)]] = (([] if up == 0xffffffff else [types[up]]) + listed(u32(at + 12)), self.members(u32(at + 24)))

    def string(self, at):
        while self.b[at] & 0x80:
            at += 1
        return self.b[at + 1:self.b.index(0, at + 1)].decode('utf-8', 'replace')

    def members(self, at):
        out = set()
        if not at:
            return out
        def leb():
            nonlocal at
            n = k = 0
            while True:
                x = self.b[at]
                at += 1
                n |= (x & 0x7f) << k
                k += 7
                if x < 0x80:
                    return n
        counts = [leb() for _ in range(4)]
        for which, n in enumerate(counts):
            i = 0
            for _ in range(n):
                i += leb()
                leb()
                if which > 1:
                    leb()
                out.add((self.fields if which < 2 else self.methods)[i][1])
        return out


class Android:
    """api-versions.xml: from when until when a class is there, and a method or a field, its parents' too."""
    def __init__(self, path, api):
        self.api = api
        self.of = {c.get('name'): c for c in ET.parse(path).getroot().iter('class')}

    def there(self, e, since=1):
        return int(e.get('since', since)) <= self.api < int(e.get('removed', 999))

    def has(self, cls):
        return cls in self.of and self.there(self.of[cls])

    def member(self, cls, name, kind):
        c = self.of.get(cls)
        if c is None:
            return False
        if any(m.get('name') == name and self.there(m, c.get('since', 1)) for m in c.findall(kind)):
            return True
        return any(self.there(up, c.get('since', 1)) and self.member(up.get('name'), name, kind) for up in c.findall('extends') + c.findall('implements'))


def missing(path, api_xml, api):
    a = Android(api_xml, api)
    all_dex = [Dex(b) for b in dexes(path)]
    own = {k: v for d in all_dex for k, v in d.own.items()}
    bare = lambda t: t[1:-1]
    def found(t, name, kind):
        if t not in own:
            return a.member(bare(t), name, kind) or (kind == 'method' and a.member('java/lang/Object', name, kind))
        return name in own[t][1] or any(found(u, name, kind) for u in own[t][0])
    def gone(t):
        """One of Android's classes that is not there, above or behind it: said once, as a class."""
        return any(gone(u) for u in own[t][0]) if t in own else not a.has(bare(t))
    out = set()
    for d in all_dex:
        out |= {'class ' + bare(t) for t in d.types if t.startswith('L') and t not in own and not a.has(bare(t))}
        for refs, kind in ((d.methods, 'method'), (d.fields, 'field')):
            out |= {'%s %s.%s' % (kind, bare(t), name) for t, name in refs if t.startswith('L') and (t in own or a.has(bare(t))) and not found(t, name, kind) and not gone(t)}
    return sorted(o for o in out if not any(fnmatch.fnmatchcase(o, k) for k in KNOWN))


if __name__ == '__main__':
    if len(sys.argv) != 4:
        raise SystemExit(__doc__)
    out = missing(sys.argv[1], sys.argv[2], int(sys.argv[3]))
    if out:
        raise SystemExit('Android %s has no\n  %s' % (sys.argv[3], '\n  '.join(out)))
    print('all it asks of Android %s is there' % sys.argv[3])
