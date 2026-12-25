#!/usr/bin/env python3
"""The made-up repository of the manga drive on a phone (tests/drive/mangaandroid.mjs): our own test extensions
(core/kt-manga/testext) as APKs of the shape a published one has, signed with keys made here and thrown away with the
run, and the list that names them.

  python3 tests/drive/mangaext.py <testext-drive.jar> <class path, ':' between> <out> [<address the phone finds it at>]

Needs ANDROID_HOME (a build-tools with aapt2, d8 and apksigner, and one platform) and a JDK (keytool)."""
import concurrent.futures, glob, hashlib, json, os, re, shutil, struct, subprocess, sys, tempfile, zipfile, zlib

PKG = "one.example.shelf."
# name, what it is made of, the class the phone makes, its sources (id, name, home), and what is done to its file.
# (The ids are Drive.kt's, and in no real repository: a list of the reader's own is asked instead of a built-in one that has
# the same source, and what the drive saw would be mixed up with a real site.)
# «homeUrl» is no local address: the app calls a repository of those a server of the reader's own.
SHELVES = [
    ("Paper Shelf", "paper", ["Shelves", "Named", "Shelf"], "Shelves", [(4808000000011, "Paper Shelf", "https://paper.example")], ""),
    ("Guarded Shelf", "guarded", ["Guarded", "Named", "Shelf"], "Guarded", [(4808000000021, "Guarded Shelf", "https://guarded.example")], ""),
    ("Stranger Shelf", "stranger", ["Stranger", "Shelf"], "Stranger", [(4808000000031, "Stranger Shelf", "https://stranger.example")], "other key"),
    ("Bent Shelf", "bent", ["Shelves", "Named", "Shelf"], "Shelves", [(4808000000032, "Bent Shelf", "https://bent.example")], "changed after signing"),
    ("Solving Shelf", "solving", ["Solving", "Shelf"], "Solving", [(4808000000041, "Solving Shelf", "https://solving.example")], ""),
    ("Paging Shelf", "paging", ["Paging", "Shelf"], "Paging", [(4808000000042, "Paging Shelf", "https://paging.example")], ""),
    ("Falling Shelf", "falling", ["Falling"], "Falling", [(4808000000051, "Falling Shelf", "https://falling.example")], ""),
]
# As many as a reader has, for the drive's «load» part alone (mangasite.mjs lists them only when it is told to): Paper Shelf
# over and over, each a file, a package and a source of its own. Its number and its name are constants of the class, and are
# others in each: as long as the ones they stand in place of.
CROWD = 30
SHELVES += [(f"Crowd no {i:02d}", f"crowd{i:02d}", ["Shelves", "Named", "Shelf"], "Shelves", [(4808000001000 + i, f"Crowd no {i:02d}", f"https://crowd{i:02d}.example")], "") for i in range(1, CROWD + 1)]
# And as many more as the world's lists have, in languages nobody here reads (mangasite.mjs lists them for the load part): each
# a file of its own, valid and signed. One is built; the others are that one with another number and another name in it, of the
# same length, all signed by one program: some seconds for all of them.
LISTED = 1200
LIKE = ("Listed 0000", "listed0000", ["Shelves", "Named", "Shelf"], "Shelves", [(4808000100000, "Listed 0000", "https://listed0000.example")], "")
WITH = ["ShelfKt", "Work", "Works", "Chap"]
MANIFEST = """<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="{pkg}" android:versionCode="1" android:versionName="1.6.1">
<uses-sdk android:minSdkVersion="26" android:targetSdkVersion="35"/>
<uses-feature android:name="tachiyomi.extension"/>
<application android:label="{name}" android:hasCode="true">
<meta-data android:name="tachiyomi.extension.class" android:value="one.example.shelf.{cls}"/>
<meta-data android:name="tachiyomix.extensionLib" android:value="1.6"/>
</application></manifest>
"""
# (apksigner is one start of Java for each file; this is its own library, once.)
SIGN = """import com.android.apksig.*; import java.io.*; import java.security.*; import java.security.cert.X509Certificate; import java.util.*;
class Sign { public static void main(String[] a) throws Exception {
  char[] pass = "drive-only".toCharArray(); KeyStore k = KeyStore.getInstance("PKCS12"); try (InputStream i = new FileInputStream(a[0])) { k.load(i, pass); }
  var who = List.of(new ApkSigner.SignerConfig.Builder("k", (PrivateKey) k.getKey("k", pass), List.of((X509Certificate) k.getCertificate("k"))).build());
  Arrays.stream(new File(a[1]).listFiles()).parallel().forEach(f -> { try {
    new ApkSigner.Builder(who).setInputApk(f).setOutputApk(new File(a[2], f.getName())).setMinSdkVersion(26).setV1SigningEnabled(false).setV2SigningEnabled(true).setV3SigningEnabled(true).setV4SigningEnabled(false).build().sign();
  } catch (Exception e) { throw new RuntimeException(f.getName(), e); } });
} }
"""


def run(*a):
    r = subprocess.run(a, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    if r.returncode:
        sys.exit(f"{os.path.basename(a[0])}: {r.stdout[-3000:]}")
    return r.stdout


def newest(pattern):
    found = sorted(glob.glob(pattern), key=lambda p: [int(x) for x in re.findall(r"\d+", os.path.basename(p) + "/0")])
    return found[-1] if found else sys.exit(f"nothing at {pattern}")


def main(jar, classpath, out, base):
    sdk = os.environ["ANDROID_HOME"]
    tools, android = newest(f"{sdk}/build-tools/*"), os.path.join(newest(f"{sdk}/platforms/android-*"), "android.jar")
    out = os.path.abspath(out)
    shutil.rmtree(out, ignore_errors=True)
    os.makedirs(f"{out}/apk")
    with tempfile.TemporaryDirectory() as tmp:
        keys = {}
        for who in ("ours", "strangers"):
            store = f"{tmp}/{who}.p12"
            run("keytool", "-genkeypair", "-keystore", store, "-storetype", "PKCS12", "-storepass", "drive-only", "-alias", "k", "-keyalg", "RSA", "-keysize", "2048", "-validity", "30", "-dname", f"CN=Test drive {who}")
            cert = subprocess.run(["keytool", "-exportcert", "-keystore", store, "-storepass", "drive-only", "-alias", "k"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, check=True).stdout
            keys[who] = (store, hashlib.sha256(cert).hexdigest())

        def build(shelf):
            """Its file, not signed yet."""
            name, short, parts, cls, sources, _ = shelf
            work, pkg = f"{tmp}/{short}", PKG + short
            os.makedirs(f"{work}/dex")
            with zipfile.ZipFile(jar) as z, zipfile.ZipFile(f"{work}/in.jar", "w") as part:
                for n in z.namelist():
                    if n.endswith(".class") and os.path.basename(n)[:-6].split("$")[0] in parts + WITH:
                        part.writestr(n, renamed(z.read(n), sources[0]) if short.startswith(("crowd", "listed")) else z.read(n))
            libs = [x for c in classpath.split(":") if c for x in ("--classpath", c)]
            run(f"{tools}/d8", "--release", "--min-api", "26", "--lib", android, *libs, "--output", f"{work}/dex", f"{work}/in.jar")
            with open(f"{work}/AndroidManifest.xml", "w") as f:
                f.write(MANIFEST.format(pkg=pkg, name=name, cls=cls))
            run(f"{tools}/aapt2", "link", "-o", f"{work}/bare.apk", "-I", android, "--manifest", f"{work}/AndroidManifest.xml")
            with zipfile.ZipFile(f"{work}/bare.apk", "a", zipfile.ZIP_DEFLATED) as z:
                z.write(f"{work}/dex/classes.dex", "classes.dex")
            return work, f"{work}/bare.apk"

        def make(shelf):
            name, short, _, _, sources, done = shelf
            (work, bare), pkg = build(shelf), PKG + short
            run(f"{tools}/zipalign", "-f", "4", bare, f"{work}/even.apk")
            file, store = f"{out}/apk/{short}.apk", keys["strangers" if done == "other key" else "ours"][0]
            run(f"{tools}/apksigner", "sign", "--ks", store, "--ks-pass", "pass:drive-only", "--v1-signing-enabled", "false", "--v2-signing-enabled", "true", "--v3-signing-enabled", "true", "--v4-signing-enabled", "false", "--out", file, f"{work}/even.apk")
            if done == "changed after signing":
                bend(file)
            return {
                "name": name, "packageName": pkg, "extensionLib": "1.6", "versionCode": 1, "versionName": "1.6.1", "contentWarning": "CONTENT_WARNING_SAFE",
                "resources": {"apkUrl": f"{base}/apk/{short}.apk", "iconUrl": f"{base}/icon/{short}.png"},
                "sources": [{"id": i, "name": n, "language": "en", "homeUrl": h} for i, n, h in sources],
            }

        with concurrent.futures.ThreadPoolExecutor(4) as hands:
            extensions = list(hands.map(make, SHELVES))
        many(build(LIKE)[1], LISTED, tools, keys["ours"][0], tmp, f"{out}/listed")
        with open(f"{out}/index.pb", "w") as f:
            json.dump({"name": "Test drive shelf", "signingKey": keys["ours"][1], "extensionList": {"extensions": extensions}}, f)
        with open(f"{out}/keys.json", "w") as f:
            json.dump({who: k[1] for who, k in keys.items()}, f)
    print(json.dumps({"key": keys["ours"][1], "extensions": {e["packageName"]: os.path.getsize(f"{out}/apk/{e['packageName'].rsplit('.', 1)[1]}.apk") for e in extensions}, "listed": len(os.listdir(f"{out}/listed"))}, indent=1))


def renamed(data, source):
    """Paper Shelf's class as that of another source: the number and the name are in it as they are in every class file."""
    paper = next(s[4][0] for s in SHELVES if s[1] == "paper")
    return data.replace(struct.pack(">q", paper[0]), struct.pack(">q", source[0])).replace(paper[1].encode(), source[1].encode())


def many(like, n, tools, store, tmp, out):
    """So many of the one built, each with its own number and name, signed."""
    plain = f"{tmp}/plain"
    os.makedirs(plain)
    os.makedirs(out)
    with zipfile.ZipFile(like) as z:
        parts = {i.filename: (z.read(i), i.compress_type) for i in z.infolist()}
    for i in range(1, n + 1):
        with zipfile.ZipFile(f"{plain}/listed{i:04d}.apk", "w", zipfile.ZIP_DEFLATED) as z:
            for name, (data, how) in parts.items():
                z.writestr(name, stamped(name, data, i), how)
    with open(f"{tmp}/Sign.java", "w") as f:
        f.write(SIGN)
    run("java", "-cp", f"{tools}/lib/apksigner.jar", f"{tmp}/Sign.java", store, plain, out)
    if len(os.listdir(out)) != n:
        sys.exit(f"{len(os.listdir(out))} of {n} were signed")


def stamped(name, data, i):
    """A part of the one built, as the `i`-th's: its texts are plain in the classes and in what aapt2 writes (there also two bytes a letter)."""
    source, no = LIKE[4][0], f"{i:04d}"
    classes = name == "classes.dex"
    if classes and (data.count(struct.pack("<q", source[0])) != 1 or data.count(source[1].encode()) != 1):
        sys.exit("the number or the name of the one built is not in its classes once")
    for was in (source[1], LIKE[1]):
        for code in ("utf-8", "utf-16-le"):
            data = data.replace(was.encode(code), was.replace("0000", no).encode(code))
    if not classes:
        return data
    data = data.replace(struct.pack("<q", source[0]), struct.pack("<q", source[0] + i))
    data = data[:12] + hashlib.sha1(data[32:]).digest() + data[32:]
    return data[:8] + struct.pack("<I", zlib.adler32(data[12:])) + data[12:]


def bend(file):
    """One bit of the classes is another after the signing, as on the way here or by somebody's hand."""
    with zipfile.ZipFile(file) as z:
        i = z.getinfo("classes.dex")
        with open(file, "rb") as f:
            f.seek(i.header_offset + 26)
            head = f.read(4)
        at = i.header_offset + 30 + int.from_bytes(head[:2], "little") + int.from_bytes(head[2:], "little") + i.compress_size // 2
    with open(file, "r+b") as f:
        f.seek(at)
        b = f.read(1)[0]
        f.seek(at)
        f.write(bytes([b ^ 1]))


if __name__ == "__main__":
    if len(sys.argv) < 4:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4] if len(sys.argv) > 4 else "https://127.0.0.1:48443")
