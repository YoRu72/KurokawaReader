#!/usr/bin/env python3
"""Whether the manga engine gives extensions on a phone everything they ask for. Standard library only; nothing in a file is run.

  mangareach.py keep <engine.jar>    the engine still has all that published extensions ask of it (manga-asks.txt)
  mangareach.py look <folder of APKs> <engine.jar> <api-versions.xml> [API ...]   which of them find everything, and what the others miss
  mangareach.py list <folder of APKs> <engine.jar> <api-versions.xml>    manga-asks.txt made again from the files in the folder

A class is looked for as ApkLoader.kt does: among Android's own first, then in the extension, then in the engine. An
extension is fetched for «look» and «list» by whoever runs them, and is never kept here: the list holds names only."""
import collections, concurrent.futures, functools, json, os, struct, sys, zipfile, zlib

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import dexrefs

ASKS = os.path.join(HERE, 'manga-asks.txt')
# The Android versions looked at when none is named: the oldest the engine is made for, two in between, the newest.
APIS = [26, 29, 33, 35]
STATIC, FINAL, INTERFACE, ABSTRACT, PRIVATE = 0x8, 0x10, 0x200, 0x400, 0x2


def leb(b, at):
    n = k = 0
    while True:
        x = b[at]
        at += 1
        n |= (x & 0x7f) << k
        k += 7
        if x < 0x80:
            return n, at


# How long an instruction is, in units of two bytes, by its first byte (the «Dalvik bytecode» page of Android's documentation).
SIZE = [1] * 256
for first, last, n in [(2, 2, 2), (3, 3, 3), (5, 5, 2), (6, 6, 3), (8, 8, 2), (9, 9, 3), (0x13, 0x13, 2), (0x14, 0x14, 3), (0x15, 0x16, 2), (0x17, 0x17, 3), (0x18, 0x18, 5),
                       (0x19, 0x1a, 2), (0x1b, 0x1b, 3), (0x1c, 0x1c, 2), (0x1f, 0x20, 2), (0x22, 0x23, 2), (0x24, 0x26, 3), (0x29, 0x29, 2), (0x2a, 0x2c, 3), (0x2d, 0x3d, 2), (0x44, 0x6d, 2),
                       (0x6e, 0x72, 3), (0x74, 0x78, 3), (0x90, 0xaf, 2), (0xd0, 0xe2, 2), (0xfa, 0xfb, 4), (0xfc, 0xfd, 3), (0xfe, 0xff, 2)]:
    SIZE[first:last + 1] = [n] * (last + 1 - first)
VERSION = ('field', 'Landroid/os/Build$VERSION;', 'SDK_INT', True)
CALLS = {0x6e: 'virtual', 0x6f: 'super', 0x70: 'direct', 0x71: 'static', 0x72: 'interface', 0x74: 'virtual', 0x75: 'super', 0x76: 'direct', 0x77: 'static', 0x78: 'interface'}


class Dex(dexrefs.Dex):
    """The same, and how each class and member is declared, and which class uses what in which way."""
    def __init__(self, b):
        super().__init__(b)
        u = lambda f, at: struct.unpack_from('<' + f, b, at)[0]
        cn, co = u('I', 0x60), u('I', 0x64)
        to, so = u('I', 0x44), u('I', 0x3c)
        self.names = [self.string(u('I', so + 4 * u('I', to + 4 * i))) for i in range(u('I', 0x40))]
        self.texts = [self.string(u('I', so + 4 * i)) for i in range(u('I', 0x38))]
        self.flags, self.how, self.code = {}, {}, {}
        for i in range(cn):
            at = co + 32 * i
            name = self.names[u('I', at)]
            self.flags[name] = u('I', at + 4)
            data = u('I', at + 24)
            how = self.how[name] = {}
            code = self.code[name] = []
            if not data:
                continue
            counts = []
            for _ in range(4):
                n, data = leb(b, data)
                counts.append(n)
            for which, n in enumerate(counts):
                k = 0
                for _ in range(n):
                    d, data = leb(b, data)
                    k += d
                    f, data = leb(b, data)
                    if which > 1:
                        c, data = leb(b, data)
                        if c:
                            code.append((self.methods[k][1], c))
                    how[(self.fields if which < 2 else self.methods)[k][1]] = f

    def uses(self, cls):
        """What the code of one of its classes names: ('type', name), ('field', owner, name, static) and ('method', owner, name, kind of call);
        for each, the methods that do so (the class itself is None)."""
        every = {('type', t): {None} for t in self.own[cls][0]}
        for name, at in self.code[cls]:
            out = set()
            n = struct.unpack_from('<I', self.b, at + 12)[0]
            ins = struct.unpack_from('<%dH' % n, self.b, at + 16)
            i = 0
            while i < n:
                w = ins[i]
                op = w & 0xff
                if op == 0 and w:
                    # Tables that lie among the instructions.
                    i += {0x100: lambda: ins[i + 1] * 2 + 4, 0x200: lambda: ins[i + 1] * 4 + 2, 0x300: lambda: (ins[i + 1] * (ins[i + 2] | ins[i + 3] << 16) + 1) // 2 + 4}[w]()
                    continue
                if op in CALLS:
                    out.add(('method',) + self.methods[ins[i + 1]] + (CALLS[op],))
                elif 0x52 <= op <= 0x6d:
                    out.add(('field',) + self.fields[ins[i + 1]] + (op >= 0x60,))
                elif op in (0x1c, 0x1f, 0x20, 0x22, 0x23, 0x24, 0x25):
                    out.add(('type', self.names[ins[i + 1]]))
                i += SIZE[op]
            tries = struct.unpack_from('<H', self.b, at + 6)[0]
            if tries:
                h = at + 16 + 2 * n + (2 * (n & 1)) + 8 * tries
                many, h = leb(self.b, h)
                for _ in range(many):
                    size, h = leb(self.b, h)
                    size = size - 128 if size & 64 and size < 128 else size
                    for _ in range(abs(size)):
                        t, h = leb(self.b, h)
                        _, h = leb(self.b, h)
                        out.add(('type', self.names[t]))
                    if size <= 0:
                        _, h = leb(self.b, h)
            for u in out:
                every.setdefault(u, set()).add(name)
        return every


def bare(t):
    return t.lstrip('[')[1:-1]


class Files:
    """The classes of some dex files, by name («La/B;»)."""
    def __init__(self, path):
        self.dex = [Dex(b) for b in dexrefs.dexes(path)]
        self.of = {}
        for d in self.dex:
            for t in d.own:
                self.of.setdefault(t, d)


class Phone:
    """What a class name leads to on one Android with the engine loaded and, over it, an extension."""
    def __init__(self, android, engine, ext=None):
        self.android, self.engine, self.ext = android, engine, ext

    def place(self, t):
        if self.android.has(bare(t)):
            return 'android'
        for name, files in (('extension', self.ext), ('engine', self.engine)):
            if files and t in files.of:
                return name

    def dex(self, t):
        return (self.ext if self.place(t) == 'extension' else self.engine).of[t]

    def member(self, t, name, kind):
        """(owner, flags) of what is found under that name, flags None where only Android knows them; False when it is nowhere; None when a class above it is missing."""
        place = self.place(t)
        if place is None:
            return None
        if place == 'android':
            if self.android.member(bare(t), name, kind) or kind == 'method' and self.android.member('java/lang/Object', name, kind):
                return t, None
            return False
        d = self.dex(t)
        if name in d.how[t]:
            return t, d.how[t][name]
        if name.startswith('<init>'):
            return False
        unsure = False
        for up in d.own[t][0] or ['Ljava/lang/Object;']:
            r = self.member(up, name, kind)
            if r:
                return r
            unsure = unsure or r is None
        return None if unsure else False


# Asked for by extensions only where it is there, with another way when it is not: the picture decoders of the apps they were
# first written for (lib/imagedecoder falls back to Android's own). Annotations are for compilers. On every Android and not in
# its list: Unsafe, and what StringBuilder and StringBuffer have from a parent that is not named there.
OPTIONAL = ('ca/mpreg/imagedecoder/', 'tachiyomi/decoder/', 'dalvik/annotation/', 'org/jspecify/annotations/', 'sun/misc/Unsafe', 'java/lang/StringBuilder.', 'java/lang/StringBuffer.')


def missing(ext, engine, android):
    """What of the extension's code leads nowhere: {'class a/B' or 'method a/B.c()V' or 'broken …': the classes that ask for it}.
    Something of a newer Android is no fault where the code looks first which one it is on."""
    p = Phone(android, engine, ext)
    out = collections.defaultdict(set)
    done = {}
    used = {t: d.uses(t) for t, d in ext.of.items()}
    for t, uses in used.items():
        for u, by in uses.items():
            if u not in done:
                done[u] = wrong(p, u)
            if done[u] and not (u[1].startswith(('Landroid/', 'Ljava/')) and all(after_a_look(used, t, m) for m in by)):
                out[done[u]].add(t)
        w = unmade(p, t)
        if w:
            out[w].add(t)
    return {k: v for k, v in out.items() if not k.split(' ', 1)[1].startswith(OPTIONAL)}


def after_a_look(used, t, name, depth=3):
    """Whether a method asks which Android it is on, or is called only by such ones: compilers put a call of a newer Android's in a method of its own."""
    if name is None:
        return False
    if name in used[t].get(VERSION, ()):
        return True
    by = [(c, m) for c, uses in used.items() for u, ms in uses.items() if u[:3] == ('method', t, name) for m in ms]
    return depth > 0 and bool(by) and all(after_a_look(used, c, m, depth - 1) for c, m in by)


def wrong(p, u):
    t = u[1]
    if t[0] == '[':
        t = t.lstrip('[')
        if u[0] != 'type':
            # (An array's own methods are Object's.)
            return None
    if t[0] != 'L':
        return None
    if p.place(t) is None:
        return 'class ' + bare(t)
    if u[0] == 'type':
        return None
    # Its real shape is made up at every call.
    if bare(t) in ('java/lang/invoke/MethodHandle', 'java/lang/invoke/VarHandle'):
        return None
    r = p.member(t, u[2], u[0])
    if r is False:
        return '%s %s.%s' % (u[0], bare(t), u[2])
    if not r or r[1] is None:
        return None
    # There, and not of the kind the code was compiled for: that ends in an error too.
    static = bool(r[1] & STATIC)
    if u[0] == 'field':
        return 'broken %s.%s static=%s' % (bare(t), u[2], static) if static != u[3] else None
    if static != (u[3] == 'static'):
        return 'broken %s.%s static=%s' % (bare(t), u[2], static)
    face = bool(p.dex(t).flags[t] & INTERFACE) if p.place(t) != 'android' else None
    if face is not None and u[3] in ('virtual', 'interface') and face != (u[3] == 'interface'):
        return 'broken %s.%s interface=%s' % (bare(t), u[2], face)
    return None


def unmade(p, t):
    """What a class of the extension is made from and does not go with: a final class above it, or something of the engine's it leaves undone."""
    if p.place(t) != 'extension':
        return None
    d = p.dex(t)
    ups = d.own[t][0]
    if ups and p.place(ups[0]) == 'engine' and p.dex(ups[0]).flags[ups[0]] & FINAL:
        return 'broken %s is final' % bare(ups[0])
    if d.flags[t] & (ABSTRACT | INTERFACE):
        return None
    need, seen, todo = {}, set(), [t]
    while todo:
        c = todo.pop()
        if c in seen or p.place(c) in (None, 'android'):
            continue
        seen.add(c)
        e = p.dex(c)
        if p.place(c) == 'engine':
            need.update({n: c for n, f in e.how[c].items() if f & ABSTRACT})
        todo += e.own[c][0]
    for n, c in need.items():
        if not any(f is not None and not f & ABSTRACT for f in made(p, t, n)):
            return 'broken %s.%s is not made' % (bare(c), n)
    return None


def made(p, t, name):
    """The flags of every declaration of a method, from a class up."""
    seen, todo = set(), [t]
    while todo:
        c = todo.pop()
        if c in seen:
            continue
        seen.add(c)
        place = p.place(c)
        if place is None:
            yield 0
        elif place == 'android':
            # (Android's list does not say what is abstract.)
            if p.android.member(bare(c), name, 'method'):
                yield 0
        else:
            d = p.dex(c)
            if name in d.how[c]:
                yield d.how[c][name]
            todo += d.own[c][0]


def asked(ext, engine, android):
    """What of the engine an extension uses: {class: {member}}, each under the class that has it."""
    p = Phone(android, engine, ext)
    out = collections.defaultdict(set)
    for t, d in ext.of.items():
        for u in d.uses(t):
            o = u[1].lstrip('[')
            if o[0] != 'L' or p.place(o) not in ('engine', 'extension'):
                continue
            if p.place(o) == 'engine':
                out[o]
            if u[0] != 'type' and u[1][0] == 'L':
                r = p.member(o, u[2], u[0])
                if r and p.place(r[0]) == 'engine':
                    out[r[0]].add(u[2])
    # What it looks for by its name, when it does so at all: any of its texts that is the name of a class here.
    if any(o == 'Ljava/lang/Class;' and n.startswith('forName(') for d in ext.dex for o, n in d.methods):
        for d in ext.dex:
            for t in d.texts:
                t = 'L%s;' % t.replace('.', '/')
                if '/' in t and p.place(t) == 'engine':
                    out[t]
    return dict(out)


@functools.lru_cache(None)
def engine_of(path):
    return Files(path)


@functools.lru_cache(None)
def android_of(path, api):
    return dexrefs.Android(path, api)


def one(job):
    path, engine, versions, apis = job
    try:
        ext = Files(path)
        eng = engine_of(engine)
        return path, {a: {k: sorted(v) for k, v in missing(ext, eng, android_of(versions, a)).items()} for a in apis}, {k: sorted(v) for k, v in asked(ext, eng, android_of(versions, max(apis))).items()}
    except Exception as e:
        return path, {a: {'broken file %r' % e: []} for a in apis}, {}


def every(folder, engine, versions, apis):
    jobs = [(os.path.join(folder, f), engine, versions, tuple(apis)) for f in sorted(os.listdir(folder)) if f.endswith('.apk')]
    with concurrent.futures.ProcessPoolExecutor(int(os.environ.get('JOBS', '2'))) as pool:
        yield from pool.map(one, jobs, chunksize=16)


def look(folder, engine, versions, *apis):
    apis = [int(a) for a in apis] or APIS
    all_of = list(every(folder, engine, versions, apis))
    for a in apis:
        bad = {p: m[a] for p, m, _ in all_of if m[a]}
        print('Android API %d: %d of %d find everything' % (a, len(all_of) - len(bad), len(all_of)))
        by = collections.defaultdict(set)
        for p, m in bad.items():
            for k in m:
                by[k].add(os.path.basename(p))
        for k, v in sorted(by.items(), key=lambda x: (-len(x[1]), x[0])):
            print('  %d\t%s\t%s' % (len(v), k, ' '.join(sorted(v)[:3])))
    if os.environ.get('OUT'):
        with open(os.environ['OUT'], 'w') as f:
            json.dump([[os.path.basename(p), m, k] for p, m, k in all_of], f)


# What the engine and its libraries reach only by name or beside their classes, so that nothing above would notice it gone:
# Dispatchers.Main, the list of domain endings, and what the engine itself reads.
BY_NAME = ['kotlinx.coroutines.android.AndroidDispatcherFactory', 'kotlinx.coroutines.android.AndroidExceptionPreHandler', 'com.dokar.quickjs.QuickJs']
BESIDE = ['okhttp3/internal/publicsuffix/PublicSuffixDatabase.list', 'META-INF/services/kotlinx.coroutines.CoroutineExceptionHandler', 'manga-repos.json', 'manga-refused.json']


def short(member):
    """A method by its name and a number made from what it takes and gives: its overloads are told apart, and the list stays small."""
    return '%s~%06x' % (member.split('(')[0], zlib.crc32(member.encode()) & 0xffffff) if '(' in member else member


def make(folder, engine, versions):
    """The list: a class of the engine's on each line, and after it what extensions use of it."""
    use, n = collections.defaultdict(set), 0
    for _, _, k in every(folder, engine, versions, [max(APIS)]):
        n += 1
        for c, ms in k.items():
            use[c] |= {short(m) for m in ms}
    if not n:
        raise SystemExit('no extensions in ' + folder)
    with open(ASKS, 'w') as f:
        f.write('# What %d published extensions use of the manga engine, by class: made by scripts/mangareach.py list, which says how.\n' % n)
        for c in sorted(use):
            f.write(' '.join([bare(c), *sorted(use[c])]) + '\n')
    print('%d classes and %d of their members, asked for by %d extensions' % (len(use), sum(map(len, use.values())), n))


def lost(engine, lines):
    """What of the list the engine has no more."""
    eng = Files(engine)
    out = []
    for line in lines:
        if line.startswith('#') or not line.strip():
            continue
        name, *members = line.split()
        t = 'L%s;' % name
        if t not in eng.of:
            out.append('class ' + name)
            continue
        have, seen, todo = set(), set(), [t]
        while todo:
            c = todo.pop()
            if c in seen:
                continue
            seen.add(c)
            if c in eng.of:
                have |= {short(m) for m in eng.of[c].how[c]}
                todo += eng.of[c].own[c][0]
        out += ['%s.%s' % (name, m) for m in members if m not in have]
    out += ['class %s (by its name)' % n for n in BY_NAME if 'L%s;' % n.replace('.', '/') not in eng.of]
    with zipfile.ZipFile(engine) as z:
        out += ['file ' + n for n in BESIDE if n not in z.namelist() or not z.getinfo(n).file_size]
    return out


def keep(engine):
    with open(ASKS) as f:
        lines = f.read().splitlines()
    out = lost(engine, lines)
    if out:
        raise SystemExit('published extensions ask the engine for what it no longer has:\n  ' + '\n  '.join(out[:60]) + ('\n  and %d more' % (len(out) - 60) if len(out) > 60 else ''))
    print('all of the %d classes extensions ask for are in the engine, with all they use of them' % sum(1 for x in lines if x[:1] not in ('', '#')))


if __name__ == '__main__':
    do = {'look': (look, 3, 99), 'list': (make, 3, 3), 'keep': (keep, 1, 1)}.get(sys.argv[1] if len(sys.argv) > 1 else '')
    if not do or not do[1] <= len(sys.argv) - 2 <= do[2]:
        raise SystemExit(__doc__)
    do[0](*sys.argv[2:])
